interface GlistFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

declare module '*.ico' {
  const assetUrl: string;
  export default assetUrl;
}

// Codicons, as SVG markup.
declare module '@vscode/codicons/src/icons/*.svg' {
  const markup: string;
  export default markup;
}

// Monaco's Markdown renderer (see readme-page.ts), as far as the studio uses it.
declare module 'monaco-editor/base/browser/markdownRenderer.js' {
  export function renderMarkdown(
    markdown: { value: string; isTrusted?: boolean; supportHtml?: boolean; baseUri?: import('monaco-editor/editor/editor.api').UriComponents },
    options?: { actionHandler?: (link: string) => void },
  ): { element: HTMLElement; dispose(): void };
}

// The engine or a plugin an app is built with. A plugin the app names may be
// missing from glistplugins.
// What the editor takes from a .clang-format: tabs or spaces, the indent and
// tab widths, where lines end (0 for nowhere), and whether formatting is off.
// Which style C and C++ files are laid out in: Glist Studio's own, Glist
// Engine's; the project's .clang-format, with Glist Engine's where there is none; or none.
type GlistCodeStyleMode = 'glist' | 'project' | 'none';
interface GlistCodeStyle {
  file: string;
  // Glist Studio's own, for a file with no .clang-format above it.
  builtIn?: boolean;
  useTab: boolean;
  indentWidth: number;
  tabWidth: number;
  columnLimit: number;
  disabled: boolean;
}

interface GlistDependency {
  name: string;
  kind: 'engine' | 'plugin';
  path: string;
  exists: boolean;
}

// Find in Files: the text, how to match it, and where: the project, or all
// with the engine and the plugins it names.
interface GlistSearchQuery {
  text: string;
  matchCase?: boolean;
  wholeWords?: boolean;
  regex?: boolean;
  scope?: 'project' | 'all';
}

interface GlistFoundFile {
  path: string;
  // From its folder, with / between names.
  relative: string;
  // The project's, engine's or plugin's name.
  owner: string;
  kind: 'project' | 'engine' | 'plugin';
}

interface GlistSearchMatch {
  // 1-based.
  line: number;
  column: number;
  length: number;
  // The line without its indent, or the part of a long one around the match, and where the match starts in it.
  preview: string;
  previewStart: number;
}

interface GlistSearchResult {
  files: Array<GlistFoundFile & { matches: GlistSearchMatch[] }>;
  matches: number;
  // More matches were there than are given.
  limited: boolean;
  folders: Array<{ path: string; name: string; kind: GlistFoundFile['kind'] }>;
}

// A project Open Project offers; lastOpened is when the studio last opened it.
interface GlistProjectSummary {
  root: string;
  name: string;
  // The root as shown, such as ~/dev/glist/myglistapps/MyApp.
  location: string;
  lastOpened?: number;
}

// A folder on PATH for the programs the studio starts, and where it comes from:
// Glist's compilers and tools, CMake's folder, this computer's system folders,
// Git for Windows, a plugin's DLLs (owner names it), or one added in Settings.
interface GlistPathEntry {
  path: string;
  source: 'glist' | 'cmake' | 'system' | 'git' | 'plugin' | 'custom';
  owner: string;
  exists?: boolean;
}

// A plugin in the Plugins view: one GlistPlugins publishes, one installed in glistplugins, or both.
type GlistUpdateChoice = 'keep' | 'replace';
type GlistUpdateHow = 'fast-forward' | 'rebase' | 'merge';

// Where a copy of the engine or a plugin stands against where it is published.
interface GlistCheckout {
  // A Git checkout, and its remote that is the source (GlistEngine's,
  // GlistPlugins' or the listed one's), under any name, if one is.
  repository: boolean;
  remote?: string | null;
  branch?: string | null;
  defaultBranch?: string;
  head?: { hash: string; subject: string; date: number } | null;
  // Files changed and not committed, commits of its own, and commits on the source it does not have.
  changed?: number;
  ahead?: number;
  behind?: number;
  // The source's new commits, newest first, twenty at most.
  incoming?: Array<{ hash: string; subject: string }>;
  // How an update that keeps the user's commits brings the new ones in: a
  // merge once they are on a protected branch (pushedTo), a rebase otherwise.
  keepBy?: GlistUpdateHow;
  pushedTo?: string;
  // Why the source could not be asked for its new commits.
  fetchError?: string;
}

interface GlistCheckoutResult {
  success: boolean;
  message: string;
  upToDate?: boolean;
  // There is work of the user's own: asked again with a choice to go on.
  confirm?: { changed: number; ahead: number; keepBy: GlistUpdateHow; pushedTo?: string };
  // Nothing changed, unless asked to leave the conflict for the Git tools.
  conflicts?: boolean;
  how?: GlistUpdateHow | 'replace';
  // Where replaced work went: a stash, and a branch.
  kept?: { stash?: string; branch?: string };
  // Changed files that clashed with the new version, left in a stash by git.
  stashClash?: boolean;
}

interface GlistPlugin extends Omit<GlistCheckout, 'repository'> {
  name: string;
  description: string;
  // Its page on GitHub; empty for one the list does not have.
  url: string;
  // Where it is installed and updated from: GlistPlugins, owner/name for one listed from elsewhere,
  // or for one from an added source on another server, that server and its path there.
  source?: string;
  // Its repository's address, for one on a server of its own.
  address?: string;
  installed: boolean;
  folder?: string;
  // Named in the open project's PLUGINS.
  used?: boolean;
  // A git repository, and whether one of its remotes is its source, the only kind updated from there.
  repository?: boolean;
  official?: boolean;
}

interface GlistPluginList {
  plugins: GlistPlugin[];
  folder: string;
  gitFound: boolean;
  // Why GlistPlugins' list could not be read.
  error?: string;
  // Why added sources' could not.
  problems?: string[];
}

// What an exported app is called and known by (export-settings.ts), in the project's export.json.
interface GlistExportSettings {
  name: string;
  // Reverse-domain, such as com.company.game: what systems and stores know the app by.
  id: string;
  version: string;
  // Goes up with each release of the same version.
  build: number;
  // Without a window: Windows shows its console, and macOS gets a program instead of an .app.
  console: boolean;
  // macOS: for every Mac, with Intel or Apple silicon, rather than for ones like this one.
  universal: boolean;
  // On phones: how they are held, whether the bar with the clock is hidden, and
  // what the app may ask for (phonePermissions, or an Android permission's full name).
  orientation: 'landscape' | 'portrait' | 'any';
  fullscreen: boolean;
  permissions: string[];
  // Why the app uses the camera, the microphone or the location: iOS says it when the app asks.
  reason: string;
}

type GlistExportTarget = 'desktop' | 'web' | 'android' | 'ios';

// The key an app for Android is signed with, in a keystore file.
interface GlistSigningKey {
  file: string;
  alias: string;
  password: string;
  // The key's own, in a keystore where it is another.
  keyPassword?: string;
}

// What an app for iOS is made for, and the Apple developer team that signs it, by its ID; none for a simulator.
interface GlistAppleExport {
  for: 'simulator' | 'devices' | 'store';
  team: string;
}

// What only exports for phones have, but for the settings.
interface GlistPhoneExport {
  // What is behind the icon where Android cuts it to a shape of its own, as #rrggbb.
  iconColor?: string;
  key?: GlistSigningKey;
  apple?: GlistAppleExport;
}

interface GlistExportState {
  settings: GlistExportSettings;
  // This computer's system, which an app can be exported for here.
  system: 'Windows' | 'macOS' | 'Linux';
  processor: string;
  // macOS: the libraries an app for every Mac is built with are still to be downloaded.
  downloads: boolean;
  // The app's icon file, if it has one.
  icon: string | null;
  // What was exported last, if its files are still there, and what for stores.
  last: GlistExported | null;
  stores: GlistStoreBuilds;
}

// What an export made, for the tab that says what to do with it (exported-page.ts).
interface GlistExported {
  // Android's by the key they are signed with: the one for testing, or one's own.
  kind: 'desktop' | 'web' | 'simulator' | 'devices' | 'store' | 'android-test' | 'android-own';
  name: string;
  id: string;
  version: string;
  build: number;
  // By their paths in the project: the app, then what goes to others or to a store.
  files: string[];
  // Where it was made, and the oldest system and the processor it runs on.
  system: 'Windows' | 'macOS' | 'Linux';
  minimum: string;
  processor: string;
  // The simulator it was started in.
  simulator?: string;
  // The file of the key it is signed with.
  key?: string;
  // Larger than itch.io takes for the browser.
  large?: boolean;
  // Runs on Macs with either processor.
  universal?: boolean;
}
// The last version and build number exported for each store.
interface GlistStoreBuilds {
  ios?: { version: string; build: number };
  android?: { version: string; build: number };
}

// What a web build needs may be missing, as for Run Web Version, and Google's tools for Android or Apple's for iOS.
interface GlistExportResult extends GlistWebRun {
  missingAndroid?: boolean;
  missingXcode?: boolean;
  // An app for every Mac needs libraries that installMacLibraries() downloads.
  missingMacLibraries?: boolean;
  // What kept it from being for every Mac does not keep it from being for ones like this one.
  likeThisMac?: boolean;
  // There is an Xcode project of the app, which openInXcode() opens.
  xcode?: boolean;
  // What was made.
  made?: GlistExported;
  // The build failed, rather than what comes after it.
  unbuilt?: boolean;
}

// A plugin source added beside GlistPlugins (plugin-sources.ts).
interface GlistPluginSource {
  address: string;
  // How many plugins it lists.
  plugins: number;
  // Its server is read with an access token.
  token: boolean;
  error?: string;
}
interface GlistPluginSourceResult extends GlistProcessResult {
  // The server wants an access token, or another one: the page to make it on.
  tokenPage?: string;
  count?: number;
}

// A plugin's README, as Markdown, empty when it has none; page is its folder on
// GitHub, which its relative links and images lead to.
// A new window's first project: one to open, or one to make from a template.
type GlistFirstProject = { kind: 'open'; root: string } | { kind: 'create'; template: GlistTemplate; name: string };

// A shader's mistakes (shader-check.ts), one each, saying which ways of compiling it have them when not all do.
interface GlistShaderCheck {
  checked: boolean;
  problems: Array<{ line: number; column: number; severity: 'error' | 'warning'; message: string }>;
}

// What Electron takes before it starts (Settings > General), kept in startup.json.
interface GlistStartupSettings {
  hardwareAcceleration: boolean;
}

// Whether anonymous usage data is sent (metrics-sender.ts): null until answered.
// Ask is true for the first window to hear it unanswered in a run, which asks.
interface GlistMetricsChoice {
  share: boolean | null;
  ask: boolean;
}

// An image file, its bytes in base64, for its tab.
interface GlistImageFile {
  data: string;
  type: string;
  size: number;
}

// A video or a sound for its tab, played from the URL its window was given
// (media-serve.ts): its kind, type and format, its size in bytes and, for a
// sound, its sample rate and channels as the file says them, when it does.
interface GlistMediaFile {
  url: string;
  kind: 'video' | 'audio';
  type: string;
  format: string;
  size: number;
  sampleRate?: number;
  channels?: number;
  codec?: string;
}

// A SQLite value as the window gets it: a big integer as text, a BLOB as its size.
type GlistDatabaseCell = null | number | string | { blob: number };
interface GlistDatabaseColumn { name: string; type: string; notNull: boolean; primaryKey: number; defaultValue: string | null }
interface GlistDatabaseTable {
  name: string;
  kind: 'table' | 'view';
  withoutRowid: boolean;
  sql: string;
  // Counted only so far: more when there are more than that (database.ts).
  rows: number | null;
  moreRows: boolean;
  columns: GlistDatabaseColumn[];
  indexes: Array<{ name: string; unique: boolean; automatic: boolean; columns: string[] }>;
  foreignKeys: Array<{ from: string; table: string; to: string }>;
}
// Changes made and not committed yet. They wait in a transaction, which the
// first change begins, or BEGIN typed in the console; how many were made in it.
interface GlistDatabasePending { open: boolean; changes: number }
// A key the project's code looks up with gLocalization::localizeWord("..."), and where.
interface GlistLocalizationKey { key: string; file: string; line: number }
interface GlistDatabaseSchema {
  tables: GlistDatabaseTable[];
  triggers: Array<{ name: string; table: string; sql: string }>;
  readOnly: boolean;
  version: string;
  pending: GlistDatabasePending;
}
interface GlistDatabaseRowsOptions { offset?: number; orderBy?: string; descending?: boolean; where?: string }
interface GlistDatabaseRows {
  columns: string[];
  rows: GlistDatabaseCell[][];
  // What tells each row apart for changing it; null for a view.
  keys: GlistDatabaseCell[][] | null;
  keyColumns: string[];
  // As a table's rows are counted: at least total when more.
  total: number;
  moreRows: boolean;
  offset: number;
  pageSize: number;
}
type GlistDatabaseResult =
  | { sql: string; columns: string[]; rows: GlistDatabaseCell[][]; truncated: boolean; milliseconds: number }
  | { sql: string; changes: number; lastInsertRowid: GlistDatabaseCell; milliseconds: number }
  | { sql: string; error: string };
type GlistDatabaseEdit =
  | { kind: 'update'; table: string; key: GlistDatabaseCell[]; column: string; value: string | null }
  | { kind: 'insert'; table: string; values: Record<string, string | null> }
  | { kind: 'delete'; table: string; keys: GlistDatabaseCell[][] };

// A SQLite database compared between two versions, for its diff
// (database-diff.ts): each version's state, and its tables and views.
interface GlistDatabaseDiffVersion {
  // Not in that version: the file was added, or deleted.
  missing: boolean;
  // Why it could not be compared: a Git LFS pointer, or not SQLite at all.
  problem?: 'lfs' | 'notDatabase';
}
type GlistDatabaseDiffState = 'added' | 'removed' | 'changed' | 'unchanged';
// SQL as each version has it; null where a version has none.
interface GlistDatabaseDiffSql { kind: 'index' | 'trigger'; name: string; before: string | null; after: string | null }
interface GlistDatabaseDiffRow {
  state: 'added' | 'removed' | 'changed';
  // The cells, in the order of the columns: before for a removed or changed
  // row, after for an added or changed one.
  before: GlistDatabaseCell[] | null;
  after: GlistDatabaseCell[] | null;
  // The cells of a changed row that differ.
  changed: number[];
}
interface GlistDatabaseDiffRows {
  // What tells rows apart: the primary key, the row number (rowid), or every
  // column there is when neither is the same in both versions.
  match: 'key' | 'rowid' | 'columns';
  // The key's columns first (keyCount of them), then the others compared.
  columns: string[];
  keyCount: number;
  // Counted by SQLite, however many there are.
  added: number;
  removed: number;
  changed: number;
  // The first that differ, by key; at most GlistDatabaseDiff.rowLimit.
  rows: GlistDatabaseDiffRow[];
}
interface GlistDatabaseDiffTable {
  name: string;
  kind: 'table' | 'view';
  state: GlistDatabaseDiffState;
  // CREATE TABLE or CREATE VIEW, as each version has it.
  before: string | null;
  after: string | null;
  // Its indexes and triggers whose SQL differs.
  related: GlistDatabaseDiffSql[];
  addedColumns: string[];
  removedColumns: string[];
  // A table's rows; a view has none of its own.
  rows?: GlistDatabaseDiffRows;
  // Why its rows could not be compared.
  error?: string;
}
interface GlistDatabaseDiff {
  base: GlistDatabaseDiffVersion;
  target: GlistDatabaseDiffVersion;
  tables: GlistDatabaseDiffTable[];
  rowLimit: number;
}

type GlistModelFormat = 'gltf' | 'glb' | 'obj' | 'fbx' | 'dae' | 'stl' | 'ply' | '3ds';
// A 3D model in base64, with the files it names (materials, buffers, textures)
// under the names it gives them, and those it names that could not be read.
interface GlistModelFile {
  format: GlistModelFormat;
  data: string;
  size: number;
  files: Record<string, string>;
  missing: string[];
}

interface GlistPluginReadme {
  text: string;
  page: string;
}

interface GlistPluginResult {
  success: boolean;
  message: string;
}

// The engine beside the open project, or where Glist is installed.
interface GlistEngineCheckout extends GlistCheckout {
  folder: string;
  location: string;
  found: boolean;
}

// The title bar's menus, for macOS's own menu bar: the words shown, and the
// ids sent back when an item is chosen. Undo and redo are the system's own.
interface GlistAppMenuItem {
  kind: 'item' | 'separator' | 'heading';
  id?: string;
  label?: string;
  // As the menus write it: Ctrl+S, Shift+F5, Control+`.
  shortcut?: string;
  enabled?: boolean;
  role?: 'undo' | 'redo';
}
interface GlistAppMenu {
  name: string;
  label: string;
  items: GlistAppMenuItem[];
}
// The system's items in the words of the studio's language.
type GlistAppMenuWords = Record<'about' | 'settings' | 'services' | 'hide' | 'hideOthers' | 'showAll' | 'quit' | 'cut' | 'copy' | 'paste' | 'selectAll' | 'window' | 'minimize' | 'zoom' | 'front', string>;

interface GlistProjectInfo {
  root: string;
  name: string;
  hasCMakeProject: boolean;
}

interface GlistProcessResult {
  success: boolean;
  message: string;
  // Nothing was built, for where the project is.
  location?: GlistProjectLocation;
}

// What is wrong with where the open project is (project-location.ts).
interface GlistProjectLocation {
  message: string;
  // It cannot be built from there; otherwise it can, with trouble.
  blocks: boolean;
  // What would help: a copy in myglistapps, or installing Glist Engine first.
  remedy: 'copy' | 'install' | null;
}

// Where updating Glist Studio stands. "unavailable": this copy cannot update
// itself, being built from source or the browser version. "available": a newer
// version this copy cannot install in place, so only its page can help.
// How far something being downloaded has come (download-progress.ts).
interface GlistDownload {
  // What it is: 'update', 'debugger', 'profiler', 'emscripten', 'agent', or 'git:' and a plugin's or the engine's name.
  id: string;
  // Of 1, once known.
  part?: number;
  // In bytes.
  received?: number;
  total?: number;
  // The file or package it is at, when there are several.
  name?: string;
  // Downloaded, and being unpacked.
  unpacking?: boolean;
}

interface GlistUpdateState {
  state: 'unavailable' | 'idle' | 'checking' | 'up-to-date' | 'downloading' | 'ready' | 'available' | 'failed';
  // The running version, and the new one.
  current?: string;
  version?: string;
  page?: string;
  message?: string;
  // The version is an earlier one, gone back to.
  rollback?: boolean;
  // Gone back from this version: it, and those before it, are not installed again by themselves.
  held?: string;
}

// An earlier version Settings offers to go back to.
interface GlistRollbackChoice {
  version: string;
  preview: boolean;
  // On the computer already: nothing to download.
  kept: boolean;
  // This copy can install it itself; otherwise its release page opens.
  installable: boolean;
  page: string;
}

// A target of the project's build, as CMake describes it.
interface GlistTarget {
  name: string;
  // Only executables run; libraries and utility targets are built.
  type: 'executable' | 'library' | 'utility';
  // Whose it is: the project's, the engine's, a plugin's, or from elsewhere.
  group: 'project' | 'engine' | 'plugin' | 'other';
  // The plugin's name, for a plugin's target.
  owner: string;
  // The project's app, which Build and Run use without a choice.
  app: boolean;
  artifact?: string;
}

// Settings > Debugger: the GDB Glist Studio installs on Windows, where Glist's tools have no debugger.
interface GlistDebuggerStatus {
  offered: boolean;
  installed: boolean;
  name: string;
  version: string;
  // Bytes to download.
  size: number;
}

// An environment variable set in Settings.
interface GlistVariable {
  name: string;
  value: string;
}

// What a window's editor shows, as agents are told of it (editor-context.ts):
// the file in front on the side worked in, where its cursor is, what is
// selected in it, and the files open in tabs.
interface GlistEditorContext {
  file: string | null;
  line?: number;
  column?: number;
  selection?: { startLine: number; startColumn: number; endLine: number; endColumn: number; text: string; truncated?: boolean };
  openFiles: string[];
}

// Tracy, the profiler the engine builds in (tracy.ts): the version the open
// project's engine pins, null when it has none; whether Tracy publishes a
// viewer of it for this computer, whether that is installed, and its download's size.
interface GlistProfilerStatus {
  version: string | null;
  available: boolean;
  installed: boolean;
  size: number;
}
interface GlistProfileStart extends GlistProcessResult {
  // The viewer is not installed and can be, from Settings or Install Tracy.
  missingProfiler?: boolean;
  // The engine builds no Tracy in, or Tracy has no viewer of its version for this computer.
  noProfiler?: boolean;
}

// Run Web Version (web-build.ts): the app once it is served on this computer; or what
// is missing, Emscripten or the gipWebGL plugin, which the window offers to install.
interface GlistWebRun extends GlistProcessResult {
  // Its page for a browser, and the one for the studio's tab.
  app?: { name: string; url: string; tab: string };
  missingEmscripten?: boolean;
  missingPlugin?: 'gipWebGL' | 'gipAndroid' | 'gipIOS';
}

// Share Online (web-share.ts): the web build open to anyone with its link.
interface GlistShare {
  status: 'off' | 'starting' | 'on';
  // The app's name.
  name?: string;
  // Starting: what is being done, and how much of a download has arrived, of 1.
  step?: 'download' | 'connect' | 'open';
  progress?: number;
  // On: the link, whether the connection behind it stands, and whether this
  // computer has opened it and found the app.
  url?: string;
  connected?: boolean;
  reached?: boolean;
  // Off, but not because it was asked to be: why, and what the program said.
  problem?: string;
  detail?: string;
  // Off: the bytes the first share has to download; none once it has.
  download?: number;
}

// Microsoft Defender and the Glist folder (defender.ts), on Windows only.
interface GlistAntivirus {
  // The Glist folder, with the engine, the projects and the compiler in it.
  folder: string;
  // It was excluded from here.
  excluded: boolean;
  // It is somewhere that may be excluded.
  possible: boolean;
  // Defender reads files as they are written.
  defender: boolean;
  // Other antivirus programs that are on; each has settings of its own.
  others: string[];
  // What excludes it, for whoever looks after the computer to run as administrator.
  command: string;
}
interface GlistAntivirusResult extends GlistProcessResult {
  // The person said no when Windows asked.
  cancelled: boolean;
}

interface GlistDebugStart {
  success: boolean;
  // What the program is given, from Settings.
  args?: string[];
  // On Windows: there is none yet, and Settings can install one.
  missingDebugger?: boolean;
  // The debugger is the GDB Settings installed, which can be installed again if it fails.
  installedDebugger?: boolean;
  message: string;
  // Nothing was built, for where the project is.
  location?: GlistProjectLocation;
  program?: string;
  cwd?: string;
  flavor?: 'lldb' | 'gdb';
}

interface GlistClangdStatus {
  running: boolean;
  message: string;
  // Whether the build directory had compile_commands.json when clangd started.
  compileCommands?: boolean;
}

type GlistTemplate = 'GlistApp' | 'GlistConsoleApp' | 'GlistGUIApp';

// The Terminal tab's shells are shell, shell-2, shell-3 and so on.
type GlistTerminalSession = 'shell' | `shell-${number}` | 'agent' | 'install';
// A shell Settings > Environment offers for new terminals.
interface GlistTerminalShell {
  id: string;
  name: string;
}
// Settings > About: which Glist Studio this is, and where the engine and the open
// project's plugins stand. Branch is null when a commit is checked out.
interface GlistAboutRepository {
  name: string;
  kind: 'engine' | 'plugin';
  location: string;
  found: boolean;
  // Absent when the folder is not a Git checkout.
  head?: { branch: string | null; commit: string | null; commitPage?: string };
}
interface GlistAbout {
  version: string;
  head: { branch: string | null; commit: string | null; commitPage?: string } | null;
  repositories: GlistAboutRepository[];
  runtime: Array<{ name: string; version: string }>;
}
// Help > Repair IDE: what a window's backend is running, as it knows it.
interface GlistRepairState {
  project: string | null;
  clangd: boolean;
  // A build folder has compile_commands.json, which clangd needs to know the project's files.
  compileCommands: boolean;
  building: boolean;
  running: boolean;
  debugging: boolean;
  // Its terminal sessions: shell, shell-2, agent, install.
  terminals: string[];
}
// The build cache. Available: ccache has a build for this computer. Failed: it
// could not be downloaded or does not start, so builds go without. Kept: there
// is a cache on disk, of so many bytes; hits and misses count compiled files.
interface GlistBuildCache {
  on: boolean;
  available: boolean;
  failed: boolean;
  kept: boolean;
  size: number;
  hits: number;
  misses: number;
}
// A lock git left in a repository: removed, or why not. Stale when only looked at.
interface GlistRepairLock {
  repository: string;
  file: string;
  state: 'removed' | 'stale' | 'busy' | 'recent' | 'failed';
  message?: string;
}
interface GlistRepairGit {
  installed: boolean;
  locks: GlistRepairLock[];
}
// Help > Copy Debug Info: what the app's main process, or the browser build's server, runs on.
interface GlistDebugInfo {
  version: string;
  // The commit Glist Studio was built from, when known.
  commit: string | null;
  // False for the app run from source, and for the browser build's server.
  packaged: boolean;
  platform: string;
  arch: string;
  // The kernel's release, such as 25.0.0; the system's own version, such as 26.0, only where Electron gives it.
  release: string;
  systemVersion: string | null;
  versions: { electron?: string; chrome?: string; node: string; v8: string };
  // Written ~ in the report.
  home: string;
}
// An error nothing caught in the main process or the window's backend.
interface GlistAppError {
  source: 'main' | 'backend';
  message: string;
  stack?: string;
}
interface GlistInstallStatus {
  installed: boolean;
  // Where the install scripts put Glist: C:\dev\glist or ~/dev/glist.
  root: string;
  location: string;
  // How the installer asks for a password: a system dialog, the dialog's
  // terminal (Linux without a password dialog program), or not at all (Windows).
  passwordPrompt: 'system' | 'terminal' | 'none';
}
type GlistAgentId = 'claude' | 'codex' | 'gemini' | 'antigravity';
interface GlistAgentStatus {
  id: GlistAgentId;
  name: string;
  installed: boolean;
  // studio: installed from Settings; glist: shipped in Glist's zbin; system: on PATH.
  source?: 'studio' | 'glist' | 'system';
  location?: string;
  installable: boolean;
}
// Git, while it is turned on in Settings. Paths are absolute, spelled the way
// the project's own paths are, so they match the explorer's.
type GlistGitFileState = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'typechange';
interface GlistGitChange {
  path: string;
  // Where a renamed file came from.
  from?: string;
  state: GlistGitFileState;
  // For a conflict, git's two-letter code: UU both changed it, AA both added
  // it, UD or DU one side deleted it.
  conflict?: string;
}
// A merge, rebase, cherry-pick or revert that stopped to have conflicts resolved.
// am is a patch being applied as commits (Apply Patch).
type GlistGitOperation = 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am';

// Commits or changes as a patch to share, and a file name for it.
interface GlistGitPatch {
  patch: string;
  name: string;
  // How many commits it holds; 0 for changes not committed yet.
  commits: number;
}
interface GlistGitRepository {
  // The project's own repository, or the engine's or a plugin's the project is built with.
  kind: 'project' | 'engine' | 'plugin';
  // The project's, engine's or plugin's folder name.
  name: string;
  // The repository's top folder, which can be above the project's.
  root: string;
  // The folder the studio knows it by. An engine's or plugin's names its repository in calls.
  folder: string;
  location: string;
  aboveProject: boolean;
  // null while HEAD is detached.
  branch: string | null;
  // The commit HEAD is at; null before the first commit.
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  operation: GlistGitOperation | null;
  // What the operation is about, such as "Merge branch 'feature'".
  operationSubject?: string;
  // Only within the project folder.
  changes: GlistGitChange[];
  // Ignored files and folders within the project; folders end in a separator.
  ignored: string[];
  stashes: number;
  // The project's, with protection on: HEAD's commit is on a remote branch already.
  headPushed?: boolean;
}
// Settings > Git: pushed commits are not amended, and these branches are not force pushed.
interface GlistGitProtection {
  on: boolean;
  // Names, or patterns such as release/*; GitHub's protected branches are added.
  branches: string[];
}
interface GlistGitStatus {
  // git's version, or null when git was not found.
  version: string | null;
  // null when the project is not in a repository.
  repository: GlistGitRepository | null;
  // The engine's and plugins' own repositories.
  dependencies: GlistGitRepository[];
  // Why git could not read the repository, such as a folder owned by another user.
  error?: string;
}
interface GlistGitCommit {
  hash: string;
  short: string;
  parents: string[];
  author: string;
  email: string;
  // Seconds since the epoch.
  date: number;
  // Branches and tags pointing at it.
  refs: string[];
  subject: string;
}
interface GlistGitCommitFile {
  path: string;
  from?: string;
  state: GlistGitFileState;
  // The commit it is in, when not the one shown: a stash's new files.
  at?: string;
}
interface GlistGitCommitDetails extends GlistGitCommit {
  committer: string;
  committerDate: number;
  message: string;
  // The commit its files are compared with: the first parent, or none for the first commit.
  base: string | null;
  files: GlistGitCommitFile[];
}
interface GlistGitLogQuery {
  // An engine's or plugin's folder; the project's repository when absent.
  root?: string;
  // A branch, tag or HEAD; every branch when absent.
  ref?: string;
  // Words from the message, or the start of a commit hash.
  text?: string;
  // One file's history.
  path?: string;
  skip?: number;
  limit?: number;
}
interface GlistGitBranch {
  // refs/heads/main or refs/remotes/origin/main
  ref: string;
  name: string;
  remote: boolean;
  current: boolean;
  commit: string;
  upstream: string | null;
  // The upstream branch was deleted.
  gone: boolean;
  ahead: number;
  behind: number;
  date: number;
  subject: string;
}
interface GlistGitTag {
  name: string;
  commit: string;
  date: number;
  subject: string;
}
interface GlistGitRemote {
  name: string;
  fetch: string;
  push: string;
}
interface GlistGitStash {
  // stash@{0}
  name: string;
  message: string;
  date: number;
}
interface GlistGitBlameLine {
  commit: string;
  author: string;
  date: number;
  summary: string;
  // Changed since the last commit.
  uncommitted: boolean;
}
// A file as a commit has it: text is null when the commit does not have the file.
interface GlistGitFileVersion {
  text: string | null;
  binary?: boolean;
  tooLarge?: boolean;
}
interface GlistGitIdentity {
  name: string;
  email: string;
  // The computer account's full name, offered when git has no name yet.
  suggestedName?: string;
}
interface GlistGitResult {
  success: boolean;
  message: string;
  // The operation stopped on conflicts to resolve.
  conflicts?: boolean;
  // Checking out stopped because local changes would be overwritten.
  localChanges?: boolean;
  // A branch that is not merged was not deleted.
  notMerged?: boolean;
  // Pushing was refused because the remote has commits this branch does not.
  rejected?: boolean;
}
// Everything that changes a repository goes through gitRun, one at a time.
type GlistGitAction =
  | { kind: 'init' }
  | { kind: 'commit'; message: string; paths: string[]; amend: boolean }
  | { kind: 'rollback'; paths: string[] }
  | { kind: 'ignore'; paths: string[] }
  | { kind: 'add'; paths: string[] }
  | { kind: 'resolve'; path: string; side: 'mine' | 'theirs' }
  | { kind: 'apply-patch'; patch: string }
  // Puts a resolved conflict back, markers and all.
  | { kind: 'unresolve'; path: string }
  | { kind: 'mark-resolved'; paths: string[] }
  | { kind: 'abort' }
  | { kind: 'continue' }
  | { kind: 'skip' }
  // A branch, a remote branch to check out as a local one, or a commit. Smart
  // stashes local changes that are in the way and brings them back after.
  | { kind: 'checkout'; ref: string; smart?: boolean }
  | { kind: 'create-branch'; name: string; start?: string; checkout: boolean }
  | { kind: 'rename-branch'; from: string; to: string }
  | { kind: 'delete-branch'; name: string; remote: boolean; force?: boolean }
  | { kind: 'merge'; ref: string }
  | { kind: 'rebase'; onto: string }
  | { kind: 'cherry-pick'; commit: string }
  | { kind: 'revert'; commit: string }
  | { kind: 'reset'; commit: string; mode: 'soft' | 'mixed' | 'hard' }
  | { kind: 'create-tag'; name: string; commit?: string; message?: string }
  | { kind: 'delete-tag'; name: string }
  | { kind: 'fetch' }
  | { kind: 'pull'; rebase: boolean }
  | { kind: 'push'; remote?: string; tags?: boolean; force?: boolean }
  | { kind: 'add-remote'; name: string; url: string }
  | { kind: 'remove-remote'; name: string }
  | { kind: 'set-remote-url'; name: string; url: string }
  // Only the paths given, when there are any.
  | { kind: 'stash'; message?: string; untracked: boolean; paths?: string[] }
  | { kind: 'drop-commit'; commit: string }
  | { kind: 'unstash'; name: string; pop: boolean }
  | { kind: 'drop-stash'; name: string }
  | { kind: 'identity'; name: string; email: string };
// A line of the Git console: a command, its output, or its failure.
interface GlistGitConsoleEntry {
  kind: 'command' | 'output' | 'error';
  text: string;
  // A command that ended with this code, which the window puts in words.
  code?: number;
}
type GlistLanguage = import('./languages').Language;
// The colors the window frame takes from the theme.
interface GlistWindowColors {
  kind: 'dark' | 'light';
  background: string;
  chrome: string;
  text: string;
}

interface Window {
  // Electron only: where a file dropped from the system's file manager is. A browser does not say.
  glistFiles?: {
    pathForFile(file: File): string;
  };
  glistAPI: {
    openProject(): Promise<GlistProjectInfo | null>;
    // Null when it was made in a new window, as from a window with a project already.
    createProject(templateName: GlistTemplate, projectName: string): Promise<GlistProjectInfo | null>;
    listDirectory(directoryPath: string): Promise<GlistFileEntry[]>;
    createFile(directoryPath: string, name: string): Promise<string>;
    createDirectory(directoryPath: string, name: string): Promise<string>;
    deleteEntry(entryPath: string): Promise<boolean>;
    renameEntry(entryPath: string, newName: string): Promise<string>;
    // Into another folder of the project, keeping its name.
    moveEntry(entryPath: string, destinationDirectory: string): Promise<string>;
    createCppClass(directoryPath: string, className: string): Promise<{ header: string; source: string }>;
    copyEntry(entryPath: string, destinationDirectory: string): Promise<string>;
    // Files and folders dropped from the system's file manager, by path; what is copied, where.
    importPaths(sources: string[], destinationDirectory: string): Promise<string[]>;
    // The same by content, from a browser: each file's place in what was dropped and its bytes in base64.
    importFiles(destinationDirectory: string, files: Array<{ path: string; data: string }>): Promise<string[]>;
    showInExplorer(entryPath: string): Promise<void>;
    readFile(filePath: string): Promise<string>;
    readWorkspaceFile(filePath: string): Promise<string>;
    readImage(filePath: string): Promise<GlistImageFile>;
    readModel(filePath: string): Promise<GlistModelFile>;
    // A video's or a sound's tab: a URL to play it by, and letting go of it.
    openMedia(filePath: string): Promise<GlistMediaFile>;
    releaseMedia(url: string): Promise<void>;
    // A SQLite database's tab (database.ts): its tables, a page of rows, SQL
    // run as typed, a row changed, added or deleted, the changes committed to
    // the file or discarded, and the file let go of.
    databaseSchema(filePath: string): Promise<GlistDatabaseSchema>;
    databaseRows(filePath: string, table: string, options: GlistDatabaseRowsOptions): Promise<GlistDatabaseRows>;
    databaseQuery(filePath: string, sql: string): Promise<GlistDatabaseResult[]>;
    databaseEdit(filePath: string, change: GlistDatabaseEdit): Promise<{ changes: number; pending: GlistDatabasePending }>;
    databaseCommit(filePath: string): Promise<GlistDatabasePending>;
    databaseDiscard(filePath: string): Promise<GlistDatabasePending>;
    databaseClose(filePath: string): Promise<void>;
    // Ends a long query or comparison, and with it every database open in the
    // window, losing the changes waiting in them; false when nothing was running.
    databaseStop(): Promise<boolean>;
    // A database compared between two commits, or a commit and the file on
    // disk (target null); no base when the file is new. From: where a renamed
    // file was at the base.
    databaseDiff(filePath: string, base: string | null, target: string | null, from?: string): Promise<GlistDatabaseDiff>;
    // The file on disk's size and when it was written, and its -wal's: changes when what a diff read did.
    databaseStamp(filePath: string): Promise<string>;
    // The keys the open project's code looks up with gLocalization, for a database's Translations view.
    localizationKeys(): Promise<GlistLocalizationKey[]>;
    // The .clang-format a C or C++ file follows, or null.
    codeStyle(filePath: string, mode?: GlistCodeStyleMode): Promise<GlistCodeStyle | null>;
    // Mistakes in a shader, found by glslangValidator as Glist Engine compiles it; checked is false without it.
    checkShader(filePath: string, text: string): Promise<GlistShaderCheck>;
    listDependencies(): Promise<GlistDependency[]>;
    // Find in Files; a new search stops the one before.
    searchText(query: GlistSearchQuery): Promise<GlistSearchResult>;
    // The project's files, and the engine's and plugins' with dependencies.
    listFiles(dependencies: boolean): Promise<GlistFoundFile[]>;
    getProjectsDirectory(): Promise<string>;
    listProjects(): Promise<GlistProjectSummary[]>;
    // Null when it opened in another window: a new one, or the one that had it already.
    openProjectPath(root: string): Promise<GlistProjectInfo | null>;
    // Null when the open project is somewhere it builds well.
    projectLocation(): Promise<GlistProjectLocation | null>;
    // Copies the open project into myglistapps, without what was built; the copy's folder.
    copyProject(): Promise<string>;
    // What a window the main process made for a project opens first.
    windowProject(): Promise<GlistFirstProject | null>;
    newWindow(): Promise<void>;
    quitApp(): Promise<void>;
    copyText(text: string): Promise<void>;
    toggleDevTools(): Promise<void>;
    // The window buttons the page draws on Windows and Linux.
    windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>;
    windowMaximized(): Promise<boolean>;
    // The window closes, or as the last one, stays without a project.
    closeProject(): Promise<void>;
    getPlatform(): Promise<string>;
    // With a mark, a file already there is replaced only when it begins with it; false when it was left.
    writeFile(filePath: string, contents: string, mark?: string): Promise<boolean>;
    // Clean deletes _build first, CMake's cache with it.
    buildProject(clean?: boolean): Promise<GlistProcessResult>;
    runProject(): Promise<GlistProcessResult>;
    // Run > Profile with Tracy: the Profile build run with Tracy's viewer connected.
    profileProject(): Promise<GlistProfileStart>;
    // Run > Run Web Version: built with Emscripten and served on this computer.
    runWeb(): Promise<GlistWebRun>;
    // The app's: ends the process of a web build that hangs in its tab (web-app-page.ts).
    endWebApp(): Promise<void>;
    // Share Online: the last web build, until stopped, another project opens or the window closes.
    shareState(): Promise<GlistShare>;
    startShare(): Promise<void>;
    stopShare(): Promise<void>;
    // Emscripten into Glist Studio's folder, its output in the Output panel.
    installEmscripten(): Promise<GlistProcessResult>;
    // Run > Export: the open project's settings, saved ones or a guess from its CMakeLists.txt.
    exportState(): Promise<GlistExportState>;
    // Checked, then saved in the project's export.json, with a new icon, a PNG in base64, when there is one.
    setExportSettings(settings: GlistExportSettings, icon?: string): Promise<GlistExportSettings>;
    // Built and packed into the project's _export folder; the app's icon as PNGs in base64 by size.
    // For Android, the color behind the icon, as #rrggbb, and the key to sign with, or the one for testing.
    exportProject(target: GlistExportTarget, icons: Record<number, string>, phone?: GlistPhoneExport): Promise<GlistExportResult>;
    // What an app for every Mac is built with, from MacPorts (mac-libraries.ts).
    installMacLibraries(): Promise<GlistExportResult>;
    // The Xcode project of the last export for iOS.
    openInXcode(): Promise<void>;
    // The app made for the App Store, in Xcode's Organizer, which uploads it.
    openArchive(): Promise<void>;
    // The last export for Android, on every phone and emulator connected.
    installOnPhone(): Promise<GlistProcessResult>;
    // A new key for the open project's app, in the Glist folder's keys folder; its file.
    createSigningKey(alias: string, password: string): Promise<string>;
    // Whether agents the Agent tab starts get Glist Engine's tools (agent-tools.ts); what is set now.
    setAgentTools(on: boolean): Promise<boolean>;
    // What this window's editor shows now, for the agents' editor_context tool (editor-context.ts).
    setEditorContext(context: GlistEditorContext): Promise<void>;
    // The build's targets, configuring once if the build folder does not describe them yet.
    listTargets(): Promise<GlistTarget[]>;
    // The target Build, Run and Debug use; null for the app, built with everything.
    setTarget(name: string | null): Promise<void>;
    stopProject(): Promise<GlistProcessResult>;
    setLanguage(language: GlistLanguage): Promise<GlistLanguage>;
    // Settings > PATH: the folders programs started from the studio look in, in order.
    pathEntries(): Promise<GlistPathEntry[]>;
    // Returns the folders kept: whole absolute folders, each once.
    setCustomPath(folders: string[]): Promise<string[]>;
    // Returns the variables kept: valid names, PATH left to its own list, each name once.
    setCustomEnvironment(variables: GlistVariable[]): Promise<GlistVariable[]>;
    // For the open project; a new project starts without.
    setRunArguments(args: string[]): Promise<string[]>;
    chooseFolder(): Promise<string | null>;
    setTheme(colors: GlistWindowColors): Promise<void>;
    setZoomFactor(factor: number): Promise<number>;
    // Whether CMake configures again when its files change.
    setAutoConfigure(on: boolean): Promise<void>;
    // Whether builds go through the build cache (build-cache.ts).
    setBuildCache(on: boolean): Promise<void>;
    // The shells there are, and the name of the system's own, which an empty choice runs.
    terminalShells(): Promise<{ default: string; shells: GlistTerminalShell[] }>;
    setTerminalShell(id: string): Promise<void>;
    // Settings > General's hidden folders, comma-separated, for the explorer and search.
    setHiddenFolders(list: string): Promise<void>;
    openEngineSite(): Promise<void>;
    // GlistEngine/GlistEngine on GitHub, to star.
    openEngineRepository(): Promise<void>;
    startClangd(): Promise<GlistClangdStatus>;
    sendClangd(message: unknown): Promise<void>;
    startDebugging(): Promise<GlistDebugStart>;
    sendDebug(message: unknown): Promise<void>;
    stopDebugging(): Promise<void>;
    debuggerStatus(): Promise<GlistDebuggerStatus>;
    // Null anywhere but on Windows.
    antivirusStatus(): Promise<GlistAntivirus | null>;
    // Has Defender leave the Glist folder alone, or read it again. Windows asks for an administrator first.
    setAntivirusExclusion(exclude: boolean): Promise<GlistAntivirusResult>;
    // Again: removes the installed one first.
    installDebugger(again?: boolean): Promise<GlistProcessResult>;
    profilerStatus(): Promise<GlistProfilerStatus>;
    installProfiler(): Promise<GlistProcessResult>;
    // A shell terminal may run a shell of its own (terminalShells' id) instead of Settings' choice.
    startTerminal(
      session: GlistTerminalSession, columns: number, rows: number, directory?: string, agent?: GlistAgentId, shell?: string,
    ): Promise<GlistProcessResult>;
    writeTerminal(session: GlistTerminalSession, data: string): Promise<void>;
    resizeTerminal(session: GlistTerminalSession, columns: number, rows: number): Promise<void>;
    stopTerminal(session: GlistTerminalSession): Promise<void>;
    listAgents(): Promise<GlistAgentStatus[]>;
    glistStatus(): Promise<GlistInstallStatus>;
    aboutInfo(): Promise<GlistAbout>;
    debugInfo(): Promise<GlistDebugInfo>;
    // Glist Studio's log (log-file.ts): a line from the window, the last lines made safe, and its folder,
    // which the app opens and the browser build only names.
    writeLog(level: 'info' | 'warn' | 'error', text: string): Promise<void>;
    logTail(): Promise<string[]>;
    openLogsFolder(): Promise<string>;
    // Help > Repair IDE. Ping is answered once the backend's work in hand lets it, so a stuck one never does.
    ping(): Promise<boolean>;
    // The app's: ends the window's backend and what it started; true once the new one answers.
    restartBackend(): Promise<boolean>;
    // The page starts afresh, its project opened again; the app's main process knows which itself.
    reloadWindow(projectRoot: string | null): Promise<void>;
    repairState(): Promise<GlistRepairState>;
    repairGit(fix: boolean): Promise<GlistRepairGit>;
    // Stops clangd and deletes its index: the folders deleted.
    clearClangdIndex(): Promise<string[]>;
    buildCacheStatus(): Promise<GlistBuildCache>;
    clearBuildCache(): Promise<void>;
    // True where the menus went to the system's menu bar, on macOS.
    setAppMenu(menus: GlistAppMenu[], words: GlistAppMenuWords): Promise<boolean>;
    onMenuCommand(callback: (id: string) => void): () => void;
    // The window was maximized or made fullscreen, or put back.
    onWindowMaximized(callback: (maximized: boolean) => void): () => void;
    // The Plugins view; refresh asks GlistPlugins again rather than using the last answer.
    listPlugins(refresh?: boolean): Promise<GlistPluginList>;
    checkPluginUpdates(): Promise<GlistPlugin[]>;
    installPlugin(name: string): Promise<GlistPluginResult>;
    // Resolve leaves a conflict for the Git tools instead of taking the update back.
    updatePlugin(name: string, choice?: GlistUpdateChoice, resolve?: boolean): Promise<GlistCheckoutResult>;
    // The engine's state against GlistEngine; refresh fetches first.
    engineCheckout(refresh?: boolean): Promise<GlistEngineCheckout>;
    updateEngine(choice?: GlistUpdateChoice, resolve?: boolean): Promise<GlistCheckoutResult>;
    usePlugin(name: string, use: boolean): Promise<GlistPluginResult>;
    pluginReadme(name: string): Promise<GlistPluginReadme>;
    // The sources added to the Plugins view. Adding one reads it first, with
    // the access token when its server wants one; Git's credential store keeps that.
    pluginSources(): Promise<GlistPluginSource[]>;
    addPluginSource(address: string, token?: string): Promise<GlistPluginSourceResult>;
    removePluginSource(address: string): Promise<void>;
    // Hardware acceleration and the like, saved and as this run started; null in the browser build.
    startupSettings(): Promise<{ saved: GlistStartupSettings; running: GlistStartupSettings } | null>;
    setStartupSettings(settings: GlistStartupSettings): Promise<GlistStartupSettings>;
    // Usage data: null where none can be sent, as in the browser build and a build without PostHog's key.
    metricsChoice(): Promise<GlistMetricsChoice | null>;
    setMetricsChoice(share: boolean): Promise<GlistMetricsChoice | null>;
    // An event from the window, kept only once the choice is yes (metrics.ts says what may go).
    trackMetric(event: string, properties: Record<string, string | number | boolean | string[]>): Promise<void>;
    updateState(): Promise<GlistUpdateState>;
    // Previews: prereleases too.
    checkForUpdates(previews?: boolean): Promise<GlistUpdateState>;
    // Quits, asking about unsaved files as usual, and installs the downloaded update.
    installUpdate(): Promise<void>;
    openUpdatePage(): Promise<void>;
    // Going back to an earlier version (updater.ts), and letting go of the hold after.
    rollbackChoices(previews: boolean): Promise<GlistRollbackChoice[]>;
    rollBack(version: string): Promise<GlistUpdateState>;
    releaseHold(previews: boolean): Promise<GlistUpdateState>;
    installAgent(agent: GlistAgentId): Promise<GlistProcessResult>;
    gitStatus(): Promise<GlistGitStatus>;
    gitWatch(on: boolean): Promise<void>;
    gitLog(query: GlistGitLogQuery): Promise<GlistGitCommit[]>;
    // The current branch's commits no remote has yet, newest first.
    gitUnpublished(root?: string): Promise<string[]>;
    // root: an engine's or plugin's folder, or the project's repository when absent.
    gitCommitDetails(revision: string, root?: string): Promise<GlistGitCommitDetails>;
    // Commits, or changed files, of a repository as a patch.
    gitPatch(request: { root?: string; commits?: string[]; paths?: string[] }): Promise<GlistGitPatch>;
    gitBranches(root?: string): Promise<GlistGitBranch[]>;
    gitTags(root?: string): Promise<GlistGitTag[]>;
    gitRemotes(root?: string): Promise<GlistGitRemote[]>;
    gitStashes(root?: string): Promise<GlistGitStash[]>;
    gitFileAt(revision: string, filePath: string): Promise<GlistGitFileVersion>;
    gitBlame(filePath: string, contents: string): Promise<GlistGitBlameLine[]>;
    gitIdentity(): Promise<GlistGitIdentity>;
    gitLastMessage(root?: string): Promise<string>;
    // protected: the branch it goes to is protected, so it is never force pushed.
    gitOutgoing(root?: string): Promise<{ remote: string | null; branch: string | null; remotes: string[]; commits: GlistGitCommit[]; protected: boolean }>;
    gitProtection(protection: GlistGitProtection): Promise<void>;
    gitRun(action: GlistGitAction, root?: string): Promise<GlistGitResult>;
    gitClone(url: string, name: string): Promise<GlistProcessResult & { root?: string }>;
    onBuildOutput(callback: (text: string) => void): () => void;
    onBuildStatus(callback: (status: { running: boolean; label: string }) => void): () => void;
    onConfigured(callback: (result: GlistProcessResult) => void): () => void;
    onRunOutput(callback: (text: string) => void): () => void;
    onShare(callback: (share: GlistShare) => void): () => void;
    onRunStatus(callback: (status: { running: boolean; exitCode?: number }) => void): () => void;
    onClangdMessage(callback: (message: unknown) => void): () => void;
    onClangdStatus(callback: (status: GlistClangdStatus) => void): () => void;
    // The compile commands clangd reads changed, after configuring.
    onCompileCommands(callback: () => void): () => void;
    onSaveAndClose(callback: () => void): () => void;
    // The window's backend stopped by itself and a new one started, with no project open yet;
    // with the error that stopped it, when it said.
    onBackendRestarted(callback: (error: GlistAppError | null) => void): () => void;
    // The databases open in the window were closed, and the changes waiting in
    // them lost: stopped by databaseStop, or their process ended by itself.
    onDatabasesLost(callback: (lost: { stopped: boolean }) => void): () => void;
    // An error nothing caught in the main process, or in the backend without stopping it.
    onAppError(callback: (error: GlistAppError) => void): () => void;
    onDebugMessage(callback: (message: unknown) => void): () => void;
    onDebugStatus(callback: (status: GlistClangdStatus) => void): () => void;
    // How far each download has come: a plugin, the debugger, an update of the studio...
    onDownload(callback: (download: GlistDownload) => void): () => void;
    onTerminalData(callback: (event: { session: GlistTerminalSession; data: string }) => void): () => void;
    onTerminalExit(callback: (event: { session: GlistTerminalSession; exitCode: number }) => void): () => void;
    onAgentInstall(callback: (text: string) => void): () => void;
    onUpdateState(callback: (update: GlistUpdateState) => void): () => void;
    onGitChanged(callback: () => void): () => void;
    onGitConsole(callback: (entry: GlistGitConsoleEntry) => void): () => void;
  };
}
