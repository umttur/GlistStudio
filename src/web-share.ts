import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import pinned from './cloudflared-builds.json';
import type { PinnedBuild, PinnedProgram } from './pinned-program';
import { createWebServer } from './web-serve';

// Share Online: the web build, open to anyone with its link while it is shared,
// through a tunnel of Cloudflare's that needs no account (cloudflared's quick
// tunnels, https://developers.cloudflare.com/tunnel/). cloudflared, on this
// computer, passes what is asked of the link on to one port here, so what is
// behind that port is what the world sees:
//
// - It is a server of its own, with a copy of the page's files and nothing else
//   (the build folder has CMake's files, which name this computer's folders).
// - Before cloudflared starts, the server is asked for the page and must answer
//   with it and with this share's own mark.
// - cloudflared gets settings of its own only. With a config file or variables
//   of the person's, it would share what those say. It is asked what it passes
//   on, and ended at once if that is not this port alone.
// - Last, the link itself is opened, and has to give the page with the mark.
//
// Nothing here needs Electron.

export const cloudflaredBuild = (platform: string = process.platform, arch: string = process.arch): PinnedBuild | null =>
  (pinned.builds as Partial<Record<string, PinnedBuild>>)[`${platform}-${arch}`] ?? null;

export const cloudflared: PinnedProgram = {
  name: 'cloudflared',
  version: pinned.version,
  source: `https://github.com/${pinned.repository}/releases/download/${pinned.version}/`,
  build: cloudflaredBuild(),
  starts: (program) => new Promise((resolve) => {
    try {
      const child = spawn(program, ['--version'], { windowsHide: true, stdio: 'ignore', timeout: 15_000 });
      child.once('error', () => resolve(false)).once('exit', (code) => resolve(code === 0));
    } catch { resolve(false); }
  }),
};

export const cloudflaredArgs = (config: string, port: number): string[] => [
  '--config', config, 'tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`, '--metrics', '127.0.0.1:0', '--grace-period', '1s',
];

// cloudflared takes every one of its settings from a variable too.
export const cloudflaredEnvironment = (environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(environment).filter(([name]) => !/^(TUNNEL_|NO_TLS_VERIFY$|NO_AUTOUPDATE$|DIAL_EDGE_TIMEOUT$|LOCAL_SSH_PORT$)/i.test(name)));

// What went wrong, from the last line that says so, without its time.
export const cloudflaredProblem = (log: string): string => {
  const lines = log.split(/\r?\n/).filter((line) => / ERR |^failed |^error/i.test(line));
  return (lines.at(-1) ?? '').replace(/^\S+Z\s+ERR\s+/, '').trim().slice(0, 300);
};

// On macOS and Linux a program outlives the one that started it. This one must
// not: should the studio's backend end in any way, the pipe it holds closes,
// and the shell in between ends cloudflared. (On Windows it ends with it.)
const guard = 'exec 3<&0; "$@" </dev/null & tunnel=$!; (read -r _ <&3; kill "$tunnel") 2>/dev/null & guard=$!; wait "$tunnel"; code=$?; kill "$guard" 2>/dev/null; exit "$code"';

interface Tunnel {
  // Where cloudflared tells about itself, once it does.
  metrics: Promise<string>;
  // What it wrote, once it has ended.
  ended: Promise<string>;
  end(): void;
}

const startTunnel = (program: string, args: string[]): Tunnel => {
  const env = cloudflaredEnvironment(process.env);
  const windows = process.platform === 'win32';
  const child: ChildProcess = windows ? spawn(program, args, { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    : spawn('/bin/sh', ['-c', guard, 'sh', program, ...args], { env, detached: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let log = '';
  let over = false;
  const metrics = new Promise<string>((resolve) => {
    child.stderr?.setEncoding('utf8').on('data', (text: string) => {
      log = (log + text).slice(-20_000);
      const address = /metrics server on (127\.0\.0\.1:\d+)/.exec(log)?.[1];
      if (address) resolve(`http://${address}`);
    });
  });
  const ended = new Promise<string>((resolve) => {
    child.once('error', (error) => { over = true; resolve(`error: ${error.message}`); });
    // Once all it wrote has been read, too.
    child.once('close', () => { over = true; resolve(log); });
  });
  child.stdin?.on('error', () => undefined);
  return {
    metrics,
    ended,
    end: () => {
      if (over) return;
      if (windows) { child.kill(); return; }
      child.stdin?.end();
      setTimeout(() => { if (!over && child.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Gone meanwhile. */ } } }, 3000).unref();
    },
  };
};

// Told in the studio's language by studio.ts, under these names.
export type ShareProblem = 'shareNoProgram' | 'shareDownloadFailed' | 'shareLocalFailed' | 'shareNoLink' | 'shareWrongPort' | 'shareNoConnection' | 'shareEnded';
export class ShareFailed extends Error {
  constructor(readonly problem: ShareProblem, readonly detail = '') { super(problem); }
}
const failed = (problem: ShareProblem) => (error: unknown): never => {
  throw error instanceof ShareFailed ? error : new ShareFailed(problem, error instanceof Error ? error.message : String(error));
};

export type ShareState = Omit<GlistShare, 'problem'> & { problem?: ShareProblem };

export interface ShareOptions {
  // Each change, for the window.
  changed(state: ShareState): void;
  // cloudflared, downloaded first if need be; progress is a share of 1.
  program(signal: AbortSignal, progress: (part: number) => void): Promise<string>;
  // An empty folder for cloudflared's settings.
  settings: string;
  // Web requests that leave this computer; a test has its own.
  ask?: typeof fetch;
  // How long each wait may take and between two tries, in milliseconds.
  times?: { link: number; connect: number; open: number; again: number; watch: number };
}

const markName = 'X-Glist-Studio-Share';

export const createShare = ({ changed, program, settings, ask = fetch, times = { link: 40_000, connect: 45_000, open: 12_000, again: 1000, watch: 5000 } }: ShareOptions) => {
  let state: ShareState = { status: 'off' };
  // Ends the share there is, if any.
  let finish: ((problem?: ShareFailed) => void) | null = null;
  // Gives the folder of the files' newest copy.
  let copy: (() => Promise<string>) | null = null;
  let serveAgain: ((folder: string) => Promise<unknown>) | null = null;

  const become = (next: ShareState): void => { state = next; changed(state); };

  const start = async (name: string, copyFiles: () => Promise<string>): Promise<void> => {
    if (finish) return;
    const over = new AbortController();
    const mark = randomBytes(12).toString('hex');
    // Nobody but the people it is sent to should find it.
    const server = createWebServer({ [markName]: mark, 'X-Robots-Tag': 'noindex' });
    let tunnel: Tunnel | null = null;
    let timer: NodeJS.Timeout | undefined;
    finish = (problem) => {
      finish = null;
      copy = null;
      serveAgain = null;
      clearTimeout(timer);
      over.abort();
      // The door first, then what is behind it.
      tunnel?.end();
      server.stop();
      become(problem ? { status: 'off', name, problem: problem.problem, detail: problem.detail } : { status: 'off' });
    };
    const here = (): void => over.signal.throwIfAborted();
    const step = (at: NonNullable<ShareState['step']>, progress?: number): void => become({ status: 'starting', name, step: at, ...(progress === undefined ? {} : { progress }) });
    const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
    // Asks until there is an answer: null once the time is over.
    const until = async <T>(limit: number, look: () => Promise<T | null>): Promise<T | null> => {
      for (const from = Date.now(); Date.now() - from < limit; await pause(times.again)) {
        here();
        const found = await look().catch((): null => null);
        if (found !== null) return found;
      }
      here();
      return null;
    };
    const quickly = (): AbortSignal => AbortSignal.any([over.signal, AbortSignal.timeout(8000)]);

    try {
      step('download');
      const cloudflaredProgram = await program(over.signal, (part) => { if (!over.signal.aborted) step('download', part); });
      here();

      // With the check that this computer serves the app, before there is any link.
      step('connect');
      const folder = await copyFiles().catch(failed('shareLocalFailed'));
      const port = await server.serve(folder).catch(failed('shareLocalFailed'));
      const local = `http://127.0.0.1:${port}`;
      await (async () => {
        const page = await fetch(`${local}/`, { signal: quickly() });
        if (!page.ok || page.headers.get(markName) !== mark) throw new Error(`127.0.0.1:${port}: ${page.status}`);
        if (await page.text() !== await fs.readFile(path.join(folder, 'index.html'), 'utf8')) throw new Error(`127.0.0.1:${port}: index.html`);
        for (const file of await fs.readdir(folder)) {
          const answer = await fetch(`${local}/${encodeURIComponent(file)}`, { method: 'HEAD', signal: quickly() });
          if (!answer.ok || Number(answer.headers.get('content-length')) !== (await fs.stat(path.join(folder, file))).size) throw new Error(`127.0.0.1:${port}: ${file}`);
        }
      })().catch(failed('shareLocalFailed'));
      here();
      copy = copyFiles;
      serveAgain = server.serve;

      await fs.mkdir(settings, { recursive: true });
      const config = path.join(settings, 'glist-studio.yml');
      await fs.writeFile(config, '# Written by Glist Studio, so that cloudflared shares what it is told to and nothing else.\nno-autoupdate: true\n');
      here();
      const running = startTunnel(cloudflaredProgram, cloudflaredArgs(config, port));
      tunnel = running;
      const died = running.ended.then((log): never => { throw new ShareFailed(state.status === 'on' ? 'shareEnded' : 'shareNoLink', cloudflaredProblem(log)); });
      died.catch((problem: ShareFailed) => { if (!over.signal.aborted) finish?.(problem); });
      const about = await Promise.race([running.metrics, died, pause(times.link).then((): null => null)]);
      here();
      if (!about) throw new ShareFailed('shareNoLink');
      const forwards = await until(5000, async () => (await (await fetch(`${about}/config`, { signal: quickly() })).json()) as { config?: { ingress?: Array<{ service?: string }> } });
      const services = forwards?.config?.ingress?.map((entry) => entry.service) ?? [];
      if (services.length !== 1 || services[0] !== local) throw new ShareFailed('shareWrongPort', services.join(', '));
      const { hostname } = await until(5000, async () => (await (await fetch(`${about}/quicktunnel`, { signal: quickly() })).json()) as { hostname?: string }) ?? {};
      if (!hostname || !/^[a-z0-9-]+\.trycloudflare\.com$/.test(hostname)) throw new ShareFailed('shareNoLink', hostname ?? '');
      const url = `https://${hostname}`;
      const connected = async (): Promise<true | null> => ((await fetch(`${about}/ready`, { signal: quickly() })).ok || null);
      if (!await until(times.connect, connected)) throw new ShareFailed('shareNoConnection');

      step('open');
      // Its name is asked for from Cloudflare first. Asked too early, this
      // computer's own system would remember for long that there is no such name.
      await until(times.open, async () => {
        const answer = await (await ask(`https://cloudflare-dns.com/dns-query?name=${hostname}&type=A`, { headers: { Accept: 'application/dns-json' }, signal: quickly() })).json() as { Answer?: unknown[] };
        return answer.Answer?.length ? true : null;
      });
      const reached = async (): Promise<true | null> => {
        const answer = await ask(`${url}/`, { method: 'HEAD', signal: quickly() });
        return answer.ok && answer.headers.get(markName) === mark ? true : null;
      };
      const opened = await until(times.open, reached) === true;
      become({ status: 'on', name, url, connected: true, reached: opened });

      // The connection can come and go, as this computer sleeps or changes networks.
      const watch = async (): Promise<void> => {
        const now = { connected: await connected().catch((): null => null) === true, reached: state.reached || await reached().catch((): null => null) === true };
        if (over.signal.aborted) return;
        if (now.connected !== state.connected || now.reached !== state.reached) become({ ...state, ...now });
        timer = setTimeout(() => { void watch(); }, times.watch);
        timer.unref();
      };
      timer = setTimeout(() => { void watch(); }, times.watch);
      timer.unref();
    } catch (error) {
      // Stopped meanwhile, there is nothing to tell.
      if (over.signal.aborted) return;
      finish?.(error instanceof ShareFailed ? error : new ShareFailed('shareDownloadFailed', error instanceof Error ? error.message : String(error)));
    }
  };

  return {
    start,
    state: (): ShareState => state,
    stop: (): void => finish?.(),
    // The web version was built again: the same link gives the new one.
    update: async (): Promise<void> => { if (copy && serveAgain) await serveAgain(await copy()); },
  };
};
