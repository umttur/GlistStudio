import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';

// Microsoft Defender reads every file a compiler writes, which slows builds on
// Windows, and it can take a program just built for a bad one. This asks it to
// leave the Glist folder alone, which only an administrator can: Windows asks,
// and what runs then is one command, written out where the person, and whoever
// looks after the computer, can read it. Nothing is encoded or put in a file
// another program could change before it runs.

export interface PowerShellResult { code: number; output: string }
// Runs a script as this user, variables added to its environment.
export type PowerShell = (script: string, variables?: Record<string, string>, timeout?: number) => Promise<PowerShellResult>;

// Windows' own PowerShell, by its full path, never one found on PATH.
const windowsPowerShell = (): string =>
  path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
export const powerShell: PowerShell = (script, variables = {}, timeout = 30_000) => new Promise((resolve) => {
  execFile(windowsPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true, timeout, encoding: 'utf8', env: { ...process.env, ...variables },
  }, (error, stdout) => resolve({ code: !error ? 0 : typeof error.code === 'number' ? error.code : -1, output: stdout }));
});

const inside = (parent: string, folder: string): boolean => {
  const relative = path.win32.relative(parent, folder);
  return !relative.startsWith('..') && !path.win32.isAbsolute(relative);
};

// Whether a folder may be given to Defender: a full path in letters, digits and
// a few signs, so that it is only ever a name in a command, holding neither
// Windows, programs nor a whole user folder, and not one where downloads land.
export const mayExclude = (folder: string, env: NodeJS.ProcessEnv = process.env): boolean => {
  if (!/^[A-Za-z]:(?:\\[\p{L}\p{N} _.()+-]*[\p{L}\p{N}_)+-])+$/u.test(folder) || path.win32.normalize(folder) !== folder) return false;
  const system = [env.SystemRoot ?? 'C:\\Windows', env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData].filter((each): each is string => Boolean(each));
  if (system.some((each) => inside(each, folder) || inside(folder, each))) return false;
  const user = env.USERPROFILE;
  if (!user) return true;
  return !inside(folder, user) && !['Desktop', 'Documents', 'Downloads', 'OneDrive', 'AppData'].some((name) => inside(folder, path.win32.join(user, name)));
};

// What is run as administrator, also given to copy.
export const exclusionCommand = (folder: string, exclude: boolean): string =>
  `${exclude ? 'Add' : 'Remove'}-MpPreference -ExclusionPath '${folder}'`;

// The same, then asking Defender whether it took it: 0 when it did, 2 when the
// command failed, 3 when it changed nothing, as on a computer managed elsewhere.
const elevatedArguments = (folder: string, exclude: boolean): string => {
  const kept = `(Get-MpPreference).ExclusionPath ${exclude ? '-contains' : '-notcontains'} '${folder}'`;
  return `-NoProfile -NonInteractive -Command "$ErrorActionPreference = 'Stop'; try { ${exclusionCommand(folder, exclude)}; if (${kept}) { exit 0 } else { exit 3 } } catch { exit 2 }"`;
};

// Starts Windows' PowerShell as administrator, which Windows asks about, and
// waits for it. 10 when the person says no (ERROR_CANCELLED), 11 when it did not start.
const elevate = `
$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\\v1.0\\powershell.exe'
$start.Arguments = $env:GLIST_STUDIO_ELEVATED
$start.Verb = 'runas'
$start.UseShellExecute = $true
$start.WindowStyle = 'Hidden'
try {
  $process = [System.Diagnostics.Process]::Start($start)
  $process.WaitForExit()
  if ($null -eq $process.ExitCode) { exit 11 }
  exit $process.ExitCode
} catch {
  $reason = $_.Exception
  while ($reason.InnerException) { $reason = $reason.InnerException }
  if ($reason.NativeErrorCode -eq 1223) { exit 10 }
  exit 11
}`;

export type ExclusionOutcome = 'done' | 'cancelled' | 'refused' | 'failed';

// Adds or removes the exclusion. The folder is checked here, last thing before.
export const setExclusion = async (folder: string, exclude: boolean, run: PowerShell = powerShell, env: NodeJS.ProcessEnv = process.env): Promise<ExclusionOutcome> => {
  if (!mayExclude(folder, env)) return 'failed';
  // Windows' question can wait for someone who has to fetch a password.
  const { code } = await run(elevate, { GLIST_STUDIO_ELEVATED: elevatedArguments(folder, exclude) }, 10 * 60_000);
  return code === 0 ? 'done' : code === 10 ? 'cancelled' : code === 3 ? 'refused' : 'failed';
};

// Whether Defender reads files as they are written, and the names of other
// antivirus programs that are on, which Windows' Security Center lists.
const statusScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$found = @{ defender = $false; others = @() }
try { $status = Get-MpComputerStatus -ErrorAction Stop; $found.defender = [bool]($status.AntivirusEnabled -and $status.RealTimeProtectionEnabled) } catch { }
try {
  $found.others = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction Stop |
    Where-Object { ($_.productState -band 0x1000) -and $_.displayName -notmatch 'Defender' } | ForEach-Object { [string]$_.displayName })
} catch { }
ConvertTo-Json -Compress $found`;

export interface AntivirusState { defender: boolean; others: string[] }

export const readAntivirus = async (run: PowerShell = powerShell): Promise<AntivirusState> => {
  const { output } = await run(statusScript);
  try {
    const found = JSON.parse(output.trim()) as { defender?: unknown; others?: unknown };
    return { defender: found.defender === true, others: Array.isArray(found.others) ? found.others.filter((name): name is string => typeof name === 'string') : [] };
  } catch {
    return { defender: false, others: [] };
  }
};

// The folders excluded from here. Only an administrator may ask Defender which
// it has, so they are remembered; one removed in Windows Security stays listed
// until it is removed here too.
const recordFile = (home: string): string => path.join(home, 'defender.json');
export const excludedFolders = async (home: string): Promise<string[]> => {
  try {
    const folders = JSON.parse(await fs.readFile(recordFile(home), 'utf8')) as unknown;
    return Array.isArray(folders) ? folders.filter((folder): folder is string => typeof folder === 'string') : [];
  } catch { return []; }
};
export const rememberExclusion = async (home: string, folder: string, excluded: boolean): Promise<void> => {
  const others = (await excludedFolders(home)).filter((each) => each.toLowerCase() !== folder.toLowerCase());
  await fs.mkdir(home, { recursive: true });
  await fs.writeFile(recordFile(home), `${JSON.stringify(excluded ? [...others, folder] : others, null, 2)}\n`);
};

export const isWorkspace = (folder: string): boolean => existsSync(path.join(folder, 'GlistEngine', 'engine'));
