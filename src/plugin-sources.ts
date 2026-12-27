import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { languages, type Language, type Words } from './languages';

// Plugin sources a person adds to the Plugins view beside GlistPlugins: a user,
// a group or one project on a GitLab server, or an owner or repository on
// GitHub. Of a user's or group's projects only those named as Glist's plugins
// are, gip and then a name, are plugins; a project given by its own address is
// one whatever its name.
//
// A server that wants a sign-in is read with an access token, one for each
// server. Git's credential store keeps it, as it keeps passwords, under a name
// no real server can have: under the server's own, git could pick this
// read-only token for the person's pushes there. Git is handed it in the
// environment of the commands run here, never in an address, an argument or
// a repository's settings.

export interface Source {
  // https://server/path, as it is kept and shown.
  address: string;
  server: string;
  host: string;
  path: string;
  kind: 'github' | 'gitlab';
}

export interface SourcePlugin {
  // The folder it goes in, which is what CMakeLists.txt calls it.
  name: string;
  // Its path on the server: user/gipDtx.
  path: string;
  description: string;
  defaultBranch: string;
  // Its README's file name, when it has one.
  readme: string;
  source: Source;
}

export interface SourceContext {
  // Glist Studio's own folder.
  home(): string;
  environment(): NodeJS.ProcessEnv;
  language(): Language;
  // GitHub's API, or a test server.
  api?: string;
}

const validPath = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$/;
const validName = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const pluginName = /^gip[A-Za-z0-9_]/i;

// An address as people paste it, with or without https:// and what follows a
// project's path in the browser. Only https, so a token is never sent in the
// clear, but for a server on this computer.
export const parseSource = (text: string): Source | null => {
  const given = text.trim();
  let url: URL;
  const whole = /^[a-z][a-z0-9+.-]*:\/\//i.test(given);
  try { url = new URL(whole ? given : `https://${given}`); } catch { return null; }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password) return null;
  const parts = url.pathname.split('/-/')[0].replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  // Without https://, user/gipDtx would be taken for a server named user.
  if (!validPath.test(parts) || (!whole && !url.hostname.includes('.') && !local)) return null;
  const kind = url.hostname.toLowerCase() === 'github.com' ? 'github' : 'gitlab';
  const at = kind === 'github' ? parts.split('/').slice(0, 2).join('/') : parts;
  return { address: `${url.origin}/${at}`, server: url.origin, host: url.host, path: at, kind };
};

// A remote's host and path, whichever way it is written: https, ssh or git@host:path.
export const remoteParts = (address: string): { host: string; path: string } | null => {
  const found = /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/+(.+)$/i.exec(address.trim()) ?? /^(?:[^@/\s]+@)?([^/:\s]+\.[^/:\s]+):(?!\/\/)(.+)$/.exec(address.trim());
  return found ? { host: found[1].toLowerCase(), path: found[2].replace(/[\\/]+$/, '').replace(/\.git$/i, '') } : null;
};

const variable = (index: number): string => `GLIST_STUDIO_PLUGIN_TOKEN_${index}`;
const userName = 'glist-studio';

// The variables that have git answer a server's question for a password with
// the token in one of them, and with nothing else: the empty helper before it
// clears the person's own, which would otherwise be given the token to keep.
export const tokenEnvironment = (tokens: ReadonlyMap<string, string>, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const added: NodeJS.ProcessEnv = {};
  let count = Number(base.GIT_CONFIG_COUNT) || 0;
  const configure = (key: string, value: string): void => {
    added[`GIT_CONFIG_KEY_${count}`] = key;
    added[`GIT_CONFIG_VALUE_${count}`] = value;
    count += 1;
  };
  [...tokens].forEach(([server, token], index) => {
    added[variable(index)] = token;
    configure(`credential.${server}.helper`, '');
    configure(`credential.${server}.helper`, `!f() { if test "$1" = get; then printf 'username=${userName}\\npassword=%s\\n' "$${variable(index)}"; fi; }; f`);
  });
  return tokens.size > 0 ? { ...added, GIT_CONFIG_COUNT: String(count) } : added;
};

class SourceError extends Error {
  // The server wants a sign-in, or another one.
  constructor(message: string, readonly signIn = false) { super(message); }
}

export const createPluginSources = (context: SourceContext) => {
  const say = (key: keyof Words['pluginSources'], values: Record<string, string> = {}): string =>
    languages[context.language()].pluginSources[key].replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
  const githubApi = context.api ?? 'https://api.github.com';
  const file = (): string => path.join(context.home(), 'plugin-sources.json');

  const sources = async (): Promise<Source[]> => {
    try {
      const kept = JSON.parse(await fs.readFile(file(), 'utf8')) as unknown;
      return (Array.isArray(kept) ? kept : []).map((entry) => (typeof entry === 'string' ? parseSource(entry) : null)).filter((entry): entry is Source => entry !== null);
    } catch { return []; }
  };
  const keep = async (list: Source[]): Promise<void> => {
    await fs.mkdir(context.home(), { recursive: true });
    await fs.writeFile(file(), `${JSON.stringify(list.map((source) => source.address), null, 2)}\n`, 'utf8');
  };

  // Git's credential store, asked without ever showing a window or a prompt.
  const credential = (action: 'fill' | 'approve' | 'reject', source: Source, token = ''): Promise<string> => new Promise((resolve) => {
    const child = spawn('git', ['credential', action], {
      windowsHide: true, timeout: 20_000, stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...context.environment(), GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GCM_INTERACTIVE: 'never', GCM_PROVIDER: 'generic', GCM_ALLOW_WINDOWSAUTH: '0', LC_ALL: 'C' },
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    child.once('error', () => resolve(''));
    child.once('close', (code) => resolve(code === 0 ? output : ''));
    child.stdin.on('error', () => undefined);
    // .invalid is kept free for names that are never real (RFC 2606).
    child.stdin.end(`protocol=https\nhost=${source.host.replace(':', '-')}.glist-studio.invalid\nusername=${userName}\n${token ? `password=${token}\n` : ''}\n`);
  });

  // Each server's token, once asked for; none is remembered too.
  const tokens = new Map<string, string>();
  const asked = new Map<string, Promise<void>>();
  const tokenOf = async (source: Source): Promise<string> => {
    if (source.kind !== 'gitlab') return '';
    const asking = asked.get(source.server) ?? credential('fill', source).then((answer) => {
      const token = /^password=(.+)$/m.exec(answer)?.[1].trim();
      if (token) tokens.set(source.server, token);
    });
    asked.set(source.server, asking);
    await asking;
    return tokens.get(source.server) ?? '';
  };

  const ask = async (address: string, source: Source, token: string, accept = 'application/json'): Promise<Response | null> => {
    let response: Response;
    try {
      // Authorization is dropped when a server sends the question on to another one.
      response = await fetch(address, {
        headers: { Accept: accept, 'User-Agent': 'Glist Studio', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: unknown; message?: unknown } }).cause;
      throw new SourceError(say('unreachable', { server: source.host, reason: String(cause?.code ?? cause?.message ?? (error as Error).message) }));
    }
    if (response.status === 404) return null;
    if (response.status === 401) throw new SourceError(say(token ? 'tokenRefused' : 'signIn', { server: source.host }), true);
    if (response.status === 403 && source.kind === 'gitlab') throw new SourceError(say(token ? 'tokenScope' : 'signIn', { server: source.host }), true);
    if (!response.ok) throw new SourceError(say('answered', { server: source.host, status: String(response.status) }));
    return response;
  };
  const json = async <T>(response: Response, source: Source): Promise<T> => {
    try { return await response.json() as T; } catch { throw new SourceError(say('notGitLab', { server: source.host })); }
  };

  interface GitLabProject { name?: unknown; path?: unknown; path_with_namespace?: unknown; description?: unknown; default_branch?: unknown; readme_url?: unknown; archived?: unknown }
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const branch = (value: unknown): string => (/^[\w][\w./+-]*$/.test(text(value)) ? text(value) : '');

  // GitLab makes a new project's address of its name in lower case: gipDtx is
  // at user/gipdtx. The folder has the name's case, as CMakeLists.txt needs it.
  const fromGitLab = (source: Source, project: GitLabProject): SourcePlugin | null => {
    const at = text(project.path_with_namespace);
    const last = text(project.path);
    const name = text(project.name).toLowerCase() === last.toLowerCase() ? text(project.name) : last;
    const main = branch(project.default_branch);
    // One without a branch has nothing in it yet.
    if (!validPath.test(at) || !validName.test(name) || !main || project.archived === true) return null;
    let readme = '';
    try { readme = decodeURIComponent(text(project.readme_url).split(`/-/blob/${main}/`)[1] ?? ''); } catch { /* Not an address: as if it had none. */ }
    return { name, path: at, description: text(project.description), defaultBranch: main, readme, source };
  };

  const readGitLab = async (source: Source, token: string): Promise<SourcePlugin[]> => {
    const at = encodeURIComponent(source.path);
    const from = `${source.server}/api/v4`;
    if (source.path.includes('/')) {
      const response = await ask(`${from}/projects/${at}`, source, token);
      if (response) return [fromGitLab(source, await json<GitLabProject>(response, source))].filter((entry): entry is SourcePlugin => entry !== null);
    }
    // A user's own projects, or a group's and those of the groups in it.
    const lists = [...(source.path.includes('/') ? [] : [`users/${at}/projects?`]), `groups/${at}/projects?include_subgroups=true&with_shared=false&`];
    for (const list of lists) {
      const found: SourcePlugin[] = [];
      for (let page = 1; page <= 10; page += 1) {
        const response = await ask(`${from}/${list}archived=false&search=gip&per_page=100&page=${page}`, source, token);
        if (!response) break;
        const batch = await json<GitLabProject[]>(response, source);
        if (!Array.isArray(batch)) throw new SourceError(say('notGitLab', { server: source.host }));
        batch.forEach((project) => {
          const plugin = fromGitLab(source, project);
          if (plugin && pluginName.test(plugin.name)) found.push(plugin);
        });
        if (batch.length < 100) return found;
      }
      if (found.length > 0) return found;
    }
    throw new SourceError(say(token ? 'notFoundSignedIn' : 'notFound', { source: source.path, server: source.host }), !token);
  };

  interface GitHubProject { name?: unknown; full_name?: unknown; description?: unknown; default_branch?: unknown; archived?: unknown }
  const readGitHub = async (source: Source): Promise<SourcePlugin[]> => {
    const one = source.path.includes('/');
    const projects: GitHubProject[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const response = await ask(`${githubApi}/${one ? `repos/${source.path}` : `users/${source.path}/repos?per_page=100&page=${page}`}`, source, '', 'application/vnd.github+json');
      if (!response) throw new SourceError(say('notFoundGitHub', { source: source.path }));
      const batch = await json<GitHubProject | GitHubProject[]>(response, source);
      projects.push(...(Array.isArray(batch) ? batch : [batch]));
      if (!Array.isArray(batch) || batch.length < 100) break;
    }
    return projects.map((project): SourcePlugin => ({
      name: text(project.name), path: text(project.full_name), description: text(project.description), defaultBranch: branch(project.default_branch), readme: '', source,
    })).filter((plugin, index) => validName.test(plugin.name) && validPath.test(plugin.path) && plugin.defaultBranch
      && projects[index].archived !== true && (one || pluginName.test(plugin.name)));
  };

  const read = (source: Source, token: string): Promise<SourcePlugin[]> => (source.kind === 'github' ? readGitHub(source) : readGitLab(source, token));

  // What each source lists, asked for at most every six hours, and again after
  // a minute when it could not be read.
  const known = new Map<string, { at: number; plugins: SourcePlugin[]; error?: string }>();
  const listOne = async (source: Source, refresh: boolean): Promise<{ plugins: SourcePlugin[]; error?: string }> => {
    const token = await tokenOf(source);
    const last = known.get(source.address);
    if (last && !refresh && Date.now() - last.at < (last.error ? 60_000 : 6 * 60 * 60 * 1000)) return last;
    const next = await read(source, token).then((plugins) => ({ at: Date.now(), plugins }), (error: Error) => ({ at: Date.now(), plugins: last?.plugins ?? [], error: error.message }));
    known.set(source.address, next);
    return next;
  };
  const list = async (refresh = false): Promise<Array<{ source: Source; plugins: SourcePlugin[]; error?: string }>> =>
    Promise.all((await sources()).map(async (source) => ({ source, ...await listOne(source, refresh) })));

  // What git runs in to install and update plugins: the studio's own, and the tokens asked for so far.
  const environment = (): NodeJS.ProcessEnv => {
    const base = context.environment();
    return { ...base, ...tokenEnvironment(tokens, base) };
  };

  // Whether git can read a plugin with a token, which takes a right of its own.
  const canClone = (plugin: SourcePlugin, token: string): Promise<boolean> => new Promise((resolve) => {
    const base = context.environment();
    const child = spawn('git', ['ls-remote', '--quiet', `${plugin.source.server}/${plugin.path}.git`, 'HEAD'], {
      windowsHide: true, timeout: 30_000, stdio: 'ignore',
      env: { ...base, ...tokenEnvironment(token ? new Map([[plugin.source.server, token]]) : new Map(), base), GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GCM_INTERACTIVE: 'never' },
    });
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });

  // Adds a source once it was read, with the token when one is given; adding
  // one again changes its token.
  const add = async (address: unknown, given: unknown): Promise<GlistPluginSourceResult> => {
    const source = typeof address === 'string' ? parseSource(address) : null;
    if (!source) return { success: false, message: say('badAddress') };
    const typed = typeof given === 'string' ? given.trim() : '';
    if (typed && !/^[\x21-\x7e]{8,1024}$/.test(typed)) return { success: false, message: say('badToken') };
    if (typed && source.kind === 'github') return { success: false, message: say('githubToken') };
    const before = await tokenOf(source);
    const token = typed || before;
    const tokenPage = source.kind === 'gitlab' ? { tokenPage: `${source.server}/-/user_settings/personal_access_tokens?name=Glist+Studio&scopes=read_api,read_repository` } : {};
    let plugins: SourcePlugin[];
    try {
      plugins = await read(source, token);
    } catch (error) {
      return { success: false, message: (error as Error).message, ...(error instanceof SourceError && error.signIn ? tokenPage : {}) };
    }
    if (plugins.length === 0) return { success: false, message: say(token || source.kind === 'github' ? 'noPlugins' : 'noPluginsSignIn', { source: source.path }), ...(token ? {} : tokenPage) };
    if (!(await canClone(plugins[0], token))) {
      return { success: false, message: say(token ? 'tokenRepository' : 'cannotClone', { name: plugins[0].name }), ...tokenPage };
    }
    let kept = true;
    if (typed) {
      tokens.set(source.server, typed);
      // Some stores leave one they have as it is, so the old one goes first.
      if (before && before !== typed) await credential('reject', source, before);
      await credential('approve', source, typed);
      kept = (await credential('fill', source)).includes(`password=${typed}\n`);
      // The server's other sources are read with it from now on.
      [...known.keys()].forEach((key) => { if (parseSource(key)?.server === source.server) known.delete(key); });
    }
    known.set(source.address, { at: Date.now(), plugins });
    const same = (other: Source): boolean => other.address.toLowerCase() === source.address.toLowerCase();
    const list = await sources();
    if (!list.some(same)) await keep([...list, source]);
    return { success: true, message: kept ? '' : say('tokenNotKept'), count: plugins.length };
  };

  // Takes a source out, and its server's token with the last one there.
  // Plugins installed from it stay.
  const remove = async (address: unknown): Promise<void> => {
    const list = await sources();
    const gone = list.find((source) => source.address === address);
    if (!gone) return;
    const left = list.filter((source) => source !== gone);
    await keep(left);
    known.delete(gone.address);
    if (left.some((source) => source.server === gone.server)) return;
    const token = await tokenOf(gone);
    if (token) await credential('reject', gone, token);
    tokens.delete(gone.server);
  };

  const describe = async (): Promise<GlistPluginSource[]> => (await list()).map(({ source, plugins, error }) => ({
    address: source.address, plugins: plugins.length, token: tokens.has(source.server), ...(error ? { error } : {}),
  }));

  // A GitLab plugin's README as text, and the page its links lead to.
  const readme = async (plugin: SourcePlugin): Promise<GlistPluginReadme> => {
    const page = `${plugin.source.server}/${plugin.path}/-/blob/${plugin.defaultBranch}/`;
    if (!plugin.readme) return { text: '', page };
    const response = await ask(`${plugin.source.server}/api/v4/projects/${encodeURIComponent(plugin.path)}/repository/files/${encodeURIComponent(plugin.readme)}/raw?ref=${encodeURIComponent(plugin.defaultBranch)}`,
      plugin.source, await tokenOf(plugin.source), 'text/plain');
    return { text: response ? await response.text() : '', page };
  };

  return { list, sources, add, remove, describe, readme, environment };
};
