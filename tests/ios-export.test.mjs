// Exports for iOS (src/ios-export.ts): Xcode found, the project's files, what of xcodebuild's
// output is shown and what went wrong read from it, the simulator chosen; and on a Mac with
// Xcode, a small app with stand-ins for the engine and gipIOS built for a simulator and archived.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';
import { exportSettings, settingsProblem } from '../src/export-settings.ts';
import {
  buildIos, clearIos, configureIos, exportIpa, findXcode, iosFiles, madeProject, needsReason, packIos, pickSimulator, propertyList, startInSimulator, teamPattern, writeIosFiles,
  xcodeOutput, xcodeProblem, xcodeTool,
} from '../src/ios-export.ts';

const run = promisify(execFile);
const root = mkdtempSync(path.join(tmpdir(), 'glist-ios-'));
const at = (...parts) => path.join(root, ...parts);
const write = (file, content) => { mkdirSync(path.dirname(at(file)), { recursive: true }); writeFileSync(at(file), content); return at(file); };
const defaults = { name: 'App', id: 'com.example.app', version: '1.0', build: 1, console: false, universal: true, orientation: 'landscape', fullscreen: true, permissions: ['internet'], reason: '' };

// A PNG of one color, without transparency.
const picture = (size) => {
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(Buffer.alloc((size * 3 + 1) * size))), part('IEND', Buffer.alloc(0))]);
};

try {
  // ---- The settings
  const settings = exportSettings({ name: 'Şarkı & Oyun', id: 'com.glist.oyun', version: '1.2', build: 7, orientation: 'landscape', permissions: ['internet', 'camera'], reason: ' To take <pictures> ' }, defaults);
  assert.equal(settings.reason, 'To take <pictures>');
  assert.equal(settingsProblem(settings), null);
  assert.equal(needsReason(settings), true);
  assert.equal(needsReason({ ...settings, permissions: ['internet', 'vibration', 'android.permission.CAMERA'] }), false);
  assert.ok(teamPattern.test('A1B2C3D4E5') && !teamPattern.test('a1b2c3d4e5') && !teamPattern.test('A1B2C3D4E'));

  // ---- Xcode: the one chosen, or another when that has no iOS
  const xcode = (name) => {
    mkdirSync(at(name, 'Contents', 'Developer', 'Platforms', 'iPhoneOS.platform'), { recursive: true });
    write(path.join(name, 'Contents', 'Developer', 'usr', 'bin', 'xcodebuild'), '');
    return at(name, 'Contents', 'Developer');
  };
  mkdirSync(at('CommandLineTools'));
  assert.equal(await findXcode({ DEVELOPER_DIR: at('CommandLineTools') }, [at('apps'), at('none')]), null);
  const [older, newer] = [xcode('apps/Xcode-26.4.app'), xcode('apps/Xcode-27.0.app')];
  mkdirSync(at('apps', 'Xcode-28.app'));
  assert.equal(await findXcode({ DEVELOPER_DIR: at('CommandLineTools') }, [at('apps')]), newer, 'the newest that is whole');
  assert.equal(await findXcode({ DEVELOPER_DIR: older }, [at('apps')]), older);

  // ---- The project's files
  const app = { settings, icons: new Map([[1024, picture(1024)]]), apple: { for: 'simulator', team: '' } };
  const text = (made, name) => String(made.get(name));
  const files = iosFiles(app);
  assert.match(text(files, 'Info.plist'), /<key>CFBundleDisplayName<\/key>\s*<string>Şarkı &amp; Oyun<\/string>/);
  assert.match(text(files, 'Info.plist'), /<key>NSCameraUsageDescription<\/key>\s*<string>To take &lt;pictures&gt;<\/string>/);
  assert.doesNotMatch(text(files, 'Info.plist'), /NSMicrophone|NSLocation|Portrait/);
  assert.match(text(files, 'Info.plist'), /<key>UIRequiresFullScreen<\/key>\s*<true\/>/);
  assert.match(text(files, 'glist-studio-ios.mm'), /prefersStatusBarHidden \{\s*return YES;/);
  assert.match(text(files, 'glist-studio-ios.cmake'), /APPICON_NAME "AppIcon"/);
  assert.equal(files.has('ExportOptions.plist'), false, 'nothing is signed for a simulator');
  const plain = iosFiles({ ...app, icons: new Map(), settings: { ...settings, orientation: 'any', fullscreen: false, permissions: [] }, apple: { for: 'store', team: 'A1B2C3D4E5' } });
  assert.match(text(plain, 'Info.plist'), /UIInterfaceOrientationPortrait<[\s\S]*UIInterfaceOrientationLandscapeLeft</);
  assert.match(text(plain, 'Info.plist'), /<key>UIRequiresFullScreen<\/key>\s*<false\/>/);
  assert.doesNotMatch(text(plain, 'Info.plist'), /UsageDescription/);
  assert.match(text(plain, 'glist-studio-ios.mm'), /prefersStatusBarHidden \{\s*return NO;/);
  assert.match(text(plain, 'glist-studio-ios.cmake'), /APPICON_NAME ""/);
  assert.ok(![...plain.keys()].some((name) => name.includes('AppIcon')));
  assert.match(text(plain, 'ExportOptions.plist'), /<string>app-store-connect<\/string>[\s\S]*<string>A1B2C3D4E5<\/string>/);
  assert.match(text(iosFiles({ ...app, apple: { for: 'devices', team: 'A1B2C3D4E5' } }), 'ExportOptions.plist'), /<string>debugging<\/string>/);
  assert.equal(propertyList({ a: [], b: {}, c: [1, true], d: { e: '<' } }).split('\n').slice(3, -2).join(''), '<dict>\t<key>a</key>\t<array/>\t<key>b</key>\t<dict/>\t<key>c</key>\t<array>\t\t<integer>1</integer>\t\t<true/>\t</array>\t<key>d</key>\t<dict>\t\t<key>e</key>\t\t<string>&lt;</string>\t</dict></dict>');

  // ---- The commands
  const place = { projectRoot: at('Game'), plugins: at('plugins'), folder: at('Game', '_build', 'iOS') };
  const has = (args, ...parts) => parts.forEach((each) => assert.ok(args.includes(each), `${each} in ${args.join(' ')}`));
  has(configureIos(app, place, 'arm64'), '--fresh', '-DPLATFORM=SIMULATORARM64', '-DGLIST_IOS_PRODUCT_NAME=SarkiOyun', '-DGLIST_IOS_DEVELOPMENT_TEAM=none', '-DGLIST_STUDIO_TEAM=', '-DCMAKE_IGNORE_PREFIX_PATH=/opt/homebrew;/opt/local;/usr/local');
  has(configureIos(app, place, 'x64'), '-DPLATFORM=SIMULATOR64');
  has(configureIos({ ...app, apple: { for: 'store', team: 'A1B2C3D4E5' } }, place, 'x64'), '-DPLATFORM=OS64', '-DGLIST_STUDIO_TEAM=A1B2C3D4E5', at('Game', '_build', 'iOS', 'Device'));
  const made = { project: at('P.xcodeproj'), scheme: 'Game' };
  has(buildIos(made, place, 'simulator'), 'build', 'CODE_SIGNING_ALLOWED=NO', 'generic/platform=iOS Simulator');
  has(buildIos(made, place, 'devices'), 'archive', '-allowProvisioningUpdates', 'generic/platform=iOS');
  assert.ok(!buildIos(made, place, 'store').includes('CODE_SIGNING_ALLOWED=NO'));
  has(exportIpa(place), '-exportArchive', '-allowProvisioningUpdates');

  // ---- xcodebuild's output
  const said = `Command line invocation:
    /Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild -project Game.xcodeproj build

ComputePackagePrebuildTargetDependencyGraph

note: Building targets in dependency order
note: Target dependency graph (2 targets)
    Target 'Game' in project 'Game'
        ➜ Explicit dependency on target 'GlistEngine' in project 'Game'

CompileC /b/Objects-normal/arm64/main.o /Games/My\\ Game/src/main.cpp normal arm64 c++ com.apple.compilers.llvm.clang.1_0.compiler (in target 'Game' from project 'Game')
    cd /Games
    
    /usr/bin/clang -x c++ -c /Games/My\\ Game/src/main.cpp
/Games/My Game/src/main.cpp:4:2: error: use of undeclared identifier 'foo'
    4 |     foo();
      |     ^
1 error generated.
note: Run script build phase 'Generate' will be run during every build
ClangStatCache /Applications/clang-stat-cache /b/x.sdkstatcache
    cd /Games
    /Applications/clang-stat-cache

PhaseScriptExecution Generate\\ shaders /b/Script.sh (in target 'GlistEngine' from project 'Game')
    /bin/sh -c /b/Script.sh
make: *** no rule

Ld /b/Game normal (in target 'Game' from project 'Game')
    /usr/bin/clang++ -o Game
Undefined symbols for architecture arm64:
  "bar()", referenced from:
      _main in main.o
ld: symbol(s) not found for architecture arm64

** BUILD FAILED **

`;
  const shown = `Compiling main.cpp
/Games/My Game/src/main.cpp:4:2: error: use of undeclared identifier 'foo'
    4 |     foo();
      |     ^
1 error generated.
make: *** no rule
Linking
Undefined symbols for architecture arm64:
  "bar()", referenced from:
      _main in main.o
ld: symbol(s) not found for architecture arm64
** BUILD FAILED **
`;
  for (const size of [1, 7, 4096]) {
    const read = xcodeOutput();
    assert.equal((said.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []).map(read).join(''), shown, `in pieces of ${size}`);
  }

  assert.equal(xcodeProblem(said), null, 'the app\'s own errors are not Xcode\'s');
  assert.deepEqual(xcodeProblem(`/b/Game.xcodeproj: error: No Accounts: Add a new account in Accounts settings. (in target 'Game' from project 'Game')\n`), { kind: 'signing', text: 'No Accounts: Add a new account in Accounts settings.' });
  assert.equal(xcodeProblem('error: exportArchive No profiles for \'com.glist.oyun\' were found\n').kind, 'signing');
  assert.equal(xcodeProblem('You have not agreed to the Xcode license agreements. Please run \'sudo xcodebuild -license\'').kind, 'license');
  assert.equal(xcodeProblem('{ platform:iOS, error:iOS 27.0 is not installed. Please download and install the platform from Xcode > Settings > Components. }').kind, 'platform');

  // ---- The simulator
  const device = (udid, name, state = 'Shutdown') => ({ udid, name, state });
  const runtime = (name) => `com.apple.CoreSimulator.SimRuntime.${name}`;
  const devices = { [runtime('iOS-9-3')]: [device('old', 'iPhone 5')], [runtime('iOS-27-0')]: [device('pad', 'iPad mini'), device('new', 'iPhone 18 Pro')], [runtime('watchOS-27-0')]: [device('watch', 'Watch', 'Booted')] };
  assert.deepEqual(pickSimulator(JSON.stringify({ devices })), { id: 'new', name: 'iPhone 18 Pro' });
  assert.equal(pickSimulator(JSON.stringify({ devices: { ...devices, [runtime('iOS-26-1')]: [device('on', 'iPad', 'Booted')] } })).id, 'on', 'one that runs comes first');
  assert.equal(pickSimulator('{"devices":{}}'), null);
  const shows = () => startInSimulator(newer, { id: 'new', name: '' }, '/x.app', settings)[1].slice(1);
  assert.deepEqual(shows(), ['-a', at('apps/Xcode-27.0.app/Contents/Applications/DeviceHub.app'), 'devices://device/open?id=new']);
  mkdirSync(path.join(newer, 'Applications', 'Simulator.app'), { recursive: true });
  assert.deepEqual(shows(), ['-a', path.join(newer, 'Applications', 'Simulator.app'), '--args', '-CurrentDeviceUDID', 'new']);

  // ---- What comes out
  write('Game/_build/iOS/ipa/SarkiOyun.ipa', 'signed');
  const store = await packIos({ ...app, apple: { for: 'store', team: 'A1B2C3D4E5' } }, place, at('Game', '_export'));
  assert.equal(store.app, at('Game', '_export', 'iOS', 'Şarkı & Oyun 1.2.ipa'));
  assert.equal(path.basename((await packIos({ ...app, apple: { for: 'devices', team: 'A1B2C3D4E5' } }, place, at('Game', '_export'))).app), 'Şarkı & Oyun 1.2 test.ipa');
  await clearIos(place);
  assert.equal(existsSync(at('Game', '_build', 'iOS', 'ipa')), false);
  await assert.rejects(packIos({ ...app, apple: { for: 'store', team: 'A1B2C3D4E5' } }, place, at('Game', '_export')), /ENOENT/);

  // An app that had another name before.
  for (const name of ['Before', 'SarkiOyun']) {
    write(`Game/_build/iOS/Simulator/Release-iphonesimulator/${name}.app/name.txt`, name);
    write(`Game/_build/iOS/Simulator/${name}.xcodeproj/xcshareddata/xcschemes/${name}.xcscheme`, '');
  }
  write('Game/_build/iOS/Simulator/CMakeCache.txt', 'CMAKE_PROJECT_NAME:STATIC=SarkiOyun\n');
  assert.equal(readFileSync(path.join((await packIos(app, place, at('Game', '_export'))).app, 'name.txt'), 'utf8'), 'SarkiOyun');
  assert.deepEqual(await madeProject(place, 'simulator'), { project: at('Game', '_build', 'iOS', 'Simulator', 'SarkiOyun.xcodeproj'), scheme: 'SarkiOyun' });

  // ---- A real one, of an app as Glist's template makes it, with little engines
  const developer = process.platform === 'darwin' ? await findXcode(process.env) : null;
  if (developer && spawnSync('cmake', ['--version']).status === 0) {
    write('plugins/gipIOS/cmake/ios.toolchain.cmake', `set(CMAKE_SYSTEM_NAME iOS)
if(PLATFORM STREQUAL "OS64")
	set(CMAKE_OSX_SYSROOT iphoneos)
	set(CMAKE_OSX_ARCHITECTURES arm64)
else()
	set(CMAKE_OSX_SYSROOT iphonesimulator)
	set(CMAKE_OSX_ARCHITECTURES ${process.arch === 'arm64' ? 'arm64' : 'x86_64'})
endif()
set(CMAKE_OSX_DEPLOYMENT_TARGET "\${DEPLOYMENT_TARGET}")
`);
    write('plugins/gipIOS/gIOSInterface.h', `#pragma once
struct gIOSWindow { static gIOSWindow* getWindow(); int getWidth(); int getHeight(); void setSize(int width, int height); };
bool isIOSVulkanRequested();
`);
    write('plugins/gipIOS/gIOSViewController.h', '#import <GLKit/GLKit.h>\n@interface gIOSViewController : GLKViewController <GLKViewControllerDelegate>\n@end\n');
    write('plugins/gipIOS/gipIOS.mm', `#import "gIOSViewController.h"
#import "gIOSInterface.h"
@implementation gIOSViewController
- (void)glkViewControllerUpdate:(GLKViewController*)controller {}
@end
gIOSWindow* gIOSWindow::getWindow() { return nullptr; }
int gIOSWindow::getWidth() { return 0; }
int gIOSWindow::getHeight() { return 0; }
void gIOSWindow::setSize(int, int) {}
bool isIOSVulkanRequested() { return false; }
`);
    write('Game/engine.cpp', 'int engine() { return 1; }\n');
    write('Game/main.mm', '#import <UIKit/UIKit.h>\nint engine();\nint main(int count, char** words) { return engine() ? UIApplicationMain(count, words, nil, nil) : 1; }\n');
    write('Game/assets/images/logo.txt', 'logo');
    write('Game/CMakeLists.txt', `cmake_minimum_required(VERSION 3.13)
set(APP_NAME GlistApp)
set(PLUGINS)
project(\${APP_NAME} CXX OBJCXX)
if(NOT PLUGINS STREQUAL "gipIOS" OR NOT GLIST_IOS_DEVELOPMENT_TEAM)
	message(FATAL_ERROR "plugins: \${PLUGINS}, team: \${GLIST_IOS_DEVELOPMENT_TEAM}")
endif()
add_library(GlistEngine STATIC engine.cpp)
add_executable(\${APP_NAME} main.mm)
set(PLUGIN "\${CMAKE_SOURCE_DIR}/../plugins/gipIOS")
set_source_files_properties(macos/GlistApp.storyboard assets/images/logo.txt PROPERTIES MACOSX_PACKAGE_LOCATION Resources/images)
target_sources(\${APP_NAME} PRIVATE \${CMAKE_SOURCE_DIR}/macos/GlistApp.storyboard assets/images/logo.txt \${PLUGIN}/gipIOS.mm)
target_include_directories(\${APP_NAME} PRIVATE \${PLUGIN})
target_link_libraries(\${APP_NAME} PRIVATE GlistEngine "-framework UIKit" "-framework GLKit" "-framework OpenGLES")
set_target_properties(\${APP_NAME} PROPERTIES XCODE_ATTRIBUTE_DEVELOPMENT_TEAM "\${GLIST_IOS_DEVELOPMENT_TEAM}" MACOSX_BUNDLE_INFO_PLIST \${CMAKE_SOURCE_DIR}/macos/Info.plist)
`);
    const env = { ...process.env, DEVELOPER_DIR: developer };
    const command = (program, args) => run(program, args, { env, maxBuffer: 50_000_000 }).catch((error) => { throw Object.assign(new Error(`${error.message.slice(0, 200)}\n${xcodeOutput()(`${error.stdout}\n`)}\n${error.stderr}`), { said: `${error.stdout}${error.stderr}` }); });
    // Each in a folder of its own, so they build side by side.
    const build = async (purpose, folder, ...more) => {
      const [own, own_app] = [{ ...place, folder: at('Game', '_build', folder) }, { ...app, apple: { for: purpose, team: '' } }];
      await writeIosFiles(own_app, own);
      await command('cmake', configureIos(own_app, own));
      const project = await madeProject(own, purpose);
      assert.equal(project.scheme, 'GlistApp');
      await command(xcodeTool(developer, 'xcodebuild'), [...buildIos(project, own, purpose), ...more]);
      return own;
    };
    try {
      const [simulated, archived] = await Promise.all([build('simulator', 'one'), build('devices', 'two', 'CODE_SIGNING_ALLOWED=NO')]);
      const packed = (await packIos(app, simulated, at('Game', '_export'))).app;
      assert.equal(path.basename(packed), 'Şarkı & Oyun 1.2 simulator.app');
      const info = JSON.parse((await run('plutil', ['-convert', 'json', '-o', '-', path.join(packed, 'Info.plist')])).stdout);
      assert.deepEqual([info.CFBundleDisplayName, info.CFBundleIdentifier, info.CFBundleShortVersionString, info.CFBundleVersion, info.MinimumOSVersion, info.CFBundleExecutable],
        ['Şarkı & Oyun', 'com.glist.oyun', '1.2', '7', '15.0', 'SarkiOyun']);
      assert.equal(info.CFBundleIcons.CFBundlePrimaryIcon.CFBundleIconName, 'AppIcon');
      assert.ok(['Assets.car', 'SarkiOyun', 'images/logo.txt'].every((name) => existsSync(path.join(packed, name))), readdirSync(packed).join(' '));
      const products = path.join(archived.folder, 'App.xcarchive', 'Products');
      assert.deepEqual([readdirSync(products), readdirSync(path.join(products, 'Applications'))], [['Applications'], ['SarkiOyun.app']], 'an archive of the app alone, which Xcode can export');
      assert.match(readFileSync(path.join(archived.folder, 'App.xcarchive', 'Info.plist'), 'latin1'), /ApplicationProperties/);
    } catch (error) {
      if (xcodeProblem(error.said ?? '')?.kind !== 'platform') throw error;
      console.log('ios export: this Xcode has no iOS, so nothing was built');
    }
  }
  console.log('ios export: files, commands, output, simulator and builds');
} finally {
  rmSync(root, { recursive: true, force: true });
}
