// Share Online, with stand-ins for CMake (it writes the page an app would build to) and for
// cloudflared (nothing is put online): its tab says what sharing means before anything is shared,
// builds the web version when there is none, and gives a link that opens the app; the web version
// run again is under the same link. Closing the tab asks first; stopping, closing it, reloading
// the window and opening another project each end it. What goes wrong is told in words.
import fs from 'node:fs';
import path from 'node:path';
import { artifacts, e2e, glistApp } from '../common.mjs';
import { alive, fakeHost, fakeRuns, installFakeCloudflared } from '../fake-cloudflared.mjs';

await e2e({
  clipboard: true,
  setup: (w, t) => {
    // The stand-ins are shell scripts.
    if (process.platform === 'win32') t.skip('the stand-ins need a shell');
    const write = (file, text, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { mode }); };
    glistApp(w, 'ShareApp');
    glistApp(w, 'OtherApp');
    installFakeCloudflared(w.studio);
    const sdk = path.join(w.studio, 'emsdk');
    write(path.join(sdk, 'upstream', 'emscripten', 'cmake', 'Modules', 'Platform', 'Emscripten.cmake'), '');
    write(path.join(sdk, '.emscripten'), '');
    write(path.join(w.plugins, 'gipWebGL', 'CMakeLists.txt'), '');
    write(path.join(w.root, 'web-template', 'ShareApp.html'), '<!doctype html><html><head></head><body><div class="emscripten_border"><canvas id="canvas"></canvas></div><script async src="ShareApp.js"></script></body></html>');
    write(path.join(w.root, 'web-template', 'ShareApp.js'), "Module.onRuntimeInitialized(); console.log('the first');");
    write(path.join(sdk, 'node', '1', 'bin', 'cmake'), `#!/bin/sh\nif [ "$1" = --build ]; then sleep 1; cp "${path.join(w.root, 'web-template')}"/* "$2"/; fi\n`, 0o755);
  },
}, async (t) => {
  const { page, w } = t;
  const standIn = path.join(w.studio, 'cloudflared-stand-in');
  const behave = (mode) => fs.writeFileSync(path.join(standIn, 'mode'), mode);
  const run = () => fakeRuns(standIn).at(-1);
  const running = () => Boolean(run() && alive(run().pid));
  const view = page.locator('.share-page');
  const title = () => view.locator('h1').innerText().catch(() => '');
  const tabs = () => page.locator('.editor-tab .tab-label').allInnerTexts();
  const press = (label) => view.locator('button', { hasText: label }).click();
  const link = `https://${fakeHost}`;
  const share = async (name) => {
    await press('Start Sharing');
    return t.eventually(name, title, (text) => text === 'ShareApp is online', 20000);
  };
  await t.openProject('ShareApp');

  await t.menu('run', 'Share Online');
  await t.eventually('it opens in a tab', tabs, (names) => names.includes('Share Online'));
  const text = await view.innerText();
  t.check('which says first what it means', /This puts your app on the internet/.test(text) && /Anyone who has the link/.test(text) && /nothing private/i.test(text), text);
  t.check('about this app', !/[{}]/.test(text) && /ShareApp runs from this computer/.test(text), text);
  t.check('with nothing to download, as it is installed', !/downloaded, about/.test(text), text);
  t.check('and shares nothing yet', !run() && !fs.existsSync(path.join(t.project('ShareApp'), '_build', 'Web')));
  await page.screenshot({ path: path.join(artifacts, 'before.png') });

  await press('Start Sharing');
  await t.eventually('it builds the web version first', () => view.locator('.share-steps .now').innerText().catch(() => ''), (now) => /Build the web version/.test(now));
  await page.screenshot({ path: path.join(artifacts, 'steps.png') });
  await t.eventually('and is online', title, (now) => now === 'ShareApp is online', 20000);
  t.check('with the app in a tab behind it', (await tabs()).includes('ShareApp') && await view.isVisible());
  t.check('its link is there', await view.locator('.share-link input').inputValue() === link && await view.locator('.share-code').isVisible());
  t.check('and reached', await view.locator('.share-trouble').count() === 0);
  await page.screenshot({ path: path.join(artifacts, 'online.png') });
  await press('Copy Link');
  await t.eventually('Copy Link copies it', () => page.evaluate(() => navigator.clipboard.readText()), (copied) => copied === link);
  const app = async (file = '') => (await fetch(`${run().url}/${file}`)).text();
  t.check('the link gives the app', /ShareApp\.js/.test(await app()) && /the first/.test(await app('ShareApp.js')));
  t.check('and none of the build\'s other files', (await fetch(`${run().url}/glist-studio-tab.html`)).status === 404);

  // Run again, the same link has the new one.
  const first = run();
  fs.writeFileSync(path.join(w.root, 'web-template', 'ShareApp.js'), "Module.onRuntimeInitialized(); console.log('the second');");
  await t.menu('run', 'Run Web Version');
  await t.eventually('the web version run again is under the same link', () => app('ShareApp.js'), (now) => /the second/.test(now), 15000);
  t.check('through the same tunnel', run().pid === first.pid && running());
  await t.eventually('the app\'s own tab says it is shared', () => page.locator('.web-app-bar button', { hasText: 'Shared Online' }).count(), (count) => count === 1);
  await page.locator('.web-app-bar button', { hasText: 'Shared Online' }).click();
  await t.eventually('and leads back', title, (now) => now === 'ShareApp is online');

  // Closing asks, and ends it.
  const close = page.locator('.editor-tab', { hasText: 'Share Online' }).locator('.tab-close');
  await close.click();
  await t.confirm(false);
  t.check('not closed when told not to', running() && await view.isVisible());
  await close.click();
  await t.confirm();
  await t.eventually('closed, it is over', running, (now) => !now);
  t.check('and its tab is gone', !(await tabs()).includes('Share Online'));

  // Stopped with the button; shared again without another build.
  await page.locator('.web-app-bar button', { hasText: 'Share Online' }).click();
  await share('shared again from the app\'s tab');
  await press('Stop Sharing');
  await t.eventually('Stop Sharing ends it', running, (now) => !now);
  await t.eventually('and the tab is as it was', title, (now) => /^Let others try ShareApp/.test(now));
  await t.eventually('with its copies gone', () => fs.existsSync(path.join(t.project('ShareApp'), '_build', 'WebShare')), (there) => !there);

  // What goes wrong is told, and can be tried again.
  behave('blocked');
  await press('Start Sharing');
  await t.eventually('stuck, it can be cancelled', () => view.locator('.share-steps .now').innerText().catch(() => ''), (now) => /Get a link/.test(now), 10000);
  await press('Cancel');
  await t.eventually('which ends it', running, (now) => !now);
  t.check('with nothing to complain about', await view.locator('.share-problem').count() === 0);
  behave('elsewhere');
  await press('Start Sharing');
  await t.eventually('a tunnel to something else is refused', () => view.locator('.share-problem').innerText().catch(() => ''), (now) => /not set to share this app alone[^]*localhost:9999/.test(now), 10000);
  t.check('and ended', !running());
  await page.screenshot({ path: path.join(artifacts, 'problem.png') });
  behave('');
  await press('Try Again');
  await t.eventually('Try Again works', title, (now) => now === 'ShareApp is online', 20000);

  // Ended by itself while another tab is in front.
  await page.locator('.tree-row', { hasText: 'CMakeLists.txt' }).first().dblclick();
  await view.waitFor({ state: 'hidden' });
  behave('dies');
  await t.eventually('ended by itself, a notice says so', () => page.locator('.notice').allInnerTexts(), (notices) => notices.some((notice) => /Sharing ended by itself/.test(notice)), 10000);
  behave('');
  await page.locator('.notice button', { hasText: 'Open Share Online' }).click();
  await press('Try Again');
  await t.eventually('and leads to sharing it again', title, (now) => now === 'ShareApp is online', 20000);

  // It does not go on out of sight.
  await page.reload();
  await t.eventually('the window reloaded, it is over', running, (now) => !now, 10000);
  await page.locator('#open-project').waitFor();
  if (!await page.locator('#project-root-label', { hasText: 'SHAREAPP' }).count()) await t.openProject('ShareApp');
  await t.menu('run', 'Share Online');
  await share('shared after the reload');
  await t.openProject('OtherApp');
  await t.eventually('another project opened, it is over', running, (now) => !now);
  t.check('and its tab is gone with its project', !(await tabs()).includes('Share Online'));
});
