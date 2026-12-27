import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import {
  androidBuildsHere, androidProject, createKey, findAndroidSdk, findJdk, gradleCommand, gradleOutput, gradleProblem, keyProblem, packAndroid, writeAndroidProject,
} from '../src/android-export.ts';

// Run > Export for Android: Google's tools found, the Gradle project made of the
// settings, the key made and checked with a real keytool, and, on Linux, the
// project's CMake include with a real CMake: an app that is a program elsewhere
// becomes a library that starts at its main(). Gradle itself needs the Android
// SDK, so it is not run here. Run with jiti.

const root = mkdtempSync(path.join(tmpdir(), 'gs android test-'));
const at = (...parts) => path.join(root, ...parts);
const write = (file, content = '') => {
  mkdirSync(path.dirname(at(file)), { recursive: true });
  writeFileSync(at(file), content);
  return at(file);
};

try {
  // ---- Google's tools
  const linux = (env = {}) => ({ platform: 'linux', arch: 'x64', env, home: at('home') });
  assert.equal(findAndroidSdk(linux()), null);
  write('home/Android/Sdk/platforms/android-36/x');
  mkdirSync(at('empty'));
  assert.equal(findAndroidSdk(linux({ ANDROID_HOME: at('empty') })), at('home/Android/Sdk'), 'a folder without an SDK in it is passed over');
  write('named/platform-tools/adb');
  assert.equal(findAndroidSdk(linux({ ANDROID_HOME: at('named') })), at('named'));
  write('local/Android/Sdk/licenses/android-sdk-license');
  assert.equal(findAndroidSdk({ platform: 'win32', arch: 'x64', env: { LOCALAPPDATA: at('local') }, home: at('home') }), at('local/Android/Sdk'));

  const jdk = (folder, version, extension = '') => {
    write(`${folder}/release`, `IMPLEMENTOR="x"\nJAVA_VERSION="${version}"\n`);
    ['java', 'keytool'].forEach((name) => write(`${folder}/bin/${name}${extension}`));
    return at(folder);
  };
  const windows = { platform: 'win32', arch: 'x64', env: { ProgramFiles: at('programs'), JAVA_HOME: at('java8') }, home: at('home') };
  jdk('java8', '1.8.0_402', '.exe');
  jdk('programs/Java/jdk-11', '11.0.2', '.exe');
  assert.equal(findJdk(windows), null, 'neither runs Gradle');
  jdk('programs/Java/jdk-25', '25.0.1', '.exe');
  assert.equal(findJdk(windows), at('programs/Java/jdk-25'));
  jdk('programs/Microsoft/jdk-21', '21', '.exe');
  assert.equal(findJdk(windows), at('programs/Microsoft/jdk-21'));
  const jbr = jdk('programs/Android/Android Studio/jbr', '21.0.6', '.exe');
  assert.equal(findJdk(windows), jbr, 'Android Studio\'s first');

  assert.ok(androidBuildsHere(linux()) && androidBuildsHere({ ...linux(), platform: 'darwin', arch: 'arm64' }));
  assert.ok(!androidBuildsHere({ ...linux(), arch: 'arm64' }));

  // ---- The Gradle project
  const settings = {
    name: 'Şarkı & "Oyun" \'n', id: 'com.glist.oyun', version: '1.2', build: 7, console: false,
    orientation: 'landscape', fullscreen: true, permissions: ['internet', 'camera', 'android.permission.BLUETOOTH_CONNECT'],
  };
  write('App\'s/assets/images/a.png');
  const icons = new Map([[256, Buffer.from('small')], [512, Buffer.from('large')]]);
  const app = { settings, icons, iconColor: '#102030', projectRoot: at('App\'s'), plugins: at('plugins'), sdk: at('sdk'), cache: '/cache.cmake' };
  const project = at('App\'s/_build/Android');
  const files = androidProject(app, project);
  const text = (name) => String(files.get(name));
  assert.match(text('app/build.gradle'), /applicationId 'com\.glist\.oyun'/);
  assert.match(text('app/build.gradle'), /versionCode 7\n\s+versionName '1\.2'/);
  assert.match(text('app/build.gradle'), /assets\.srcDirs = \['.*App\\'s\/assets'\]/, 'a quote in a folder\'s name does not end the script\'s text');
  assert.ok(!text('app/build.gradle').includes('\\\\'), 'Windows paths with forward slashes');
  assert.match(text('app/build.gradle'), /ndkVersion '28\.2\.13676358'/);
  assert.match(text('app/res/values/app.xml'), /<string name="app_name" translatable="false">Şarkı &amp; \\&quot;Oyun\\&quot; \\'n<\/string>/);
  assert.match(text('app/res/values/app.xml'), /#102030/);
  const manifest = text('app/AndroidManifest.xml');
  assert.match(manifest, /screenOrientation="sensorLandscape"/);
  for (const name of ['INTERNET', 'ACCESS_NETWORK_STATE', 'CAMERA', 'BLUETOOTH_CONNECT']) assert.ok(manifest.includes(`<uses-permission android:name="android.permission.${name}" />`), name);
  assert.ok(!/VIBRATE|RECORD_AUDIO/.test(manifest));
  assert.match(manifest, /<uses-feature android:name="android\.hardware\.camera" android:required="false" \/>/);
  assert.match(text('app/java/dev/glist/android/GlistAppActivity.java'), /GlistNative\.setFullscreen\(true\)/);
  assert.match(text('app/glist-studio-android.cmake'), /include\(\[==\[\/cache\.cmake\]==\]\)/);

  const other = androidProject({ ...app, settings: { ...settings, orientation: 'any', fullscreen: false, permissions: [] }, icons: new Map(), iconColor: 'red" />', cache: null }, project);
  assert.ok(![...other.keys()].some((name) => /ic_launcher|drawable/.test(name)) && !String(other.get('app/AndroidManifest.xml')).includes('ic_launcher'), 'no icon, none named');
  assert.match(String(other.get('app/AndroidManifest.xml')), /screenOrientation="fullUser"/);
  assert.ok(!/uses-permission|RESTRICTED_RESIZABILITY/.test(String(other.get('app/AndroidManifest.xml'))));
  assert.ok(!String(other.get('app/java/dev/glist/android/GlistAppActivity.java')).includes('GlistNative'));
  assert.match(String(other.get('app/res/values/app.xml')), /#ffffff/, 'a color that is none is white');

  // A newer NDK that is there serves rather than a download; an older one or half of one does not.
  write('sdk/ndk/27.0.12077973/source.properties');
  write('sdk/ndk/30.0.1/README');
  assert.match(String(androidProject(app, project).get('app/build.gradle')), /ndkVersion '28\.2\.13676358'/);
  write('sdk/ndk/29.0.14206865/source.properties');
  write('sdk/cmake/4.1.2/bin/cmake');
  write('sdk/cmake/3.10.2.4988404/bin/cmake');
  assert.match(String(androidProject(app, project).get('app/build.gradle')), /ndkVersion '29\.0\.14206865'/);
  assert.match(String(androidProject(app, project).get('app/build.gradle')), /version '4\.1\.2'/);
  write('sdk/ndk/28.2.13676358/source.properties');
  assert.match(String(androidProject(app, project).get('app/build.gradle')), /ndkVersion '28\.2\.13676358'/);

  // Gradle's own wrapper, as Gradle publishes its checksum.
  const wrapper = path.join(import.meta.dirname, '..', 'android', 'gradle-wrapper.jar');
  assert.equal(createHash('sha256').update(readFileSync(wrapper)).digest('hex'), '497c8c2a7e5031f6aa847f88104aa80a93532ec32ee17bdb8d1d2f67a194a9c7');
  await writeAndroidProject(app, project, wrapper);
  assert.ok(existsSync(path.join(project, 'gradle/wrapper/gradle-wrapper.jar')) && existsSync(path.join(project, 'app/res/mipmap-anydpi-v26/ic_launcher.xml')));
  // Written again, only what changed is touched, and an icon that is gone goes.
  const script = path.join(project, 'app/build.gradle');
  utimesSync(script, 1000, 1000);
  await writeAndroidProject({ ...app, icons: new Map() }, project, wrapper);
  assert.equal(statSync(script).mtimeMs, 1_000_000);
  assert.ok(!existsSync(path.join(project, 'app/res/mipmap-anydpi-v26/ic_launcher.xml')) && existsSync(path.join(project, 'app/res/layout/main.xml')));

  // ---- Gradle: passwords only in its environment
  const key = { file: '/keys/a.keystore', alias: 'upload', password: 'secret word' };
  const signed = gradleCommand('/jdk', '/sdk', key);
  assert.ok(signed.args.includes('bundleRelease') && !signed.args.join(' ').includes('secret'));
  assert.deepEqual([signed.environment.JAVA_HOME, signed.environment.ANDROID_HOME, signed.environment.GLIST_STUDIO_KEY_PASSWORD, signed.environment.GLIST_STUDIO_KEY_OWN_PASSWORD], ['/jdk', '/sdk', 'secret word', 'secret word']);
  assert.equal(gradleCommand('/jdk', '/sdk', { ...key, keyPassword: 'own' }).environment.GLIST_STUDIO_KEY_OWN_PASSWORD, 'own');
  const plain = gradleCommand('/jdk', '/sdk', null);
  assert.ok(!plain.args.includes('bundleRelease') && !Object.keys(plain.environment).some((name) => name.startsWith('GLIST_STUDIO')));
  assert.equal(gradleProblem('Failed to install the following Android SDK packages as some licences have not been accepted.'), 'licenses');
  assert.equal(gradleProblem('Exception in thread "main" java.net.UnknownHostException: services.gradle.org'), 'offline');
  assert.equal(gradleProblem("main.cpp:3:1: error: unknown type name 'x'"), null);

  const readable = gradleOutput();
  assert.equal(readable('> Task :app:buildCMakeRelease[arm64-v8a]\nC/C++: [1/2] Building CXX object a.o\nC/C++: /a/main.cpp:3:1: error: no\n'), '> Task :app:buildCMakeRelease[arm64-v8a]\n[1/2] Building CXX object a.o\n/a/main.cpp:3:1: error: no\n');
  assert.equal(readable("Execution failed for task ':app'.\n> com.android.ide.common.process.ProcessException: ninja: Entering directory `/a'\n  [1/2] Building CXX object a.o\n"), "Execution failed for task ':app'.\n");
  assert.equal(readable('  /a/main.cpp:3:1: error: no\n\n* Try:\n> Run with --info\n'), '* Try:\n> Run with --info\n', 'errors once');

  // ---- What comes out of it
  write('App\'s/_build/Android/app/build/outputs/apk/release/app-release.apk', 'apk');
  write('App\'s/_build/Android/app/build/outputs/bundle/release/app-release.aab', 'aab');
  const output = at('App\'s/_export');
  const tried = await packAndroid(settings, project, output, false);
  const published = await packAndroid(settings, project, output, true);
  assert.deepEqual([tried.app, tried.archive, published.app, published.archive].map((file) => file && path.basename(file)), ["Şarkı & Oyun 'n 1.2 test.apk", null, "Şarkı & Oyun 'n 1.2.apk", "Şarkı & Oyun 'n 1.2.aab"]);
  assert.equal(readdirSync(path.join(output, 'Android')).length, 3);

  // ---- A key, with a real keytool
  const real = findJdk({ platform: process.platform, arch: process.arch, env: process.env, home: homedir() });
  if (!real) console.log('android export: no JDK here, so no key was made');
  else {
    const made = await createKey(real, at('keys'), settings, 'upload', 'secret word');
    assert.equal(path.basename(made), 'com.glist.oyun.keystore');
    if (process.platform !== 'win32') assert.equal(statSync(made).mode & 0o777, 0o600);
    assert.equal(await keyProblem(real, { file: made, alias: 'upload', password: 'secret word' }), null);
    assert.equal((await keyProblem(real, { file: made, alias: 'upload', password: 'secret' })).kind, 'password');
    assert.equal((await keyProblem(real, { file: made, alias: 'other', password: 'secret word' })).kind, 'alias');
    assert.equal((await keyProblem(real, { file: at('none'), alias: 'upload', password: 'secret word' })).kind, 'file');
    assert.equal((await keyProblem(real, { file: script, alias: 'upload', password: 'secret word' })).kind, 'other');
    assert.equal(path.basename(await createKey(real, at('keys'), settings, 'upload', 'another word')), 'com.glist.oyun-2.keystore', 'the first is never written over');
  }

  // ---- An app made of add_executable(), as a library that starts at its main(),
  // in a process that has a main() of its own for all to see. With Clang, which is all
  // Android has: GCC does not hide the app's main().
  if (process.platform === 'linux' && ['cmake', 'clang++'].every((program) => spawnSync(program, ['--version']).status === 0)) {
    const configured = (name, main) => {
      write(`${name}/CMakeLists.txt`, `cmake_minimum_required(VERSION 3.10.2)
set(APP_NAME Demo)
set(PLUGINS)
project(\${APP_NAME})
if(NOT PLUGINS STREQUAL "gipAndroid")
	message(FATAL_ERROR "plugins: \${PLUGINS}")
endif()
add_library(GlistEngine STATIC plugin.cpp)
add_executable(Tool tool.cpp)
add_executable(\${APP_NAME} WIN32 main.cpp)
target_link_libraries(\${APP_NAME} dl)
`);
      // gipAndroid's window, built into the engine, includes the app's own header.
      write(`${name}/plugin.cpp`, '#include "gApp.h"\n');
      write(`${name}/src/gApp.h`, '');
      write(`${name}/tool.cpp`, `#include <dlfcn.h>
int main(int, char** arguments) {
	void* app = dlopen(arguments[1], RTLD_NOW);
	void (*start)() = app ? (void (*)())dlsym(app, "_Z11androidMainv") : nullptr;
	if(!start) return 3;
	start();
	return 4;
}
`);
      write(`${name}/main.cpp`, main);
      const made = androidProject({ ...app, projectRoot: at(name), cache: null }, at(name, '_build'));
      const include = write(`${name}/_build/include.cmake`, String(made.get('app/glist-studio-android.cmake')));
      const source = write(`${name}/_build/start.cpp`, String(made.get('app/glist-studio-main.cpp')));
      for (const step of [
        ['-S', at(name), '-B', at(name, 'made'), `-DCMAKE_PROJECT_INCLUDE=${include}`, `-DGLIST_STUDIO_MAIN=${source}`, '-DCMAKE_EXE_LINKER_FLAGS=-rdynamic', '-DCMAKE_C_COMPILER=clang', '-DCMAKE_CXX_COMPILER=clang++'],
        ['--build', at(name, 'made')],
      ]) {
        const { status, stdout, stderr } = spawnSync('cmake', step, { encoding: 'utf8' });
        assert.equal(status, 0, `${stdout}\n${stderr}`);
      }
      return spawnSync(at(name, 'made', 'Tool'), [at(name, 'made', 'libglist_app.so')], { encoding: 'utf8' });
    };
    const older = configured('older', '#include <cstdio>\nint main(int count, char**) { std::printf("main %d", count); return 0; }\n');
    assert.deepEqual([older.stdout, older.status], ['main 1', 4]);
    const newer = configured('newer', '#include <cstdio>\nvoid androidMain() { std::printf("androidMain"); }\n');
    assert.deepEqual([newer.stdout, newer.status], ['androidMain', 4], 'an app with an androidMain() starts there');
  }
  console.log('android export: tools, project, key and start');
} finally {
  rmSync(root, { recursive: true, force: true });
}
