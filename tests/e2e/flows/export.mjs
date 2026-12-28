// Run > Export: the form starts with what the project says, says what is wrong with an app ID,
// saves the settings with the project, takes a new icon, and opens again with all of it; on a
// Mac, an app for every Mac that one library keeps from being one leads to the dialog again; for the
// web, without Emscripten, it says so. The build itself fails here, since the engine is a
// stand-in, and is told as a failed build is. For Android it asks for more, says which of
// Google's tools is missing, and with stand-ins for them exports, with a key it makes and a
// password that goes nowhere but to them. For iOS, on a Mac only, it asks for a team and a reason
// when they are needed, says when there is no Xcode, and with a stand-in for it exports for a
// simulator. tests/export.test.mjs and tests/ios-export.test.mjs export real programs.
import fs from 'node:fs';
import path from 'node:path';
import { artifacts, e2e, glistApp } from '../common.mjs';

// One red pixel, as a PNG.
const red = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

await e2e({
  setup: (w) => {
    glistApp(w, 'ExportApp', {
      'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.10.2)\nset(APP_NAME Export_App)\nproject(${APP_NAME})\nset(PLUGINS)\nif(GLIST_STUDIO_MAC_LIBRARIES)\nfind_package(sdl3 CONFIG REQUIRED)\nendif()\nmessage(FATAL_ERROR "nothing to build")\n',
    });
    // As if downloaded before, so that nothing is here.
    fs.mkdirSync(path.join(w.studio, 'mac-libraries', '1'), { recursive: true });
    fs.writeFileSync(path.join(w.studio, 'mac-libraries', '1', 'installed.json'), '{ "minimum": "12.0" }');
  },
}, async (t) => {
  const { page, w } = t;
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
  t.check('with the project', JSON.stringify(saved()) === JSON.stringify({ name: 'Şarkı & Oyun', id: 'com.glist.oyun', version: '1.2', build: 7, console: false, universal: true, orientation: 'any', fullscreen: true, permissions: ['internet'], reason: '' }));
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
  if (process.platform === 'darwin') {
    t.check('for every Mac, unless told otherwise', await field('macs').inputValue() === 'every' && /MacPorts/.test(await field('macs-hint').innerText()));
    await field('go').click();
    await t.eventually('what is not there for both processors is named', notices, (texts) => texts.some((text) => /there is no sdl3 for both/.test(text)), 30000);
    await page.locator('.notice button', { hasText: 'Export for Macs Like This One' }).click();
    await page.locator('#export-dialog[open]').waitFor();
    t.check('and leads to an export for Macs like this one', await field('macs').inputValue() === 'this' && /installed on this Mac/.test(await field('macs-hint').innerText()));
  } else t.check('which Macs it is for is asked on a Mac only', !(await field('macs').isVisible()));
  await field('go').click();
  await t.eventually('an export that does not build is told as a failed build', notices, (texts) => texts.some((text) => /Build failed/i.test(text)), 30000);
  t.check('and exports nothing', !fs.existsSync(path.join(root, '_export')));

  // ---- For Android
  const dismiss = async () => {
    const close = page.locator('.notice .notice-close');
    while (await close.count() > 0) await close.first().click({ timeout: 2000 }).catch(() => undefined);
  };
  const box = (value) => page.locator(`.export-permissions input[value="${value}"]`);
  await dismiss();
  await opened();
  t.check('a phone\'s settings show for phones only', !(await field('orientation').isVisible()));
  await page.locator('.export-target', { has: page.locator('input[value="android"]') }).click();
  t.check('and then do', await field('orientation').isVisible() && await box('internet').isChecked() && !(await field('console').isVisible()));
  await page.screenshot({ path: path.join(artifacts, 'android.png') });
  await field('orientation').selectOption('portrait');
  await box('camera').check();
  await field('other-permissions').fill('bluetooth');
  await field('save').click();
  await t.eventually('a permission that is none, said in the dialog', () => field('message').innerText(), (text) => /full names/.test(text));
  await field('other-permissions').fill('android.permission.BLUETOOTH_CONNECT');
  await field('go').click();
  await t.eventually('without the Android SDK, it says so', notices, (texts) => texts.some((text) => /Android SDK.*was not found/s.test(text)), 10000);
  t.check('and offers Android Studio', await page.locator('.notice button', { hasText: 'Get Android Studio' }).count() > 0);
  t.check('saved with the project', JSON.stringify([saved().orientation, saved().permissions]) === JSON.stringify(['portrait', ['internet', 'camera', 'android.permission.BLUETOOTH_CONNECT']]));

  // Stand-ins where Android Studio puts its own: a java that writes down what Gradle was given and leaves
  // what Gradle would, and a keytool that makes a file.
  const mac = process.platform === 'darwin';
  const sdk = mac ? path.join(w.home, 'Library', 'Android', 'sdk') : path.join(w.home, 'Android', 'Sdk');
  fs.mkdirSync(path.join(sdk, 'platforms'), { recursive: true });
  const jdk = mac ? path.join(w.home, 'Applications', 'Android Studio.app', 'Contents', 'jbr', 'Contents', 'Home') : path.join(w.home, 'android-studio', 'jbr');
  fs.mkdirSync(path.join(jdk, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(jdk, 'release'), 'JAVA_VERSION="21.0.6"\n');
  const given = path.join(w.root, 'given.txt');
  fs.writeFileSync(path.join(jdk, 'bin', 'java'), `#!/bin/sh
echo "$PWD|$*|$GLIST_STUDIO_KEY_FILE|$GLIST_STUDIO_KEY_ALIAS|$GLIST_STUDIO_KEY_PASSWORD" > '${given}'
mkdir -p app/build/outputs/apk/release app/build/outputs/bundle/release
echo apk > app/build/outputs/apk/release/app-release.apk
echo aab > app/build/outputs/bundle/release/app-release.aab
echo 'C/C++: [1/1] Building CXX object main.cpp.o'
`, { mode: 0o755 });
  fs.writeFileSync(path.join(jdk, 'bin', 'keytool'), `#!/bin/sh
while [ $# -gt 0 ]; do
	case "$1" in -genkeypair) make=1 ;; -keystore) file="$2" ;; esac
	shift
done
[ -z "$make" ] || echo key > "$file"
`, { mode: 0o755 });

  await dismiss();
  await opened();
  t.check('Android stays chosen', await field('orientation').isVisible() && await field('orientation').inputValue() === 'portrait');
  await field('go').click();
  await t.eventually('without gipAndroid, it says so', notices, (texts) => texts.some((text) => /gipAndroid.*is not in glistplugins/.test(text)), 10000);
  t.check('and offers it', await page.locator('.notice button', { hasText: 'Install gipAndroid' }).count() > 0);
  fs.mkdirSync(path.join(w.plugins, 'gipAndroid'), { recursive: true });
  fs.writeFileSync(path.join(w.plugins, 'gipAndroid', 'CMakeLists.txt'), '');

  await dismiss();
  await opened();
  await field('go').click();
  const after = page.locator('.exported-page');
  await t.eventually('with them, it exports with the test key, and a tab says what for', () => after.innerText({ timeout: 1000 }).catch(() => ''), (text) => /Oyun 1\.2 test\.apk.*test key/s.test(text), 30000);
  t.check('where exports go', fs.existsSync(path.join(root, '_export', 'Android', 'Şarkı & Oyun 1.2 test.apk')));
  t.check('through a project of its own', fs.readFileSync(given, 'utf8').startsWith(`${path.join(root, '_build', 'Android')}|`));
  t.check('with the icon', fs.existsSync(path.join(root, '_build', 'Android', 'app', 'res', 'mipmap-xxxhdpi', 'ic_launcher.png'))
    && /#ff0000/.test(fs.readFileSync(path.join(root, '_build', 'Android', 'app', 'res', 'values', 'app.xml'), 'utf8')));
  await t.eventually('the compiler\'s lines as they are', () => page.locator('#output').innerText(), (text) => /^\[1\/1\] Building CXX/m.test(text));

  await dismiss();
  await opened();
  t.check('no key of one\'s own is asked for yet', !(await field('key-file').isVisible()));
  await field('signing').selectOption('own');
  await field('go').click();
  t.check('without a key file, it does not start', await page.locator('#export-dialog[open]').count() === 1);
  await field('key-password').fill('short');
  await field('new-key').click();
  await t.eventually('a password too short for a key', () => field('message').innerText(), (text) => /6 or more/.test(text));
  await field('key-password').fill('correct horse');
  await field('new-key').click();
  const key = path.join(w.glist, 'keys', 'com.glist.oyun.keystore');
  await t.eventually('a new key is made in the Glist folder', () => field('key-file').inputValue(), (value) => value === key);
  await page.screenshot({ path: path.join(artifacts, 'key.png') });
  await field('go').click();
  await t.eventually('and the app signed with it', () => after.innerText(), (text) => /Oyun 1\.2\.aab.*signed with your key/s.test(text), 30000);
  t.check('which the tab says to keep', (await after.innerText()).includes(key));
  t.check('Gradle is given the key and its password', fs.readFileSync(given, 'utf8').includes(`bundleRelease|${key}|upload|correct horse`));
  t.check('the password is not in the output', !(await page.locator('#output').innerText()).includes('correct horse'));
  t.check('nor kept anywhere', !fs.readFileSync(path.join(root, 'export.json'), 'utf8').includes('correct horse')
    && !(await page.evaluate(() => JSON.stringify(window.localStorage))).includes('correct horse'));
  await dismiss();
  await opened();
  t.check('that Google Play had this build number is noticed', /Build 7 was already/.test(await field('build-used').innerText()));
  t.check('the key is remembered, its password asked again', await field('key-file').inputValue() === key && await field('key-password').inputValue() === '');

  // ---- For iOS, which only a Mac exports for
  t.check('iOS is there on a Mac only', await field('ios').isVisible() === mac);
  if (!mac) return;
  await field('ios').click();
  t.check('Android\'s own fields go', !(await box('internet').isVisible()) && !(await field('other-permissions').isVisible()) && !(await field('signing').isVisible()));
  t.check('the camera needs a reason, a simulator no team', await field('reason').isVisible() && !(await field('team').isVisible()));
  await field('go').click();
  t.check('without the reason, it does not start', await page.locator('#export-dialog[open]').count() === 1);
  await field('reason').fill('To take pictures');
  await field('ios-for').selectOption('store');
  await field('team').fill('a1b2c3');
  await field('go').click();
  t.check('nor with half a team', await page.locator('#export-dialog[open]').count() === 1);
  await field('team').fill('a1b2c3d4e5');
  t.check('which is written in capitals', await field('team').inputValue() === 'A1B2C3D4E5');
  await page.screenshot({ path: path.join(artifacts, 'ios.png') });
  await field('ios-for').selectOption('simulator');
  await field('go').click();
  await t.eventually('without gipIOS, it says so', notices, (texts) => texts.some((text) => /gipIOS.*is not in glistplugins/.test(text)), 10000);
  t.check('and offers it', await page.locator('.notice button', { hasText: 'Install gipIOS' }).count() > 0);
  t.check('the reason is saved with the project, the team is not', saved().reason === 'To take pictures' && !fs.readFileSync(path.join(root, 'export.json'), 'utf8').includes('A1B2C3D4E5'));
  fs.mkdirSync(path.join(w.plugins, 'gipIOS'), { recursive: true });
  fs.writeFileSync(path.join(w.plugins, 'gipIOS', 'CMakeLists.txt'), '');

  await dismiss();
  await opened();
  t.check('the team is remembered', await field('team').inputValue() === 'A1B2C3D4E5');
  await field('go').click();
  await t.eventually('a project that does not configure is told as a failed build', notices, (texts) => texts.some((text) => /Build failed/i.test(text)), 60000);
  t.check('and exports nothing for iOS', !fs.existsSync(path.join(root, '_export', 'iOS')));
});
