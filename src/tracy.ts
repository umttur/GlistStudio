import { spawn } from 'node:child_process';
import { existsSync, promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';
import { downloadPinned } from './debugger-download';
import { ofBytes, type TellProgress } from './download-progress';
import pinned from './tracy-viewers.json';
import { extractZip } from './zip-read';

// Tracy (https://github.com/wolfpld/tracy), the profiler Glist Engine builds in
// with ENABLE_TRACY. The engine pins Tracy's version in engine/CMakeLists.txt,
// and a viewer only talks to a client of its own version, so the viewer
// installed is the one of that version, from Tracy's own release, checked
// against its SHA-256 pinned in tracy-viewers.json. Tracy publishes a viewer
// for Windows with every release, and for Apple silicon Macs and x86_64 Linux
// from 0.14 on. Nothing here needs Electron.

export interface TracyViewer { file: string; sha256: string; size: number; program: string }

const versions = pinned.versions as Record<string, Partial<Record<string, TracyViewer>>>;

export const tracyReleases = `https://github.com/${pinned.repository}/releases/download/`;

// The version the engine fetches Tracy at, from its FetchContent_Declare; null
// for an engine that cannot build it in.
export const engineTracyVersion = (engineFolder: string): string | null => {
  let cmake = '';
  try { cmake = readFileSync(path.join(engineFolder, 'engine', 'CMakeLists.txt'), 'utf8'); } catch { return null; }
  const declared = /FetchContent_Declare\s*\(\s*tracy\b([^)]*)\)/i.exec(cmake.replace(/#[^\n]*/g, ''))?.[1] ?? '';
  return /GIT_TAG\s+v?(\d+\.\d+\.\d+)\b/.exec(declared)?.[1] ?? null;
};

// The viewer of a version for this computer, or null when Tracy publishes none.
export const tracyViewerFor = (version: string, platform: string = process.platform, arch: string = process.arch): TracyViewer | null =>
  versions[version]?.[`${platform}-${arch}`] ?? null;

const folderFor = (home: string, version: string): string => path.join(home, 'tracy', version);

// Written last, so a folder without it is an install that did not finish.
const doneMarker = '.installed';

// The installed viewer of a version, or null.
export const installedTracy = (home: string, version: string, viewer = tracyViewerFor(version)): string | null => {
  const folder = folderFor(home, version);
  return viewer && existsSync(path.join(folder, doneMarker)) ? path.join(folder, ...viewer.program.split('/')) : null;
};

// Downloads the viewer of a version and unpacks it into a folder of its own,
// which takes the real one's place only once it is complete. Other versions,
// which other engines may want, stay.
export const installTracy = async (
  home: string, version: string, report: TellProgress, base = tracyReleases, viewer = tracyViewerFor(version),
): Promise<string> => {
  if (!viewer) throw new Error(`Tracy ${version} has no viewer for ${process.platform} ${process.arch}.`);
  const installed = installedTracy(home, version, viewer);
  if (installed) return installed;
  const parent = path.join(home, 'tracy');
  const downloads = path.join(parent, 'downloads');
  const staging = path.join(parent, `.${version}-installing`);
  await fs.mkdir(downloads, { recursive: true });
  await fs.rm(staging, { recursive: true, force: true });
  await fs.mkdir(staging, { recursive: true });
  const archive = path.join(downloads, viewer.file);
  await downloadPinned([`${base}v${version}/`], viewer, archive, (received) => report(ofBytes(received, viewer.size)));
  report({ unpacking: true });
  await extractZip(archive, staging);
  // Linux's archive keeps no modes.
  await fs.chmod(path.join(staging, ...viewer.program.split('/')), 0o755);
  await fs.writeFile(path.join(staging, doneMarker), `Tracy ${version}\n`);
  const folder = folderFor(home, version);
  await fs.rm(folder, { recursive: true, force: true });
  await fs.rename(staging, folder);
  await fs.rm(downloads, { recursive: true, force: true });
  return path.join(folder, ...viewer.program.split('/'));
};

// The viewer, told to connect to the program on this computer as soon as it
// listens. Left running when the studio closes, with its trace. The AppImage
// unpacks itself rather than needing FUSE, which not every Linux has.
export const openTracy = (program: string, environment: NodeJS.ProcessEnv): Promise<void> => new Promise((resolve, reject) => {
  const child = spawn(program, ['-a', '127.0.0.1'], {
    cwd: path.dirname(program), detached: true, stdio: 'ignore', env: { ...environment, APPIMAGE_EXTRACT_AND_RUN: '1' },
  });
  child.once('error', reject);
  child.once('spawn', () => { child.unref(); resolve(); });
});
