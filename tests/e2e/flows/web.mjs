// Run in Browser, before anything is built: without Emscripten it says so and offers to install it;
// with Emscripten (an activated SDK in the studio's folder, made here) and no gipWebGL in
// glistplugins, it says that and offers the plugin. Nothing is downloaded or built.
import fs from 'node:fs';
import path from 'node:path';
import { e2e, glistApp } from '../common.mjs';

await e2e({
  setup: (w) => { glistApp(w, 'WebApp'); },
}, async (t) => {
  const { page, w } = t;
  const notices = () => page.locator('.notice .notice-text').allInnerTexts();
  const offered = (label) => page.locator('.notice button', { hasText: label }).count();
  const dismiss = async () => {
    for (const close of await page.locator('.notice .notice-close').all()) await close.click().catch(() => undefined);
  };
  await t.openProject('WebApp');

  await t.menu('run', 'Run in Browser');
  await t.eventually('without Emscripten, it says so', notices, (texts) => texts.some((text) => /Emscripten.*is not installed/.test(text)), 10000);
  t.check('and offers to install it', await offered('Install Emscripten') > 0);
  await dismiss();

  // An activated SDK in the studio's own folder, where it installs one.
  const sdk = path.join(w.studio, 'emsdk');
  fs.mkdirSync(path.join(sdk, 'upstream', 'emscripten', 'cmake', 'Modules', 'Platform'), { recursive: true });
  fs.writeFileSync(path.join(sdk, 'upstream', 'emscripten', 'cmake', 'Modules', 'Platform', 'Emscripten.cmake'), '');
  fs.writeFileSync(path.join(sdk, '.emscripten'), '');
  await t.menu('run', 'Run in Browser');
  await t.eventually('with Emscripten and no gipWebGL, it says that', notices, (texts) => texts.some((text) => /gipWebGL.*is not in glistplugins/.test(text)), 10000);
  t.check('and offers the plugin', await offered('Install gipWebGL') > 0);
  t.check('nothing was built', !fs.existsSync(path.join(t.project('WebApp'), '_build', 'Web')));
});
