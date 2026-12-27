import { execFile } from 'node:child_process';
import { existsSync, promises as fs, readdirSync, readFileSync, type Dirent } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { exportPlace, type ExportedApp } from './app-export';
import type { IconSizes } from './app-icon';
import { fileNameOf } from './export-settings';
import { newest } from './native-libraries';

// Run > Export for Android: a Gradle project made in _build/Android out of the
// export settings, which builds the app through the gipAndroid plugin
// (GlistPlugins/gipAndroid) as Glist's own Android template does, with Google's
// tools: the SDK and the JDK that Android Studio installs. The project's files
// stay as they are; it can be opened in Android Studio too. Nothing here needs
// Electron.

const run = promisify(execFile);

export const androidPlugin = 'gipAndroid';
// Google Play takes new apps from this API level on.
const targetSdk = 36;
// What gipAndroid's libraries are made for: Android 7.0.
const minSdk = 24;
const abis = ['arm64-v8a', 'x86_64'];
const androidGradlePlugin = '9.3.3';
const gradle = { version: '9.5.0', sha256: '553c78f50dafcd54d65b9a444649057857469edf836431389695608536d6b746' };
// The versions this Android Gradle plugin asks for. From NDK 28 on, libraries
// load on phones with 16 KB memory pages, which Google Play requires.
const preferred = { ndk: '28.2.13676358', cmake: '3.22.1' };
// The Java versions Gradle runs on.
const java = { oldest: 17, newest: 26 };

// ---- Google's tools

export interface Computer { platform: NodeJS.Platform; arch: string; env: NodeJS.ProcessEnv; home: string }

const inside = (folder: string | undefined, ...parts: string[]): string[] => (folder ? [path.join(folder, ...parts)] : []);
const foldersIn = (parent: string): string[] => {
  try { return readdirSync(parent).sort().reverse().map((name) => path.join(parent, name)); } catch { return []; }
};

// Where Android Studio puts the SDK, unless the environment names one.
export const findAndroidSdk = ({ platform, env, home }: Computer): string | null => [
  ...inside(env.ANDROID_HOME), ...inside(env.ANDROID_SDK_ROOT),
  ...(platform === 'win32' ? inside(env.LOCALAPPDATA, 'Android', 'Sdk') : platform === 'darwin' ? [path.join(home, 'Library', 'Android', 'sdk')] : [path.join(home, 'Android', 'Sdk')]),
].find((folder) => ['platform-tools', 'platforms', 'cmdline-tools', 'licenses'].some((part) => existsSync(path.join(folder, part)))) ?? null;

const program = (folder: string, name: string, platform: NodeJS.Platform): string => path.join(folder, 'bin', platform === 'win32' ? `${name}.exe` : name);

const javaVersion = (folder: string): number => {
  try { return Number(/^JAVA_VERSION="(\d+)/m.exec(readFileSync(path.join(folder, 'release'), 'utf8'))?.[1] ?? 0); } catch { return 0; }
};

// A JDK Gradle runs on: the one in Android Studio, or another on the computer.
export const findJdk = ({ platform, env, home }: Computer): string | null => {
  const studios = platform === 'win32'
    ? [...inside(env.ProgramFiles, 'Android', 'Android Studio'), ...inside(env.LOCALAPPDATA, 'Programs', 'Android Studio')]
    : platform === 'darwin' ? ['/Applications', path.join(home, 'Applications')].map((folder) => path.join(folder, 'Android Studio.app', 'Contents'))
      : ['/opt/android-studio', '/usr/local/android-studio', '/snap/android-studio/current', path.join(home, 'android-studio')];
  const installed = platform === 'win32'
    ? ['Eclipse Adoptium', 'Microsoft', 'Java', 'Amazon Corretto', 'Zulu'].flatMap((maker) => inside(env.ProgramFiles, maker)).flatMap(foldersIn)
    : platform === 'darwin' ? ['/Library', path.join(home, 'Library')].flatMap((folder) => foldersIn(path.join(folder, 'Java', 'JavaVirtualMachines'))).map((folder) => path.join(folder, 'Contents', 'Home'))
      : foldersIn('/usr/lib/jvm');
  const usable = (folder: string): boolean => {
    const version = javaVersion(folder);
    return version >= java.oldest && version <= java.newest && ['java', 'keytool'].every((name) => existsSync(program(folder, name, platform)));
  };
  const fromStudio = studios.map((folder) => (platform === 'darwin' ? path.join(folder, 'jbr', 'Contents', 'Home') : path.join(folder, 'jbr')));
  // Of the others, the version nearest to Android Studio's own, 21.
  const distance = (folder: string): number => Math.abs(javaVersion(folder) - 21);
  return [...fromStudio, ...inside(env.JAVA_HOME)].find(usable) ?? installed.filter(usable).sort((a, b) => distance(a) - distance(b))[0] ?? null;
};

// Google has no tools for Linux on ARM.
export const androidBuildsHere = ({ platform, arch }: Computer): boolean => !(platform === 'linux' && arch !== 'x64');

// The version of a part of the SDK: the preferred one, unless only a newer one
// is there, which saves a large download. What is not there, the build downloads.
const partVersion = (sdk: string, part: 'ndk' | 'cmake', whole: string, fits: (major: number, minor: number) => boolean): string => {
  const versions = foldersIn(path.join(sdk, part)).filter((folder) => existsSync(path.join(folder, whole))).map((folder) => path.basename(folder))
    .filter((version) => /^\d+(\.\d+)+$/.test(version));
  if (versions.includes(preferred[part])) return preferred[part];
  return newest(versions.filter((version) => fits(Number(version.split('.')[0]), Number(version.split('.')[1])))) || preferred[part];
};

// ---- The Gradle project

const groovy = (text: string): string => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const slashes = (file: string): string => file.split('\\').join('/');
const markup = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// A string resource has escapes of its own.
const stringResource = (text: string): string => markup(text.replace(/[\\'"]/g, '\\$&').replace(/^[@?]/, '\\$&'));

// What each of the form's permissions is to Android, and the hardware it
// implies, which the app does without on phones that lack it.
const permissions: Record<string, { names: string[]; features?: string[] }> = {
  internet: { names: ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'] },
  vibration: { names: ['android.permission.VIBRATE'] },
  camera: { names: ['android.permission.CAMERA'], features: ['android.hardware.camera'] },
  microphone: { names: ['android.permission.RECORD_AUDIO'], features: ['android.hardware.microphone'] },
  location: {
    names: ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
    features: ['android.hardware.location', 'android.hardware.location.gps'],
  },
};

// Android 16 turns large screens whichever way they are held, unless told not to.
const manifest = (settings: GlistExportSettings, icon: boolean): string => {
  const names = settings.permissions.flatMap((name) => permissions[name]?.names ?? [name]);
  const features = settings.permissions.flatMap((name) => permissions[name]?.features ?? []);
  const orientation = { landscape: 'sensorLandscape', portrait: 'portrait', any: 'fullUser' }[settings.orientation];
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">

    <uses-feature android:glEsVersion="0x00030000" android:required="true" />
${[...new Set(features)].map((name) => `    <uses-feature android:name="${name}" android:required="false" />\n`).join('')}${[...new Set(names)].map((name) => `    <uses-permission android:name="${name}" />\n`).join('')}
    <application
        android:allowBackup="true"
        android:enableOnBackInvokedCallback="false"
        android:hardwareAccelerated="true"
${icon ? '        android:icon="@mipmap/ic_launcher"\n' : ''}        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/GlistApp"
        tools:targetApi="33">
${settings.orientation === 'any' ? '' : '        <property android:name="android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY" android:value="true" />\n'}        <activity
            android:name="dev.glist.android.GlistAppActivity"
            android:configChanges="density|fontScale|keyboard|keyboardHidden|layoutDirection|locale|navigation|orientation|screenLayout|screenSize|smallestScreenSize|uiMode"
            android:exported="true"
            android:launchMode="singleTask"
            android:screenOrientation="${orientation}">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>

</manifest>
`;
};

// gipAndroid copies the assets out of the app, for the engine to find, when its
// version's name changed: here whenever it was installed.
const activity = (settings: GlistExportSettings): string => `package dev.glist.android;

import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Bundle;
${settings.fullscreen ? 'import dev.glist.android.lib.GlistNative;\n' : ''}
public class GlistAppActivity extends BaseGlistAppActivity {

    static {
        LIBRARY_NAME = "glist_app";
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        renewAssets();
        super.onCreate(savedInstanceState);
${settings.fullscreen ? '        GlistNative.setFullscreen(true);\n' : ''}    }

    private void renewAssets() {
        try {
            long installed = getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
            SharedPreferences preferences = getSharedPreferences(getPackageName(), MODE_PRIVATE);
            if (preferences.getLong("glist.studio.installed", 0) != installed) {
                preferences.edit().remove("glist.copy_assets").putLong("glist.studio.installed", installed).commit();
            }
        } catch (PackageManager.NameNotFoundException e) {
            throw new RuntimeException(e);
        }
    }
}
`;

// gipAndroid starts the app at androidMain(). An app without one has the
// main() it starts with everywhere else, hidden so that no other main() in the
// process takes its place.
const mainSource = `// Written by Glist Studio for its Android export.
extern "C" __attribute__((weak, visibility("hidden"))) int glistStudioMain(int, char**) __asm__("main");

__attribute__((weak)) void androidMain() {
	static char name[] = "app";
	static char* arguments[] = {name, nullptr};
	if(glistStudioMain) glistStudioMain(1, arguments);
}
`;

// Read at the end of the app's project(), as the desktop export's is
// (app-export.ts). Glist's template has made a library of the app for Android
// since 2026; in older projects add_executable() does here.
const projectInclude = (cache: string | null): string => `# Written by Glist Studio for its Android export.
get_property(glist_studio_android GLOBAL PROPERTY GLIST_STUDIO_ANDROID)
if(glist_studio_android)
	return()
endif()
set_property(GLOBAL PROPERTY GLIST_STUDIO_ANDROID ON)
list(APPEND PLUGINS ${androidPlugin})
if(NOT APP_NAME)
	set(APP_NAME "\${CMAKE_PROJECT_NAME}")
endif()
${cache ? `include([==[${cache}]==])\n` : ''}
function(add_executable name)
	if(NOT "\${name}" STREQUAL "\${APP_NAME}")
		_add_executable(\${name} \${ARGN})
		return()
	endif()
	set(sources \${ARGN})
	list(REMOVE_ITEM sources WIN32 MACOSX_BUNDLE)
	add_library(\${name} SHARED \${sources})
endfunction()

function(glist_studio_android)
	if(NOT TARGET "\${APP_NAME}")
		message(FATAL_ERROR "Glist Studio exports the app named \${APP_NAME}, and this project makes none by that name.")
	endif()
	target_sources("\${APP_NAME}" PRIVATE "\${GLIST_STUDIO_MAIN}")
	# ${androidPlugin} is built into the engine and includes the app's gApp.h.
	target_include_directories(GlistEngine PRIVATE "\${CMAKE_SOURCE_DIR}/src")
	set_property(TARGET "\${APP_NAME}" APPEND PROPERTY LINK_LIBRARIES atomic)
	set_target_properties("\${APP_NAME}" PROPERTIES PREFIX lib OUTPUT_NAME glist_app DEBUG_POSTFIX "")
endfunction()
cmake_language(DEFER DIRECTORY "\${CMAKE_SOURCE_DIR}" CALL glist_studio_android)
`;

export interface AndroidApp {
  settings: GlistExportSettings;
  icons: IconSizes;
  // What is behind the icon where a phone cuts it to a shape of its own, as #rrggbb.
  iconColor: string;
  projectRoot: string;
  // The folder the Glist plugins are in.
  plugins: string;
  sdk: string;
  // The build cache's CMake include (build-cache.ts), or null without it.
  cache: string | null;
}

const buildScript = (app: AndroidApp, folder: string): string => {
  const { settings, sdk } = app;
  const assets = path.join(app.projectRoot, 'assets');
  const file = (...parts: string[]): string => slashes(path.join(folder, 'app', ...parts));
  const ndk = partVersion(sdk, 'ndk', 'source.properties', (major) => major >= 28);
  const cmake = partVersion(sdk, 'cmake', 'bin', (major, minor) => major > 3 || (major === 3 && minor >= 22));
  return `plugins {
    id 'com.android.application'
}

// Set by Glist Studio when the app is signed with a key of your own.
def signingKey = System.getenv('GLIST_STUDIO_KEY_FILE')

android {
    // Not the app's ID: gipAndroid's code has this name in it.
    namespace 'dev.glist.glistapp'
    compileSdk ${targetSdk}
    ndkVersion ${groovy(ndk)}

    defaultConfig {
        applicationId ${groovy(settings.id)}
        minSdk ${minSdk}
        targetSdk ${targetSdk}
        versionCode ${settings.build}
        versionName ${groovy(settings.version)}
        ndk {
            abiFilters ${abis.map(groovy).join(', ')}
        }
        externalNativeBuild {
            cmake {
                arguments '-DCMAKE_BUILD_TYPE=Release', ${groovy(`-DCMAKE_PROJECT_INCLUDE=${file('glist-studio-android.cmake')}`)}, ${groovy(`-DGLIST_STUDIO_MAIN=${file('glist-studio-main.cpp')}`)}
            }
        }
    }

    sourceSets {
        main {
            manifest.srcFile 'AndroidManifest.xml'
            java.srcDirs = ['java', ${groovy(slashes(path.join(app.plugins, androidPlugin, 'java')))}]
            res.srcDirs = ['res']
            assets.srcDirs = [${existsSync(assets) ? groovy(slashes(assets)) : ''}]
        }
    }

    signingConfigs {
        if (signingKey) {
            own {
                storeFile file(signingKey)
                storePassword System.getenv('GLIST_STUDIO_KEY_PASSWORD')
                keyAlias System.getenv('GLIST_STUDIO_KEY_ALIAS')
                keyPassword System.getenv('GLIST_STUDIO_KEY_OWN_PASSWORD')
            }
        }
    }

    buildTypes {
        release {
            minifyEnabled false
            signingConfig signingConfigs[signingKey ? 'own' : 'debug']
        }
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }

    externalNativeBuild {
        cmake {
            path file(${groovy(slashes(path.join(app.projectRoot, 'CMakeLists.txt')))})
            version ${groovy(cmake)}
            buildStagingDirectory file('../cxx')
        }
    }

    androidResources {
        // Folders starting with _ come along, unlike by default.
        ignoreAssetsPattern '!.svn:!.git:!.ds_store:!thumbs.db:!desktop.ini:!*~'
    }

    lint {
        checkReleaseBuilds false
    }
}

dependencies {
    implementation 'androidx.appcompat:appcompat:1.7.1'
}
`;
};

// The Gradle project's files by their path in it, but for the wrapper's jar.
export const androidProject = (app: AndroidApp, folder: string): Map<string, string | Buffer> => {
  const icon = app.icons.get(512) ?? app.icons.get(256);
  const files = new Map<string, string | Buffer>([
    ['gradle/wrapper/gradle-wrapper.properties', `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-${gradle.version}-bin.zip
distributionSha256Sum=${gradle.sha256}
networkTimeout=30000
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`],
    ['settings.gradle', `// Written by Glist Studio for each Android export, so changes made here are lost.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = 'GlistApp'
include ':app'
`],
    ['build.gradle', `plugins {\n    id 'com.android.application' version '${androidGradlePlugin}' apply false\n}\n`],
    ['gradle.properties', `org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8
org.gradle.welcome=never
android.useAndroidX=true
# The compiler's progress, as in the studio's other builds.
android.native.buildOutput=verbose
`],
    ['app/build.gradle', buildScript(app, folder)],
    ['app/AndroidManifest.xml', manifest(app.settings, Boolean(icon))],
    ['app/glist-studio-android.cmake', projectInclude(app.cache)],
    ['app/glist-studio-main.cpp', mainSource],
    ['app/java/dev/glist/android/GlistAppActivity.java', activity(app.settings)],
    ['app/res/layout/main.xml', `<?xml version="1.0" encoding="utf-8"?>
<RelativeLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent">

    <dev.glist.android.GlistSurfaceView
        android:id="@+id/surfaceview"
        android:layout_width="match_parent"
        android:layout_height="match_parent" />
</RelativeLayout>
`],
    ['app/res/values/app.xml', `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name" translatable="false">${stringResource(app.settings.name)}</string>
    <color name="icon_background">${/^#[0-9a-f]{6}$/i.test(app.iconColor) ? app.iconColor : '#ffffff'}</color>
    <style name="GlistApp" parent="Theme.AppCompat.NoActionBar">
        <item name="android:windowBackground">@android:color/black</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
    </style>
</resources>
`],
  ]);
  if (icon) {
    files.set('app/res/mipmap-xxxhdpi/ic_launcher.png', app.icons.get(256) ?? icon);
    files.set('app/res/drawable-nodpi/icon.png', icon);
    // The part of an icon every phone shows is the middle two thirds.
    files.set('app/res/drawable/icon_foreground.xml', '<?xml version="1.0" encoding="utf-8"?>\n<inset xmlns:android="http://schemas.android.com/apk/res/android" android:drawable="@drawable/icon" android:inset="16.67%" />\n');
    files.set('app/res/mipmap-anydpi-v26/ic_launcher.xml', `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/icon_background" />
    <foreground android:drawable="@drawable/icon_foreground" />
</adaptive-icon>
`);
  }
  return files;
};

// The project written into its folder, where only what changed is written, so
// Gradle builds only that again, and what an earlier one had and this one does not goes.
export const writeAndroidProject = async (app: AndroidApp, folder: string, wrapper: string): Promise<void> => {
  const files = androidProject(app, folder);
  files.set('gradle/wrapper/gradle-wrapper.jar', await fs.readFile(wrapper));
  const resources = path.join(folder, 'app', 'res');
  const before = await fs.readdir(resources, { recursive: true, withFileTypes: true }).catch((): Dirent[] => []);
  for (const entry of before.filter((each) => each.isFile())) {
    const file = path.join(entry.parentPath, entry.name);
    if (!files.has(slashes(path.relative(folder, file)))) await fs.rm(file);
  }
  for (const [name, content] of files) {
    const file = path.join(folder, ...name.split('/'));
    const data = Buffer.from(content);
    if ((await fs.readFile(file).catch((): null => null))?.equals(data)) continue;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  }
};

// ---- The build

// Gradle, which its wrapper downloads the first time, run by Java itself:
// with a key, for phones and for Google Play, or for phones only.
export const gradleCommand = (jdk: string, sdk: string, key: GlistSigningKey | null): { program: string; args: string[]; environment: Record<string, string> } => ({
  program: program(jdk, 'java', process.platform),
  args: [
    '-Xmx64m', '-classpath', path.join('gradle', 'wrapper', 'gradle-wrapper.jar'), 'org.gradle.wrapper.GradleWrapperMain',
    '--no-daemon', '--console=plain', 'assembleRelease', ...(key ? ['bundleRelease'] : []),
  ],
  environment: {
    JAVA_HOME: jdk, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk,
    ...(key ? {
      GLIST_STUDIO_KEY_FILE: key.file, GLIST_STUDIO_KEY_ALIAS: key.alias,
      GLIST_STUDIO_KEY_PASSWORD: key.password, GLIST_STUDIO_KEY_OWN_PASSWORD: key.keyPassword || key.password,
    } : {}),
  },
});

// Gradle's output as that of the studio's other builds: the compiler's lines
// without the mark before each, and once, though Gradle repeats all of them
// under what went wrong.
export const gradleOutput = (): ((text: string) => string) => {
  let repeating = false;
  return (text) => text.split(/(?<=\n)/).filter((line) => {
    if (repeating && line.startsWith('* Try:')) repeating = false;
    if (/ProcessException: ninja: /.test(line)) repeating = true;
    return !repeating;
  }).map((line) => line.replace(/^C\/C\+\+: /, '')).join('');
};

// Why Gradle failed, when it is not the app's code.
export const gradleProblem = (output: string): 'licenses' | 'offline' | null => {
  if (/licen[cs]es? (?:have|has) not been accepted/i.test(output)) return 'licenses';
  return /UnknownHostException|NoRouteToHostException|Could not (?:GET|HEAD) 'https?:/.test(output) ? 'offline' : null;
};

export const packAndroid = async (settings: GlistExportSettings, folder: string, output: string, signed: boolean): Promise<ExportedApp> => {
  const place = await exportPlace(output, 'Android');
  const name = `${fileNameOf(settings.name)} ${settings.version}${signed ? '' : ' test'}`;
  const take = async (extension: 'apk' | 'aab', kind: string): Promise<string> => {
    const target = path.join(place, `${name}.${extension}`);
    await fs.copyFile(path.join(folder, 'app', 'build', 'outputs', kind, 'release', `app-release.${extension}`), target);
    return target;
  };
  return { app: await take('apk', 'apk'), archive: signed ? await take('aab', 'bundle') : null, libraries: [], minimum: '7.0' };
};

// ---- The key

// Passwords go to keytool in its environment, where other programs' lists of
// what runs do not show them.
const keytool = (jdk: string, args: string[], password: string): Promise<unknown> => run(
  program(jdk, 'keytool', process.platform), ['-J-Duser.language=en', ...args, '-storepass:env', 'GLIST_STUDIO_KEY_PASSWORD'],
  { env: { ...process.env, GLIST_STUDIO_KEY_PASSWORD: password }, windowsHide: true },
);

// What is wrong with a key, found before a build that takes minutes.
export const keyProblem = async (jdk: string, key: GlistSigningKey): Promise<{ kind: 'file' | 'password' | 'alias' | 'other'; text: string } | null> => {
  if (!existsSync(key.file)) return { kind: 'file', text: '' };
  try {
    await keytool(jdk, ['-list', '-keystore', key.file, '-alias', key.alias], key.password);
    return null;
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    const text = `${stdout}${stderr}`.trim() || (error as Error).message;
    return { kind: /password was incorrect|tampered with/i.test(text) ? 'password' : /alias .* does not exist/i.test(text) ? 'alias' : 'other', text };
  }
};

// A new key, good for 30 years: Google Play wants one that lasts past 2033.
export const createKey = async (jdk: string, folder: string, settings: GlistExportSettings, alias: string, password: string): Promise<string> => {
  await fs.mkdir(folder, { recursive: true });
  let file = path.join(folder, `${settings.id}.keystore`);
  for (let number = 2; existsSync(file); number += 1) file = path.join(folder, `${settings.id}-${number}.keystore`);
  await keytool(jdk, [
    '-genkeypair', '-keystore', file, '-storetype', 'PKCS12', '-alias', alias, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10950', '-dname', `CN=${settings.id}`,
  ], password);
  await fs.chmod(file, 0o600);
  return file;
};
