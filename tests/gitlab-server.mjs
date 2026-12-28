import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

// A server on this computer answering as GitLab does, for the tests of plugin
// sources: the parts of its API v4 the studio asks for, and its repositories
// over git's plain HTTP. Everything on it is private: without a token its lists
// are empty and a project is not found, as GitLab has it.
//   folder   where the repositories and their author's copies go
//   env      the environment git is run in to make them
//   tokens   { token: scopes }, as { 'glpat-one': ['read_api', 'read_repository'] }
//   groups   the names that are groups rather than users
// Its speed.slow, in milliseconds, is how long each answer of a repository takes.
export const startGitLab = async ({ folder, env, tokens, groups = [] }) => {
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  mkdirSync(folder, { recursive: true });
  const projects = [];
  const requests = [];
  const bare = (project) => path.join(folder, 'repositories', `${project.path_with_namespace}.git`);

  // Commits files to a project, as its author does.
  const publish = (at, files, message = 'Change') => {
    const project = projects.find((entry) => entry.path_with_namespace === at);
    const author = path.join(folder, 'authors', at);
    if (!existsSync(author)) git(folder, 'clone', '-q', bare(project), author);
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(author, name), text);
    git(author, 'add', '-A');
    git(author, 'commit', '-q', '-m', message);
    git(author, 'push', '-q', 'origin', 'HEAD:main');
    git(bare(project), 'update-server-info');
  };
  // A new project: its address is its name in lower case, as GitLab makes it.
  const create = (owner, name, { files = null, description = null, archived = false } = {}) => {
    const project = {
      name, path: name.toLowerCase(), path_with_namespace: `${owner}/${name.toLowerCase()}`, description, archived,
      default_branch: files ? 'main' : null, files: files ?? {},
    };
    projects.push(project);
    mkdirSync(bare(project), { recursive: true });
    git(folder, 'init', '-q', '--bare', '-b', 'main', bare(project));
    if (files) publish(project.path_with_namespace, files, 'First');
    return project;
  };

  const speed = { slow: 0 };
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    requests.push(request.url);
    const send = (status, body, headers = {}) => {
      response.writeHead(status, { 'Content-Type': typeof body === 'string' || Buffer.isBuffer(body) ? 'text/plain' : 'application/json', ...headers });
      response.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    const [kind, given] = (request.headers.authorization ?? '').split(' ');
    if (!url.pathname.startsWith('/api/')) {
      if (speed.slow) await new Promise((resolve) => { setTimeout(resolve, speed.slow); });
      const token = kind === 'Basic' ? Buffer.from(given, 'base64').toString().split(':').slice(1).join(':') : '';
      if (!tokens[token]) return send(401, 'HTTP Basic: Access denied', { 'WWW-Authenticate': 'Basic realm="GitLab"' });
      if (!tokens[token].includes('read_repository')) return send(403, 'Forbidden');
      const file = path.join(folder, 'repositories', ...decodeURIComponent(url.pathname).split('/'));
      return existsSync(file) && !file.includes('..') ? send(200, readFileSync(file)) : send(404, 'Not found');
    }
    const token = kind === 'Bearer' ? given : '';
    if (token && !tokens[token]) return send(401, { message: '401 Unauthorized' });
    if (token && !tokens[token].includes('read_api')) return send(403, { error: 'insufficient_scope' });
    const base = `http://${request.headers.host}`;
    const told = ({ files, ...project }) => {
      const readme = Object.keys(files).find((name) => /^readme/i.test(name));
      return { ...project, readme_url: readme ? `${base}/${project.path_with_namespace}/-/blob/main/${readme}` : null };
    };
    const [, what, id, rest = ''] = /^\/api\/v4\/(users|groups|projects)\/([^/]+)(?:\/(.*))?$/.exec(url.pathname) ?? [];
    const at = decodeURIComponent(id ?? '');
    if (what === 'projects') {
      const project = token ? projects.find((entry) => entry.path_with_namespace === at.toLowerCase()) : null;
      const file = /^repository\/files\/([^/]+)\/raw$/.exec(rest)?.[1];
      if (!project || (file && !(decodeURIComponent(file) in project.files))) return send(404, { message: '404 Project Not Found' });
      return file ? send(200, project.files[decodeURIComponent(file)]) : send(200, told(project));
    }
    const group = groups.includes(at);
    const known = group || projects.some((entry) => entry.path_with_namespace.startsWith(`${at}/`));
    if (rest !== 'projects' || !known || group !== (what === 'groups') || (group && !token)) return send(404, { message: '404 Not Found' });
    const query = url.searchParams;
    const found = (token ? projects : []).filter((entry) => entry.path_with_namespace.startsWith(`${at}/`)
      && (query.get('include_subgroups') === 'true' || entry.path_with_namespace.split('/').length === at.split('/').length + 1)
      && String(entry.archived) === (query.get('archived') ?? String(entry.archived)) && entry.name.toLowerCase().includes((query.get('search') ?? '').toLowerCase()));
    const size = Number(query.get('per_page') ?? 20);
    const from = (Number(query.get('page') ?? 1) - 1) * size;
    return send(200, found.slice(from, from + size).map(told));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`, port, requests, tokens, speed, create, publish,
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
};
