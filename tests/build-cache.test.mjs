import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  cacheArguments, cacheFolder, cacheIncludeName, cacheTakes, ccacheBuild, ccacheRuns, ccacheVersion, clearCache, configuredInclude, installCcache, installedCcache, readCacheStats, removeCcache,
} from '../src/build-cache.ts';
import { fakeCcache } from './e2e/fake-ccache.mjs';

// The build cache: ccache pinned for every computer the studio runs on, and
// installed only as pinned and only when it starts; what CMake is told, and
// what it makes of it, with a stand-in for ccache: the engine's files compile
// with commands two projects share, the project's own with commands of their
// own; and the cache emptied. Run with jiti.

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gs-build-cache-')));
const windows = process.platform === 'win32';
const has = (program) => { try { execFileSync(program, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } };

try {
  // A build for each computer the studio is released for.
  for (const computer of ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']) {
    const build = ccacheBuild(...computer.split('-'));
    assert.ok(build?.file.includes(ccacheVersion) && /^[0-9a-f]{64}$/.test(build.sha256) && build.size > 1e6, computer);
    assert.equal(build.program.endsWith('.exe'), computer.startsWith('win32'), computer);
  }
  assert.equal(ccacheBuild('linux', 'ia32'), null);

  // What a build folder was configured with.
  assert.equal(configuredInclude(`CMAKE_PROJECT_INCLUDE:UNINITIALIZED=C:\\dev\\App\\_build\\Release\\${cacheIncludeName}\r\n`), 'cache');
  assert.equal(configuredInclude(`CMAKE_PROJECT_INCLUDE:UNINITIALIZED=/dev/App/${cacheIncludeName}\n`), 'cache');
  assert.equal(configuredInclude('CMAKE_PROJECT_INCLUDE:FILEPATH=/dev/own.cmake\n'), 'other');
  assert.equal(configuredInclude('CMAKE_PROJECT_INCLUDE:UNINITIALIZED=\nCMAKE_PROJECT_INCLUDE_BEFORE:FILEPATH=/x\n'), null);

  assert.deepEqual(readCacheStats('cache_miss\t10\ncache_size_kibibyte\t2\ndirect_cache_hit\t25\npreprocessed_cache_hit\t5\n'), { size: 2048, hits: 30, misses: 10 });
  assert.deepEqual(readCacheStats(''), { size: 0, hits: 0, misses: 0 });
  assert.ok(cacheTakes('/home/ada/dev/glist', '/home/ada/My Games/Çağrı'));
  assert.ok(!cacheTakes('/home/ada/a;b') && !cacheTakes('/home/ada/$x'));

  // The arguments: with the cache, without it, without it after having had it, and a project with an include of its own.
  {
    const home = path.join(root, 'args-home');
    const build = path.join(root, 'ArgsApp', '_build', 'Release');
    assert.deepEqual(await cacheArguments(home, build, null), []);
    const file = path.join(build, cacheIncludeName);
    assert.deepEqual(await cacheArguments(home, build, '/x/ccache'), [`-DCMAKE_PROJECT_INCLUDE=${file.split(path.sep).join('/')}`]);
    assert.match(readFileSync(file, 'utf8'), /\/x\/ccache;cache_dir=.*build-cache;max_size=1G/);
    writeFileSync(path.join(build, 'CMakeCache.txt'), `CMAKE_PROJECT_INCLUDE:UNINITIALIZED=${file}\n`);
    assert.deepEqual(await cacheArguments(home, build, null), ['-DCMAKE_PROJECT_INCLUDE=']);
    writeFileSync(path.join(build, 'CMakeCache.txt'), 'CMAKE_PROJECT_INCLUDE:FILEPATH=/dev/own.cmake\n');
    assert.deepEqual(await cacheArguments(home, build, '/x/ccache'), []);
    assert.deepEqual(await cacheArguments(home, path.join(root, 'a;b'), '/x/ccache'), []);
  }

  // Emptied without ccache: the folder goes, and one that is not there is no error.
  {
    const home = path.join(root, 'clear-home');
    await clearCache(home, null);
    mkdirSync(path.join(cacheFolder(home), '0'), { recursive: true });
    await clearCache(home, null);
    assert.ok(!existsSync(cacheFolder(home)));
  }

  if (!windows) {
    // Installed from a release: refused when it differs from its pin or does not start, leaving nothing behind.
    const release = path.join(root, 'release');
    const pack = (name, script) => {
      mkdirSync(path.join(release, name), { recursive: true });
      writeFileSync(path.join(release, name, 'ccache'), script, { mode: 0o755 });
      execFileSync('tar', ['-czf', path.join(release, `${name}.tar.gz`), '-C', release, name]);
      const data = readFileSync(path.join(release, `${name}.tar.gz`));
      return { file: `${name}.tar.gz`, sha256: createHash('sha256').update(data).digest('hex'), size: data.length, program: `${name}/ccache` };
    };
    const log = path.join(root, 'ccache.log');
    const good = pack('good', fakeCcache(log));
    const broken = pack('broken', '#!/bin/sh\nexit 1\n');
    const server = http.createServer((request, response) => {
      if (request.url === '/slow.tar.gz') return; // Never answers.
      response.end(readFileSync(path.join(release, path.basename(request.url))));
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const source = `http://127.0.0.1:${server.address().port}/`;
    const home = path.join(root, 'home');
    const parent = path.join(home, 'ccache');
    try {
      await assert.rejects(installCcache(home, undefined, source, { ...good, sha256: '0'.repeat(64) }), /does not match its pinned SHA-256/);
      await assert.rejects(installCcache(home, undefined, source, broken), /does not start/);
      await assert.rejects(installCcache(home, AbortSignal.timeout(200), source, { ...good, file: 'slow.tar.gz' }));
      assert.deepEqual(readdirSync(parent), [], 'nothing left behind');
      assert.equal(installedCcache(home, good), null);
      mkdirSync(path.join(parent, '4.0.0'));
      const program = await installCcache(home, undefined, source, good);
      assert.equal(program, installedCcache(home, good));
      assert.deepEqual(readdirSync(parent), [ccacheVersion], 'an older version is removed');
      assert.ok(await ccacheRuns(program));
      writeFileSync(program, '');
      assert.ok(!(await ccacheRuns(program)), 'emptied, as by an antivirus');
      await removeCcache(home);
      assert.equal(installedCcache(home, good), null);
    } finally {
      server.closeAllConnections();
      server.close();
    }

    // CMake's side, on two projects that include an engine as the template does.
    if (has('cmake') && has('make') && has('c++')) {
      const workspace = path.join(root, 'glist');
      const write = (file, text) => { mkdirSync(path.dirname(path.join(workspace, file)), { recursive: true }); writeFileSync(path.join(workspace, file), text); };
      write('GlistEngine/engine/CMakeLists.txt', [
        'file(WRITE ${CMAKE_BINARY_DIR}/generated/gMade.h "#define MADE 1\\n")',
        'add_library(GlistEngine SHARED ${ENGINE_DIR}/core/gEngine.cpp ${CMAKE_BINARY_DIR}/generated/gMade.h)',
        'target_include_directories(GlistEngine PUBLIC ${ENGINE_DIR}/core ${CMAKE_BINARY_DIR}/generated)',
        'target_compile_definitions(GlistEngine PRIVATE SHADERS="${ENGINE_DIR}/shaders")',
        'target_compile_options(GlistEngine PUBLIC "SHELL:-include ${ENGINE_DIR}/core/gTargetDefines.h")', '',
      ].join('\n'));
      write('GlistEngine/engine/core/gTargetDefines.h', '#define GLIST 1\n');
      write('GlistEngine/engine/core/gEngine.h', 'int answer();\n');
      write('GlistEngine/engine/core/gEngine.cpp', '#include "gEngine.h"\n#include "gMade.h"\nint answer() { return MADE + GLIST; }\n');
      write('myglistapps/One/CMakeLists.txt', [
        'cmake_minimum_required(VERSION 3.10.2)', 'set(APP_NAME One)', 'set(APP_DIR ${CMAKE_SOURCE_DIR})', 'project(${APP_NAME} CXX)',
        'set(ENGINE_DIR ${APP_DIR}/../../GlistEngine/engine)', 'include(${ENGINE_DIR}/CMakeLists.txt)',
        'add_executable(${APP_NAME} ${APP_DIR}/src/main.cpp)', 'include_directories(${APP_NAME} PRIVATE ${APP_DIR}/src)',
        'target_link_libraries(${APP_NAME} PRIVATE GlistEngine)', '',
      ].join('\n'));
      write('myglistapps/One/src/main.cpp', '#include "gEngine.h"\nint main() { return answer() == 2 ? 0 : 1; }\n');
      cpSync(path.join(workspace, 'myglistapps', 'One'), path.join(workspace, 'myglistapps', 'Two'), { recursive: true });
      write('myglistapps/Two/CMakeLists.txt', readFileSync(path.join(workspace, 'myglistapps', 'One', 'CMakeLists.txt'), 'utf8').replace('APP_NAME One', 'APP_NAME Second'));

      const program = path.join(root, 'ccache');
      writeFileSync(program, fakeCcache(log), { mode: 0o755 });
      const build = async (name, cached = true) => {
        const project = path.join(workspace, 'myglistapps', name);
        const folder = path.join(project, '_build', 'Release');
        writeFileSync(log, '');
        execFileSync('cmake', ['-G', 'Unix Makefiles', '-S', project, '-B', folder, '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON', ...await cacheArguments(home, folder, cached ? program : null)], { stdio: 'pipe' });
        execFileSync('cmake', ['--build', folder, '--clean-first'], { stdio: 'pipe' });
        const lines = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
        return { project, folder, engine: lines.filter((line) => line.endsWith('gEngine.cpp')), own: lines.filter((line) => line.endsWith('main.cpp')) };
      };
      const one = await build('One');
      const two = await build('Two');
      for (const { project, engine, own, folder } of [one, two]) {
        assert.deepEqual([engine.length, own.length], [1, 1], 'every file compiles through it');
        assert.ok(engine[0].includes(`base_dir=${project} hash_dir=false `), engine[0]);
        assert.ok(!own[0].includes('base_dir=') && !own[0].includes('hash_dir='), own[0]);
        assert.ok(own[0].includes(`-c ${project}/src/main.cpp`));
        assert.ok(!engine[0].includes('/../../'), engine[0]);
        assert.ok(engine[0].includes(`-include ${workspace}/GlistEngine/engine/core/gTargetDefines.h`));
        assert.ok(!readFileSync(path.join(folder, 'compile_commands.json'), 'utf8').includes('cache_dir='), 'clangd is given the compiler, not ccache');
      }
      // With the project's folder taken as relative, as ccache does, the two are one command.
      const shared = ({ project, engine }) => engine[0].split(project).join('');
      assert.equal(shared(one), shared(two));

      // Flags of an app's own reach the engine's command, which ccache then takes as another.
      const cmake = path.join(two.project, 'CMakeLists.txt');
      const plain = readFileSync(cmake, 'utf8');
      writeFileSync(cmake, plain.replace('set(ENGINE_DIR', 'add_compile_definitions(MODE=7)\nset(ENGINE_DIR'));
      const flagged = await build('Two');
      assert.ok(flagged.engine[0].includes('-DMODE=7'), flagged.engine[0]);
      assert.notEqual(shared(flagged), shared(one));
      writeFileSync(cmake, plain);
      assert.equal(shared(await build('Two')), shared(one));

      // Turned off, the same folder builds without; on again, with.
      const off = await build('One', false);
      assert.deepEqual([off.engine, off.own], [[], []]);
      assert.deepEqual((await build('One')).engine, one.engine);
    } else console.log('No CMake, make or C++ compiler: what CMake makes of it was not checked.');
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('Build cache tests passed.');
