import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { icnsFile, icoFile, readIconSizes } from '../src/app-icon.ts';
import { exportConfigureArgs, exportDesktop, exportWeb, MissingLibraries, windowsLibraries } from '../src/app-export.ts';
import { exportSettings, fileNameOf, plainFileName, readExportSettings, saveExportSettings, settingsProblem, startOrientation, startsWithoutWindow } from '../src/export-settings.ts';
import { isLinuxSystemLibrary, isWindowsOwn, newest, peImports, readLdd, readOtool } from '../src/native-libraries.ts';
import { zipFolder } from '../src/zip-file.ts';

// Run > Export: the settings kept with a project, its icon, the .zip, the
// libraries a program names, and at the end a small app built, exported, moved
// and run without what it was built with. Run with jiti.

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gs-export-test-')));
const at = (...names) => path.join(root, ...names);
const write = (file, content = '') => { mkdirSync(path.dirname(at(file)), { recursive: true }); writeFileSync(at(file), content); return at(file); };
const windows = process.platform === 'win32';

// A PNG of one color.
const png = (size) => {
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 6], 8);
  const row = Buffer.alloc(1 + size * 4, 200);
  row[0] = 0;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};

// A Windows program that imports these DLLs, and loads those later: one section, at 0x1000 in memory and 0x400 in the file.
const program = (needed, delayed = [], wide = true) => {
  const file = Buffer.alloc(0x1400);
  file.write('MZ', 0, 'latin1');
  file.writeUInt32LE(0x80, 0x3c);
  file.write('PE\0\0', 0x80, 'latin1');
  file.writeUInt16LE(1, 0x86);
  const optional = 0x98;
  const directories = optional + (wide ? 112 : 96);
  file.writeUInt16LE(directories + 128 - optional, 0x94);
  file.writeUInt16LE(wide ? 0x20b : 0x10b, optional);
  file.writeUInt32LE(16, directories - 4);
  const section = directories + 128;
  file.writeUInt32LE(0x1000, section + 8);
  file.writeUInt32LE(0x1000, section + 12);
  file.writeUInt32LE(0x1000, section + 16);
  file.writeUInt32LE(0x400, section + 20);
  let text = 0x800;
  const table = (names, directory, start, size, name) => {
    if (names.length === 0) return;
    file.writeUInt32LE(0x1000 + start, directories + directory * 8);
    names.forEach((each, index) => {
      file.writeUInt32LE(0x1000 + text, 0x400 + start + index * size + name);
      file.write(`${each}\0`, 0x400 + text, 'latin1');
      text += each.length + 1;
    });
  };
  table(needed, 1, 0, 20, 12);
  table(delayed, 13, 0x400, 32, 4);
  return file;
};

try {
  // ---- Settings
  assert.equal(startsWithoutWindow('int main() {\n\tgStartEngine(new gApp(argc, argv), "GlistApp", true);\n}'), true);
  assert.equal(startsWithoutWindow('gStartEngine(new gApp(argc, argv), "Glist, App", G_WINDOWMODE_APP, 1280, 720);'), false);
  assert.equal(startsWithoutWindow('// gStartEngine(app, "x", true);\ngStartEngine(app, "a,\\"b", G_WINDOWMODE_APP, 1, 2);'), false, 'not a commented-out one');
  assert.equal(startsWithoutWindow('int main() {}'), false);
  assert.equal(startOrientation('gStartEngine(new gApp(argc, argv), "Glist, App", G_WINDOWMODE_APP, 1280, 720);'), 'landscape');
  assert.equal(startOrientation('gStartEngine(new gApp(), "a", G_WINDOWMODE_APP, 720, 1280);\n#else\ngStartEngine(app, "a", G_WINDOWMODE_APP, 1280, 720);'), 'portrait', 'the first, which is Android\'s in Glist\'s template');
  assert.equal(startOrientation('gStartEngine(app, "a", G_WINDOWMODE_APP, width, height);'), 'any');

  write('App/CMakeLists.txt', 'set(APP_NAME Neon_Dodger2)\n');
  write('App/src/main.cpp', 'gStartEngine(new gApp(argc, argv), "x", G_LOOPMODE_NORMAL);');
  const guessed = await readExportSettings(at('App'));
  assert.deepEqual(guessed, { name: 'Neon Dodger2', id: 'com.example.neondodger2', version: '1.0', build: 1, console: true, universal: true, orientation: 'any', fullscreen: true, permissions: ['internet'], reason: '' });
  assert.equal(settingsProblem(guessed), null);
  assert.equal(settingsProblem(await readExportSettings(at())), null, 'a folder without a project still has usable ones');
  for (const [field, values] of Object.entries({
    name: ['', '  ', '?!', 'x'.repeat(61), 'a\nb'],
    id: ['', 'game', 'com.', 'com..game', 'com.my game', 'com.1game', 'com.şirket.oyun', 'com.my-game', 'com.my_game'],
    version: ['', '1.', 'v1', '1.0.0.0', '1.70000', '1.0-beta'],
    build: [0, -1, 1.5, Number.NaN, 2_100_000_001],
    permissions: [['bluetooth'], ['android.permission.'], ['android.permission.A" />']],
  })) for (const value of values) assert.equal(settingsProblem({ ...guessed, [field]: value }), field, `${field}: ${value}`);
  assert.equal(settingsProblem({ ...guessed, name: 'Şarkı & "Oyun"', id: 'com.Company.game2', version: '10.2.3', build: 7, permissions: ['camera', 'android.permission.BLUETOOTH_CONNECT'] }), null);

  // What something else keeps in the file stays, and what is not of its kind is guessed.
  write('App/export.json', '{ "version": "2.1", "build": "x", "later": { "a": 1 } }');
  const read = await readExportSettings(at('App'));
  assert.deepEqual([read.version, read.build, read.console], ['2.1', 1, true]);
  await saveExportSettings(at('App'), { ...read, name: 'Oyun', build: 3 });
  assert.deepEqual(JSON.parse(readFileSync(at('App/export.json'), 'utf8')), {
    version: '2.1', build: 3, later: { a: 1 }, name: 'Oyun', id: 'com.example.neondodger2', console: true, universal: true, orientation: 'any', fullscreen: true, permissions: ['internet'], reason: '',
  });
  write('App/export.json', '{ "version": ');
  await assert.rejects(readExportSettings(at('App')), /export\.json/);
  await assert.rejects(saveExportSettings(at('App'), read), undefined, 'a file with a mistake in it is not written over');
  assert.deepEqual(exportSettings(null, guessed), guessed);
  assert.deepEqual(exportSettings({ permissions: [' camera ', 'camera', 3, ''], orientation: 'sideways' }, guessed), { ...guessed, permissions: ['camera'] });

  assert.equal(fileNameOf('Neon: Dodger?'), 'Neon Dodger');
  assert.equal(fileNameOf(' ../up '), 'up');
  assert.equal(fileNameOf('con'), '_con');
  assert.equal(fileNameOf('Şarkı'), 'Şarkı');
  assert.equal(fileNameOf('???'), 'App');
  assert.equal(plainFileName('Şarkı: Öğle Işığı', 'Demo'), 'Sarki Ogle Isigi');
  assert.equal(plainFileName('Игра', 'Demo'), 'Demo');

  // ---- Icons
  const icons = readIconSizes(Object.fromEntries([16, 32, 64, 128, 256, 512].map((size) => [size, png(size).toString('base64')])));
  assert.deepEqual([...icons.keys()], [16, 32, 64, 128, 256, 512]);
  assert.equal(readIconSizes({ 16: png(32).toString('base64'), 32: 'x', 48: 5 }).size, 0, 'only PNGs of the size they are said to have');
  assert.equal(readIconSizes(null).size, 0);
  const ico = icoFile(icons);
  assert.deepEqual([ico.readUInt16LE(2), ico.readUInt16LE(4)], [1, 5]);
  for (let index = 0; index < 5; index += 1) {
    const [size, length, offset] = [ico[6 + index * 16] || 256, ico.readUInt32LE(14 + index * 16), ico.readUInt32LE(18 + index * 16)];
    assert.ok(ico.subarray(offset, offset + length).equals(png(size)), `${size} in the .ico`);
  }
  const icns = icnsFile(icons);
  assert.equal(icns.toString('latin1', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  if (process.platform === 'darwin') {
    write('icon.icns', icns);
    execFileSync('iconutil', ['-c', 'iconset', at('icon.icns'), '-o', at('icon.iconset')]);
    assert.ok(readdirSync(at('icon.iconset')).includes('icon_512x512.png'));
  }
  assert.equal(icoFile(new Map()), null);
  assert.equal(icnsFile(new Map()), null);

  // ---- The .zip, read by the system's own program
  write('zip/şarkı.txt', 'a'.repeat(5000));
  write('zip/alt klasör/ikon.png', png(16));
  write('zip/empty.txt');
  mkdirSync(at('zip/kept'));
  if (!windows) { write('zip/run.sh', '#!/bin/sh\n'); execFileSync('chmod', ['755', at('zip/run.sh')]); }
  await zipFolder(at('zip'), at('made.zip'), 'Oyun/');
  mkdirSync(at('unzipped'));
  if (windows) execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', at('made.zip'), '-C', at('unzipped')]);
  else if (process.platform === 'darwin') execFileSync('ditto', ['-x', '-k', at('made.zip'), at('unzipped')]);
  else execFileSync('python3', ['-I', '-m', 'zipfile', '-e', at('made.zip'), at('unzipped')]);
  assert.equal(readFileSync(at('unzipped/Oyun/şarkı.txt'), 'utf8'), 'a'.repeat(5000));
  assert.ok(readFileSync(at('unzipped/Oyun/alt klasör/ikon.png')).equals(png(16)));
  assert.equal(statSync(at('unzipped/Oyun/empty.txt')).size, 0);
  assert.ok(statSync(at('unzipped/Oyun/kept')).isDirectory());
  assert.ok(statSync(at('made.zip')).size < 2000, 'packed smaller');
  if (process.platform === 'darwin') assert.ok(statSync(at('unzipped/Oyun/run.sh')).mode & 0o100, 'still runs');

  // ---- What programs load
  assert.deepEqual(peImports(program(['a.dll', 'KERNEL32.dll'], ['late.dll'])), { needed: ['a.dll', 'KERNEL32.dll'], delayed: ['late.dll'] });
  assert.deepEqual(peImports(program(['a.dll'], [], false)), { needed: ['a.dll'], delayed: [] }, 'a 32-bit one');
  assert.throws(() => peImports(Buffer.from('#!/bin/sh')));
  assert.ok(isWindowsOwn('KERNEL32.dll') && isWindowsOwn('d3dcompiler_47.dll'));
  assert.ok(!isWindowsOwn('VCRUNTIME140_1.dll') && !isWindowsOwn('msvcp140.dll') && !isWindowsOwn('vulkan-1.dll'));

  // The app's own, Glist's tools', the plugins' and what those need; Windows' own stay out.
  write('win/build/App.exe', program(['libGlistEngine.dll', 'KERNEL32.dll', 'api-ms-win-crt-runtime-l1-1-0.dll', 'VCRUNTIME140.dll'], ['optional.dll']));
  write('win/build/libGlistEngine.dll', program(['LIBASSIMP-6.dll', 'gipDemo.dll']));
  write('win/tools/libassimp-6.dll', program(['zlib1.dll']));
  write('win/tools/zlib1.dll', program(['KERNEL32.dll']));
  write('win/tools/unused.dll', program([]));
  write('win/plugin/gipDemo.dll', program([]));
  write('win/plugin/model.dll', program(['never-there.dll']));
  write('win/plugin/world.dll', program([]));
  write('win/plugin/notes.dll', 'not a program');
  write('win/plugin/worldd.dll', program([]));
  write('win/system/kernel32.dll');
  write('win/system/vcruntime140.dll', program(['KERNEL32.dll']));
  const dlls = async () => (await windowsLibraries(at('win/build/App.exe'), [at('win/tools')], [at('win/plugin')], at('win/system'))).map((file) => path.basename(file)).sort();
  assert.deepEqual(await dlls(), ['gipDemo.dll', 'libGlistEngine.dll', 'libassimp-6.dll', 'model.dll', 'notes.dll', 'vcruntime140.dll', 'world.dll', 'zlib1.dll'].sort());
  rmSync(at('win/tools/zlib1.dll'));
  await assert.rejects(dlls(), (error) => error instanceof MissingLibraries && error.names.join() === 'zlib1.dll');

  assert.deepEqual([...readLdd([
    '\tlinux-vdso.so.1 (0x00007ffd3b5f0000)', '\tlibassimp.so.5 => /usr/lib/x86_64-linux-gnu/libassimp.so.5 (0x00007f1c2a000000)',
    '\tlibmy.so => /home/me/My App/libmy.so (0x00007f1c2a000000)', '\tlibgone.so => not found', '\t/lib64/ld-linux-x86-64.so.2 (0x00007f1c2b4f3000)',
  ].join('\n'))], [['libassimp.so.5', '/usr/lib/x86_64-linux-gnu/libassimp.so.5'], ['libmy.so', '/home/me/My App/libmy.so']]);
  for (const name of ['libc.so.6', 'libstdc++.so.6', 'libGL.so.1', 'libX11.so.6', 'ld-linux-x86-64.so.2', 'libxcb-dri3.so.0']) assert.ok(isLinuxSystemLibrary(name), name);
  for (const name of ['libassimp.so.5', 'libcurl.so.4', 'libGLEW.so.2.2', 'libglfw.so.3', 'libcrypto.so.3', 'libGlistEngine.so']) assert.ok(!isLinuxSystemLibrary(name), name);
  assert.equal(newest(['2.9', '2.34', '2.4', '']), '2.34');
  assert.equal(newest([]), '');

  assert.deepEqual(readOtool(`/x/libdemo.dylib:
Load command 0
          cmd LC_ID_DYLIB
      cmdsize 48
         name @rpath/libdemo.dylib (offset 24)
Load command 1
      cmd LC_BUILD_VERSION
  cmdsize 32
 platform 1
    minos 13.0
      sdk 27.0
Load command 2
          cmd LC_LOAD_DYLIB
      cmdsize 56
         name /opt/my libs/libpng16.16.dylib (offset 24)
   time stamp 2 Thu Jan  1 02:00:02 1970
Load command 3
          cmd LC_LOAD_WEAK_DYLIB
      cmdsize 56
         name @rpath/libmaybe.dylib (offset 24)
Load command 4
          cmd LC_RPATH
      cmdsize 32
         path @loader_path/../lib (offset 12)
`), { needed: [{ name: '/opt/my libs/libpng16.16.dylib', weak: false }, { name: '@rpath/libmaybe.dylib', weak: true }], runPaths: ['@loader_path/../lib'], minimum: '13.0' });

  // ---- For the web: the page as index.html, with the app's name and icon
  for (const [extension, content] of Object.entries({ html: '<head><title>Emscripten-Generated Code</title></head><script src="Demo.js"></script>', js: 'js', wasm: 'wasm', data: 'data' })) write(`web/Demo.${extension}`, content);
  write('web/libGlistEngine.so', 'the engine');
  write('web/CMakeCache.txt');
  const settings = { name: 'A & B', id: 'com.example.ab', version: '1.2', build: 4, console: false };
  const page = await exportWeb(settings, icons, at('web'), 'Demo', at('_export'));
  assert.equal(page.archive, at('_export/Web/A & B 1.2 Web.zip'));
  assert.deepEqual(readdirSync(page.app).sort(), ['Demo.data', 'Demo.js', 'Demo.wasm', 'icon.png', 'index.html', 'libGlistEngine.so']);
  assert.match(readFileSync(path.join(page.app, 'index.html'), 'utf8'), /<title>A &amp; B<\/title><link rel="icon" href="icon\.png">/);
  assert.equal(readFileSync(at('_export/.gitignore'), 'utf8'), '*\n');
  // Emscripten's own page gives way to the app's.
  write('web/Demo.html', '<title>Emscripten-Generated Code</title><div class=emscripten_border><canvas id=canvas></canvas></div><script async src=Demo.js></script>');
  const shown = readFileSync(path.join((await exportWeb(settings, new Map(), at('web'), 'Demo', at('_export'))).app, 'index.html'), 'utf8');
  assert.match(shown, /<title>A &amp; B<\/title>/);
  assert.match(shown, /<canvas id="canvas"/);
  assert.match(shown, /<script async src="Demo\.js"><\/script>/);
  assert.ok(!/emscripten|icon\.png/i.test(shown));
  assert.ok(shown.includes(String.raw`/\((\d+(?:\.\d+)?)\/(\d+)\)/`), 'its script as written');

  // ---- For this computer: an app with a library of its own, which loads another
  // in a folder CMake alone knows, a framework on macOS, built with the export's CMake include.
  const cmake = spawnSync('cmake', ['--version']).status === 0;
  if (!cmake) console.log('export: no CMake here, so no app was built');
  else {
    const app = 'Built App';
    write(`${app}/CMakeLists.txt`, `cmake_minimum_required(VERSION 3.10.2)
set(APP_NAME Demo)
project(\${APP_NAME})
add_subdirectory(engine)
add_executable(\${APP_NAME} main.cpp)
target_link_libraries(\${APP_NAME} PRIVATE Engine)
`);
    write(`${app}/engine/CMakeLists.txt`, `add_library(Deep SHARED deep.cpp)
set_target_properties(Deep PROPERTIES WINDOWS_EXPORT_ALL_SYMBOLS ON)
${windows ? 'set_target_properties(Deep PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}")' : 'set_target_properties(Deep PROPERTIES LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/deep")'}
${process.platform === 'darwin' ? 'set_target_properties(Deep PROPERTIES FRAMEWORK ON)' : ''}
add_library(Engine SHARED engine.cpp)
set_target_properties(Engine PROPERTIES WINDOWS_EXPORT_ALL_SYMBOLS ON RUNTIME_OUTPUT_DIRECTORY "\${CMAKE_BINARY_DIR}")
target_link_libraries(Engine PRIVATE Deep)
`);
    write(`${app}/engine/deep.cpp`, 'int deep() { return 42; }\n');
    write(`${app}/engine/engine.cpp`, 'int deep();\nint engine() { return deep(); }\n');
    write(`${app}/main.cpp`, `#include <fstream>
#include <iostream>
#include <string>
#include <unistd.h>
int engine();
int main() {
	// The assets as the engine finds them.
	char folder[256];
	std::string line;
	std::ifstream file(std::string(getcwd(folder, sizeof(folder))) + "/assets/files/word.txt");
	std::getline(file, line);
	std::cout << line << " " << engine() << std::endl;
	return 0;
}
`);
    write(`${app}/assets/files/word.txt`, 'found\n');
    write(`${app}/assets/files/putyourtextandbinaryfileshere.txt`);
    write(`${app}/assets/fonts/putyourfontfileshere.txt`);
    write(`${app}/assets/.DS_Store`);
    const build = at(app, '_build', 'Export');
    const compiler = windows ? path.dirname(execFileSync('where', ['g++'], { encoding: 'utf8' }).split(/\r?\n/)[0]) : '';
    const exportApp = async (given) => {
      const args = await exportConfigureArgs(build, given, icons, null);
      const steps = [['-S', at(app), '-B', build, '-DCMAKE_BUILD_TYPE=Release', ...args, ...(windows ? ['-G', 'MinGW Makefiles'] : [])], ['--build', build, '--parallel', '3']];
      for (const step of steps) {
        const { status, stdout, stderr } = spawnSync('cmake', step, { encoding: 'utf8' });
        assert.equal(status, 0, `cmake ${step.join(' ')}\n${stdout}\n${stderr}`);
      }
      return exportDesktop({
        settings: given, icons, program: path.join(build, windows ? 'Demo.exe' : 'Demo'), buildDirectory: build, assets: at(app, 'assets'),
        toolFolders: compiler ? [compiler] : [], pluginFolders: [], universal: false, output: at(app, '_export'),
      });
    };
    const named = { ...settings, name: 'Şarkı & "Oyun"' };
    const plain = await exportApp({ ...named, console: true });
    // MinGW's make compares times in whole seconds: it would not link again in the same one.
    if (windows) await new Promise((done) => { setTimeout(done, 1000); });
    const windowed = process.platform === 'linux' ? null : await exportApp(named);
    assert.ok(existsSync(plain.archive));
    assert.ok(plain.libraries.some((name) => /Deep/.test(name)) && plain.libraries.some((name) => /Engine/.test(name)), plain.libraries.join());
    if (!windows) assert.match(plain.minimum, /^\d+\.\d+/);

    // Elsewhere, with what it was built with gone, started from another folder, on a PATH with only the system's.
    // Windows gives this folder no short name, and its code page may lack the letters.
    renameSync(at(app, '_export'), at('İğne'));
    rmSync(at(app), { recursive: true });
    const environment = windows ? { SystemRoot: process.env.SystemRoot, PATH: path.join(process.env.SystemRoot, 'System32') } : { PATH: '/usr/bin:/bin' };
    const start = (file) => {
      const { status, stdout, stderr, error } = spawnSync(file, [], { cwd: path.parse(root).root, env: environment, encoding: 'utf8' });
      assert.equal(stdout?.trim(), 'found 42', `${file}: ${status} ${stderr} ${error ?? ''}`);
    };
    const moved = (file) => at('İğne', path.relative(at(app, '_export'), file));
    const name = windows ? 'Sarki & Oyun' : 'Şarkı & Oyun';
    start(path.join(moved(plain.app), windows ? `${name}.exe` : name));
    assert.deepEqual(readdirSync(path.join(moved(plain.app), 'assets')).sort(), ['files', 'fonts'], 'folders stay, empty too');
    assert.deepEqual(readdirSync(path.join(moved(plain.app), 'assets', 'files')), ['word.txt'], 'and Glist\'s notes in them do not');
    if (windows) {
      // Its last export is the windowed one, in the same folder: no console, an icon and its version.
      const file = readFileSync(path.join(moved(windowed.app), `${name}.exe`));
      assert.equal(file.readUInt16LE(file.readUInt32LE(0x3c) + 24 + 68), 2, 'a program with windows, not a console one');
      assert.ok(file.includes(png(256)), 'its icon');
      assert.ok(file.includes(Buffer.from('Şarkı & "Oyun"', 'utf16le')), 'its name');
    }
    if (process.platform === 'darwin') {
      const bundle = moved(windowed.app);
      assert.equal(path.basename(bundle), `${name}.app`);
      start(path.join(bundle, 'Contents', 'MacOS', 'Demo'));
      execFileSync('codesign', ['--verify', '--deep', '--strict', bundle]);
      const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path.join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }));
      assert.deepEqual([plist.CFBundleName, plist.CFBundleIdentifier, plist.CFBundleShortVersionString, plist.CFBundleVersion], ['Şarkı & "Oyun"', 'com.example.ab', '1.2', '4']);
    }
  }
  console.log('export: settings, icons, zip, libraries and exported apps');
} finally {
  rmSync(root, { recursive: true, force: true });
}
