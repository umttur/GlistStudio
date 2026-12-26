import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { excludedFolders, exclusionCommand, mayExclude, powerShell, readAntivirus, rememberExclusion, setExclusion } from '../src/defender.ts';

// Having Microsoft Defender leave the Glist folder alone: which folders may be,
// the command run as administrator, and what comes back from it. On GitHub's
// Windows machines, which are thrown away after, the real thing is done and
// undone; on anyone's own computer nothing is changed. Run with jiti.

const env = {
  SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramData: 'C:\\ProgramData', USERPROFILE: 'C:\\Users\\Çağrı',
};
for (const folder of ['C:\\dev\\glist', 'D:\\glist', 'C:\\Users\\Çağrı\\dev\\glist', 'C:\\Users\\Çağrı\\Documents\\glist', 'C:\\My Work (2)\\glist-1.0+b']) {
  assert.ok(mayExclude(folder, env), folder);
}
for (const folder of [
  '', 'C:', 'C:\\', 'C:\\dev\\', 'dev\\glist', '\\\\server\\glist', 'C:/dev/glist', 'C:\\dev\\..\\Windows', 'C:\\dev\\glist.', 'C:\\dev\\glist ', 'C:\\dev\\\\glist',
  // Windows, programs, and folders that hold them.
  'C:\\Windows', 'c:\\windows\\Temp', 'C:\\Program Files\\Glist', 'C:\\Program Files (x86)', 'C:\\ProgramData\\glist',
  // A whole user folder, all of them, or one where downloads land.
  'C:\\Users', 'C:\\Users\\Çağrı', 'c:\\users\\çağrı\\downloads', 'C:\\Users\\Çağrı\\Desktop', 'C:\\Users\\Çağrı\\OneDrive', 'C:\\Users\\Çağrı\\AppData',
  // Anything that is more than a name in a command, PowerShell's other quotes too, or matches more than one folder.
  "C:\\dev'; calc; '", 'C:\\dev"glist', 'C:\\dev\u2019glist', 'C:\\dev\u201bglist', 'C:\\$env:TEMP', 'C:\\%TEMP%', 'C:\\dev`n', 'C:\\dev;x', 'C:\\dev&x', 'C:\\dev|x', 'C:\\*\\glist', 'C:\\dev\\gli?t', 'C:\\dev\nglist', 'C:\\dev,C:\\x', 'C:\\dev\\:{PathType:file}',
]) assert.ok(!mayExclude(folder, env), JSON.stringify(folder));

assert.equal(exclusionCommand('C:\\dev\\glist', true), "Add-MpPreference -ExclusionPath 'C:\\dev\\glist'");
assert.equal(exclusionCommand('C:\\dev\\glist', false), "Remove-MpPreference -ExclusionPath 'C:\\dev\\glist'");

// What runs as administrator says in plain words what it does, and is handed
// over beside the script, never inside it.
const ran = [];
const answering = (code, output = '') => async (script, variables = {}) => { ran.push({ script, variables }); return { code, output }; };
assert.equal(await setExclusion('C:\\dev\\glist', true, answering(0), env), 'done');
const [{ script, variables }] = ran;
assert.ok(!script.includes('glist') && script.includes("Verb = 'runas'") && !script.includes('"'), script);
const elevated = variables.GLIST_STUDIO_ELEVATED;
assert.ok(elevated.includes("Add-MpPreference -ExclusionPath 'C:\\dev\\glist'") && elevated.includes("-contains 'C:\\dev\\glist'"), elevated);
assert.ok(!/encoded|bypass|-file/i.test(elevated), elevated);
assert.equal(elevated.split('"').length, 3, 'one quoted argument');
assert.equal(await setExclusion('C:\\dev\\glist', false, answering(0), env), 'done');
assert.ok(ran[1].variables.GLIST_STUDIO_ELEVATED.includes("Remove-MpPreference -ExclusionPath 'C:\\dev\\glist'") && ran[1].variables.GLIST_STUDIO_ELEVATED.includes('-notcontains'));
for (const [code, outcome] of [[10, 'cancelled'], [3, 'refused'], [2, 'failed'], [11, 'failed'], [1, 'failed'], [-1, 'failed']]) {
  assert.equal(await setExclusion('C:\\dev\\glist', true, answering(code), env), outcome, String(code));
}
ran.length = 0;
assert.equal(await setExclusion('C:\\Windows', true, answering(0), env), 'failed');
assert.equal(ran.length, 0, 'nothing is run for a folder that may not be');

// What Windows says of antivirus programs, or does not.
assert.deepEqual(await readAntivirus(answering(0, '{"defender":true,"others":[]}\r\n')), { defender: true, others: [] });
assert.deepEqual(await readAntivirus(answering(0, '{"others":["Avast Antivirus"],"defender":false}')), { defender: false, others: ['Avast Antivirus'] });
assert.deepEqual(await readAntivirus(answering(-1, '')), { defender: false, others: [] });

const root = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? tmpdir(), 'glist-defender-'));
try {
  const home = path.join(root, 'studio');
  assert.deepEqual(await excludedFolders(home), []);
  await rememberExclusion(home, 'C:\\dev\\glist', true);
  await rememberExclusion(home, 'c:\\Dev\\Glist', true);
  await rememberExclusion(home, 'D:\\glist', true);
  assert.deepEqual(await excludedFolders(home), ['c:\\Dev\\Glist', 'D:\\glist'], 'once, whatever its case');
  await rememberExclusion(home, 'C:\\DEV\\glist', false);
  assert.deepEqual(await excludedFolders(home), ['D:\\glist']);
  writeFileSync(path.join(home, 'defender.json'), '{');
  assert.deepEqual(await excludedFolders(home), []);

  if (process.platform === 'win32') {
    console.log(`Antivirus here: ${JSON.stringify(await readAntivirus())}`);
    assert.equal((await powerShell('exit 7')).code, 7);
    const listed = async (folder) => (await powerShell("if ((Get-MpPreference -ErrorAction Stop).ExclusionPath -contains $env:GLIST_TEST_FOLDER) { 'yes' } else { 'no' }", { GLIST_TEST_FOLDER: folder })).output.trim();
    const folder = path.join(root, 'My Glist (1)');
    mkdirSync(folder);
    const before = process.env.GITHUB_ACTIONS === 'true' ? await listed(folder) : '';
    if (before === 'no') {
      assert.ok(mayExclude(folder), folder);
      assert.equal(await setExclusion(folder, true), 'done');
      assert.equal(await listed(folder), 'yes');
      assert.equal(await setExclusion(folder, false), 'done');
      assert.equal(await listed(folder), 'no');
      console.log('Excluded a folder from the real Microsoft Defender and undid it.');
    } else console.log('The real Microsoft Defender was left alone.');
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('Defender checks passed');
