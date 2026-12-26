// A project where it cannot build says so when it opens and instead of building: unzipped outside
// myglistapps, a folder too deep inside it, or under a name with a space, which engines before the
// quoted include cannot build. Copy to myglistapps copies it without what was built and opens the
// copy, and Repair IDE says and offers the same. CMake never runs here.
import fs from 'node:fs';
import path from 'node:path';
import { docEnd, e2e, glistApp, repo, writeFiles } from '../common.mjs';

const template = fs.readFileSync(path.join(repo, 'glistapp-template', 'GlistApp', 'CMakeLists.txt'), 'utf8');

await e2e({
  setup: (w) => {
    writeFiles(w.engine, { 'engine/CMakeLists.txt': 'target_compile_options(GlistEngine PUBLIC "SHELL:-include ${GLIST_TARGET_DEFINES}")\n' });
    const files = { 'CMakeLists.txt': template, '_build/Release/old.txt': 'built elsewhere\n' };
    glistApp({ ...w, projects: path.join(w.root, 'Downloads') }, 'Homework', files);
    glistApp({ ...w, projects: path.join(w.projects, 'Zip') }, 'Zip', files);
    glistApp(w, 'Space Game', files);
  },
}, async (t) => {
  const { page, w } = t;
  const label = (name) => page.locator('#project-root-label', { hasText: name.toUpperCase() }).waitFor().then(() => true, () => false);
  const notices = () => page.locator('.notice').allInnerTexts();
  const about = () => page.locator('.notice[data-about="location"]');
  const browse = async (folder) => {
    await page.click('#open-project');
    await page.waitForSelector('#open-project-dialog[open]');
    page.once('dialog', (dialog) => dialog.accept(folder));
    await page.click('#project-picker-browse');
  };
  const copyFrom = async (locator) => { await locator.locator('button', { hasText: 'Copy to myglistapps' }).click(); };

  const homework = path.join(w.root, 'Downloads', 'Homework');
  await browse(homework);
  t.check('a project from Downloads opens', await label('Homework'));
  await t.eventually('and is told it cannot be built there, and why', notices, (texts) => texts.some((text) =>
    text.includes('cannot be built where it is') && text.includes(path.join(w.root, 'GlistEngine')) && text.includes('~/dev/glist/myglistapps')));

  await page.click('#build-project');
  await t.eventually('Build says the same, as a failure', () => about().getAttribute('class'), (value) => /error/.test(value ?? ''));
  t.check('in one notice, not two', await about().count() === 1, await notices());
  t.check('and in the output', /two folders above it/.test(await page.locator('#output').innerText()));
  t.check('without running CMake', !fs.existsSync(path.join(homework, '_build', 'Release', '.cmake')));
  t.check('what was built before is still there', fs.existsSync(path.join(homework, '_build', 'Release', 'old.txt')));

  // What is typed before the copy goes along.
  const row = (file) => page.locator(`#file-tree .tree-row[data-path="${path.join(homework, file)}"]`);
  await row('src').locator('.tree-arrow').click();
  await row('src/main.cpp').dblclick();
  await page.locator('.editor-tab', { hasText: 'main.cpp' }).waitFor();
  await page.locator('.editor-group.focused .view-line, #editor-host .view-line').first().click();
  await page.keyboard.press(docEnd);
  await page.keyboard.type('// typed before the copy');
  await t.shoot('misplaced');
  await copyFrom(about());
  const copied = path.join(w.projects, 'Homework');
  await t.eventually('Copy to myglistapps opens the copy', () => page.locator('#output').innerText(), (text) => text.includes(copied), 10000);
  t.check('with its sources and without what was built', fs.existsSync(path.join(copied, 'src', 'gCanvas.cpp')) && !fs.existsSync(path.join(copied, '_build', 'Release', 'old.txt')));
  t.check('and what was just typed', /typed before the copy/.test(fs.readFileSync(path.join(copied, 'src', 'main.cpp'), 'utf8')));
  t.check('leaves the original', fs.existsSync(path.join(homework, 'src', 'gCanvas.cpp')));
  await t.eventually('says where the copy is', notices, (texts) => texts.some((text) => text.includes('was copied') && text.includes(copied)));
  t.check('and nothing is wrong with where it is', await about().count() === 0, await notices());

  await browse(path.join(w.projects, 'Zip', 'Zip'));
  await about().waitFor();
  t.check('a folder too deep in myglistapps is told so too', (await about().innerText()).includes('~/dev/glist/myglistapps/GlistEngine'), await notices());

  await browse(t.project('Space Game'));
  await t.eventually('a space in the name, with an engine that cannot build it', () => about().innerText().catch(() => ''), (text) => /has a space in it/.test(text));
  await about().locator('.notice-close').click();
  await t.menu('help', 'Repair IDE');
  const step = page.locator('.repair-step[data-check="glist"]');
  await t.eventually('Repair IDE says so', () => step.innerText(), (text) => /has a space in it/.test(text), 60000);
  await page.locator('.repair-again:not([disabled])').waitFor({ timeout: 60000 });
  await t.shoot('repair');
  await copyFrom(step);
  t.check('and copies it under a name without one', await label('Space_Game'));
  t.check('closing itself', await page.locator('.repair-dialog[open]').count() === 0);
  t.check('into myglistapps', fs.existsSync(t.project('Space_Game')) && !fs.existsSync(path.join(t.project('Space_Game'), '_build', 'Release', 'old.txt')));
});
