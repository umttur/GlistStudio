import { createReadStream, promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

// A web build served to the studio's tab or a browser on this computer (Run Web Version,
// web-build.ts): the folder it was built in, on a port of its own on
// 127.0.0.1 only, read as files are asked for, never cached, so a page
// reloaded after the next build gets the new one. Started on the first run
// and kept for the backend's life; each run points it at its folder. An app
// shared online (web-share.ts) has a server of its own, which marks its answers.

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
  '.data': 'application/octet-stream', '.json': 'application/json', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
};

export const createWebServer = (headers: Record<string, string> = {}) => {
  let folder = '';
  let server: http.Server | null = null;
  let port = 0;

  const handle = async (request: http.IncomingMessage, response: http.ServerResponse): Promise<void> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let name: string;
    try { name = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname); } catch { name = ''; }
    const file = path.resolve(folder, `.${name === '/' ? '/index.html' : name}`);
    const relative = path.relative(folder, file);
    if (!folder || !name || relative.startsWith('..') || path.isAbsolute(relative) || name.includes('\0')) {
      response.writeHead(404).end();
      return;
    }
    const stats = await fs.stat(file).catch((): null => null);
    if (!stats?.isFile()) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    response.writeHead(200, {
      'Content-Type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': stats.size,
      'Cache-Control': 'no-store',
      ...headers,
    });
    if (request.method === 'HEAD') { response.end(); return; }
    createReadStream(file).on('error', () => response.destroy()).pipe(response);
  };

  return {
    // Serves a folder from now on; the port, the same for the backend's life.
    serve: async (next: string): Promise<number> => {
      folder = path.resolve(next);
      if (!server) {
        const started = http.createServer((request, response) => { void handle(request, response); });
        await new Promise<void>((resolve, reject) => {
          started.once('error', reject);
          started.listen(0, '127.0.0.1', () => resolve());
        });
        started.unref();
        server = started;
        port = (started.address() as { port: number }).port;
      }
      return port;
    },
    stop: (): void => {
      server?.close();
      server?.closeAllConnections();
      server = null;
    },
  };
};
