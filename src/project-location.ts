import { constants, existsSync, promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// Where a project is on disk, checked when it opens and before it builds, so
// that a project unzipped into Downloads is told where it belongs instead of
// getting CMake's errors, and can be copied there.

export interface LocationProblem {
  // engine: there is no engine where the project's build looks for it.
  // character: its path has one that builds cannot work with.
  // synced: a cloud service keeps the folder, which only gets in the way.
  problem: 'engine' | 'character' | 'synced';
  // Where the engine should be, the character, or the service.
  subject: string;
  // A copy in the projects folder would be free of it.
  copyHelps: boolean;
}

interface System {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
}
const thisSystem = (): System => ({ platform: process.platform, env: process.env, home: homedir() });

// Whether a CMakeLists.txt takes the engine from ../../GlistEngine, as Glist's
// templates do. Any other CMake project builds wherever it is.
export const usesEngineAbove = (cmake: string): boolean => {
  const code = cmake.replace(/#.*/g, '');
  return /(?<!\.\.\/)\.\.\/\.\.(?:\/GlistEngine\b|["\s]*\))/.test(code) && /\/GlistEngine\b/.test(code);
};

// The first character in a path that a build cannot work with. A semicolon
// parts CMake's lists, and a comma the linker's options, which name the
// engine's folder except on Windows. A space only matters to an engine that
// force includes gTargetDefines.h without quotes around its path.
export const unbuildableCharacter = (folder: string, engineCmake: string, platform: NodeJS.Platform = process.platform): string | null => [
  ';', ...(platform === 'win32' ? [] : [',']), ...(/"SHELL:-include \$\{/.test(engineCmake) ? [' '] : []),
].find((character) => folder.includes(character)) ?? null;

// The service that syncs a folder, where the system tells: OneDrive on Windows
// names its folders in the environment, and macOS keeps them all in one place.
export const syncedBy = (folder: string, { platform, env, home }: System = thisSystem()): string | null => {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const below = (parent: string): string | null => {
    const relative = paths.relative(parent, folder);
    return relative && !relative.startsWith('..') && !paths.isAbsolute(relative) ? relative : null;
  };
  if (platform === 'win32') {
    return [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].some((parent) => parent && below(parent)) ? 'OneDrive' : null;
  }
  if (platform !== 'darwin') return null;
  if (below(paths.join(home, 'Library', 'Mobile Documents'))) return 'iCloud Drive';
  // OneDrive-Personal, GoogleDrive-name@example.com, Dropbox.
  return below(paths.join(home, 'Library', 'CloudStorage'))?.split('/')[0].split('-')[0] ?? null;
};

const engineCmakeOf = (workspace: string): string => path.join(workspace, 'GlistEngine', 'engine', 'CMakeLists.txt');
const read = (file: string): Promise<string> => fs.readFile(file, 'utf8').catch(() => '');

// What is wrong with where a project is, or null. projects is the folder it
// would be copied to, the workspace's myglistapps.
export const findLocationProblem = async (projectRoot: string, projects: string, system: System = thisSystem()): Promise<LocationProblem | null> => {
  const service = syncedBy(projectRoot, system);
  const synced: LocationProblem | null = service ? { problem: 'synced', subject: service, copyHelps: false } : null;
  if (!usesEngineAbove(await read(path.join(projectRoot, 'CMakeLists.txt')))) return synced;

  const workspace = path.dirname(projects);
  const inside = path.relative(projectRoot, projects);
  const copyHelps = existsSync(engineCmakeOf(workspace)) && (inside.startsWith('..') || path.isAbsolute(inside))
    && unbuildableCharacter(projects, await read(engineCmakeOf(workspace)), system.platform) === null;

  // Through a link, either folder it could mean will do.
  const real = await fs.realpath(projectRoot).catch(() => projectRoot);
  const above = [projectRoot, real].map((root) => path.resolve(root, '..', '..'));
  const found = above.find((folder) => existsSync(engineCmakeOf(folder)));
  if (!found) return { problem: 'engine', subject: path.join(above[0], 'GlistEngine'), copyHelps };
  const character = unbuildableCharacter(projectRoot, await read(engineCmakeOf(found)), system.platform);
  return character ? { problem: 'character', subject: character, copyHelps } : synced;
};

// A folder name builds can work with: "My App (1)" becomes My_App_1.
export const buildableName = (name: string): string =>
  name.normalize('NFC').replace(/[^\p{L}\p{N}_.+-]+/gu, ' ').trim().replace(/ /g, '_') || 'GlistApp';

// Copies a project into the projects folder, under a name no other has, and
// gives the copy's folder. What was built stays behind: CMake's cache only
// works where it was made.
export const copyProject = async (projectRoot: string, projects: string): Promise<string> => {
  const source = await fs.realpath(projectRoot);
  const name = buildableName(path.basename(projectRoot));
  await fs.mkdir(projects, { recursive: true });
  for (let number = 1; ; number += 1) {
    const target = path.join(projects, number === 1 ? name : `${name}_${number}`);
    try {
      await fs.mkdir(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    try {
      await fs.cp(source, target, {
        recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE,
        filter: (entry) => entry !== path.join(source, '_build') && entry !== path.join(source, '_export'),
      });
      return target;
    } catch (error) {
      await fs.rm(target, { recursive: true, force: true }).catch((): undefined => undefined);
      throw error;
    }
  }
};
