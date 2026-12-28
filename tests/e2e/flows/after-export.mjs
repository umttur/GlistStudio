// After an export, a tab says what was made, what it is no use for and what comes next
// (src/exported-page.ts). Here each kind there is, as an earlier export left it, opened from the
// Export dialog: its words are all filled in, its buttons open the dialog with the right choice,
// an .apk goes on a phone through a stand-in for adb, and a build number a store has seen is
// noticed. export.mjs has the tab come after an export.
import fs from 'node:fs';
import path from 'node:path';
import { artifacts, e2e, glistApp } from '../common.mjs';

const mac = process.platform === 'darwin';

await e2e({
  setup: (w) => { glistApp(w, 'AfterApp'); },
}, async (t) => {
  const { page, w } = t;
  const root = t.project('AfterApp');
  const field = (id) => page.locator(`#export-${id}`);
  const tab = page.locator('.exported-page');
  const button = (label) => tab.locator('button', { hasText: label });
  const step = (title) => tab.locator('.exported-steps li', { has: page.locator('h2', { hasText: title }) });
  const opened = () => page.locator('#export-dialog[open]').waitFor();
  const cancel = async () => { await field('cancel').click(); await page.locator('#export-dialog[open]').waitFor({ state: 'detached' }); };

  // An export of this kind, as if made before, shown by the dialog's link to it.
  const show = async (kind, files, more = {}, stores = {}) => {
    const folder = { desktop: more.system ?? 'macOS', web: 'Web', 'android-test': 'Android', 'android-own': 'Android' }[kind] ?? 'iOS';
    const made = files.map((file) => `_export/${folder}/${file}`);
    for (const file of made) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), 'app');
    }
    fs.mkdirSync(path.join(root, '_build'), { recursive: true });
    fs.writeFileSync(path.join(root, '_build', 'exported.json'), JSON.stringify({
      last: { kind, name: 'Star Hopper', id: 'com.glist.star', version: '1.2', build: 7, files: made, system: 'macOS', minimum: '14.0', processor: 'Apple silicon', ...more }, stores,
    }));
    await t.menu('run', 'Export...');
    await opened();
    await field('last').click();
    await tab.waitFor();
    const text = await tab.innerText();
    await page.screenshot({ path: path.join(artifacts, `${kind}${more.system ? `-${more.system}` : ''}.png`) });
    t.check(`${kind}: every word is filled in`, !/[{}]|undefined/.test(text) && text.includes('Version 1.2, build 7') && files.every((file) => text.includes(file)), text);
    return text;
  };
  await t.openProject('AfterApp');

  await t.menu('run', 'Export...');
  await opened();
  t.check('before any export, the dialog points to none', !(await field('last').isVisible()));
  await cancel();

  // ---- This computer and the web
  let text = await show('desktop', ['Star Hopper.app', 'Star Hopper 1.2 macOS.zip']);
  t.check('a Mac app: where it runs, and how others open it', /Apple silicon processor and macOS 14\.0 or newer/.test(text) && /Open Anyway/.test(text));
  text = await show('desktop', ['Star Hopper.app', 'Star Hopper 1.2 macOS.zip'], { universal: true, minimum: '12.0' });
  t.check('and one for every Mac says so', /every Mac, with Intel or Apple silicon, that has macOS 12\.0 or newer/.test(text));
  text = await show('desktop', ['Star Hopper', 'Star Hopper 1.2 Windows.zip'], { system: 'Windows', minimum: '', processor: 'x86-64' });
  t.check('one for Windows has other words for it', /Run anyway/.test(text) && !/Open Anyway/.test(text));
  text = await show('desktop', ['Star Hopper'], { system: 'Linux', minimum: '2.35', processor: 'x86-64' });
  t.check('one too large for an archive has none to send', /too large for one \.zip/.test(text) && await button('Open itch.io').count() === 0);
  await button('Export for the Web...').click();
  await opened();
  t.check('from there to the web', await page.locator('input[name="export-target"][value="web"]').isChecked());
  await cancel();

  text = await show('web', ['Star Hopper', 'Star Hopper 1.2 Web.zip']);
  t.check('the web version: itch.io, and nothing about its limits', /kind/.test(text) && !/500 MB/.test(text));
  text = await show('web', ['Star Hopper', 'Star Hopper 1.2 Web.zip'], { large: true });
  t.check('unless it is over them', /500 MB/.test(text));
  await button('Share Online').click();
  await page.locator('.share-start').waitFor();
  t.check('Share Online opens its tab, this one stays', await page.locator('.editor-tab', { hasText: 'Exported: Star Hopper' }).count() === 1);

  // ---- Android
  text = await show('android-test', ['Star Hopper 1.2 test.apk'], { minimum: '7.0' });
  t.check('the test key is no use for Google Play', /test key, which Google Play does not take/.test(text));
  await button('Install and Start').click();
  await t.eventually('without the Android SDK, it says so', () => step('with a cable').innerText(), (words) => /Android SDK.*was not found/s.test(words));
  if (process.platform !== 'win32') {
    const adb = path.join(w.home, ...(mac ? ['Library', 'Android', 'sdk'] : ['Android', 'Sdk']), 'platform-tools', 'adb');
    fs.mkdirSync(path.join(path.dirname(adb), '..', 'platforms'), { recursive: true });
    await button('Install and Start').click();
    await t.eventually('nor without adb', () => step('with a cable').innerText(), (words) => /SDK Platform-Tools/.test(words));
    fs.mkdirSync(path.dirname(adb));
    const said = path.join(w.root, 'adb.txt');
    const phones = path.join(w.root, 'phones.txt');
    fs.writeFileSync(phones, 'List of devices attached\n\n');
    fs.writeFileSync(adb, `#!/bin/sh\n[ "$1" = devices ] && exec cat '${phones}'\necho "$*" >> '${said}'\n[ "$3" = install ] && sleep 1 && echo Success\nexit 0\n`, { mode: 0o755 });
    await button('Install and Start').click();
    await t.eventually('no phone', () => step('with a cable').innerText(), (words) => /No phone was found/.test(words), 15000);
    fs.writeFileSync(phones, 'List of devices attached\nR58M12 device model:Pixel_9\n');
    // In a low window the tab is scrolled to it, and stays there.
    await page.setViewportSize({ width: 1100, height: 560 });
    const scrolled = () => page.evaluate(() => [...document.querySelectorAll('.exported-page')].map((each) => { let top = 0; for (let node = each; node; node = node.parentElement) top += node.scrollTop; return top; })[0]);
    await button('Install and Start').click();
    const before = await scrolled();
    await t.eventually('while it goes on, the button waits', () => button('Installing...').isDisabled().catch(() => false), Boolean);
    await t.eventually('and then says where the app is', () => step('with a cable').innerText(), (words) => /Installed and started on Pixel 9\./.test(words), 15000);
    t.check('the app is installed, then started', fs.readFileSync(said, 'utf8').includes(`-s R58M12 install -r ${path.join(root, '_export', 'Android', 'Star Hopper 1.2 test.apk')}\n-s R58M12 shell monkey -p com.glist.star `));
    t.check('where one was reading', before > 0 && await scrolled() === before, { before, now: await scrolled() });
    await page.screenshot({ path: path.join(artifacts, 'installed.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await button('Export with My Own Key...').click();
  await opened();
  t.check('from there to one\'s own key', await page.locator('input[name="export-target"][value="android"]').isChecked() && await field('key-file').isVisible());
  t.check('which says what it makes', /\.aab for Google Play/.test(await field('signing-hint').innerText()));
  t.check('no number is used yet', !(await field('build-used').isVisible()));
  await cancel();

  const stores = { ios: { version: '1.2', build: 7 }, android: { version: '1.1', build: 9 } };
  text = await show('android-own', ['Star Hopper 1.2.apk', 'Star Hopper 1.2.aab'], { minimum: '7.0', key: '/keys/star.keystore', id: 'com.example.star' }, stores);
  t.check('for Google Play: its console, the key and the next number', /Internal testing/.test(text) && text.includes('/keys/star.keystore') && /as 8 or higher/.test(text));
  t.check('and that the ID cannot stay', /com\.example/.test(await tab.locator('.exported-warning').innerText()));

  // ---- A build number stores have seen
  await t.menu('run', 'Export...');
  await opened();
  await field('build').fill('9');
  await page.locator('.export-target', { has: page.locator('input[value="desktop"]') }).click();
  t.check('no store, no word on the number', !(await field('build-used').isVisible()));
  await page.locator('.export-target', { has: page.locator('input[value="android"]') }).click();
  await field('signing').selectOption('own');
  t.check('Google Play has seen this one, in another version', /Build 9 was already exported/.test(await field('build-used').innerText()));
  await page.screenshot({ path: path.join(artifacts, 'build-used.png') });
  await field('next-build').click();
  t.check('the next is a click away', await field('build').inputValue() === '10' && !(await field('build-used').isVisible()));
  await field('signing').selectOption('test');
  t.check('and the test key says what it is for', /Google Play does not take/.test(await field('signing-hint').innerText()));
  await cancel();

  // ---- iOS, which only a Mac exports for
  if (!mac) return;
  text = await show('simulator', ['Star Hopper 1.2 simulator.app'], { minimum: '15.0', simulator: 'iPhone 18 Pro' }, stores);
  t.check('a simulator\'s: no iPhone and no TestFlight', /runs in the iPhone 18 Pro simulator/.test(text) && /An iPhone, TestFlight and the App Store do not take it/.test(text));
  await button('Export for My Devices...').click();
  await opened();
  t.check('from there to one\'s own devices', await field('ios-for').inputValue() === 'devices' && await field('team').isVisible() && /registered with your team/.test(await field('ios-hint').innerText()));
  await cancel();
  await button('Export for TestFlight').click();
  await opened();
  t.check('or to TestFlight', await field('ios-for').inputValue() === 'store' && /archive that Xcode uploads/.test(await field('ios-hint').innerText()));
  await page.screenshot({ path: path.join(artifacts, 'to-store.png') });
  await field('version').fill('1.2');
  await field('build').fill('7');
  t.check('the App Store has seen this number', await field('build-used').isVisible());
  await field('version').fill('1.3');
  t.check('but not for a new version', !(await field('build-used').isVisible()));
  await cancel();
  text = await show('devices', ['Star Hopper 1.2 test.ipa'], { minimum: '15.0' });
  t.check('one\'s own devices: through Xcode', /Developer Mode/.test(text) && await button('Open in Xcode').count() === 1);
  text = await show('store', ['Star Hopper 1.2.ipa'], { minimum: '15.0' });
  t.check('the App Store: uploaded, tested, published', /Distribute App/.test(text) && /TestFlight/.test(text) && /for review/.test(text));
  await button('Upload with Xcode').click();
  await t.eventually('without the archive, it says so', () => page.locator('.notice').allInnerTexts(), (texts) => texts.some((each) => /no longer there|Xcode, which apps for iOS/.test(each)));
});
