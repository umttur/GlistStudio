// The libraries a built program loads, read from the program itself on Windows
// and Linux, and from what otool says of it on macOS, so that an exported app
// carries them all (app-export.ts). Nothing here runs anything or needs Electron.

// ---- Windows (PE)

// The DLLs a program or DLL names: those it cannot start without, and those it
// loads when first used.
export const peImports = (file: Buffer): { needed: string[]; delayed: string[] } => {
  const bad = (): Error => new Error('not a Windows program');
  if (file.length < 0x40 || file.toString('latin1', 0, 2) !== 'MZ') throw bad();
  const pe = file.readUInt32LE(0x3c);
  if (pe + 24 > file.length || file.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw bad();
  const optional = pe + 24;
  const wide = file.readUInt16LE(optional) === 0x20b;
  const directories = optional + (wide ? 112 : 96);
  const count = file.readUInt32LE(directories - 4);
  const sections = optional + file.readUInt16LE(pe + 20);
  const offsetOf = (address: number): number => {
    for (let index = 0; index < file.readUInt16LE(pe + 6); index += 1) {
      const at = sections + index * 40;
      const start = file.readUInt32LE(at + 12);
      if (address >= start && address < start + file.readUInt32LE(at + 16)) return address - start + file.readUInt32LE(at + 20);
    }
    return -1;
  };
  // A table of entries, each naming its DLL at `name` in it, ended by an empty one.
  const names = (directory: number, size: number, name: number): string[] => {
    if (directory >= count) return [];
    const address = file.readUInt32LE(directories + directory * 8);
    const found: string[] = [];
    for (let at = address ? offsetOf(address) : -1; at >= 0 && at + size <= file.length; at += size) {
      const text = offsetOf(file.readUInt32LE(at + name));
      if (file.readUInt32LE(at + name) === 0 || text < 0) break;
      found.push(file.toString('latin1', text, file.indexOf(0, text)));
    }
    return found;
  };
  return { needed: names(1, 20, 12), delayed: names(13, 32, 4) };
};

// DLLs that may be in System32 without being Windows' own: put there by an
// installer or a driver, so another computer may lack them.
const notWindowsOwn = /^(vcruntime|msvcp|concrt|vcomp|vccorlib|mfc)\d+.*\.dll$|^(vulkan-1|openal32|d3dx\d+_\d+|xinput1_[123]|xaudio2_[0-7])\.dll$/i;
export const isWindowsOwn = (name: string): boolean => !notWindowsOwn.test(name);
// Names Windows answers itself, with no file of theirs.
export const isApiSet = (name: string): boolean => /^(api|ext)-ms-/i.test(name);

// ---- Linux (ELF)

interface ElfText { offset: number; text: string }
export interface ElfFacts { needed: ElfText[]; runPath: ElfText | null; glibc: string }

export const elfFacts = (file: Buffer): ElfFacts => {
  if (file.length < 64 || file.toString('latin1', 0, 4) !== '\x7fELF') throw new Error('not a Linux program');
  if (file[4] !== 2 || file[5] !== 1) throw new Error('not a 64-bit Linux program');
  const number = (at: number): number => Number(file.readBigUInt64LE(at));
  const headers = Array.from({ length: file.readUInt16LE(0x38) }, (_, index) => number(0x20) + index * file.readUInt16LE(0x36))
    .map((at) => ({ type: file.readUInt32LE(at), offset: number(at + 8), address: number(at + 16), size: number(at + 32) }));
  const dynamic = headers.find((header) => header.type === 2);
  if (!dynamic) return { needed: [], runPath: null, glibc: '' };
  const entries: Array<[number, number]> = [];
  for (let at = dynamic.offset; at < dynamic.offset + dynamic.size && number(at) !== 0; at += 16) entries.push([number(at), number(at + 8)]);
  const valueOf = (tag: number): number => entries.find(([each]) => each === tag)?.[1] ?? 0;
  const table = valueOf(5);
  const holder = headers.find((header) => header.type === 1 && table >= header.address && table < header.address + header.size);
  const strings = holder ? table - holder.address + holder.offset : table;
  const textAt = (value: number): ElfText => ({ offset: strings + value, text: file.toString('utf8', strings + value, file.indexOf(0, strings + value)) });
  const path = entries.find(([tag]) => tag === 29) ?? entries.find(([tag]) => tag === 15);
  // The newest glibc whose functions it uses, which the computer it runs on needs at least.
  const versions = file.toString('latin1', strings, strings + valueOf(10)).match(/GLIBC_\d+\.\d+/g) ?? [];
  return {
    needed: entries.filter(([tag]) => tag === 1).map(([, value]) => textAt(value)),
    runPath: path ? textAt(path[1]) : null,
    glibc: newest(versions.map((version) => version.slice(6))),
  };
};

// Writes a shorter text over one in the file; false when it does not fit.
export const replaceElfText = (file: Buffer, { offset, text }: ElfText, by: string): boolean => {
  const room = Buffer.byteLength(text);
  if (Buffer.byteLength(by) > room) return false;
  file.fill(0, offset, offset + room);
  file.write(by, offset, 'utf8');
  return true;
};

// Libraries by the names programs ask for, and where the system finds them, as ldd says.
export const readLdd = (text: string): Map<string, string> => new Map(
  [...text.matchAll(/^\s*(\S+) => (\/.*?) \(0x[0-9a-f]+\)$/gm)].map((line) => [line[1], line[2]]),
);

// What stays the system's: glibc and the compiler's runtime, which only work
// with the rest of the system, and what comes with its graphics, windows and
// sound, as AppImages leave them out. zlib and expat are loaded by the graphics
// driver too, which may need newer ones than an exported app would bring.
const systemLibrary = new RegExp(`^(${[
  'ld-linux.*', 'linux-vdso', 'libc', 'libm', 'libmvec', 'libdl', 'libpthread', 'librt', 'libresolv', 'libutil', 'libnsl', 'libanl', 'libstdc\\+\\+', 'libgcc_s',
  'libGL', 'libGLX', 'libGLdispatch', 'libEGL', 'libOpenGL', 'libGLESv\\d.*', 'libdrm.*', 'libgbm', 'libglapi',
  'libX11', 'libX11-xcb', 'libxcb.*', 'libXau', 'libXdmcp', 'libXext', 'libwayland-.*',
  'libasound', 'libjack', 'libpulse.*', 'libpipewire.*', 'libfontconfig', 'libz', 'libexpat',
].join('|')})\\.so(\\.|$)`);
export const isLinuxSystemLibrary = (name: string): boolean => systemLibrary.test(name);

// ---- macOS (Mach-O, as otool -l describes it)

export interface MachFacts { needed: Array<{ name: string; weak: boolean }>; runPaths: string[]; minimum: string }

export const readOtool = (text: string): MachFacts => {
  const facts: MachFacts = { needed: [], runPaths: [], minimum: '' };
  for (const command of text.split(/^Load command \d+$/m).slice(1)) {
    const kind = /^\s*cmd (\S+)$/m.exec(command)?.[1] ?? '';
    const value = /^\s*(?:name|path) (.*) \(offset \d+\)$/m.exec(command)?.[1] ?? '';
    if (kind === 'LC_RPATH') {
      if (!facts.runPaths.includes(value)) facts.runPaths.push(value);
    } else if (/^LC_(LOAD|LOAD_WEAK|REEXPORT|LAZY_LOAD|LOAD_UPWARD)_DYLIB$/.test(kind)) {
      if (!facts.needed.some((each) => each.name === value)) facts.needed.push({ name: value, weak: kind === 'LC_LOAD_WEAK_DYLIB' });
    } else if (kind === 'LC_BUILD_VERSION' || kind === 'LC_VERSION_MIN_MACOSX') {
      facts.minimum = newest([facts.minimum, /^\s*(?:minos|version) ([\d.]+)$/m.exec(command)?.[1] ?? '']);
    }
  }
  return facts;
};

export const isMacSystemLibrary = (name: string): boolean => name.startsWith('/usr/lib/') || name.startsWith('/System/');

// ---- Versions

export const newest = (versions: string[]): string => versions.reduce((best, version) => {
  const [left, right] = [best, version].map((each) => each.split('.').map(Number));
  for (let at = 0; at < Math.max(left.length, right.length); at += 1) {
    if ((left[at] || 0) !== (right[at] || 0)) return (left[at] || 0) > (right[at] || 0) ? best : version;
  }
  return best || version;
}, '');
