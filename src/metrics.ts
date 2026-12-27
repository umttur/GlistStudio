// Anonymous usage data (README, Usage data): what each process records, as an
// event's name and a few plain values. A window's backend and the window
// itself hand theirs to the app's main process, which alone keeps and sends
// them, and only once the person using it has said yes (metrics-sender.ts).
// Until a process says where they go (setMetricsSink), they go nowhere, as in
// tests and in the browser build.

export type MetricValue = string | number | boolean | string[];
export type MetricProperties = Record<string, MetricValue | undefined>;

let sink: (event: string, properties: MetricProperties) => void = () => undefined;

export const setMetricsSink = (next: (event: string, properties: MetricProperties) => void): void => { sink = next; };

// Never throws: data not recorded is no reason for anything else to fail.
export const track = (event: string, properties: MetricProperties = {}): void => {
  try { sink(event, properties); } catch { /* Not recorded, then. */ }
};

// Only short words and numbers go: never a path, a name typed by someone, or a
// message, whatever a caller passes by mistake. A value that is anything else
// is left out, not cut down.
const eventPattern = /^[a-z][a-z_]{1,39}$/;
const keyPattern = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const wordPattern = /^[\w.+-]+(?: [\w.+-]+)*$/;
const wordLimit = 64;
const listLimit = 40;

const isWord = (value: unknown): value is string => typeof value === 'string' && value.length <= wordLimit && wordPattern.test(value);

export const isMetricEvent = (event: unknown): event is string => typeof event === 'string' && eventPattern.test(event);

// What may be sent of an event's values; null for an event with no such name.
export const cleanMetric = (event: unknown, properties: unknown): { event: string; properties: Record<string, MetricValue> } | null => {
  if (!isMetricEvent(event)) return null;
  const clean: Record<string, MetricValue> = {};
  if (properties && typeof properties === 'object' && !Array.isArray(properties)) {
    Object.entries(properties as Record<string, unknown>).forEach(([key, value]) => {
      if (!keyPattern.test(key)) return;
      if (typeof value === 'boolean' || isWord(value)) clean[key] = value;
      else if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value;
      else if (Array.isArray(value) && value.length <= listLimit && value.every(isWord)) clean[key] = [...value];
    });
  }
  return { event, properties: clean };
};

// The plugins that may be named: those published by GlistPlugins, or listed
// with them for everyone (plugins.ts), recognised by a remote of their
// checkout. Any other, from a source someone added too, is only counted, as
// its name could be someone's own.
const publishedElsewhere = ['aitial/openwhiz'];
export const isPublishedPlugin = (name: string, repositories: string[]): boolean => {
  const own = name.toLowerCase();
  return repositories.map((repository) => repository.toLowerCase()).some((repository) => repository === `glistplugins/${own}`
    || (publishedElsewhere.includes(repository) && repository.endsWith(`/${own}`)));
};

// The engine's checkout: GlistEngine's own, or a fork of it that keeps
// GlistEngine as a remote (as the studio sets upstream).
export const isGlistEngine = (repositories: string[]): boolean =>
  repositories.some((repository) => repository.toLowerCase() === 'glistengine/glistengine');

// What kind of error it was, such as TypeError, never its message: from an
// Error, or from the stack of one said over IPC (GlistAppError).
export const errorKind = (error: unknown): string => {
  const said = error && typeof error === 'object' ? error as { name?: unknown; stack?: unknown } : null;
  const name = typeof said?.name === 'string' ? said.name : typeof said?.stack === 'string' ? /^\s*([A-Za-z]\w*)(?::|\s|$)/.exec(said.stack)?.[1] : undefined;
  return name && /^[A-Za-z]\w{0,40}$/.test(name) ? name : 'unknown';
};
