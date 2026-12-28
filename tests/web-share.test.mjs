import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installedProgram, installProgram } from '../src/pinned-program.ts';
import { cloudflared, cloudflaredArgs, cloudflaredBuild, cloudflaredEnvironment, cloudflaredProblem, createShare } from '../src/web-share.ts';
import { alive, fakeHost, fakeInternet, fakeRuns, writeFakeCloudflared } from './e2e/fake-cloudflared.mjs';

// Share Online, with a stand-in for cloudflared and nothing put online: the
// steps to a link, that the link gives the app and nothing else, a new build
// under the same link, and everything that can go wrong on the way: whatever
// it is, cloudflared and the server behind the link are gone after. Run with jiti.

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gs-web-share-')));
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const until = async (what, look, limit = 8000) => {
  for (const end = Date.now() + limit; Date.now() < end; await wait(20)) if (await look()) return;
  assert.fail(`Not in time: ${what}`);
};
const times = { link: 1500, connect: 700, open: 700, again: 30, watch: 60 };
const site = (name, text) => {
  const folder = path.join(root, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'index.html'), `<html>${text}</html>`);
  writeFileSync(path.join(folder, 'My App.wasm'), Buffer.from([0, 97, 115, 109]));
  return folder;
};
const one = site('one', 'one');
const two = site('two', 'two');

let made = 0;
const setUp = (mode = '', options = {}) => {
  made += 1;
  const folder = path.join(root, `stand-in-${made}`);
  const program = writeFakeCloudflared(path.join(folder, 'cloudflared'), folder);
  const behave = (now) => writeFileSync(path.join(folder, 'mode'), now);
  behave(mode);
  const states = [];
  const share = createShare({
    changed: (state) => states.push(state), program: async () => program, settings: path.join(folder, 'settings'), ask: fakeInternet(folder), times, ...options,
  });
  // Nothing left of it.
  const gone = async () => {
    const run = fakeRuns(folder).at(-1);
    if (!run) return;
    await until('cloudflared ends', () => !alive(run.pid));
    await assert.rejects(fetch(run.url), 'its port is closed');
  };
  return { share, states, folder, behave, gone, run: () => fakeRuns(folder).at(-1) };
};

try {
  for (const computer of ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']) {
    const build = cloudflaredBuild(...computer.split('-'));
    assert.ok(build && /^[0-9a-f]{64}$/.test(build.sha256) && build.size > 1e7, computer);
    assert.equal(build.program.endsWith('.exe'), computer.startsWith('win32'), computer);
  }
  assert.equal(cloudflaredBuild('linux', 'ia32'), null);
  assert.match(cloudflared.source, /^https:\/\/github\.com\/cloudflare\/cloudflared\/releases\/download\/[\d.]+\/$/);

  // Settings of its own only.
  assert.deepEqual(cloudflaredEnvironment({ PATH: '/bin', TUNNEL_URL: 'http://localhost:22', tunnel_token: 'x', NO_AUTOUPDATE: '1', HOME: '/home/ada' }), { PATH: '/bin', HOME: '/home/ada' });
  assert.deepEqual(cloudflaredArgs('/x/own.yml', 4567).slice(0, 6), ['--config', '/x/own.yml', 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:4567']);
  assert.equal(cloudflaredProblem('2026-12-28T10:00:00Z INF Requesting new quick Tunnel\n2026-12-28T10:00:01Z ERR it broke here\n2026-12-28T10:00:02Z INF bye\n'), 'it broke here');
  assert.equal(cloudflaredProblem('failed to request quick Tunnel: dial tcp: no such host\n'), 'failed to request quick Tunnel: dial tcp: no such host');
  assert.equal(cloudflaredProblem(''), '');

  // The stand-in is a shell script.
  if (process.platform !== 'win32') {
    // Installed from a release: the program itself, as for Windows and Linux, or in an archive, as for macOS.
    {
      const release = path.join(root, 'release');
      const contents = '#!/bin/sh\nexit 0\n';
      mkdirSync(release);
      writeFileSync(path.join(release, 'cloudflared-plain'), contents);
      writeFileSync(path.join(release, 'cloudflared'), contents, { mode: 0o755 });
      execFileSync('tar', ['-czf', path.join(release, 'cloudflared.tgz'), '-C', release, 'cloudflared']);
      const server = http.createServer((request, response) => response.end(readFileSync(path.join(release, path.basename(request.url)))));
      await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
      try {
        for (const file of ['cloudflared-plain', 'cloudflared.tgz']) {
          const bytes = readFileSync(path.join(release, file));
          const build = { file, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, program: 'cloudflared' };
          const wanted = { ...cloudflared, version: '1.0', source: `http://127.0.0.1:${server.address().port}/`, build };
          const home = path.join(root, `home-${file}`);
          assert.equal(installedProgram(home, wanted), null);
          const program = await installProgram(home, wanted);
          assert.equal(program, path.join(home, 'cloudflared', '1.0', 'cloudflared'));
          assert.deepEqual([installedProgram(home, wanted), readFileSync(program, 'utf8')], [program, contents]);
          assert.deepEqual(readdirSync(path.dirname(program)).sort(), ['.installed', 'cloudflared'], file);
          await assert.rejects(installProgram(path.join(root, `other-${file}`), { ...wanted, build: { ...build, sha256: '0'.repeat(64) } }), 'not the pinned one');
          assert.equal(installedProgram(path.join(root, `other-${file}`), wanted), null);
        }
      } finally {
        server.close();
        server.closeAllConnections();
      }
    }

    // Shared: each step in turn, and the link gives the app.
    {
      process.env.TUNNEL_URL = 'http://localhost:22';
      let folder = one;
      const { share, states, behave, gone, run } = setUp();
      assert.deepEqual([share.state(), states.length, run()], [{ status: 'off' }, 0, undefined], 'nothing starts by itself');
      await share.start('My App', async () => folder);
      delete process.env.TUNNEL_URL;
      assert.deepEqual(states.map(({ status, step }) => step ?? status), ['download', 'connect', 'open', 'on']);
      assert.deepEqual(share.state(), { status: 'on', name: 'My App', url: `https://${fakeHost}`, connected: true, reached: true });
      const { url, args, tunnel, pid } = run();
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
      assert.deepEqual(tunnel, [], 'no settings from variables');
      assert.doesNotMatch(readFileSync(args[1], 'utf8'), /ingress|url|tunnel:/);
      const page = await fetch(`${url}/`);
      assert.deepEqual([page.status, await page.text(), page.headers.get('x-robots-tag')], [200, '<html>one</html>', 'noindex']);
      assert.equal((await fetch(`${url}/My%20App.wasm`)).status, 200);
      assert.equal((await fetch(`${url}/..%2ftwo%2findex.html`)).status, 404, 'nothing beside it');

      await share.start('Again', async () => two);
      assert.equal(share.state().name, 'My App', 'one share at a time');

      folder = two;
      await share.update();
      assert.equal(await (await fetch(`${url}/`)).text(), '<html>two</html>', 'a new build, under the same link');

      behave('blocked');
      await until('the lost connection is told', () => !share.state().connected);
      assert.equal(share.state().status, 'on');
      behave('');
      await until('and that it is back', () => share.state().connected);

      share.stop();
      assert.deepEqual(share.state(), { status: 'off' });
      await gone();
      assert.ok(!alive(pid));
      const count = states.length;
      await wait(150);
      assert.equal(states.length, count, 'nothing is told after');
      share.stop();
      await share.update();

      // And shared once more.
      await share.start('My App', async () => one);
      assert.equal(share.state().status, 'on');
      share.stop();
      await gone();
    }

    // What goes wrong, and what is told.
    for (const [mode, problem, detail] of [
      ['refused', 'shareNoLink', /429 Too Many Requests/], ['silent', 'shareNoLink', /^$/], ['odd', 'shareNoLink', /example\.com/],
      ['elsewhere', 'shareWrongPort', /localhost:9999/], ['more', 'shareWrongPort', /http_status:404/], ['blocked', 'shareNoConnection', /^$/],
    ]) {
      const { share, states, gone } = setUp(mode);
      await share.start('App', async () => one);
      assert.equal(share.state().status, 'off', mode);
      assert.equal(share.state().problem, problem, mode);
      assert.match(share.state().detail, detail, mode);
      assert.ok(!states.some(({ status, url }) => status === 'on' || url), `${mode}: never a link`);
      await gone();
    }

    // Nothing to serve, or no cloudflared: it is never started.
    {
      const missing = setUp();
      await missing.share.start('App', async () => { throw new Error('no such folder'); });
      assert.deepEqual([missing.share.state().problem, missing.share.state().detail, missing.run()], ['shareLocalFailed', 'no such folder', undefined]);
      const empty = path.join(root, 'empty');
      mkdirSync(empty);
      await missing.share.start('App', async () => empty);
      assert.deepEqual([missing.share.state().problem, missing.run()], ['shareLocalFailed', undefined], 'no page');
      const undone = setUp('', { program: async () => { throw new Error('HTTP 503'); } });
      await undone.share.start('App', async () => one);
      assert.deepEqual([undone.share.state().problem, undone.share.state().detail, undone.run()], ['shareDownloadFailed', 'HTTP 503', undefined]);
    }

    // The link answers with something else, as a network that blocks it does: shared, and told so.
    {
      const { share, gone } = setUp('', { ask: async () => new Response('This site is blocked') });
      await share.start('App', async () => one);
      assert.deepEqual([share.state().status, share.state().connected, share.state().reached], ['on', true, false]);
      share.stop();
      await gone();
    }

    // Ended by itself.
    {
      const { share, behave, gone } = setUp();
      await share.start('App', async () => one);
      behave('dies');
      await until('its end is told', () => share.state().status === 'off');
      assert.deepEqual([share.state().problem, share.state().detail], ['shareEnded', 'the tunnel broke']);
      await gone();
    }

    // Stopped on the way: while it downloads, and while it connects.
    {
      let signal;
      const { share, run } = setUp('', { program: (given) => { signal = given; return new Promise((resolve, reject) => { given.addEventListener('abort', () => reject(given.reason)); }); } });
      const starting = share.start('App', async () => one);
      share.stop();
      await starting;
      assert.ok(signal.aborted);
      assert.deepEqual([share.state(), run()], [{ status: 'off' }, undefined]);

      const connecting = setUp('blocked', { times: { ...times, connect: 20_000 } });
      const started = connecting.share.start('App', async () => one);
      await until('it connects', () => connecting.run());
      connecting.share.stop();
      await started;
      assert.deepEqual(connecting.share.state(), { status: 'off' });
      await connecting.gone();
    }

    // The backend killed: cloudflared does not outlive it.
    {
      const folder = path.join(root, 'orphan');
      const program = writeFakeCloudflared(path.join(folder, 'cloudflared'), folder);
      const repo = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
      const script = path.join(repo, 'tests', 'e2e', `.share-orphan-${process.pid}.mjs`);
      writeFileSync(script, `
import { createShare } from '../../src/web-share.ts';
import { fakeInternet } from './fake-cloudflared.mjs';
const share = createShare({ changed: () => undefined, program: async () => ${JSON.stringify(program)}, settings: ${JSON.stringify(path.join(folder, 'settings'))}, ask: fakeInternet(${JSON.stringify(folder)}) });
await share.start('App', async () => ${JSON.stringify(one)});
console.log(share.state().status);
setInterval(() => undefined, 1000);
`);
      try {
        const backend = spawn(process.execPath, [path.join(repo, 'node_modules', 'jiti', 'lib', 'jiti-cli.mjs'), script], { stdio: ['ignore', 'pipe', 'inherit'] });
        let output = '';
        backend.stdout.on('data', (data) => { output += data; });
        await until('the backend shares', () => /on/.test(output), 20_000);
        const { pid } = fakeRuns(folder).at(-1);
        assert.ok(alive(pid));
        backend.kill('SIGKILL');
        await until('cloudflared ends with it', () => !alive(pid));
      } finally {
        rmSync(script, { force: true });
      }
    }
    assert.ok(existsSync(one) && readdirSync(one).length === 2, 'the app\'s files are left alone');
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('Sharing tests passed.');
