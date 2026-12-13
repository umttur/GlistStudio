import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

// Run in Browser: a Glist project built with Emscripten, as Glist Engine's web
// builds are made, through the gipWebGL plugin (GlistPlugins/gipWebGL), and
// served to a browser on this computer (web-serve.ts). Nothing here needs
// Electron.

// The Emscripten Glist Studio installs (studio.ts), the one its web builds are made with.
export const emscriptenVersion = '7.0.5';
export const emsdkRepository = 'https://github.com/emscripten-core/emsdk.git';

export const emscriptenToolchain = (emsdk: string): string =>
  path.join(emsdk, 'upstream', 'emscripten', 'cmake', 'Modules', 'Platform', 'Emscripten.cmake');

// The SDK to build with: the one EMSDK names, the studio's own, or one beside
// the engine in Glist's folder; null when there is none activated.
export const findEmsdk = (candidates: Array<string | undefined>): string | null =>
  candidates.filter((folder): folder is string => Boolean(folder)).find((folder) => existsSync(emscriptenToolchain(folder))
    && existsSync(path.join(folder, '.emscripten'))) ?? null;

// What emsdk_env sets: the SDK, its configuration, and emcc and the SDK's Node first on PATH.
export const emsdkEnvironment = (emsdk: string, pathValue: string): Record<string, string> => {
  const nodes = path.join(emsdk, 'node');
  let node: string | undefined;
  try {
    node = readdirSync(nodes).map((version) => path.join(nodes, version, 'bin')).find((folder) => existsSync(folder));
  } catch { /* emcc finds Node through its configuration then. */ }
  return {
    EMSDK: emsdk,
    EM_CONFIG: path.join(emsdk, '.emscripten'),
    PATH: [path.join(emsdk, 'upstream', 'emscripten'), ...(node ? [node] : []), pathValue].filter(Boolean).join(path.delimiter),
  };
};

// The app's name, from set(APP_NAME ...), which its page is named after.
export const appName = (cmake: string): string | null => /^\s*set\s*\(\s*APP_NAME\s+([A-Za-z0-9_.+-]+)\s*\)/m.exec(cmake.replace(/#[^\n]*/g, ''))?.[1] ?? null;

// Read at the end of the app's project(), where Emscripten's toolchain has
// defined EMSCRIPTEN: gipWebGL among the plugins whether or not the app lists
// it, as an app built for the web would add it itself.
export const webProjectInclude = '# Written by Glist Studio for its web build.\nif(EMSCRIPTEN)\n\tlist(APPEND PLUGINS gipWebGL)\nendif()\n';
export const webProjectIncludeName = 'glist-studio-web.cmake';

// How a web build is configured, in the folder it is built in, where the
// app's assets are copied (assets beside it are packed into the page, at
// /assets, where gGetAssetsDir() finds them, since getcwd() is / in a browser).
export const webConfigureArgs = (projectRoot: string, buildDirectory: string, emsdk: string, assets: boolean, generator?: string): string[] => [
  '-S', projectRoot, '-B', buildDirectory,
  '-DCMAKE_BUILD_TYPE=Release',
  `-DCMAKE_TOOLCHAIN_FILE=${emscriptenToolchain(emsdk)}`,
  `-DCMAKE_PROJECT_INCLUDE=${path.join(buildDirectory, webProjectIncludeName)}`,
  // One wasm module: a shared library would be a side module the page cannot find.
  '-DBUILD_SHARED_LIBS=OFF', '-DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY',
  // assimp's own zlib, since Emscripten has none that CMake finds.
  '-DASSIMP_BUILD_ZLIB=ON',
  ...(assets ? ['-DCMAKE_EXE_LINKER_FLAGS=--preload-file assets@/assets'] : []),
  ...(generator ? ['-G', generator] : []),
];

// What the page is made of, named after the app.
export const webOutputs = (name: string): string[] => ['html', 'js', 'wasm', 'data'].map((extension) => `${name}.${extension}`);
