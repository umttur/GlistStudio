import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

// Run Web Version: a Glist project built with Emscripten, as Glist Engine's web
// builds are made, through the gipWebGL plugin (GlistPlugins/gipWebGL), and
// served on this computer (web-serve.ts) to a tab of the studio's
// (web-app-page.ts) or a browser. Nothing here needs Electron.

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

// The app's own page, in place of Emscripten's, which has its logo and a box of
// messages on it: the app in the middle, no larger than the window,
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
// Inside another page, as on sites for games, keys go to the app once it is clicked or the page has the keys.
canvas.addEventListener('pointerdown', () => canvas.focus());
addEventListener('focus', () => canvas.focus());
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

// The page a web build is shown on, from the one it made: a page the project
// makes itself stays, with the app's name and icon. The title is HTML already.
export const webPage = (built: string, title: string, name: string, icon: boolean): string => (/emscripten_border/.test(built)
  ? appPage(title, encodeURIComponent(`${name}.js`), icon)
  : built.replace(/<title>[^<]*<\/title>/i, () => `<title>${title}</title>${icon ? '<link rel="icon" href="icon.png">' : ''}`));

// What the page tells the tab it is in: what the app prints, and errors nothing
// caught, for the Output panel. At once, or together with what else is printed
// in the next 50 ms, as an app may print on every frame. And that it is still
// there, when asked: an app in an endless loop does not answer.
const reporter = `<script>
(() => {
	if (parent === window) return;
	let waiting = '';
	let sent = -Infinity;
	let timer = 0;
	const send = () => {
		clearTimeout(timer);
		timer = 0;
		sent = performance.now();
		parent.postMessage({ glistStudioOutput: waiting }, '*');
		waiting = '';
	};
	const print = (text) => {
		waiting += text + '\\n';
		if (performance.now() - sent > 50) send();
		else timer ||= setTimeout(send, 50);
	};
	for (const name of ['log', 'info', 'warn', 'error']) {
		const own = console[name].bind(console);
		console[name] = (...parts) => { own(...parts); print(parts.join(' ')); };
	}
	addEventListener('error', (event) => { if (event.message) print(event.message); });
	addEventListener('message', (event) => {
		if (event.source === parent && event.data?.glistStudioAsks) parent.postMessage({ glistStudioHere: true }, '*');
	});
	addEventListener('unhandledrejection', (event) => print(String(event.reason)));
})();
</script>`;

// The page in the studio's tab, beside the one Emscripten made. Its script goes
// before any of the page's own.
export const webTabPageName = 'glist-studio-tab.html';
export const webTabPage = (built: string, title: string, name: string): string =>
  webPage(built, title, name, false).replace(/<head\b[^>]*>|<script\b/i, (tag) => (/^<head/i.test(tag) ? `${tag}\n${reporter}` : `${reporter}${tag}`));
