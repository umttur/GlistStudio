import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { downloadPinned } from './debugger-download';
import { extractZip } from './zip-read';

// A program the studio downloads for itself when something needs it, from its
// own release on GitHub, checked against a SHA-256 pinned in the studio's
// source: ccache (build-cache.ts) and cloudflared (web-share.ts). Each version
// is in a folder of its own, <studio's folder>/<name>/<version>. Nothing here
// needs Electron.

const run = promisify(execFile);

// A .zip or .tar.gz with the program in it, or the program itself.
export interface PinnedBuild { file: string; sha256: string; size: number; program: string }

export interface PinnedProgram {
  name: string;
  version: string;
  // Where the release's files are, ending in a slash.
  source: string;
  // None when the release has nothing for this computer.
  build: PinnedBuild | null;
  // Whether it starts: an antivirus may have taken it away or keep it from running.
  starts(program: string): Promise<boolean>;
}

// Written last, so a folder without it is an install that did not finish.
const doneMarker = '.installed';

const programFolder = (home: string, { name, version }: PinnedProgram): string => path.join(home, name, version);

export const installedProgram = (home: string, wanted: PinnedProgram): string | null => {
  const folder = programFolder(home, wanted);
  return wanted.build && existsSync(path.join(folder, doneMarker)) ? path.join(folder, ...wanted.build.program.split('/')) : null;
};

export const removeProgram = (home: string, wanted: PinnedProgram): Promise<void> => fs.rm(programFolder(home, wanted), { recursive: true, force: true });

// Downloaded and unpacked in a folder of its own, which takes the real one's
// place once complete. Another window may be doing the same.
export const installProgram = async (home: string, wanted: PinnedProgram, signal?: AbortSignal, progress?: (received: number) => void): Promise<string> => {
  const { name, version, source, build } = wanted;
  if (!build) throw new Error(`${name} ${version} has no build for ${process.platform} ${process.arch}.`);
  const installed = installedProgram(home, wanted);
  if (installed) return installed;
  const parent = path.join(home, name);
  const staging = path.join(parent, `.${version}-${process.pid}-installing`);
  await fs.rm(staging, { recursive: true, force: true });
  await fs.mkdir(staging, { recursive: true });
  try {
    const file = path.join(staging, build.file);
    const program = path.join(staging, ...build.program.split('/'));
    await downloadPinned([source], build, file, progress, signal);
    if (build.file.endsWith('.zip')) await extractZip(file, staging);
    else if (/\.(tar\.gz|tgz)$/.test(build.file)) await run('tar', ['-xzf', file, '-C', staging]);
    else {
      await fs.rename(file, program);
      await fs.chmod(program, 0o755);
    }
    if (file !== program) await fs.rm(file, { force: true });
    if (!(await wanted.starts(program))) throw new Error(`${name} does not start on this computer.`);
    await fs.writeFile(path.join(staging, doneMarker), `${name} ${version}\n`);
    if (!installedProgram(home, wanted)) {
      await removeProgram(home, wanted);
      await fs.rename(staging, programFolder(home, wanted));
    }
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
  // Versions an older Glist Studio used.
  for (const entry of await fs.readdir(parent)) {
    if (/^\d/.test(entry) && entry !== version) await fs.rm(path.join(parent, entry), { recursive: true, force: true }).catch((): undefined => undefined);
  }
  return path.join(programFolder(home, wanted), ...build.program.split('/'));
};
