import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';
import { appName } from './web-build';

// What an exported app is called and known by, set in the Export dialog and
// kept with the project in export.json, so it goes into Git with it. Passwords
// never go in it. Nothing here needs Electron.

export const exportSettingsName = 'export.json';
// The icon the engine gives the app's window, and Export the exported app.
export const appIconPath = path.join('assets', 'images', 'appicon', 'icon.png');

// The app's ID as both Android and Apple take it: parts of letters and digits, dots between them.
const idPattern = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)+$/;
const versionPattern = /^\d{1,5}(\.\d{1,5}){0,2}$/;
// What Android takes at most.
const lastBuild = 2_100_000_000;

// What an app may ask a phone for, by the names the form has, and any other of Android's by its own.
export const phonePermissions = ['internet', 'vibration', 'camera', 'microphone', 'location'] as const;
const androidPermission = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;
const isPermission = (name: string): boolean => (phonePermissions as readonly string[]).includes(name) || androidPermission.test(name);

// The first field that cannot be used, or null.
export const settingsProblem = (settings: GlistExportSettings): 'name' | 'id' | 'version' | 'build' | 'permissions' | null => {
  // eslint-disable-next-line no-control-regex
  if (!/[\p{L}\p{N}]/u.test(settings.name) || settings.name.length > 60 || /[\x00-\x1f\x7f]/.test(settings.name)) return 'name';
  if (!idPattern.test(settings.id) || settings.id.length > 150) return 'id';
  if (!versionPattern.test(settings.version) || settings.version.split('.').some((part) => Number(part) > 65535)) return 'version';
  if (!Number.isInteger(settings.build) || settings.build < 1 || settings.build > lastBuild) return 'build';
  if (!settings.permissions.every(isPermission)) return 'permissions';
  return null;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// Settings from anywhere, with a default for each that is not of its kind.
export const exportSettings = (value: unknown, defaults: GlistExportSettings): GlistExportSettings => {
  const given = isObject(value) ? value : {};
  const text = (key: 'name' | 'id' | 'version' | 'reason'): string => (typeof given[key] === 'string' ? (given[key] as string).trim() : defaults[key]);
  return {
    name: text('name'), id: text('id'), version: text('version'),
    build: typeof given.build === 'number' ? given.build : defaults.build,
    console: typeof given.console === 'boolean' ? given.console : defaults.console,
    universal: typeof given.universal === 'boolean' ? given.universal : defaults.universal,
    orientation: ['landscape', 'portrait', 'any'].includes(given.orientation as string) ? given.orientation as GlistExportSettings['orientation'] : defaults.orientation,
    fullscreen: typeof given.fullscreen === 'boolean' ? given.fullscreen : defaults.fullscreen,
    permissions: Array.isArray(given.permissions)
      ? [...new Set(given.permissions.filter((name): name is string => typeof name === 'string').map((name) => name.trim()).filter(Boolean))] : defaults.permissions,
    reason: text('reason'),
  };
};

// What the app starts the engine with: the arguments of its first gStartEngine().
export const startArguments = (code: string): string[] => {
  const plain = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const start = /\bgStartEngine\s*\(/.exec(plain);
  if (!start) return [];
  let depth = 1;
  let quote = '';
  let from = start.index + start[0].length;
  const found: string[] = [];
  for (let at = from; at < plain.length; at += 1) {
    const character = plain[at];
    if (quote) {
      if (character === '\\') at += 1;
      else if (character === quote) quote = '';
    } else if (character === '"' || character === "'") quote = character;
    else if ('([{'.includes(character)) depth += 1;
    else if (')]}'.includes(character)) depth -= 1;
    if (depth === 0 || (character === ',' && depth === 1 && !quote)) {
      found.push(plain.slice(from, at).trim());
      from = at + 1;
    }
    if (depth === 0) return found;
  }
  return [];
};

// Whether the app is a console one: without a window, gStartEngine() takes the
// app, its name and a loop mode only.
export const startsWithoutWindow = (code: string): boolean => startArguments(code).length === 3;

// How a phone is held for the app, by the shape of its window.
export const startOrientation = (code: string): GlistExportSettings['orientation'] => {
  const [width, height] = startArguments(code).slice(3, 5).map(Number);
  return width > height ? 'landscape' : width < height ? 'portrait' : 'any';
};

const defaultSettings = (projectRoot: string): GlistExportSettings => {
  const read = (...file: string[]): string => { try { return readFileSync(path.join(projectRoot, ...file), 'utf8'); } catch { return ''; } };
  const name = (appName(read('CMakeLists.txt')) ?? path.basename(projectRoot)).replace(/_+/g, ' ').trim() || 'Glist App';
  const word = name.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase().replace(/^\d+/, '');
  const main = read('src', 'main.cpp');
  return {
    name, id: `com.example.${word || 'app'}`, version: '1.0', build: 1, console: startsWithoutWindow(main), universal: true,
    orientation: startOrientation(main), fullscreen: true, permissions: ['internet'], reason: '',
  };
};

export const readExportSettings = async (projectRoot: string): Promise<GlistExportSettings> => {
  const text = await fs.readFile(path.join(projectRoot, exportSettingsName), 'utf8').catch(() => '{}');
  let saved: unknown;
  try { saved = JSON.parse(text); } catch (error) { throw new Error(`${exportSettingsName}: ${(error as Error).message}`); }
  return exportSettings(saved, defaultSettings(projectRoot));
};

// Anything else in the file stays: a newer Glist Studio may have put it there.
export const saveExportSettings = async (projectRoot: string, settings: GlistExportSettings): Promise<void> => {
  const file = path.join(projectRoot, exportSettingsName);
  const before = await fs.readFile(file, 'utf8').catch(() => '');
  const saved: unknown = before ? JSON.parse(before) : {};
  const text = `${JSON.stringify({ ...(isObject(saved) ? saved : {}), ...settings }, null, 2)}\n`;
  if (before !== text) await fs.writeFile(file, text, 'utf8');
};

// The name as a file's or a folder's, on every system.
export const fileNameOf = (name: string): string => {
  // eslint-disable-next-line no-control-regex
  const plain = name.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '');
  return !plain ? 'App' : /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(plain) ? `_${plain}` : plain;
};

// The same in ASCII, as Şarkı is Sarki, for Windows: the engine reads its
// folder's name in the computer's code page, which may lack its letters.
const spelled: Record<string, string> = { ı: 'i', ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D' };
export const plainFileName = (name: string, otherwise: string): string => {
  // eslint-disable-next-line no-control-regex
  const plain = name.replace(/[ıßæÆœŒøØłŁđĐ]/g, (letter) => spelled[letter]).normalize('NFD').replace(/[^\x20-\x7e]/g, '');
  return /[A-Za-z0-9]/.test(plain) ? fileNameOf(plain) : fileNameOf(otherwise);
};
