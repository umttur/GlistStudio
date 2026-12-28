import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// Where Glist and Glist Studio's own files are, for the backend (studio.ts) and
// for the app's main process, which needs them before any backend runs.

// The folder the Glist install scripts set up: the engine, zbin and myglistapps.
export const glistRoot = (): string => (process.platform === 'win32'
  ? 'C:\\dev\\glist' : path.join(homedir(), 'dev', 'glist'));

// The myglistapps folder of a default Glist install.
export const defaultProjectsDirectory = (): string => path.join(glistRoot(), 'myglistapps');

// Glist Studio's own folder in the Glist one: its settings, and the agents and
// the Node.js runtime Settings installs. GLIST_STUDIO_HOME moves it, for tests.
export const studioHome = (): string => (process.env.GLIST_STUDIO_HOME
  ? path.resolve(process.env.GLIST_STUDIO_HOME) : path.join(glistRoot(), 'GlistStudio'));

// Its log files (log-file.ts), which Help > Open Logs Folder opens.
export const logsFolder = (): string => path.join(studioHome(), 'logs');

// A folder as the disk spells it. macOS and Windows open ~/dev for a folder
// named Dev, while CMake, compilers and debuggers answer with its own name, and
// paths are compared letter by letter. Links on the way stay as they are.
export const asSpelled = async (folder: string): Promise<string> => {
  const real = await fs.realpath(folder).catch(() => folder);
  const names = folder.split(path.sep);
  const own = real.split(path.sep);
  for (let last = 1; last <= Math.min(names.length, own.length) && names.at(-last)?.toLowerCase() === own.at(-last)?.toLowerCase(); last += 1) {
    names[names.length - last] = own[own.length - last];
  }
  const spelled = names.join(path.sep);
  // Where case tells folders apart, that may be another one.
  return spelled === folder || await fs.realpath(spelled).catch(() => '') !== real ? folder : spelled;
};
