import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { engineTracyVersion, installedTracy, installTracy, openTracy, tracyViewerFor } from '../src/tracy.ts';
import { extractZip, readZip } from '../src/zip-read.ts';

// Profiling with Tracy: the version an engine builds in, read from its
// CMakeLists.txt; the viewer of that version for each computer; zip archives
// unpacked safely; the viewer installed from a release, checked against its
// SHA-256; and opened, told to connect to the program. Run with jiti.

const root = mkdtempSync(path.join(tmpdir(), 'gs-tracy-test-'));
const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

// A zip archive as Tracy's releases are, made here: entries stored or deflated, with Unix modes.
const makeZip = (files) => {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const data = Buffer.from(file.data ?? '');
    const packed = file.store ? data : deflateRawSync(data);
    const method = file.store ? 0 : 8;
    const name = Buffer.from(file.name);
    const crc = file.crc ?? crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    parts.push(local, name, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE((3 << 8) | 20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(((file.mode ?? (file.name.endsWith('/') ? 0o40755 : 0o100644)) << 16) >>> 0, 38); entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
};
const zipFile = (name, files) => {
  const file = path.join(root, name);
  writeFileSync(file, makeZip(files));
  return file;
};

try {
  // The version from the engine's FetchContent_Declare, a comment after it or not.
  {
    const engine = (cmake) => {
      const folder = mkdtempSync(path.join(root, 'engine-'));
      mkdirSync(path.join(folder, 'engine'));
      writeFileSync(path.join(folder, 'engine', 'CMakeLists.txt'), cmake);
      return folder;
    };
    const declared = (tag) => `option(ENABLE_TRACY "Enables the tracy profiler." OFF)\nif(ENABLE_TRACY)\n\tFetchContent_Declare(\n\t    tracy\n\t    GIT_REPOSITORY https://github.com/wolfpld/tracy.git\n\t    ${tag}\n\t    GIT_SHALLOW TRUE\n\t)\nendif()\n`;
    assert.equal(engineTracyVersion(engine(declared('GIT_TAG v0.12.2  # or whatever version you want'))), '0.12.2');
    assert.equal(engineTracyVersion(engine(declared('GIT_TAG v0.15.0'))), '0.15.0');
    assert.equal(engineTracyVersion(engine('FetchContent_Declare(glm GIT_TAG 1.0.1)\n')), null, 'another library');
    assert.equal(engineTracyVersion(engine(`# ${declared('GIT_TAG v0.15.0').split('\n').join('\n# ')}`)), null, 'commented out');
    assert.equal(engineTracyVersion(path.join(root, 'nowhere')), null);
  }

  // A viewer only where Tracy publishes one.
  assert.equal(tracyViewerFor('0.15.0', 'darwin', 'arm64')?.program, 'tracy-profiler.app/Contents/MacOS/tracy-profiler');
  assert.equal(tracyViewerFor('0.15.0', 'darwin', 'x64'), null, 'Apple silicon only');
  assert.equal(tracyViewerFor('0.15.0', 'linux', 'x64')?.program, 'tracy-profiler-x86_64.AppImage');
  assert.equal(tracyViewerFor('0.15.0', 'linux', 'arm64'), null);
  assert.equal(tracyViewerFor('0.15.0', 'win32', 'arm64')?.file, 'windows-0.15.0.zip', 'x64 under emulation');
  assert.equal(tracyViewerFor('0.12.2', 'darwin', 'arm64'), null, 'Windows only before 0.14');
  assert.equal(tracyViewerFor('0.12.2', 'win32', 'x64')?.program, 'tracy-profiler.exe');
  assert.equal(tracyViewerFor('9.9.9', 'win32', 'x64'), null);

  // Zip archives: stored and deflated, folders, modes kept.
  {
    const archive = zipFile('good.zip', [
      { name: 'app/', mode: 0o40755 },
      { name: 'app/bin/run', data: '#!/bin/sh\n', mode: 0o100755 },
      { name: 'app/readme.txt', data: 'x'.repeat(5000) },
      { name: 'stored.bin', data: 'plain', store: true },
    ]);
    assert.deepEqual(readZip(readFileSync(archive)).map((entry) => [entry.name, entry.directory, entry.mode]), [
      ['app/', true, 0o40755], ['app/bin/run', false, 0o100755], ['app/readme.txt', false, 0o100644], ['stored.bin', false, 0o100644],
    ]);
    const out = path.join(root, 'good');
    await extractZip(archive, out);
    assert.equal(readFileSync(path.join(out, 'app/readme.txt'), 'utf8'), 'x'.repeat(5000));
    assert.equal(readFileSync(path.join(out, 'stored.bin'), 'utf8'), 'plain');
    if (process.platform !== 'win32') {
      assert.equal(statSync(path.join(out, 'app/bin/run')).mode & 0o777, 0o755);
      assert.equal(statSync(path.join(out, 'stored.bin')).mode & 0o777, 0o644);
    }
  }
  // What would land outside the folder, a link, damage and a file that is no zip are refused.
  for (const [name, files, problem] of [
    ['up.zip', [{ name: '../evil', data: 'x' }], /outside the folder/],
    ['deep.zip', [{ name: 'a/../../evil', data: 'x' }], /outside the folder/],
    ['absolute.zip', [{ name: '/etc/evil', data: 'x' }], /outside the folder/],
    ['drive.zip', [{ name: 'C:/evil', data: 'x' }], /outside the folder/],
    ['link.zip', [{ name: 'link', data: '/etc/passwd', mode: 0o120777 }], /a link/],
    ['damaged.zip', [{ name: 'file', data: 'hello', crc: 12345 }], /damaged/],
  ]) {
    const out = path.join(root, name.replace('.zip', ''));
    await assert.rejects(extractZip(zipFile(name, files), out), problem, name);
    assert.equal(existsSync(path.join(root, 'evil')) || existsSync('/etc/evil'), false, name);
  }
  writeFileSync(path.join(root, 'not.zip'), 'not a zip at all');
  await assert.rejects(extractZip(path.join(root, 'not.zip'), path.join(root, 'not')), /not a zip archive/);

  // Installed from a release: downloaded once, checked against its SHA-256,
  // unpacked, made runnable even when the archive keeps no modes.
  {
    const archive = makeZip([{ name: 'tracy-profiler-x86_64.AppImage', data: '#!/bin/sh\necho viewer\n', mode: 0o100644 }]);
    const sha256 = createHash('sha256').update(archive).digest('hex');
    const asked = [];
    const server = http.createServer((request, response) => {
      asked.push(request.url);
      if (request.url === '/v9.9.9/linux-9.9.9.zip') { response.writeHead(200); response.end(archive); return; }
      response.writeHead(404); response.end();
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const base = `http://127.0.0.1:${server.address().port}/`;
    try {
      const home = path.join(root, 'home');
      const viewer = { file: 'linux-9.9.9.zip', sha256, size: archive.length, program: 'tracy-profiler-x86_64.AppImage' };
      const told = [];
      assert.equal(installedTracy(home, '9.9.9', viewer), null);
      const program = await installTracy(home, '9.9.9', (progress) => told.push(progress), base, viewer);
      assert.equal(program, path.join(home, 'tracy', '9.9.9', 'tracy-profiler-x86_64.AppImage'));
      assert.equal(installedTracy(home, '9.9.9', viewer), program);
      if (process.platform !== 'win32') assert.equal(statSync(program).mode & 0o777, 0o755, 'runnable');
      assert.deepEqual(told.slice(-2), [{ part: 1, received: archive.length, total: archive.length, name: undefined }, { unpacking: true }]);
      assert.deepEqual(readdirSync(path.join(home, 'tracy')), ['9.9.9'], 'the download and the staging folder gone');
      assert.equal(await installTracy(home, '9.9.9', () => undefined, base, viewer), program);
      assert.deepEqual(asked, ['/v9.9.9/linux-9.9.9.zip'], 'downloaded once');
      // An archive that differs from the pinned SHA-256 is refused, and nothing is installed.
      const other = path.join(root, 'other-home');
      await assert.rejects(installTracy(other, '9.9.9', () => undefined, base, { ...viewer, sha256: '0'.repeat(64) }), /pinned SHA-256/);
      assert.equal(installedTracy(other, '9.9.9', viewer), null);
      // A version Tracy has no viewer of for this computer is said so.
      await assert.rejects(installTracy(other, '9.9.9', () => undefined, base, null), /has no viewer/);
    } finally {
      server.close();
    }
  }

  // Opened, told to connect to the program on this computer.
  if (process.platform !== 'win32') {
    const viewer = path.join(root, 'viewer', 'tracy-profiler');
    mkdirSync(path.dirname(viewer), { recursive: true });
    writeFileSync(viewer, '#!/bin/sh\nprintf "%s|%s|%s" "$*" "$APPIMAGE_EXTRACT_AND_RUN" "$(pwd)" > args.txt\n');
    chmodSync(viewer, 0o755);
    await openTracy(viewer, process.env);
    const said = path.join(path.dirname(viewer), 'args.txt');
    for (let tries = 0; tries < 50 && !existsSync(said); tries += 1) await wait(50);
    const [args, extract, folder] = readFileSync(said, 'utf8').split('|');
    assert.equal(args, '-a 127.0.0.1');
    assert.equal(extract, '1', 'an AppImage unpacks itself, needing no FUSE');
    assert.equal(path.basename(folder), 'viewer');
    await assert.rejects(openTracy(path.join(root, 'missing-viewer'), process.env), /ENOENT/);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('Tracy tests passed.');
