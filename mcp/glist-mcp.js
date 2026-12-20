#!/usr/bin/env node
// Glist Engine's tools for coding agents, as a Model Context Protocol server
// over stdio: what the engine offers, read from its own headers and samples,
// the plugins installed beside it, the open project, what Glist Studio's
// editor shows, and a build that says where it fails. Glist Studio gives it to
// the agents its Agent tab runs; any
// other MCP client can start it with Node (see README, Glist Engine's tools for
// agents). No dependencies: Node 18 or later is all it needs.
//
// Where things are comes from the environment Glist Studio sets, or else from
// the folder it starts in:
//   GLIST_PROJECT    the project's folder
//   GLIST_ENGINE     the GlistEngine folder (its engine/ and samples/)
//   GLIST_PLUGINS    the glistplugins folder
//   GLIST_CMAKE      CMake to build with, and GLIST_GENERATOR its generator
//   GLIST_EDITOR     the file Glist Studio writes what its editor shows to

'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const version = '1.1.0';
const protocolVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

// The Glist workspace: the folder holding GlistEngine, glistplugins and myglistapps.
const findWorkspace = (start) => {
  let folder = path.resolve(start);
  for (let depth = 0; depth < 8; depth += 1) {
    if (fs.existsSync(path.join(folder, 'GlistEngine', 'engine'))) return folder;
    const parent = path.dirname(folder);
    if (parent === folder) break;
    folder = parent;
  }
  return null;
};
const places = (environment = process.env, cwd = process.cwd()) => {
  const project = environment.GLIST_PROJECT ? path.resolve(environment.GLIST_PROJECT) : cwd;
  const workspace = findWorkspace(project);
  return {
    project,
    engine: environment.GLIST_ENGINE ? path.resolve(environment.GLIST_ENGINE) : workspace ? path.join(workspace, 'GlistEngine') : null,
    plugins: environment.GLIST_PLUGINS ? path.resolve(environment.GLIST_PLUGINS) : workspace ? path.join(workspace, 'glistplugins') : null,
    cmake: environment.GLIST_CMAKE || 'cmake',
    generator: environment.GLIST_GENERATOR || '',
    editor: environment.GLIST_EDITOR || '',
  };
};

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
const walk = (folder, keep, found = []) => {
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return found; }
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '_build' || entry.name === 'node_modules') continue;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) walk(full, keep, found);
    else if (entry.isFile() && keep(entry.name)) found.push(full);
  }
  return found;
};
const slash = (file) => file.split(path.sep).join('/');

// The comment just above a line: a /** */ block or // lines, cleaned of its marks.
const docAbove = (lines, index) => {
  let end = index - 1;
  while (end >= 0 && lines[end].trim() === '') end -= 1;
  if (end < 0) return '';
  if (lines[end].trim().endsWith('*/')) {
    let start = end;
    while (start > 0 && !lines[start].includes('/*')) start -= 1;
    return lines.slice(start, end + 1).join('\n')
      .replace(/\/\*\*?|\*\//g, '').split('\n').map((line) => line.replace(/^\s*\*\s?/, '').trimEnd()).join('\n').trim();
  }
  const comments = [];
  for (let at = end; at >= 0 && /^\s*\/\//.test(lines[at]); at -= 1) comments.unshift(lines[at].replace(/^\s*\/\/\s?/, ''));
  return comments.join('\n').trim();
};

const classStart = /^\s*(?:class|struct)\s+(?:[A-Z_]+\s+)?([A-Za-z_]\w*)\b(?!\s*;)/;
const functionLine = /^\s*(?:(?:virtual|static|inline|explicit|constexpr|friend)\s+)*[\w:<>,*&\s~]*?\b([A-Za-z_~]\w*)\s*\([^;{]*\)\s*(?:const\s*)?(?:override\s*)?(?:=\s*0\s*)?(?:;|\{)/;
const freeFunction = /^(?:[\w:<>,*&]+\s+)+([A-Za-z_]\w*)\s*\([^;]*\);/;

// What a header declares: its classes, and the functions in and out of them.
const declarations = (file, root) => {
  const text = readText(file);
  if (!text) return [];
  const lines = text.split('\n');
  const found = [];
  let owner = null;
  let depth = 0;
  let ownerDepth = -1;
  lines.forEach((line, index) => {
    const opened = (line.match(/\{/g) ?? []).length;
    const closed = (line.match(/\}/g) ?? []).length;
    const asClass = classStart.exec(line);
    if (asClass && !/;\s*$/.test(line.trim()) && !line.trim().startsWith('//')) {
      owner = asClass[1];
      ownerDepth = depth;
      found.push({ kind: 'class', name: owner, signature: line.trim().replace(/\s*\{\s*$/, ''), file: slash(path.relative(root, file)), line: index + 1, doc: docAbove(lines, index) });
    } else if (!line.trim().startsWith('//') && !line.trim().startsWith('*') && !line.trim().startsWith('#')) {
      const asFunction = (owner ? functionLine : freeFunction).exec(line);
      if (asFunction && !/^\s*(?:return|if|for|while|switch|else|case)\b/.test(line)) {
        found.push({ kind: 'function', name: asFunction[1], class: owner ?? undefined, signature: line.trim().replace(/\s*\{.*$/, ';').replace(/;;$/, ';'), file: slash(path.relative(root, file)), line: index + 1, doc: docAbove(lines, index) });
      }
    }
    depth += opened - closed;
    if (owner && depth <= ownerDepth) { owner = null; ownerDepth = -1; }
  });
  return found;
};

const engineHeaders = (engine) => walk(path.join(engine, 'engine'), (name) => /\.(h|hpp)$/.test(name));
let declared = null;
const allDeclarations = (engine) => {
  if (!declared || declared.engine !== engine) declared = { engine, items: engineHeaders(engine).flatMap((file) => declarations(file, engine)) };
  return declared.items;
};

const clip = (text, limit) => (text.length > limit ? `${text.slice(0, limit)}...` : text);

const searchApi = (engine, query, limit = 30) => {
  const wanted = String(query ?? '').trim().toLowerCase();
  if (!wanted) throw new Error('query is empty');
  const scored = allDeclarations(engine).map((item) => {
    const name = item.name.toLowerCase();
    const owner = (item.class ?? '').toLowerCase();
    let score = 0;
    if (name === wanted) score = 100;
    else if (name.startsWith(wanted)) score = 60;
    else if (name.includes(wanted)) score = 40;
    else if (owner === wanted) score = 30;
    else if (item.doc.toLowerCase().includes(wanted)) score = 10;
    // Among equals, a class first, then what is documented.
    return { item, score: score ? score + (item.kind === 'class' ? 5 : 0) + (item.doc ? 3 : 0) : 0 };
  }).filter((entry) => entry.score > 0).sort((left, right) => right.score - left.score);
  return scored.slice(0, Math.max(1, Math.min(100, Number(limit) || 30))).map(({ item }) => ({ ...item, doc: clip(item.doc, 500) }));
};

// A class as its header declares it, its comment with it.
const readClass = (engine, name) => {
  const wanted = String(name ?? '').trim();
  const item = allDeclarations(engine).find((entry) => entry.kind === 'class' && entry.name === wanted)
    ?? allDeclarations(engine).find((entry) => entry.kind === 'class' && entry.name.toLowerCase() === wanted.toLowerCase());
  if (!item) throw new Error(`no class ${wanted} in the engine's headers`);
  const lines = (readText(path.join(engine, item.file)) ?? '').split('\n');
  let start = item.line - 1;
  while (start > 0 && (lines[start - 1].trim().startsWith('*') || lines[start - 1].trim().startsWith('/*') || lines[start - 1].trim().startsWith('//'))) start -= 1;
  let depth = 0;
  let seen = false;
  let end = item.line - 1;
  for (; end < lines.length && end < item.line - 1 + 800; end += 1) {
    depth += (lines[end].match(/\{/g) ?? []).length - (lines[end].match(/\}/g) ?? []).length;
    if (lines[end].includes('{')) seen = true;
    if (seen && depth <= 0) break;
  }
  return { name: item.name, file: item.file, line: start + 1, text: lines.slice(start, end + 1).join('\n') };
};

const samples = (engine) => {
  try {
    return fs.readdirSync(path.join(engine, 'samples'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  } catch { return []; }
};
const readSample = (engine, name) => {
  if (!samples(engine).includes(String(name))) throw new Error(`no sample ${name}; list_engine_samples names them`);
  const folder = path.join(engine, 'samples', String(name));
  const files = walk(path.join(folder, 'src'), (file) => /\.(h|hpp|cpp)$/.test(file));
  return {
    name,
    assets: walk(path.join(folder, 'assets'), () => true).map((file) => slash(path.relative(folder, file))),
    files: files.map((file) => ({ file: slash(path.relative(folder, file)), text: clip(readText(file) ?? '', 20000) })),
  };
};

const pluginsInCmake = (cmake) => {
  const names = [];
  for (const match of cmake.replace(/#[^\n]*/g, '').matchAll(/\b(?:set\s*\(\s*PLUGINS|list\s*\(\s*APPEND\s+PLUGINS)\b([^)]*)\)/gi)) {
    match[1].split(/[\s;"]+/).filter((name) => /^[A-Za-z0-9_.-]+$/.test(name) && !names.includes(name)).forEach((name) => names.push(name));
  }
  return names;
};
const projectCmake = (project) => readText(path.join(project, 'CMakeLists.txt')) ?? '';

const listPlugins = (where) => {
  const used = pluginsInCmake(projectCmake(where.project));
  let installed = [];
  try {
    installed = fs.readdirSync(where.plugins, { withFileTypes: true }).filter((entry) => entry.isDirectory() && fs.existsSync(path.join(where.plugins, entry.name, 'CMakeLists.txt'))).map((entry) => entry.name).sort();
  } catch { /* none */ }
  return [...new Set([...installed, ...used])].map((name) => {
    const readme = readText(path.join(where.plugins, name, 'README.md')) ?? '';
    const about = readme.split('\n').map((line) => line.trim()).find((line) => line && !line.startsWith('#') && !line.startsWith('!')) ?? '';
    return { name, installed: installed.includes(name), usedByProject: used.includes(name), about: clip(about, 200) };
  });
};
const readPluginReadme = (where, name) => {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(String(name))) throw new Error('not a plugin name');
  const text = readText(path.join(where.plugins, String(name), 'README.md'));
  if (text === null) throw new Error(`no README for ${name} in glistplugins`);
  return clip(text, 30000);
};

const projectInfo = (where) => {
  const cmake = projectCmake(where.project);
  const appName = /^\s*set\s*\(\s*APP_NAME\s+([A-Za-z0-9_.+-]+)\s*\)/m.exec(cmake.replace(/#[^\n]*/g, ''))?.[1] ?? null;
  let assets = [];
  try { assets = fs.readdirSync(path.join(where.project, 'assets'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(); } catch { /* none */ }
  return {
    project: where.project,
    isGlistProject: Boolean(appName),
    appName,
    engine: where.engine,
    engineFound: Boolean(where.engine && fs.existsSync(path.join(where.engine, 'engine'))),
    plugins: pluginsInCmake(cmake),
    sources: walk(path.join(where.project, 'src'), (name) => /\.(h|hpp|cpp|c)$/.test(name)).map((file) => slash(path.relative(where.project, file))),
    assetFolders: assets,
    builds: ['Release', 'Debug', 'Profile', 'Web'].filter((type) => fs.existsSync(path.join(where.project, '_build', type, 'CMakeCache.txt'))),
  };
};

// What Glist Studio's editor shows now, as it writes it while an agent runs:
// the file in front, the cursor, what is selected, and the files open in tabs.
const editorContext = (where) => {
  let said = null;
  try { said = JSON.parse(fs.readFileSync(where.editor, 'utf8')); } catch { /* Not said yet. */ }
  if (!said || typeof said !== 'object') return { file: null, openFiles: [], note: 'Glist Studio has not said what its editor shows.' };
  // When it was said is Glist Studio's own business.
  const shown = { ...said };
  delete shown.at;
  return shown;
};

// Where a compiler, the linker or CMake says something is wrong.
const diagnostics = (output) => {
  const found = [];
  const seen = new Set();
  for (const line of output.split('\n')) {
    const clean = line.replace(/\x1b\[[0-9;]*m/g, '');
    const compiler = /^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning):\s*(.*)$/.exec(clean);
    const cmake = /^CMake (Error|Warning).*? at (.+?):(\d+)/.exec(clean);
    const linker = /(undefined reference to|Undefined symbols for architecture|ld: |duplicate symbol)(.*)$/.exec(clean);
    let entry = null;
    if (compiler) entry = { file: compiler[1], line: Number(compiler[2]), column: compiler[3] ? Number(compiler[3]) : undefined, severity: compiler[4] === 'warning' ? 'warning' : 'error', message: compiler[5] };
    else if (cmake) entry = { file: cmake[2], line: Number(cmake[3]), severity: cmake[1].toLowerCase(), message: 'CMake: see the output' };
    else if (linker && !/warning/i.test(clean)) entry = { severity: 'error', message: clean.trim() };
    if (!entry) continue;
    const key = `${entry.file}:${entry.line}:${entry.message}`;
    if (!seen.has(key)) { seen.add(key); found.push(entry); }
  }
  return found;
};

const runCommand = (file, args, cwd) => new Promise((resolve) => {
  let output = '';
  const child = spawn(file, args, { cwd, env: { ...process.env, CLICOLOR_FORCE: '0' }, windowsHide: true });
  const keep = (chunk) => { output = (output + chunk.toString()).slice(-400000); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  const timer = setTimeout(() => child.kill(), 30 * 60 * 1000);
  child.once('error', (error) => { clearTimeout(timer); resolve({ code: -1, output: `${output}\n${error.message}` }); });
  child.once('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, output }); });
});

// Configured if it never was, then built, as Glist Studio's Build does, into the same folder.
const buildProject = async (where, type) => {
  const buildType = type === 'Debug' ? 'Debug' : 'Release';
  if (!fs.existsSync(path.join(where.project, 'CMakeLists.txt'))) throw new Error(`${where.project} has no CMakeLists.txt`);
  const folder = path.join(where.project, '_build', buildType);
  let output = '';
  if (!fs.existsSync(path.join(folder, 'CMakeCache.txt'))) {
    const args = ['-S', where.project, '-B', folder, `-DCMAKE_BUILD_TYPE=${buildType}`, '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON', ...(where.generator ? ['-G', where.generator] : [])];
    const configured = await runCommand(where.cmake, args, where.project);
    output += configured.output;
    if (configured.code !== 0) return { success: false, step: 'configure', diagnostics: diagnostics(output).slice(0, 50), tail: output.split('\n').slice(-60).join('\n') };
  }
  const built = await runCommand(where.cmake, ['--build', folder, '--parallel', String(Math.max(1, require('node:os').availableParallelism?.() ?? 4))], where.project);
  output += built.output;
  return { success: built.code === 0, step: 'build', folder, diagnostics: diagnostics(output).slice(0, 50), tail: built.code === 0 ? '' : output.split('\n').slice(-60).join('\n') };
};

const guide = `# Writing a Glist Engine app

Glist Engine is a C++17 game and graphics engine. These notes say how an app is laid out; the tools say the rest: search_engine_api and read_engine_class for what the engine offers, read_engine_sample for working examples, build_project to check your code.

## Layout
- The workspace holds GlistEngine/ (the engine), glistplugins/ (plugins) and myglistapps/<App>/ (apps). An app's CMakeLists.txt reaches the engine at ../../GlistEngine, so an app stays at that depth.
- src/main.cpp starts the engine: gStartEngine(new gApp(argc, argv), "Title", G_WINDOWMODE_APP, width, height).
- src/gApp.cpp (a gBaseApp) makes the first canvas in setup(): appmanager->setCurrentCanvas(new gCanvas(this)).
- src/gCanvas.cpp (a gBaseCanvas) is the screen: setup() once, then update() and draw() every frame, and input callbacks: keyPressed(int key), keyReleased, charPressed(unsigned int codepoint), mouseMoved(int x, int y), mouseDragged(x, y, button), mousePressed(x, y, button), mouseReleased, mouseScrolled(x, y), windowResized(w, h). Another screen is another gBaseCanvas, switched to with appmanager->setCurrentCanvas.
- New .cpp files under src/ must be in the source list of CMakeLists.txt; Glist Studio adds them when they are made there.

## Drawing (2D)
- Coordinates are pixels from the top left. getWidth() and getHeight() give the canvas size.
- setColor(r, g, b, a) sets the color for what is drawn next (0 to 255); set it back to 255, 255, 255 before drawing images untinted.
- gDrawLine, gDrawRectangle(x, y, w, h, isFilled), gDrawCircle(x, y, radius, isFilled), gDrawTriangle, gDrawArc and gDrawRoundedRectangle draw shapes.
- gImage: loadImage("name.png") in setup, draw(x, y) or draw(x, y, w, h) in draw; drawSub draws part of it, for sprite sheets. gSpriteAnimation plays a frame per image file.
- gFont: loadFont("FreeSans.ttf", size) in setup, drawText("text", x, y) in draw.

## Assets
- Each kind has a folder in the app's assets/, and load functions take a path from it: assets/images (gImage::loadImage), assets/fonts (gFont::loadFont), assets/sounds (gSound::loadSound), assets/models (gModel::loadModel), assets/shaders, assets/databases (gDatabase, gLocalization).
- Load in setup(), never in draw(): loading every frame is slow.

## 3D
- gCamera, gLight, gModel, gMesh and the primitives (gBox, gSphere, gPlane, gCylinder, gCone) with gMaterial. Read a sample such as gisLight or gisSkinnedMesh for a working scene.

## Plugins
- Plugins live in glistplugins/<name> and an app uses one by naming it in CMakeLists.txt: set(PLUGINS gipImGui gipBulletPhysics). list_plugins says which are installed; Glist Studio's Plugins view installs others from GlistPlugins.

## Style, as the engine is written
- Tabs for indentation; braces on the same line; if( and for( without a space before the parenthesis.
- Class names start with g (gCanvas, gImage); member variables are lowercase words run together (framecounter), with no prefix or underscore.
- Headers use include guards named after their path, as the templates do.

## Building
- build_project builds as Glist Studio's Build does, into _build/Release (or _build/Debug), and answers with each error's file and line. Build after a change and fix what it says before going on.
`;

const tools = [
  { name: 'glist_guide', description: 'How a Glist Engine app is laid out and written: its files, the canvas lifecycle, drawing, assets, plugins and the engine\'s code style. Read it before writing Glist code.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'search_engine_api',
    description: 'Searches Glist Engine\'s headers for classes and functions by name (or words in their documentation), with each one\'s signature, file, line and doc comment. Use it to find how to do something with the engine instead of guessing names.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'A name or part of one, such as drawSub, gFont or loadSound' }, limit: { type: 'number', description: 'At most this many, 30 when not given' } }, required: ['query'] },
  },
  { name: 'read_engine_class', description: 'A Glist Engine class as its header declares it, with its documentation: every function it has, exactly.', inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'The class, such as gImage or gSpriteAnimation' } }, required: ['name'] } },
  { name: 'list_engine_samples', description: 'The engine\'s sample apps, by name, each a small working example of a feature.', inputSchema: { type: 'object', properties: {} } },
  { name: 'read_engine_sample', description: 'A sample app\'s source files and assets, to see working code for a feature.', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
  { name: 'list_plugins', description: 'The plugins installed in glistplugins and those the project names in its CMakeLists.txt, each with what its README says it is.', inputSchema: { type: 'object', properties: {} } },
  { name: 'read_plugin_readme', description: 'A plugin\'s README, which says how to use it.', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
  {
    name: 'editor_context',
    description: 'What the person is looking at in Glist Studio right now: the file in front in its editor, the line and column of the cursor, the lines selected and their text, and the files open in tabs. Call it when they speak of "this file", "this function", "the selected code", "here" or the like, rather than asking which they mean.',
    inputSchema: { type: 'object', properties: {} },
  },
  { name: 'project_info', description: 'The open project: its folder, app name, the engine it builds with, the plugins it uses, its source files, asset folders and builds made so far.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'build_project',
    description: 'Builds the project as Glist Studio\'s Build does, into _build/Release (or Debug), configuring it first if it never was, and answers with whether it built and each error\'s file, line and message. Can take minutes the first time, when the engine is built too.',
    inputSchema: { type: 'object', properties: { type: { type: 'string', enum: ['Release', 'Debug'] } } },
  },
];

const handlers = {
  glist_guide: () => guide,
  search_engine_api: (args, where) => searchApi(engineOf(where), args.query, args.limit),
  read_engine_class: (args, where) => readClass(engineOf(where), args.name),
  list_engine_samples: (_args, where) => samples(engineOf(where)),
  read_engine_sample: (args, where) => readSample(engineOf(where), args.name),
  list_plugins: (_args, where) => listPlugins(where),
  read_plugin_readme: (args, where) => readPluginReadme(where, args.name),
  editor_context: (_args, where) => editorContext(where),
  project_info: (_args, where) => projectInfo(where),
  build_project: (args, where) => buildProject(where, args.type),
};
// The editor's tool only where Glist Studio says what its editor shows.
const toolsFor = (where) => tools.filter((tool) => tool.name !== 'editor_context' || where.editor);
const engineOf = (where) => {
  if (!where.engine || !fs.existsSync(path.join(where.engine, 'engine'))) throw new Error('Glist Engine was not found: set GLIST_ENGINE, or start from a project in a Glist workspace');
  return where.engine;
};

// One JSON-RPC message: the answer to send, or null for a notification.
const answer = async (message, where) => {
  const reply = (result) => ({ jsonrpc: '2.0', id: message.id, result });
  const failure = (code, text) => ({ jsonrpc: '2.0', id: message.id ?? null, error: { code, message: text } });
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return failure(-32600, 'Invalid request');
  const isNotification = message.id === undefined;
  switch (message.method) {
    case 'initialize': {
      const asked = message.params?.protocolVersion;
      return reply({
        protocolVersion: protocolVersions.includes(asked) ? asked : protocolVersions[0],
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'glist', title: 'Glist Engine', version },
        instructions: `Glist Engine's tools: read glist_guide before writing Glist code, look names up with search_engine_api and read_engine_class rather than guessing them, and build with build_project after changing code.${where.editor ? ' When the person speaks of "this" or of what is selected, editor_context says what their editor shows.' : ''}`,
      });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: toolsFor(where) });
    case 'tools/call': {
      const handler = toolsFor(where).some((tool) => tool.name === message.params?.name) ? handlers[message.params.name] : undefined;
      if (!handler) return failure(-32602, `Unknown tool: ${message.params?.name}`);
      try {
        const result = await handler(message.params?.arguments ?? {}, where);
        return reply({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }] });
      } catch (error) {
        return reply({ content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true });
      }
    }
    case 'resources/list': return reply({ resources: [{ uri: 'glist://guide', name: 'glist-guide', title: 'Writing a Glist Engine app', mimeType: 'text/markdown' }] });
    case 'resources/read':
      if (message.params?.uri !== 'glist://guide') return failure(-32602, 'Unknown resource');
      return reply({ contents: [{ uri: 'glist://guide', mimeType: 'text/markdown', text: guide }] });
    default:
      return isNotification ? null : failure(-32601, `Method not found: ${message.method}`);
  }
};

const serve = () => {
  const where = places();
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const send = (message) => { process.stdout.write(`${JSON.stringify(message)}\n`); };
  input.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
    void answer(message, where).then((reply) => { if (reply && message.id !== undefined) send(reply); });
  });
};

if (require.main === module) serve();

module.exports = { answer, declarations, diagnostics, guide, places, pluginsInCmake, searchApi, readClass, tools };
