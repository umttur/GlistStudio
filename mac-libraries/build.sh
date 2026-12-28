#!/bin/bash
# The libraries Glist Engine loads on a Mac, built for Intel Macs and for Apple
# silicon in one, and for macOS 12 on. Homebrew's, and MacPorts' on Intel Macs,
# are for the processor and the macOS of the Mac they are installed on, so an app
# exported with them runs on Macs like it only (src/mac-libraries.ts).
#
#   mac-libraries/build.sh <empty folder>
#
# makes <folder>/mac-libraries.tar.xz. It needs CMake, and Xcode or its command
# line tools; the sources are downloaded, each checked against its SHA-256 here.
set -euo pipefail
work="${1:?an empty folder to work in}"
mkdir -p "$work" && work="$(cd "$work" && pwd)"
[ -z "$(ls -A "$work")" ] || { echo "$work is not empty" >&2; exit 1; }
export MACOSX_DEPLOYMENT_TARGET=12.0
prefix="$work/mac-libraries"
# Each build prints to a log of its own, since they run side by side.
mkdir -p "$work/sources" "$work/logs" "$prefix/lib/pkgconfig" "$prefix/licenses"
jobs="$(sysctl -n hw.ncpu)"

fetch() { # name, SHA-256, address; into sources/<name>
	curl -fsSL --retry 3 --max-time 300 -o "$work/sources/$1.archive" "$3"
	echo "$2  $work/sources/$1.archive" | shasum -a 256 -c - > /dev/null || { echo "$1 is not the file it should be: $3" >&2; return 1; }
	mkdir "$work/sources/$1"
	tar -xf "$work/sources/$1.archive" -C "$work/sources/$1" --strip-components 1
	rm "$work/sources/$1.archive"
}
library() { # name, folder with its CMakeLists.txt in sources, its options
	local name="$1" source="$2"; shift 2
	cmake -S "$work/sources/$source" -B "$work/build/$name" -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$prefix" -DCMAKE_PREFIX_PATH="$prefix" \
		-DCMAKE_OSX_ARCHITECTURES='arm64;x86_64' -DCMAKE_INSTALL_NAME_DIR=@rpath -DCMAKE_INSTALL_LIBDIR=lib -DBUILD_SHARED_LIBS=ON \
		-DCMAKE_IGNORE_PREFIX_PATH='/opt/homebrew;/opt/local;/usr/local' -DCMAKE_FIND_FRAMEWORK=LAST -DCMAKE_POLICY_VERSION_MINIMUM=3.5 "$@"
	cmake --build "$work/build/$name" -j "$jobs"
	cmake --install "$work/build/$name" --strip
}
license() { cp "$work/sources/$1/$2" "$prefix/licenses/$1.txt"; }

glfw() { library glfw glfw -DGLFW_BUILD_EXAMPLES=OFF -DGLFW_BUILD_TESTS=OFF -DGLFW_BUILD_DOCS=OFF; license glfw LICENSE.md; }
glew() { library glew glew/build/cmake -DBUILD_UTILS=OFF; license glew LICENSE.txt; }
# Color fonts, such as emoji, have PNGs in them.
freetype() {
	library libpng libpng -DPNG_TESTS=OFF -DPNG_TOOLS=OFF -DPNG_STATIC=OFF -DPNG_FRAMEWORK=OFF -DPNG_HARDWARE_OPTIMIZATIONS=OFF; license libpng LICENSE
	library freetype freetype -DFT_REQUIRE_PNG=ON -DFT_REQUIRE_ZLIB=ON -DFT_DISABLE_BROTLI=ON -DFT_DISABLE_HARFBUZZ=ON -DFT_DISABLE_BZIP2=ON; license freetype docs/FTL.TXT
}
assimp() { library assimp assimp -DASSIMP_BUILD_TESTS=OFF -DASSIMP_INSTALL_PDB=OFF -DASSIMP_BUILD_ZLIB=OFF -DASSIMP_WARNINGS_AS_ERRORS=OFF; license assimp LICENSE; }
glslang() {
	cp -R "$work/sources/spirv-headers" "$work/sources/spirv-tools/external/spirv-headers"
	library spirv-tools spirv-tools -DSPIRV_SKIP_TESTS=ON -DSPIRV_SKIP_EXECUTABLES=ON -DSPIRV_TOOLS_BUILD_STATIC=OFF; license spirv-tools LICENSE
	library glslang glslang -DENABLE_OPT=ON -DALLOW_EXTERNAL_SPIRV_TOOLS=ON -DGLSLANG_TESTS=OFF -DENABLE_GLSLANG_BINARIES=OFF; license glslang LICENSE.txt
}
# The loader, and MoltenVK, Vulkan on Apple's Metal, as Khronos builds it.
vulkan() {
	library vulkan-headers vulkan-headers; license vulkan-headers LICENSE.md
	library vulkan-loader vulkan-loader -DBUILD_TESTS=OFF -DVULKAN_HEADERS_INSTALL_DIR="$prefix"; license vulkan-loader LICENSE.txt
	local moltenvk="$work/sources/moltenvk"
	cp "$moltenvk"/MoltenVK/dynamic/dylib/macOS/libMoltenVK.dylib "$prefix/lib/"
	mkdir -p "$prefix/share/vulkan/icd.d"
	sed 's#"library_path"[^,]*#"library_path" : "../../../lib/libMoltenVK.dylib"#' "$moltenvk"/MoltenVK/dynamic/dylib/macOS/MoltenVK_icd.json > "$prefix/share/vulkan/icd.d/MoltenVK_icd.json"
	license moltenvk LICENSE
}
# Its own build does one processor at a time.
openssl() {
	local arch name
	for arch in arm64 x86_64; do
		mkdir -p "$work/build/openssl-$arch"
		(cd "$work/build/openssl-$arch" && "$work/sources/openssl/Configure" "darwin64-$arch-cc" shared no-tests no-apps no-docs no-legacy no-engine --prefix="$prefix" --libdir=lib \
			"-mmacosx-version-min=$MACOSX_DEPLOYMENT_TARGET" && make -j "$jobs" build_generated && make -j "$jobs" build_libs) &
	done
	wait %1 && wait %2
	for name in crypto ssl; do
		lipo -create "$work/build/openssl-arm64/lib$name.3.dylib" "$work/build/openssl-x86_64/lib$name.3.dylib" -output "$prefix/lib/lib$name.3.dylib"
		strip -x "$prefix/lib/lib$name.3.dylib"
		install_name_tool -id "@rpath/lib$name.3.dylib" -change "$prefix/lib/libcrypto.3.dylib" @rpath/libcrypto.3.dylib "$prefix/lib/lib$name.3.dylib"
		ln -s "lib$name.3.dylib" "$prefix/lib/lib$name.dylib"
	done
	mkdir -p "$prefix/include"
	cp -R "$work/sources/openssl/include/openssl" "$prefix/include/openssl"
	cp "$work/build/openssl-arm64/include/openssl/"*.h "$prefix/include/openssl/"
	# What Configure writes for each processor differs in the size of a number at most.
	diff -r "$work/build/openssl-arm64/include/openssl" "$work/build/openssl-x86_64/include/openssl"
	rm -f "$prefix/include/openssl/"*.in
	license openssl LICENSE.txt
}
glm() { mkdir -p "$prefix/include"; cp -R "$work/sources/glm/glm" "$prefix/include/glm"; rm -f "$prefix/include/glm/CMakeLists.txt"; license glm copying.txt; }

khronos=https://github.com/KhronosGroup
sourceforge=https://downloads.sourceforge.net/project
pids=()
while read -r name sha256 address; do fetch "$name" "$sha256" "$address" & pids+=($!); done <<SOURCES
glfw 5234f4f29473e9a06bc7847d8371858dd135d38466eeeaa652fdc9f8f9ff0c20 https://github.com/glfw/glfw/archive/refs/tags/3.5.1.tar.gz
glew b64790f94b926acd7e8f84c5d6000a86cb43967bd1e688b03089079799c9e889 $sourceforge/glew/glew/2.3.1/glew-2.3.1.tgz
libpng d80dd2a38a37f803cb9b6ac7b14bd6e74ddc3b654780a8380bdf93523fdb4389 $sourceforge/libpng/libpng16/1.6.59/libpng-1.6.59.tar.xz
freetype 93cd47eb719c325107f2d3cf087d06299e944c3b48a40b55537302304dea1dd5 $sourceforge/freetype/freetype2/2.15.0/freetype-2.15.0.tar.xz
assimp 5f7ed412b76575621df0525a762b31da5874afff352b3a890c6308db4ac7204c https://github.com/assimp/assimp/archive/refs/tags/v6.0.6.tar.gz
openssl 809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03 https://github.com/openssl/openssl/releases/download/openssl-3.5.10/openssl-3.5.10.tar.gz
glm 6775e47231a446fd086d660ecc18bcd076531cfedd912fbd66e576b118607001 https://github.com/g-truc/glm/archive/refs/tags/1.0.3.tar.gz
spirv-headers 81774784df75dbb93a5eb0561e66e90f656bf412f5ddd232cce7360e13fe0263 $khronos/SPIRV-Headers/archive/refs/tags/vulkan-sdk-1.4.370.0.tar.gz
spirv-tools 0be17a836252c1337b9a9a77a77d3d9fcc7bf6f6c9b13b8c5106639b96a838a7 $khronos/SPIRV-Tools/archive/refs/tags/vulkan-sdk-1.4.370.0.tar.gz
glslang 68b6beb0d4575fdac61b0530a46a427993543124f751fd08954048b4bf6ec04e $khronos/glslang/archive/refs/tags/16.7.0.tar.gz
vulkan-headers e5c30210ffe513138552c12f5e3cc98224c9982df6ed93a4b7c76e7a8524ac1e $khronos/Vulkan-Headers/archive/refs/tags/vulkan-sdk-1.4.370.0.tar.gz
vulkan-loader 9cee8f35624609197e5d9893867bd49b6be2c527099925bf782c916883abaff3 $khronos/Vulkan-Loader/archive/refs/tags/vulkan-sdk-1.4.370.0.tar.gz
moltenvk f95765a6229cb7b915990a2890ce12ebe36a730b021545d3d52ae69ce4c4024e $khronos/MoltenVK/releases/download/v1.4.2/MoltenVK-macos.tar
SOURCES
for pid in "${pids[@]}"; do wait "$pid"; done
echo "The sources are here ($SECONDS s)."

pids=(); names=(glfw glew freetype assimp glslang vulkan openssl glm)
for name in "${names[@]}"; do (set -e; "$name") > "$work/logs/$name.log" 2>&1 & pids+=($!); done
failed=''
for index in "${!names[@]}"; do
	if wait "${pids[$index]}"; then echo "${names[$index]} ($SECONDS s)"; else failed="$failed ${names[$index]}"; tail -40 "$work/logs/${names[$index]}.log" >&2; fi
done
[ -z "$failed" ] || { echo "These did not build:$failed" >&2; exit 1; }

# Found by where they are, wherever that is. What only static ones need is left
# out: it names this computer's Xcode. curl and zlib are the system's.
cd "$prefix"
rm -rf bin lib/*.a lib/libpng share/doc share/man share/cmake share/pkgconfig share/vulkan/registry
sed -i '' -E -e 's#[^";]*/MacOSX[^/";]*\.sdk/usr/lib/lib([A-Za-z0-9]+)\.tbd#-l\1#g' -e 's#[^";]*/MacOSX[^/";]*\.sdk/System/Library/Frameworks/([A-Za-z]+)\.framework#-framework \1#g' lib/cmake/*/*.cmake
# Parts of SPIRV-Tools the compiler does not use.
rm -rf lib/libSPIRV-Tools-{diff,link,lint,reduce}.dylib lib/cmake/SPIRV-Tools-{diff,link,lint,reduce,tools}
for file in lib/pkgconfig/*.pc; do [ -L "$file" ] || sed -i '' -e "s#$prefix#\${pcfiledir}/../..#g" -e '/^Libs.private/d' "$file"; done
cat > lib/pkgconfig/libcrypto.pc <<'PC'
prefix=${pcfiledir}/../..
Name: OpenSSL-libcrypto
Description: OpenSSL cryptography library
Version: 3.5.10
Libs: -L${prefix}/lib -lcrypto
Cflags: -I${prefix}/include
PC
sed -e 's/libcrypto$/libssl/; s/cryptography library/TLS/; s/-lcrypto/-lssl/' -e '/^Version/a\
Requires: libcrypto
' lib/pkgconfig/libcrypto.pc > lib/pkgconfig/libssl.pc
printf 'Name: libcurl\nDescription: curl, as macOS has it\nVersion: 7.79.1\nLibs: -lcurl\n' > lib/pkgconfig/libcurl.pc
printf 'Name: zlib\nDescription: zlib, as macOS has it\nVersion: 1.2.11\nLibs: -lz\n' > lib/pkgconfig/zlib.pc

# For both processors and for macOS 12, each one, and none that names a place on this computer.
for file in lib/*.dylib; do
	[ -L "$file" ] && continue
	[ "$(lipo -archs "$file" | tr ' ' '\n' | sort | xargs)" = 'arm64 x86_64' ] || { echo "$file is for $(lipo -archs "$file")" >&2; exit 1; }
	otool -arch all -l "$file" | awk '$1 == "minos" { seen += 1; split($2, v, "."); if (v[1] > 12) newer = 1 } END { exit seen != 2 || newer }' || { echo "$file needs a newer macOS" >&2; exit 1; }
	! otool -arch all -L "$file" | tail -n +2 | grep -vE '^\s*(@rpath/|/usr/lib/|/System/Library/)|\(architecture' || { echo "$file loads what other Macs lack" >&2; exit 1; }
done
if grep -rIlF -e "$work" -e /Applications/ -e /Library/Developer/ lib share; then echo 'These name places on this computer.' >&2; exit 1; fi

cd "$work"
tar -cJf mac-libraries.tar.xz mac-libraries
echo "$(shasum -a 256 mac-libraries.tar.xz | cut -d ' ' -f 1) $(stat -f %z mac-libraries.tar.xz) ($SECONDS s)"
