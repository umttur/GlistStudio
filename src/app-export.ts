import { execFile } from 'node:child_process';
import { existsSync, promises as fs, readdirSync, type Dirent } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { icnsFile, icoFile, type IconSizes } from './app-icon';
import { fileNameOf, plainFileName } from './export-settings';
import {
  elfFacts, isApiSet, isLinuxSystemLibrary, isMacSystemLibrary, isWindowsOwn, newest, peImports, readLdd, readOtool, replaceElfText, type MachFacts,
} from './native-libraries';
import { ZipTooLarge, zipFolder } from './zip-file';

// Run > Export: a Glist app as something to give to others, in the project's
// _export folder. For this computer's system, the program built again in
// _build/Export, its assets, and every library it and its plugins load that is
// not part of the system; for the web, the page (web-build.ts) to upload.
// Nothing here needs Electron.

const run = promisify(execFile);

export const exportFolderName = '_export';
export type DesktopSystem = 'Windows' | 'macOS' | 'Linux';
export const desktopSystem = (): DesktopSystem => (process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux');

// ---- The build

const startSourceName = 'glist-studio-start.cpp';
const resourceName = 'glist-studio-app.rc';
const manifestName = 'glist-studio-app.manifest';
const includeName = 'glist-studio-export.cmake';

// Glist Engine looks for the assets in the folder the app is started in, which
// is / for an app opened from Finder. So one more source file has the exported
// app go to its own folder before main(); the project's files stay as they are.
const startSource = `// Written by Glist Studio for an exported app: it starts in its own folder, where its assets are.
#if defined(_WIN32)
#include <windows.h>
__attribute__((constructor(101))) static void glistStudioStart() {
	static wchar_t folder[32768];
	const DWORD length = GetModuleFileNameW(nullptr, folder, 32768);
	if(length == 0 || length >= 32768) return;
	wchar_t* name = wcsrchr(folder, L'\\\\');
	if(name == nullptr) return;
	name[1] = 0;
	// The engine reads its folder in the app's code page: UTF-8, by the manifest,
	// from Windows 10 1903 on. Before it the computer's, and with letters that page
	// lacks the folder's short name, when it has one.
	BOOL lost = FALSE;
	if(GetACP() != CP_UTF8) WideCharToMultiByte(CP_ACP, WC_NO_BEST_FIT_CHARS, folder, -1, nullptr, 0, nullptr, &lost);
	static wchar_t brief[32768];
	const DWORD size = lost ? GetShortPathNameW(folder, brief, 32768) : 0;
	SetCurrentDirectoryW(size > 0 && size < 32768 ? brief : folder);
}
#else
#include <climits>
#include <cstdint>
#include <cstdlib>
#include <string>
#include <unistd.h>
#if defined(__APPLE__)
#include <mach-o/dyld.h>
#endif
__attribute__((constructor(101))) static void glistStudioStart() {
	char program[PATH_MAX];
#if defined(__APPLE__)
	static char started[PATH_MAX * 4];
	uint32_t size = sizeof(started);
	if(_NSGetExecutablePath(started, &size) != 0 || realpath(started, program) == nullptr) return;
#else
	const ssize_t length = readlink("/proc/self/exe", program, sizeof(program) - 1);
	if(length <= 0) return;
	program[length] = 0;
#endif
	std::string folder(program);
	folder.resize(folder.rfind('/') + 1);
#if defined(__APPLE__)
	const std::string bundle = folder.size() > 6 && folder.compare(folder.size() - 6, 6, "MacOS/") == 0 ? folder.substr(0, folder.size() - 6) + "Resources" : "";
	if(!bundle.empty() && access(bundle.c_str(), F_OK) == 0) folder = bundle;
	// Vulkan's driver on macOS, which the engine otherwise looks for in Homebrew's folder.
	const std::string driver = folder + "/vulkan/icd.d/MoltenVK_icd.json";
	if(access(driver.c_str(), F_OK) == 0) setenv("VK_ICD_FILENAMES", driver.c_str(), 0);
#endif
	if(chdir(folder.c_str()) != 0) return;
}
#endif
`;

// Read at the end of the app's project(); what it changes on the app's target
// waits until the whole project is read. The build cache's include (build-cache.ts)
// goes in through this one, since CMake takes a single file here before 3.29.
const exportInclude = (cache: string | null): string => `# Written by Glist Studio for its exports.
get_property(glist_studio_export GLOBAL PROPERTY GLIST_STUDIO_EXPORT)
if(glist_studio_export)
	return()
endif()
set_property(GLOBAL PROPERTY GLIST_STUDIO_EXPORT ON)
if(CMAKE_VERSION VERSION_LESS 3.19)
	message(FATAL_ERROR "Glist Studio exports with CMake 3.19 or newer. This is \${CMAKE_VERSION}.")
endif()
${cache ? `include([==[${cache}]==])\n` : ''}if(WIN32)
	find_program(GLIST_STUDIO_WINDRES NAMES windres llvm-windres)
	if(GLIST_STUDIO_WINDRES)
		enable_language(RC)
	endif()
endif()

function(glist_studio_export)
	if(NOT APP_NAME)
		set(APP_NAME "\${CMAKE_PROJECT_NAME}")
	endif()
	if(NOT TARGET "\${APP_NAME}")
		message(FATAL_ERROR "Glist Studio exports the program named \${APP_NAME}, and this project makes none by that name.")
	endif()
	target_sources("\${APP_NAME}" PRIVATE "\${CMAKE_BINARY_DIR}/${startSourceName}")
	if(WIN32)
		if(GLIST_STUDIO_WINDRES)
			target_sources("\${APP_NAME}" PRIVATE "\${CMAKE_BINARY_DIR}/${resourceName}")
			# LLVM's windres does not read the code page in the file.
			set_source_files_properties("\${CMAKE_BINARY_DIR}/${resourceName}" TARGET_DIRECTORY "\${APP_NAME}" PROPERTIES COMPILE_OPTIONS "--codepage=65001")
		endif()
		if(NOT GLIST_STUDIO_CONSOLE)
			set_target_properties("\${APP_NAME}" PROPERTIES WIN32_EXECUTABLE ON)
		endif()
	elseif(NOT APPLE)
		# Its libraries come with it. As DT_RPATH, for the libraries they load too.
		set_property(TARGET "\${APP_NAME}" PROPERTY BUILD_RPATH "$ORIGIN/lib")
		target_link_options("\${APP_NAME}" PRIVATE -Wl,--disable-new-dtags)
	endif()
endfunction()
cmake_language(DEFER DIRECTORY "\${CMAKE_SOURCE_DIR}" CALL glist_studio_export)
`;
const resourceText = (text: string): string => text.replace(/["\\]/g, (character) => (character === '"' ? '""' : '\\\\'));

// UTF-8 as the app's code page, so its assets are found in a folder of any name.
const manifest = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
	<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
		<security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security>
	</trustInfo>
	<application xmlns="urn:schemas-microsoft-com:asm.v3">
		<windowsSettings><activeCodePage xmlns="http://schemas.microsoft.com/SMI/2019/WindowsSettings">UTF-8</activeCodePage></windowsSettings>
	</application>
</assembly>
`;

// The app's icon, its manifest and its version, as Windows shows them.
const resourceSource = (settings: GlistExportSettings, icon: boolean): string => {
  const [major = 0, minor = 0, patch = 0] = settings.version.split('.').map(Number);
  const numbers = `${major},${minor},${patch},${Math.min(settings.build, 65535)}`;
  const value = (name: string, text: string): string => `\t\t\tVALUE "${name}", "${resourceText(text)}\\0"\n`;
  return `#pragma code_page(65001)
LANGUAGE 9, 1
${icon ? '1 ICON "glist-studio-app.ico"\n' : ''}1 24 "${manifestName}"
1 VERSIONINFO
FILEVERSION ${numbers}
PRODUCTVERSION ${numbers}
FILEOS 0x40004
FILETYPE 1
BEGIN
	BLOCK "StringFileInfo"
	BEGIN
		BLOCK "040904B0"
		BEGIN
${value('FileDescription', settings.name)}${value('ProductName', settings.name)}${value('FileVersion', settings.version)}${value('ProductVersion', settings.version)}\t\tEND
	END
	BLOCK "VarFileInfo"
	BEGIN
		VALUE "Translation", 0x409, 1200
	END
END
`;
};

const writeChanged = async (file: string, content: string | Buffer): Promise<void> => {
  const data = Buffer.from(content);
  if (!(await fs.readFile(file).catch(() => Buffer.alloc(0))).equals(data)) await fs.writeFile(file, data);
};

// What an export's build folder needs before CMake runs; CMake's arguments for it.
export const exportConfigureArgs = async (buildDirectory: string, settings: GlistExportSettings, icons: IconSizes, cache: string | null): Promise<string[]> => {
  await fs.mkdir(buildDirectory, { recursive: true });
  const icon = icoFile(icons);
  if (icon) await writeChanged(path.join(buildDirectory, 'glist-studio-app.ico'), icon);
  await writeChanged(path.join(buildDirectory, manifestName), manifest);
  await writeChanged(path.join(buildDirectory, resourceName), resourceSource(settings, Boolean(icon)));
  await writeChanged(path.join(buildDirectory, startSourceName), startSource);
  await writeChanged(path.join(buildDirectory, includeName), exportInclude(cache));
  return [
    `-DCMAKE_PROJECT_INCLUDE=${path.join(buildDirectory, includeName).split('\\').join('/')}`,
    `-DGLIST_STUDIO_CONSOLE=${settings.console ? 'ON' : 'OFF'}`,
  ];
};

// ---- What goes into it

export class MissingLibraries extends Error {
  constructor(readonly names: string[]) { super(names.join(', ')); }
}

export interface AppToExport {
  settings: GlistExportSettings;
  icons: IconSizes;
  // The built program, and the folder it was built in.
  program: string;
  buildDirectory: string;
  assets: string;
  // Windows: where Glist's tools and the plugins keep DLLs, in the order they are searched.
  toolFolders: string[];
  pluginFolders: string[];
  // The project's _export folder.
  output: string;
}
export interface ExportedApp {
  // The app, or the folder it is in, and the archive to send; none when it would be too large for one.
  app: string;
  archive: string | null;
  libraries: string[];
  // The oldest system it runs on, when known: macOS' version, or glibc's on Linux.
  minimum: string;
}

const isLibrary = (name: string): boolean => /\.(dll|dylib)$|\.so(\.\d+)*$/i.test(name);

// The folders a build put libraries in.
const libraryFolders = async (root: string): Promise<string[]> => {
  const found: string[] = [];
  const look = async (folder: string): Promise<void> => {
    const entries = await fs.readdir(folder, { withFileTypes: true }).catch((): Dirent[] => []);
    if (entries.some((entry) => !entry.isDirectory() && isLibrary(entry.name))) found.push(folder);
    await Promise.all(entries.filter((entry) => entry.isDirectory() && entry.name !== 'CMakeFiles' && !entry.name.startsWith('.')).map((entry) => look(path.join(folder, entry.name))));
  };
  await look(root);
  return found.sort();
};

// Assets as they are, without files systems leave behind and Glist's own
// notes in empty folders, which stay, since an app may write in them.
const leftOut = /^(\.DS_Store|Thumbs\.db|desktop\.ini|putyour.*here\.txt)$/i;
export const copyAssets = async (assets: string, target: string): Promise<void> => {
  if (!existsSync(assets)) return;
  await fs.cp(assets, target, { recursive: true, dereference: true, filter: (source) => !leftOut.test(path.basename(source)) });
};

// ---- Windows

const inFolder = (folder: string, name: string): string | null => {
  let names: string[];
  try { names = readdirSync(folder); } catch { return null; }
  const found = names.find((each) => each.toLowerCase() === name.toLowerCase());
  return found ? path.join(folder, found) : null;
};

// The DLLs an app needs, by where they are: those beside it and its plugins',
// which may load some by name only, and all that these and the program import.
export const windowsLibraries = async (program: string, toolFolders: string[], pluginFolders: string[], system: string): Promise<string[]> => {
  const dlls = async (folder: string): Promise<string[]> => (await fs.readdir(folder).catch((): string[] => [])).filter((name) => /\.dll$/i.test(name));
  const own = path.dirname(program);
  const found = new Map<string, string>();
  const missing = new Set<string>();
  // What these files import, and what that imports in turn.
  const follow = async (queue: string[], required: boolean): Promise<void> => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      let imports: ReturnType<typeof peImports>;
      try { imports = peImports(await fs.readFile(file)); } catch (error) {
        // One a plugin has and the app does not import may be anything.
        if (required) throw new Error(`${path.basename(file)}: ${(error as Error).message}`);
        continue;
      }
      for (const name of [...imports.needed, ...imports.delayed]) {
        if (isApiSet(name) || found.has(name.toLowerCase())) continue;
        const place = [own, ...toolFolders, ...pluginFolders].map((folder) => inFolder(folder, name)).find(Boolean);
        const source = place ?? inFolder(system, name);
        if (!place && source && isWindowsOwn(name)) continue;
        if (source) {
          found.set(name.toLowerCase(), source);
          queue.push(source);
        } else if (required && imports.needed.includes(name)) missing.add(name);
      }
    }
  };
  await follow([program], true);
  if (missing.size > 0) throw new MissingLibraries([...missing]);
  for (const folder of [own, ...pluginFolders]) {
    const names = await dlls(folder);
    const all = new Set(names.map((name) => name.toLowerCase()));
    for (const name of names) {
      // A plugin's debug build of a DLL, beside the one the app loads, stays behind.
      const debug = folder !== own && /d\.dll$/i.test(name) && all.has(name.toLowerCase().replace(/d\.dll$/, '.dll'));
      if (debug || found.has(name.toLowerCase())) continue;
      found.set(name.toLowerCase(), path.join(folder, name));
      await follow([path.join(folder, name)], false);
    }
  }
  return [...found.values()];
};

const packWindows = async (app: AppToExport, folder: string, name: string): Promise<Pick<ExportedApp, 'libraries' | 'minimum'>> => {
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const libraries = await windowsLibraries(app.program, app.toolFolders, app.pluginFolders, system);
  await fs.mkdir(folder, { recursive: true });
  await fs.copyFile(app.program, path.join(folder, `${name}.exe`));
  for (const library of libraries) await fs.copyFile(library, path.join(folder, path.basename(library)));
  await copyAssets(app.assets, path.join(folder, 'assets'));
  return { libraries: libraries.map((library) => path.basename(library)), minimum: '' };
};

// ---- Linux

const packLinux = async (app: AppToExport, folder: string, name: string): Promise<Pick<ExportedApp, 'libraries' | 'minimum'>> => {
  const places = [...await libraryFolders(app.buildDirectory), process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  const { stdout } = await run('ldd', [app.program], { env: { ...process.env, LC_ALL: 'C', LD_LIBRARY_PATH: places }, maxBuffer: 1 << 24 });
  const known = readLdd(stdout);
  const libraries = new Map<string, Buffer>();
  const missing = new Set<string>();
  const program = await fs.readFile(app.program);
  const queue = [program];
  let minimum = '';
  for (let file = queue.shift(); file; file = queue.shift()) {
    const facts = elfFacts(file);
    minimum = newest([minimum, facts.glibc]);
    for (const needed of facts.needed) {
      const library = path.basename(needed.text);
      // Linked by its path, which only this computer has.
      if (library !== needed.text) replaceElfText(file, needed, library);
      if (isLinuxSystemLibrary(library) || libraries.has(library)) continue;
      const source = needed.text.startsWith('/') ? needed.text : known.get(needed.text);
      if (!source || !existsSync(source)) { missing.add(library); continue; }
      const content = await fs.readFile(source);
      libraries.set(library, content);
      queue.push(content);
    }
    // From the folders of this computer to the ones beside the app.
    if (facts.runPath) replaceElfText(file, facts.runPath, file === program ? '$ORIGIN/lib' : '$ORIGIN');
  }
  if (missing.size > 0) throw new MissingLibraries([...missing]);
  await fs.mkdir(path.join(folder, 'lib'), { recursive: true });
  await fs.writeFile(path.join(folder, name), program, { mode: 0o755 });
  for (const [library, content] of libraries) await fs.writeFile(path.join(folder, 'lib', library), content, { mode: 0o755 });
  await copyAssets(app.assets, path.join(folder, 'assets'));
  return { libraries: [...libraries.keys()], minimum };
};

// ---- macOS

interface MacLibrary { source: string; name: string; facts: MachFacts; frameworkOf: string | null }

// The libraries a program loads that macOS does not have, each once, and under
// which name each of the files that name them does.
const macLibraries = async (program: string, folders: string[]): Promise<{ libraries: MacLibrary[]; program: MachFacts; names: Map<string, Map<string, string>> }> => {
  const read = async (file: string): Promise<MachFacts> => readOtool((await run('otool', ['-l', file], { maxBuffer: 1 << 26 })).stdout);
  const libraries = new Map<string, MacLibrary>();
  const names = new Map<string, Map<string, string>>();
  const missing = new Set<string>();
  const facts = await read(program);
  const beside = (text: string, file: string): string => text
    .replace(/^@executable_path(?=\/|$)/, path.dirname(program)).replace(/^@loader_path(?=\/|$)/, path.dirname(file));
  const queue = [{ file: program, facts, runPaths: facts.runPaths.map((folder) => beside(folder, program)) }];
  for (let item = queue.shift(); item; item = queue.shift()) {
    const { file, runPaths } = item;
    const changed = new Map<string, string>();
    names.set(file, changed);
    for (const { name, weak } of item.facts.needed) {
      if (isMacSystemLibrary(name)) continue;
      const places = name.startsWith('@rpath/') ? [...runPaths, ...folders].map((folder) => path.join(folder, name.slice(7))) : [beside(name, file)];
      const found = places.find((place) => path.isAbsolute(place) && existsSync(place));
      if (!found) {
        if (!weak) missing.add(name);
        continue;
      }
      const source = await fs.realpath(found);
      if (source === file) continue;
      let library = libraries.get(source);
      if (!library) {
        // Inside a framework, all of which comes along.
        const framework = /^(.*\/([^/]+\.framework))\/(.+)$/.exec(source);
        const plain = framework ? `${framework[2]}/${framework[3]}` : path.basename(found);
        const taken = [...libraries.values()].some((other) => other.name === plain);
        library = { source, name: taken ? `${libraries.size}-${plain}` : plain, facts: await read(source), frameworkOf: framework?.[1] ?? null };
        libraries.set(source, library);
        queue.push({ file: source, facts: library.facts, runPaths: [...library.facts.runPaths.map((folder) => beside(folder, source)), ...runPaths] });
      }
      changed.set(name, `@rpath/${library.name}`);
    }
  }
  if (missing.size > 0) throw new MissingLibraries([...missing]);
  return { libraries: [...libraries.values()], program: facts, names };
};

export const markupText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The camera and the microphone are asked for with a reason, or macOS ends the app.
const infoPlist = (settings: GlistExportSettings, name: string, minimum: string, icon: boolean): string => {
  const values: Array<[string, string]> = [
    ['CFBundleName', settings.name], ['CFBundleDisplayName', settings.name], ['CFBundleIdentifier', settings.id], ['CFBundleExecutable', name],
    ['CFBundlePackageType', 'APPL'], ['CFBundleInfoDictionaryVersion', '6.0'],
    ['CFBundleShortVersionString', settings.version], ['CFBundleVersion', String(settings.build)],
    ...(icon ? [['CFBundleIconFile', 'AppIcon'] as [string, string]] : []),
    ...(minimum ? [['LSMinimumSystemVersion', minimum] as [string, string]] : []),
    ['NSCameraUsageDescription', settings.name], ['NSMicrophoneUsageDescription', settings.name],
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${values.map(([key, value]) => `\t<key>${key}</key>\n\t<string>${markupText(value)}</string>\n`).join('')}\t<key>NSHighResolutionCapable</key>
\t<true/>
</dict>
</plist>
`;
};

// The driver the Vulkan loader needs, which nothing links: Homebrew's MoltenVK, beside the loader.
const moltenVk = (loader: MacLibrary): string | null => {
  const prefix = /^(.*)\/(?:Cellar|opt)\//.exec(loader.source)?.[1];
  const driver = prefix ? path.join(prefix, 'opt', 'molten-vk', 'lib', 'libMoltenVK.dylib') : '';
  return driver && existsSync(driver) ? driver : null;
};

// The program in an .app has the name it was built with: codesign cannot check
// one whose own name has letters outside ASCII, as in "Şarkı". The app's folder has the full name.
const packMac = async (app: AppToExport, bundle: string, called: string): Promise<Pick<ExportedApp, 'libraries' | 'minimum'>> => {
  const { settings } = app;
  // A console app opens no window, so it is a folder with the program in it, as on other systems.
  const plain = settings.console;
  const name = plain ? called : path.basename(app.program);
  const [programs, resources, libraryFolder] = plain ? [bundle, bundle, path.join(bundle, 'lib')]
    : [path.join(bundle, 'Contents', 'MacOS'), path.join(bundle, 'Contents', 'Resources'), path.join(bundle, 'Contents', 'Frameworks')];
  const found = await macLibraries(app.program, await libraryFolders(app.buildDirectory));
  await Promise.all([programs, resources, libraryFolder].map((folder) => fs.mkdir(folder, { recursive: true })));
  const change = async (file: string, source: string, facts: MachFacts, more: string[]): Promise<void> => {
    await fs.chmod(file, 0o755);
    const args = [
      ...[...(found.names.get(source) ?? [])].flatMap(([from, to]) => ['-change', from, to]),
      ...facts.runPaths.flatMap((folder) => ['-delete_rpath', folder]), ...more,
    ];
    if (args.length > 0) await run('install_name_tool', [...args, file]);
  };
  // Signed for this Mac only, with no identity: without a signature Apple silicon runs nothing.
  const sign = (file: string): Promise<unknown> => run('codesign', ['--force', '--sign', '-', file], { maxBuffer: 1 << 24 });
  const minimums = [found.program.minimum];
  const frameworks = new Set<string>();
  for (const library of found.libraries) {
    const target = path.join(libraryFolder, library.name);
    if (library.frameworkOf) {
      const folder = path.join(libraryFolder, library.name.split('/')[0]);
      if (!frameworks.has(folder)) await fs.cp(library.frameworkOf, folder, { recursive: true, verbatimSymlinks: true });
      frameworks.add(folder);
    } else await fs.copyFile(library.source, target);
    await change(target, library.source, library.facts, ['-id', `@rpath/${library.name}`]);
    if (!library.frameworkOf) await sign(target);
    minimums.push(library.facts.minimum);
  }
  for (const framework of frameworks) await sign(framework);
  const loader = found.libraries.find((library) => /^libvulkan\./.test(library.name));
  const driver = loader ? moltenVk(loader) : null;
  if (driver) {
    await fs.copyFile(driver, path.join(libraryFolder, 'libMoltenVK.dylib'));
    await sign(path.join(libraryFolder, 'libMoltenVK.dylib'));
    const manifests = path.join(resources, 'vulkan', 'icd.d');
    await fs.mkdir(manifests, { recursive: true });
    await fs.writeFile(path.join(manifests, 'MoltenVK_icd.json'), `${JSON.stringify({
      file_format_version: '1.0.0',
      ICD: { library_path: `${path.relative(manifests, libraryFolder)}/libMoltenVK.dylib`, api_version: '1.2.0', is_portability_driver: true },
    }, null, 2)}\n`);
  }
  const minimum = newest(minimums);
  const program = path.join(programs, name);
  await fs.copyFile(app.program, program);
  await change(program, app.program, found.program, ['-add_rpath', plain ? '@executable_path/lib' : '@executable_path/../Frameworks']);
  await copyAssets(app.assets, path.join(resources, 'assets'));
  if (!plain) {
    const icon = icnsFile(app.icons);
    if (icon) await fs.writeFile(path.join(resources, 'AppIcon.icns'), icon);
    await fs.writeFile(path.join(bundle, 'Contents', 'Info.plist'), infoPlist(settings, name, minimum, Boolean(icon)));
  }
  await sign(plain ? program : bundle);
  return { libraries: [...found.libraries.map((library) => library.name), ...(driver ? ['libMoltenVK.dylib'] : [])], minimum };
};

// ---- The result

// The folder exports of a system go in, made if it is not there; Git leaves all of _export out.
export const exportPlace = async (output: string, system: string): Promise<string> => {
  const folder = path.join(output, system);
  await fs.mkdir(folder, { recursive: true });
  const ignore = path.join(output, '.gitignore');
  if (!existsSync(ignore)) await fs.writeFile(ignore, '*\n', 'utf8');
  return folder;
};

// Files a build is made from, where only what changed is written, so only that is
// built again. In the part of the folder that is theirs, what an earlier export
// had and this one does not goes.
export const writeFiles = async (folder: string, files: Map<string, string | Buffer>, theirs: string): Promise<void> => {
  const before = await fs.readdir(path.join(folder, theirs), { recursive: true, withFileTypes: true }).catch((): Dirent[] => []);
  for (const entry of before.filter((each) => each.isFile())) {
    const file = path.join(entry.parentPath, entry.name);
    if (!files.has(path.relative(folder, file).split(path.sep).join('/'))) await fs.rm(file);
  }
  for (const [name, content] of files) {
    const file = path.join(folder, ...name.split('/'));
    const data = Buffer.from(content);
    if ((await fs.readFile(file).catch((): null => null))?.equals(data)) continue;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  }
};

const archiveOf = (place: string, settings: GlistExportSettings, system: string, extension: string): string =>
  path.join(place, `${fileNameOf(settings.name)} ${settings.version} ${system}.${extension}`);

const zipOrNot = async (folder: string, archive: string, prefix: string): Promise<string | null> => {
  try {
    await zipFolder(folder, archive, prefix);
    return archive;
  } catch (error) {
    if (error instanceof ZipTooLarge) return null;
    throw error;
  }
};

// The app for this computer's system, in place of the one exported before.
export const exportDesktop = async (app: AppToExport): Promise<ExportedApp> => {
  const system = desktopSystem();
  const name = system === 'Windows' ? plainFileName(app.settings.name, path.parse(app.program).name) : fileNameOf(app.settings.name);
  const place = await exportPlace(app.output, system);
  const bundle = system === 'macOS' && !app.settings.console;
  const target = path.join(place, bundle ? `${name}.app` : name);
  await fs.rm(target, { recursive: true, force: true });
  const pack = { Windows: packWindows, macOS: packMac, Linux: packLinux }[system];
  const facts = await pack(app, target, name);
  const archive = archiveOf(place, app.settings, system, system === 'Linux' ? 'tar.gz' : 'zip');
  await fs.rm(archive, { force: true });
  if (system === 'Windows') return { ...facts, app: target, archive: await zipOrNot(target, archive, `${name}/`) };
  // The system's own, which keep what a program needs: that it may be run, and links in frameworks.
  if (system === 'macOS') await run('ditto', ['-c', '-k', '--keepParent', target, archive], { maxBuffer: 1 << 24 });
  else await run('tar', ['-czf', archive, '-C', place, name], { maxBuffer: 1 << 24 });
  return { ...facts, app: target, archive };
};

// The exported app's own page, in place of Emscripten's, which has its logo and
// a box of messages on it: the app in the middle, no larger than the window,
// and how much has loaded until it starts. The engine looks for #canvas.
const appPage = (title: string, script: string, icon: boolean): string => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${icon ? '<link rel="icon" href="icon.png">\n' : ''}<style>
html, body { height: 100%; margin: 0; overflow: hidden; background: #000; }
canvas { position: absolute; inset: 0; max-width: 100%; max-height: 100%; margin: auto; outline: none; touch-action: none; }
#loading { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; color: #999; font: 14px system-ui, sans-serif; }
#loading[hidden] { display: none; }
#loading img { width: 96px; height: 96px; }
progress { width: 200px; height: 4px; }
</style>
</head>
<body>
<canvas id="canvas" tabindex="-1"></canvas>
<div id="loading">${icon ? '<img src="icon.png" alt="">' : ''}<progress></progress><span id="problem" role="alert"></span></div>
<script>
const canvas = document.getElementById('canvas');
const loading = document.getElementById('loading');
const bar = loading.querySelector('progress');
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
// Inside another page, as on sites for games, keys go to the app once it is clicked.
canvas.addEventListener('pointerdown', () => canvas.focus());
const failed = (message) => {
	loading.hidden = false;
	bar.hidden = true;
	document.getElementById('problem').textContent = message;
};
var Module = {
	canvas,
	setStatus(text) {
		const loaded = /\\((\\d+(?:\\.\\d+)?)\\/(\\d+)\\)/.exec(text);
		if (loaded) { bar.max = Number(loaded[2]); bar.value = Number(loaded[1]); }
	},
	onRuntimeInitialized() { started = true; loading.hidden = true; canvas.focus(); },
	onAbort(reason) { failed(String(reason)); },
};
let started = false;
addEventListener('error', (event) => { if (!started) failed(event.message); });
addEventListener('unhandledrejection', (event) => { if (!started) failed(String(event.reason?.message ?? event.reason)); });
</script>
<script async src="${script}"></script>
</body>
</html>
`;

// The page a web build made, as index.html, which sites that host games open
// first, and all it loads: the engine is a module of its own (.so) when the
// project builds it shared.
export const exportWeb = async (settings: GlistExportSettings, icons: IconSizes, buildDirectory: string, page: string, output: string): Promise<ExportedApp> => {
  const name = fileNameOf(settings.name);
  const place = await exportPlace(output, 'Web');
  const target = path.join(place, name);
  await fs.rm(target, { recursive: true, force: true });
  await fs.mkdir(target);
  const files = (await fs.readdir(buildDirectory)).filter((file) => [`${page}.js`, `${page}.wasm`, `${page}.data`].includes(file) || file.endsWith('.so'));
  for (const file of files) await fs.copyFile(path.join(buildDirectory, file), path.join(target, file));
  const icon = icons.get(256) ?? icons.get(128);
  if (icon) await fs.writeFile(path.join(target, 'icon.png'), icon);
  const title = markupText(settings.name);
  const built = await fs.readFile(path.join(buildDirectory, `${page}.html`), 'utf8');
  // One the project makes itself stays, with the app's name and icon.
  const html = /emscripten_border/.test(built) ? appPage(title, encodeURIComponent(`${page}.js`), Boolean(icon))
    : built.replace(/<title>[^<]*<\/title>/i, () => `<title>${title}</title>${icon ? '<link rel="icon" href="icon.png">' : ''}`);
  await fs.writeFile(path.join(target, 'index.html'), html, 'utf8');
  const archive = archiveOf(place, settings, 'Web', 'zip');
  await fs.rm(archive, { force: true });
  return { app: target, archive: await zipOrNot(target, archive, ''), libraries: [], minimum: '' };
};
