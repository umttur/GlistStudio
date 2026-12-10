import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { callTimes, isLongByDesign } from './log';
import { cleanMetric, type MetricProperties, type MetricValue } from './metrics';

// The app's main process keeping usage data (metrics.ts) and sending it to
// PostHog: nothing before the person using Glist Studio has said yes, and
// nothing in a build without a project key. What is recorded before they
// answer waits here, in memory only, and is dropped after a no.
//
// The choice and a random id, which says only that events come from the same
// install, are kept in metrics.json in Glist Studio's folder; a no forgets
// the id. Events not sent when the app quits wait in metrics-queue.json for
// the next start.

// PostHog's US cloud, where Glist Studio's project is. A project key only
// adds events, so it is no secret. Empty, nothing is sent and no one is asked.
export const posthog = { host: 'https://us.i.posthog.com', key: '' };

// Null where nothing can be sent; share is null until they answer, and ask
// true for the first window to hear that in a run, so one window asks.
export interface MetricsChoice { share: boolean | null; ask: boolean }

type Outcome = 'sent' | 'refused' | 'failed';

export interface MetricsSenderOptions {
  // Glist Studio's own folder (studio-places.ts).
  folder: string;
  version: string;
  // What runs Glist Studio, sent with every event: plain names, as any event's (metrics.ts).
  common: MetricProperties;
  host: string;
  key: string;
  // Tests answer instead of PostHog.
  post?(url: string, body: string): Promise<Outcome>;
  // How often waiting events go, and how often the calls counted become an event.
  sendEvery?: number;
  countEvery?: number;
}

interface Saved { share: boolean | null; id: string | null; version: string | null }

interface Queued { uuid: string; event: string; properties: Record<string, MetricValue>; timestamp: string }

// Kept at most, the newest; a batch at most; slow calls told of at most, per run.
const keptLimit = 1000;
const batchLimit = 100;
const slowLimit = 50;

const readSaved = (file: string): Saved => {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const share = typeof value.share === 'boolean' ? value.share : null;
    const id = share && typeof value.id === 'string' && /^[\w-]{8,64}$/.test(value.id) ? value.id : null;
    return { share, id, version: share && typeof value.version === 'string' ? value.version : null };
  } catch {
    return { share: null, id: null, version: null };
  }
};

const readQueue = (file: string): Queued[] => {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    return Array.isArray(value) ? value.filter((entry): entry is Queued => Boolean(entry) && typeof entry.uuid === 'string'
      && typeof entry.event === 'string' && typeof entry.timestamp === 'string' && Boolean(entry.properties) && typeof entry.properties === 'object') : [];
  } catch {
    return [];
  }
};

// PostHog answers 200 to what it takes; a request it will never take, such as
// one with a wrong key, is dropped rather than sent again forever.
const sendToPosthog = async (url: string, body: string): Promise<Outcome> => {
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15000) });
    if (response.ok) return 'sent';
    return response.status >= 400 && response.status < 500 && response.status !== 429 ? 'refused' : 'failed';
  } catch {
    return 'failed';
  }
};

const keepNewest = (list: Queued[]): void => { if (list.length > keptLimit) list.splice(0, list.length - keptLimit); };

export const createMetricsSender = (options: MetricsSenderOptions) => {
  const file = path.join(options.folder, 'metrics.json');
  const queueFile = path.join(options.folder, 'metrics-queue.json');
  const post = options.post ?? sendToPosthog;
  const able = Boolean(options.key && options.host);
  const session = randomUUID();
  let saved = readSaved(file);
  // The version this install last ran, when it was another: an update, seen once.
  const previousVersion = saved.share && saved.version !== options.version ? saved.version : null;
  let waiting: Queued[] = [];
  let queue: Queued[] = [];
  const calls = new Map<string, number>();
  let countingSince = Date.now();
  let slowTold = 0;
  let sending: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const write = (): void => {
    try {
      mkdirSync(options.folder, { recursive: true });
      writeFileSync(file, `${JSON.stringify(saved.share ? saved : { share: saved.share }, null, 2)}\n`, 'utf8');
    } catch { /* Asked again next time, then. */ }
  };
  if (saved.share && (!saved.id || saved.version !== options.version)) {
    saved = { ...saved, id: saved.id ?? randomUUID(), version: options.version };
    write();
  }

  let asked = false;
  const choice = (): MetricsChoice | null => {
    if (!able) return null;
    const ask = saved.share === null && !asked;
    if (ask) asked = true;
    return { share: saved.share, ask };
  };

  const record = (event: string, properties: MetricProperties = {}): void => {
    if (!able || saved.share === false) return;
    const clean = cleanMetric(event, { ...options.common, ...properties });
    if (!clean) return;
    const list = saved.share ? queue : waiting;
    list.push({ uuid: randomUUID(), event: clean.event, properties: { ...clean.properties, session }, timestamp: new Date().toISOString() });
    keepNewest(list);
  };

  // The calls counted so far, as one event: which parts of the studio are used.
  const countedCalls = (): void => {
    if (calls.size === 0) return;
    record('usage', { minutes: Math.round((Date.now() - countingSince) / 60000), ...Object.fromEntries(calls) });
    calls.clear();
    countingSince = Date.now();
  };

  // A window's call to its backend, by its method's name only; one that took
  // long, when it should not, is also an event of its own.
  const countCall = (method: string, milliseconds: number): void => {
    if (!able || saved.share === false) return;
    calls.set(method, (calls.get(method) ?? 0) + 1);
    if (milliseconds >= callTimes.slow && !isLongByDesign(method) && slowTold < slowLimit) {
      slowTold += 1;
      record('slow_call', { method, milliseconds: Math.round(milliseconds) });
    }
  };

  const send = (): Promise<void> => {
    if (sending) return sending;
    const id = saved.id;
    if (!able || !saved.share || !id || queue.length === 0) return Promise.resolve();
    const batch = queue.slice(0, batchLimit);
    const body = JSON.stringify({
      api_key: options.key,
      batch: batch.map((entry) => ({
        uuid: entry.uuid,
        event: entry.event,
        distinct_id: id,
        timestamp: entry.timestamp,
        // No person profile, and no place worked out from the address.
        properties: { ...entry.properties, $process_person_profile: false, $geoip_disable: true },
      })),
    });
    sending = post(`${options.host.replace(/\/+$/, '')}/batch/`, body).then((outcome): void => {
      if (outcome !== 'failed') queue = queue.filter((entry) => !batch.includes(entry));
    }, (): void => undefined).finally(() => { sending = null; });
    return sending;
  };

  const setShare = (share: boolean): MetricsChoice | null => {
    if (!able) return null;
    saved = share ? { share, id: saved.id ?? randomUUID(), version: options.version } : { share, id: null, version: null };
    write();
    if (share) {
      queue.push(...waiting);
      keepNewest(queue);
    } else {
      queue = [];
      calls.clear();
      try { rmSync(queueFile, { force: true }); } catch { /* Nothing kept. */ }
    }
    waiting = [];
    if (share) void send();
    return choice();
  };

  // Once the app runs: what the last run left, at once, then what waits every minute.
  const start = (): void => {
    if (!able || timer) return;
    if (saved.share) {
      queue = [...readQueue(queueFile), ...queue];
      keepNewest(queue);
    }
    try { rmSync(queueFile, { force: true }); } catch { /* Sent twice at worst; PostHog keeps one of each uuid. */ }
    void send();
    const countEvery = options.countEvery ?? 30 * 60 * 1000;
    timer = setInterval(() => {
      if (Date.now() - countingSince >= countEvery) countedCalls();
      void send();
    }, options.sendEvery ?? 60 * 1000);
    (timer as { unref?: () => void }).unref?.();
  };

  // As the app quits: what is left, kept for the next start.
  const save = (): void => {
    if (timer) clearInterval(timer);
    timer = null;
    if (!able || !saved.share) return;
    countedCalls();
    try {
      if (queue.length > 0) writeFileSync(queueFile, JSON.stringify(queue), 'utf8');
    } catch { /* Lost, then. */ }
  };

  return { choice, setShare, record, countCall, send, start, save, previousVersion };
};

export type MetricsSender = ReturnType<typeof createMetricsSender>;
