// Profiling with Tracy: Settings > Run and Debug says which Tracy the project's engine builds in and
// whether its viewer is installed, offering it where Tracy publishes one for this computer, and
// says so of an engine that builds none in; Run > Profile with Tracy, its viewer missing, says
// which and offers to install it, before building anything. Nothing is downloaded here.
import fs from 'node:fs';
import path from 'node:path';
import { e2e, glistApp, writeFiles } from '../common.mjs';

const tracyEngine = 'option(ENABLE_TRACY "Enables the tracy profiler." OFF)\nif(ENABLE_TRACY)\n\tinclude(FetchContent)\n\tFetchContent_Declare(\n\t    tracy\n\t    GIT_REPOSITORY https://github.com/wolfpld/tracy.git\n\t    GIT_TAG v0.15.0\n\t    GIT_SHALLOW TRUE\n\t)\nendif()\n';
// Tracy publishes a viewer of 0.15.0 for these computers only.
const published = ['darwin-arm64', 'linux-x64', 'win32-x64', 'win32-arm64'].includes(`${process.platform}-${process.arch}`);

await e2e({
  setup: (w) => {
    glistApp(w, 'ProfileApp');
    writeFiles(w.engine, { 'engine/CMakeLists.txt': '# No Tracy in this engine.\n' });
  },
}, async (t) => {
  const { page, w } = t;
  const settings = async () => {
    if (!(await page.locator('#settings-dialog[open]').count())) await page.click('#open-settings');
    await page.locator('.settings-tab[data-page="run"]').click();
  };
  const close = async () => { await page.click('#settings-close'); await page.locator('#settings-dialog[open]').waitFor({ state: 'detached' }).catch(() => undefined); };
  const state = () => page.locator('#profiler-state').innerText().catch(() => '');
  const notices = () => page.locator('.notice .notice-text').allInnerTexts();

  await t.openProject('ProfileApp');
  await settings();
  await t.eventually('an engine that builds no Tracy in, said so', state, (text) => /cannot build Tracy in/.test(text));
  t.check('nothing to install then', await page.locator('#profiler-install').isHidden());
  await close();

  // The engine now pins Tracy 0.15.0; opening the project again reads it.
  fs.writeFileSync(path.join(w.engine, 'engine', 'CMakeLists.txt'), tracyEngine);
  await t.openProject('ProfileApp');
  await settings();
  if (published) {
    await t.eventually('the version the engine builds in, not installed, with its size', state, (text) => /Tracy 0\.15\.0.*is not installed: \d+ MB/.test(text));
    t.check('and offered', await page.locator('#profiler-install').isVisible());
  } else {
    await t.eventually('the version the engine builds in, with no viewer for this computer', state, (text) => /Tracy 0\.15\.0.*publishes no viewer/.test(text));
  }
  await close();

  await t.menu('run', 'Profile with Tracy');
  await t.eventually('Profile with Tracy says which viewer it needs', notices, (texts) => texts.some((text) => /Tracy 0\.15\.0/.test(text)), 10000);
  if (published) t.check('and offers to install it', await page.locator('.notice button', { hasText: 'Install Tracy' }).count() > 0);
  t.check('nothing was built', !fs.existsSync(path.join(t.project('ProfileApp'), '_build', 'Profile')));
});
