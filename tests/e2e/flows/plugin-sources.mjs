// Plugin sources beside GlistPlugins: a user on a GitLab server (a stand-in on this computer) whose
// projects are private is added in the Plugin Sources dialog, which asks for an access token; only
// its plugins are listed, one installs and shows its README, an expired token is said in the Plugins
// view and replaced, and removing the source takes its plugins and its token away.
import fs from 'node:fs';
import path from 'node:path';
import { e2e, gitEnv, glistApp } from '../common.mjs';
import { startGitLab } from '../../gitlab-server.mjs';

let gitlab;
const scopes = ['read_api', 'read_repository'];
await e2e({
  setup: async (w) => {
    glistApp(w, 'SourceApp');
    // Git keeps tokens in the workspace, not in this computer's keychain.
    fs.appendFileSync(w.gitConfig, `[credential]\n\thelper =\n\thelper = store --file='${path.join(w.root, 'kept-tokens')}'\n`);
    gitlab = await startGitLab({ folder: path.join(w.root, 'gitlab'), env: gitEnv(w), tokens: { 'glpat-first-one': scopes, 'glpat-second-one': scopes } });
    gitlab.create('ada', 'gipDtx', { files: { 'gipDtx.h': '// dtx\n', 'README.md': '# Data exchange\n\nHow to use it.\n' }, description: 'Reads and writes data files' });
    gitlab.create('ada', 'Homework', { files: { 'main.cpp': '' } });
  },
}, async (t) => {
  const { page, w } = t;
  const dialog = page.locator('#plugin-sources-dialog');
  const message = () => page.locator('#plugin-source-message').innerText();
  const sources = () => page.locator('#plugin-sources-list li').allInnerTexts();
  const rows = () => page.locator('#plugins-list .plugin-row').allInnerTexts();
  const listed = (name) => async () => (await rows()).find((row) => row.includes(name)) ?? '';
  const kept = () => { try { return t.read(path.join(w.root, 'kept-tokens')); } catch { return ''; } };
  const add = async (token) => {
    await page.fill('#plugin-source-token', token);
    await page.click('#plugin-source-add');
  };

  await t.openProject('SourceApp');
  await t.showView('plugins');
  await page.click('#plugin-sources');
  await dialog.waitFor();
  await t.eventually('GlistPlugins is always among the sources', sources, (list) => list.length === 1 && list[0].includes('github.com/GlistPlugins'));
  await page.fill('#plugin-source-address', `${gitlab.url}/ada`);
  t.check('no token page is offered before the server asks for a token', await page.locator('#plugin-source-token-page').isHidden());
  await page.click('#plugin-source-add');
  await t.eventually('a server that wants a sign-in asks for an access token', message, (text) => /add an access token/.test(text));
  t.check('with the page to make one on', await page.locator('#plugin-source-token-page').isVisible());
  t.check('and the keys in its field', await page.evaluate(() => document.activeElement?.id) === 'plugin-source-token');
  await t.shoot('asks-for-token');
  await add('glpat-wrong-one');
  await t.eventually('a wrong one is refused', message, (text) => /refused the access token/.test(text));
  await add('glpat-first-one');
  await t.eventually('the right one adds the source', sources, (list) => list.length === 2 && list[1].includes('/ada') && /Plugins: 1 · read with an access token/.test(list[1]));
  t.check('and leaves nothing in the form', await page.inputValue('#plugin-source-token') === '' && await message() === '');
  await t.shoot('added');
  await page.click('#plugin-sources-close');

  const host = `127.0.0.1:${gitlab.port}`;
  const dtx = page.locator('#plugins-list .plugin-row', { hasText: 'gipDtx' });
  await t.eventually('its plugin is listed, with where it is from', listed('gipDtx'), (row) => row.includes(`From ${host}/ada/gipdtx`), 20000);
  t.check('its other project is not', !(await rows()).some((row) => row.includes('Homework')));
  gitlab.speed.slow = 40;
  await dtx.locator('.plugin-action').click();
  await t.eventually('a notice stays while it installs', () => page.locator('.notice.working .notice-text').allInnerTexts(), (texts) => texts.includes('Installing gipDtx'));
  await t.eventually('it installs', () => fs.existsSync(path.join(w.plugins, 'gipDtx', 'gipDtx.h')), Boolean, 20000);
  await t.eventually('and can be added to the project', listed('gipDtx'), (row) => /\bAdd\b/.test(row), 10000);
  t.check('the notice says so then', (await page.locator('.notice .notice-text').allInnerTexts()).join() === 'gipDtx is installed in glistplugins.');
  gitlab.speed.slow = 0;
  t.check('the token is not in its settings', !t.read(path.join(w.plugins, 'gipDtx', '.git', 'config')).includes('glpat'));
  await dtx.locator('.plugin-name').click();
  await t.eventually('a click shows its README', () => page.locator('.readme-body').innerText().catch(() => ''), (text) => text.includes('How to use it'));
  t.check('with its page a click away', await page.locator('.readme-toolbar button').innerText() === 'Open in Browser');
  await t.shoot('installed');

  delete gitlab.tokens['glpat-first-one'];
  await page.click('#plugins-refresh');
  const problem = page.locator('.plugins-message', { hasText: host });
  await t.eventually('an expired token is said in the view', () => problem.innerText().catch(() => ''), (text) => /may have expired/.test(text), 20000);
  t.check('and the installed plugin is still known', (await listed('gipDtx')()).includes('gipDtx') && !/Not from/.test(await listed('gipDtx')()), await rows());
  await t.shoot('expired');
  await problem.locator('button').click();
  await dialog.waitFor();
  await dialog.locator('button', { hasText: 'Change Token' }).click();
  t.check('Change Token fills the address in', await page.inputValue('#plugin-source-address') === `${gitlab.url}/ada`);
  await add('glpat-second-one');
  await t.eventually('a new token puts it right', sources, (list) => list.length === 2 && /Plugins: 1/.test(list[1]));
  t.check('and replaces the old one', kept().includes('glpat-second-one') && !kept().includes('glpat-first-one'), 'the kept tokens differ');

  await dialog.locator('#plugin-sources-list button', { hasText: 'Remove' }).click();
  await t.confirm();
  await t.eventually('Remove takes the source out', sources, (list) => list.length === 1);
  t.check('its token with it', !kept().includes('glpat'), 'a token is left');
  t.check('and not the installed plugin', fs.existsSync(path.join(w.plugins, 'gipDtx', 'gipDtx.h')));
  await page.click('#plugin-sources-close');
  await t.eventually('nor the view with a problem', () => problem.count(), (count) => count === 0, 20000);
  await gitlab.close();
});
