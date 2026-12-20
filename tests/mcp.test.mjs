import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { agentToolChange, editorContextFile, installServer, staleEditorContexts } from '../src/agent-tools.ts';
import { editorContext, selectionLimit } from '../src/editor-context.ts';

// Glist Engine's tools for agents: the MCP server spoken to over stdio as an
// agent does, against a workspace made here (an engine's headers and a
// sample, a plugin, a project, and a stand-in CMake), and how each agent is
// told of it. Run with jiti.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = mkdtempSync(path.join(tmpdir(), 'gs-mcp-test-'));
const write = (file, text) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
const glist = path.join(root, 'glist');
const engine = path.join(glist, 'GlistEngine');
const project = path.join(glist, 'myglistapps', 'Game');

write(path.join(engine, 'engine', 'graphics', 'gImage.h'), [
  '#ifndef GIMAGE_H_', '#define GIMAGE_H_', '#include "gTexture.h"', '',
  '/** gImage loads and draws pictures.', ' */',
  'class gImage : public gTexture {', 'public:', '\tgImage();',
  '\t/**', '\t * Loads an image from assets/images.', '\t *', '\t * @param imagePath The path from assets/images', '\t */',
  '\tunsigned int loadImage(const std::string& imagePath);',
  '\tvoid draw(int x, int y);', 'private:', '\tint width;', '};', '', 'class gForward;', '#endif', '',
].join('\n'));
write(path.join(engine, 'engine', 'core', 'gRenderer.h'), '#pragma once\n// Draws a circle, filled or not.\nvoid gDrawCircle(float xCenter, float yCenter, float radius, bool isFilled = false);\n');
write(path.join(engine, 'samples', 'gisImage', 'src', 'gCanvas.cpp'), '#include "gCanvas.h"\nvoid gCanvas::setup() { logo.loadImage("logo.png"); }\n');
write(path.join(engine, 'samples', 'gisImage', 'assets', 'images', 'logo.png'), 'png');
write(path.join(glist, 'glistplugins', 'gipTest', 'CMakeLists.txt'), '');
write(path.join(glist, 'glistplugins', 'gipTest', 'README.md'), '# gipTest\n\nTests things for Glist.\n');
write(path.join(project, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.10.2)\nset(APP_NAME Game)\nset(PLUGINS gipTest gipMissing)\nproject(${APP_NAME})\n');
write(path.join(project, 'src', 'gCanvas.cpp'), 'void f() { foo(); }\n');
write(path.join(project, 'assets', 'images', 'hero.png'), 'png');
// CMake that configures and then fails the build as a compiler would.
const cmake = path.join(root, 'cmake');
write(cmake, '#!/bin/sh\ncase "$1" in\n  --build) echo "/g/Game/src/gCanvas.cpp:1:12: error: use of undeclared identifier \'foo\'"; echo "make: *** [all] Error 2" >&2; exit 2;;\n  *) mkdir -p "$4"; touch "$4/CMakeCache.txt"; echo "-- Configuring done";;\nesac\n');
chmodSync(cmake, 0o755);

const server = spawn(process.execPath, [path.join(repo, 'mcp', 'glist-mcp.js')], {
  env: { ...process.env, GLIST_PROJECT: project, GLIST_ENGINE: engine, GLIST_PLUGINS: path.join(glist, 'glistplugins'), GLIST_CMAKE: cmake },
  stdio: ['pipe', 'pipe', 'inherit'],
});
const replies = new Map();
const waiting = new Map();
readline.createInterface({ input: server.stdout }).on('line', (line) => {
  const message = JSON.parse(line);
  const resolve = waiting.get(message.id);
  if (resolve) { waiting.delete(message.id); resolve(message); } else replies.set(message.id, message);
});
let nextId = 1;
const send = (method, params, id = nextId++) => new Promise((resolve) => {
  waiting.set(id, resolve);
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`);
});
const call = async (name, args = {}) => {
  const reply = await send('tools/call', { name, arguments: args });
  const text = reply.result.content[0].text;
  return { error: Boolean(reply.result.isError), text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};

try {
  const hello = await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(hello.result.protocolVersion, '2025-06-18', 'the client\'s version, which it knows');
  assert.equal(hello.result.serverInfo.name, 'glist');
  assert.ok(hello.result.capabilities.tools);
  assert.equal((await send('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25', 'its own newest otherwise');
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

  const { tools } = (await send('tools/list')).result;
  assert.deepEqual(tools.map((tool) => tool.name), [
    'glist_guide', 'search_engine_api', 'read_engine_class', 'list_engine_samples', 'read_engine_sample', 'list_plugins',
    'read_plugin_readme', 'project_info', 'build_project',
  ]);
  assert.ok(tools.every((tool) => tool.description && tool.inputSchema?.type === 'object'));

  assert.match((await call('glist_guide')).text, /gCanvas[\s\S]*setup\(\)[\s\S]*assets\/images/);

  // The engine's API, from its headers, with their comments.
  const found = (await call('search_engine_api', { query: 'loadimage' })).json;
  assert.deepEqual([found[0].name, found[0].class, found[0].file, found[0].line], ['loadImage', 'gImage', 'engine/graphics/gImage.h', 15]);
  assert.match(found[0].doc, /Loads an image from assets\/images\.\n\n@param imagePath/);
  assert.equal((await call('search_engine_api', { query: 'gImage' })).json[0].kind, 'class', 'a class first');
  const circle = (await call('search_engine_api', { query: 'gDrawCircle' })).json[0];
  assert.deepEqual([circle.kind, circle.class, circle.doc], ['function', undefined, 'Draws a circle, filled or not.']);
  assert.equal((await call('search_engine_api', { query: '' })).error, true);
  const image = (await call('read_engine_class', { name: 'gimage' })).json;
  assert.equal(image.file, 'engine/graphics/gImage.h');
  assert.ok(image.text.startsWith('/** gImage loads and draws pictures.') && image.text.trimEnd().endsWith('};'), image.text);
  assert.match(image.text, /void draw\(int x, int y\);/);
  assert.match((await call('read_engine_class', { name: 'gForward' })).text, /no class gForward/, 'a forward declaration is no class');

  assert.deepEqual((await call('list_engine_samples')).json, ['gisImage']);
  const sample = (await call('read_engine_sample', { name: 'gisImage' })).json;
  assert.deepEqual(sample.assets, ['assets/images/logo.png']);
  assert.match(sample.files[0].text, /loadImage\("logo\.png"\)/);
  assert.equal((await call('read_engine_sample', { name: '../../etc' })).error, true);

  assert.deepEqual((await call('list_plugins')).json, [
    { name: 'gipTest', installed: true, usedByProject: true, about: 'Tests things for Glist.' },
    { name: 'gipMissing', installed: false, usedByProject: true, about: '' },
  ]);
  assert.match((await call('read_plugin_readme', { name: 'gipTest' })).text, /^# gipTest/);
  assert.equal((await call('read_plugin_readme', { name: '../gipTest' })).error, true);

  const info = (await call('project_info')).json;
  assert.deepEqual([info.appName, info.engineFound, info.plugins, info.sources, info.assetFolders, info.builds],
    ['Game', true, ['gipTest', 'gipMissing'], ['src/gCanvas.cpp'], ['images'], []]);

  // Built as Glist Studio builds: configured once, then the compiler's errors by file and line.
  if (process.platform !== 'win32') {
    const built = (await call('build_project')).json;
    assert.equal(built.success, false);
    assert.deepEqual(built.diagnostics, [{ file: '/g/Game/src/gCanvas.cpp', line: 1, column: 12, severity: 'error', message: "use of undeclared identifier 'foo'" }]);
    assert.match(built.tail, /Error 2/);
    assert.deepEqual((await call('project_info')).json.builds, ['Release'], 'configured into _build/Release');
  }

  const unknown = await send('tools/call', { name: 'nope' });
  assert.equal(unknown.error.code, -32602);
  assert.equal((await send('no/such')).error.code, -32601);
  assert.equal((await send('ping')).result && true, true);
  server.stdin.write('this is not json\n');
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.equal(replies.get(null)?.error.code, -32700);
} finally {
  server.kill();
}

// How each agent is told of the server.
{
  const home = path.join(root, 'studio');
  const shipped = path.join(repo, 'mcp', 'glist-mcp.js');
  const kept = await installServer(shipped, home);
  assert.equal(kept, path.join(home, 'mcp', 'glist-mcp.js'));
  assert.equal(readFileSync(kept, 'utf8'), readFileSync(shipped, 'utf8'));
  assert.equal(await installServer(path.join(root, 'gone.js'), home), kept, 'the copy kept stays when the shipped one is gone');
  const toolServer = { command: '/n/node', args: [kept], env: { GLIST_PROJECT: 'C:\\dev\\glist\\myglistapps\\Game', GLIST_ENGINE: '/g/GlistEngine' } };

  const claude = agentToolChange('claude', toolServer, home);
  assert.deepEqual(claude.args, ['--mcp-config', path.join(home, 'mcp', 'claude-servers.json')]);
  assert.deepEqual(JSON.parse(claude.file.text), { mcpServers: { glist: { command: '/n/node', args: [kept], env: toolServer.env } } });

  const codex = agentToolChange('codex', toolServer, home);
  assert.deepEqual(codex.args, [
    '-c', 'mcp_servers.glist.command="/n/node"',
    '-c', `mcp_servers.glist.args=[${JSON.stringify(kept)}]`,
    '-c', 'mcp_servers.glist.env={ GLIST_PROJECT = "C:\\\\dev\\\\glist\\\\myglistapps\\\\Game", GLIST_ENGINE = "/g/GlistEngine" }',
  ]);
  assert.equal(codex.file, undefined, 'nothing of Codex\'s own written');

  // Gemini CLI's settings, its own other settings and servers kept.
  const gemini = agentToolChange('gemini', toolServer, home, '/g/agents/config/gemini', '{"theme":"Dracula","mcpServers":{"other":{"command":"x"}}}');
  assert.equal(gemini.file.path, path.join('/g/agents/config/gemini', '.gemini', 'settings.json'));
  assert.deepEqual(JSON.parse(gemini.file.text), { theme: 'Dracula', mcpServers: { other: { command: 'x' }, glist: { command: '/n/node', args: [kept], env: toolServer.env } } });
  assert.equal(agentToolChange('gemini', toolServer, home), null, 'a Gemini CLI of the computer\'s own is not touched');
  assert.equal(agentToolChange('antigravity', toolServer, home), null);
}

// What the editor shows: a tool only where Glist Studio says where it writes it, answering with what is there.
{
  const { answer, places } = createRequire(import.meta.url)('../mcp/glist-mcp.js');
  const home = path.join(root, 'studio');
  const file = editorContextFile(home, 4242);
  assert.equal(file, path.join(home, 'mcp', 'editor-4242.json'));
  const where = places({ GLIST_PROJECT: project, GLIST_ENGINE: engine, GLIST_EDITOR: file }, root);
  const ask = async (method, params) => (await answer({ jsonrpc: '2.0', id: 1, method, params }, where)).result;
  const shows = async () => JSON.parse((await ask('tools/call', { name: 'editor_context' })).content[0].text);
  assert.ok((await ask('tools/list')).tools.some((tool) => tool.name === 'editor_context'));
  assert.match((await ask('initialize', {})).instructions, /editor_context/);
  assert.deepEqual([(await shows()).file, (await shows()).openFiles], [null, []], 'nothing said yet');

  // As a window says it, made sound: what is no path, number or text is left out, a long selection cut.
  const canvas = path.join(project, 'src', 'gCanvas.cpp');
  const said = editorContext({
    file: canvas, line: 3, column: 7, openFiles: [canvas, 12, path.join(project, 'src', 'gCanvas.h')],
    selection: { startLine: 2, startColumn: 1, endLine: 3, endColumn: 7, text: 'void gCanvas::setup() {\n\tfoo' },
  }, 1000);
  assert.deepEqual(said, {
    at: 1000, file: canvas, line: 3, column: 7, openFiles: [canvas, path.join(project, 'src', 'gCanvas.h')],
    selection: { startLine: 2, startColumn: 1, endLine: 3, endColumn: 7, text: 'void gCanvas::setup() {\n\tfoo' },
  });
  assert.deepEqual(editorContext({ file: 7, line: 'x', selection: { text: 'a' } }, 1), { at: 1, file: null, openFiles: [] });
  assert.deepEqual(editorContext({ file: canvas, line: 1, column: 1, selection: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1, text: '' }, openFiles: [] }, 1),
    { at: 1, file: canvas, line: 1, column: 1, openFiles: [] }, 'nothing selected');
  const long = editorContext({ file: canvas, selection: { startLine: 1, startColumn: 1, endLine: 900, endColumn: 1, text: 'x'.repeat(selectionLimit + 5) }, openFiles: [] }, 1);
  assert.deepEqual([long.selection.text.length, long.selection.truncated], [selectionLimit, true]);

  // Written by Glist Studio, read by the tool, without when it was said.
  write(file, JSON.stringify(said));
  const { at, ...shown } = said;
  assert.deepEqual(await shows(), shown);
  write(file, '{ half of');
  assert.equal((await shows()).file, null, 'a file not whole is nothing said');

  // The files of backends that are gone are found, to remove; those running, and other files, stay.
  write(editorContextFile(home, 7), '{}');
  assert.deepEqual(await staleEditorContexts(home, (id) => id === 4242), [editorContextFile(home, 7)]);
  assert.deepEqual(await staleEditorContexts(path.join(root, 'none'), () => false), []);

  // Without it, as for any other client: no such tool, listed or called.
  const elsewhere = places({ GLIST_PROJECT: project, GLIST_ENGINE: engine }, root);
  const refused = await answer({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'editor_context' } }, elsewhere);
  assert.equal(refused.error.code, -32602);
  assert.doesNotMatch((await answer({ jsonrpc: '2.0', id: 3, method: 'initialize', params: {} }, elsewhere)).result.instructions, /editor_context/);
}

rmSync(root, { recursive: true, force: true });
console.log('MCP tests passed.');
