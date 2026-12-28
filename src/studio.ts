import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, promises as fs, readFileSync, realpathSync, watch, type Dirent, type FSWatcher } from 'node:fs';
import { availableParallelism, homedir, release, type, userInfo } from 'node:os';
import path from 'node:path';
import type { IPty } from 'node-pty';
import { agentLaunch, findAgents, installAgent, isAgentId, nodeFor, type AgentId, type AgentLaunch, type AgentPlaces, type AgentStatus } from './agents';
import { log } from './log';
import { agentToolChange, editorContextFile, installServer, staleEditorContexts } from './agent-tools';
import { editorContext, type EditorContext } from './editor-context';
import type { Handlers } from './api';
import { findDebugAdapter } from './debug-adapters';
import { debuggerRelease, installDebugger, installedDebugger, removeDebugger } from './debugger-download';
import { excludedFolders, exclusionCommand, isWorkspace, mayExclude, readAntivirus, rememberExclusion, setExclusion } from './defender';
import { MessageProcess } from './message-process';
import { renderCppClass } from './class-template';
import { builtInCodeStyle, codeStyleFor } from './code-style';
import { glistCodeStyle } from './default-code-style';
import { cmakeInputs, pluginsInCmake, synchronizeCmake, type CmakeChange } from './cmake';
import { filesIn, searchFolders, type SearchFolder } from './file-search';
import { createGitService } from './git-service';
import { createCheckouts, githubForks, gitRunner } from './checkout-update';
import { isLanguage, languages, type Language, type Words } from './languages';
import { errorOutput, outputBanner } from './output-format';
import { outputStream } from './output-stream';
import { createPluginService } from './plugins';
import { copyProject, findLocationProblem } from './project-location';
import { hiddenFolderList, isHiddenFolder, setHiddenFolders } from './hidden-folders';
import { imageType } from './images';
import { mediaType, type MediaSource } from './media';
import { readAudioFacts } from './media-serve';
import { WindowDatabases, type DatabaseChannel } from './database-client';
import { diffDatabase, fileStamp } from './database-diff';
import { readEmsdkProgress, steadily, type TellProgress } from './download-progress';
import { gatherModel, modelBytes } from './model-files';
import { modelType } from './models';
import { installedProgram, installProgram, removeProgram } from './pinned-program';
import { asSpelled, glistRoot, studioHome } from './studio-places';
import { githubRemotes, readRepositoryHead, type RepositoryHead } from './repository-head';
import { checkShader } from './shader-check';
import { isGlistEngine, isPublishedPlugin, track } from './metrics';
import { cacheArguments, cacheFolder, cacheIncludeFile, cacheStats, cacheTakes, ccacheBuild, ccacheRuns, ccacheVersion, clearCache, configuredInclude, installCcache, installedCcache, removeCcache } from './build-cache';
import { copyWebApp, desktopSystem, exportConfigureArgs, exportDesktop, exportFolderName, exportWeb, markupText, MissingLibraries, OneProcessorOnly, type ExportedApp } from './app-export';
import { builtWith, forOneOnly, installedMacLibraries, installMacLibraries, universalArguments, universalEnvironment, type MacLibraries } from './mac-libraries';
import { readIconSizes, type IconSizes } from './app-icon';
import {
  androidBuildsHere, androidPlugin, createKey, findAndroidSdk, findJdk, gradleCommand, gradleOutput, gradleProblem, keyProblem, packAndroid, writeAndroidProject, type Computer,
} from './android-export';
import { findAdb, installOnPhones, letPhonesGo, PhoneError } from './android-phone';
import { keepExported, readExported, tooLargeForSites } from './exported';
import {
  archiveFolder, buildIos, clearIos, configureIos, exportIpa, findSimulator, findXcode, iosBuildFolder, iosPlugin, madeProject, needsReason, openXcode, packIos, startInSimulator, teamPattern,
  writeIosFiles, xcodeOutput, xcodeProblem, xcodeTool, type IosPlace,
} from './ios-export';
import { appIconPath, exportSettings, readExportSettings, saveExportSettings, settingsProblem } from './export-settings';
import { createRepairChecks } from './repair-checks';
import { queryPattern } from './text-search';
import { toolLanguage } from './tool-language';
import { keysInCode } from './translations';
import { engineTracyVersion, installedTracy, installTracy, openTracy, tracyViewerFor } from './tracy';
import {
  appName, emscriptenVersion, emsdkEnvironment, emsdkRepository, findEmsdk, webConfigureArgs, webOutputs, webProjectInclude, webProjectIncludeName, webTabPage, webTabPageName,
} from './web-build';
import { createWebServer } from './web-serve';
import { cloudflared, createShare, ShareFailed, type ShareState } from './web-share';

// What the backend needs from whoever hosts it: the Electron main process or
// the browser preview server.
export interface StudioHost {
  send(channel: string, payload: unknown): void;
  trashItem(entryPath: string): Promise<void>;
  showItemInFolder(entryPath: string): void;
  openPath(entryPath: string): Promise<unknown>;
  templateRoot: string;
  // Where new projects go when no open project points at a workspace.
  projectsDirectory: string;
  version: string;
  // The commit Glist Studio was built from, for Settings > About.
  studioHead(): Promise<RepositoryHead | null>;
  // A process for SQLite's work, which can be ended in the middle of a
  // statement (database-client.ts).
  startDatabase(): Promise<DatabaseChannel>;
}

export { defaultProjectsDirectory, glistRoot, studioHome } from './studio-places';

// Glist Studio's own .clang-format, Glist Engine's style, for files with none
// above them. It is written in Glist Studio's folder, not the project's; clangd
// formats a copy of such a file in memory as if it were there (clangd.ts).
let builtInStyleFile: Promise<string> | null = null;
const builtInStyle = (): Promise<string> => {
  if (!builtInStyleFile) {
    builtInStyleFile = (async () => {
      const file = path.join(studioHome(), 'code-style', '.clang-format');
      if (await fs.readFile(file, 'utf8').catch(() => '') !== glistCodeStyle) {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, glistCodeStyle, 'utf8');
      }
      return file;
    })();
    // Not written, as the folder could not be made: tried again next time.
    builtInStyleFile.catch(() => { builtInStyleFile = null; });
  }
  return builtInStyleFile;
};

const currentUsername = (): string => {
  const environmentUsername = process.env.USERNAME || process.env.USER;
  if (environmentUsername) return environmentUsername;
  return userInfo().username;
};

interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

interface Toolchain {
  cmake: string;
  toolBin?: string;
  generator?: string;
  // Where the project's plugins keep their DLLs, for Windows to find them.
  pluginBins?: string[];
  // Set over the environment builds get: Emscripten's, for a web build (web-build.ts).
  environment?: Record<string, string>;
  // Rather than the ones this Mac has installed, for an app for every Mac (mac-libraries.ts).
  macLibraries?: MacLibraries;
}

type ProcessResult = GlistProcessResult;

type ProjectTemplate = 'GlistApp' | 'GlistConsoleApp' | 'GlistGUIApp';

const templateNames = new Set<ProjectTemplate>(['GlistApp', 'GlistConsoleApp', 'GlistGUIApp']);
let language: Language = 'en';

export const msg = (key: keyof Words['studio']): string => languages[language].studio[key];


let host: StudioHost;
let activeProjectRoot: string | null = null;
let buildProcess: ChildProcessWithoutNullStreams | null = null;
let runProcess: ChildProcessWithoutNullStreams | null = null;

export const initializeStudio = (studioHost: StudioHost): void => { host = studioHost; };

const sendToRenderer = (channel: string, payload: unknown): void => host.send(channel, payload);
// How far a download is, for its notice (download-notice.ts), by the id it has there.
const tellDownload = (id: string): TellProgress => steadily((progress) => sendToRenderer('download:progress', { id, ...progress }));

const requireProjectRoot = (): string => {
  if (!activeProjectRoot) throw new Error(msg('noProject'));
  return activeProjectRoot;
};

const isInside = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const isInProject = (candidatePath: string): boolean => isInside(path.resolve(requireProjectRoot()), path.resolve(candidatePath));

// Where files are made, moved and deleted: the project, and the engine and the
// plugins it names. Neither builds on its own, so their work happens from an app.
const editableRoots = async (): Promise<string[]> => [
  path.resolve(requireProjectRoot()),
  ...(await listDependencies()).filter((dependency) => dependency.exists).map((dependency) => path.resolve(dependency.path)),
];

// The one of those a path is in, where its links do not lead out of it either.
const editableRootOf = async (candidatePath: string): Promise<string> => {
  const safePath = path.resolve(candidatePath);
  const root = (await editableRoots()).find((folder) => isInside(folder, safePath));
  if (!root || !isInside(await fs.realpath(root), await fs.realpath(safePath))) throw new Error(msg('outsideProject'));
  return root;
};

const assertEditablePath = async (candidatePath: string): Promise<string> => {
  await editableRootOf(candidatePath);
  return path.resolve(candidatePath);
};

// The project's folder and the engine's and plugins' are not renamed, moved or deleted.
const assertNotRoot = async (entryPath: string): Promise<string> => {
  const safePath = await assertEditablePath(entryPath);
  if (safePath === await editableRootOf(safePath)) throw new Error(msg('rootDelete'));
  return safePath;
};

const listDirectory = async (directoryPath: string): Promise<FileEntry[]> =>
  listEntries(await assertEditablePath(directoryPath), directoryPath);

const listEntries = async (safeDirectory: string, directoryPath: string): Promise<FileEntry[]> => {
  const entries = await fs.readdir(safeDirectory, { withFileTypes: true });
  return entries
    .filter((entry) => !isHiddenFolder(entry.name))
    .map((entry) => ({
      name: entry.name,
      path: path.join(directoryPath, entry.name),
      isDirectory: entry.isDirectory(),
    }))
    .sort((left, right) => {
      if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
      return left.name.localeCompare(right.name, undefined, { sensitivity: 'base', numeric: true });
    });
};

const validateEntryName = (name: string): string => {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[\\/:*?"<>|]/.test(trimmed)) {
    throw new Error(msg('invalidName'));
  }
  return trimmed;
};

const resolveNewEntryPath = async (directoryPath: string, name: string): Promise<string> =>
  path.join(await editableFolder(directoryPath), validateEntryName(name));

const relativeProjectPath = (filePath: string): string =>
  path.relative(requireProjectRoot(), filePath).replace(/\\/g, '/');

const cmakeChange = async (change: CmakeChange): Promise<{
  path: string; before: string; after: string;
} | null> => {
  const cmakePath = path.join(requireProjectRoot(), 'CMakeLists.txt');
  if (!existsSync(cmakePath)) return null;
  const before = await fs.readFile(cmakePath, 'utf8');
  const after = synchronizeCmake(before, change, process.platform === 'linux');
  return { path: cmakePath, before, after };
};

const writeCmakeChange = async (change: Awaited<ReturnType<typeof cmakeChange>>): Promise<void> => {
  if (change && change.after !== change.before) await fs.writeFile(change.path, change.after, 'utf8');
};

// The engine's and plugins' CMakeLists.txt are written another way and left as they are.
const cmakeChangeIn = async (change: CmakeChange | null): Promise<Awaited<ReturnType<typeof cmakeChange>>> =>
  change ? cmakeChange(change) : null;

// An entry moved across the project's edge leaves or joins its CMakeLists.txt.
const relocationChange = async (from: string, to: string): Promise<CmakeChange | null> => {
  if (from === path.join(requireProjectRoot(), 'CMakeLists.txt')) return null;
  if (isInProject(from) && isInProject(to)) return { kind: 'rename', from: relativeProjectPath(from), to: relativeProjectPath(to) };
  if (isInProject(from)) return { kind: 'remove', path: relativeProjectPath(from) };
  if (!isInProject(to)) return null;
  const inside = (await fs.stat(from)).isDirectory() ? await fs.readdir(from, { recursive: true }) : [''];
  return { kind: 'add', paths: inside.map((entry) => relativeProjectPath(path.join(to, entry))) };
};

const createProjectFile = async (directoryPath: string, name: string): Promise<string> => {
  const filePath = await resolveNewEntryPath(directoryPath, name);
  const change = await cmakeChangeIn(isInProject(filePath) ? { kind: 'add', paths: [relativeProjectPath(filePath)] } : null);
  await fs.writeFile(filePath, '', { encoding: 'utf8', flag: 'wx' });
  try { await writeCmakeChange(change); }
  catch (error) { await fs.rm(filePath, { force: true }); throw error; }
  return filePath;
};

const createProjectDirectory = async (directoryPath: string, name: string): Promise<string> => {
  const newDirectoryPath = await resolveNewEntryPath(directoryPath, name);
  await fs.mkdir(newDirectoryPath);
  return newDirectoryPath;
};

const deleteProjectEntry = async (entryPath: string): Promise<boolean> => {
  const safePath = await assertNotRoot(entryPath);
  const change = safePath === path.join(requireProjectRoot(), 'CMakeLists.txt') || !isInProject(safePath)
    ? null : await cmakeChange({ kind: 'remove', path: relativeProjectPath(safePath) });
  await writeCmakeChange(change);
  try { await host.trashItem(safePath); }
  catch (error) {
    if (change && change.after !== change.before) await fs.writeFile(change.path, change.before, 'utf8');
    throw error;
  }
  return true;
};

const sameFile = async (left: string, right: string): Promise<boolean> => {
  const [leftStats, rightStats] = await Promise.all([fs.stat(left), fs.stat(right)]);
  return leftStats.dev === rightStats.dev && leftStats.ino === rightStats.ino;
};

// An entry put at another path, renamed or moved: the files the project's
// CMakeLists.txt names follow, and if they cannot, it goes back.
const relocateProjectEntry = async (oldPath: string, nextPath: string): Promise<string> => {
  if (oldPath === nextPath) return oldPath;
  // On file systems that ignore case, renaming foo.h to Foo.h finds itself.
  if (existsSync(nextPath) && !(await sameFile(oldPath, nextPath))) throw new Error(msg('alreadyExists'));
  const change = await cmakeChangeIn(await relocationChange(oldPath, nextPath));
  await fs.rename(oldPath, nextPath);
  if (change) {
    try { await writeCmakeChange(change); }
    catch (error) { await fs.rename(nextPath, oldPath); throw error; }
  }
  return nextPath;
};

const renameProjectEntry = async (entryPath: string, newName: string): Promise<string> => {
  const oldPath = await assertNotRoot(entryPath);
  return relocateProjectEntry(oldPath, path.join(path.dirname(oldPath), validateEntryName(newName)));
};

// Dragged onto another folder in the explorer: moved there, keeping its name.
const moveProjectEntry = async (entryPath: string, destinationDirectory: string): Promise<string> => {
  const oldPath = await assertNotRoot(entryPath);
  const destination = await editableFolder(destinationDirectory);
  if ((await fs.stat(oldPath)).isDirectory()) assertNotIntoSelf(oldPath, destination, 'moveIntoSelf');
  return relocateProjectEntry(oldPath, path.join(destination, path.basename(oldPath)));
};

const createCppClass = async (directoryPath: string, className: string): Promise<{ header: string; source: string }> => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(className)) throw new Error(msg('invalidClass'));
  const header = await resolveNewEntryPath(directoryPath, `${className}.h`);
  const source = await resolveNewEntryPath(directoryPath, `${className}.cpp`);
  if (existsSync(header) || existsSync(source)) throw new Error(msg('alreadyExists'));
  const inProject = isInProject(header);
  const change = await cmakeChangeIn(inProject ? { kind: 'add', paths: [relativeProjectPath(source), relativeProjectPath(header)] } : null);
  if (inProject && (!change || change.after === change.before)) throw new Error(msg('classSource'));
  const { headerContent, sourceContent } = renderCppClass(
    className, path.relative(await editableRootOf(path.dirname(header)), header).replace(/\\/g, '/'), currentUsername(), new Date(),
  );
  await fs.writeFile(header, headerContent, { flag: 'wx' });
  try {
    await fs.writeFile(source, sourceContent, { flag: 'wx' });
    await writeCmakeChange(change);
  } catch (error) {
    await fs.rm(header, { force: true });
    await fs.rm(source, { force: true });
    if (change) await fs.writeFile(change.path, change.before, 'utf8');
    throw error;
  }
  return { header, source };
};

// Where an item named so goes in a folder: under its own name, or "name - Copy",
// "name - Copy 2" and so on when the name is taken.
const freeTarget = (destination: string, originalName: string, isDirectory: boolean): string => {
  const parsed = path.parse(originalName);
  let target = path.join(destination, originalName);
  for (let index = 1; existsSync(target); index += 1) {
    const copy = `${msg('copySuffix')}${index > 1 ? ` ${index}` : ''}`;
    target = path.join(destination, isDirectory ? `${originalName}${copy}` : `${parsed.name}${copy}${parsed.ext}`);
  }
  return target;
};

// A folder is not copied into itself or a folder inside it.
const assertNotIntoSelf = (source: string, destination: string, refusal: 'copyIntoSelf' | 'moveIntoSelf' = 'copyIntoSelf'): void => {
  const relative = path.relative(source, destination);
  if (relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error(msg(refusal));
  }
};

const editableFolder = async (directoryPath: unknown): Promise<string> => {
  if (typeof directoryPath !== 'string') throw new Error(msg('folderRequired'));
  const folder = await assertEditablePath(directoryPath);
  if (!(await fs.stat(folder)).isDirectory()) throw new Error(msg('folderRequired'));
  return folder;
};

const copyProjectEntry = async (entryPath: string, destinationDirectory: string): Promise<string> => {
  const source = await assertEditablePath(entryPath);
  const destination = await editableFolder(destinationDirectory);
  const sourceStats = await fs.stat(source);
  if (sourceStats.isDirectory()) assertNotIntoSelf(source, destination);
  const target = freeTarget(destination, path.basename(source), sourceStats.isDirectory());
  await fs.cp(source, target, { recursive: sourceStats.isDirectory(), force: false, errorOnExist: true });
  return target;
};

// Files and folders dragged in from the system's file manager, copied into a
// project folder. They come from anywhere on the computer: the user chose them.
const importPaths = async (sources: unknown, destinationDirectory: unknown): Promise<string[]> => {
  const destination = await editableFolder(destinationDirectory);
  const copied: string[] = [];
  for (const source of Array.isArray(sources) ? sources : []) {
    if (typeof source !== 'string' || !path.isAbsolute(source)) continue;
    const stats = await fs.stat(source);
    if (stats.isDirectory()) assertNotIntoSelf(source, destination);
    const target = freeTarget(destination, path.basename(source), stats.isDirectory());
    await fs.cp(source, target, { recursive: stats.isDirectory(), force: false, errorOnExist: true });
    copied.push(target);
  }
  return copied;
};

// The same from a browser, which gives no paths: each file's place in what was
// dropped, such as sprites/hero.png, and its bytes in base64. A dropped folder
// whose name is taken is renamed as a whole.
const importFiles = async (destinationDirectory: unknown, files: unknown): Promise<string[]> => {
  const destination = await editableFolder(destinationDirectory);
  const tops = new Map<string, string>();
  for (const file of Array.isArray(files) ? files : []) {
    const { path: place, data } = (file ?? {}) as { path?: unknown; data?: unknown };
    if (typeof place !== 'string' || typeof data !== 'string') continue;
    const parts = place.split('/').filter(Boolean).map(validateEntryName);
    if (parts.length === 0) continue;
    let top = tops.get(parts[0]);
    if (!top) {
      top = freeTarget(destination, parts[0], parts.length > 1);
      tops.set(parts[0], top);
    }
    const target = path.join(top, ...parts.slice(1));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, Buffer.from(data, 'base64'), { flag: 'wx' });
  }
  return [...tops.values()];
};

const showInSystemExplorer = async (entryPath: string): Promise<void> => {
  const safePath = await assertEditablePath(entryPath);
  if (safePath === await editableRootOf(safePath)) await host.openPath(safePath);
  else host.showItemInFolder(safePath);
};

const createProjectFromTemplate = async (
  templateName: ProjectTemplate,
  projectName: string,
): Promise<{ root: string; name: string; hasCMakeProject: boolean }> => {
  if (!templateNames.has(templateName)) throw new Error(msg('invalidTemplate'));
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(projectName)) throw new Error(msg('invalidName'));
  const source = path.join(host.templateRoot, templateName);
  const directory = projectsDirectory();
  if (existsSync(path.join(directory, projectName))) throw new Error(msg('projectExists'));
  await fs.mkdir(directory, { recursive: true });
  const target = path.join(await asSpelled(directory), projectName);
  await fs.cp(source, target, { recursive: true, force: false, errorOnExist: true });
  const eclipsePath = path.join(target, '.project');
  if (existsSync(eclipsePath)) {
    const eclipse = await fs.readFile(eclipsePath, 'utf8');
    await fs.writeFile(eclipsePath, eclipse.replace(/<name>[^<]+<\/name>/, `<name>${projectName}</name>`), 'utf8');
  }
  stopShare();
  activeProjectRoot = target;
  chosenTarget = null;
  runArguments = [];
  await rememberProject(target).catch((): undefined => undefined);
  void git.projectChanged();
  void rememberConfiguration(target);
  void tellProjectOpened(templateName);
  return { root: target, name: projectName, hasCMakeProject: true };
};

const findAncestorWith = (projectRoot: string, marker: string): string | null => {
  let cursor = path.resolve(projectRoot);
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(path.join(cursor, marker))) return cursor;
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return null;
};

// A project builds only from <workspace>/myglistapps, since the template reaches
// the engine through ../../GlistEngine. Prefer the workspace of the open project.
export const projectsDirectory = (): string => {
  const workspaceRoot = activeProjectRoot && findAncestorWith(activeProjectRoot, path.join('GlistEngine', 'engine'));
  return workspaceRoot ? path.join(workspaceRoot, 'myglistapps') : host.projectsDirectory;
};

// What is wrong with where the open project is, in words, and what would help.
const projectLocation = async (): Promise<GlistProjectLocation | null> => {
  const projectRoot = requireProjectRoot();
  const projects = projectsDirectory();
  const found = await findLocationProblem(projectRoot, projects);
  if (!found) return null;
  const { problem, subject, copyHelps } = found;
  if (problem === 'synced') return { message: msg('locationSynced').replace('{service}', () => subject), blocks: false, remedy: null };
  const missing = problem === 'engine' && !glistStatus().installed;
  const words = problem === 'engine' ? msg(missing ? 'locationNoGlist' : 'locationEngine') : msg(subject === ' ' ? 'locationSpace' : 'locationCharacter');
  const values: Record<string, string> = {
    engine: shortPath(subject), projects: shortPath(projects), character: subject, path: shortPath(projectRoot),
  };
  return {
    message: words.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole),
    blocks: true,
    remedy: missing ? 'install' : copyHelps ? 'copy' : null,
  };
};

// The folders the plugins a project names keep their DLLs in: libs\bin and
// prebuilts\bin. Plugins that do not copy their DLLs next to the app ask, in
// their READMEs, for these to go on the app's PATH in Eclipse; here that is done
// for them.
export const pluginDllFolders = (projectRoot: string): string[] => {
  let cmake = '';
  try { cmake = readFileSync(path.join(projectRoot, 'CMakeLists.txt'), 'utf8'); } catch { return []; }
  const workspaceRoot = findAncestorWith(projectRoot, path.join('GlistEngine', 'engine')) ?? path.resolve(projectRoot, '..', '..');
  return pluginsInCmake(cmake).flatMap((name) => ['libs', 'prebuilts']
    .map((folder) => path.join(workspaceRoot, 'glistplugins', name, folder, 'bin'))
    .filter((folder) => existsSync(folder)));
};

const resolveToolchain = (projectRoot: string): Toolchain => {
  if (process.platform !== 'win32') return { cmake: 'cmake' };
  const pluginBins = pluginDllFolders(projectRoot);
  const workspaceRoot = findAncestorWith(projectRoot, path.join('zbin', 'glistzbin-win64', 'CMake', 'bin', 'cmake.exe'));
  if (!workspaceRoot) return { cmake: 'cmake', generator: 'MinGW Makefiles', pluginBins };
  const distributionRoot = path.join(workspaceRoot, 'zbin', 'glistzbin-win64');
  return {
    cmake: path.join(distributionRoot, 'CMake', 'bin', 'cmake.exe'),
    toolBin: path.join(distributionRoot, 'clang64', 'bin'),
    generator: 'MinGW Makefiles',
    pluginBins,
  };
};

// Folders added in Settings > PATH.
let customPath: string[] = [];

// The PATH Glist Studio itself was started with. Only finding agents and the
// Glist installer use it; everything else gets pathFor's.
export const osPath = (): string => Object.entries(process.env).find(([key]) => key.toUpperCase() === 'PATH')?.[1] ?? '';

// Xcode's tools, where xcode-select points: the command line tools or an Xcode.
let xcodeFolders: string[] | null = null;
const xcodeTools = (): string[] => {
  if (xcodeFolders) return xcodeFolders;
  let developer = '';
  try { developer = execFileSync('xcode-select', ['-p'], { encoding: 'utf8', timeout: 5000 }).trim(); } catch { /* No Xcode tools. */ }
  xcodeFolders = developer ? [path.join(developer, 'usr', 'bin'), path.join(developer, 'Toolchains', 'XcodeDefault.xctoolchain', 'usr', 'bin')] : [];
  return xcodeFolders;
};

// This computer's own folders the studio's programs need, rather than whatever
// PATH the studio was started with: on macOS, Homebrew's, MacPorts' (Intel
// Macs), the system's and Xcode's; on Linux, the system's; on Windows, Windows'
// own, since Glist's tools come from zbin.
export const systemFolders = (): string[] => {
  let folders: string[];
  if (process.platform === 'win32') {
    const windows = process.env.SystemRoot ?? 'C:\\Windows';
    const system = path.join(windows, 'System32');
    folders = [system, windows, path.join(system, 'Wbem'), path.join(system, 'WindowsPowerShell', 'v1.0'), path.join(system, 'OpenSSH')];
  } else if (process.platform === 'darwin') {
    folders = ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/opt/local/bin', '/opt/local/sbin', '/usr/local/bin', '/System/Cryptexes/App/usr/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', ...xcodeTools()];
  } else {
    folders = ['/usr/local/sbin', '/usr/local/bin', '/usr/sbin', '/usr/bin', '/sbin', '/bin', '/snap/bin'];
  }
  return folders.filter((folder) => existsSync(folder));
};

// Git for Windows, which is not in zbin: where the computer's PATH has it, or where it installs.
let gitFolderFound: string | null | undefined;
const windowsGitFolder = (): string | null => {
  if (gitFolderFound !== undefined) return gitFolderFound;
  const places = [...osPath().split(path.delimiter), path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'cmd')];
  gitFolderFound = places.find((folder) => folder && existsSync(path.join(folder, 'git.exe'))) ?? null;
  return gitFolderFound;
};

// PATH for builds, clangd, the debugger, the app and the terminal, entry by
// entry with where each comes from; Settings > PATH shows the same list. Plugin
// folders go after this computer's own, as their READMEs say: some carry their
// own copies of the compiler's runtime DLLs, such as gipDebug's libstdc++, which
// must not come before Glist's. Folders added in Settings come last of all.
const pathFor = (toolchain: Toolchain): GlistPathEntry[] => {
  const cmakeBin = path.isAbsolute(toolchain.cmake) ? path.dirname(toolchain.cmake) : undefined;
  const entry = (folder: string, source: GlistPathEntry['source'], owner = ''): GlistPathEntry => ({ path: folder, source, owner });
  const git = process.platform === 'win32' ? windowsGitFolder() : null;
  return [
    ...(toolchain.toolBin ? [entry(toolchain.toolBin, 'glist')] : []),
    ...(cmakeBin ? [entry(cmakeBin, 'cmake')] : []),
    ...systemFolders().map((folder) => entry(folder, 'system')),
    ...(git ? [entry(git, 'git')] : []),
    ...(toolchain.pluginBins ?? []).map((folder) => entry(folder, 'plugin', path.basename(path.dirname(path.dirname(folder))))),
    ...customPath.map((folder) => entry(folder, 'custom')),
  ];
};

// Windows spells the variable Path, so it is replaced rather than joined by a second one.
// Settings > Environment: variables set for everything the studio starts, after the computer's own.
let customEnvironment: GlistVariable[] = [];

const processEnvironment = (toolchain: Toolchain): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = {};
  Object.entries(process.env).forEach(([key, value]) => { if (key.toUpperCase() !== 'PATH') env[key] = value; });
  env.PATH = pathFor(toolchain).map((entry) => entry.path).join(path.delimiter);
  customEnvironment.forEach(({ name, value }) => {
    // Windows' names are the same in any case, so one spelled otherwise gives way.
    if (process.platform === 'win32') Object.keys(env).filter((key) => key.toUpperCase() === name.toUpperCase()).forEach((key) => delete env[key]);
    env[name] = value;
  });
  Object.assign(env, toolchain.environment);
  return env;
};

// A name is letters, digits and underscores, not starting with a digit; PATH has
// a list of its own. A later one of the same name replaces an earlier one. What
// is kept is returned, for Settings to save.
const setCustomEnvironment = (variables: unknown): GlistVariable[] => {
  const kept = new Map<string, GlistVariable>();
  (Array.isArray(variables) ? variables : []).forEach((variable: Partial<GlistVariable>) => {
    const name = typeof variable?.name === 'string' ? variable.name.trim() : '';
    const value = typeof variable?.value === 'string' ? variable.value : '';
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name.toUpperCase() === 'PATH' || value.includes('\0')) return;
    kept.set(process.platform === 'win32' ? name.toUpperCase() : name, { name, value });
  });
  customEnvironment = [...kept.values()];
  return customEnvironment;
};

// Settings > Run and Debug: what the open project's program is given when Run or Debug starts it.
let runArguments: string[] = [];

const setRunArguments = (args: unknown): string[] => {
  runArguments = Array.isArray(args) ? args.filter((arg): arg is string => typeof arg === 'string' && !arg.includes('\0')) : [];
  return runArguments;
};

// Settings > PATH: the list for the open project, or for the projects folder without one.
const pathEntries = (): GlistPathEntry[] => pathFor(resolveToolchain(activeProjectRoot ?? projectsDirectory()))
  .map((entry) => ({ ...entry, exists: existsSync(entry.path) }));

// Only whole folders: one with the separator in it would add others with it.
// What is kept is returned, for Settings to save.
const setCustomPath = (folders: unknown): string[] => {
  customPath = [...new Set((Array.isArray(folders) ? folders : [])
    .filter((folder): folder is string => typeof folder === 'string' && path.isAbsolute(folder)
      && !folder.includes(path.delimiter) && !folder.includes('\0'))
    .map((folder) => {
      // Without a trailing separator, so tools and tools/ are one folder; a root keeps its own.
      const clean = path.normalize(folder);
      return clean.length > path.parse(clean).root.length ? clean.replace(/[\\/]+$/, '') : clean;
    }))];
  return customPath;
};

// Release for Build and Run; Debug, with symbols and no optimization, for the debugger.
// Profile is Release with debug information and Tracy built in (tracy.ts), apart
// from the Release build, so profiling never rebuilds what Run uses; Web is
// built with Emscripten, for Run Web Version (web-build.ts).
type BuildType = 'Release' | 'Debug' | 'Profile' | 'Web' | 'Export';

const buildDirectoryFor = (projectRoot: string, buildType: BuildType = 'Release'): string =>
  path.join(projectRoot, '_build', buildType);

// Builds and runs get a process group of their own on POSIX, so Stop can end
// what they started too: make, the compilers, and whatever the app spawns.
const ownProcessGroup = process.platform !== 'win32';

const killTree = (child: ChildProcessWithoutNullStreams): void => {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      .once('error', () => child.kill());
    return;
  }
  try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
};

const runBuildCommand = (
  executable: string,
  args: string[],
  workingDirectory: string,
  toolchain: Toolchain,
  // What is shown of the output.
  shows: (output: string) => string = (output) => output,
): Promise<number> => new Promise((resolve, reject) => {
  sendToRenderer('build:output', `\n> ${path.basename(executable)} ${args.join(' ')}\n`);
  const child = spawn(executable, args, {
    cwd: workingDirectory,
    // Colored progress from CMake's makefiles, and colored diagnostics from the
    // compiler; GCC and make in the editor's language where they have it.
    env: ((base) => ({
      ...base, CLICOLOR_FORCE: '1', CMAKE_COLOR_DIAGNOSTICS: 'ON', ...toolLanguage(language, base),
      // Clang's own: colors into a pipe too, as escape codes rather than through
      // the Windows console, which the Output panel never sees. '#' keeps it quiet.
      // Not for Emscripten, which builds its own libraries with -Werror, assembly
      // among them, where clang says the options are unused: CMake's colors do there.
      ...(toolchain.environment?.EMSDK ? {} : {
        CCC_OVERRIDE_OPTIONS: ['#', '+-fcolor-diagnostics', '+-fansi-escape-codes', base.CCC_OVERRIDE_OPTIONS].filter(Boolean).join(' '),
      }),
    }))(processEnvironment(toolchain)),
    windowsHide: true,
    detached: ownProcessGroup,
  });
  buildProcess = child;
  const shown = outputStream((text) => sendToRenderer('build:output', shows(text)));
  child.stdout.on('data', shown.reader());
  child.stderr.on('data', shown.reader());
  // A stopped build may end after the next one started; leave that one alone.
  child.once('error', (error) => { shown.flush(); if (buildProcess === child) buildProcess = null; reject(error); });
  child.once('close', (exitCode) => { shown.flush(); if (buildProcess === child) buildProcess = null; resolve(exitCode ?? 1); });
});

// Stop bumps the generation, so a stopped build notices at its next step and
// leaves the build that follows it alone.
let building = false;
let buildGeneration = 0;

const sameFolder = async (left: string, right: string): Promise<boolean> => {
  const real = async (folder: string): Promise<string> => fs.realpath(folder).catch(() => path.resolve(folder));
  const [first, second] = await Promise.all([real(left), real(right)]);
  return process.platform === 'win32' ? first.toLowerCase() === second.toLowerCase() : first === second;
};

// A build folder remembers the source folder it was made for, and CMake will
// not use it for another, so a project moved or copied since gets a new one.
// Only the project's own build folder, and only when it really is inside it.
const replaceMovedBuildDirectory = async (projectRoot: string, buildDirectory: string): Promise<void> => {
  const cache = await fs.readFile(path.join(buildDirectory, 'CMakeCache.txt'), 'utf8').catch(() => '');
  const madeFor = /^CMAKE_HOME_DIRECTORY:INTERNAL=(.*)$/m.exec(cache)?.[1]?.trim();
  if (!madeFor || await sameFolder(madeFor, projectRoot)) return;
  const [realRoot, realBuild] = await Promise.all([fs.realpath(projectRoot), fs.realpath(buildDirectory)]);
  if (realBuild === realRoot || !isInside(realRoot, realBuild)) return;
  sendToRenderer('build:output', `\n${msg('buildFolderMoved').replace('{folder}', madeFor)}\n`);
  await fs.rm(buildDirectory, { recursive: true, force: true });
};

// Whether the compile commands clangd reads (the Release ones) changed since the studio was last told.
let compileCommandsChanged = false;

// clangd starts again on new compile commands, and indexes them, so a build tells it once make is done.
const tellClangd = (): void => {
  if (compileCommandsChanged) sendToRenderer('clangd:compile-commands', null);
  compileCommandsChanged = false;
};

// The build cache (build-cache.ts), on unless Settings turned it off. When
// ccache cannot be had or does not start, builds go without it until the
// studio starts again or the setting is turned on again.
let buildCacheOn = true;
let buildCacheFailed = false;

const ccacheInUse = async (): Promise<string | null> => {
  const program = buildCacheOn && !buildCacheFailed ? installedCcache(studioHome()) : null;
  return program && await ccacheRuns(program) ? program : null;
};

// Before a build: ccache downloaded the first time, and gone without when that
// fails or it no longer starts, as when an antivirus took it away.
const readyBuildCache = async (projectRoot: string, buildDirectory: string): Promise<void> => {
  const build = ccacheBuild();
  if (!buildCacheOn || buildCacheFailed || !build || !cacheTakes(studioHome(), projectRoot)) return;
  const say = (text: string): void => sendToRenderer('build:output', `\n${text}\n`);
  try {
    if (installedCcache(studioHome())) {
      if (!(await ccacheInUse())) {
        await removeCcache(studioHome());
        throw new Error(msg('buildCacheBlocked'));
      }
    } else {
      say(msg('buildCacheInstalling').replace('{version}', ccacheVersion).replace('{size}', String(Math.max(1, Math.round(build.size / 1024 / 1024)))));
      await installCcache(studioHome(), AbortSignal.timeout(30_000));
    }
  } catch (error) {
    buildCacheFailed = true;
    say(msg('buildCacheFailed').replace('{error}', error instanceof Error ? error.message : String(error)));
    return;
  }
  // A folder built without it has the engine compiled differently, so once more.
  const cmakeCache = await fs.readFile(path.join(buildDirectory, 'CMakeCache.txt'), 'utf8').catch(() => '');
  if (cmakeCache && configuredInclude(cmakeCache) === null) say(msg('buildCacheFirst'));
};

const setBuildCache = (on: unknown): void => {
  buildCacheOn = on !== false;
  buildCacheFailed = false;
};

// For Help > Repair IDE.
const buildCacheStatus = async (): Promise<GlistBuildCache> => {
  const program = installedCcache(studioHome());
  const runs = Boolean(program) && await ccacheRuns(program as string);
  const kept = existsSync(cacheFolder(studioHome()));
  const stats = kept && runs ? await cacheStats(studioHome(), program as string) : { size: 0, hits: 0, misses: 0 };
  return { on: buildCacheOn, available: Boolean(ccacheBuild()), failed: buildCacheFailed || (Boolean(program) && !runs), kept, ...stats };
};
const clearBuildCache = async (): Promise<void> => {
  const program = installedCcache(studioHome());
  await clearCache(studioHome(), program);
  // One that does not start is downloaded again with the next build.
  if (program && !(await ccacheRuns(program))) await removeCcache(studioHome());
  buildCacheFailed = false;
};

// CMake's configure step, which Build, Debug and configuring on a change share.
const configure = async (projectRoot: string, buildType: BuildType, toolchain: Toolchain, shows?: (output: string) => string): Promise<number> => {
  const buildDirectory = buildDirectoryFor(projectRoot, buildType);
  const commands = path.join(buildDirectory, 'compile_commands.json');
  const before = buildType === 'Release' ? await contentHash(commands) : '';
  const code = await configureIn(projectRoot, buildDirectory, buildType, toolchain, shows);
  if (buildType === 'Release' && await contentHash(commands) !== before) compileCommandsChanged = true;
  return code;
};

const configureIn = async (projectRoot: string, buildDirectory: string, buildType: BuildType, toolchain: Toolchain, shows?: (output: string) => string): Promise<number> => {
  await replaceMovedBuildDirectory(projectRoot, buildDirectory);
  if (buildType === 'Export') {
    // CMake keeps where it found libraries, so with others it starts afresh.
    const cache = await fs.readFile(path.join(buildDirectory, 'CMakeCache.txt'), 'utf8').catch(() => '');
    if (cache && builtWith(cache) !== (toolchain.macLibraries?.folder ?? '')) await fs.rm(buildDirectory, { recursive: true, force: true });
  }
  await askForTargets(buildDirectory);
  if (buildType === 'Web') return configureWeb(projectRoot, buildDirectory, toolchain);
  const cmakeType = buildType === 'Profile' ? 'RelWithDebInfo' : buildType === 'Export' ? 'Release' : buildType;
  const args = [
    '-S', projectRoot, '-B', buildDirectory,
    `-DCMAKE_BUILD_TYPE=${cmakeType}`, '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON',
    ...(buildType === 'Profile' ? ['-DENABLE_TRACY=ON'] : []),
    ...(buildType === 'Export'
      ? await exportConfigureArgs(buildDirectory, await readExportSettings(projectRoot), exportIcons, await cacheIncludeFile(studioHome(), buildDirectory, await ccacheInUse()))
      : await cacheArguments(studioHome(), buildDirectory, await ccacheInUse())),
    ...(toolchain.macLibraries ? universalArguments(toolchain.macLibraries) : []),
  ];
  if (!existsSync(path.join(buildDirectory, 'CMakeCache.txt')) && toolchain.generator) args.push('-G', toolchain.generator);
  return runBuildCommand(toolchain.cmake, args, projectRoot, toolchain, shows);
};

// The targets of a build, as CLion lists them: CMake describes them through its
// file API when asked before configuring, so every configure asks.
const targetReply = (buildDirectory: string): string => path.join(buildDirectory, '.cmake', 'api', 'v1', 'reply');

const askForTargets = async (buildDirectory: string): Promise<void> => {
  const query = path.join(buildDirectory, '.cmake', 'api', 'v1', 'query', 'client-gliststudio', 'codemodel-v2');
  await fs.mkdir(path.dirname(query), { recursive: true }).then(() => fs.writeFile(query, '')).catch((): undefined => undefined);
};

const targetTypes: Record<string, GlistTarget['type']> = {
  EXECUTABLE: 'executable', STATIC_LIBRARY: 'library', SHARED_LIBRARY: 'library', MODULE_LIBRARY: 'library', UTILITY: 'utility',
};

const readTargets = async (projectRoot: string, buildType: BuildType): Promise<GlistTarget[]> => {
  const reply = targetReply(buildDirectoryFor(projectRoot, buildType));
  const json = async (file: string): Promise<any> => JSON.parse(await fs.readFile(path.join(reply, file), 'utf8')); // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    const indexes = (await fs.readdir(reply)).filter((name) => /^index-.*\.json$/.test(name)).sort();
    if (indexes.length === 0) return [];
    const index = await json(indexes[indexes.length - 1]);
    const codemodel = await json(index.reply['client-gliststudio']['codemodel-v2'].jsonFile);
    // The source folder is the project's, spelled as every other path here.
    const { source: sourceRoot, build: buildRoot } = codemodel.paths as { source: string; build: string };
    const workspaceRoot = findAncestorWith(sourceRoot, path.join('GlistEngine', 'engine')) ?? path.resolve(sourceRoot, '..', '..');
    const plugins = path.join(workspaceRoot, 'glistplugins');
    const appName = await readAppName(projectRoot);
    const targets: GlistTarget[] = [];
    for (const entry of codemodel.configurations?.[0]?.targets ?? []) {
      const target = await json(entry.jsonFile);
      const type = targetTypes[target.type as string];
      if (!type) continue;
      const source = path.resolve(sourceRoot, target.paths?.source ?? '.');
      const plugin = isInside(plugins, source) ? path.relative(plugins, source).split(path.sep)[0] : '';
      const group: GlistTarget['group'] = isInside(sourceRoot, source) ? 'project'
        : isInside(path.join(workspaceRoot, 'GlistEngine'), source) ? 'engine' : plugin ? 'plugin' : 'other';
      const artifact = type === 'executable' && target.artifacts?.[0]?.path ? path.resolve(buildRoot, target.artifacts[0].path) : undefined;
      targets.push({ name: target.name, type, group, owner: group === 'plugin' ? plugin : '', app: group === 'project' && target.name === appName, ...(artifact ? { artifact } : {}) });
    }
    // The app first, then the project's other targets, the engine's, and each plugin's.
    const order: Record<GlistTarget['group'], number> = { project: 0, engine: 1, plugin: 2, other: 3 };
    return targets.sort((a, b) => Number(b.app) - Number(a.app) || order[a.group] - order[b.group]
      || a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name));
  } catch {
    return [];
  }
};

// The target Build, Run and Debug use, from the list beside Run; null for the
// app, built with everything, as without Settings > Build > Show all targets.
let chosenTarget: string | null = null;

const setTarget = (name: unknown): void => {
  chosenTarget = typeof name === 'string' && /^[\w.+][\w.+-]*$/.test(name) ? name : null;
};

// Projects configured to list their targets, once each, so a configure that
// fails is not tried again every time the list is asked for.
const configuredForTargets = new Set<string>();

const listTargets = async (): Promise<GlistTarget[]> => {
  const projectRoot = requireProjectRoot();
  const targets = await readTargets(projectRoot, 'Release');
  // A build folder configured before targets were asked for tells after one configure.
  if (targets.length > 0 || building || configuredForTargets.has(projectRoot) || !existsSync(path.join(projectRoot, 'CMakeLists.txt'))) return targets;
  configuredForTargets.add(projectRoot);
  await configureNow(projectRoot);
  return projectRoot === activeProjectRoot ? readTargets(projectRoot, 'Release') : [];
};

// The program the chosen target makes, or the app's.
const programFor = async (projectRoot: string, buildType: BuildType): Promise<ProcessResult & { program?: string }> => {
  if (!chosenTarget) {
    const program = await findRunnable(projectRoot, buildType);
    return program ? { success: true, message: '', program } : { success: false, message: msg('executableMissing') };
  }
  const target = (await readTargets(projectRoot, buildType)).find((entry) => entry.name === chosenTarget);
  if (target && target.type !== 'executable') return { success: false, message: msg('notRunnable').replace('{name}', target.name) };
  return target?.artifact && existsSync(target.artifact)
    ? { success: true, message: '', program: target.artifact } : { success: false, message: msg('executableMissing') };
};

// Clean Build: everything built so far goes, CMake's cache with it, and the
// project is configured and built from scratch.
const cleanAndBuild = async (): Promise<ProcessResult> => {
  if (building) return { success: false, message: msg('buildRunning') };
  if (runProcess) return { success: false, message: msg('appRunning') };
  // What was built stays when it could not be built again.
  const location = await projectLocation();
  if (location?.blocks) return { success: false, message: location.message, location };
  try {
    await fs.rm(path.join(requireProjectRoot(), '_build'), { recursive: true, force: true });
  } catch (error) {
    return { success: false, message: `${msg('buildStartFailed')}: ${error instanceof Error ? error.message : String(error)}` };
  }
  return configureAndBuild('Release', 'clean');
};

// What a build was for, in usage data.
type BuildPurpose = 'build' | 'clean' | 'run' | 'debug' | 'profile' | 'web' | 'export';

const configureAndBuild = async (buildType: BuildType = 'Release', purpose: BuildPurpose = 'build', given?: Toolchain, shows?: (output: string) => string): Promise<ProcessResult> => {
  if (building) return { success: false, message: msg('buildRunning') };
  building = true;
  buildGeneration += 1;
  const generation = buildGeneration;
  const stopped = (): boolean => generation !== buildGeneration;
  const projectRoot = requireProjectRoot();
  const toolchain = given ?? (buildType === 'Web' ? webToolchain(projectRoot) : resolveToolchain(projectRoot));
  const buildDirectory = buildDirectoryFor(projectRoot, buildType);
  // How long each step took and how it ended, for usage data; a first build
  // configures from nothing and builds the engine too.
  const fresh = !existsSync(path.join(buildDirectory, 'CMakeCache.txt'));
  const timing = { outcome: 'start_failed', configure: 0, build: 0 };
  let cache = 'none';
  let since = Date.now();
  const took = (): number => { const now = Date.now(); const spent = now - since; since = now; return spent; };

  sendToRenderer('build:status', { running: true, label: msg('configuring') });
  try {
    const location = await projectLocation();
    if (location?.blocks) {
      timing.outcome = 'misplaced';
      return { success: false, message: location.message, location };
    }
    if (buildType !== 'Web') {
      await readyBuildCache(projectRoot, buildDirectory);
      if (stopped()) { timing.outcome = 'stopped'; return { success: false, message: msg('stopped') }; }
      cache = !buildCacheOn ? 'off' : await ccacheInUse() ? 'on' : 'failed';
      took();
    }
    const configureCode = await configure(projectRoot, buildType, toolchain, shows);
    timing.configure = took();
    if (buildType === 'Release') await rememberConfiguration(projectRoot);
    if (stopped()) { timing.outcome = 'stopped'; return { success: false, message: msg('stopped') }; }
    if (configureCode !== 0) {
      timing.outcome = 'configure_failed';
      return { success: false, message: `${msg('configureFailed')}: ${configureCode}.` };
    }
    sendToRenderer('build:status', { running: true, label: msg('building') });
    took();
    const buildCode = await runBuildCommand(
      // A bare --parallel lets make start every job at once.
      toolchain.cmake, ['--build', buildDirectory, ...(chosenTarget && buildType !== 'Web' && buildType !== 'Export' ? ['--target', chosenTarget] : []), '--parallel', String(availableParallelism())],
      projectRoot, toolchain, shows,
    );
    timing.build = took();
    timing.outcome = stopped() ? 'stopped' : buildCode === 0 ? 'succeeded' : 'build_failed';
    return buildCode === 0
      ? { success: true, message: msg('buildSucceeded') }
      : { success: false, message: `${msg('buildFailed')}: ${buildCode}.` };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { success: false, message: `${msg('buildStartFailed')}: ${message}` };
  } finally {
    track('build', {
      purpose, build_type: buildType, outcome: timing.outcome, fresh, configure_ms: timing.configure, build_ms: timing.build,
      jobs: availableParallelism(), target: chosenTarget ? 'chosen' : 'default', cache,
    });
    tellClangd();
    if (!stopped()) {
      building = false;
      sendToRenderer('build:status', { running: false, label: msg('ready') });
    }
  }
};

// Configuring again when CMake's files change, as CLion reloads a CMake project,
// so clangd follows new files and settings without a build. The files are the
// ones CMake read last time (the project's, the engine's, its plugins'); what
// they held then is kept, so a save that changes nothing, or a file CMake
// writes itself, does not configure again.
let autoConfigure = true;
let configurationWatchers: FSWatcher[] = [];
let configureTimer: NodeJS.Timeout | null = null;
let configuredContents = new Map<string, string>();

const contentHash = async (file: string): Promise<string> =>
  fs.readFile(file).then((data) => createHash('sha1').update(data).digest('hex'), () => '');

const configurationFiles = async (projectRoot: string): Promise<string[]> => {
  const buildDirectory = buildDirectoryFor(projectRoot);
  const makefile = await fs.readFile(path.join(buildDirectory, 'CMakeFiles', 'Makefile.cmake'), 'utf8').catch(() => '');
  const workspace = findAncestorWith(projectRoot, path.join('GlistEngine', 'engine')) ?? path.resolve(projectRoot, '..', '..');
  const builds = path.join(projectRoot, '_build');
  const read = cmakeInputs(makefile).map((file) => path.resolve(buildDirectory, file))
    .filter((file) => !isInside(builds, file) && (isInside(projectRoot, file) || isInside(workspace, file)));
  if (read.length > 0) return [...new Set(read)];
  // Before the first configure, or in a build folder made elsewhere: the project's, the engine's and its plugins'.
  const dependencies = await listDependencies().catch((): GlistDependency[] => []);
  return [path.join(projectRoot, 'CMakeLists.txt'), ...dependencies.map((dependency) => (dependency.kind === 'engine'
    ? path.join(dependency.path, 'engine', 'CMakeLists.txt') : path.join(dependency.path, 'CMakeLists.txt')))];
};

export const stopWatchingConfiguration = (): void => {
  configurationWatchers.forEach((watcher) => watcher.close());
  configurationWatchers = [];
  if (configureTimer) clearTimeout(configureTimer);
  configureTimer = null;
};

// Takes what the files hold now as configured, and watches them for the next change.
const rememberConfiguration = async (projectRoot: string): Promise<void> => {
  const files = await configurationFiles(projectRoot);
  const contents = new Map(await Promise.all(files.map(async (file): Promise<[string, string]> => [file, await contentHash(file)])));
  if (projectRoot !== activeProjectRoot) return;
  configuredContents = contents;
  stopWatchingConfiguration();
  if (!autoConfigure) return;
  const byFolder = new Map<string, Set<string>>();
  files.forEach((file) => {
    const names = byFolder.get(path.dirname(file)) ?? new Set<string>();
    names.add(path.basename(file));
    byFolder.set(path.dirname(file), names);
  });
  byFolder.forEach((names, folder) => {
    try {
      const watcher = watch(folder, { persistent: false }, (_event, name) => { if (name && names.has(name.toString())) scheduleConfigure(); });
      watcher.on('error', () => undefined);
      configurationWatchers.push(watcher);
    } catch { /* A folder that is gone is not watched. */ }
  });
};

const configurationChanged = async (): Promise<boolean> => {
  for (const [file, hash] of configuredContents) if (await contentHash(file) !== hash) return true;
  return false;
};

const scheduleConfigure = (): void => {
  if (configureTimer) clearTimeout(configureTimer);
  configureTimer = setTimeout(() => { configureTimer = null; void configureOnChange(); }, 1500);
};

const configureOnChange = async (): Promise<void> => {
  const projectRoot = activeProjectRoot;
  if (!autoConfigure || !projectRoot || !existsSync(path.join(projectRoot, 'CMakeLists.txt')) || !(await configurationChanged())) return;
  // A build configures on its own first; after it, this looks again.
  if (building) { scheduleConfigure(); return; }
  await configureNow(projectRoot);
};

// Configures outside a build, showing it as a build does, and says how it went.
const configureNow = async (projectRoot: string): Promise<void> => {
  building = true;
  buildGeneration += 1;
  const generation = buildGeneration;
  sendToRenderer('build:status', { running: true, label: msg('configuring') });
  let code = 1;
  try {
    // The window said so when the project opened; CMake's errors would add nothing.
    if ((await projectLocation())?.blocks) return;
    sendToRenderer('build:output', outputBanner(msg('outputConfigure')));
    code = await configure(projectRoot, 'Release', resolveToolchain(projectRoot));
    tellClangd();
  } catch (error) {
    sendToRenderer('build:output', `${msg('buildStartFailed')}: ${error instanceof Error ? error.message : String(error)}\n`);
  } finally {
    if (generation === buildGeneration) {
      building = false;
      sendToRenderer('build:status', { running: false, label: msg('ready') });
    }
  }
  if (generation !== buildGeneration || projectRoot !== activeProjectRoot) return;
  await rememberConfiguration(projectRoot);
  sendToRenderer('build:configured', { success: code === 0, message: code === 0 ? msg('configured') : `${msg('configureFailed')}: ${code}.` });
};

// Settings > General's list, for the explorer and search.
const setHiddenFolderList = (text: unknown): void => {
  if (typeof text === 'string') setHiddenFolders(hiddenFolderList(text));
};

const setAutoConfigure = (on: unknown): void => {
  autoConfigure = on !== false;
  if (activeProjectRoot) void rememberConfiguration(activeProjectRoot);
  else stopWatchingConfiguration();
};

const readAppName = async (projectRoot: string): Promise<string> => {
  try {
    const cmake = await fs.readFile(path.join(projectRoot, 'CMakeLists.txt'), 'utf8');
    const appName = cmake.match(/set\s*\(\s*APP_NAME\s+["']?([^\s"')]+)/i);
    if (appName) return appName[1];
    return cmake.match(/project\s*\(\s*["']?([^\s"')]+)/i)?.[1] ?? path.basename(projectRoot);
  } catch {
    return path.basename(projectRoot);
  }
};

const findRunnable = async (projectRoot: string, buildType: BuildType = 'Release'): Promise<string | null> => {
  const buildDirectory = buildDirectoryFor(projectRoot, buildType);
  const appName = await readAppName(projectRoot);
  const expected = path.join(buildDirectory, process.platform === 'win32' ? `${appName}.exe` : appName);
  if (existsSync(expected)) return expected;
  try {
    const files = await fs.readdir(buildDirectory, { withFileTypes: true });
    for (const file of files) {
      if (!file.isFile() || file.name.toLowerCase().includes('shadertoheader')) continue;
      const candidate = path.join(buildDirectory, file.name);
      if (process.platform === 'win32' ? file.name.endsWith('.exe') : ((await fs.stat(candidate)).mode & 0o111) !== 0) {
        return candidate;
      }
    }
    return null;
  } catch {
    return null;
  }
};

// How a program ended, for usage data: by itself, with an error, in a crash (a
// signal, or on Windows an exception's status), or stopped from the studio.
const endedAs = (code: number | null, stopped: boolean): string => {
  if (stopped) return 'stopped';
  if (code === 0) return 'exited';
  return code === null || code >= 0xC0000000 ? 'crashed' : 'failed';
};

// About 2.5 MB a second at the batches' pace: far more than can be read, and what the window keeps up with.
const runOutputLimit = 128 * 1024;

const runProject = (): Promise<ProcessResult> => buildAndLaunch('Release', 'run');

// Builds a configuration and runs its program, its output in the window; when
// launched is given, it runs once the program has started, as Profile opens
// Tracy's viewer then.
const buildAndLaunch = async (buildType: BuildType, purpose: BuildPurpose, launched?: () => Promise<void>): Promise<ProcessResult> => {
  if (runProcess) return { success: false, message: msg('appRunning') };
  const projectRoot = requireProjectRoot();
  sendToRenderer('run:output', outputBanner(msg(purpose === 'profile' ? 'outputProfile' : 'outputBuildAndRun')));
  const buildResult = await configureAndBuild(buildType, purpose);
  if (!buildResult.success) {
    return { ...buildResult, message: `${msg('runCancelled')}: ${buildResult.message}` };
  }
  const found = await programFor(projectRoot, buildType);
  if (!found.program) return found;
  const executable = found.program;
  const toolchain = resolveToolchain(projectRoot);
  sendToRenderer('run:output', `\n> ${executable}\n`);
  try {
    const child = spawn(executable, runArguments, {
      // Glist resolves asset paths relative to the project directory. The
      // executable lives in _build/Release, but it must run from projectRoot.
      cwd: projectRoot,
      env: processEnvironment(toolchain),
      windowsHide: false,
      detached: ownProcessGroup,
    });
    runProcess = child;
    sendToRenderer('run:status', { running: true });
    // A game logging every frame can print more than a window could show, so
    // at most a batch's worth goes, the newest, with a yellow note for the rest.
    const shown = outputStream((text) => sendToRenderer('run:output', text), {
      limit: runOutputLimit,
      skipped: (count) => `\x1b[33m${msg('outputSkipped').replace('{count}', count.toLocaleString(language))}\x1b[39m`,
    });
    child.stdout.on('data', shown.reader());
    child.stderr.on('data', shown.reader(errorOutput));
    child.once('error', (error) => { shown.flush(); sendToRenderer('run:output', `${msg('launchFailed')}: ${error.message}\n`); });
    const startedAt = Date.now();
    child.once('close', (exitCode) => {
      shown.flush();
      track('program_ended', { seconds: Math.round((Date.now() - startedAt) / 1000), outcome: endedAs(exitCode, runProcess !== child) });
      if (runProcess !== child) return;
      runProcess = null;
      // A stopped app has no exit code, only the signal that ended it.
      sendToRenderer('run:status', { running: false, exitCode: exitCode ?? undefined });
    });
    if (launched) await launched();
    return { success: true, message: `${path.basename(executable)} ${msg('launched')}.` };
  } catch (error) {
    runProcess = null;
    const message = error instanceof Error ? error.message : String(error);
    return { success: false, message: `${msg('launchFailed')}: ${message}` };
  }
};

// Run > Profile with Tracy: the Profile build, run with Tracy's viewer connected
// to it. The viewer has to be the version the engine builds in, installed
// from Settings or when asked here; without one the window is told which.
const profilerStatus = (): GlistProfilerStatus => {
  const version = engineTracyVersion(engineFolder());
  const viewer = version ? tracyViewerFor(version) : null;
  return {
    version, available: Boolean(viewer), installed: Boolean(version && installedTracy(studioHome(), version)), size: viewer?.size ?? 0,
  };
};
const profileProject = async (): Promise<GlistProfileStart> => {
  const status = profilerStatus();
  if (!status.version) return { success: false, message: msg('profileNoTracy'), noProfiler: true };
  const viewer = installedTracy(studioHome(), status.version);
  if (!viewer) {
    return status.available
      ? { success: false, message: msg('profileViewerMissing').replace('{version}', status.version), missingProfiler: true }
      : { success: false, message: msg('profileNoViewer').replace('{version}', status.version), noProfiler: true };
  }
  const environment = processEnvironment(resolveToolchain(requireProjectRoot()));
  return { ...await buildAndLaunch('Profile', 'profile', () => openTracy(viewer, environment)) };
};
let installingProfiler = false;
const installProfiler = async (): Promise<ProcessResult> => {
  const { version, available } = profilerStatus();
  if (!version || !available) return { success: false, message: msg(version ? 'profileNoViewer' : 'profileNoTracy').replace('{version}', version ?? '') };
  if (installingProfiler) return { success: false, message: msg('profilerInstalling') };
  installingProfiler = true;
  try {
    await installTracy(studioHome(), version, tellDownload('profiler'));
    return { success: true, message: msg('profilerInstalled').replace('{version}', version) };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    installingProfiler = false;
  }
};
// Run > Run Web Version: the project built with Emscripten, the way Glist
// Engine builds for the web through gipWebGL, and its page served to a browser
// on this computer (web-build.ts, web-serve.ts). The SDK is the one EMSDK
// names, the studio's own, which it installs, or one beside the engine.
const studioEmsdk = (): string => path.join(studioHome(), 'emsdk');
const emsdkFor = (): string | null => findEmsdk([process.env.EMSDK, studioEmsdk(), path.join(glistRoot(), 'emsdk')]);
const webToolchain = (projectRoot: string): Toolchain => {
  const toolchain = resolveToolchain(projectRoot);
  const emsdk = emsdkFor();
  if (!emsdk) return toolchain;
  return { ...toolchain, environment: emsdkEnvironment(emsdk, processEnvironment(toolchain).PATH ?? '') };
};
// The app's assets beside the build, packed into the page; gipWebGL among the
// plugins; and the page linked again, so that changed assets are packed too.
const configureWeb = async (projectRoot: string, buildDirectory: string, toolchain: Toolchain): Promise<number> => {
  const emsdk = emsdkFor();
  if (!emsdk) throw new Error(msg('webNoEmscripten'));
  await fs.mkdir(buildDirectory, { recursive: true });
  await fs.writeFile(path.join(buildDirectory, webProjectIncludeName), webProjectInclude, 'utf8');
  const assets = path.join(projectRoot, 'assets');
  const packed = existsSync(assets);
  await fs.rm(path.join(buildDirectory, 'assets'), { recursive: true, force: true });
  if (packed) await fs.cp(assets, path.join(buildDirectory, 'assets'), { recursive: true });
  const name = await webAppName(projectRoot);
  await Promise.all(webOutputs(name).map((file) => fs.rm(path.join(buildDirectory, file), { force: true })));
  return runBuildCommand(toolchain.cmake, webConfigureArgs(projectRoot, buildDirectory, emsdk, packed, toolchain.generator), projectRoot, toolchain);
};
const webAppName = async (projectRoot: string): Promise<string> =>
  appName(await fs.readFile(path.join(projectRoot, 'CMakeLists.txt'), 'utf8').catch(() => '')) ?? path.basename(projectRoot);
const webServer = createWebServer();
// The page a web build makes, or why there is none.
const buildWebPage = async (projectRoot: string, purpose: BuildPurpose): Promise<GlistWebRun> => {
  const location = await projectLocation();
  if (location?.blocks) return { success: false, message: location.message, location };
  if (!emsdkFor()) return { success: false, message: msg('webNoEmscripten'), missingEmscripten: true };
  const workspace = findAncestorWith(projectRoot, path.join('GlistEngine', 'engine')) ?? path.resolve(projectRoot, '..', '..');
  if (!existsSync(path.join(workspace, 'glistplugins', 'gipWebGL', 'CMakeLists.txt'))) {
    return { success: false, message: msg('webNoPlugin'), missingPlugin: 'gipWebGL' };
  }
  const build = await configureAndBuild('Web', purpose);
  if (!build.success) return { success: false, message: `${msg(purpose === 'export' ? 'exportCancelled' : 'runCancelled')}: ${build.message}` };
  const page = `${await webAppName(projectRoot)}.html`;
  if (!existsSync(path.join(buildDirectoryFor(projectRoot, 'Web'), page))) return { success: false, message: msg('webNoPage').replace('{name}', page) };
  return build;
};
const runWeb = async (): Promise<GlistWebRun> => {
  const projectRoot = requireProjectRoot();
  sendToRenderer('run:output', outputBanner(msg('outputWeb')));
  const built = await buildWebPage(projectRoot, 'web');
  if (!built.success) return built;
  const folder = buildDirectoryFor(projectRoot, 'Web');
  const name = await webAppName(projectRoot);
  const page = await fs.readFile(path.join(folder, `${name}.html`), 'utf8');
  await fs.writeFile(path.join(folder, webTabPageName), webTabPage(page, markupText(name), name), 'utf8');
  const address = `http://127.0.0.1:${await webServer.serve(folder)}/`;
  const url = `${address}${encodeURIComponent(`${name}.html`)}`;
  // Those it is shared with get this one from now on.
  await share.update().catch((error: unknown) => sendToRenderer('run:output', `${msg('shareNotUpdated')} ${error instanceof Error ? error.message : String(error)}\n`));
  return { success: true, message: msg('webServed').replace('{url}', url), app: { name, url, tab: `${address}${webTabPageName}` } };
};

// Run > Share Online (web-share.ts): a copy of the last web build, as an export
// of it would be, in a folder of its own. Two take turns, since the one before
// is still being given out while the next is copied.
let shareTurn = 0;
// The last share's copies, on their way out.
let shareGone: Promise<void> = Promise.resolve();
const shareFolder = (projectRoot: string): string => path.join(projectRoot, '_build', 'WebShare');
const copyToShare = async (projectRoot: string): Promise<string> => {
  await shareGone;
  shareTurn = 1 - shareTurn;
  const folder = path.join(shareFolder(projectRoot), String(shareTurn));
  await copyWebApp(buildDirectoryFor(projectRoot, 'Web'), await webAppName(projectRoot), folder, (await readExportSettings(projectRoot)).name, new Map());
  return folder;
};
const describeShare = (state: ShareState): GlistShare => ({
  ...state,
  problem: state.problem && msg(state.problem),
  ...(state.status === 'off' && !installedProgram(studioHome(), cloudflared) ? { download: cloudflared.build?.size } : {}),
});
const share = createShare({
  changed: (state) => sendToRenderer('share:changed', describeShare(state)),
  program: async (signal, progress) => {
    const { build } = cloudflared;
    if (!build) throw new ShareFailed('shareNoProgram');
    const installed = installedProgram(studioHome(), cloudflared);
    if (installed && await cloudflared.starts(installed)) return installed;
    // One an antivirus took or keeps from starting is fetched once more.
    if (installed) await removeProgram(studioHome(), cloudflared);
    let told = 0;
    return installProgram(studioHome(), cloudflared, signal, (received) => {
      const part = Math.floor((received / build.size) * 100) / 100;
      if (part > told) { told = part; progress(part); }
    });
  },
  settings: path.join(studioHome(), 'cloudflared'),
});
const startShare = async (): Promise<void> => {
  const projectRoot = requireProjectRoot();
  if (!existsSync(path.join(buildDirectoryFor(projectRoot, 'Web'), `${await webAppName(projectRoot)}.html`))) throw new Error(msg('shareNothing'));
  await share.start((await readExportSettings(projectRoot)).name, () => copyToShare(projectRoot));
};
export const stopShare = (): void => {
  share.stop();
  if (activeProjectRoot) shareGone = fs.rm(shareFolder(activeProjectRoot), { recursive: true, force: true }).catch((): undefined => undefined);
};
// Run > Export: the app built for this computer, for the web, for Android or for
// iOS, with all it needs, into the project's _export folder (app-export.ts,
// android-export.ts, ios-export.ts).
let exportIcons: IconSizes = new Map();

const exportProblems = { name: 'exportBadName', id: 'exportBadId', version: 'exportBadVersion', build: 'exportBadBuild', permissions: 'exportBadPermission' } as const;

const exportState = async (): Promise<GlistExportState> => {
  const projectRoot = requireProjectRoot();
  const icon = path.join(projectRoot, appIconPath);
  return {
    settings: await readExportSettings(projectRoot), system: desktopSystem(), processor: processorName(),
    downloads: process.platform === 'darwin' && !installedMacLibraries(studioHome()), icon: existsSync(icon) ? icon : null, ...await readExported(projectRoot),
  };
};
const processorName = (): string => (process.arch === 'arm64' ? (process.platform === 'darwin' ? 'Apple silicon' : 'ARM64') : process.platform === 'darwin' ? 'Intel' : 'x86-64');

// The icon is the app's own, which its window has too; a new one takes its place.
const setExportSettings = async (given: unknown, icon: unknown): Promise<GlistExportSettings> => {
  const projectRoot = requireProjectRoot();
  const settings = exportSettings(given, await readExportSettings(projectRoot));
  const problem = settingsProblem(settings);
  if (problem) throw new Error(msg(exportProblems[problem]));
  await saveExportSettings(projectRoot, settings);
  if (typeof icon === 'string' && icon) {
    const png = Buffer.from(icon, 'base64');
    if (png.toString('latin1', 1, 4) !== 'PNG') throw new Error(msg('fileRequired'));
    await fs.mkdir(path.join(projectRoot, path.dirname(appIconPath)), { recursive: true });
    await fs.writeFile(path.join(projectRoot, appIconPath), png);
  }
  return settings;
};

// Work on what a build made, or that builds with other tools than CMake: a
// build as far as the window and Stop are concerned.
const asBuild = async (label: string, work: (stopped: () => boolean) => Promise<GlistExportResult>): Promise<GlistExportResult> => {
  if (building) return { success: false, message: msg('buildRunning') };
  building = true;
  buildGeneration += 1;
  const generation = buildGeneration;
  const stopped = (): boolean => generation !== buildGeneration;
  sendToRenderer('build:status', { running: true, label });
  try {
    return await work(stopped);
  } catch (error) {
    if (error instanceof MissingLibraries) return { success: false, message: msg('exportMissing').replace('{names}', () => error.names.join(', ')) };
    if (error instanceof OneProcessorOnly) return { success: false, likeThisMac: true, message: msg('exportOneProcessor').replace('{name}', () => error.names.join(', ')) };
    return { success: false, message: `${msg('exportFailed')}: ${error instanceof Error ? error.message : String(error)}` };
  } finally {
    if (!stopped()) {
      building = false;
      sendToRenderer('build:status', { running: false, label: msg('ready') });
    }
  }
};

// Said where, in a line; what to do with it is the window's to say, in a tab of
// its own (exported-page.ts), again later too.
const exportedAs = async (
  projectRoot: string, exported: ExportedApp, { name, id, version, build }: GlistExportSettings, word: keyof Words['studio'],
  made: Pick<GlistExported, 'kind' | 'simulator' | 'key' | 'large' | 'universal'>,
): Promise<GlistExportResult> => {
  const files = [exported.app, ...(exported.archive ? [exported.archive] : [])].map((file) => path.relative(projectRoot, file));
  const whole: GlistExported = {
    name, id, version, build, files, system: desktopSystem(), minimum: exported.minimum,
    processor: processorName(), ...made,
  };
  // Without the record, all that is lost is the way back to it.
  await keepExported(projectRoot, whole).catch((error) => log('warn', `export not kept: ${error instanceof Error ? error.message : String(error)}`));
  const values: Record<string, string> = { app: files[0], archive: path.basename(files[1] ?? ''), simulator: made.simulator ?? '' };
  return { success: true, made: whole, message: msg(word).replace(/\{(\w+)\}/g, (all, value: string) => values[value] ?? all) };
};

// An app for every Mac is built with libraries of its own, which are downloaded
// the first time; the window asks for them, and shows how far they are.
let gettingLibraries: AbortController | null = null;
const getMacLibraries = (): Promise<GlistExportResult> => asBuild(msg('macLibrariesGetting'), async (stopped) => {
  gettingLibraries = new AbortController();
  try {
    await installMacLibraries(studioHome(), tellDownload('mac-libraries'), gettingLibraries.signal);
    return { success: true, message: msg('macLibrariesReady') };
  } catch (error) {
    if (stopped()) return { success: false, message: msg('stopped') };
    return { success: false, likeThisMac: true, message: msg('macLibrariesFailed').replace('{error}', () => (error instanceof Error ? error.message : String(error))) };
  } finally {
    gettingLibraries = null;
  }
});

const exportDesktopOrWeb = async (projectRoot: string, web: boolean, settings: GlistExportSettings): Promise<GlistExportResult> => {
  const universal = !web && process.platform === 'darwin' && settings.universal;
  const macLibraries = universal ? installedMacLibraries(studioHome()) : null;
  if (universal && !macLibraries) return { success: false, missingMacLibraries: true, message: msg('macLibrariesGetting') };
  const ours = resolveToolchain(projectRoot);
  let output = '';
  const built: GlistWebRun = web ? await buildWebPage(projectRoot, 'export') : await configureAndBuild(
    'Export', 'export', macLibraries ? { ...ours, macLibraries, environment: { ...ours.environment, ...universalEnvironment(macLibraries) } } : ours,
    (text) => { output = (output + text).slice(-1_000_000); return text; },
  );
  if (!built.success) {
    if (built.missingEmscripten || built.missingPlugin) return built;
    const lacking = universal ? forOneOnly(output) : null;
    if (lacking) return { success: false, likeThisMac: true, message: msg('exportOneProcessor').replace('{name}', () => lacking) };
    return { ...built, unbuilt: true, message: web ? built.message : `${msg('exportCancelled')}: ${built.message}` };
  }
  const buildDirectory = buildDirectoryFor(projectRoot, web ? 'Web' : 'Export');
  const place = path.join(projectRoot, exportFolderName);
  return asBuild(msg('exporting'), async () => {
    let exported: ExportedApp;
    if (web) exported = await exportWeb(settings, exportIcons, buildDirectory, await webAppName(projectRoot), place);
    else {
      const program = (await readTargets(projectRoot, 'Export')).find((entry) => entry.app)?.artifact;
      if (!program || !existsSync(program)) return { success: false, message: msg('executableMissing') };
      exported = await exportDesktop({
        settings, icons: exportIcons, program, buildDirectory, output: place, assets: path.join(projectRoot, 'assets'), universal,
        toolFolders: ours.toolBin ? [ours.toolBin] : [], pluginFolders: ours.pluginBins ?? [],
      });
    }
    if (exported.libraries.length > 0) {
      sendToRenderer('build:output', `\n${msg('exportLibraries').replace('{names}', () => exported.libraries.sort((a, b) => a.localeCompare(b)).join(', '))}\n`);
    }
    return exportedAs(projectRoot, exported, settings, exported.archive ? 'exported' : 'exportedNoArchive', web
      ? { kind: 'web', large: await tooLargeForSites(exported.app) } : { kind: 'desktop', ...(universal ? { universal } : {}) });
  });
};

// Google's tools as builds would find them, with the variables set in Settings.
const androidComputer = (projectRoot: string): Computer => ({
  platform: process.platform, arch: process.arch, env: processEnvironment(resolveToolchain(projectRoot)), home: homedir(),
});

const signingKey = (given: unknown): GlistSigningKey | null => {
  const { file, alias, password, keyPassword } = (given ?? {}) as Partial<Record<keyof GlistSigningKey, unknown>>;
  if (typeof file !== 'string' || typeof alias !== 'string' || typeof password !== 'string') return null;
  return { file, alias, password, ...(typeof keyPassword === 'string' && keyPassword ? { keyPassword } : {}) };
};
const keyProblems = { file: 'keyNoFile', password: 'keyBadPassword', alias: 'keyNoAlias', other: 'keyBad' } as const;

const pluginsBeside = (projectRoot: string): string =>
  path.join(findAncestorWith(projectRoot, path.join('GlistEngine', 'engine')) ?? path.resolve(projectRoot, '..', '..'), 'glistplugins');

const exportAndroid = async (projectRoot: string, settings: GlistExportSettings, iconColor: string, key: GlistSigningKey | null): Promise<GlistExportResult> => {
  const location = await projectLocation();
  if (location?.blocks) return { success: false, message: location.message, location };
  const computer = androidComputer(projectRoot);
  if (!androidBuildsHere(computer)) return { success: false, message: msg('androidNotHere') };
  if (settings.console) return { success: false, message: msg('phoneConsole') };
  const sdk = findAndroidSdk(computer);
  const jdk = findJdk(computer);
  if (!sdk || !jdk) return { success: false, message: msg(sdk ? 'androidNoJdk' : 'androidNoSdk'), missingAndroid: true };
  const plugins = pluginsBeside(projectRoot);
  if (!existsSync(path.join(plugins, androidPlugin, 'CMakeLists.txt'))) return { success: false, message: msg('androidNoPlugin'), missingPlugin: androidPlugin };
  const problem = key ? await keyProblem(jdk, key) : null;
  if (problem) return { success: false, message: msg(keyProblems[problem.kind]).replace('{file}', () => key?.file ?? '').replace('{alias}', () => key?.alias ?? '').replace('{error}', () => problem.text) };

  const folder = path.join(projectRoot, '_build', 'Android');
  return asBuild(msg('building'), async (stopped) => {
    const fresh = !existsSync(path.join(folder, 'app', 'build'));
    await readyBuildCache(projectRoot, folder);
    if (stopped()) return { success: false, message: msg('stopped') };
    const ccache = await ccacheInUse();
    const cache = await cacheIncludeFile(studioHome(), folder, ccache);
    await writeAndroidProject(
      { settings, icons: exportIcons, iconColor, projectRoot, plugins, sdk, cache }, folder, path.join(path.dirname(host.templateRoot), 'android', 'gradle-wrapper.jar'),
    );
    if (fresh) sendToRenderer('build:output', `\n${msg('androidFirst')}\n`);
    const { program, args, environment } = gradleCommand(jdk, sdk, key);
    const readable = gradleOutput();
    let output = '';
    const since = Date.now();
    const code = await runBuildCommand(program, args, folder, { ...resolveToolchain(projectRoot), environment }, (text) => {
      output = (output + text).slice(-100_000);
      return readable(text);
    });
    track('build', {
      purpose: 'export', build_type: 'Android', outcome: stopped() ? 'stopped' : code === 0 ? 'succeeded' : 'build_failed', fresh,
      configure_ms: 0, build_ms: Date.now() - since, jobs: availableParallelism(), target: 'default', cache: !buildCacheOn ? 'off' : ccache ? 'on' : 'failed',
    });
    if (stopped()) return { success: false, message: msg('stopped') };
    if (code !== 0) {
      const reason = gradleProblem(output);
      return reason ? { success: false, message: msg(reason === 'licenses' ? 'androidLicenses' : 'androidOffline') }
        : { success: false, unbuilt: true, message: `${msg('exportCancelled')}: ${msg('buildFailed')}: ${code}.` };
    }
    const exported = await packAndroid(settings, folder, path.join(projectRoot, exportFolderName), Boolean(key));
    return exportedAs(projectRoot, exported, settings, key ? 'exportedAndroid' : 'exportedFile', key ? { kind: 'android-own', key: key.file } : { kind: 'android-test' });
  });
};

const appleExport = (given: unknown): GlistAppleExport => {
  const { for: purpose, team } = (given ?? {}) as Partial<Record<keyof GlistAppleExport, unknown>>;
  if (purpose !== 'devices' && purpose !== 'store') return { for: 'simulator', team: '' };
  return { for: purpose, team: typeof team === 'string' ? team.trim() : '' };
};
const xcodeProblems = { license: 'iosLicense', platform: 'iosPlatform', signing: 'iosSigning' } as const;
let xcodeProject: string | null = null;

const exportIos = async (projectRoot: string, settings: GlistExportSettings, apple: GlistAppleExport): Promise<GlistExportResult> => {
  const location = await projectLocation();
  if (location?.blocks) return { success: false, message: location.message, location };
  if (process.platform !== 'darwin') return { success: false, message: msg('iosNotHere') };
  if (settings.console) return { success: false, message: msg('phoneConsole') };
  if (needsReason(settings) && !settings.reason) return { success: false, message: msg('iosNoReason') };
  if (apple.for !== 'simulator' && !teamPattern.test(apple.team)) return { success: false, message: msg('iosBadTeam') };
  if (apple.for === 'store' && !exportIcons.has(1024)) return { success: false, message: msg('iosNoIcon') };
  const toolchain = resolveToolchain(projectRoot);
  const developer = await findXcode(processEnvironment(toolchain));
  if (!developer) return { success: false, message: msg('iosNoXcode'), missingXcode: true };
  const place = iosPlace(projectRoot);
  if (!existsSync(path.join(place.plugins, iosPlugin, 'CMakeLists.txt'))) return { success: false, message: msg('iosNoPlugin'), missingPlugin: iosPlugin };

  const app = { settings, icons: exportIcons, apple };
  return asBuild(msg('configuring'), async (stopped) => {
    const withXcode = { ...toolchain, environment: { ...toolchain.environment, DEVELOPER_DIR: developer } };
    const stoppedResult = { success: false, message: msg('stopped') };
    const fresh = !existsSync(iosBuildFolder(place, apple.for));
    const timing = { outcome: 'build_failed', configure: 0, build: 0 };
    let output = '';
    let since = Date.now();
    const took = (): number => { const now = Date.now(); const spent = now - since; since = now; return spent; };
    const command = (program: string, args: string[], shows = (text: string): string => text): Promise<number> => runBuildCommand(program, args, projectRoot, withXcode, (text) => {
      output = (output + text).slice(-100_000);
      return shows(text);
    });
    // What went wrong with Xcode or the signing, or else a failed build. The
    // project, once it is made, may be opened in Xcode to see to it there.
    const failed = (reason: string): GlistExportResult => {
      const problem = xcodeProblem(output);
      const xcode = xcodeProject !== null;
      return problem ? { success: false, xcode, message: msg(xcodeProblems[problem.kind]).replace('{error}', () => problem.text) }
        : { success: false, unbuilt: true, xcode, message: `${msg('exportCancelled')}: ${reason}` };
    };
    try {
      xcodeProject = null;
      await writeIosFiles(app, place);
      await clearIos(place);
      const configured = await command(toolchain.cmake, configureIos(app, place));
      timing.configure = took();
      if (stopped()) return stoppedResult;
      if (configured !== 0) { timing.outcome = 'configure_failed'; return failed(`${msg('configureFailed')}: ${configured}.`); }
      const made = await madeProject(place, apple.for);
      xcodeProject = made.project;

      sendToRenderer('build:status', { running: true, label: msg('building') });
      const xcodebuild = xcodeTool(developer, 'xcodebuild');
      const steps = [buildIos(made, place, apple.for), ...(apple.for === 'simulator' ? [] : [exportIpa(place)])];
      for (const step of steps) {
        const code = await command(xcodebuild, step, xcodeOutput());
        timing.build += took();
        if (stopped()) return stoppedResult;
        if (code !== 0) return failed(`${msg('buildFailed')}: ${code}.`);
      }
      timing.outcome = 'succeeded';
    } finally {
      track('build', {
        purpose: 'export', build_type: 'iOS', outcome: stopped() ? 'stopped' : timing.outcome, fresh,
        configure_ms: timing.configure, build_ms: timing.build, jobs: availableParallelism(), target: 'default', cache: 'none',
      });
    }

    const exported = await packIos(app, place, path.join(projectRoot, exportFolderName));
    if (apple.for !== 'simulator') return exportedAs(projectRoot, exported, settings, 'exportedFile', { kind: apple.for });
    sendToRenderer('build:status', { running: true, label: msg('iosStarting') });
    const simulator = await findSimulator(developer).catch((): null => null);
    let started = simulator !== null;
    if (simulator) {
      for (const [program, ...args] of startInSimulator(developer, simulator, exported.app, settings)) {
        started = started && await command(program, args) === 0;
        if (stopped()) return stoppedResult;
      }
    }
    return exportedAs(projectRoot, exported, settings, started ? 'exportedSimulator' : 'exportedNoSimulator', {
      kind: 'simulator', ...(started && simulator ? { simulator: simulator.name } : {}),
    });
  });
};

const iosPlace = (projectRoot: string): IosPlace => ({ projectRoot, plugins: pluginsBeside(projectRoot), folder: path.join(projectRoot, '_build', 'iOS') });
const openWithXcode = async (projectRoot: string, file: string | null, missing: 'iosNoProject' | 'iosNoArchive'): Promise<void> => {
  const developer = await findXcode(processEnvironment(resolveToolchain(projectRoot)));
  if (!developer) throw new Error(msg('iosNoXcode'));
  if (!file || !existsSync(file)) throw new Error(msg(missing));
  await openXcode(developer, file);
};
// The project of the last export, which may have failed, or of one before the studio started.
const openInXcode = async (): Promise<void> => {
  const projectRoot = requireProjectRoot();
  const { last } = await readExported(projectRoot);
  const purpose = last?.kind === 'simulator' || last?.kind === 'devices' || last?.kind === 'store' ? last.kind : null;
  const kept = xcodeProject || !purpose ? xcodeProject : await madeProject(iosPlace(projectRoot), purpose).then(({ project }) => project, (): null => null);
  await openWithXcode(projectRoot, kept, 'iosNoProject');
};
const openArchive = async (): Promise<void> => {
  const projectRoot = requireProjectRoot();
  await openWithXcode(projectRoot, archiveFolder(iosPlace(projectRoot)), 'iosNoArchive');
};

const phoneProblems = {
  none: 'phoneNone', unauthorized: 'phoneUnauthorized', offline: 'phoneOffline', otherKey: 'phoneOtherKey', newer: 'phoneNewer', old: 'phoneOld',
  refused: 'phoneRefused', space: 'phoneSpace', other: 'phoneFailed',
} as const;
const installOnPhone = async (): Promise<ProcessResult> => {
  const projectRoot = requireProjectRoot();
  const { last } = await readExported(projectRoot);
  const apk = last?.files.find((file) => file.endsWith('.apk'));
  if (!last || !apk) return { success: false, message: msg('phoneNoApp') };
  const sdk = findAndroidSdk(androidComputer(projectRoot));
  const adb = sdk ? findAdb(sdk) : null;
  if (!adb) return { success: false, message: msg(sdk ? 'phoneNoAdb' : 'androidNoSdk') };
  try {
    const phones = await installOnPhones(adb, path.join(projectRoot, apk), last.id);
    return { success: true, message: msg('phoneInstalled').replace('{phones}', () => phones.join(', ')) };
  } catch (error) {
    if (!(error instanceof PhoneError)) throw error;
    return { success: false, message: msg(phoneProblems[error.kind]).replace('{minimum}', () => last.minimum).replace('{error}', () => error.message) };
  }
};
export { letPhonesGo };

const exportProject = async (target: unknown, icons: unknown, phone?: unknown): Promise<GlistExportResult> => {
  const projectRoot = requireProjectRoot();
  sendToRenderer('build:output', outputBanner(msg('outputExport')));
  const settings = await readExportSettings(projectRoot);
  const problem = settingsProblem(settings);
  if (problem) return { success: false, message: msg(exportProblems[problem]) };
  exportIcons = readIconSizes(icons);
  const { iconColor, key, apple } = (phone ?? {}) as Partial<Record<keyof GlistPhoneExport, unknown>>;
  if (target === 'ios') return exportIos(projectRoot, settings, appleExport(apple));
  return target === 'android' ? exportAndroid(projectRoot, settings, typeof iconColor === 'string' ? iconColor : '', signingKey(key))
    : exportDesktopOrWeb(projectRoot, target === 'web', settings);
};

// Beside the engine, where it is not lost with the project nor sent with it.
const createSigningKey = async (alias: unknown, password: unknown): Promise<string> => {
  const projectRoot = requireProjectRoot();
  if (typeof alias !== 'string' || !/^[A-Za-z0-9][\w.-]*$/.test(alias)) throw new Error(msg('keyBadAlias'));
  if (typeof password !== 'string' || password.length < 6) throw new Error(msg('keyShortPassword'));
  const jdk = findJdk(androidComputer(projectRoot));
  if (!jdk) throw new Error(msg('androidNoJdk'));
  return createKey(jdk, path.join(glistRoot(), 'keys'), await readExportSettings(projectRoot), alias, password);
};

// Emscripten into the studio's folder, as its agents are: the SDK cloned at the
// version web builds are made with, then installed and activated, about a
// gigabyte, said in the Output panel as a build is.
let installingEmscripten = false;
const installEmscripten = async (): Promise<ProcessResult> => {
  if (installingEmscripten || building) return { success: false, message: msg('buildRunning') };
  installingEmscripten = true;
  building = true;
  const folder = studioEmsdk();
  const toolchain = resolveToolchain(activeProjectRoot ?? projectsDirectory());
  const emsdk = path.join(folder, process.platform === 'win32' ? 'emsdk.bat' : 'emsdk');
  const progress = readEmsdkProgress(tellDownload('emscripten'));
  // Its installer, in Python, would hold back which file it is at until long after.
  const unbuffered = { ...toolchain, environment: { ...toolchain.environment, PYTHONUNBUFFERED: '1' } };
  sendToRenderer('build:status', { running: true, label: msg('installingEmscripten') });
  try {
    if (!existsSync(emsdk)) {
      await fs.rm(folder, { recursive: true, force: true });
      await fs.mkdir(path.dirname(folder), { recursive: true });
      const cloned = await runBuildCommand('git', ['clone', '--depth', '1', '--branch', emscriptenVersion, emsdkRepository, folder], path.dirname(folder), toolchain);
      if (cloned !== 0) return { success: false, message: msg('emscriptenInstallFailed') };
    }
    for (const step of ['install', 'activate']) {
      const code = await runBuildCommand(emsdk, [step, emscriptenVersion], folder, unbuffered, (text) => { progress(text); return text; });
      if (code !== 0) return { success: false, message: msg('emscriptenInstallFailed') };
    }
    return { success: true, message: msg('emscriptenInstalled').replace('{version}', emscriptenVersion) };
  } catch (error) {
    return { success: false, message: `${msg('emscriptenInstallFailed')}: ${error instanceof Error ? error.message : String(error)}` };
  } finally {
    installingEmscripten = false;
    building = false;
    sendToRenderer('build:status', { running: false, label: msg('ready') });
  }
};

export const stopProcesses = (): ProcessResult => {
  let stopped = false;
  if (building) {
    buildGeneration += 1;
    building = false;
    gettingLibraries?.abort();
    if (buildProcess) killTree(buildProcess);
    buildProcess = null;
    stopped = true;
  }
  if (runProcess) { killTree(runProcess); runProcess = null; stopped = true; }
  sendToRenderer('build:status', { running: false, label: msg('ready') });
  sendToRenderer('run:status', { running: false });
  return { success: stopped, message: msg(stopped ? 'stopped' : 'nothingToStop') };
};

// Projects opened before, newest first, kept in Glist Studio's folder so both
// the app and the browser build share them.
interface RecentProject { root: string; openedAt: number }
const recentProjectsFile = (): string => path.join(studioHome(), 'recent-projects.json');

const readRecentProjects = async (): Promise<RecentProject[]> => {
  try {
    const saved = JSON.parse(await fs.readFile(recentProjectsFile(), 'utf8')) as unknown;
    const entries = (Array.isArray(saved) ? saved : []).filter((entry): entry is RecentProject => typeof entry?.root === 'string' && Number.isFinite(entry?.openedAt));
    // Once each: remembered in two spellings, it is one folder.
    const spelled = await Promise.all(entries.map(async (entry) => ({ ...entry, root: await asSpelled(entry.root) })));
    return spelled.filter((entry, index) => spelled.findIndex((other) => other.root === entry.root) === index);
  } catch {
    return [];
  }
};

const rememberProject = async (root: string): Promise<void> => {
  const recent = [{ root, openedAt: Date.now() }, ...(await readRecentProjects()).filter((entry) => entry.root !== root)];
  await fs.mkdir(studioHome(), { recursive: true });
  await fs.writeFile(recentProjectsFile(), JSON.stringify(recent.slice(0, 50), null, 2), 'utf8');
};

// A path as people write it, with the home folder as ~ outside Windows.
const shortPath = (target: string): string => (process.platform !== 'win32' && isInside(homedir(), target)
  ? `~${target.slice(homedir().length)}` : target);

// What Open Project offers: the projects in the workspace's myglistapps folder
// and the ones opened before that still exist, most recently opened first,
// then the rest by name.
const listProjects = async (): Promise<GlistProjectSummary[]> => {
  const recent = await readRecentProjects();
  const openedAt = new Map(recent.map((entry) => [entry.root, entry.openedAt]));
  const roots = new Set<string>();
  const directory = await asSpelled(projectsDirectory());
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((): Dirent[] => []);
  entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && existsSync(path.join(directory, entry.name, 'CMakeLists.txt')))
    .forEach((entry) => roots.add(path.join(directory, entry.name)));
  recent.filter((entry) => existsSync(entry.root)).forEach((entry) => roots.add(entry.root));
  return [...roots]
    .map((root) => ({ root, name: path.basename(root), location: shortPath(root), lastOpened: openedAt.get(root) }))
    .sort((left, right) => (right.lastOpened ?? 0) - (left.lastOpened ?? 0)
      || left.name.localeCompare(right.name, undefined, { sensitivity: 'base', numeric: true }));
};

export const openProjectAt = async (projectRoot: string): Promise<GlistProjectInfo> => {
  const root = await asSpelled(path.resolve(projectRoot));
  if (!(await fs.stat(root)).isDirectory()) throw new Error(msg('folderRequired'));
  databases.closeAll();
  stopShare();
  activeProjectRoot = root;
  chosenTarget = null;
  runArguments = [];
  await rememberProject(root).catch((): undefined => undefined);
  void git.projectChanged();
  void rememberConfiguration(root);
  void tellProjectOpened();
  return {
    root,
    name: path.basename(root),
    hasCMakeProject: existsSync(path.join(root, 'CMakeLists.txt')),
  };
};

const readTextFile = async (filePath: string): Promise<string> => {
  const stats = await fs.stat(filePath);
  if (!stats.isFile()) throw new Error(msg('fileRequired'));
  if (stats.size > 5 * 1024 * 1024) throw new Error(msg('fileTooLarge'));
  return fs.readFile(filePath, 'utf8');
};

const readProjectFile = async (filePath: string): Promise<string> =>
  readTextFile(await assertEditablePath(filePath));

// Go to definition lands in engine and plugin headers, so files anywhere in
// the Glist workspace (the folder holding GlistEngine) may be read, never written.
const workspacePath = async (filePath: string): Promise<string> => {
  const workspaceRoot = findAncestorWith(requireProjectRoot(), path.join('GlistEngine', 'engine'));
  const realFile = await fs.realpath(path.resolve(filePath));
  if (!workspaceRoot || !isInside(await fs.realpath(workspaceRoot), realFile)) throw new Error(msg('outsideProject'));
  return realFile;
};
const readWorkspaceFile = async (filePath: string): Promise<string> => readTextFile(await workspacePath(filePath));

// An image for its tab, in base64: one of the project's, or one anywhere in the
// Glist workspace, as files are read.
const readImage = async (filePath: string): Promise<GlistImageFile> => {
  const type = imageType(filePath);
  const safePath = await assertEditablePath(filePath).catch(() => workspacePath(filePath));
  const stats = await fs.stat(safePath);
  if (!type || !stats.isFile()) throw new Error(msg('fileRequired'));
  if (stats.size > 50 * 1024 * 1024) throw new Error(msg('imageTooLarge'));
  return { data: (await fs.readFile(safePath)).toString('base64'), type, size: stats.size };
};

// A video or a sound for its tab: checked where files may be read, as an image
// is, then streamed from where it is rather than sent (media-serve.ts). A
// sound's rate and channels are read from its headers.
const openMedia = async (filePath: unknown): Promise<MediaSource> => {
  const media = mediaType(String(filePath));
  const safePath = await assertEditablePath(String(filePath)).catch(() => workspacePath(String(filePath)));
  const stats = await fs.stat(safePath);
  if (!media || !stats.isFile()) throw new Error(msg('fileRequired'));
  const facts = media.kind === 'audio' ? await readAudioFacts(safePath, stats.size) : {};
  return { path: safePath, ...media, size: stats.size, ...facts };
};

// A 3D model for its tab, with the files it names beside it (model-files.ts),
// each read only where files may be read.
const readModel = async (filePath: string): Promise<GlistModelFile> => {
  const format = modelType(filePath);
  const readable = (file: string): Promise<string> => assertEditablePath(file).catch(() => workspacePath(file));
  const safePath = await readable(filePath);
  const stats = await fs.stat(safePath);
  if (!format || !stats.isFile()) throw new Error(msg('fileRequired'));
  if (stats.size > modelBytes) throw new Error(msg('modelTooLarge'));
  return { format, ...(await gatherModel(safePath, readable)) };
};

// SQLite databases for their tabs (database.ts), in a process of their own
// (database-client.ts): the project's own may be changed, one elsewhere in the
// Glist workspace only read, as decided here. A file that is not SQLite is said
// to be so, rather than opened as a new, empty database. When the process
// ends, the window hears that what waited in them is gone.
const databases = new WindowDatabases(async (filePath) => {
  const editable = await assertEditablePath(filePath).catch((): null => null);
  const file = editable ?? await workspacePath(filePath);
  const handle = await fs.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
    if (bytesRead > 0 && buffer.toString('latin1', 0, bytesRead) !== 'SQLite format 3\0') throw new Error(msg('notDatabase'));
  } finally {
    await handle.close();
  }
  return { file, readOnly: !editable };
}, {
  start: () => host.startDatabase(),
  lost: (stopped) => sendToRenderer('database:lost', { stopped }),
  unavailable: () => msg('databaseUnavailable'),
  stoppedMessage: () => msg('databaseStopped'),
  endedMessage: () => msg('databaseEnded'),
});
export const closeDatabases = (): void => databases.shutdown();
// A database on disk for its diff, if the studio may read it as the database
// tab would; null when there is none.
const workingDatabase = async (file: string): Promise<string | null> => (await fs.stat(file).then(() => true, () => false)
  ? assertEditablePath(file).catch(() => workspacePath(file)) : null);

// What an app is built with, for the explorer: the engine, and the plugins its
// CMakeLists.txt names, from the Glist workspace it reaches as ../..
const listDependencies = async (): Promise<GlistDependency[]> => {
  const projectRoot = requireProjectRoot();
  const workspaceRoot = findAncestorWith(projectRoot, path.join('GlistEngine', 'engine')) ?? path.resolve(projectRoot, '..', '..');
  const cmake = await fs.readFile(path.join(projectRoot, 'CMakeLists.txt'), 'utf8').catch(() => '');
  const engine = path.join(workspaceRoot, 'GlistEngine');
  return [
    { name: 'GlistEngine', kind: 'engine' as const, path: engine, exists: existsSync(engine) },
    ...pluginsInCmake(cmake).map((name) => {
      const plugin = path.join(workspaceRoot, 'glistplugins', name);
      return { name, kind: 'plugin' as const, path: plugin, exists: existsSync(plugin) };
    }),
  ];
};

// What a project is built on, for usage data: whether its engine is
// GlistEngine's, with the commit and a usual branch when it is, and its
// plugins, named only when published (metrics.ts); others only counted.
const engineBranches = new Set(['main', 'master', 'develop', 'dev']);
const tellProjectOpened = async (template?: string): Promise<void> => {
  const dependencies = await listDependencies().catch((): GlistDependency[] => []);
  const engine = dependencies.find((dependency) => dependency.kind === 'engine');
  const plugins = dependencies.filter((dependency) => dependency.kind === 'plugin');
  const published: string[] = [];
  for (const plugin of plugins) {
    if (plugin.exists && isPublishedPlugin(plugin.name, await githubRemotes(plugin.path))) published.push(plugin.name);
  }
  const official = engine?.exists ? isGlistEngine(await githubRemotes(engine.path)) : false;
  const head = official && engine ? await readRepositoryHead(engine.path).catch((): null => null) : null;
  track(template ? 'project_created' : 'project_opened', {
    engine: !engine?.exists ? 'missing' : official ? 'GlistEngine' : 'other',
    ...(head?.commit ? { engine_commit: head.commit.slice(0, 12) } : {}),
    ...(head?.branch ? { engine_branch: engineBranches.has(head.branch) ? head.branch : 'other' } : {}),
    plugins: published,
    other_plugins: plugins.length - published.length,
    missing_plugins: plugins.filter((plugin) => !plugin.exists).length,
    ...(template ? { template } : {}),
  });
};

// The keys the open project's code looks up with a string written out, for the
// Translations view of a database (translations.ts): where each is, by file and line.
const sourceFile = /\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inl)$/i;
const localizationKeys = async (): Promise<GlistLocalizationKey[]> => {
  if (!activeProjectRoot) return [];
  const files = (await filesIn([{ path: activeProjectRoot, name: path.basename(activeProjectRoot), kind: 'project' }]))
    .filter((file) => sourceFile.test(file.path));
  const found: GlistLocalizationKey[] = [];
  for (const file of files) {
    const stats = await fs.stat(file.path).catch((): null => null);
    if (!stats || stats.size > 2 * 1024 * 1024) continue;
    const text = await fs.readFile(file.path, 'utf8').catch(() => '');
    if (text.includes('localizeWord')) keysInCode(text).forEach(({ key, line }) => found.push({ key, file: file.path, line }));
  }
  return found;
};

// Where Find in Files and Search Everywhere look: the project, and with
// dependencies, the engine and the plugins it names.
const searchFoldersFor = async (dependencies: boolean): Promise<SearchFolder[]> => {
  const projectRoot = requireProjectRoot();
  const folders: SearchFolder[] = [{ path: projectRoot, name: path.basename(projectRoot), kind: 'project' }];
  if (!dependencies) return folders;
  for (const dependency of await listDependencies()) {
    if (dependency.exists) folders.push({ path: dependency.path, name: dependency.name, kind: dependency.kind });
  }
  return folders;
};

// Typing starts a new search before the last one ends; the last one stops.
let searchTicket = 0;
const searchText = async (query: unknown): Promise<GlistSearchResult> => {
  searchTicket += 1;
  const ticket = searchTicket;
  const asked = (query ?? {}) as GlistSearchQuery;
  const text = typeof asked.text === 'string' ? asked.text : '';
  const options = { text, matchCase: asked.matchCase === true, wholeWords: asked.wholeWords === true, regex: asked.regex === true };
  try { queryPattern(options); } catch { throw new Error(msg('invalidRegex')); }
  const folders = await searchFoldersFor(asked.scope === 'all');
  const outcome = await searchFolders(folders, options, 2000, () => ticket !== searchTicket);
  return { ...outcome, folders: folders.map(({ path: folder, name, kind }) => ({ path: folder, name, kind })) };
};

const listFiles = async (dependencies: unknown): Promise<GlistFoundFile[]> =>
  filesIn(await searchFoldersFor(dependencies === true), 20000);

// Files of the project, the engine and the plugins it names; other files in the
// Glist folder, such as zbin's, stay read-only.
// With a mark, a file already there is replaced only when it begins with it:
// what the studio makes (the GUI designer's header) never takes the place of a
// file written by hand. False then, with nothing written.
const writeProjectFile = async (filePath: string, contents: string, mark?: string): Promise<boolean> => {
  // A file deleted behind the editor's back is written again, into a folder that still exists.
  const target = existsSync(filePath)
    ? await assertEditablePath(filePath)
    : path.join(await assertEditablePath(path.dirname(path.resolve(filePath))), path.basename(filePath));
  if (mark) {
    const current = await fs.readFile(target, 'utf8').catch((error: NodeJS.ErrnoException): null => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (current !== null && !current.startsWith(mark)) return false;
  }
  await fs.writeFile(target, contents, 'utf8');
  return true;
};

const clangd = new MessageProcess(
  (message) => sendToRenderer('clangd:message', message),
  (status) => sendToRenderer('clangd:status', status),
  'clangd',
);

const startClangd = async (): Promise<GlistClangdStatus> => {
  const projectRoot = requireProjectRoot();
  const toolchain = resolveToolchain(projectRoot);
  // A project may so far only have been built for debugging.
  const database = (['Release', 'Debug'] as const).map((type) => buildDirectoryFor(projectRoot, type))
    .find((directory) => existsSync(path.join(directory, 'compile_commands.json')));
  const buildDirectory = database ?? buildDirectoryFor(projectRoot);
  const compileCommands = Boolean(database);
  const args = [`--compile-commands-dir=${buildDirectory}`, '--background-index', '--log=error'];
  // Lets clangd ask the Glist clang for its system headers and target.
  if (toolchain.toolBin) args.push(`--query-driver=${path.join(toolchain.toolBin, '*').replace(/\\/g, '/')}`);
  const status = await clangd.start({ command: 'clangd', args, cwd: projectRoot, env: processEnvironment(toolchain) });
  track('clangd_started', { running: status.running, compile_commands: compileCommands });
  if (!status.running) return { running: false, message: `${msg('clangdMissing')}: ${status.message}` };
  // Without them, the renderer says to build once (clangd.ts, buildNeeded).
  return { running: true, message: '', compileCommands };
};

export const stopClangd = (): void => clangd.stop();

const debugAdapter = new MessageProcess(
  (message) => sendToRenderer('debug:message', message),
  (status) => sendToRenderer('debug:status', status),
);

// Builds the Debug configuration and starts a debug adapter for it. The
// renderer then launches the program through the adapter.
const startDebugging = async (): Promise<GlistDebugStart> => {
  const projectRoot = requireProjectRoot();
  const build = await configureAndBuild('Debug', 'debug');
  if (!build.success) return { ...build, message: `${msg('debugCancelled')}: ${build.message}` };
  const start = await startDebugAdapter(projectRoot);
  track('debug_started', { success: start.success, ...(start.flavor ? { debugger: start.flavor } : {}), missing_debugger: start.missingDebugger === true });
  return start;
};

const startDebugAdapter = async (projectRoot: string): Promise<GlistDebugStart> => {
  const found = await programFor(projectRoot, 'Debug');
  if (!found.program) return { success: false, message: found.message };
  const { program } = found;
  const env = processEnvironment(resolveToolchain(projectRoot));
  const installedGdb = installedDebugger(studioHome());
  const adapter = await findDebugAdapter(env, installedGdb);
  if (!adapter) {
    if (process.platform === 'win32') return { success: false, message: msg('debuggerMissingWindows'), missingDebugger: true };
    return { success: false, message: msg(process.platform === 'darwin' ? 'debuggerMissingMac' : 'debuggerMissing') };
  }
  // The GDB Settings installed can be installed again when it fails.
  const ours = adapter.command === installedGdb;
  const status = await debugAdapter.start({ command: adapter.command, args: adapter.args, cwd: projectRoot, env });
  if (!status.running) return { success: false, message: `${msg('debuggerFailed')}: ${status.message}`, installedDebugger: ours };
  return { success: true, message: '', program, cwd: projectRoot, args: runArguments, flavor: adapter.flavor, installedDebugger: ours };
};

export const stopDebugging = (): void => debugAdapter.stop();

// Terminals: shells in the project folder, as many as the Terminal tab opens
// (shell, shell-2, shell-3 and so on), and the Agent tab's agent, all with the
// environment builds use. node-pty is loaded on first use, so a platform
// without it only loses these.
type TerminalSession = string;
// What a session needs of its program: a pseudo-terminal, or for the installer
// usually a plain child process (see installerProgram).
type TerminalProcess = Pick<IPty, 'write' | 'resize' | 'kill'>;
const terminalSessions = new Map<TerminalSession, TerminalProcess>();
const sessionName = (value: unknown): TerminalSession | null =>
  (typeof value === 'string' && /^(shell(-[1-9][0-9]{0,2})?|agent|install)$/.test(value) ? value : null);
const isShellSession = (name: TerminalSession): boolean => name.startsWith('shell');

// The shells a terminal can run, from Settings > Environment: on Windows the
// ones it has, by name; elsewhere the ones /etc/shells lists, each once.
type ShellProgram = GlistTerminalShell & { file: string; args: string[] };
const availableShells = (): ShellProgram[] => {
  if (process.platform === 'win32') {
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const onPath = (file: string): string | undefined => (process.env.PATH ?? '').split(path.delimiter)
      .map((folder) => path.join(folder, file)).find((candidate) => existsSync(candidate));
    const shells: ShellProgram[] = [
      { id: 'powershell', name: 'Windows PowerShell', file: 'powershell.exe', args: ['-NoLogo'] },
      { id: 'pwsh', name: 'PowerShell 7', file: onPath('pwsh.exe') ?? path.join(programFiles, 'PowerShell', '7', 'pwsh.exe'), args: ['-NoLogo'] },
      { id: 'cmd', name: 'Command Prompt', file: 'cmd.exe', args: [] },
      { id: 'git-bash', name: 'Git Bash', file: path.join(programFiles, 'Git', 'bin', 'bash.exe'), args: ['--login', '-i'] },
    ];
    return shells.filter((shell) => !path.isAbsolute(shell.file) || existsSync(shell.file));
  }
  let listed: string[] = [];
  try { listed = readFileSync('/etc/shells', 'utf8').split('\n').map((line) => line.trim()).filter((line) => line.startsWith('/')); } catch { /* None listed. */ }
  const seen = new Set<string>();
  return listed.filter((file) => {
    let real: string;
    try { real = realpathSync(file); } catch { return false; }
    if (seen.has(real)) return false;
    seen.add(real);
    return true;
  }).map((file): ShellProgram => ({ id: file, name: path.basename(file), file, args: [] }));
};

// The system's own: PowerShell on Windows, the user's login shell elsewhere.
const defaultShell = (): { file: string; args: string[] } => (process.platform === 'win32'
  ? { file: 'powershell.exe', args: ['-NoLogo'] }
  : { file: process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'), args: [] });
let chosenShell = '';
const setTerminalShell = (id: unknown): void => { chosenShell = typeof id === 'string' ? id : ''; };
const terminalShell = (): { file: string; args: string[] } =>
  availableShells().find((shell) => chosenShell && shell.id === chosenShell) ?? defaultShell();
const terminalShells = (): { default: string; shells: GlistTerminalShell[] } => ({
  default: path.basename(defaultShell().file).replace(/\.exe$/i, ''),
  shells: availableShells().map(({ id, name }) => ({ id, name })),
});

const terminalSize = (value: unknown, fallback: number): number => {
  const size = Math.floor(Number(value));
  return Number.isFinite(size) ? Math.min(1000, Math.max(2, size)) : fallback;
};

// Ends one session, or all of them.
export const stopTerminal = (session?: unknown): void => {
  const names = session === undefined ? [...terminalSessions.keys()] : [sessionName(session)];
  names.forEach((name) => {
    const running = name && terminalSessions.get(name);
    if (!name || !running) return;
    terminalSessions.delete(name);
    if (name === 'agent') forgetEditorContext();
    try { running.kill(); } catch { /* It has already exited. */ }
  });
};

const terminalDirectory = (): string => activeProjectRoot
  ?? [projectsDirectory(), homedir()].find((candidate) => existsSync(candidate))
  ?? process.cwd();

// Agents are looked for on the computer's own PATH too, wherever they were
// installed; each then runs with the studio's PATH and its own folder.
const agentPlaces = (env: NodeJS.ProcessEnv): AgentPlaces => ({
  home: studioHome(), glist: glistRoot(), searchPath: [env.PATH ?? '', osPath()].filter(Boolean).join(path.delimiter),
});

// Whether Glist is set up where the install scripts put it, or where the
// projects folder this studio was given points.
// A password the installer needs for sudo is asked for by the system, never
// typed into the studio: sudo, run without a terminal and with DISPLAY set,
// hands the question to the program in SUDO_ASKPASS. macOS shows its own dialog; Linux uses the
// desktop's password dialog, and only without one falls back to the terminal.
const linuxAskpassPrograms = [
  'zenity', 'kdialog', 'ssh-askpass', '/usr/lib/ssh/ssh-askpass', '/usr/libexec/openssh/ssh-askpass',
  '/usr/lib/openssh/gnome-ssh-askpass', '/usr/libexec/openssh/gnome-ssh-askpass',
];

const passwordPrompt = (): GlistInstallStatus['passwordPrompt'] => {
  if (process.platform === 'win32') return 'none';
  if (process.platform === 'darwin') return 'system';
  const searchPath = (process.env.PATH ?? '').split(path.delimiter);
  const found = linuxAskpassPrograms.some((program) => (path.isAbsolute(program)
    ? existsSync(program) : searchPath.some((directory) => existsSync(path.join(directory, program)))));
  return found ? 'system' : 'terminal';
};

// The prompt goes into an AppleScript string inside a single-quoted shell word,
// or into a double-quoted shell word.
const appleScriptInShell = (text: string): string => text.replace(/[\\"]/g, '\\$&').replace(/'/g, "'\\''");
const inDoubleQuotes = (text: string): string => text.replace(/[\\"$`]/g, '\\$&');

const askpassScript = (): string => (process.platform === 'darwin'
  ? `#!/bin/sh
# SUDO_ASKPASS for Glist Engine's installer: a macOS dialog asks for the
# password and hands it to sudo, without it passing through Glist Studio.
exec /usr/bin/osascript -e 'text returned of (display dialog "${appleScriptInShell(msg('askpassPrompt'))}" default answer "" with hidden answer with title "Glist Engine" with icon caution)'
`
  : `#!/bin/sh
# SUDO_ASKPASS for Glist Engine's installer: the desktop's password dialog
# asks for it and hands it to sudo, without it passing through Glist Studio.
prompt="${inDoubleQuotes(msg('askpassPrompt'))}"
command -v zenity >/dev/null 2>&1 && exec zenity --password --title="Glist Engine"
command -v kdialog >/dev/null 2>&1 && exec kdialog --title "Glist Engine" --password "$prompt"
for helper in ${linuxAskpassPrograms.slice(2).join(' ')}; do
  command -v "$helper" >/dev/null 2>&1 && exec "$helper" "$prompt"
done
exit 1
`);

const glistStatus = (): GlistInstallStatus => ({
  installed: existsSync(path.join(glistRoot(), 'GlistEngine', 'engine'))
    || Boolean(findAncestorWith(host.projectsDirectory, path.join('GlistEngine', 'engine'))),
  root: glistRoot(),
  location: shortPath(glistRoot()),
  passwordPrompt: passwordPrompt(),
});

// Settings > About: this Glist Studio, the engine and the open project's plugins
// with their branch and commit, and what runs it all.
const aboutInfo = async (): Promise<GlistAbout> => {
  const folders = activeProjectRoot ? await listDependencies()
    : [{ name: 'GlistEngine', kind: 'engine' as const, path: path.join(path.dirname(projectsDirectory()), 'GlistEngine') }]
      .map((entry) => ({ ...entry, exists: existsSync(entry.path) }));
  const repositories = await Promise.all(folders.map(async (entry): Promise<GlistAboutRepository> => {
    const head = entry.exists ? await readRepositoryHead(entry.path) : null;
    return { name: entry.name, kind: entry.kind, location: shortPath(entry.path), found: entry.exists, ...(head ? { head } : {}) };
  }));
  // Electron gives the system's own version, such as macOS 26.0; Node only the kernel's, such as Darwin 25.0.0.
  const systemVersion = (process as { getSystemVersion?: () => string }).getSystemVersion?.();
  const system = systemVersion
    ? ({ win32: 'Windows', darwin: 'macOS', linux: 'Linux' } as Record<string, string>)[process.platform] ?? process.platform : type();
  return {
    version: host.version,
    head: await host.studioHead().catch((): null => null),
    repositories,
    runtime: [
      ...(process.versions.electron ? [{ name: 'Electron', version: process.versions.electron }, { name: 'Chromium', version: process.versions.chrome }] : []),
      { name: 'Node.js', version: process.versions.node },
      { name: system, version: `${systemVersion ?? release()} (${process.arch})` },
    ],
  };
};

// Help > Copy Debug Info in the browser build: what the server runs on. The
// app's main process answers for itself (index.ts).
const debugInfo = async (): Promise<GlistDebugInfo> => ({
  version: host.version,
  commit: (await host.studioHead().catch((): null => null))?.commit ?? null,
  packaged: false,
  platform: process.platform,
  arch: process.arch,
  release: release(),
  systemVersion: null,
  versions: { node: process.versions.node, v8: process.versions.v8 },
  home: homedir(),
});

// Glist Engine's own installer: the current script from GlistEngine/InstallScripts,
// saved in Glist Studio's folder and run in a terminal, so that a password it
// asks for can be typed. GLIST_STUDIO_INSTALLER runs a local script instead, for tests.
const installerProgram = async (): Promise<{ file: string; args: string[] }> => {
  const windows = process.platform === 'win32';
  let script = process.env.GLIST_STUDIO_INSTALLER ? path.resolve(process.env.GLIST_STUDIO_INSTALLER) : '';
  if (!script) {
    const system = windows ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
    const file = windows ? 'install-glist.ps1' : 'install-glist.sh';
    const response = await fetch(`https://raw.githubusercontent.com/GlistEngine/InstallScripts/main/scripts/${system}/${file}`);
    if (!response.ok) throw new Error(`raw.githubusercontent.com: ${response.status}`);
    script = path.join(studioHome(), 'installer', file);
    await fs.mkdir(path.dirname(script), { recursive: true });
    await fs.writeFile(script, await response.text(), 'utf8');
  }
  return windows
    ? { file: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script] }
    : { file: '/bin/bash', args: [script] };
};

// Glist Engine's tools for an agent (agent-tools.ts), on unless Settings turns
// them off: the server kept in Glist Studio's folder, run with the agents' Node,
// told where the project, the engine and the plugins are and how builds are made.
let agentTools = true;
const setAgentTools = (on: unknown): boolean => { agentTools = on !== false; return agentTools; };
// What the window's editor shows (editor-context.ts), for the tools'
// editor_context: kept as the window says it, and written to a file of this
// backend's own, which the server is told of, while an agent runs. One write at
// a time, each put in place whole, so the server never reads half of one.
let editorShows: EditorContext | null = null;
let editorWritten: Promise<void> = Promise.resolve();
const editorFile = (): string => editorContextFile(studioHome(), process.pid);
const writeEditorContext = (): Promise<void> => {
  editorWritten = editorWritten.then(async () => {
    if (!editorShows) return;
    await fs.mkdir(path.dirname(editorFile()), { recursive: true });
    await fs.writeFile(`${editorFile()}.part`, JSON.stringify(editorShows), 'utf8');
    await fs.rename(`${editorFile()}.part`, editorFile());
  }).catch((): undefined => undefined);
  return editorWritten;
};
const forgetEditorContext = (): void => {
  editorWritten = editorWritten.then(() => fs.rm(editorFile(), { force: true })).catch((): undefined => undefined);
};
const setEditorContext = (context: unknown): void => {
  editorShows = editorContext(context);
  if (agentTools && terminalSessions.has('agent')) void writeEditorContext();
};
const processRuns = (id: number): boolean => {
  try { process.kill(id, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
};
const glistTools = async (agent: AgentId, launch: AgentLaunch, env: NodeJS.ProcessEnv): Promise<string[]> => {
  try {
    const script = await installServer(path.join(path.dirname(host.templateRoot), 'mcp', 'glist-mcp.js'), studioHome());
    const node = nodeFor(agentPlaces(env));
    if (!script || !node) return [];
    const projectRoot = activeProjectRoot ?? projectsDirectory();
    const workspace = findAncestorWith(projectRoot, path.join('GlistEngine', 'engine')) ?? path.dirname(projectsDirectory());
    const toolchain = resolveToolchain(projectRoot);
    // What the editor shows now, for the agent from its first question; the files of backends that are gone removed.
    await Promise.all((await staleEditorContexts(studioHome(), processRuns)).map((file) => fs.rm(file, { force: true }).catch((): undefined => undefined)));
    await writeEditorContext();
    const server = {
      command: node,
      args: [script],
      env: {
        GLIST_PROJECT: projectRoot,
        GLIST_EDITOR: editorFile(),
        GLIST_ENGINE: path.join(workspace, 'GlistEngine'),
        GLIST_PLUGINS: path.join(workspace, 'glistplugins'),
        GLIST_CMAKE: toolchain.cmake,
        ...(toolchain.generator ? { GLIST_GENERATOR: toolchain.generator } : {}),
      },
    };
    const settingsHome = agent === 'gemini' ? launch.env?.GEMINI_CLI_HOME : undefined;
    const geminiSettings = settingsHome ? await fs.readFile(path.join(settingsHome, '.gemini', 'settings.json'), 'utf8').catch((): undefined => undefined) : undefined;
    const change = agentToolChange(agent, server, studioHome(), settingsHome, geminiSettings);
    if (!change) return [];
    if (change.file) {
      await fs.mkdir(path.dirname(change.file.path), { recursive: true });
      await fs.writeFile(change.file.path, change.file.text, 'utf8');
    }
    return change.args;
  } catch (error) {
    log('warn', `Glist Engine's tools were not given to ${agent}: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
};

const startTerminal = async (
  session: unknown, columns: number, rows: number, requestedDirectory?: unknown, agent?: unknown, shell?: unknown,
): Promise<ProcessResult> => {
  const name = sessionName(session);
  if (!name) return { success: false, message: msg('terminalFailed') };
  stopTerminal(name);
  let directory = terminalDirectory();
  if (isShellSession(name) && typeof requestedDirectory === 'string') {
    try {
      const safePath = await assertEditablePath(requestedDirectory);
      directory = (await fs.stat(safePath)).isDirectory() ? safePath : path.dirname(safePath);
    } catch (error) {
      return { success: false, message: `${msg('terminalFailed')}: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
  const env: NodeJS.ProcessEnv = {
    ...processEnvironment(resolveToolchain(directory)), TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'GlistStudio',
  };
  // A terminal opened with a shell of its own runs it; others run Settings' choice.
  let program = (isShellSession(name) && typeof shell === 'string' && availableShells().find((each) => each.id === shell)) || terminalShell();
  if (name === 'agent') {
    const launch = isAgentId(agent) ? await agentLaunch(agent, agentPlaces(env)) : null;
    if (!launch) return { success: false, message: msg('agentMissing') };
    program = { file: launch.file, args: launch.args };
    Object.assign(env, launch.env);
    env.PATH = [...launch.pathPrefix, env.PATH ?? ''].join(path.delimiter);
    if (agentTools && isAgentId(agent)) program = { ...program, args: [...program.args, ...await glistTools(agent, launch, env)] };
  }
  if (name === 'install') {
    try { program = await installerProgram(); } catch (error) {
      return { success: false, message: `${msg('installerMissing')}: ${error instanceof Error ? error.message : String(error)}` };
    }
    // From GlistEngine's own repositories, asking nothing but a password, and
    // without the Eclipse setup the studio does not need. It installs what the
    // computer lacks, so it gets the computer's own PATH.
    Object.assign(env, { GLIST_UNATTENDED: '1', GLIST_NO_ECLIPSE: '1', GLIST_GITHUB_USERNAME: 'GlistEngine', PATH: osPath() });
    directory = homedir();
    if (passwordPrompt() === 'system') {
      const askpass = path.join(studioHome(), 'installer', 'askpass.sh');
      await fs.mkdir(path.dirname(askpass), { recursive: true });
      await fs.writeFile(askpass, askpassScript(), { encoding: 'utf8', mode: 0o700 });
      await fs.chmod(askpass, 0o700);
      env.SUDO_ASKPASS = askpass;
      // Without a terminal, sudo turns to SUDO_ASKPASS only when DISPLAY is set,
      // which macOS never sets and a Wayland desktop may not.
      env.DISPLAY = env.DISPLAY || ':0';
      return startWithoutTerminal(name, program, directory, env);
    }
  }
  try {
    const { spawn: spawnTerminal } = await import('node-pty');
    const child = spawnTerminal(program.file, program.args, {
      name: 'xterm-256color', cols: terminalSize(columns, 80), rows: terminalSize(rows, 24), cwd: directory, env,
    });
    terminalSessions.set(name, child);
    // A restarted session's old process may still be finishing; only the current one reports.
    child.onData((data) => { if (terminalSessions.get(name) === child) sendToRenderer('terminal:data', { session: name, data }); });
    child.onExit(({ exitCode }) => {
      if (terminalSessions.get(name) !== child) return;
      terminalSessions.delete(name);
      if (name === 'agent') forgetEditorContext();
      sendToRenderer('terminal:exit', { session: name, exitCode });
    });
    return { success: true, message: `${path.basename(program.file)} - ${directory}` };
  } catch (error) {
    return { success: false, message: `${msg('terminalFailed')}: ${error instanceof Error ? error.message : String(error)}` };
  }
};

// The installer when sudo asks through SUDO_ASKPASS: a plain child process, in a
// process group of its own so Stop ends everything it started. xterm.js needs
// carriage returns that a program without a terminal does not print.
const startWithoutTerminal = (
  name: TerminalSession, program: { file: string; args: string[] }, directory: string, env: NodeJS.ProcessEnv,
): ProcessResult => {
  const child = spawn(program.file, program.args, { cwd: directory, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const running: TerminalProcess = {
    write: () => undefined,
    resize: () => undefined,
    kill: () => {
      try { if (child.pid) process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
    },
  };
  terminalSessions.set(name, running);
  const forward = (chunk: Buffer): void => {
    if (terminalSessions.get(name) === running) sendToRenderer('terminal:data', { session: name, data: chunk.toString().replace(/\r?\n/g, '\r\n') });
  };
  child.stdout.on('data', forward);
  child.stderr.on('data', forward);
  const finish = (exitCode: number): void => {
    if (terminalSessions.get(name) !== running) return;
    terminalSessions.delete(name);
    sendToRenderer('terminal:exit', { session: name, exitCode });
  };
  child.once('error', () => finish(127));
  child.once('close', (code) => finish(code ?? 1));
  return { success: true, message: `${path.basename(program.file)} - ${directory}` };
};

const writeTerminal = (session: unknown, data: unknown): void => {
  const name = sessionName(session);
  if (name && typeof data === 'string') terminalSessions.get(name)?.write(data);
};

const resizeTerminal = (session: unknown, columns: unknown, rows: unknown): void => {
  const name = sessionName(session);
  try { if (name) terminalSessions.get(name)?.resize(terminalSize(columns, 80), terminalSize(rows, 24)); } catch { /* It has just exited. */ }
};

// Agents for the Agent tab, and installing them from Settings.
const listAgents = (): Promise<AgentStatus[]> =>
  findAgents(agentPlaces(processEnvironment(resolveToolchain(terminalDirectory()))));

// Settings > Debugger: on Windows, GDB from MSYS2, pinned (debugger-download.ts).
const debuggerStatus = (): GlistDebuggerStatus => ({
  offered: process.platform === 'win32',
  installed: Boolean(installedDebugger(studioHome())),
  name: debuggerRelease.name,
  version: debuggerRelease.version,
  size: debuggerRelease.packages.reduce((total, entry) => total + entry.size, 0),
});

// Settings > Build > Antivirus: Defender and the Glist folder (defender.ts). The
// window says only whether to exclude it; which folder that is, is found here.
const antivirusStatus = async (): Promise<GlistAntivirus | null> => {
  if (process.platform !== 'win32') return null;
  const folder = path.dirname(projectsDirectory());
  const [state, excluded] = await Promise.all([readAntivirus(), excludedFolders(studioHome())]);
  return {
    ...state, folder,
    excluded: excluded.some((each) => each.toLowerCase() === folder.toLowerCase()),
    possible: isWorkspace(folder) && mayExclude(folder),
    command: exclusionCommand(folder, true),
  };
};

let settingExclusion = false;
const setAntivirusExclusion = async (exclude: unknown): Promise<GlistAntivirusResult> => {
  const folder = path.dirname(projectsDirectory());
  if (process.platform !== 'win32' || settingExclusion || !isWorkspace(folder)) return { success: false, cancelled: false, message: msg('exclusionFailed') };
  settingExclusion = true;
  try {
    const outcome = await setExclusion(folder, exclude === true);
    if (outcome === 'done') await rememberExclusion(studioHome(), folder, exclude === true);
    return {
      success: outcome === 'done', cancelled: outcome === 'cancelled',
      message: outcome === 'done' ? '' : msg(outcome === 'cancelled' ? 'exclusionCancelled' : outcome === 'refused' ? 'exclusionRefused' : 'exclusionFailed'),
    };
  } finally {
    settingExclusion = false;
  }
};

let installingDebugger = false;

// Again: the installed one is removed first, for one that does not start.
const installDebuggerFromSettings = async (again?: unknown): Promise<ProcessResult> => {
  if (installingDebugger) return { success: false, message: msg('debuggerInstallRunning') };
  installingDebugger = true;
  try {
    if (again === true) await removeDebugger(studioHome());
    await installDebugger(studioHome(), tellDownload('debugger'));
    return { success: true, message: msg('debuggerInstalled') };
  } catch (error) {
    return { success: false, message: `${msg('debuggerInstallFailed')}: ${error instanceof Error ? error.message : String(error)}` };
  } finally {
    installingDebugger = false;
  }
};

let installingAgent = false;

const installAgentFromSettings = async (agent: unknown): Promise<ProcessResult> => {
  if (!isAgentId(agent)) return { success: false, message: msg('agentMissing') };
  if (installingAgent) return { success: false, message: msg('agentInstallRunning') };
  installingAgent = true;
  const report = (text: string): void => sendToRenderer('agent:install', text);
  try {
    await installAgent(agent, agentPlaces(processEnvironment(resolveToolchain(terminalDirectory()))), report, { downloading: msg('agentDownloading'), installing: msg('agentInstallingPackage') }, tellDownload('agent'));
    return { success: true, message: msg('agentInstalled') };
  } catch (error) {
    return { success: false, message: `${msg('agentInstallFailed')}: ${error instanceof Error ? error.message : String(error)}` };
  } finally {
    installingAgent = false;
  }
};

// GlistPlugins' plugins, installed beside the engine (see plugins.ts).
const plugins = createPluginService({
  workspace: () => (activeProjectRoot ? findAncestorWith(activeProjectRoot, path.join('GlistEngine', 'engine')) : null)
    ?? path.dirname(projectsDirectory()),
  projectCmake: () => (activeProjectRoot ? path.join(activeProjectRoot, 'CMakeLists.txt') : null),
  environment: () => processEnvironment(resolveToolchain(activeProjectRoot ?? projectsDirectory())),
  report: (entry) => sendToRenderer('git:console', entry),
  download: (name) => tellDownload(`git:${name}`),
  language: () => language,
  isProtected: (folder, remote, branch) => git.protects(folder, remote, branch),
  home: studioHome,
});

// Git, for the Commit view and the Git panel (see git-service.ts).
const git = createGitService({
  projectRoot: () => activeProjectRoot,
  dependencies: () => listDependencies(),
  environment: (directory) => processEnvironment(resolveToolchain(directory)),
  send: (channel, payload) => sendToRenderer(channel, payload),
  trash: (entryPath) => host.trashItem(entryPath),
  home: studioHome,
  projectsDirectory,
  language: () => language,
});

export const stopGit = (): void => git.stop();

// Help > Repair IDE: what this backend runs, Git's locks left behind, clangd's index (repair-checks.ts).
const repair = createRepairChecks({
  projectRoot: () => activeProjectRoot,
  dependencies: () => listDependencies(),
  environment: (directory) => processEnvironment(resolveToolchain(directory)),
  processes: () => ({
    clangd: clangd.running,
    building: building || buildProcess !== null,
    running: runProcess !== null,
    debugging: debugAdapter.running,
    terminals: [...terminalSessions.keys()],
  }),
  buildFolders: (projectRoot) => (['Release', 'Debug'] as const).map((type) => buildDirectoryFor(projectRoot, type)),
  stopClangd: () => clangd.stopAndWait(),
});

// The engine, updated from GlistEngine the way plugins are from GlistPlugins:
// the open project's, or the one where Glist is installed.
const engineSource = 'GlistEngine/GlistEngine';
const engineFolder = (): string => path.join(activeProjectRoot
  ? findAncestorWith(activeProjectRoot, path.join('GlistEngine', 'engine')) ?? path.resolve(activeProjectRoot, '..', '..')
  : path.dirname(projectsDirectory()), 'GlistEngine');
const engineCheckouts = createCheckouts({
  git: gitRunner(() => processEnvironment(resolveToolchain(activeProjectRoot ?? projectsDirectory())), (entry) => sendToRenderer('git:console', entry), () => language),
  site: 'https://github.com',
  isProtected: (folder, remote, branch) => git.protects(folder, remote, branch),
  isForkOf: githubForks('https://api.github.com'),
  language: () => language,
  download: (name) => tellDownload(`git:${name}`),
});
const engineCheckout = async (refresh?: unknown): Promise<GlistEngineCheckout> => {
  const folder = engineFolder();
  const found = existsSync(path.join(folder, 'engine'));
  const state = found ? await engineCheckouts.inspect(folder, engineSource, { fetch: refresh === true }) : { repository: false };
  return { ...state, folder, location: shortPath(folder), found };
};
const updateEngine = (choice?: unknown, resolve?: unknown): Promise<GlistCheckoutResult> => engineCheckouts.update(
  engineFolder(), 'GlistEngine', engineSource, choice === 'keep' || choice === 'replace' ? choice : undefined, { resolve: resolve === true },
);

const setLanguage = (nextLanguage: Language): Language => {
  language = isLanguage(nextLanguage) ? nextLanguage : 'en';
  return language;
};

// Calls that behave the same under every host.
export const studio: Handlers = {
  createProject: createProjectFromTemplate,
  listDirectory,
  createFile: createProjectFile,
  createDirectory: createProjectDirectory,
  deleteEntry: deleteProjectEntry,
  renameEntry: renameProjectEntry,
  moveEntry: moveProjectEntry,
  createCppClass,
  copyEntry: copyProjectEntry,
  importPaths,
  importFiles,
  showInExplorer: showInSystemExplorer,
  readFile: readProjectFile,
  readWorkspaceFile,
  readImage,
  readModel,
  openMedia,
  databaseSchema: (filePath: unknown) => databases.schema(String(filePath)),
  databaseRows: (filePath: unknown, table: unknown, options: unknown) =>
    databases.rows(String(filePath), String(table), (options ?? {}) as GlistDatabaseRowsOptions),
  databaseQuery: (filePath: unknown, sql: unknown) => databases.query(String(filePath), String(sql)),
  databaseEdit: (filePath: unknown, change: unknown) => databases.edit(String(filePath), change as GlistDatabaseEdit),
  databaseCommit: (filePath: unknown) => databases.finish(String(filePath), true),
  databaseDiscard: (filePath: unknown) => databases.finish(String(filePath), false),
  databaseClose: (filePath: unknown) => databases.close(String(filePath)),
  // A long query or comparison ended, with every database open.
  databaseStop: () => databases.stop(),
  // A database's diff: a commit's version from git, the one on disk read where
  // it is, if the studio may read it, as the database tab would; compared in
  // the databases' process.
  databaseDiff: (filePath: unknown, base: unknown, target: unknown, from: unknown) => diffDatabase({
    blob: (revision, file) => git.blobAt(revision, file),
    working: workingDatabase,
    unavailable: () => msg('databaseUnavailable'),
    compare: (before, after, options) => databases.compare(before, after, options),
  }, String(filePath), typeof base === 'string' ? base : null, typeof target === 'string' ? target : null, typeof from === 'string' ? from : undefined),
  // Whether the file on disk changed since its diff read it, without reading it again.
  databaseStamp: async (filePath: unknown) => {
    const file = await workingDatabase(String(filePath));
    return file === null ? 'missing' : fileStamp(file);
  },
  // Only style files are read, wherever the file is: clang-format looks as far up.
  // Glist Engine's style unless Settings says the project's, or none.
  codeStyle: (filePath: unknown, mode: unknown) => {
    if (typeof filePath !== 'string' || mode === 'none') return null;
    return builtInStyle().then(
      (file) => (mode === 'project' ? codeStyleFor(filePath, file) : builtInCodeStyle(file)),
      () => (mode === 'project' ? codeStyleFor(filePath) : null),
    );
  },
  listDependencies,
  // A shader as it is in the editor, checked as the engine compiles it; the path only says its stage.
  checkShader: (filePath: unknown, text: unknown) => (typeof filePath === 'string' && typeof text === 'string' && text.length <= 1024 * 1024
    ? checkShader(filePath, text, processEnvironment(resolveToolchain(activeProjectRoot ?? projectsDirectory())))
    : { checked: false, problems: [] }),
  localizationKeys,
  searchText,
  listFiles,
  getProjectsDirectory: projectsDirectory,
  listProjects,
  projectLocation,
  copyProject: () => copyProject(requireProjectRoot(), projectsDirectory()),
  openProjectPath: (root: unknown) => {
    if (typeof root !== 'string') throw new Error(msg('folderRequired'));
    return openProjectAt(root);
  },
  getPlatform: () => process.platform,
  writeFile: writeProjectFile,
  buildProject: (clean?: unknown) => (clean === true ? cleanAndBuild() : configureAndBuild('Release', 'build')),
  runProject,
  profileProject,
  profilerStatus,
  installProfiler,
  runWeb,
  shareState: () => describeShare(share.state()),
  startShare,
  stopShare,
  installEmscripten,
  installMacLibraries: getMacLibraries,
  exportState,
  setExportSettings,
  exportProject,
  createSigningKey,
  openInXcode,
  openArchive,
  installOnPhone,
  setAgentTools,
  setEditorContext,
  listTargets,
  setTarget,
  stopProject: stopProcesses,
  setLanguage,
  pathEntries,
  setCustomPath,
  setCustomEnvironment,
  setRunArguments,
  setAutoConfigure,
  setBuildCache,
  buildCacheStatus,
  clearBuildCache,
  setHiddenFolders: setHiddenFolderList,
  startClangd,
  sendClangd: (message: unknown) => clangd.send(message),
  startDebugging,
  sendDebug: (message: unknown) => debugAdapter.send(message),
  stopDebugging,
  startTerminal,
  terminalShells,
  setTerminalShell,
  writeTerminal,
  resizeTerminal,
  stopTerminal: (session: unknown) => stopTerminal(session ?? 'shell'),
  listAgents,
  glistStatus,
  aboutInfo,
  debugInfo,
  // Answered in turn with everything else, so a backend whose work in hand never lets go never answers.
  ping: () => true,
  ...repair,
  engineCheckout,
  updateEngine,
  installAgent: installAgentFromSettings,
  debuggerStatus,
  antivirusStatus,
  setAntivirusExclusion,
  installDebugger: installDebuggerFromSettings,
  ...git.handlers,
  ...plugins,
};
