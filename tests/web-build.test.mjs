import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  appName, emscriptenToolchain, emsdkEnvironment, findEmsdk, webConfigureArgs, webOutputs, webPage, webProjectInclude, webTabPage,
} from '../src/web-build.ts';
import { createWebServer } from '../src/web-serve.ts';

// Run Web Version: the SDK found, its environment, the app's name, how the web
// build is configured, and its page served on this computer only, as files,
// never outside its folder. Run with jiti.

const root = mkdtempSync(path.join(tmpdir(), 'gs-web-test-'));
const get = (port, url, method = 'GET') => new Promise((resolve, reject) => {
  const request = http.request({ host: '127.0.0.1', port, path: url, method }, (response) => {
    const chunks = [];
    response.on('data', (chunk) => chunks.push(chunk));
    response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], cache: response.headers['cache-control'], body: Buffer.concat(chunks).toString() }));
  });
  request.on('error', reject);
  request.end();
});

try {
  // The app's name, which the page is named after.
  assert.equal(appName('cmake_minimum_required(VERSION 3.10.2)\n\nset(APP_NAME GlistApp)\nproject(${APP_NAME})\n'), 'GlistApp');
  assert.equal(appName('  set( APP_NAME   Neon_Dodger )'), 'Neon_Dodger');
  assert.equal(appName('# set(APP_NAME Old)\nset(APP_NAME New)'), 'New', 'not a commented-out one');
  assert.equal(appName('project(Something)'), null);

  // An SDK counts once activated: its toolchain file and its configuration.
  {
    const sdk = (name, activated = true) => {
      const folder = path.join(root, name);
      mkdirSync(path.dirname(emscriptenToolchain(folder)), { recursive: true });
      writeFileSync(emscriptenToolchain(folder), '');
      if (activated) writeFileSync(path.join(folder, '.emscripten'), '');
      return folder;
    };
    const named = sdk('named');
    const own = sdk('own');
    const unactivated = sdk('cloned', false);
    assert.equal(findEmsdk([undefined, unactivated, own, named]), own, 'the first activated one');
    assert.equal(findEmsdk([named, own]), named);
    assert.equal(findEmsdk([unactivated, path.join(root, 'none')]), null);
    // What emsdk_env sets: emcc and the SDK's Node before the rest of PATH.
    mkdirSync(path.join(own, 'node', '22.16.0_64bit', 'bin'), { recursive: true });
    const environment = emsdkEnvironment(own, ['/usr/bin', '/bin'].join(path.delimiter));
    assert.equal(environment.EMSDK, own);
    assert.equal(environment.EM_CONFIG, path.join(own, '.emscripten'));
    assert.deepEqual(environment.PATH.split(path.delimiter), [
      path.join(own, 'upstream', 'emscripten'), path.join(own, 'node', '22.16.0_64bit', 'bin'), '/usr/bin', '/bin',
    ]);
    assert.deepEqual(emsdkEnvironment(named, '').PATH.split(path.delimiter), [path.join(named, 'upstream', 'emscripten')], 'no Node of its own');
  }

  // Configured as Glist's web builds are: Emscripten's toolchain, gipWebGL
  // added by the project include, one wasm module, the assets packed from beside the build.
  {
    const args = webConfigureArgs('/g/myglistapps/App', '/g/myglistapps/App/_build/Web', '/sdk', true, 'MinGW Makefiles');
    assert.deepEqual(args.slice(0, 4), ['-S', '/g/myglistapps/App', '-B', '/g/myglistapps/App/_build/Web']);
    for (const wanted of [
      '-DCMAKE_BUILD_TYPE=Release', `-DCMAKE_TOOLCHAIN_FILE=${emscriptenToolchain('/sdk')}`,
      `-DCMAKE_PROJECT_INCLUDE=${path.join('/g/myglistapps/App/_build/Web', 'glist-studio-web.cmake')}`,
      '-DBUILD_SHARED_LIBS=OFF', '-DASSIMP_BUILD_ZLIB=ON', '-DCMAKE_EXE_LINKER_FLAGS=--preload-file assets@/assets',
    ]) assert.ok(args.includes(wanted), wanted);
    assert.deepEqual(args.slice(-2), ['-G', 'MinGW Makefiles']);
    const bare = webConfigureArgs('/a', '/a/_build/Web', '/sdk', false);
    assert.equal(bare.some((arg) => arg.includes('preload')), false, 'no assets, nothing packed');
    assert.equal(bare.includes('-G'), false);
    assert.match(webProjectInclude, /if\(EMSCRIPTEN\)\s+list\(APPEND PLUGINS gipWebGL\)\s+endif\(\)/);
    assert.deepEqual(webOutputs('App'), ['App.html', 'App.js', 'App.wasm', 'App.data']);
  }

  // The page in the studio's tab: Emscripten's own gives way to the app's, one the
  // project makes stays, and what tells the studio what it prints comes first.
  {
    const emscripten = '<!doctypehtml><html lang=en-us><head><meta charset=utf-8><title>Emscripten</title></head><body><div class=emscripten_border></div><script async src=App.js></script></body></html>';
    const page = webTabPage(emscripten, 'A &amp; B', 'App');
    assert.match(page, /<title>A &amp; B<\/title>/);
    assert.ok(!page.includes('emscripten_border'));
    assert.ok(page.indexOf('glistStudioOutput') > 0 && page.indexOf('glistStudioOutput') < page.indexOf('App.js'));
    assert.ok(!webPage(emscripten, 'A', 'App', false).includes('glistStudioOutput'), 'an exported page tells nobody');
    const own = '<html><head lang="x"><title>Mine</title></head><header>Hi</header><script src="App.js"></script></html>';
    assert.match(webTabPage(own, 'App', 'App'), /^<html><head lang="x">\n<script>[^]*glistStudioOutput[^]*<\/script><title>App<\/title><\/head><header>Hi/);
    assert.match(webTabPage('<canvas></canvas><script src="App.js"></script>', 'App', 'App'), /^<canvas><\/canvas><script>[^]*<\/script><script src="App\.js">/);

    // Its script, in a page's place: the first line at once, the next ones together, and nothing outside a frame.
    const script = /<script>([^]*?)<\/script>/.exec(webTabPage(own, 'App', 'App'))[1];
    const sent = [];
    const listeners = {};
    const quiet = { log: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
    const place = (parent) => {
      const window = {};
      new Function('window', 'parent', 'console', 'addEventListener', script)(window, parent ?? window, quiet, (name, run) => { listeners[name] = run; });
    };
    place(null);
    assert.deepEqual(Object.keys(listeners), []);
    const studio = { postMessage: (message) => sent.push(message.glistStudioOutput ?? message) };
    place(studio);
    quiet.log('one', 1);
    assert.deepEqual(sent, ['one 1\n']);
    quiet.error('two');
    listeners.error({ message: 'Uncaught RuntimeError: unreachable' });
    listeners.unhandledrejection({ reason: new Error('gone') });
    await new Promise((resolve) => { setTimeout(resolve, 120); });
    assert.deepEqual(sent, ['one 1\n', 'two\nUncaught RuntimeError: unreachable\nError: gone\n']);
    listeners.message({ source: {}, data: { glistStudioAsks: true } });
    listeners.message({ source: studio, data: null });
    listeners.message({ source: studio, data: { glistStudioAsks: true } });
    assert.deepEqual(sent.slice(2), [{ glistStudioHere: true }], 'asked by the studio, it is there');
  }

  // The page served: each file with its type, never cached, nothing outside the folder.
  {
    const first = path.join(root, 'site-1');
    const second = path.join(root, 'site-2');
    mkdirSync(path.join(first, 'assets'), { recursive: true });
    mkdirSync(second, { recursive: true });
    writeFileSync(path.join(first, 'App.html'), '<html>one</html>');
    writeFileSync(path.join(first, 'App.wasm'), Buffer.from([0, 97, 115, 109]));
    writeFileSync(path.join(first, 'App.js'), 'var Module;');
    writeFileSync(path.join(first, 'assets', 'my image.png'), 'png');
    writeFileSync(path.join(root, 'secret.txt'), 'secret');
    writeFileSync(path.join(second, 'App.html'), '<html>two</html>');
    const server = createWebServer();
    try {
      const port = await server.serve(first);
      const page = await get(port, '/App.html');
      assert.deepEqual([page.status, page.type, page.cache, page.body], [200, 'text/html; charset=utf-8', 'no-store', '<html>one</html>']);
      assert.equal((await get(port, '/App.wasm')).type, 'application/wasm', 'streamed compilation needs it');
      assert.equal((await get(port, '/App.js')).type, 'text/javascript; charset=utf-8');
      assert.equal((await get(port, '/assets/my%20image.png')).body, 'png');
      assert.deepEqual([(await get(port, '/App.html', 'HEAD')).status, (await get(port, '/App.html', 'HEAD')).body], [200, '']);
      assert.equal((await get(port, '/App.html', 'POST')).status, 405);
      assert.equal((await get(port, '/missing.js')).status, 404);
      assert.equal((await get(port, '/assets')).status, 404, 'a folder is no file');
      for (const sneaky of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt', '/%00']) {
        const answer = await get(port, sneaky);
        assert.notEqual(answer.body, 'secret', sneaky);
        assert.equal(answer.status, 404, sneaky);
      }
      // The next build's folder, on the same port.
      assert.equal(await server.serve(second), port);
      assert.equal((await get(port, '/App.html')).body, '<html>two</html>');
    } finally {
      server.stop();
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('Web build tests passed.');
