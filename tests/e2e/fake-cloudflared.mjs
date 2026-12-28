// A stand-in for cloudflared, so that sharing (src/web-share.ts) is tested with
// nothing put online: it tells about itself where and as the real one does (its
// metrics server, with /config, /quicktunnel and /ready), and what the internet
// would answer for its link comes from the port it was given. For
// tests/web-share.test.mjs, and installed in a flow's workspace. A folder holds
// how it is to behave (mode) and what it was started with (runs).
import fs from 'node:fs';
import path from 'node:path';

const pinned = JSON.parse(fs.readFileSync(new URL('../../src/cloudflared-builds.json', import.meta.url), 'utf8'));
export const fakeHost = 'stand-in-for-a-test.trycloudflare.com';

const source = (folder) => `
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const folder = ${JSON.stringify(folder)};
const args = process.argv.slice(2);
if (args[0] === '--version') process.exit(0);
const mode = () => { try { return fs.readFileSync(path.join(folder, 'mode'), 'utf8'); } catch { return ''; } };
const url = args[args.indexOf('--url') + 1];
fs.appendFileSync(path.join(folder, 'runs'), JSON.stringify({ pid: process.pid, args, url, tunnel: Object.keys(process.env).filter((name) => name.startsWith('TUNNEL_')) }) + '\\n');
const say = (level, text) => process.stderr.write(new Date().toISOString() + ' ' + level + ' ' + text + '\\n');
if (mode() === 'refused') { say('ERR', 'failed to request quick Tunnel: 429 Too Many Requests'); process.exit(1); }
if (mode() === 'silent') setInterval(() => undefined, 1000);
else {
  const server = http.createServer((request, response) => {
    const service = mode() === 'elsewhere' ? 'http://localhost:9999' : url;
    const answers = {
      '/config': { version: 0, config: { ingress: [{ service }, ...(mode() === 'more' ? [{ service: 'http_status:404' }] : [])] } },
      '/quicktunnel': { hostname: mode() === 'odd' ? 'example.com' : ${JSON.stringify(fakeHost)} },
      '/ready': { status: 200 },
    };
    response.writeHead(!answers[request.url] ? 404 : request.url === '/ready' && mode() === 'blocked' ? 503 : 200).end(JSON.stringify(answers[request.url] ?? {}));
  });
  server.listen(0, '127.0.0.1', () => say('INF', 'Starting metrics server on 127.0.0.1:' + server.address().port + '/metrics'));
  setInterval(() => { if (mode() === 'dies') { say('ERR', 'the tunnel broke'); process.exit(1); } }, 50);
}
`;

// Writes it, and gives its path. A shell script, so not on Windows.
export const writeFakeCloudflared = (program, folder) => {
  fs.mkdirSync(folder, { recursive: true });
  fs.mkdirSync(path.dirname(program), { recursive: true });
  const script = path.join(folder, 'stand-in.cjs');
  fs.writeFileSync(script, source(folder));
  fs.writeFileSync(program, `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`, { mode: 0o755 });
  return program;
};

export const fakeRuns = (folder) => {
  try { return fs.readFileSync(path.join(folder, 'runs'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)); } catch { return []; }
};
export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// What the internet answers for the link while the last one started runs: the
// port it was given does. Everything else goes to `real`, if there is one.
export const fakeInternet = (folder, real) => async (address, options) => {
  const url = new URL(address);
  if (url.hostname === 'cloudflare-dns.com') return new Response(JSON.stringify({ Answer: [{ data: '192.0.2.1' }] }));
  if (url.hostname === fakeHost) {
    const run = fakeRuns(folder).at(-1);
    if (!run || !alive(run.pid)) return new Response('', { status: 530 });
    return fetch(new URL(url.pathname, run.url), options);
  }
  if (!real) throw new Error(`No test may ask ${url.hostname}.`);
  return real(address, options);
};

// Where a flow's stand-in keeps its folder, and installed there as pinned-program.ts installs the real one.
export const fakeFolder = (studio) => path.join(studio, 'cloudflared-stand-in');
export const installFakeCloudflared = (studio) => {
  const build = pinned.builds[`${process.platform}-${process.arch}`];
  const installed = path.join(studio, 'cloudflared', pinned.version);
  writeFakeCloudflared(path.join(installed, ...build.program.split('/')), fakeFolder(studio));
  fs.writeFileSync(path.join(installed, '.installed'), 'stand-in\n');
  return fakeFolder(studio);
};
