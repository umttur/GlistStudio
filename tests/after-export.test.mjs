// After an export: what is kept of it (src/exported.ts), read back with care as the file is
// in the project, and an app put on connected phones (src/android-phone.ts), with a stand-in
// for adb that says what the real one says.
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findAdb, installOnPhones, installProblem, letPhonesGo, readPhones } from '../src/android-phone.ts';
import { keepExported, readExported, tooLargeForSites } from '../src/exported.ts';

const root = mkdtempSync(path.join(tmpdir(), 'glist-after-'));
const at = (...parts) => path.join(root, ...parts);
const write = (file, content) => { mkdirSync(path.dirname(at(file)), { recursive: true }); writeFileSync(at(file), content); return at(file); };

try {
  // ---- What was exported
  const project = at('Game');
  const nothing = { last: null, stores: { ios: undefined, android: undefined } };
  mkdirSync(project);
  assert.deepEqual(await readExported(project), nothing);

  const file = path.join('_export', 'Android', 'Oyun 1.2 test.apk');
  const made = { kind: 'android-test', name: 'Şarkı & Oyun', id: 'com.glist.oyun', version: '1.2', build: 7, files: [file], system: 'macOS', minimum: '7.0', processor: 'Apple silicon' };
  write(path.join('Game', file), 'apk');
  await keepExported(project, made);
  assert.deepEqual(await readExported(project), { ...nothing, last: made });

  // The numbers stores have seen stay through other exports.
  const store = { ...made, kind: 'store', files: [write('Game/_export/iOS/Oyun 1.2.ipa', 'ipa')].map((each) => path.relative(project, each)) };
  await keepExported(project, store);
  await keepExported(project, { ...made, kind: 'android-own', build: 9, key: '/keys/oyun.keystore' });
  await keepExported(project, { ...made, build: 12 });
  assert.deepEqual((await readExported(project)).stores, { ios: { version: '1.2', build: 7 }, android: { version: '1.2', build: 9 } });

  // Deleted, it is no longer the last export; the numbers are still used.
  rmSync(path.join(project, file));
  assert.deepEqual(await readExported(project), { last: null, stores: { ios: { version: '1.2', build: 7 }, android: { version: '1.2', build: 9 } } });

  // A project from someone else cannot have other files shown or installed, nor put words in adb's mouth.
  write('elsewhere.apk', 'apk');
  write(path.join('Game', file), 'apk');
  const kept = async (changes) => { write('Game/_build/exported.json', JSON.stringify({ last: { ...made, ...changes }, stores: { ios: 'x', android: { version: 1, build: 'y' } } })); return readExported(project); };
  assert.deepEqual(await kept({}), { ...nothing, last: made });
  for (const changes of [
    { files: ['../elsewhere.apk'] }, { files: [at('elsewhere.apk')] }, { files: [path.join('_export', '..', '..', 'elsewhere.apk')] }, { files: ['_export'] }, { files: [] }, { files: 'x' },
    { id: 'com.glist.oyun; reboot' }, { id: 7 }, { kind: 'other' }, { build: '7' }, { name: null },
  ]) assert.deepEqual(await kept(changes), nothing, JSON.stringify(changes));
  for (const text of ['', 'null', '[]', '{"last":[],"stores":[]}', '{']) {
    write('Game/_build/exported.json', text);
    assert.deepEqual(await readExported(project), nothing, text);
  }

  // ---- Too large for a site
  write('site/index.html', 'page');
  assert.equal(await tooLargeForSites(at('site')), false);
  truncateSync(write('site/data/game.data', ''), 200_000_001);
  assert.equal(await tooLargeForSites(at('site')), true);

  // ---- Phones
  assert.deepEqual(readPhones(`* daemon not running; starting now at tcp:5037
* daemon started successfully
List of devices attached
R58M12ABCDE            device usb:1-1 product:o1sxeea model:SM_G991B device:o1s transport_id:1
emulator-5554          offline transport_id:2\r
0A041FDD4003AB         unauthorized usb:2-1 transport_id:3
19c8b2                 no permissions (user in plugdev group; are your udev rules wrong?); see [http://developer.android.com/tools/device.html] usb:3-1

`), [
    { serial: 'R58M12ABCDE', state: 'device', name: 'SM G991B' }, { serial: 'emulator-5554', state: 'offline', name: 'emulator-5554' },
    { serial: '0A041FDD4003AB', state: 'unauthorized', name: '0A041FDD4003AB' }, { serial: '19c8b2', state: 'no permissions', name: '19c8b2' },
  ]);
  const failure = (code) => `Performing Streamed Install\nadb: failed to install app.apk: Failure [${code}: why]`;
  assert.deepEqual([
    'INSTALL_FAILED_UPDATE_INCOMPATIBLE', 'INSTALL_FAILED_VERSION_DOWNGRADE', 'INSTALL_FAILED_OLDER_SDK', 'INSTALL_FAILED_USER_RESTRICTED', 'INSTALL_FAILED_VERIFICATION_FAILURE',
    'INSTALL_FAILED_INSUFFICIENT_STORAGE', 'INSTALL_FAILED_NO_MATCHING_ABIS',
  ].map((code) => installProblem(failure(code)).kind), ['otherKey', 'newer', 'old', 'refused', 'refused', 'space', 'other']);
  assert.equal(installProblem(failure('INSTALL_FAILED_NO_MATCHING_ABIS')).message, 'adb: failed to install app.apk: Failure [INSTALL_FAILED_NO_MATCHING_ABIS: why]');

  assert.equal(findAdb(at('sdk')), null);
  if (process.platform !== 'win32') {
    // It answers "devices" with devices.txt, or with later.txt from the third time on, and writes down the rest.
    const adb = write('sdk/platform-tools/adb', `#!/bin/sh
cd '${root}'
case "$1" in
devices) echo x >> asked; [ -f later.txt ] && [ "$(wc -l < asked)" -gt 2 ] && cat later.txt || cat devices.txt ;;
*) echo "$*" >> said; case "$*" in *install*) [ -f failure.txt ] && cat failure.txt && exit 1; echo Success ;; esac ;;
esac
exit 0
`);
    chmodSync(adb, 0o755);
    assert.equal(findAdb(at('sdk')), adb);
    const install = (running = true) => {
      ['asked', 'said'].forEach((name) => rmSync(at(name), { force: true }));
      return installOnPhones(adb, '/a b/app.apk', 'com.glist.oyun', { wait: 1, tries: 6, running: async () => running });
    };
    const asked = () => readFileSync(at('asked'), 'utf8').length / 2;
    const said = () => readFileSync(at('said'), 'utf8').trim().split('\n');

    write('devices.txt', 'List of devices attached\none device model:Pixel_9\ntwo offline\nthree device model:Tab\n\n');
    assert.deepEqual(await install(), ['Pixel 9', 'Tab'], 'on each that is ready');
    const start = 'shell monkey -p com.glist.oyun -c android.intent.category.LAUNCHER 1';
    assert.deepEqual(said(), ['-s one install -r /a b/app.apk', `-s one ${start}`, '-s three install -r /a b/app.apk', `-s three ${start}`]);
    letPhonesGo();
    assert.equal(said().length, 4, 'a server that ran before is left running');

    write('failure.txt', failure('INSTALL_FAILED_UPDATE_INCOMPATIBLE'));
    await assert.rejects(install(), { kind: 'otherKey' });
    assert.equal(said().length, 1, 'nothing is started then');
    rmSync(at('failure.txt'));

    write('devices.txt', 'List of devices attached\n\n');
    await assert.rejects(install(), { kind: 'none' });
    assert.equal(asked(), 4, 'a phone is given a moment to appear');
    write('later.txt', 'List of devices attached\none device model:Pixel_9\n');
    assert.deepEqual(await install(), ['Pixel 9']);
    write('devices.txt', 'List of devices attached\none unauthorized\n');
    assert.deepEqual(await install(), ['Pixel 9'], 'allowed on the phone meanwhile');
    rmSync(at('later.txt'));
    await assert.rejects(install(), { kind: 'unauthorized' });
    assert.equal(asked(), 6);
    write('devices.txt', 'List of devices attached\none offline\n');
    await assert.rejects(install(), { kind: 'offline' });

    write('devices.txt', 'List of devices attached\none device model:Pixel_9\n');
    await install(false);
    letPhonesGo();
    for (let wait = 0; said().length < 3 && wait < 100; wait += 1) await new Promise((resolve) => { setTimeout(resolve, 30); });
    assert.equal(said().at(-1), 'kill-server', 'one that was started here is stopped');
  }
  console.log('after export: what is kept, sizes for sites, and phones');
} finally {
  rmSync(root, { recursive: true, force: true });
}
