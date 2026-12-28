// How far something that downloads has come, for the notice that shows it
// (download-notice.ts): as bytes received, or read from what git and
// Emscripten's installer write about their own. Nothing here needs Electron.

export type Progress = Omit<GlistDownload, 'id'>;
export type TellProgress = (progress: Progress) => void;

// Only what a bar would show: each whole percent once, not every piece received.
export const steadily = (tell: TellProgress): TellProgress => {
  let last: string | null = null;
  return (progress) => {
    const now = `${progress.name ?? ''}|${progress.unpacking ?? ''}|${progress.part === undefined ? '' : Math.floor(progress.part * 100)}`;
    if (now === last) return;
    last = now;
    tell(progress);
  };
};

export const ofBytes = (received: number, total: number, name?: string): Progress => ({ part: total ? Math.min(1, received / total) : undefined, received, total, name });

// Git's own, with --progress: "Receiving objects:  45% (123/270), 12.30 MiB |
// 3.10 MiB/s", each written over the one before, in the user's language. The
// first of this computer's steps is the download; working out the files and
// writing them are quick. (With --quiet too, git leaves that first one out.)
// What is left of the text, git's messages, is given back.
const step = /^(remote: )?(.+?): +(\d+)% \(\d+\/\d+\)(?:, ([\d.,]+) (\S+))?/;
const remoteStep = /^remote: (?:.+: \d+, \S+\.|Total \d+ .*)\s*$/;
const cloning = /^\S.*'.+'.*\.\.\.\s*$/;
const units: Record<string, number> = { bytes: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 };
export const readGitProgress = (tell: TellProgress): { read(text: string): string; rest(): string } => {
  const steps: string[] = [];
  const told = steadily(tell);
  let unfinished = '';
  const keep = (line: string): boolean => {
    const found = step.exec(line);
    if (!found) return !remoteStep.test(line) && !cloning.test(line);
    const [, remote, name, percent, amount, unit] = found;
    if (remote) return false;
    if (!steps.includes(name)) steps.push(name);
    const at = steps.indexOf(name);
    const received = amount && units[unit] ? Number(amount.replace(',', '.')) * units[unit] : undefined;
    if (at === 0) told({ part: (Number(percent) / 100) * 0.9, received });
    else told({ part: Math.min(1, 0.9 + (at - 1) * 0.05 + (Number(percent) / 100) * 0.05) });
    return false;
  };
  return {
    read: (text) => {
      const lines = (unfinished + text).split(/(?<=[\r\n])/);
      unfinished = /[\r\n]$/.test(lines.at(-1) ?? '') ? '' : lines.pop() ?? '';
      return lines.filter(keep).join('');
    },
    rest: () => {
      const line = unfinished;
      unfinished = '';
      return line && keep(line) ? line : '';
    },
  };
};

// emsdk's: "Downloading: <file> from <address>", then curl's bar on macOS
// ("####   45.6%") and one of 76 dashes elsewhere (" [-----"), for each of the
// files it installs, and "Unpacking '<file>' ...".
const dashes = 76;
export const readEmsdkProgress = (tell: TellProgress): ((text: string) => void) => {
  const told = steadily(tell);
  const nameOf = (file: string): string => file.split(/[\\/]/).at(-1) ?? file;
  let unfinished = '';
  let name: string | null = null;
  let size = 0;
  const look = (line: string, whole: boolean): void => {
    const started = whole ? /^Downloading: (.+) from \S+?(?:, (\d+) Bytes)?\s*$/.exec(line) : null;
    const unpacking = whole ? /^Unpacking '(.+?)'/.exec(line) : null;
    if (started) {
      name = nameOf(started[1]);
      size = Number(started[2]) || 0;
      told({ part: 0, name });
    } else if (unpacking) {
      told({ name: nameOf(unpacking[1]), unpacking: true });
      name = null;
    } else if (name) {
      const percent = /(\d+(?:\.\d+)?)%\s*$/.exec(line)?.[1];
      const drawn = /^ \[(-*)/.exec(line)?.[1].length;
      const part = percent ? Number(percent) / 100 : drawn === undefined ? undefined : Math.min(1, drawn / dashes);
      if (part !== undefined) told({ part, name, ...(size ? { received: part * size, total: size } : {}) });
    }
  };
  return (text) => {
    const lines = (unfinished + text).split(/[\r\n]+/);
    unfinished = lines.pop() ?? '';
    lines.forEach((line) => look(line, true));
    look(unfinished, false);
  };
};
