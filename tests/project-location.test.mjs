import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildableName, copyProject, findLocationProblem, syncedBy, unbuildableCharacter, usesEngineAbove } from '../src/project-location.ts';

// Where a project is on disk: what keeps it from building there, and the copy
// made where it builds. Run with jiti.

const templates = new URL('../glistapp-template/', import.meta.url);
const template = readFileSync(new URL('GlistApp/CMakeLists.txt', templates), 'utf8');

// Every template takes the engine from two folders above; other projects are left alone.
for (const name of readdirSync(templates)) {
  assert.ok(usesEngineAbove(readFileSync(new URL(`${name}/CMakeLists.txt`, templates), 'utf8')), name);
}
assert.ok(usesEngineAbove('add_subdirectory("${CMAKE_SOURCE_DIR}/../../GlistEngine/engine" engine)'));
assert.ok(!usesEngineAbove('project(App)\nadd_executable(App main.cpp)'));
assert.ok(!usesEngineAbove('set(TOP_DIR ${APP_DIR}/../../..)\nset(MAIN_DIR ${TOP_DIR}/GlistEngine)'));
assert.ok(!usesEngineAbove('# set(TOP_DIR ${APP_DIR}/../..)\nset(MAIN_DIR /opt/GlistEngine)'));
assert.ok(!usesEngineAbove('set(TOP_DIR ${APP_DIR}/../..)\ntarget_link_libraries(App PRIVATE GlistEngine)'));

// Characters: a space only with an engine that does not quote the header it force includes.
const unquoted = 'target_compile_options(GlistEngine PUBLIC "SHELL:-include ${GLIST_TARGET_DEFINES}")';
const quoted = 'target_compile_options(GlistEngine PUBLIC "SHELL:-include \\"${GLIST_TARGET_DEFINES}\\"")';
assert.equal(unbuildableCharacter('/a/My App', unquoted, 'linux'), ' ');
assert.equal(unbuildableCharacter('/a/My App', quoted, 'linux'), null);
assert.equal(unbuildableCharacter('/a/My App', '', 'linux'), null);
assert.equal(unbuildableCharacter('/a/A;B', quoted, 'win32'), ';');
assert.equal(unbuildableCharacter('/a/A,B', quoted, 'darwin'), ',');
assert.equal(unbuildableCharacter('C:\\a\\A,B', quoted, 'win32'), null);
assert.equal(unbuildableCharacter('/a/AppÇağrı#(1)&', unquoted, 'linux'), null);

assert.equal(buildableName('My App (1)'), 'My_App_1');
assert.equal(buildableName('Çağrı, son; hali'), 'Çağrı_son_hali');
assert.equal(buildableName('App-main'), 'App-main');
assert.equal(buildableName('_test'), '_test');
assert.equal(buildableName('(;)'), 'GlistApp');

// Synced folders, as each system tells of them.
const windows = { platform: 'win32', env: { OneDrive: 'C:\\Users\\a\\OneDrive' }, home: 'C:\\Users\\a' };
assert.equal(syncedBy('C:\\Users\\a\\OneDrive\\Desktop\\App', windows), 'OneDrive');
assert.equal(syncedBy('c:\\users\\A\\onedrive\\App', windows), 'OneDrive');
assert.equal(syncedBy('C:\\Users\\a\\OneDriveOld\\App', windows), null);
assert.equal(syncedBy('D:\\App', windows), null);
assert.equal(syncedBy('C:\\dev\\glist\\myglistapps\\App', { ...windows, env: {} }), null);
const mac = { platform: 'darwin', env: {}, home: '/Users/a' };
assert.equal(syncedBy('/Users/a/Library/CloudStorage/OneDrive-Personal/App', mac), 'OneDrive');
assert.equal(syncedBy('/Users/a/Library/CloudStorage/Dropbox/App', mac), 'Dropbox');
assert.equal(syncedBy('/Users/a/Library/Mobile Documents/com~apple~CloudDocs/App', mac), 'iCloud Drive');
assert.equal(syncedBy('/Users/a/dev/glist/myglistapps/App', mac), null);
assert.equal(syncedBy('/home/a/OneDrive/App', { platform: 'linux', env: {}, home: '/home/a' }), null);

const top = realpathSync(mkdtempSync(path.join(tmpdir(), 'glist-location-')));
try {
  const workspace = path.join(top, 'glist');
  const projects = path.join(workspace, 'myglistapps');
  const engine = path.join(workspace, 'GlistEngine', 'engine', 'CMakeLists.txt');
  const write = (file, text) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
  const project = (folder, cmake = template) => { write(path.join(folder, 'CMakeLists.txt'), cmake); return folder; };
  const system = { platform: 'linux', env: {}, home: top };
  const find = (folder, on = system) => findLocationProblem(folder, projects, on);

  const outside = project(path.join(top, 'Downloads', 'App'));
  assert.deepEqual(await find(outside), { problem: 'engine', subject: path.join(top, 'GlistEngine'), copyHelps: false }, 'no engine anywhere: a copy would not help');
  write(engine, unquoted);
  assert.deepEqual(await find(outside), { problem: 'engine', subject: path.join(top, 'GlistEngine'), copyHelps: true });
  assert.equal(await find(project(path.join(top, 'Downloads', 'Plain'), 'project(Plain)')), null, 'not a Glist project');
  assert.equal(await find(project(path.join(projects, 'Good'))), null);

  // Unzipped into a folder of its own name, it is one folder too deep.
  const nested = project(path.join(projects, 'Zip', 'Zip'));
  assert.deepEqual(await find(nested), { problem: 'engine', subject: path.join(projects, 'GlistEngine'), copyHelps: true });

  // A link in myglistapps to a project elsewhere, and the other way around.
  symlinkSync(outside, path.join(projects, 'Linked'), 'junction');
  assert.equal(await find(path.join(projects, 'Linked')), null);
  symlinkSync(path.join(projects, 'Good'), path.join(top, 'Downloads', 'Back'), 'junction');
  assert.equal(await find(path.join(top, 'Downloads', 'Back')), null);

  const spaced = project(path.join(projects, 'My App (1)'));
  assert.deepEqual(await find(spaced), { problem: 'character', subject: ' ', copyHelps: true });
  write(engine, quoted);
  assert.equal(await find(spaced), null, 'an engine that quotes the path builds it');
  const parted = project(path.join(projects, 'A,B'));
  assert.equal((await find(parted)).subject, ',');
  assert.equal(await find(parted, { ...system, platform: 'win32' }), null);

  // The projects folder in the project itself, or with the character in its own path.
  assert.equal((await findLocationProblem(outside, path.join(outside, 'glist', 'myglistapps'), system)).copyHelps, false);
  write(path.join(top, 'my glist', 'GlistEngine', 'engine', 'CMakeLists.txt'), unquoted);
  assert.equal((await findLocationProblem(outside, path.join(top, 'my glist', 'myglistapps'), system)).copyHelps, false);

  // Synced only matters where nothing worse is wrong.
  const drive = path.join(top, 'Library', 'CloudStorage', 'OneDrive-School');
  const synced = process.platform === 'win32' ? { platform: 'win32', env: { OneDrive: drive }, home: top } : { ...system, platform: 'darwin' };
  const cloud = path.join(drive, 'glist');
  write(path.join(cloud, 'GlistEngine', 'engine', 'CMakeLists.txt'), quoted);
  assert.deepEqual(await find(project(path.join(cloud, 'myglistapps', 'App')), synced), { problem: 'synced', subject: 'OneDrive', copyHelps: false });
  assert.equal((await find(project(path.join(cloud, 'App')), synced)).problem, 'engine');

  // The copy: everything but what was built, under a name that is free, the original untouched.
  write(path.join(spaced, 'src', 'main.cpp'), 'int main() {}\n');
  write(path.join(spaced, '_build', 'Release', 'CMakeCache.txt'), 'x');
  write(path.join(spaced, 'assets', '_build', 'kept.txt'), 'x');
  write(path.join(spaced, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  const copy = await copyProject(spaced, projects);
  assert.equal(copy, path.join(projects, 'My_App_1'));
  assert.equal(readFileSync(path.join(copy, 'src', 'main.cpp'), 'utf8'), 'int main() {}\n');
  assert.ok(existsSync(path.join(copy, '.git', 'HEAD')) && existsSync(path.join(copy, 'assets', '_build', 'kept.txt')));
  assert.ok(!existsSync(path.join(copy, '_build')), 'what was built stays behind');
  assert.ok(existsSync(path.join(spaced, '_build', 'Release', 'CMakeCache.txt')));
  assert.equal(await copyProject(spaced, projects), path.join(projects, 'My_App_1_2'));
  assert.equal(await copyProject(nested, projects), path.join(projects, 'Zip_2'), 'the folder around it has its name');
  assert.ok(existsSync(path.join(projects, 'Zip_2', 'CMakeLists.txt')));
  // Through a link, the project is copied and not the link.
  const unlinked = await copyProject(path.join(projects, 'Linked'), path.join(top, 'new', 'myglistapps'));
  assert.ok(existsSync(path.join(unlinked, 'CMakeLists.txt')) && realpathSync(unlinked) === unlinked);
  // A copy that fails leaves nothing behind.
  await assert.rejects(copyProject(path.join(top, 'gone'), projects));
  assert.ok(!existsSync(path.join(projects, 'gone')));
} finally {
  rmSync(top, { recursive: true, force: true });
}

console.log('Project location checks passed');
