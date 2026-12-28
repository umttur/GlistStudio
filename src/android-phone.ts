import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';

// An exported app put on the phones connected to this computer, and started
// there, with adb, which is in the Android SDK. Nothing here needs Electron.

export interface Phone { serial: string; state: string; name: string }
export type PhoneProblem = 'none' | 'unauthorized' | 'offline' | 'otherKey' | 'newer' | 'old' | 'refused' | 'space' | 'other';
export class PhoneError extends Error {
  constructor(readonly kind: PhoneProblem, message = '') { super(message); }
}

export const findAdb = (sdk: string, platform: NodeJS.Platform = process.platform): string | null => {
  const file = path.join(sdk, 'platform-tools', platform === 'win32' ? 'adb.exe' : 'adb');
  return existsSync(file) ? file : null;
};

// "R58M12ABCDE device usb:1-1 product:o1sxeea model:SM_G991B device:o1s transport_id:1", by line.
export const readPhones = (output: string): Phone[] => output.split(/\r?\n/).flatMap((line) => {
  const [, serial, state, rest] = /^(\S+)\s+(device|unauthorized|offline|authorizing|connecting|recovery|sideload|bootloader|no permissions)\b(.*)$/.exec(line) ?? [];
  return serial ? [{ serial, state, name: (/\bmodel:(\S+)/.exec(rest)?.[1] ?? serial).replace(/_/g, ' ') }] : [];
});

// Why Android did not take an app, by what adb says of it.
export const installProblem = (output: string): PhoneError => {
  const code = /INSTALL_[A-Z_]+/.exec(output)?.[0] ?? '';
  const kind: PhoneProblem = /UPDATE_INCOMPATIBLE|SHARED_USER_INCOMPATIBLE/.test(code) ? 'otherKey'
    : /VERSION_DOWNGRADE/.test(code) ? 'newer'
      : /OLDER_SDK/.test(code) ? 'old'
        : /USER_RESTRICTED|ABORTED|VERIFICATION_FAILURE/.test(code) ? 'refused'
          : /INSUFFICIENT_STORAGE/.test(code) ? 'space' : 'other';
  const said = output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !/^(Performing|Serving|All files|Success)/.test(line));
  return new PhoneError(kind, said.at(-1) ?? '');
};

// adb leaves a server running, which another program's adb may be using too.
const adbPort = 5037;
const serverRuns = (): Promise<boolean> => new Promise((resolve) => {
  const socket = connect({ host: '127.0.0.1', port: adbPort });
  const done = (runs: boolean): void => { socket.destroy(); resolve(runs); };
  socket.setTimeout(1000, () => done(false));
  socket.once('connect', () => done(true)).once('error', () => done(false));
});
let startedBy: string | null = null;
// Stops the server, if it was started from here, when the studio goes, which
// does not wait for it. Until then it runs, as phones may ask again after it.
export const letPhonesGo = (): void => {
  if (startedBy) spawn(startedBy, ['kill-server'], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', (): undefined => undefined).unref();
  startedBy = null;
};

export const installOnPhones = async (
  adb: string, apk: string, id: string,
  { wait = 1000, tries = 15, running = serverRuns }: { wait?: number; tries?: number; running?: () => Promise<boolean> } = {},
): Promise<string[]> => {
  const command = (args: string[], timeout: number): Promise<{ failed: boolean; output: string }> => new Promise((resolve) => {
    execFile(adb, args, { timeout, windowsHide: true, maxBuffer: 1_000_000 }, (failure, stdout, stderr) => {
      resolve({ failed: failure !== null, output: `${stdout}\n${stderr}`.trim() || (failure?.message ?? '') });
    });
  });
  if (!(await running())) startedBy = adb;
  // A server that has just started finds a phone after a moment, and a phone
  // that does not know this computer asks first, which takes its owner longer.
  let phones: Phone[] = [];
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const { failed, output } = await command(['devices', '-l'], 20_000);
    if (failed) throw new PhoneError('other', output);
    phones = readPhones(output);
    if (phones.some((phone) => phone.state === 'device') || (phones.length === 0 && attempt >= Math.min(3, tries - 1))) break;
    await new Promise((resolve) => { setTimeout(resolve, wait); });
  }
  const ready = phones.filter((phone) => phone.state === 'device');
  if (ready.length === 0) {
    throw new PhoneError(phones.length === 0 ? 'none' : phones.some((phone) => /^(unauthorized|authorizing|no permissions)$/.test(phone.state)) ? 'unauthorized' : 'offline');
  }
  for (const { serial } of ready) {
    const { failed, output } = await command(['-s', serial, 'install', '-r', apk], 300_000);
    // Older ones say why, and that they are done.
    if (failed || /^Failure\b/m.test(output)) throw installProblem(output);
    await command(['-s', serial, 'shell', 'monkey', '-p', id, '-c', 'android.intent.category.LAUNCHER', '1'], 20_000);
  }
  return ready.map((phone) => phone.name);
};
