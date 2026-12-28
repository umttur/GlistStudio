import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { exportFolderName } from './app-export';
import { settingsProblem } from './export-settings';

// What the last export made, kept in _build for the tab that says what to do
// with it (exported-page.ts), which may be tomorrow, and which build numbers
// went into files for a store, as stores take each only once.

const recordFile = (projectRoot: string): string => path.join(projectRoot, '_build', 'exported.json');
const kinds: GlistExported['kind'][] = ['desktop', 'web', 'simulator', 'devices', 'store', 'android-test', 'android-own'];

interface Kept { last: GlistExported | null; stores: GlistStoreBuilds }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

// The file is in the project, which may come from someone else: only files in
// _export are shown and installed, and the app is known by an ID that is one.
const readMade = (projectRoot: string, given: unknown): GlistExported | null => {
  if (!isObject(given) || !kinds.includes(given.kind as GlistExported['kind'])) return null;
  const { kind, name, id, version, build } = given as unknown as GlistExported;
  const problem = settingsProblem({ name: text(name), id: text(id), version: text(version), build, console: false, universal: true, orientation: 'any', fullscreen: true, permissions: [], reason: '' });
  const files = (Array.isArray(given.files) ? given.files : []).filter((file): file is string => typeof file === 'string');
  const inside = files.every((file) => path.resolve(projectRoot, file).startsWith(path.join(projectRoot, exportFolderName) + path.sep));
  if (problem || files.length === 0 || !inside || !files.every((file) => existsSync(path.join(projectRoot, file)))) return null;
  return {
    kind, name, id, version, build, files, system: ['Windows', 'macOS', 'Linux'].includes(text(given.system)) ? given.system as GlistExported['system'] : 'Windows',
    minimum: text(given.minimum), processor: text(given.processor),
    ...(text(given.simulator) ? { simulator: text(given.simulator) } : {}), ...(text(given.key) ? { key: text(given.key) } : {}),
    ...(given.large === true ? { large: true } : {}), ...(given.universal === true ? { universal: true } : {}),
  };
};
const readStore = (given: unknown): GlistStoreBuilds['ios'] =>
  (isObject(given) && typeof given.version === 'string' && Number.isInteger(given.build) ? { version: given.version, build: given.build as number } : undefined);

export const readExported = async (projectRoot: string): Promise<Kept> => {
  let kept: unknown = null;
  try { kept = JSON.parse(await fs.readFile(recordFile(projectRoot), 'utf8')); } catch { /* Nothing was exported yet. */ }
  const { last, stores } = isObject(kept) ? kept : { last: null, stores: null };
  const { ios, android } = isObject(stores) ? stores : { ios: null, android: null };
  return { last: readMade(projectRoot, last), stores: { ios: readStore(ios), android: readStore(android) } };
};

export const keepExported = async (projectRoot: string, made: GlistExported): Promise<void> => {
  const { stores } = await readExported(projectRoot);
  const store = made.kind === 'store' ? 'ios' : made.kind === 'android-own' ? 'android' : null;
  if (store) stores[store] = { version: made.version, build: made.build };
  await fs.mkdir(path.dirname(recordFile(projectRoot)), { recursive: true });
  await fs.writeFile(recordFile(projectRoot), `${JSON.stringify({ last: made, stores }, null, 2)}\n`, 'utf8');
};

// More than itch.io, the site most know for games, takes for one played in the browser.
export const tooLargeForSites = async (folder: string): Promise<boolean> => {
  const files = (await fs.readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  const sizes = await Promise.all(files.map(async (entry) => (await fs.stat(path.join(entry.parentPath, entry.name))).size));
  return files.length > 1000 || Math.max(0, ...sizes) > 200_000_000 || sizes.reduce((sum, size) => sum + size, 0) > 500_000_000;
};
