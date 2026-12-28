import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gitRunner } from '../src/checkout-update.ts';
import { ofBytes, readEmsdkProgress, readGitProgress, steadily } from '../src/download-progress.ts';

// How far downloads are, for their notices: told once a percent, and read from
// what git writes, in any language and cut anywhere, and Emscripten's
// installer; what git says besides is kept, and told from its progress. Run with jiti.

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gs-download-progress-')));

try {
  {
    const told = [];
    const tell = steadily((progress) => told.push(progress));
    for (let received = 0; received <= 1000; received += 1) tell(ofBytes(received, 1000, 'one'));
    tell({ name: 'one', unpacking: true });
    tell({ name: 'one', unpacking: true });
    assert.equal(told.length, 102);
    assert.deepEqual([told[50], told.at(-2).part, told.at(-1)], [{ part: 0.5, received: 500, total: 1000, name: 'one' }, 1, { name: 'one', unpacking: true }]);
    assert.equal(ofBytes(1200, 1000).part, 1);
    assert.equal(ofBytes(1200, 0).part, undefined, 'a size not known');
  }

  // Git's, as it comes: each line over the one before, in pieces of any length.
  const written = (receiving, resolving, files) => [
    'remote: Enumerating objects: 302, done.        \n', 'remote: Counting objects:  50% (151/302)        \rremote: Counting objects: 100% (302/302), done.        \n',
    'remote: Total 302 (delta 1), reused 0 (delta 0), pack-reused 0 (from 0)        \n',
    `${receiving}:   0% (1/302)\r${receiving}:  50% (151/302), 12.50 MiB | 3.10 MiB/s\r${receiving}: 100% (302/302), 25.00 MiB | 3.10 MiB/s, done.\n`,
    `${resolving}: 100% (1/1), done.\n`, 'warning: a word of its own\n', `${files}: 100% (300/300), done.\n`,
  ].join('');
  for (const names of [['Receiving objects', 'Resolving deltas', 'Updating files'], ["Réception d'objets", 'Résolution des deltas', 'Mise à jour des fichiers']]) {
    for (const length of [1, 7, 10_000]) {
      const told = [];
      const reader = readGitProgress((progress) => told.push(progress));
      let kept = '';
      const text = written(...names);
      for (let at = 0; at < text.length; at += length) kept += reader.read(text.slice(at, at + length));
      kept += reader.rest();
      assert.equal(kept, 'warning: a word of its own\n', `${names[0]}, ${length} at a time`);
      assert.deepEqual(told.map(({ part }) => Math.round(part * 1000) / 1000), [0.003, 0.45, 0.9, 0.95, 1].map((part, index) => (index === 0 ? 0 : part)));
      assert.equal(told[1].received, 12.5 * 1024 ** 2);
    }
  }
  {
    const reader = readGitProgress(() => assert.fail('no progress in it'));
    assert.equal(reader.read('fatal: could not read\nPlease make') + reader.rest(), 'fatal: could not read\nPlease make');
  }

  // Emscripten's installer: curl's bar on macOS, dashes elsewhere.
  {
    const told = [];
    const read = readEmsdkProgress((progress) => told.push(progress));
    read('Resolving SDK alias 50%\nInstalling SDK..\nDownloading: /home/ada/emsdk/downloads/node-v22.tar.gz from https://exa');
    assert.deepEqual(told, [], 'not before it downloads');
    read('mple.com/node-v22.tar.gz\n');
    read('\r#####      12.5%');
    read('\r##########      50.0%\r################ 100.0%\n');
    read("Unpacking '/home/ada/emsdk/downloads/node-v22.tar.gz' to '/home/ada/emsdk/node'\nDone: 100%\n");
    read('Downloading: C:\\emsdk\\downloads\\wasm-binaries.zip from https://example.com/wasm-binaries.zip, 1000 Bytes\n [');
    read('-'.repeat(19));
    read('-'.repeat(19));
    read(`${'-'.repeat(38)}]\n`);
    assert.deepEqual(told, [
      { part: 0, name: 'node-v22.tar.gz' }, { part: 0.125, name: 'node-v22.tar.gz' }, { part: 0.5, name: 'node-v22.tar.gz' }, { part: 1, name: 'node-v22.tar.gz' }, { name: 'node-v22.tar.gz', unpacking: true },
      { part: 0, name: 'wasm-binaries.zip' }, { part: 0.25, name: 'wasm-binaries.zip', received: 250, total: 1000 },
      { part: 0.5, name: 'wasm-binaries.zip', received: 500, total: 1000 }, { part: 1, name: 'wasm-binaries.zip', received: 1000, total: 1000 },
    ]);
  }

  // Git itself, cloning with its progress asked for.
  {
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig') };
    writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Tests\n\temail = tests@example.invalid\n');
    const source = path.join(root, 'source');
    mkdirSync(source);
    for (let index = 0; index < 150; index += 1) writeFileSync(path.join(source, `file${index}`), randomBytes(2000));
    for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'First']]) execFileSync('git', args, { cwd: source, env });
    const shown = [];
    const git = gitRunner(() => env, (entry) => shown.push(entry));
    const told = [];
    const address = `file://${process.platform === 'win32' ? '/' : ''}${source.split(path.sep).join('/')}`;
    const cloned = await git(['clone', '--progress', address, path.join(root, 'copy')], root, true, (progress) => told.push(progress));
    assert.deepEqual([cloned.code, cloned.stderr], [0, ''], 'its progress is not among what it said');
    assert.ok(told.length > 50 && told.every(({ part }, index) => index === 0 || part >= told[index - 1].part), JSON.stringify(told.slice(0, 5)));
    assert.ok(told.at(-1).part >= 0.9);
    assert.deepEqual(shown.map(({ kind }) => kind), ['command'], 'nor in the Git console');
    const missing = await git(['clone', '--progress', `${address}-missing`, path.join(root, 'other')], root, true, () => undefined);
    assert.notEqual(missing.code, 0);
    assert.match(missing.stderr, /does not appear to be a git repository/, 'why it failed is');
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('Download progress tests passed.');
