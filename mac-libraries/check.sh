#!/bin/bash
# Builds a small program with each of the libraries, for both processors, and
# runs the halves this Mac can: both on Apple silicon with Rosetta.
#
#   mac-libraries/check.sh <mac-libraries.tar.xz>
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
tar -xf "${1:?the archive to check}" -C "$work"
libraries="$work/mac-libraries"
cat > "$work/check.cpp" <<'CPP'
#include <iostream>
#include <GL/glew.h>
#include <GLFW/glfw3.h>
#include <assimp/version.h>
#include <curl/curl.h>
#include <ft2build.h>
#include FT_FREETYPE_H
#include <glm/glm.hpp>
#include <glslang/Include/glslang_c_interface.h>
#include <openssl/evp.h>
#include <png.h>
#include <vulkan/vulkan.h>

int main() {
	FT_Library fonts;
	unsigned char digest[32];
	unsigned int size = 0;
	uint32_t vulkan = 0;
	uint32_t devices = 0;
	if(FT_Init_FreeType(&fonts) != 0 || EVP_Digest("glist", 5, digest, &size, EVP_sha256(), nullptr) != 1 || size != 32) return 1;
	if(!glslang_initialize_process() || vkEnumerateInstanceVersion(&vulkan) != VK_SUCCESS) return 2;
	const char* extension = VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME;
	VkInstanceCreateInfo info = {VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO};
	info.flags = VK_INSTANCE_CREATE_ENUMERATE_PORTABILITY_BIT_KHR;
	info.enabledExtensionCount = 1;
	info.ppEnabledExtensionNames = &extension;
	VkInstance instance;
	if(vkCreateInstance(&info, nullptr, &instance) != VK_SUCCESS) return 3;
	// A computer without a graphics card for Metal, as some runners are, has none.
	vkEnumeratePhysicalDevices(instance, &devices, nullptr);
	std::cout << sizeof(void*) * glm::ivec2(1, 2).y / 2 << " bytes, GLFW " << glfwGetVersionString() << ", GLEW " << glewGetString(GLEW_VERSION) << ", Assimp " << aiGetVersionMajor()
		<< ", libpng " << png_get_libpng_ver(nullptr) << ", " << OpenSSL_version(OPENSSL_VERSION) << ", " << curl_version() << ", Vulkan " << VK_API_VERSION_MINOR(vulkan) << " with " << devices << " device(s)\n";
}
CPP
export PKG_CONFIG_LIBDIR="$libraries/lib/pkgconfig"
packages='libcurl freetype2 glfw3 assimp glew vulkan libcrypto libpng'
# shellcheck disable=SC2046
clang++ -std=c++17 -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 "$work/check.cpp" -o "$work/check" $(pkg-config --cflags $packages) $(pkg-config --libs $packages) \
	-lglslang -lglslang-default-resource-limits -lSPIRV -Wl,-rpath,"$libraries/lib"
# Errors only: MoltenVK says all it can do otherwise.
export MVK_CONFIG_LOG_LEVEL=1
export VK_ICD_FILENAMES="$libraries/share/vulkan/icd.d/MoltenVK_icd.json"
ran=0
for arch in arm64 x86_64; do
	if arch "-$arch" /usr/bin/true 2> /dev/null; then echo "$arch: $(arch "-$arch" "$work/check")"; ran=$((ran + 1)); else echo "$arch: not on this Mac"; fi
done
[ "$ran" -gt 0 ]
