// The build cache: a build goes through ccache (a stand-in here, installed where the studio keeps
// it, so nothing is downloaded); Help > Repair IDE says how much it holds and how much it saved, and
// resets it; turned off in Settings, the next build leaves it out, and Repair IDE says it is off.
// Built for real, so skipped without CMake and a C++ compiler, and on Windows.
import fs from 'node:fs';
import path from 'node:path';
import { e2e, which, writeFiles } from '../common.mjs';
import { installFakeCcache } from '../fake-ccache.mjs';

let log = '';

await e2e({
  setup: (w, t) => {
    if (process.platform === 'win32') t.skip('a script cannot stand in for ccache.exe');
    if (!which('cmake') || !(which('c++') || which('g++') || which('clang++'))) t.skip('CMake or a C++ compiler is not installed');
    log = installFakeCcache(w.studio);
    writeFiles(path.join(w.projects, 'CacheApp'), {
      'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.10)\nproject(CacheApp CXX)\nadd_executable(CacheApp src/main.cpp)\n',
      'src/main.cpp': 'int main() { return 0; }\n',
    });
  },
}, async (t) => {
  const { page, w } = t;
  const compiled = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter((line) => line.endsWith('main.cpp')).length;
  const dialog = page.locator('dialog.repair-dialog[open]');
  const step = dialog.locator('.repair-step[data-check="cache"]');
  const said = async () => `${await step.getAttribute('data-state')}: ${await step.locator('.repair-message').innerText()}`;
  const cleanBuild = async () => {
    const program = path.join(t.project('CacheApp'), '_build', 'Release', 'CacheApp');
    fs.rmSync(program, { force: true });
    await t.menu('run', 'Clean Build');
    await t.eventually('it builds', () => fs.existsSync(program), Boolean, 60000);
  };

  await t.openProject('CacheApp');
  await cleanBuild();
  t.check('the build went through ccache', compiled() === 1, compiled());
  t.check('into the studio\'s folder', fs.existsSync(path.join(w.studio, 'build-cache')));

  await t.menu('help', 'Repair IDE');
  await t.eventually('Repair IDE says what it holds and saved', said, (text) => /^ok: It holds 5 MB of compiled code, and 75% /.test(text), 30000);
  await t.eventually('the checks are done', () => step.locator('button').isEnabled(), Boolean, 30000);
  await step.locator('button', { hasText: 'Reset Build Cache' }).click();
  await t.eventually('reset, it says so', said, (text) => /^fixed: It was emptied\./.test(text));
  t.check('and it is empty', !fs.existsSync(path.join(w.studio, 'build-cache')));
  await dialog.locator('.repair-close').click();

  await page.click('#open-settings');
  await page.locator('.settings-tab[data-page="build"]').click();
  t.check('on in Settings', await page.locator('#build-cache').isChecked());
  await page.locator('#build-cache').uncheck();
  await page.click('#settings-close');
  await cleanBuild();
  t.check('turned off, the build leaves it out', compiled() === 1, compiled());

  await t.menu('help', 'Repair IDE');
  await t.eventually('Repair IDE says it is off', said, (text) => /^skipped: Skipped: it is off in Settings/.test(text), 30000);
});
