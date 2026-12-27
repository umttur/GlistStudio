// Run > Export: the form starts with what the project says, says what is wrong with an app ID,
// saves the settings with the project, takes a new icon, and opens again with all of it; for the
// web, without Emscripten, it says so. The build itself fails here, since the engine is a
// stand-in, and is told as a failed build is. tests/export.test.mjs exports real programs.
import fs from 'node:fs';
import path from 'node:path';
import { artifacts, e2e, glistApp } from '../common.mjs';

// One red pixel, as a PNG.
const red = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

await e2e({
  setup: (w) => {
    glistApp(w, 'ExportApp', {
      'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.10.2)\nset(APP_NAME Export_App)\nproject(${APP_NAME})\nset(PLUGINS)\nmessage(FATAL_ERROR "nothing to build")\n',
    });
  },
}, async (t) => {
  const { page } = t;
  const root = t.project('ExportApp');
  const saved = () => JSON.parse(fs.readFileSync(path.join(root, 'export.json'), 'utf8'));
  const field = (id) => page.locator(`#export-${id}`);
  const opened = async () => { await t.menu('run', 'Export...'); await page.locator('#export-dialog[open]').waitFor(); };
  const closed = () => page.locator('#export-dialog[open]').count().then((count) => count === 0);
  const notices = () => page.locator('.notice').allInnerTexts();
  await t.openProject('ExportApp');

  await opened();
  t.check('the name the project gives the app', await field('name').inputValue() === 'Export App');
  t.check('and an ID made from it', await field('id').inputValue() === 'com.example.exportapp');
  t.check('for this computer first', /Windows|macOS|Linux/.test(await field('system').innerText()) && await page.locator('input[name="export-target"][value="desktop"]').isChecked());
  t.check('no icon yet', await field('icon').getAttribute('src') === null);
  await page.screenshot({ path: path.join(artifacts, 'dialog.png') });

  await field('id').fill('exportapp');
  await field('save').click();
  await t.eventually('an app ID that cannot be used, said in the dialog', () => field('message').innerText(), (text) => /two or more parts/.test(text));
  t.check('and nothing saved', !fs.existsSync(path.join(root, 'export.json')));

  await field('name').fill('Şarkı & Oyun');
  await field('id').fill('com.glist.oyun');
  await field('version').fill('1.2');
  await field('build').fill('7');
  await field('icon-file').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: red });
  await t.eventually('the new icon shows', () => field('icon').getAttribute('src'), (source) => Boolean(source));
  await field('save').click();
  await t.eventually('saved, the dialog closes', closed, Boolean);
  t.check('with the project', JSON.stringify(saved()) === JSON.stringify({ name: 'Şarkı & Oyun', id: 'com.glist.oyun', version: '1.2', build: 7, console: false }));
  t.check('and the icon is the app\'s own', fs.readFileSync(path.join(root, 'assets', 'images', 'appicon', 'icon.png')).subarray(1, 4).toString() === 'PNG');

  await opened();
  t.check('it opens again with them', await field('name').inputValue() === 'Şarkı & Oyun' && await field('build').inputValue() === '7' && await field('icon').getAttribute('src') !== null);
  await page.locator('.export-target', { has: page.locator('input[value="web"]') }).click();
  await t.eventually('the web, chosen, says what it makes', () => field('hint').innerText(), (text) => /itch\.io/.test(text));
  await field('go').click();
  await t.eventually('without Emscripten, it says so', notices, (texts) => texts.some((text) => /Emscripten.*is not installed/s.test(text)), 10000);
  t.check('and offers to install it', await page.locator('.notice button', { hasText: 'Install Emscripten' }).count() > 0);

  await opened();
  t.check('what was exported for stays chosen', await page.locator('input[name="export-target"][value="web"]').isChecked());
  await page.locator('.export-target', { has: page.locator('input[value="desktop"]') }).click();
  await field('go').click();
  await t.eventually('an export that does not build is told as a failed build', notices, (texts) => texts.some((text) => /Build failed/i.test(text)), 30000);
  t.check('and exports nothing', !fs.existsSync(path.join(root, '_export')));
});
