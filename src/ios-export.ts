import { execFile } from 'node:child_process';
import { existsSync, promises as fs, readdirSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { exportPlace, markupText, writeFiles, type ExportedApp } from './app-export';
import type { IconSizes } from './app-icon';
import { fileNameOf, plainFileName } from './export-settings';
import { installedPrefixes } from './mac-libraries';
import { newest } from './native-libraries';

// Run > Export for iOS, on a Mac: an Xcode project made in _build/iOS by CMake,
// which builds the app through the gipIOS plugin (GlistPlugins/gipIOS) with
// what the export settings say, for a simulator on this Mac, or signed by Xcode
// for the team's devices or the App Store. The project's files stay as they
// are, and the made one can be opened in Xcode. Nothing here needs Electron.

const run = promisify(execFile);

export const iosPlugin = 'gipIOS';
// The oldest iOS Xcode 27 builds for.
export const oldestIos = '15.0';
export const teamPattern = /^[A-Z0-9]{10}$/;

type Purpose = GlistAppleExport['for'];
const kindOf = (purpose: Purpose): 'Simulator' | 'Device' => (purpose === 'simulator' ? 'Simulator' : 'Device');

// ---- Xcode

const hasIos = (developer: string): boolean => existsSync(path.join(developer, 'Platforms', 'iPhoneOS.platform')) && existsSync(path.join(developer, 'usr', 'bin', 'xcodebuild'));

// The Developer folder of an Xcode that builds for iOS: the chosen one, or, when
// that is the command line tools, another that is installed.
export const findXcode = async (env: NodeJS.ProcessEnv, applications = ['/Applications', path.join(env.HOME ?? '', 'Applications')]): Promise<string | null> => {
  const chosen = env.DEVELOPER_DIR || await run('/usr/bin/xcode-select', ['-p']).then(({ stdout }) => stdout.trim(), () => '');
  if (chosen && hasIos(chosen)) return chosen;
  const installed = applications.flatMap((folder) => {
    try { return readdirSync(folder).filter((name) => /^Xcode.*\.app$/i.test(name)).sort().reverse().map((name) => path.join(folder, name, 'Contents', 'Developer')); } catch { return []; }
  });
  return installed.find(hasIos) ?? null;
};
export const xcodeTool = (developer: string, name: 'xcodebuild' | 'simctl'): string => path.join(developer, 'usr', 'bin', name);
export const openXcode = async (developer: string, project: string): Promise<void> => {
  await run('/usr/bin/open', ['-a', path.dirname(path.dirname(developer)), project]);
};

// ---- The project

type Property = string | number | boolean | Property[] | { [key: string]: Property };
const property = (value: Property, indent = '\t'): string => {
  if (typeof value === 'string') return `<string>${markupText(value)}</string>`;
  if (typeof value === 'number') return `<integer>${value}</integer>`;
  if (typeof value === 'boolean') return `<${value}/>`;
  const lines = Array.isArray(value) ? value.map((each) => `${indent}${property(each, `${indent}\t`)}\n`)
    : Object.entries(value).map(([key, each]) => `${indent}<key>${markupText(key)}</key>\n${indent}${property(each, `${indent}\t`)}\n`);
  const tag = Array.isArray(value) ? 'array' : 'dict';
  return lines.length === 0 ? `<${tag}/>` : `<${tag}>\n${lines.join('')}${indent.slice(1)}</${tag}>`;
};
export const propertyList = (value: { [key: string]: Property }): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
${property(value)}
</plist>
`;

// What of the form's permissions iOS shows a reason for. It asks for no others.
const reasons: Record<string, string> = {
  camera: 'NSCameraUsageDescription', microphone: 'NSMicrophoneUsageDescription', location: 'NSLocationWhenInUseUsageDescription',
};
export const needsReason = (settings: GlistExportSettings): boolean => settings.permissions.some((name) => name in reasons);

const ways = { portrait: 'UIInterfaceOrientationPortrait', left: 'UIInterfaceOrientationLandscapeLeft', right: 'UIInterfaceOrientationLandscapeRight', down: 'UIInterfaceOrientationPortraitUpsideDown' };
const orientations: Record<GlistExportSettings['orientation'], { phone: string[]; tablet: string[] }> = {
  landscape: { phone: [ways.left, ways.right], tablet: [ways.left, ways.right] },
  portrait: { phone: [ways.portrait], tablet: [ways.portrait, ways.down] },
  any: { phone: [ways.portrait, ways.left, ways.right], tablet: [ways.portrait, ways.down, ways.left, ways.right] },
};

const infoPlist = (settings: GlistExportSettings): string => propertyList({
  CFBundleDevelopmentRegion: 'en',
  CFBundleDisplayName: settings.name,
  CFBundleExecutable: '$(EXECUTABLE_NAME)',
  CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
  CFBundleInfoDictionaryVersion: '6.0',
  CFBundleName: settings.name,
  CFBundlePackageType: 'APPL',
  CFBundleShortVersionString: settings.version,
  CFBundleVersion: String(settings.build),
  LSRequiresIPhoneOS: true,
  ...Object.fromEntries(settings.permissions.filter((name) => name in reasons).map((name) => [reasons[name], settings.reason])),
  UIApplicationSceneManifest: {
    UIApplicationSupportsMultipleScenes: false,
    UISceneConfigurations: { UIWindowSceneSessionRoleApplication: [{ UISceneConfigurationName: 'Default', UISceneDelegateClassName: 'GlistStudioScene' }] },
  },
  UILaunchScreen: { UIColorName: 'LaunchBackground' },
  // Without it, an iPad takes only apps that turn every way.
  UIRequiresFullScreen: settings.orientation !== 'any',
  UIStatusBarHidden: settings.fullscreen,
  UIStatusBarStyle: 'UIStatusBarStyleLightContent',
  UISupportedInterfaceOrientations: orientations[settings.orientation].phone,
  'UISupportedInterfaceOrientations~ipad': orientations[settings.orientation].tablet,
});

// Apps built with the iOS 27 SDK start only with a scene, which gipIOS does not
// have: this one shows gipIOS's view and passes on what its app delegate waits
// for. The view is as the one in Glist's storyboard.
const sceneSource = (settings: GlistExportSettings): string => `// Written by Glist Studio for its iOS export.
#import <UIKit/UIKit.h>

#import "gIOSInterface.h"
#import "gIOSViewController.h"

@interface GlistStudioViewController : gIOSViewController
@property(nonatomic) CGRect place;
@end

@implementation GlistStudioViewController

- (void)loadView {
	GLKView* view = [[GLKView alloc] initWithFrame:self.place];
	view.delegate = self;
	view.drawableDepthFormat = GLKViewDrawableDepthFormat24;
	view.drawableStencilFormat = GLKViewDrawableStencilFormat8;
	view.multipleTouchEnabled = YES;
	view.enableSetNeedsDisplay = NO;
	view.opaque = NO;
	view.contentMode = UIViewContentModeCenter;
	self.view = view;
}

// gipIOS tells the engine of a new size with Vulkan only.
- (void)viewDidLayoutSubviews {
	[super viewDidLayoutSubviews];
	if(isIOSVulkanRequested()) return;
	const CGFloat scale = self.view.contentScaleFactor;
	const int width = static_cast<int>(self.view.bounds.size.width * scale);
	const int height = static_cast<int>(self.view.bounds.size.height * scale);
	gIOSWindow* window = gIOSWindow::getWindow();
	if(window && width > 0 && height > 0 && (width != window->getWidth() || height != window->getHeight())) window->setSize(width, height);
}

- (BOOL)prefersStatusBarHidden {
	return ${settings.fullscreen ? 'YES' : 'NO'};
}

- (UIStatusBarStyle)preferredStatusBarStyle {
	return UIStatusBarStyleLightContent;
}

- (BOOL)prefersHomeIndicatorAutoHidden {
	return ${settings.fullscreen ? 'YES' : 'NO'};
}

@end

@interface GlistStudioScene : UIResponder<UIWindowSceneDelegate>
@property(strong, nonatomic) UIWindow* window;
@end

@implementation GlistStudioScene

- (void)scene:(UIScene*)scene willConnectToSession:(UISceneSession*)session options:(UISceneConnectionOptions*)options {
	self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene*)scene];
	self.window.backgroundColor = UIColor.blackColor;
	GlistStudioViewController* controller = [[GlistStudioViewController alloc] init];
	controller.place = self.window.bounds;
	self.window.rootViewController = controller;
	[self.window makeKeyAndVisible];
}

- (void)sceneDidBecomeActive:(UIScene*)scene {
	[UIApplication.sharedApplication.delegate applicationDidBecomeActive:UIApplication.sharedApplication];
}

- (void)sceneWillResignActive:(UIScene*)scene {
	[UIApplication.sharedApplication.delegate applicationWillResignActive:UIApplication.sharedApplication];
}

- (void)sceneWillEnterForeground:(UIScene*)scene {
	[UIApplication.sharedApplication.delegate applicationWillEnterForeground:UIApplication.sharedApplication];
}

- (void)sceneDidEnterBackground:(UIScene*)scene {
	[UIApplication.sharedApplication.delegate applicationDidEnterBackground:UIApplication.sharedApplication];
}

@end
`;

// Read at the end of the app's project(); what it changes on the app's target
// waits until the whole project is read. Glist's template has its own storyboard
// and Info.plist, in place of which these go.
const projectInclude = (icon: boolean): string => `# Written by Glist Studio for its iOS export.
get_property(glist_studio_ios GLOBAL PROPERTY GLIST_STUDIO_IOS)
if(glist_studio_ios)
	return()
endif()
set_property(GLOBAL PROPERTY GLIST_STUDIO_IOS ON)
list(APPEND PLUGINS ${iosPlugin})
if(NOT APP_NAME)
	set(APP_NAME "\${CMAKE_PROJECT_NAME}")
endif()
add_compile_definitions(GLES_SILENCE_DEPRECATION)
# An archive has the app only, not the engine's library too.
set(CMAKE_XCODE_ATTRIBUTE_SKIP_INSTALL YES)

function(glist_studio_ios)
	if(NOT TARGET "\${APP_NAME}")
		message(FATAL_ERROR "Glist Studio exports the app named \${APP_NAME}, and this project makes none by that name.")
	endif()
	get_target_property(sources "\${APP_NAME}" SOURCES)
	list(FILTER sources EXCLUDE REGEX "GlistApp\\\\.storyboard$")
	set_property(TARGET "\${APP_NAME}" PROPERTY SOURCES "\${sources}")
	set(assets "\${CMAKE_CURRENT_FUNCTION_LIST_DIR}/Images.xcassets")
	target_sources("\${APP_NAME}" PRIVATE "\${assets}" "\${CMAKE_CURRENT_FUNCTION_LIST_DIR}/glist-studio-ios.mm")
	set_source_files_properties("\${assets}" TARGET_DIRECTORY "\${APP_NAME}" PROPERTIES MACOSX_PACKAGE_LOCATION Resources)
	set_target_properties("\${APP_NAME}" PROPERTIES
		MACOSX_BUNDLE ON
		MACOSX_BUNDLE_INFO_PLIST "\${CMAKE_CURRENT_FUNCTION_LIST_DIR}/Info.plist"
		XCODE_GENERATE_SCHEME ON
		XCODE_ATTRIBUTE_ASSETCATALOG_COMPILER_APPICON_NAME "${icon ? 'AppIcon' : ''}"
		XCODE_ATTRIBUTE_CODE_SIGN_STYLE Automatic
		XCODE_ATTRIBUTE_DEVELOPMENT_TEAM "\${GLIST_STUDIO_TEAM}"
		XCODE_ATTRIBUTE_INSTALL_PATH "$(LOCAL_APPS_DIR)"
		XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER "\${GLIST_IOS_PRODUCT_BUNDLE_IDENTIFIER}"
		XCODE_ATTRIBUTE_PRODUCT_NAME "\${GLIST_IOS_PRODUCT_NAME}"
		XCODE_ATTRIBUTE_SKIP_INSTALL NO
		XCODE_ATTRIBUTE_TARGETED_DEVICE_FAMILY "1,2"
	)
	set_property(TARGET "\${APP_NAME}" PROPERTY XCODE_ATTRIBUTE_DEBUG_INFORMATION_FORMAT[variant=Release] dwarf-with-dsym)
endfunction()
cmake_language(DEFER DIRECTORY "\${CMAKE_SOURCE_DIR}" CALL glist_studio_ios)
`;

const catalog = (more: object): string => `${JSON.stringify({ ...more, info: { author: 'xcode', version: 1 } }, null, 2)}\n`;

export interface IosApp { settings: GlistExportSettings; icons: IconSizes; apple: GlistAppleExport }

// How -exportArchive signs: for the team's own devices, or for the App Store.
const exportOptions = ({ apple }: IosApp): string => propertyList({
  method: apple.for === 'store' ? 'app-store-connect' : 'debugging',
  destination: 'export',
  signingStyle: 'automatic',
  teamID: apple.team,
  // The build number is the form's.
  manageAppVersionAndBuildNumber: false,
});

export const iosFiles = (app: IosApp): Map<string, string | Buffer> => {
  const icon = app.icons.get(1024);
  return new Map<string, string | Buffer>([
    ['glist-studio-ios.cmake', projectInclude(Boolean(icon))],
    ['glist-studio-ios.mm', sceneSource(app.settings)],
    ['Info.plist', infoPlist(app.settings)],
    ['Images.xcassets/Contents.json', catalog({})],
    ['Images.xcassets/LaunchBackground.colorset/Contents.json', catalog({
      colors: [{ idiom: 'universal', color: { 'color-space': 'srgb', components: { red: '0.000', green: '0.000', blue: '0.000', alpha: '1.000' } } }],
    })],
    ...(icon ? [
      ['Images.xcassets/AppIcon.appiconset/icon.png', icon] as [string, Buffer],
      ['Images.xcassets/AppIcon.appiconset/Contents.json', catalog({ images: [{ filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }] })] as [string, string],
    ] : []),
    ...(app.apple.for === 'simulator' ? [] : [['ExportOptions.plist', exportOptions(app)] as [string, string]]),
  ]);
};

// ---- The build

export interface IosPlace {
  projectRoot: string;
  // The folder the Glist plugins are in.
  plugins: string;
  folder: string;
}
const filesFolder = (place: IosPlace): string => path.join(place.folder, 'app');
export const iosBuildFolder = (place: IosPlace, purpose: Purpose): string => path.join(place.folder, kindOf(purpose));
export const archiveFolder = (place: IosPlace): string => path.join(place.folder, 'App.xcarchive');
const ipaFolder = (place: IosPlace): string => path.join(place.folder, 'ipa');

export const writeIosFiles = (app: IosApp, place: IosPlace): Promise<void> => writeFiles(filesFolder(place), iosFiles(app), '');

// The app's file name, for which Xcode takes letters and digits best. The name people see is in Info.plist.
const productName = (settings: GlistExportSettings): string => plainFileName(settings.name, 'App').replace(/[^A-Za-z0-9]/g, '') || 'App';

// Afresh each time, since a kept configuration names the Xcode it was made with.
// Homebrew's and MacPorts' libraries are the Mac's own, which gipIOS takes for
// iOS' when it looks for MoltenVK.
export const configureIos = ({ settings, apple }: IosApp, place: IosPlace, arch = process.arch): string[] => [
  '--fresh', '-S', place.projectRoot, '-B', iosBuildFolder(place, apple.for), '-G', 'Xcode',
  `-DCMAKE_TOOLCHAIN_FILE=${path.join(place.plugins, iosPlugin, 'cmake', 'ios.toolchain.cmake')}`,
  `-DPLATFORM=${apple.for !== 'simulator' ? 'OS64' : arch === 'arm64' ? 'SIMULATORARM64' : 'SIMULATOR64'}`,
  `-DDEPLOYMENT_TARGET=${oldestIos}`,
  `-DCMAKE_PROJECT_INCLUDE=${path.join(filesFolder(place), 'glist-studio-ios.cmake')}`,
  `-DCMAKE_IGNORE_PREFIX_PATH=${installedPrefixes.join(';')}`,
  // Glist's template stops without a team, which a simulator does not need.
  `-DGLIST_IOS_DEVELOPMENT_TEAM=${apple.team || 'none'}`, `-DGLIST_STUDIO_TEAM=${apple.team}`,
  `-DGLIST_IOS_PRODUCT_BUNDLE_IDENTIFIER=${settings.id}`,
  `-DGLIST_IOS_PRODUCT_NAME=${productName(settings)}`,
];

// The Xcode project CMake made, and its one scheme, the app's. The folder may
// have others still, from before the app got another name.
export const madeProject = async (place: IosPlace, purpose: Purpose): Promise<{ project: string; scheme: string }> => {
  const folder = iosBuildFolder(place, purpose);
  const name = /^CMAKE_PROJECT_NAME:\w+=(.+)$/m.exec(await fs.readFile(path.join(folder, 'CMakeCache.txt'), 'utf8'))?.[1].trim() ?? '';
  const project = path.join(folder, `${name}.xcodeproj`);
  const schemes = (await fs.readdir(path.join(project, 'xcshareddata', 'xcschemes'))).filter((entry) => entry.endsWith('.xcscheme')).map((entry) => entry.slice(0, -'.xcscheme'.length));
  if (schemes.length === 0) throw new Error(`${project}: no scheme`);
  return { project, scheme: schemes.includes(name) ? name : schemes[0] };
};

export const buildIos = (made: { project: string; scheme: string }, place: IosPlace, purpose: Purpose): string[] => [
  '-project', made.project, '-scheme', made.scheme, '-configuration', 'Release', '-derivedDataPath', path.join(place.folder, 'derived', kindOf(purpose)),
  ...(purpose === 'simulator' ? ['-destination', 'generic/platform=iOS Simulator', 'CODE_SIGNING_ALLOWED=NO', 'build']
    : ['-destination', 'generic/platform=iOS', '-archivePath', archiveFolder(place), '-allowProvisioningUpdates', 'archive']),
];
export const exportIpa = (place: IosPlace): string[] => [
  '-exportArchive', '-archivePath', archiveFolder(place), '-exportPath', ipaFolder(place),
  '-exportOptionsPlist', path.join(filesFolder(place), 'ExportOptions.plist'), '-allowProvisioningUpdates',
];
// What an earlier export left where this one's goes.
export const clearIos = async (place: IosPlace): Promise<void> => {
  await Promise.all([archiveFolder(place), ipaFolder(place)].map((folder) => fs.rm(folder, { recursive: true, force: true })));
};

// xcodebuild says each step in a few lines: what it does, then the command,
// indented, then what the command said. Shown are the files as they compile and
// what the compiler says of them, but not how Xcode plans its work.
const planning = /^(?:(?:[A-Z][a-z]+){2,}(?: |$)|note: |Build description |\s+(?:Target '|➜ ))/;
export const xcodeOutput = (): ((text: string) => string) => {
  let rest = '';
  // The line that may start a step, until the next one tells.
  let held: string | null = null;
  let state: 'between' | 'command' | 'said' = 'between';
  const step = (line: string): string => {
    const source = /^CompileC .*?((?:[^/\\ ]|\\.)+) normal /.exec(line)?.[1].replace(/\\(.)/g, '$1');
    return source ? `Compiling ${source}\n` : /^Ld /.test(line) ? 'Linking\n' : '';
  };
  const say = (line: string): string => (planning.test(line) ? '' : `${line}\n`);
  return (text) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop() ?? '';
    let shown = '';
    for (const line of lines) {
      if (held !== null) {
        const start = line.startsWith('    ');
        shown += start ? step(held) : say(held);
        state = start ? 'command' : planning.test(held) ? 'between' : 'said';
        held = null;
      }
      if (line === '') state = 'between';
      else if (state === 'command' && line.startsWith('    ')) continue;
      else if (state === 'between' || planning.test(line)) held = line;
      else { shown += `${line}\n`; state = 'said'; }
    }
    return shown;
  };
};

// Why Xcode failed, when it is not the app's code; with signing, what it said.
export const xcodeProblem = (output: string): { kind: 'license' | 'platform' | 'signing'; text: string } | null => {
  if (/agree(?:d)? to the Xcode (?:and Apple SDKs )?license/i.test(output)) return { kind: 'license', text: '' };
  if (/iOS [\d.]+ is not installed\. Please download and install the platform/i.test(output)) return { kind: 'platform', text: '' };
  const errors = output.split('\n').map((line) => /^\s*(?:.*?: )?error: (.*)$/.exec(line)?.[1] ?? '').filter(Boolean);
  const text = errors.find((each) => /\b(?:No Accounts?|No profiles? for|provisioning profile|signing certificate|requires a development team|has no devices|development team|bundle identifier .* cannot be registered)\b/i.test(each));
  return text ? { kind: 'signing', text: text.replace(/\s*\(in target .*\)$/, '') } : null;
};

export const packIos = async ({ settings, apple }: IosApp, place: IosPlace, output: string): Promise<ExportedApp> => {
  const folder = await exportPlace(output, 'iOS');
  const simulator = apple.for === 'simulator';
  const target = path.join(folder, `${fileNameOf(settings.name)} ${settings.version}${{ simulator: ' simulator.app', devices: ' test.ipa', store: '.ipa' }[apple.for]}`);
  const from = simulator ? path.join(iosBuildFolder(place, apple.for), 'Release-iphonesimulator', `${productName(settings)}.app`)
    : path.join(ipaFolder(place), (await fs.readdir(ipaFolder(place))).find((entry) => entry.endsWith('.ipa')) ?? 'none.ipa');
  await fs.rm(target, { recursive: true, force: true });
  await fs.cp(from, target, { recursive: true, verbatimSymlinks: true });
  return { app: target, archive: null, libraries: [], minimum: oldestIos };
};

// ---- The simulator

export interface Simulator { id: string; name: string }

// One that runs already, or the first iPhone with the newest iOS.
export const pickSimulator = (list: string): Simulator | null => {
  const { devices = {} } = JSON.parse(list) as { devices?: Record<string, Array<{ udid: string; name: string; state: string }>> };
  const systems = Object.entries(devices).flatMap(([runtime, all]) => {
    const version = /\.iOS-(\d+(?:-\d+)*)$/.exec(runtime)?.[1].replace(/-/g, '.');
    return version && all.length > 0 ? [{ version, all }] : [];
  });
  const latest = newest(systems.map(({ version }) => version));
  const newestDevices = systems.find(({ version }) => version === latest)?.all ?? [];
  const device = systems.flatMap(({ all }) => all).find(({ state }) => state === 'Booted') ?? newestDevices.find(({ name }) => name.startsWith('iPhone')) ?? newestDevices[0];
  return device ? { id: device.udid, name: device.name } : null;
};
export const findSimulator = async (developer: string): Promise<Simulator | null> => {
  const { stdout } = await run(xcodeTool(developer, 'simctl'), ['list', 'devices', 'available', '-j'], { env: { ...process.env, DEVELOPER_DIR: developer }, maxBuffer: 10_000_000 });
  return pickSimulator(stdout);
};

// Started up and shown, then the app put on it and started there. It is shown by
// Simulator, or from Xcode 27 on by Device Hub, which took its place.
export const startInSimulator = (developer: string, { id }: Simulator, app: string, settings: GlistExportSettings): string[][] => {
  const simctl = xcodeTool(developer, 'simctl');
  const simulator = path.join(developer, 'Applications', 'Simulator.app');
  return [
    [simctl, 'bootstatus', id, '-b'],
    existsSync(simulator) ? ['/usr/bin/open', '-a', simulator, '--args', '-CurrentDeviceUDID', id]
      : ['/usr/bin/open', '-a', path.join(path.dirname(developer), 'Applications', 'DeviceHub.app'), `devices://device/open?id=${id}`],
    [simctl, 'install', id, app],
    [simctl, 'launch', '--terminate-running-process', id, settings.id],
  ];
};
