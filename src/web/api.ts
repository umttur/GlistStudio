import { eventChannels, invokeChannels } from '../api';

// window.glistAPI for a browser page served by src/web/server.ts.

interface Reply {
  id?: number;
  result?: unknown;
  error?: string;
  channel?: string;
  payload?: unknown;
}

const listeners = new Map<string, Set<(payload: unknown) => void>>();
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
let nextId = 1;

const emit = (channel: string, payload: unknown): void => listeners.get(channel)?.forEach((listener) => listener(payload));

const socket = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api`);
const opened = new Promise<void>((resolve) => socket.addEventListener('open', () => resolve()));

socket.addEventListener('message', (event: MessageEvent<string>) => {
  const reply = JSON.parse(event.data) as Reply;
  if (reply.channel) {
    emit(reply.channel, reply.payload);
  } else if (reply.id !== undefined) {
    const request = pending.get(reply.id);
    pending.delete(reply.id);
    if (reply.error !== undefined) request?.reject(new Error(reply.error));
    else request?.resolve(reply.result);
  }
});

socket.addEventListener('close', (event) => {
  pending.forEach((request) => request.reject(new Error('Disconnected from Glist Studio.')));
  pending.clear();
  emit(eventChannels.onBuildOutput, `\nDisconnected from the Glist Studio server${event.reason ? `: ${event.reason}` : ''}. Reload to reconnect.\n`);
});

const call = async (method: string, args: unknown[]): Promise<unknown> => {
  await opened;
  if (socket.readyState !== WebSocket.OPEN) throw new Error('Disconnected from Glist Studio.');
  const id = nextId;
  nextId += 1;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, args }));
  });
};

const api: Record<string, unknown> = {};
Object.keys(invokeChannels).forEach((method) => {
  api[method] = (...args: unknown[]) => call(method, args);
});
Object.entries(eventChannels).forEach(([method, channel]) => {
  api[method] = (callback: (payload: unknown) => void) => {
    const channelListeners = listeners.get(channel) ?? new Set();
    listeners.set(channel, channelListeners);
    channelListeners.add(callback);
    return () => channelListeners.delete(callback);
  };
});

const lastProjectKey = 'glist-studio-web-project';
const reopenKey = 'glist-studio-reopen';
Object.assign(api, {
  // There is no folder picker for the server's disk, so ask for a path.
  openProject: async () => {
    const suggestion = window.localStorage.getItem(lastProjectKey) ?? await call('getProjectsDirectory', []) as string;
    const root = window.prompt('Project folder on the host', suggestion);
    if (!root) return null;
    const project = await call('openProject', [root]);
    window.localStorage.setItem(lastProjectKey, root);
    return project;
  },
  openEngineSite: async () => { window.open('https://www.glistengine.com/corporate/about/', '_blank', 'noopener'); },
  openEngineRepository: async () => { window.open('https://github.com/GlistEngine/GlistEngine', '_blank', 'noopener'); },
  // A page keeps its menus in its own title bar.
  setAppMenu: async (): Promise<boolean> => false,
  // There is no folder picker for the server's disk, so ask for a path.
  chooseFolder: async (): Promise<string | null> => window.prompt('Folder on the host') || null,
  // A page is one window: it opens no others, and closing its project starts it
  // afresh. After Repair IDE's Reload the Window it opens its project again.
  windowProject: async (): Promise<GlistFirstProject | null> => {
    const root = window.sessionStorage.getItem(reopenKey);
    window.sessionStorage.removeItem(reopenKey);
    return root ? { kind: 'open', root } : null;
  },
  reloadWindow: async (root: string | null): Promise<void> => {
    if (root) window.sessionStorage.setItem(reopenKey, root);
    window.location.reload();
  },
  // The server is the backend here, and only where it runs can it be started again.
  restartBackend: async (): Promise<boolean> => false,
  newWindow: async (): Promise<void> => undefined,
  closeProject: async (): Promise<void> => { window.location.reload(); },
  // The browser draws the page; the server has no say in how.
  startupSettings: async (): Promise<null> => null,
  setStartupSettings: async (settings: GlistStartupSettings): Promise<GlistStartupSettings> => settings,
  // The browser version runs from source, which sends no usage data.
  metricsChoice: async (): Promise<null> => null,
  setMetricsChoice: async (): Promise<null> => null,
  trackMetric: async (): Promise<void> => undefined,
  // The browser version runs from source, which updates through git.
  updateState: async (): Promise<GlistUpdateState> => ({ state: 'unavailable' }),
  checkForUpdates: async (): Promise<GlistUpdateState> => ({ state: 'unavailable' }),
  installUpdate: async (): Promise<void> => undefined,
  openUpdatePage: async (): Promise<void> => undefined,
  // A page cannot set the browser's zoom, so this is CSS zoom. Mouse coordinates
  // then stay in screen pixels while CSS lengths grow; --page-zoom lets the
  // stylesheet and the renderer convert between the two.
  setZoomFactor: async (factor: number) => {
    document.documentElement.style.zoom = String(factor);
    document.documentElement.style.setProperty('--page-zoom', String(factor));
    return factor;
  },
});

window.glistAPI = api as unknown as Window['glistAPI'];
