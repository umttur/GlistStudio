import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isSourceAddress } from '../src/checkout-update.ts';
import { parseSource, remoteParts, tokenEnvironment } from '../src/plugin-sources.ts';
import { createPluginService } from '../src/plugins.ts';
import { startGitLab } from './gitlab-server.mjs';

// Plugin sources beside GlistPlugins, against a local server answering as
// GitLab, whose projects are all private. Git keeps tokens in a file of the
// test's own, never in this computer's keychain. Run with jiti.

// Addresses as people paste them.
const at = (text) => { const source = parseSource(text); return source && [source.address, source.kind]; };
assert.deepEqual(at('https://gitlab.example.com/ada'), ['https://gitlab.example.com/ada', 'gitlab']);
assert.deepEqual(at(' gitlab.example.com/ada/ '), ['https://gitlab.example.com/ada', 'gitlab']);
assert.deepEqual(at('https://gitlab.example.com:8443/team/tools/gipDtx.git'), ['https://gitlab.example.com:8443/team/tools/gipDtx', 'gitlab']);
assert.deepEqual(at('https://gitlab.example.com/ada/gipDtx/-/tree/main?ref=x#readme'), ['https://gitlab.example.com/ada/gipDtx', 'gitlab']);
assert.deepEqual(at('https://gitlab/ada'), ['https://gitlab/ada', 'gitlab'], 'a server of a local network');
assert.deepEqual(at('https://github.com/ada/gipDtx/tree/main'), ['https://github.com/ada/gipDtx', 'github']);
assert.deepEqual(at('http://127.0.0.1:8080/ada'), ['http://127.0.0.1:8080/ada', 'gitlab']);
for (const refused of ['', 'ada', 'ada/gipDtx', 'https://gitlab.example.com', 'http://gitlab.example.com/ada', 'https://ada:secret@gitlab.example.com/ada',
  'https://token@gitlab.example.com/ada', 'ssh://git@gitlab.example.com/ada', 'git@gitlab.example.com:ada/gipDtx.git', 'file:///etc/passwd', 'https://gitlab.example.com/ada/--upload-pack=x']) {
  assert.equal(parseSource(refused), null, `${refused} is refused`);
}

// A remote is the same repository whichever way it is written, and only on the same server.
assert.deepEqual(remoteParts('git@gitlab.example.com:ada/gipdtx.git'), { host: 'gitlab.example.com', path: 'ada/gipdtx' });
const published = 'https://gitlab.example.com/ada/gipdtx';
for (const same of ['https://gitlab.example.com/ada/gipDtx.git', 'git@gitlab.example.com:ada/gipdtx.git', 'ssh://git@gitlab.example.com:2222/ada/gipdtx']) {
  assert.equal(isSourceAddress(same, published), true, same);
}
for (const other of ['https://gitlab.example.com/eve/gipdtx.git', 'https://example.com/ada/gipdtx', 'https://github.com/ada/gipdtx', '/srv/gitlab.example.com/ada/gipdtx']) {
  assert.equal(isSourceAddress(other, published), false, other);
}
assert.deepEqual(tokenEnvironment(new Map(), {}), {}, 'nothing for git without a token');
assert.equal(tokenEnvironment(new Map([['https://one', 'a-token']]), { GIT_CONFIG_COUNT: '1' }).GIT_CONFIG_COUNT, '3', "after the person's own");

const root = mkdtempSync(path.join(tmpdir(), 'glist-sources-'));
const slashes = (file) => file.replace(/\\/g, '/');
const store = path.join(root, 'kept-tokens');
const settings = path.join(root, 'gitconfig');
const configure = (helper) => writeFileSync(settings, `[init]\n\tdefaultBranch = main\n[credential]\n\thelper =\n${helper ? `\thelper = store --file='${slashes(store)}'\n` : ''}`);
configure(true);
const environment = {
  ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
  GIT_CONFIG_GLOBAL: settings, GIT_CONFIG_NOSYSTEM: '1',
};
const token = 'glpat-good-for-everything';
const newer = 'glpat-made-a-year-later';
const both = ['read_api', 'read_repository'];
const gitlab = await startGitLab({
  folder: path.join(root, 'gitlab'), env: { ...environment }, groups: ['team'],
  tokens: { [token]: both, [newer]: both, 'glpat-list-only': ['read_api'], 'glpat-git-only': ['read_repository'] },
});
gitlab.create('ada', 'gipDtx', { files: { 'gipDtx.h': '// one\n', 'README.md': '# gipDtx\n' }, description: 'Data exchange' });
gitlab.create('ada', 'Homework', { files: { 'main.cpp': '' } });
gitlab.create('ada', 'my-gip-notes', { files: { 'notes.txt': '' } });
gitlab.create('ada', 'gipOld', { files: { 'gipOld.h': '' }, archived: true });
gitlab.create('ada', 'gipEmpty');
gitlab.create('ada', 'gipDemo', { files: { 'gipDemo.h': '// not the one GlistPlugins has\n' } });
gitlab.create('ada', 'Physics', { files: { 'Physics.h': '' } });
gitlab.create('team/tools', 'gipSensor', { files: { 'gipSensor.h': '' } });
gitlab.create('eve', 'Website', { files: { 'index.html': '' } });

const github = http.createServer((request, response) => {
  const repository = (full) => ({ name: full.split('/')[1], full_name: full, description: '', html_url: `https://github.com/${full}`, default_branch: 'main', archived: false });
  const answer = {
    '/orgs/GlistPlugins/repos': [repository('GlistPlugins/gipDemo')],
    '/users/grace/repos': [repository('grace/gipCompiler'), repository('grace/website')],
  }[request.url.split('?')[0]];
  assert.equal(request.headers.authorization, undefined, 'GitHub is sent no token');
  response.writeHead(answer ? 200 : 404, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(answer ?? {}));
});
await new Promise((resolve) => { github.listen(0, '127.0.0.1', resolve); });

// Every git command's arguments, to see that no token is among them.
const commands = path.join(root, 'commands');
writeFileSync(commands, '');
if (process.platform !== 'win32') {
  const git = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  mkdirSync(path.join(root, 'bin'));
  writeFileSync(path.join(root, 'bin', 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${commands}'\nexec '${git}' "$@"\n`);
  chmodSync(path.join(root, 'bin', 'git'), 0o755);
  environment.PATH = `${path.join(root, 'bin')}${path.delimiter}${environment.PATH}`;
}
const workspace = path.join(root, 'glist');
const home = path.join(root, 'studio');
const consoleLines = [];
// Started again, the studio knows only what is on the disk.
const start = () => createPluginService({
  workspace: () => workspace, projectCmake: () => null, environment: () => ({ ...environment }), home: () => home,
  api: `http://127.0.0.1:${github.address().port}`, extras: [], language: () => 'en', report: (entry) => consoleLines.push(entry.text),
});
let service = start();
const listed = async () => (await service.listPlugins(true)).plugins.map((plugin) => [plugin.name, plugin.source]);
const find = async (name) => (await service.listPlugins()).plugins.find((plugin) => plugin.name === name);
const folder = path.join(workspace, 'glistplugins', 'gipDtx');
const everyFile = (dir) => readdirSync(dir).flatMap((name) => {
  const file = path.join(dir, name);
  return statSync(file).isDirectory() ? everyFile(file) : [file];
});

try {
  assert.deepEqual(await listed(), [['gipDemo', 'GlistPlugins']]);

  // The server wants a sign-in, and each token that will not do is told apart; none of them adds the source.
  const add = (address, given) => service.addPluginSource(`${gitlab.url}/${address}`, given);
  let answer = await add('ada');
  assert.deepEqual([answer.success, answer.tokenPage], [false, `${gitlab.url}/-/user_settings/personal_access_tokens?name=Glist+Studio&scopes=read_api,read_repository`]);
  assert.match(answer.message, /private, add an access token/);
  assert.match((await add('team')).message, /shows no team without a sign-in/);
  assert.match((await add('ada', 'glpat-of-someone-else')).message, /refused the access token/);
  assert.match((await add('ada', 'glpat-git-only')).message, /needs the scope read_api/);
  assert.match((await add('ada', 'glpat-list-only')).message, /needs the scope read_repository/);
  assert.match((await add('ada', 'two words')).message, /not an access token/);
  assert.match((await add('nobody', token)).message, /has no nobody/);
  assert.match((await add('eve', token)).message, /no project whose name starts with gip/);
  assert.match((await service.addPluginSource('ada/gipDtx')).message, /https:\/\/gitlab\.example\.com\/name/);
  assert.deepEqual(await service.pluginSources(), []);
  assert.equal(existsSync(store) && readFileSync(store, 'utf8') !== '', false, 'and no token is kept');

  // With one that will, only plugins are listed: named gip..., not archived, not empty, and not one GlistPlugins has.
  answer = await add('ada', token);
  assert.deepEqual(answer, { success: true, message: '', count: 2 });
  const host = `127.0.0.1:${gitlab.port}`;
  assert.deepEqual(await listed(), [['gipDemo', 'GlistPlugins'], ['gipDtx', `${host}/ada/gipdtx`]], 'under the name its project has');
  assert.deepEqual([(await find('gipDtx')).description, (await find('gipDtx')).installed], ['Data exchange', false]);
  // A project by its own address is a plugin whatever its name, and a group's subgroups count.
  assert.equal((await add('ada/physics')).success, true, 'the server\'s token is used again');
  assert.equal((await add('team')).success, true);
  assert.deepEqual((await listed()).map(([name]) => name), ['gipDemo', 'gipDtx', 'gipSensor', 'Physics']);
  assert.equal((await add('ada', token)).success, true);
  assert.deepEqual((await service.pluginSources()).map((source) => [source.address, source.plugins, source.token]),
    [[`${gitlab.url}/ada`, 2, true], [`${gitlab.url}/ada/physics`, 1, true], [`${gitlab.url}/team`, 1, true]], 'added once each');

  // After a restart, every source of the server is read with the token Git kept.
  service = start();
  let list = await service.listPlugins();
  assert.equal(list.problems, undefined);
  assert.equal(list.plugins.length, 4);

  // The README of one not installed comes with the token too.
  assert.deepEqual(await service.pluginReadme('gipDtx'), { text: '# gipDtx\n', page: `${gitlab.url}/ada/gipdtx/-/blob/main/` });

  // Installed in a folder with the project's name, and updated as any other.
  answer = await service.installPlugin('gipDtx');
  assert.equal(answer.success, true, answer.message);
  assert.equal(readFileSync(path.join(folder, 'gipDtx.h'), 'utf8'), '// one\n');
  gitlab.publish('ada/gipdtx', { 'gipDtx.h': '// two\n' });
  assert.deepEqual((await service.checkPluginUpdates()).map((plugin) => [plugin.name, plugin.behind]), [['gipDtx', 1]]);
  answer = await service.updatePlugin('gipDtx');
  assert.equal(answer.success, true, answer.message);
  assert.equal(readFileSync(path.join(folder, 'gipDtx.h'), 'utf8'), '// two\n');

  // The token is in Git's store, under a name of the studio's own, and nowhere else.
  const kept = readFileSync(store, 'utf8').trim().split('\n');
  assert.deepEqual(kept, [`https://glist-studio:${token}@127.0.0.1-${gitlab.port}.glist-studio.invalid`]);
  const holding = [...everyFile(workspace), ...everyFile(home), commands].filter((file) => readFileSync(file).includes(token));
  assert.deepEqual(holding, [], 'no file or argument has it');
  assert.equal(consoleLines.join('\n').includes(token), false);
  if (process.platform !== 'win32') assert.match(readFileSync(commands, 'utf8'), /clone --progress http:\/\/127\.0\.0\.1:\d+\/ada\/gipdtx\.git/);
  assert.equal(gitlab.requests.join('\n').includes(token), false, 'nor any address');

  // Expired: it is said, with the installed plugin still known by its remote; a new token replaces the old one.
  delete gitlab.tokens[token];
  service = start();
  list = await service.listPlugins();
  assert.equal(list.problems.length, 1, 'once for the server, not for each source on it');
  assert.match(list.problems[0], /may have expired/);
  let dtx = list.plugins.find((plugin) => plugin.name === 'gipDtx');
  assert.deepEqual([dtx.source, dtx.official, dtx.installed], [`${host}/ada/gipdtx`, true, true]);
  assert.equal(list.plugins.some((plugin) => plugin.name === 'gipDemo'), true, 'GlistPlugins\' are listed all the same');
  assert.equal((await service.addPluginSource(`${gitlab.url}/ada`, newer)).success, true);
  assert.equal((await service.listPlugins()).problems, undefined, 'the server\'s other sources are read again at once');
  assert.deepEqual(readFileSync(store, 'utf8').trim().split('\n'), [`https://glist-studio:${newer}@127.0.0.1-${gitlab.port}.glist-studio.invalid`]);

  // Public plugins of someone on GitHub, without a token.
  assert.match((await service.addPluginSource('github.com/grace', token)).message, /needs no access token/);
  assert.match((await service.addPluginSource('github.com/nobody')).message, /no public nobody/);

  // Taken out: its plugins are no longer listed, the installed one stays, and the token goes with the server's last source.
  await service.removePluginSource(`${gitlab.url}/ada/physics`);
  await service.removePluginSource(`${gitlab.url}/team`);
  assert.match(readFileSync(store, 'utf8'), /glpat/);
  await service.removePluginSource(`${gitlab.url}/ada`);
  assert.equal(readFileSync(store, 'utf8').includes('glpat'), false);
  assert.deepEqual(await listed(), [['gipDemo', 'GlistPlugins'], ['gipDtx', 'GlistPlugins']]);
  assert.equal((await find('gipDtx')).official, false);
  assert.equal(existsSync(path.join(folder, 'gipDtx.h')), true);
  service = start();
  assert.match((await service.addPluginSource(`${gitlab.url}/ada`)).message, /add an access token/, 'nothing of it is left');

  // Where Git has nowhere to keep one, it lasts until the studio closes, and that is said.
  configure(false);
  answer = await service.addPluginSource(`${gitlab.url}/ada`, newer);
  assert.deepEqual([answer.success, /nowhere to keep/.test(answer.message)], [true, true]);
  assert.equal((await find('gipDtx')).official, true);

  // A server that cannot be reached is named, with the reason.
  await gitlab.close();
  service = start();
  list = await service.listPlugins();
  assert.match(list.problems[0], /could not be reached \(ECONNREFUSED\)/);
  dtx = list.plugins.find((plugin) => plugin.name === 'gipDtx');
  assert.deepEqual([dtx.source, dtx.official], [`${host}/ada/gipdtx`, true]);
} finally {
  await gitlab.close();
  github.close();
  rmSync(root, { recursive: true, force: true });
}

console.log('Plugin source tests passed.');
