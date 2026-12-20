import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';

// Glist Engine's tools for the agents the Agent tab runs: the MCP server in
// mcp/glist-mcp.js, which reads the engine's headers and samples, the
// plugins, the project, what the editor shows, and builds it. Each agent is told of it its own way,
// without touching the agent's own settings: Claude Code takes a file of
// servers on its command line, Codex takes its settings on its command line,
// and Gemini CLI reads them from its settings folder, which is Glist Studio's
// own only when Glist Studio installed it. Antigravity is told nothing.

export const serverName = 'glist';

export interface ToolServer {
  // Node, to run the server with.
  command: string;
  args: string[];
  env: Record<string, string>;
}

// Where the server is kept for agents and other clients: a copy in Glist
// Studio's folder, the same path whatever runs the studio (an AppImage's own
// files move with every start).
export const installServer = async (shipped: string, home: string): Promise<string | null> => {
  const kept = path.join(home, 'mcp', 'glist-mcp.js');
  const source = await fs.readFile(shipped, 'utf8').catch((): null => null);
  if (source === null) return existsSync(kept) ? kept : null;
  const current = await fs.readFile(kept, 'utf8').catch((): null => null);
  if (current !== source) {
    await fs.mkdir(path.dirname(kept), { recursive: true });
    await fs.writeFile(kept, source, 'utf8');
  }
  return kept;
};

// Where a window's backend writes what its editor shows, for the server's
// editor_context tool (editor-context.ts): a file of its own, named after its process.
export const editorContextFile = (home: string, id: number): string => path.join(home, 'mcp', `editor-${id}.json`);

// Those of backends that are gone, to remove.
export const staleEditorContexts = async (home: string, alive: (id: number) => boolean): Promise<string[]> => {
  const names = await fs.readdir(path.join(home, 'mcp')).catch((): string[] => []);
  return names.filter((name) => {
    const id = /^editor-(\d+)\.json$/.exec(name)?.[1];
    return id !== undefined && !alive(Number(id));
  }).map((name) => path.join(home, 'mcp', name));
};

const tomlString = (text: string): string => JSON.stringify(text);

export interface AgentToolChange {
  args: string[];
  // A file to write before the agent starts: its path and its text.
  file?: { path: string; text: string };
}

// What an agent's launch gains so that it has the server; null for an agent told nothing.
// settingsHome is Gemini CLI's own settings folder, when Glist Studio installed it.
export const agentToolChange = (
  agent: string, server: ToolServer, home: string, settingsHome?: string, geminiSettings?: string,
): AgentToolChange | null => {
  const entry = { command: server.command, args: server.args, env: server.env };
  if (agent === 'claude') {
    const file = path.join(home, 'mcp', 'claude-servers.json');
    return { args: ['--mcp-config', file], file: { path: file, text: `${JSON.stringify({ mcpServers: { [serverName]: entry } }, null, 2)}\n` } };
  }
  if (agent === 'codex') {
    const env = Object.entries(server.env).map(([name, value]) => `${name} = ${tomlString(value)}`).join(', ');
    return {
      args: [
        '-c', `mcp_servers.${serverName}.command=${tomlString(server.command)}`,
        '-c', `mcp_servers.${serverName}.args=[${server.args.map(tomlString).join(', ')}]`,
        '-c', `mcp_servers.${serverName}.env={ ${env} }`,
      ],
    };
  }
  if (agent === 'gemini' && settingsHome) {
    let settings: Record<string, unknown> = {};
    try { settings = JSON.parse(geminiSettings ?? '{}') as Record<string, unknown>; } catch { settings = {}; }
    const servers = settings.mcpServers && typeof settings.mcpServers === 'object' ? settings.mcpServers as Record<string, unknown> : {};
    const next = { ...settings, mcpServers: { ...servers, [serverName]: entry } };
    return { args: [], file: { path: path.join(settingsHome, '.gemini', 'settings.json'), text: `${JSON.stringify(next, null, 2)}\n` } };
  }
  return null;
};
