import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exportConfigureArgs, exportDesktop, OneProcessorOnly } from '../src/app-export.ts';
import {
  builtWith, choosePackage, forOneOnly, installedMacLibraries, installMacLibraries, isSigned, neededPorts, universalArguments,
} from '../src/mac-libraries.ts';

// The libraries of an app for every Mac, from a stand-in for MacPorts' server
// with small ones of its own: which packages are taken, that only signed ones
// are, the two halves made one, and at the end an app built with them, exported
// and run as each processor this Mac can be. Run with jiti.

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gs-mac-libraries-')));
const at = (...names) => path.join(root, ...names);
const write = (file, content = '') => { mkdirSync(path.dirname(at(file)), { recursive: true }); writeFileSync(at(file), content); return at(file); };

// ---- Which package
const row = (file, size = '419K') => `<tr><td valign="top"><a href="${file}"><img src="/icons/unknown.gif" alt="[   ]"></a></td><td><a href="${file}">${file}</a></td><td align="right">2026-10-20 21:55  </td><td align="right">${size}</td></tr>\n`;
const both = (name, darwin = 21, size = undefined) => ['arm64', 'x86_64'].map((processor) => row(`${name}.darwin_${darwin}.${processor}.tbz2`, size)).join('');
const chosen = (page, port = 'glfw', darwin = 21) => choosePackage(page, port, darwin)?.arm64.file ?? null;
assert.equal(chosen(both('glfw-3.9.2_0') + both('glfw-3.10.1_0') + both('glfw-3.10.1_2')), 'glfw-3.10.1_2.darwin_21.arm64.tbz2', 'the newest, by number');
assert.equal(chosen(both('glfw-3.10_1') + both('glfw-3.10.1_0')), 'glfw-3.10.1_0.darwin_21.arm64.tbz2', 'its version before its revision');
assert.equal(chosen(both('glfw-3.4_0') + row('glfw-3.5_0.darwin_21.arm64.tbz2')), 'glfw-3.4_0.darwin_21.arm64.tbz2', 'one there is for both processors');
assert.equal(chosen(both('glfw-3.4_0%2Bdocs')), 'glfw-3.4_0+docs.darwin_21.arm64.tbz2');
assert.equal(chosen(both('glfw-3.4_0+debug') + both('glfw-3.4_0')), 'glfw-3.4_0.darwin_21.arm64.tbz2', 'as it comes, when there is a choice');
assert.equal(chosen(row('glfw-3.4_0+universal.darwin_21.arm64-x86_64.tbz2') + both('glfw-3.3_0', 22)), null, 'none for this macOS');
assert.equal(chosen(both('glfw-devel-4.0_0') + both('glfw-3.1.2-20151024_0')), 'glfw-3.1.2-20151024_0.darwin_21.arm64.tbz2', 'and not another port\'s');
const headers = choosePackage(row('vulkan-headers-1.4.350.1_0.any_any.noarch.tbz2') + row('vulkan-headers-1.4.363.0_0.any_any.noarch.tbz2', '1.5M'), 'vulkan-headers', 21);
assert.deepEqual([headers.arm64, headers.x86_64.file], [{ file: 'vulkan-headers-1.4.363.0_0.any_any.noarch.tbz2', size: 1572864 }, headers.arm64.file], 'one for any processor is both');
assert.deepEqual(neededPorts('@name vulkan-loader-1.4_0\n@pkgdep zlib-1.4_0\n@pkgdep MoltenVK-1.0.41-1.0.41_4\n@pkgdep spirv-tools-1.4.363.0_0+docs\n@cwd /opt/local\n'), ['zlib', 'spirv-tools']);

// ---- Whose it is, as signify signs
const signer = (number) => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const id = Buffer.alloc(8, number);
  return {
    key: Buffer.concat([Buffer.from('Ed'), id, publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)]).toString('base64'),
    sign: (data) => `untrusted comment: verify with a.pub\n${Buffer.concat([Buffer.from('Ed'), id, sign(null, data, privateKey)]).toString('base64')}\n`,
  };
};
const [ours, other] = [signer(1), signer(1)];
const data = Buffer.from('a package');
assert.ok(isSigned(data, ours.sign(data), [signer(2).key, ours.key]));
assert.ok(!isSigned(Buffer.from('a Package'), ours.sign(data), [ours.key]), 'not once it is changed');
assert.ok(!isSigned(data, other.sign(data), [ours.key]), 'nor by another with a key of the same number');
for (const bad of ['', 'x', '<html>\nnot found\n</html>', ours.sign(data).slice(0, 80)]) assert.ok(!isSigned(data, bad, [ours.key]));

// ---- What kept a build from being for both
const warned = "\x1b[1mld: \x1b[0m\x1b[35mwarning: \x1b[0mignoring file '/opt/homebrew/Cellar/sdl/lib/libSDL3.0.dylib': found architecture 'arm64', required architecture 'x86_64'\nUndefined symbols for architecture x86_64:\n";
assert.equal(forOneOnly(warned), 'libSDL3.0.dylib');
assert.equal(forOneOnly("ld: library 'sdl3' not found\nclang++: error: linker command failed"), 'sdl3');
assert.equal(forOneOnly('CMake Error at CMakeLists.txt:9 (find_package):\n  Could not find a package configuration file provided by "SDL3" with any of\n'), 'SDL3');
assert.equal(forOneOnly('-- Could NOT find Doxygen (missing: DOXYGEN_EXECUTABLE)\n--   No package \'gl\' found\ngCanvas.cpp:9:2: error: expected expression'), null, 'nor one the project can do without');
assert.equal(forOneOnly("CMake Error: The following required packages were not found:\n\n   - sdl3>=3.1\n\nCall Stack"), 'sdl3>=3.1');
write('brew/include/SDL3/SDL.h');
assert.equal(forOneOnly("gCanvas.cpp:3:10: fatal error: 'SDL3/SDL.h' file not found", [at('brew')]), 'SDL3/SDL.h', 'a header this Mac has');
assert.equal(forOneOnly("gCanvas.cpp:3:10: fatal error: 'gCanvsa.h' file not found", [at('brew')]), null, 'and not one nobody has');
assert.equal(forOneOnly("gCanvas.cpp:9:2: error: use of undeclared identifier 'x'"), null);
assert.equal(builtWith('A:STRING=1\nGLIST_STUDIO_MAC_LIBRARIES:UNINITIALIZED=/a b/mac-libraries/1\nB:STRING=2'), '/a b/mac-libraries/1');
assert.equal(builtWith('A:STRING=1\n'), '');

// ---- From a server, on a Mac with its compiler
const mac = process.platform === 'darwin' && spawnSync('xcrun', ['--find', 'clang']).status === 0;
if (!mac) console.log('mac-libraries: no Mac here, so none were made');
const ports = ['assimp', 'brotli', 'bzip2', 'freetype', 'glew', 'glfw', 'glm', 'glslang', 'libpng', 'minizip', 'openssl3', 'pugixml', 'spirv-tools', 'vulkan-headers', 'vulkan-loader', 'zlib'];
// By their paths on the server, which are asked for as they are here.
const files = new Map();
const asked = [];
const server = http.createServer((request, response) => {
  const name = decodeURIComponent(request.url);
  asked.push(name);
  const found = files.get(name.replace(/^\/second/, ''));
  if (!found || (name.startsWith('/first') || !name.startsWith('/second'))) { response.writeHead(404).end(); return; }
  if (found === 'never') return;
  response.writeHead(200).end(found);
});
try {
  if (mac) {
    await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
    const address = `http://127.0.0.1:${server.address().port}`;
    // Small libraries at /opt/local, as MacPorts builds them, each half by itself.
    const compile = (name, processor, code, needs = [], minimum = '12.0') => {
      const file = at('built', processor, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(`${file}.c`, code);
      execFileSync('xcrun', ['clang', '-dynamiclib', '-arch', processor, `-mmacosx-version-min=${minimum}`, `${file}.c`, '-o', file, '-install_name', `/opt/local/lib/${name}`, ...needs.map((need) => at('built', processor, need))]);
      return file;
    };
    // A package: its files by their places under /opt/local, and what it needs.
    const pack = (port, processor, contents, needs = [], darwin = 21) => {
      const folder = at('packages', `${port}-${processor}`);
      rmSync(folder, { recursive: true, force: true });
      for (const [name, content] of Object.entries({ [`include/${port}.h`]: `// ${port}\n`, ...contents })) {
        const file = path.join(folder, 'opt', 'local', name);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
      writeFileSync(path.join(folder, '+CONTENTS'), `@name ${port}-1.0_0\n${needs.map((need) => `@pkgdep ${need}-1.0_0\n`).join('')}`);
      const name = `${port}-1.0_0+docs.darwin_${darwin}.${processor}.tbz2`;
      const archive = at('packages', name);
      execFileSync('tar', ['-cjf', archive, '-C', folder, '.']);
      const packed = readFileSync(archive);
      files.set(`/${port}/${name}`, packed);
      files.set(`/${port}/${name}.sig`, ours.sign(packed));
    };
    const list = (port, darwin = 21) => files.set(`/${port}/`, both(`${port}-1.0_0+docs`, darwin));
    for (const processor of ['arm64', 'x86_64']) {
      const [half, minimum] = processor === 'arm64' ? ['1', '12.3'] : ['2', '12.0'];
      const deep = readFileSync(compile('libextra.1.dylib', processor, `int extra(void) { return ${half}; }\n`));
      const zlib = readFileSync(compile('libz.1.dylib', processor, 'int extra(void);\nint z(void) { return 40 + extra(); }\n', ['libextra.1.dylib'], minimum));
      const assimp = readFileSync(compile('libassimp.6.dylib', processor, 'int z(void);\nint assimp(void) { return z(); }\n', ['libz.1.dylib']));
      for (const port of ports) pack(port, processor, {});
      pack('extra', processor, { 'lib/libextra.1.dylib': deep });
      pack('zlib', processor, { 'lib/libz.1.dylib': zlib, 'lib/libz.a': 'static' }, ['extra']);
      pack('assimp', processor, {
        'lib/libassimp.6.dylib': assimp, 'include/assimp/assimp.h': 'int assimp(void);\n',
        'lib/pkgconfig/assimp.pc': 'prefix=/opt/local\nlibdir=/opt/local/lib\nName: Assimp\nDescription: A\nVersion: 6\nLibs: -L${libdir} -lassimp.6\nLibs.private: -L/opt/local/lib -lz\nCflags: -I/opt/local/include\n',
        'lib/cmake/assimp/assimpTargets.cmake': 'set(where "/opt/local/lib/libassimp.6.dylib")\nlist(APPEND _cmake_import_check_files_for_assimp::tool "${_IMPORT_PREFIX}/bin/assimp" )\n',
      }, ['zlib']);
      pack('openssl3', processor, { 'libexec/openssl3/include/openssl/evp.h': '// evp\n', 'libexec/openssl3/lib/pkgconfig/libcrypto.pc': 'prefix=/opt/local/libexec/openssl3\nLibs: -L${prefix}/lib -lcrypto\n' });
    }
    [...ports, 'extra'].forEach((port) => list(port));
    const driver = compile('libMoltenVK.dylib', 'arm64', 'int vk(void) { return 1; }\n');
    execFileSync('lipo', ['-create', driver, compile('libMoltenVK.dylib', 'x86_64', 'int vk(void) { return 1; }\n'), '-output', at('libMoltenVK.dylib')]);
    execFileSync('tar', ['-cf', at('MoltenVK.tar'), '-C', root, 'libMoltenVK.dylib']);
    const tar = readFileSync(at('MoltenVK.tar'));
    files.set('/khronos/MoltenVK.tar', tar);
    const standIn = {
      sources: [`${address}/first/`, `${address}/second/`], keys: [ours.key],
      driver: { source: `${address}/second/khronos/`, file: 'MoltenVK.tar', sha256: createHash('sha256').update(tar).digest('hex'), size: tar.length, library: 'libMoltenVK.dylib' },
    };
    const home = at('home');
    const left = () => (existsSync(path.join(home, 'mac-libraries')) ? readdirSync(path.join(home, 'mac-libraries')) : []);
    const install = (stop) => installMacLibraries(home, () => undefined, stop, standIn);

    // One that someone else signed, one that is stopped, and one that lacks a library leave nothing behind.
    const name = '/zlib/zlib-1.0_0+docs.darwin_21.x86_64.tbz2';
    const signature = `${name}.sig`;
    const good = files.get(signature);
    files.set(signature, other.sign(files.get(name)));
    await assert.rejects(install(), /zlib-1\.0_0.*x86_64.*not signed by MacPorts/);
    files.set(signature, good);
    const page = files.get('/glm/');
    files.set('/glm/', 'never');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 200);
    await assert.rejects(install(stop.signal), /abort/i);
    files.set('/glm/', page);
    files.delete('/extra/');
    await assert.rejects(install(), /extra.*404/);
    list('extra');
    assert.deepEqual(left(), []);
    assert.equal(installedMacLibraries(home), null);

    // Whole: from the second server, since the first has nothing, and with one port more than the studio knows of.
    mkdirSync(path.join(home, 'mac-libraries', '0'), { recursive: true });
    const told = [];
    asked.length = 0;
    const made = await installMacLibraries(home, ({ part }) => told.push(part), undefined, standIn);
    assert.deepEqual(made, { folder: path.join(home, 'mac-libraries', '1'), minimum: '12.3' }, 'for the newest macOS a half of one needs');
    assert.deepEqual(left(), ['1'], 'an older one is gone');
    assert.ok(asked.some((each) => each.startsWith('/first/')) && told.at(-1) === 1);
    const inside = (...names) => path.join(made.folder, ...names);
    assert.deepEqual(readdirSync(inside('lib')).sort(), ['cmake', 'libMoltenVK.dylib', 'libassimp.6.dylib', 'libextra.1.dylib', 'libz.1.dylib', 'pkgconfig']);
    for (const library of ['libassimp.6.dylib', 'libz.1.dylib']) {
      assert.equal(execFileSync('lipo', ['-archs', inside('lib', library)], { encoding: 'utf8' }).trim().split(' ').sort().join(), 'arm64,x86_64');
      assert.ok(!execFileSync('otool', ['-arch', 'all', '-L', inside('lib', library)], { encoding: 'utf8' }).split('\n').some((line) => /^\s.*\/opt\/local/.test(line)));
      execFileSync('codesign', ['--verify', '--strict', inside('lib', library)]);
    }
    assert.equal(readFileSync(inside('lib/pkgconfig/assimp.pc'), 'utf8'), 'prefix=${pcfiledir}/../..\nlibdir=${pcfiledir}/../../lib\nName: Assimp\nDescription: A\nVersion: 6\nLibs: -L${libdir} -lassimp.6\nCflags: -I${pcfiledir}/../../include\n');
    assert.match(readFileSync(inside('lib/pkgconfig/libcrypto.pc'), 'utf8'), /^prefix=\$\{pcfiledir\}\/\.\.\/\.\.\n/);
    assert.equal(readFileSync(inside('lib/cmake/assimp/assimpTargets.cmake'), 'utf8'), 'set(where "${CMAKE_CURRENT_LIST_DIR}/../../../lib/libassimp.6.dylib")\n');
    assert.ok(existsSync(inside('include/openssl/evp.h')) && existsSync(inside('include/glm.h')));
    asked.length = 0;
    assert.deepEqual(await install(), made);
    assert.deepEqual(asked, [], 'and they are not downloaded again');

    // A macOS that one of them is no longer built for is left for the next.
    for (const processor of ['arm64', 'x86_64']) pack('glm', processor, {}, [], 22);
    list('glm', 22);
    for (const port of [...ports, 'extra'].filter((each) => each !== 'glm')) {
      files.set(`/${port}/`, both(`${port}-1.0_0+docs`) + both(`${port}-1.0_0+docs`, 22));
      for (const processor of ['arm64', 'x86_64']) for (const end of ['', '.sig']) files.set(`/${port}/${port}-1.0_0+docs.darwin_22.${processor}.tbz2${end}`, files.get(`/${port}/${port}-1.0_0+docs.darwin_21.${processor}.tbz2${end}`));
    }
    const newer = await installMacLibraries(at('newer'), () => undefined, undefined, standIn);
    assert.equal(JSON.parse(readFileSync(path.join(newer.folder, 'installed.json'), 'utf8')).darwin, 22);

    // ---- An app built with them, by a template that names this Mac's own
    if (spawnSync('cmake', ['--version']).status !== 0) console.log('mac-libraries: no CMake here, so no app was built');
    else {
      write('App/CMakeLists.txt', `cmake_minimum_required(VERSION 3.10.2)
set(APP_NAME Demo)
set(SYS_PATH "/opt/homebrew")
set(SYS_INC_PATH "\${SYS_PATH}/include")
set(GLIST_CXX_FLAGS_RELEASE "-march=x86-64")
project(\${APP_NAME} CXX)
add_executable(\${APP_NAME} main.cpp)
find_library(found assimp.6 REQUIRED)
target_include_directories(\${APP_NAME} PRIVATE "\${SYS_INC_PATH}")
target_compile_options(\${APP_NAME} PRIVATE \${GLIST_CXX_FLAGS_RELEASE})
target_link_libraries(\${APP_NAME} PRIVATE "\${found}" \${MORE})
`);
      write('App/main.cpp', 'extern "C" {\n#include <assimp/assimp.h>\n}\n#include <iostream>\nint main() { std::cout << assimp() << std::endl; }\n');
      const settings = { name: 'Demo', id: 'com.example.demo', version: '1.0', build: 1, console: true, universal: true, orientation: 'any', fullscreen: true, permissions: [], reason: '' };
      const build = at('App', '_build');
      const configured = [...await exportConfigureArgs(build, settings, new Map(), null), ...universalArguments(made)];
      const cmake = (...args) => { const { status, stdout, stderr } = spawnSync('cmake', args, { encoding: 'utf8' }); return { status, text: `${stdout}\n${stderr}` }; };
      const steps = (...more) => { const first = cmake('-S', at('App'), '-B', build, '-DCMAKE_BUILD_TYPE=Release', ...configured, ...more); return first.status === 0 ? cmake('--build', build) : first; };
      const result = steps();
      assert.equal(result.status, 0, result.text);
      assert.equal(builtWith(readFileSync(path.join(build, 'CMakeCache.txt'), 'utf8')), made.folder);
      const app = { settings, icons: new Map(), program: path.join(build, 'Demo'), buildDirectory: build, assets: at('App', 'assets'), toolFolders: [], pluginFolders: [], universal: true, output: at('App', '_export') };
      const exported = await exportDesktop(app);
      assert.deepEqual(exported.libraries.sort(), ['libassimp.6.dylib', 'libextra.1.dylib', 'libz.1.dylib']);
      assert.equal(exported.minimum, '12.3');
      rmSync(home, { recursive: true });
      let ran = 0;
      for (const [processor, answer] of [['arm64', '41'], ['x86_64', '42']]) {
        if (spawnSync('arch', [`-${processor}`, '/usr/bin/true']).status !== 0) continue;
        const { stdout, stderr } = spawnSync('arch', [`-${processor}`, path.join(exported.app, 'Demo')], { encoding: 'utf8' });
        assert.equal(stdout.trim(), answer, `${processor}: ${stderr}`);
        ran += 1;
      }
      assert.ok(ran > 0);

      // A library for one processor only is named, whether linking or packing finds it.
      const single = compile('libsingle.dylib', process.arch === 'arm64' ? 'arm64' : 'x86_64', 'int single(void) { return 1; }\n');
      write('App/main.cpp', 'extern "C" int single(void);\nint main() { return single(); }\n');
      await installMacLibraries(home, () => undefined, undefined, standIn);
      const failed = steps(`-DMORE=${single}`);
      assert.notEqual(failed.status, 0);
      assert.equal(forOneOnly(failed.text), 'libsingle.dylib', failed.text);
      const alone = compile('Alone', process.arch === 'arm64' ? 'arm64' : 'x86_64', 'int alone(void) { return 1; }\n');
      await assert.rejects(exportDesktop({ ...app, program: alone }), (error) => error instanceof OneProcessorOnly && error.names.join() === 'Alone');
    }
  }
  console.log('mac-libraries: packages, signatures, both halves and an app of them');
} finally {
  server.closeAllConnections?.();
  server.close();
  rmSync(root, { recursive: true, force: true });
}
