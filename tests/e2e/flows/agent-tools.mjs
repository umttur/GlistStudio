// Glist Engine's tools for an agent the Agent tab starts: Claude Code is given the MCP server
// through --mcp-config, told where the project is and where the studio writes what its editor
// shows; that follows the file in front, the cursor and the selection, and the server's
// editor_context tool answers with it; the agent ended, nothing of the editor is kept.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { e2e, glistApp, mod } from '../common.mjs';

const { answer, places } = createRequire(import.meta.url)('../../../mcp/glist-mcp.js');

await e2e({
  setup: (w) => {
    glistApp(w, 'AgentApp');
    // A stand-in for Claude Code where Settings installs it, which is looked in
    // first: the computer's own, if it has one, is never started.
    const installed = path.join(w.studio, 'agents', 'node_modules', '@anthropic-ai', 'claude-code');
    fs.mkdirSync(installed, { recursive: true });
    fs.writeFileSync(path.join(installed, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-code', bin: { claude: 'claude' } }));
    fs.writeFileSync(path.join(installed, 'claude'), '#!/bin/sh\necho "agent got: $*"\nexec sleep 600\n', { mode: 0o755 });
  },
  storage: { 'glist-studio-agents': '["claude"]' },
}, async (t) => {
  const { page } = t;
  const app = t.project('AgentApp');
  const source = path.join(app, 'src', 'gCanvas.cpp');
  const header = path.join(app, 'src', 'gCanvas.h');
  const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

  await t.openProject('AgentApp');
  await (await t.reveal(source)).dblclick();
  await page.locator('#editor-host .view-lines').first().waitFor();

  // The agent started: given the server, told of the project and of the file the editor is written to.
  await page.locator('#agent-tab').click();
  const given = await t.settle(() => json(path.join(t.w.studio, 'mcp', 'claude-servers.json'))?.mcpServers?.glist, (server) => Boolean(server?.env?.GLIST_EDITOR), 15000);
  t.check('the agent is given the server, the project and the editor\'s file',
    given?.env.GLIST_PROJECT === app && path.dirname(given.env.GLIST_EDITOR ?? '') === path.join(t.w.studio, 'mcp'), given);
  await t.eventually('started with it', async () => (await page.locator('#agent-terminal .xterm-rows').innerText()).replace(/\u00a0/g, ' '),
    (text) => text.includes('agent got: --mcp-config'), 15000);
  const shows = () => json(given.env.GLIST_EDITOR);
  await t.eventually('what the editor shows is there from the start', shows, (context) => context?.file === source && context.openFiles.includes(source));

  // The first two lines selected.
  await page.locator('#editor-host .view-lines').first().click();
  await page.keyboard.press(`${mod}+Home`);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await t.eventually('the selection follows, with its text', shows, (context) => context?.selection?.startLine === 1 && context.selection.endLine === 3
    && context.selection.text === '#include "gCanvas.h"\n\n' && context.line === 3);

  // As the agent hears it from the server.
  const heard = JSON.parse((await answer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'editor_context' } }, places(given.env, app))).result.content[0].text);
  t.check('editor_context answers with it', heard.file === source && heard.selection?.endLine === 3 && heard.openFiles.includes(source) && heard.at === undefined, heard);

  // Another file in front: nothing selected there, both open.
  await (await t.reveal(header)).dblclick();
  await t.eventually('another file in front', shows, (context) => context?.file === header && !context.selection
    && context.openFiles.includes(source) && context.openFiles.includes(header));

  // The agent ended: the file goes.
  await page.locator('#agent-tab').click();
  await page.locator('#agent-terminal .xterm-helper-textarea').focus();
  await page.keyboard.press('Control+C');
  await t.eventually('the agent ended, nothing of the editor is kept', () => fs.existsSync(given.env.GLIST_EDITOR), (there) => !there, 10000);
});
