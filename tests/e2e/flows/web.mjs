// Run Web Version, before anything is built: without Emscripten it says so and offers to install it;
// with Emscripten (an activated SDK in the studio's folder, made here) and no gipWebGL in
// glistplugins, it says that and offers the plugin. Then, with a stand-in for CMake that writes
// the page an app would build to, the app runs in a tab: what it prints goes to the output, it goes
// on where it was after another tab was in front and on the other side, and starts over when asked,
// or when it is built again. Nothing is downloaded.
import fs from 'node:fs';
import path from 'node:path';
import { artifacts, e2e, glistApp } from '../common.mjs';

await e2e({
  setup: (w) => { glistApp(w, 'WebApp'); },
  pageErrors: false,
}, async (t) => {
  const { page, w } = t;
  const notices = () => page.locator('.notice .notice-text').allInnerTexts();
  const offered = (label) => page.locator('.notice button', { hasText: label }).count();
  const dismiss = async () => {
    for (const close of await page.locator('.notice .notice-close').all()) await close.click().catch(() => undefined);
  };
  await t.openProject('WebApp');

  await t.menu('run', 'Run Web Version');
  await t.eventually('without Emscripten, it says so', notices, (texts) => texts.some((text) => /Emscripten.*is not installed/.test(text)), 10000);
  t.check('and offers to install it', await offered('Install Emscripten') > 0);
  await dismiss();

  // An activated SDK in the studio's own folder, where it installs one.
  const sdk = path.join(w.studio, 'emsdk');
  fs.mkdirSync(path.join(sdk, 'upstream', 'emscripten', 'cmake', 'Modules', 'Platform'), { recursive: true });
  fs.writeFileSync(path.join(sdk, 'upstream', 'emscripten', 'cmake', 'Modules', 'Platform', 'Emscripten.cmake'), '');
  fs.writeFileSync(path.join(sdk, '.emscripten'), '');
  await t.menu('run', 'Run Web Version');
  await t.eventually('with Emscripten and no gipWebGL, it says that', notices, (texts) => texts.some((text) => /gipWebGL.*is not in glistplugins/.test(text)), 10000);
  t.check('and offers the plugin', await offered('Install gipWebGL') > 0);
  t.check('nothing was built', !fs.existsSync(path.join(t.project('WebApp'), '_build', 'Web')));
  await dismiss();
  t.check('no page errors', t.errors.length === 0, t.errors.join(' | '));
  // The stand-in is a shell script.
  if (process.platform === 'win32') return;

  // An app that counts its frames, tells where the pointer is pressed, and prints.
  const write = (file, text, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { mode }); };
  write(path.join(w.plugins, 'gipWebGL', 'CMakeLists.txt'), '');
  const template = path.join(w.root, 'web-template');
  write(path.join(template, 'WebApp.html'), '<!doctype html><html><head><title>Emscripten</title></head><body><div class="emscripten_border"><canvas id="canvas"></canvas></div><script async src="WebApp.js"></script></body></html>');
  const app = (name) => write(path.join(template, 'WebApp.js'), `
Module.onRuntimeInitialized();
const context = canvas.getContext('2d');
canvas.width = 640; canvas.height = 360;
window.started = Math.random(); window.frames_ = 0;
const draw = () => { frames_ += 1; context.fillStyle = 'hsl(' + frames_ % 360 + ' 60% 40%)'; context.fillRect(0, 0, 640, 360); requestAnimationFrame(draw); };
draw();
console.log(${JSON.stringify(name)} + ' says hello');
canvas.addEventListener('keydown', (event) => console.log('key ' + event.key));
canvas.addEventListener('pointerdown', () => { console.log('pressed'); setTimeout(() => { throw new Error('it broke'); }); });
`);
  app('the first');
  write(path.join(sdk, 'node', '1', 'bin', 'cmake'), `#!/bin/sh\nif [ "$1" = --build ]; then cp "${template}"/* "$2"/; fi\n`, 0o755);
  const tabs = () => page.locator('.editor-tab .tab-label').allInnerTexts();
  const output = () => page.locator('#output').innerText();
  const frame = () => page.frames().find((each) => each.url().includes('glist-studio-tab.html'));
  const inApp = (name) => frame()?.evaluate((what) => window[what], name).catch(() => undefined);

  await t.menu('run', 'Run Web Version');
  await t.eventually('the app runs in a tab', tabs, (names) => names.includes('WebApp'), 15000);
  await t.eventually('what it prints is in the output', output, (text) => text.includes('the first says hello'));
  t.check('on a page of its own, not Emscripten\'s', await frame().title() === 'WebApp' && await frame().locator('.emscripten_border').count() === 0);
  await t.eventually('it draws', () => inApp('frames_'), (frames) => frames > 5);
  await page.keyboard.press('a');
  await t.eventually('and has the keys', output, (text) => text.includes('key a'));
  await page.screenshot({ path: path.join(artifacts, 'running.png') });
  await frame().locator('#canvas').click();
  await t.eventually('an error nothing caught is told too', output, (text) => /pressed[^]*it broke/.test(text));

  // Behind another tab, and on the other side, it is the same app, not one started over.
  const started = await inApp('started');
  await page.locator('.tree-row', { hasText: 'CMakeLists.txt' }).first().dblclick();
  await t.eventually('another tab in front hides it', () => page.locator('.web-app-frame').isVisible(), (visible) => !visible);
  const behind = await inApp('frames_');
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  t.check('where it does not draw', await inApp('frames_') - behind <= 1);
  await page.locator('.editor-tab', { hasText: 'WebApp' }).click();
  await t.eventually('in front again, it goes on', () => inApp('frames_'), (frames) => frames > behind + 5);
  t.check('from where it was', await inApp('started') === started);
  await page.locator('.editor-tab', { hasText: 'WebApp' }).click({ button: 'right' });
  await page.locator('.context-item', { hasText: 'Split Right' }).click();
  await t.eventually('Split Right moves it to the other side', () => page.locator('.editor-group').nth(1).locator('.web-app-frame').isVisible(), Boolean);
  t.check('where there is one of it', (await tabs()).filter((name) => name === 'WebApp').length === 1);
  t.check('still the same app', await inApp('started') === started);
  await page.screenshot({ path: path.join(artifacts, 'beside.png') });

  // The edge between the sides, dragged over the app.
  const edge = await page.locator('.group-resizer').boundingBox();
  const side = () => page.locator('.web-app-frame').boundingBox();
  const before = await side();
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
  await page.mouse.down();
  await page.mouse.move(edge.x + 60, edge.y + 200, { steps: 5 });
  await page.mouse.move(edge.x + 150, edge.y + 200, { steps: 5 });
  await page.mouse.up();
  t.check('the edge between the sides follows the pointer over it', (await side()).width < before.width - 100, JSON.stringify([before, await side()]));

  await page.locator('.web-app-bar button', { hasText: 'Restart' }).click();
  await t.eventually('Restart starts it over', () => inApp('started'), (now) => now && now !== started);

  // Built again from the other side, it stays in its own.
  app('the second');
  await page.locator('.editor-tab', { hasText: 'CMakeLists.txt' }).click();
  await t.menu('run', 'Run Web Version');
  await t.eventually('built again, the new one runs', output, (text) => text.includes('the second says hello'), 15000);
  t.check('in the same tab', (await tabs()).filter((name) => name === 'WebApp').length === 1 && await page.locator('.editor-group').nth(1).locator('.web-app-frame').isVisible());
  await page.locator('.editor-tab', { hasText: 'WebApp' }).locator('.tab-close').click();
  await t.eventually('closed, it is gone', () => page.frames().length, (count) => count === 1);
  t.check('no error but the app\'s own', t.errors.every((message) => message === 'it broke'), t.errors.join(' | '));
});
