import { existsSync, promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createCheckouts, githubForks, gitMessage, gitRunner } from './checkout-update';
import { pluginsInCmake, setPluginUsed } from './cmake';
import type { TellProgress } from './download-progress';
import { defaultProtection, matchesBranch } from './git-protection';
import { languages, type Language, type Words } from './languages';
import { createPluginSources, remoteParts, type SourcePlugin } from './plugin-sources';

// The Plugins view: the plugins GlistPlugins publishes, the ones installed in
// glistplugins beside the engine, installing one with git, and updating those
// whose remotes include where they are published, the way the engine is
// updated (checkout-update.ts). Sources a person adds are listed with them
// (plugin-sources.ts).

export interface PluginContext {
  // The folder with GlistEngine, glistplugins and myglistapps.
  workspace(): string;
  // The open project's CMakeLists.txt, or null.
  projectCmake(): string | null;
  environment(): NodeJS.ProcessEnv;
  // GitHub's API, or a test server; where GlistPlugins' repositories are cloned
  // from; and where their files are read from, raw.githubusercontent.com.
  api?: string;
  site?: string;
  raw?: string;
  language(): Language;
  // Glist Studio's own folder, where the sources added are kept.
  home(): string;
  // Tests list their own; see extraRepositories and hiddenPlugins.
  extras?: string[];
  hidden?: string[];
  // Whether a remote's branch is protected; by default main and master are.
  isProtected?(folder: string, remote: string, branch: string): Promise<boolean>;
  // The Git console, for the commands that change a plugin's copy.
  report?(entry: GlistGitConsoleEntry): void;
  // How far the download of a plugin is.
  download?(name: string): TellProgress;
}

const organization = 'GlistPlugins';

// Plugins published elsewhere, listed with GlistPlugins' own, as owner/name;
// GitHub describes them as it does the others.
const extraRepositories = ['aitial/OpenWhiz'];

// Plugins left out of the list: gipDebug only carries GDB for Eclipse, and the
// studio installs a debugger of its own.
const hiddenPlugins = ['gipDebug'];
const listFor = 6 * 60 * 60 * 1000;
// A README larger than this is not shown.
const readmeLimit = 2 * 1024 * 1024;

// owner: GlistPlugins, or the owner of one listed from elsewhere, as GitHub spells it.
// added: from a source on a server of its own, which its address and README come from.
interface Repository { name: string; description: string; url: string; defaultBranch: string; owner: string; extra: boolean; added?: SourcePlugin }

// A name as GitHub and a folder spell it, nothing that could pass for a path or an option.
const validName = (name: unknown): name is string => typeof name === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name);

export const createPluginService = (context: PluginContext) => {
  const say = (key: keyof Words['plugins'], values: Record<string, string> = {}): string =>
    Object.entries(values).reduce((text: string, [name, value]) => text.replace(`{${name}}`, value), languages[context.language()].plugins[key]);
  const extras = context.extras ?? extraRepositories;
  const hidden = new Set((context.hidden ?? hiddenPlugins).map((name) => name.toLowerCase()));
  const api = context.api ?? 'https://api.github.com';
  const site = context.site ?? 'https://github.com';
  const raw = context.raw ?? 'https://raw.githubusercontent.com';
  let listed: { at: number; repositories: Repository[] } | null = null;
  const sources = createPluginSources({ home: context.home, environment: context.environment, language: context.language, api });
  const git = gitRunner(sources.environment, context.report, context.language);
  const checkouts = createCheckouts({
    git,
    site,
    isProtected: context.isProtected ?? (async (_folder, _remote, branch) => matchesBranch(branch, defaultProtection.branches)),
    isForkOf: githubForks(api),
    language: context.language,
    download: context.download,
  });

  const pluginsFolder = (): string => path.join(context.workspace(), 'glistplugins');

  type GitHubRepository = { name: string; full_name: string; description: string | null; html_url: string; default_branch: string; archived: boolean };
  const ask = async (address: string): Promise<unknown> => {
    const response = await fetch(`${api}/${address}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Glist Studio' },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(say('githubAnswered', { status: String(response.status) }));
    return response.json();
  };
  const described = (entry: GitHubRepository, extra: boolean): Repository => ({
    name: entry.name, description: entry.description ?? '', url: entry.html_url, defaultBranch: entry.default_branch,
    owner: entry.full_name.split('/')[0], extra,
  });

  // GlistPlugins' repositories and the ones listed from elsewhere, asked for at most every six hours.
  const published = async (refresh: boolean): Promise<Repository[]> => {
    if (listed && !refresh && Date.now() - listed.at < listFor) return listed.repositories;
    const found: Repository[] = [];
    for (let page = 1; page <= 5; page += 1) {
      const batch = await ask(`orgs/${organization}/repos?per_page=100&page=${page}`) as GitHubRepository[];
      batch.filter((entry) => !entry.archived && validName(entry.name)).forEach((entry) => found.push(described(entry, false)));
      if (batch.length < 100) break;
    }
    // One that cannot be read now is only left out, not the list with it.
    for (const extra of extras) {
      const entry = await (ask(`repos/${extra}`) as Promise<GitHubRepository>).catch((): null => null);
      if (entry && !entry.archived && validName(entry.name) && !found.some((known) => known.name.toLowerCase() === entry.name.toLowerCase())) found.push(described(entry, true));
    }
    const shown = found.filter((entry) => !hidden.has(entry.name.toLowerCase()));
    listed = { at: Date.now(), repositories: shown.sort((a, b) => a.name.localeCompare(b.name)) };
    return listed.repositories;
  };

  const addressOf = (plugin: SourcePlugin): string => `${plugin.source.server}/${plugin.path}`;
  const fromSource = (plugin: SourcePlugin): Repository => ({
    name: plugin.name, description: plugin.description, url: addressOf(plugin), defaultBranch: plugin.defaultBranch,
    owner: plugin.path.split('/').slice(0, -1).join('/'), extra: true, ...(plugin.source.kind === 'gitlab' ? { added: plugin } : {}),
  });

  // Those and the added sources' plugins, and what kept a list from being read.
  // Two of one name would share a folder, so the first is listed: GlistPlugins'
  // before a source's.
  const everything = async (refresh: boolean): Promise<{ repositories: Repository[]; error?: string; problems: string[] }> => {
    const [own, added] = await Promise.all([
      published(refresh).then((repositories) => ({ repositories, error: '' }), (error: Error) => ({ repositories: [] as Repository[], error: error.message })),
      sources.list(refresh),
    ]);
    const found = [...own.repositories];
    added.flatMap((source) => source.plugins).map(fromSource).forEach((repository) => {
      if (!found.some((other) => other.name.toLowerCase() === repository.name.toLowerCase())) found.push(repository);
    });
    return {
      repositories: found, ...(own.error ? { error: own.error } : {}),
      // Once for a server that several sources are on.
      problems: [...new Set(added.flatMap(({ error }) => (error ? [error] : [])))],
    };
  };

  // How the list names where a plugin comes from: GlistPlugins, owner/name on GitHub, or a server and the path there.
  const sourceOf = (repository: Repository): string => (repository.added ? `${repository.added.source.host}/${repository.added.path}`
    : repository.extra ? `${repository.owner}/${repository.name}` : organization);

  const usedNames = async (): Promise<string[]> => {
    const file = context.projectCmake();
    if (!file) return [];
    return pluginsInCmake(await fs.readFile(file, 'utf8').catch(() => '')).map((name) => name.toLowerCase());
  };

  // The repository a plugin is published in, as owner/name, or its address on a server of its own.
  const repositoryOf = (plugin: Pick<GlistPlugin, 'name' | 'source' | 'address'>): string =>
    plugin.address ?? (plugin.source?.includes('/') ? plugin.source : `${organization}/${plugin.name}`);

  // An installed plugin against where it is published, fetching first when asked.
  const inspect = async (plugin: GlistPlugin, fetch = false): Promise<Partial<GlistPlugin>> => {
    const state = await checkouts.inspect(plugin.folder ?? '', repositoryOf(plugin), { fetch, defaultBranch: plugin.defaultBranch });
    return { ...state, official: Boolean(state.remote) };
  };

  // An installed plugin that no list has now, as when its server cannot be
  // reached, still comes from the source its remote is at.
  const installedFrom = async (folder: string): Promise<Partial<GlistPlugin>> => {
    if (!existsSync(path.join(folder, '.git'))) return {};
    const remotes = (await git(['config', '--get-regexp', '^remote\\..*\\.url$'], folder)).stdout.split('\n').map((line) => remoteParts(line.slice(line.indexOf(' ') + 1)));
    for (const source of await sources.sources()) {
      const at = remoteParts(source.address);
      const remote = remotes.find((each) => each && at && each.host === at.host && `${each.path}/`.toLowerCase().startsWith(`${at.path}/`.toLowerCase()));
      if (remote) return { url: `${source.server}/${remote.path}`, ...(source.kind === 'github' ? { source: remote.path } : { source: `${source.host}/${remote.path}`, address: `${source.server}/${remote.path}` }) };
    }
    return {};
  };

  const listPlugins = async (refresh?: unknown): Promise<GlistPluginList> => {
    const gitFound = (await git(['--version'], homedir())).code === 0;
    const { repositories: available, error, problems } = await everything(refresh === true);
    const folders = await fs.readdir(pluginsFolder(), { withFileTypes: true }).catch((): Array<{ name: string; isDirectory(): boolean }> => []);
    const installed = new Map(folders.filter((entry) => entry.isDirectory() && validName(entry.name)).map((entry) => [entry.name.toLowerCase(), entry.name]));
    const used = await usedNames();
    const plugins: GlistPlugin[] = available.map((repository) => ({
      name: repository.name, description: repository.description, url: repository.url, defaultBranch: repository.defaultBranch,
      source: sourceOf(repository), ...(repository.added ? { address: addressOf(repository.added) } : {}), installed: installed.has(repository.name.toLowerCase()), used: used.includes(repository.name.toLowerCase()),
    }));
    // Installed ones the list does not have are shown too, as they are, but hidden ones stay hidden.
    installed.forEach((folder, key) => {
      if (hidden.has(key) || plugins.some((plugin) => plugin.name.toLowerCase() === key)) return;
      plugins.push({ name: folder, description: '', url: '', source: organization, installed: true, used: used.includes(key) });
    });
    const added = await sources.sources();
    for (const plugin of plugins) {
      if (!plugin.installed) continue;
      plugin.folder = path.join(pluginsFolder(), installed.get(plugin.name.toLowerCase()) ?? plugin.name);
      if (gitFound && !plugin.url && added.length > 0) Object.assign(plugin, await installedFrom(plugin.folder));
      if (gitFound) Object.assign(plugin, await inspect(plugin));
    }
    return { plugins: plugins.sort((a, b) => a.name.localeCompare(b.name)), folder: pluginsFolder(), gitFound, ...(error ? { error } : {}), ...(problems.length > 0 ? { problems } : {}) };
  };

  // Fetches the new commits of every installed plugin that has its source as a remote.
  const checkPluginUpdates = async (): Promise<GlistPlugin[]> => {
    const list = await listPlugins();
    if (!list.gitFound) return [];
    const outdated: GlistPlugin[] = [];
    for (const plugin of list.plugins) {
      if (!plugin.folder || !plugin.official) continue;
      Object.assign(plugin, await inspect(plugin, true));
      if ((plugin.behind ?? 0) > 0 && plugin.branch === plugin.defaultBranch) outdated.push(plugin);
    }
    return outdated;
  };

  const failed = (message: string): GlistPluginResult => ({ success: false, message });

  const installPlugin = async (name: unknown): Promise<GlistPluginResult> => {
    if (!validName(name)) return failed(say('badName'));
    const { repositories, error } = await everything(false);
    const repository = repositories.find((entry) => entry.name === name);
    if (!repository) return failed(error ?? say('notPublished', { name }));
    const target = path.join(pluginsFolder(), repository.name);
    if (existsSync(target)) return failed(say('installedAlready', { name: repository.name }));
    await fs.mkdir(pluginsFolder(), { recursive: true });
    const result = await git(['clone', '--progress', `${repository.added ? addressOf(repository.added) : `${site}/${repository.owner}/${repository.name}`}.git`, target], pluginsFolder(), true, context.download?.(repository.name) ?? (() => undefined));
    if (result.code !== 0) {
      await fs.rm(target, { recursive: true, force: true });
      return failed(gitMessage(result, say('cloneStopped', { code: String(result.code) })));
    }
    return { success: true, message: repository.name };
  };

  // Without a choice, an update that would touch the user's work only says so.
  const updatePlugin = async (name: unknown, choice?: unknown, resolve?: unknown): Promise<GlistCheckoutResult> => {
    if (!validName(name)) return failed(say('badName'));
    const plugin = (await listPlugins()).plugins.find((entry) => entry.name === name);
    if (!plugin?.folder) return failed(say('notPublished', { name }));
    return checkouts.update(plugin.folder, plugin.name, repositoryOf(plugin),
      choice === 'keep' || choice === 'replace' ? choice : undefined, { defaultBranch: plugin.defaultBranch, resolve: resolve === true });
  };

  // Adds an installed plugin to the open project's PLUGINS, or takes it out.
  const usePlugin = async (name: unknown, use: unknown): Promise<GlistPluginResult> => {
    if (!validName(name)) return failed(say('badName'));
    const file = context.projectCmake();
    if (!file) return failed(say('noProject'));
    const cmake = await fs.readFile(file, 'utf8');
    const next = setPluginUsed(cmake, name, use === true);
    if (next === null) return failed(say('noPluginList'));
    if (next !== cmake) await fs.writeFile(file, next, 'utf8');
    return { success: true, message: name };
  };

  // A plugin's README for its page: the installed copy's own, or else the one
  // GitHub shows for its repository, asked once a session. When GitHub's API
  // will not answer, as when its hourly limit is used up, its README.md comes
  // from raw.githubusercontent.com instead. Its relative links lead to the
  // repository on GitHub, at its default branch.
  const readmes = new Map<string, GlistPluginReadme>();
  const pluginReadme = async (name: unknown): Promise<GlistPluginReadme> => {
    if (!validName(name)) throw new Error(say('badName'));
    const known = (await everything(false)).repositories.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    const folder = (await fs.readdir(pluginsFolder()).catch((): string[] => [])).find((entry) => entry.toLowerCase() === name.toLowerCase());
    const repository = known ? `${known.owner}/${known.name}` : `${organization}/${folder ?? name}`;
    const page = known?.added ? `${addressOf(known.added)}/-/blob/${known.defaultBranch}/` : `https://github.com/${repository}/blob/${known?.defaultBranch ?? 'HEAD'}/`;
    const files = folder ? await fs.readdir(path.join(pluginsFolder(), folder)).catch((): string[] => []) : [];
    const local = files.filter((file) => /^readme(\.(md|markdown|txt))?$/i.test(file)).sort((a, b) => Number(!/\.md$/i.test(a)) - Number(!/\.md$/i.test(b)))[0];
    if (folder && local) {
      const file = path.join(pluginsFolder(), folder, local);
      if ((await fs.stat(file)).size > readmeLimit) throw new Error(say('readmeTooLarge'));
      return { text: await fs.readFile(file, 'utf8'), page };
    }
    const key = known?.added ? addressOf(known.added).toLowerCase() : repository.toLowerCase();
    const cached = readmes.get(key);
    if (cached) return cached;
    if (known?.added) {
      const readme = await sources.readme(known.added);
      if (readme.text.length > readmeLimit) throw new Error(say('readmeTooLarge'));
      readmes.set(key, readme);
      return readme;
    }
    const get = (address: string, accept: string): Promise<Response> => fetch(address, {
      headers: { Accept: accept, 'User-Agent': 'Glist Studio' }, signal: AbortSignal.timeout(15000),
    });
    let response = await get(`${api}/repos/${repository}/readme`, 'application/vnd.github.raw');
    if (!response.ok && response.status !== 404) response = await get(`${raw}/${repository}/HEAD/README.md`, 'text/plain');
    if (!response.ok && response.status !== 404) throw new Error(say('githubAnswered', { status: String(response.status) }));
    const text = response.ok ? await response.text() : '';
    if (text.length > readmeLimit) throw new Error(say('readmeTooLarge'));
    const readme = { text, page };
    readmes.set(key, readme);
    return readme;
  };

  return {
    listPlugins, checkPluginUpdates, installPlugin, updatePlugin, usePlugin, pluginReadme,
    pluginSources: sources.describe, addPluginSource: sources.add, removePluginSource: sources.remove,
  };
};
