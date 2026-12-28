// Something that downloads has a notice that stays until it is over and shows how far it is: here
// Emscripten, with a stand-in for its installer that writes what the real one does and waits at a
// quarter. The notice outlasts other notices and the time those are shown for, tells the file and
// the percent, and can be hidden while the work goes on; how it ended is told either way.
import fs from 'node:fs';
import path from 'node:path';
import { artifacts, e2e, glistApp } from '../common.mjs';

await e2e({
  setup: (w, t) => {
    // The stand-in is a shell script.
    if (process.platform === 'win32') t.skip('the stand-in needs a shell');
    glistApp(w, 'NoticeApp');
    const sdk = path.join(w.studio, 'emsdk');
    fs.mkdirSync(sdk, { recursive: true });
    fs.writeFileSync(path.join(sdk, 'emsdk'), `#!/bin/sh
until_there() { while [ ! -e "$1" ]; do sleep 0.05; done; }
if [ "$1" = install ]; then
  echo "Installing SDK 'releases'.."
  echo "Downloading: $PWD/downloads/wasm-binaries.tar.xz from https://example.com/wasm-binaries.tar.xz, 200000000 Bytes"
  printf ' [-------------------'
  until_there '${w.root}/go-on'
  printf -- '---------------------------------------------------------]\\n'
  echo "Unpacking '$PWD/downloads/wasm-binaries.tar.xz' to '$PWD/upstream'"
  until_there '${w.root}/finish'
  [ -e '${w.root}/fail' ] && exit 1
fi
if [ "$1" = activate ]; then mkdir -p upstream/emscripten/cmake/Modules/Platform; touch upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake .emscripten; fi
exit 0
`, { mode: 0o755 });
  },
}, async (t) => {
  const { page, w } = t;
  const working = page.locator('.notice.working');
  const texts = () => page.locator('.notice .notice-text').allInnerTexts();
  const go = (name) => fs.writeFileSync(path.join(w.root, name), '');
  const install = async () => {
    await t.menu('run', 'Run Web Version');
    await page.locator('.notice button', { hasText: 'Install Emscripten' }).click();
    await t.confirm();
  };
  await t.openProject('NoticeApp');

  await install();
  await t.eventually('installing has a notice', () => working.innerText().catch(() => ''), (text) => /Installing Emscripten/.test(text) && /25% · 50 of 200 MB · wasm-binaries\.tar\.xz/.test(text), 10000);
  t.check('with a bar a quarter full', await working.locator('progress').evaluate((bar) => bar.value) === 0.25);
  await page.screenshot({ path: path.join(artifacts, 'downloading.png') });
  await new Promise((resolve) => { setTimeout(resolve, 6500); });
  t.check('which stays, longer than others do', await working.isVisible());
  go('go-on');
  await t.eventually('then it unpacks, with no end in sight', () => working.innerText(), (text) => /Unpacking · wasm-binaries\.tar\.xz/.test(text) && !/%/.test(text));
  t.check('and the bar says so', await working.locator('progress').evaluate((bar) => bar.position) === -1);
  go('fail');
  go('finish');
  await t.eventually('failed, it says so', texts, (all) => all.some((text) => /Emscripten could not be installed/.test(text)));
  t.check('and the bar is gone', await working.count() === 0);
  for (const close of await page.locator('.notice .notice-close').all()) await close.click();

  // Once more, hidden on the way.
  ['go-on', 'finish', 'fail'].forEach((name) => fs.rmSync(path.join(w.root, name)));
  await install();
  await t.eventually('installed again, it shows again', () => working.innerText().catch(() => ''), (text) => /25%/.test(text), 10000);
  await working.locator('.notice-close').click();
  t.check('it can be hidden', await working.count() === 0);
  go('go-on');
  go('finish');
  await t.eventually('and is told once it is there', texts, (all) => all.some((text) => /Emscripten [\d.]+ is installed/.test(text)), 10000);
  t.check('without coming back before', await working.count() === 0);
});
