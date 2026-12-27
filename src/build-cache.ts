import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import pinned from './ccache-builds.json';
import { downloadPinned } from './debugger-download';
import { extractZip } from './zip-read';

// The build cache: ccache (https://ccache.dev) keeps what the compiler made,
// so the engine and plugins, which every project compiles for itself, are
// compiled once for all of them, and Clean Build takes them from the cache.
// ccache comes from its own release on GitHub, checked against the SHA-256
// pinned in ccache-builds.json. Nothing here needs Electron.

const run = promisify(execFile);

export interface CcacheBuild { file: string; sha256: string; size: number; program: string }

const builds = pinned.builds as Partial<Record<string, CcacheBuild>>;
export const ccacheVersion = pinned.version;
export const ccacheRelease = `https://github.com/${pinned.repository}/releases/download/v${pinned.version}/`;

// ccache for this computer, or null when its release has none.
export const ccacheBuild = (platform: string = process.platform, arch: string = process.arch): CcacheBuild | null =>
  builds[`${platform}-${arch}`] ?? null;

const programFolder = (home: string): string => path.join(home, 'ccache', ccacheVersion);
export const cacheFolder = (home: string): string => path.join(home, 'build-cache');
// The engine takes about 40 MB, its Release and Debug builds together.
const cacheLimit = '1G';

// Written last, so a folder without it is an install that did not finish.
const doneMarker = '.installed';

export const installedCcache = (home: string, build = ccacheBuild()): string | null =>
  (build && existsSync(path.join(programFolder(home), doneMarker)) ? path.join(programFolder(home), ...build.program.split('/')) : null);

export const removeCcache = (home: string): Promise<void> => fs.rm(programFolder(home), { recursive: true, force: true });

// Whether it starts: an antivirus may have taken it away or keep it from running,
// and a build that goes through it would fail on every file.
export const ccacheRuns = async (program: string): Promise<boolean> => {
  // An emptied one makes starting it throw at once.
  try { return (await run(program, ['--version'], { timeout: 10_000, windowsHide: true })).stdout.startsWith('ccache version'); } catch { return false; }
};

// Downloaded and unpacked in a folder of its own, which takes the real one's
// place once complete. Another window may be doing the same.
export const installCcache = async (home: string, signal?: AbortSignal, source = ccacheRelease, build = ccacheBuild()): Promise<string> => {
  if (!build) throw new Error(`ccache ${ccacheVersion} has no build for ${process.platform} ${process.arch}.`);
  const installed = installedCcache(home, build);
  if (installed) return installed;
  const parent = path.join(home, 'ccache');
  const staging = path.join(parent, `.${ccacheVersion}-${process.pid}-installing`);
  await fs.rm(staging, { recursive: true, force: true });
  await fs.mkdir(staging, { recursive: true });
  try {
    const archive = path.join(staging, build.file);
    await downloadPinned([source], build, archive, undefined, signal);
    if (build.file.endsWith('.zip')) await extractZip(archive, staging);
    else await run('tar', ['-xzf', archive, '-C', staging]);
    await fs.rm(archive, { force: true });
    if (!(await ccacheRuns(path.join(staging, ...build.program.split('/'))))) throw new Error('ccache does not start on this computer.');
    await fs.writeFile(path.join(staging, doneMarker), `ccache ${ccacheVersion}\n`);
    if (!installedCcache(home, build)) {
      await removeCcache(home);
      await fs.rename(staging, programFolder(home));
    }
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
  // Versions an older Glist Studio used.
  for (const entry of await fs.readdir(parent)) {
    if (/^\d/.test(entry) && entry !== ccacheVersion) await fs.rm(path.join(parent, entry), { recursive: true, force: true }).catch((): undefined => undefined);
  }
  return path.join(programFolder(home), ...build.program.split('/'));
};

// Paths the cache is not used for: CMake splits lists at semicolons, ccache
// expands $ in its settings, and a backslash is a separator only on Windows.
export const cacheTakes = (...folders: string[]): boolean =>
  folders.every((folder) => !(process.platform === 'win32' ? /[;$]/ : /[;$\\]/).test(folder));

export const cacheIncludeName = 'glist-studio-cache.cmake';

// Read at the end of the app's project() (CMAKE_PROJECT_INCLUDE), before the
// engine's targets and the app's are made: every target compiles through ccache.
//
// The engine compiles as part of each project, so its commands name the
// project's folder: <project>/../../GlistEngine, the build folder, and the
// app's src, which the template puts on the engine's include path. Once all
// targets are there, those with no source of the project's own (the engine
// with its plugins, and Tracy) get the engine's folder written the same in
// every project, and ccache takes the project's own folder as relative
// (base_dir), so one project's build serves the next. Their debug information
// names the engine's files by full path, whichever project built them.
//
// The project's own targets keep full paths and share nothing: new projects
// start with the same files, and a debugger would open another project's.
export const cacheInclude = (program: string, cache: string): string => {
  const launcher = [program, `cache_dir=${cache}`, `max_size=${cacheLimit}`].join(';').split('\\').join('/');
  return `# Written by Glist Studio for its build cache (Settings, under Build).
get_property(glist_studio_cache GLOBAL PROPERTY GLIST_STUDIO_CACHE)
if(glist_studio_cache OR CMAKE_C_COMPILER_LAUNCHER OR CMAKE_CXX_COMPILER_LAUNCHER)
	return()
endif()
set_property(GLOBAL PROPERTY GLIST_STUDIO_CACHE ON)
set(CMAKE_C_COMPILER_LAUNCHER [==[${launcher}]==])
set(CMAKE_CXX_COMPILER_LAUNCHER [==[${launcher}]==])
# cmake_language(DEFER) is from 3.19; without it nothing is shared between projects.
if(CMAKE_VERSION VERSION_LESS 3.19)
	return()
endif()

function(glist_studio_share_targets directory)
	get_filename_component(workspace "\${CMAKE_SOURCE_DIR}/../.." ABSOLUTE)
	set(launcher [==[${launcher}]==] "base_dir=\${CMAKE_SOURCE_DIR}" hash_dir=false)
	get_property(targets DIRECTORY "\${directory}" PROPERTY BUILDSYSTEM_TARGETS)
	foreach(target IN LISTS targets)
		get_target_property(type \${target} TYPE)
		if(NOT type MATCHES "^(EXECUTABLE|(STATIC|SHARED|MODULE|OBJECT)_LIBRARY)$")
			continue()
		endif()
		get_target_property(sources \${target} SOURCES)
		get_target_property(base \${target} SOURCE_DIR)
		set(own OFF)
		foreach(source IN LISTS sources)
			get_filename_component(source "\${source}" ABSOLUTE BASE_DIR "\${base}")
			string(FIND "\${source}" "\${CMAKE_SOURCE_DIR}/" in_project)
			string(FIND "\${source}" "\${CMAKE_BINARY_DIR}/" in_build)
			if(in_project EQUAL 0 AND NOT in_build EQUAL 0)
				set(own ON)
				break()
			endif()
		endforeach()
		if(own)
			continue()
		endif()
		foreach(property INCLUDE_DIRECTORIES COMPILE_DEFINITIONS COMPILE_OPTIONS)
			get_target_property(value \${target} \${property})
			if(value)
				string(REPLACE "\${CMAKE_SOURCE_DIR}/../../" "\${workspace}/" value "\${value}")
				set_property(TARGET \${target} PROPERTY \${property} "\${value}")
			endif()
		endforeach()
		# Folders of the project that are not there change nothing but the command,
		# such as the one named after the app that the template lists.
		get_target_property(folders \${target} INCLUDE_DIRECTORIES)
		if(folders)
			set(kept)
			foreach(folder IN LISTS folders)
				string(FIND "\${folder}" "\${CMAKE_SOURCE_DIR}/" in_project)
				string(FIND "\${folder}" "\${CMAKE_BINARY_DIR}/" in_build)
				if(NOT in_project EQUAL 0 OR in_build EQUAL 0 OR IS_DIRECTORY "\${folder}")
					list(APPEND kept "\${folder}")
				endif()
			endforeach()
			set_property(TARGET \${target} PROPERTY INCLUDE_DIRECTORIES "\${kept}")
		endif()
		set_property(TARGET \${target} PROPERTY C_COMPILER_LAUNCHER "\${launcher}")
		set_property(TARGET \${target} PROPERTY CXX_COMPILER_LAUNCHER "\${launcher}")
	endforeach()
	get_property(subdirectories DIRECTORY "\${directory}" PROPERTY SUBDIRECTORIES)
	foreach(subdirectory IN LISTS subdirectories)
		glist_studio_share_targets("\${subdirectory}")
	endforeach()
endfunction()
cmake_language(DEFER DIRECTORY "\${CMAKE_SOURCE_DIR}" CALL glist_studio_share_targets "\${CMAKE_SOURCE_DIR}")
`;
};

// What a build folder's CMakeCache.txt says it is configured with: the build
// cache, a CMAKE_PROJECT_INCLUDE of someone else's, or neither.
export const configuredInclude = (cmakeCache: string): 'cache' | 'other' | null => {
  const include = /^CMAKE_PROJECT_INCLUDE(?::[A-Z]+)?=(.*)$/m.exec(cmakeCache)?.[1]?.trim();
  if (!include) return null;
  return include.split(/[\\/]/).pop() === cacheIncludeName ? 'cache' : 'other';
};

// The file a build folder's CMake reads for the cache, as CMake writes paths.
const writeCacheInclude = async (home: string, buildDirectory: string, program: string): Promise<string> => {
  const file = path.join(buildDirectory, cacheIncludeName);
  const text = cacheInclude(program, cacheFolder(home));
  if (await fs.readFile(file, 'utf8').catch(() => '') !== text) {
    await fs.mkdir(buildDirectory, { recursive: true });
    await fs.writeFile(file, text, 'utf8');
  }
  return file.split('\\').join('/');
};

// The same for a build with a CMAKE_PROJECT_INCLUDE of the studio's own, which
// includes it (app-export.ts); null to build without the cache.
export const cacheIncludeFile = async (home: string, buildDirectory: string, program: string | null): Promise<string | null> =>
  (program && cacheTakes(home, buildDirectory) ? writeCacheInclude(home, buildDirectory, program) : null);

// CMake's arguments to configure a build folder with the cache, given ccache,
// or to configure one that used it without. A CMAKE_PROJECT_INCLUDE of the
// project's own is left alone.
export const cacheArguments = async (home: string, buildDirectory: string, program: string | null): Promise<string[]> => {
  const configured = configuredInclude(await fs.readFile(path.join(buildDirectory, 'CMakeCache.txt'), 'utf8').catch(() => ''));
  if (configured === 'other') return [];
  if (!program || !cacheTakes(home, buildDirectory)) return configured === 'cache' ? ['-DCMAKE_PROJECT_INCLUDE='] : [];
  return [`-DCMAKE_PROJECT_INCLUDE=${await writeCacheInclude(home, buildDirectory, program)}`];
};

// From ccache --print-stats: a name and a number a line.
export const readCacheStats = (text: string): { size: number; hits: number; misses: number } => {
  const values = new Map(text.split(/\r?\n/).map((line) => line.split('\t')).map(([name, value]) => [name, Number(value) || 0]));
  const of = (name: string): number => values.get(name) ?? 0;
  return { size: of('cache_size_kibibyte') * 1024, hits: of('direct_cache_hit') + of('preprocessed_cache_hit'), misses: of('cache_miss') };
};

export const cacheStats = async (home: string, program: string): Promise<{ size: number; hits: number; misses: number }> =>
  readCacheStats((await run(program, ['--dir', cacheFolder(home), '--print-stats'], { timeout: 10_000, windowsHide: true })).stdout);

// Everything in it, and its counts. ccache's own way is safe while another
// window builds; without ccache the folder goes.
export const clearCache = async (home: string, program: string | null): Promise<void> => {
  if (!existsSync(cacheFolder(home))) return;
  if (program && await ccacheRuns(program)) {
    await run(program, ['--dir', cacheFolder(home), '--clear', '--zero-stats'], { timeout: 120_000, windowsHide: true });
  } else await fs.rm(cacheFolder(home), { recursive: true, force: true });
};
