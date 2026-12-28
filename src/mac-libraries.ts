import { execFile } from 'node:child_process';
import { createPublicKey, verify } from 'node:crypto';
import { existsSync, promises as fs, readFileSync, type Dirent } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { downloadPinned } from './debugger-download';
import { ofBytes, type TellProgress } from './download-progress';
import { isMacSystemLibrary, newest, readOtool } from './native-libraries';

// The libraries an app for every Mac is built with. Homebrew's and MacPorts',
// as installed, are for the processor and the macOS of the Mac they are on. But
// MacPorts has ready-made packages for both processors on its server, from an
// older macOS on too. These are downloaded, checked against MacPorts' own
// signature, and each two made one with Apple's lipo, on this Mac. MacPorts
// need not be installed, and nothing it or Homebrew installed is changed.
// MacPorts makes no MoltenVK, Vulkan's driver on a Mac, so that is Khronos' own.
// Nothing here needs Electron.

const run = promisify(execFile);
const output = async (program: string, ...args: string[]): Promise<string> => (await run(program, args, { maxBuffer: 1 << 26 })).stdout;

const processors = ['arm64', 'x86_64'] as const;
type Processor = typeof processors[number];

// Goes up when what is made of the packages changes, so that it is made again.
const recipe = '1';
// What Glist Engine is built with on a Mac, and what that loads; what else a
// newer version of one loads is found in its package.
const wanted = [
  'assimp', 'brotli', 'bzip2', 'freetype', 'glew', 'glfw', 'glm', 'glslang', 'libpng', 'minizip', 'openssl3', 'pugixml', 'spirv-tools', 'vulkan-headers', 'vulkan-loader', 'zlib',
];
// macOS 12's Darwin: Xcode builds for no older one.
const oldestDarwin = 21;

export interface PackageServer {
  // The first that answers; the signature says whether a package is MacPorts' own.
  sources: string[];
  // As signify writes them: https://github.com/macports/macports-base/tree/master/keys/archives
  keys: string[];
  driver: { source: string; file: string; sha256: string; size: number; library: string };
}
export const macPorts: PackageServer = {
  sources: ['https://packages.macports.org/', 'https://nue.de.packages.macports.org/', 'https://fra.de.packages.macports.org/'],
  keys: ['RWR+PhirBCclQlM0Khae0up57K9Yy8hRstG1AOyawt/HIIGMckQQWlKn'],
  driver: {
    source: 'https://github.com/KhronosGroup/MoltenVK/releases/download/v1.4.2/', file: 'MoltenVK-macos.tar', size: 59_563_008,
    sha256: 'f95765a6229cb7b915990a2890ce12ebe36a730b021545d3d52ae69ce4c4024e', library: 'MoltenVK/MoltenVK/dynamic/dylib/macOS/libMoltenVK.dylib',
  },
};

// ---- What the server has

interface Listed { file: string; size: number }
type Pair = Record<Processor, Listed>;

const numbers = (version: string): number[] => (version.match(/\d+/g) ?? []).map(Number);
const compare = (left: number[], right: number[]): number => {
  for (let at = 0; at < Math.max(left.length, right.length); at += 1) if ((left[at] ?? -1) !== (right[at] ?? -1)) return (left[at] ?? -1) - (right[at] ?? -1);
  return 0;
};
const units: Record<string, number> = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3 };

// The newest version of a port that the server's page about it lists for both
// processors on this Darwin, such as glfw-3.5.1_0+docs.darwin_21.arm64.tbz2.
export const choosePackage = (page: string, port: string, darwin: number): Pair | null => {
  const versions = new Map<string, { order: number[]; variants: number; files: Partial<Pair> }>();
  for (const [, address, about] of page.matchAll(/<a href="([^"/]+\.tbz2)">[^<]*<\/a>([^\n]*)/g)) {
    const file = decodeURIComponent(address);
    const parts = file.startsWith(`${port}-`) && /^(\d[^+]*)_(\d+)((?:\+\w+)*)\.(?:darwin_(\d+|any)|any_any)\.(arm64|x86_64|noarch)\.tbz2$/.exec(file.slice(port.length + 1));
    if (!parts || !(parts[5] === 'noarch' || Number(parts[4]) === darwin) || parts[3].includes('+universal')) continue;
    const [, version, revision, variants, , processor] = parts;
    const [, amount, unit] = />\s*([\d.]+)([KMG]?)\s*<\/td>\s*<\/tr>/.exec(about) ?? ['', '0', ''];
    const listed = { file, size: Math.round(Number(amount) * units[unit]) };
    const key = `${version}_${revision}${variants}`;
    const known = versions.get(key) ?? { order: [...numbers(version), -1, Number(revision)], variants: variants.length, files: {} };
    for (const each of processors) if (processor === 'noarch' || processor === each) known.files[each] ??= listed;
    versions.set(key, known);
  }
  const [best] = [...versions.values()].filter(({ files }) => files.arm64 && files.x86_64).sort((left, right) => compare(right.order, left.order) || left.variants - right.variants);
  return best ? best.files as Pair : null;
};

// The ports a package needs, as MacPorts wrote it down.
export const neededPorts = (contents: string): string[] => [...contents.matchAll(/^@pkgdep (.+)-[^-]+_\d+(?:\+\w+)*$/gm)]
  .map((line) => line[1]).filter((port) => !/^MoltenVK/i.test(port));

// signify's keys and signatures, as OpenBSD has them: a line about it, then in
// base64 "Ed", the number of the key, and the key or the signature.
export const isSigned = (data: Buffer, signature: string, keys: string[]): boolean => {
  const signed = Buffer.from(signature.split('\n')[1] ?? '', 'base64');
  if (signed.length !== 74 || signed.toString('latin1', 0, 2) !== 'Ed') return false;
  return keys.map((key) => Buffer.from(key, 'base64')).some((key) => key.subarray(2, 10).equals(signed.subarray(2, 10)) && verify(
    null, data, createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]), format: 'der', type: 'spki' }), signed.subarray(10),
  ));
};

const addressOf = (source: string, port: string, file = ''): string => `${source}${port}/${encodeURIComponent(file)}`;
// From the first server that has it, as `read` takes it.
const fromServers = async <T>({ sources }: PackageServer, port: string, file: string, signal: AbortSignal, read: (address: string, response: Response) => Promise<T>): Promise<T> => {
  const failures: string[] = [];
  for (const source of sources) {
    try {
      const address = addressOf(source, port, file);
      // A page is small, so a server that takes long over one is passed by.
      return await read(address, await get(address, file ? signal : AbortSignal.any([signal, AbortSignal.timeout(30_000)])));
    } catch (error) {
      signal.throwIfAborted();
      failures.push(`${new URL(source).host}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`${file || port}: ${failures.join('; ')}`);
};
const get = async (address: string, signal: AbortSignal): Promise<Response> => {
  const response = await fetch(address, { headers: { 'User-Agent': 'Glist Studio' }, signal });
  if (!response.ok || !response.body) throw new Error(`answered ${response.status}`);
  return response;
};

// Some at a time, so that no server is asked for all at once.
const each = async <T, R>(items: T[], work: (item: T) => Promise<R>, together = 5): Promise<R[]> => {
  const results: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: together }, async () => {
    while (next < items.length) {
      const at = next;
      next += 1;
      results[at] = await work(items[at]);
    }
  }));
  return results;
};

// ---- Made one

const prefix = '/opt/local';
// MacPorts keeps each version of OpenSSL in a folder of its own.
const roots = ['', path.join('libexec', 'openssl3')];
const programsOnly = /\.a$|^(openssl-3|engines-3|ossl-modules|python.*|ruby.*)$/;

// Found by where they are, wherever that is. What only static libraries need is
// left out, and that CMake asks for programs, such as glslang's, which are too.
const relocated = (text: string, file: string, folder: string): string => (file.endsWith('.pc')
  ? text.replace(/^(Libs|Requires|Cflags)\.private:.*\n?/gm, '').replace(/\/opt\/local(\/libexec\/openssl3)?(?![\w.-])/g, '${pcfiledir}/../..')
  : text.replace(/^list\(APPEND _\w*check_files_for_\S+ "\$\{_IMPORT_PREFIX\}\/bin\/.*\n/gim, '')
    .replace(/\/opt\/local(\/libexec\/openssl3)?(?![\w.-])/g, `\${CMAKE_CURRENT_LIST_DIR}/${path.relative(path.dirname(file), folder)}`));

// One package of a port and its other half into the folder of all of them.
const join = async (halves: Record<Processor, string>, folder: string): Promise<void> => {
  for (const root of roots) {
    const [mine, other] = [halves.arm64, halves.x86_64].map((half) => path.join(half, prefix, root));
    for (const part of ['include', 'lib', 'share/cmake', 'share/glm']) {
      if (!existsSync(path.join(mine, part))) continue;
      await fs.cp(path.join(mine, part), path.join(folder, part), {
        recursive: true, verbatimSymlinks: true, filter: (source) => !programsOnly.test(path.basename(source)),
      });
    }
    const libraries = (await fs.readdir(path.join(mine, 'lib'), { withFileTypes: true }).catch((): Dirent[] => [])).filter((entry) => entry.isFile() && entry.name.endsWith('.dylib'));
    for (const { name } of libraries) {
      const target = path.join(folder, 'lib', name);
      await fs.rm(target);
      await run('lipo', ['-create', path.join(mine, 'lib', name), path.join(other, 'lib', name), '-output', target]);
    }
  }
};

// A library that loads the others from beside it, and the oldest macOS it is for.
const settle = async (file: string): Promise<string> => {
  const about = await output('otool', '-arch', 'all', '-l', file);
  const { needed, runPaths, minimum } = readOtool(about);
  const itself = path.basename(/cmd LC_ID_DYLIB[\s\S]*?\n\s*name (.*) \(offset/.exec(about)?.[1] ?? file);
  const changed = needed.map(({ name }) => name).filter((name) => !isMacSystemLibrary(name) && !name.startsWith('@rpath/'));
  const lost = [...changed, itself].find((name) => !existsSync(path.join(path.dirname(file), path.basename(name))));
  if (lost) throw new Error(`${path.basename(file)} needs ${lost}, which no package has.`);
  const missing = (await output('lipo', '-archs', file)).trim().split(/\s+/);
  if (!processors.every((processor) => missing.includes(processor))) throw new Error(`${path.basename(file)} is for ${missing.join(' ')} only.`);
  await fs.chmod(file, 0o755);
  await run('install_name_tool', [
    '-id', `@rpath/${itself}`, ...changed.flatMap((name) => ['-change', name, `@rpath/${path.basename(name)}`]), ...runPaths.flatMap((folder) => ['-delete_rpath', folder]), file,
  ]);
  // Its signature is of the file as it was, and Apple silicon runs nothing without one.
  await run('codesign', ['--force', '--sign', '-', file]);
  return minimum;
};

// curl is macOS' own, which has no such file.
const curl = 'Name: libcurl\nDescription: curl, as macOS has it\nVersion: 7.79.1\nLibs: -lcurl\n';

const settleAll = async (folder: string): Promise<string> => {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
  for (const file of files.filter((name) => /\.(pc|cmake)$/.test(name))) {
    await fs.writeFile(file, relocated(await fs.readFile(file, 'utf8'), file, folder));
  }
  await fs.writeFile(path.join(folder, 'lib', 'pkgconfig', 'libcurl.pc'), curl);
  const libraries = files.filter((file) => path.dirname(file) === path.join(folder, 'lib') && file.endsWith('.dylib'));
  return newest(await each(libraries, settle));
};

// ---- Installed

// Where they are, and the oldest macOS an app made with them runs on.
export interface MacLibraries { folder: string; minimum: string }

const place = (home: string): string => path.join(home, 'mac-libraries');
// Written last, so a folder without it is an install that did not finish.
const doneFile = 'installed.json';

export const installedMacLibraries = (home: string): MacLibraries | null => {
  const folder = path.join(place(home), recipe);
  try {
    const { minimum } = JSON.parse(readFileSync(path.join(folder, doneFile), 'utf8'));
    return typeof minimum === 'string' && /^\d+(\.\d+)*$/.test(minimum) ? { folder, minimum } : null;
  } catch {
    return null;
  }
};

export const installMacLibraries = async (home: string, tell: TellProgress, stop?: AbortSignal, server = macPorts): Promise<MacLibraries> => {
  const already = installedMacLibraries(home);
  if (already) return already;
  const staging = path.join(place(home), `.${process.pid}-installing`);
  // One that fails ends the others.
  const ended = new AbortController();
  const signal = AbortSignal.any([ended.signal, ...(stop ? [stop] : [])]);
  await fs.rm(staging, { recursive: true, force: true });
  await fs.mkdir(staging, { recursive: true });
  try {
    const pages = new Map(await each(wanted, async (port): Promise<[string, string]> => [port, await fromServers(server, port, '', signal, (_, response) => response.text())]));
    // The oldest macOS there is all of them for.
    const newestDarwin = Math.max(oldestDarwin, ...[...pages.values()].flatMap((page) => [...page.matchAll(/\.darwin_(\d+)\./g)].map((found) => Number(found[1]))));
    let darwin = oldestDarwin;
    while (darwin <= newestDarwin && !wanted.every((port) => choosePackage(pages.get(port) as string, port, darwin))) darwin += 1;

    let [received, total] = [0, server.driver.size];
    const arrived = (bytes: number): void => { received += bytes; tell(ofBytes(received, total)); };
    const fetched = new Map<string, Record<Processor, string>>();
    const fetchPort = async (port: string): Promise<string[]> => {
      const page = pages.get(port) ?? await fromServers(server, port, '', signal, (_, response) => response.text());
      const chosen = choosePackage(page, port, darwin);
      if (!chosen) throw new Error(`MacPorts has no ${port} for both processors.`);
      if (!pages.has(port)) total += chosen.arm64.size + chosen.x86_64.size;
      const halves = { arm64: path.join(staging, port, 'arm64'), x86_64: path.join(staging, port, 'x86_64') };
      fetched.set(port, halves);
      for (const processor of processors) {
        const { file } = chosen[processor];
        const data = await fromServers(server, port, file, signal, async (address, response) => {
          const chunks: Uint8Array[] = [];
          for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) { chunks.push(chunk); arrived(chunk.length); }
          const whole = Buffer.concat(chunks);
          if (!isSigned(whole, await (await get(`${address}.sig`, signal)).text(), server.keys)) throw new Error('not signed by MacPorts');
          return whole;
        });
        const archive = path.join(staging, port, `${processor}.tbz2`);
        await fs.mkdir(halves[processor], { recursive: true });
        await fs.writeFile(archive, data);
        await run('tar', ['-xjf', archive, '-C', halves[processor]]);
        await fs.rm(archive);
      }
      return neededPorts(await fs.readFile(path.join(halves.arm64, '+CONTENTS'), 'utf8'));
    };
    const driverPart = path.join(staging, server.driver.file);
    const fetchDriver = async (): Promise<void> => {
      let before = 0;
      await downloadPinned([server.driver.source], server.driver, driverPart, (bytes) => { arrived(bytes - before); before = bytes; }, signal);
      await run('tar', ['-xf', driverPart, '-C', staging, server.driver.library]);
      await fs.rm(driverPart);
    };
    for (const port of wanted) { const pair = choosePackage(pages.get(port) as string, port, darwin); if (pair) total += pair.arm64.size + pair.x86_64.size; }
    const [, needs] = await Promise.all([fetchDriver(), each(wanted, fetchPort)]);
    for (let more = needs.flat(); more.length > 0;) {
      const unknown = [...new Set(more)].filter((port) => !fetched.has(port));
      more = (await each(unknown, fetchPort)).flat();
    }

    tell({ part: 1, received, total });
    const folder = path.join(staging, 'all');
    await fs.mkdir(path.join(folder, 'lib', 'pkgconfig'), { recursive: true });
    for (const halves of fetched.values()) await join(halves, folder);
    await fs.copyFile(path.join(staging, server.driver.library), path.join(folder, 'lib', path.basename(server.driver.library)));
    const minimum = await settleAll(folder);
    signal.throwIfAborted();
    await fs.writeFile(path.join(folder, doneFile), `${JSON.stringify({ minimum, darwin, ports: [...fetched.keys()] }, null, 2)}\n`);
    // Another window may have been doing the same.
    if (!installedMacLibraries(home)) {
      await fs.rm(path.join(place(home), recipe), { recursive: true, force: true });
      await fs.rename(folder, path.join(place(home), recipe));
    }
  } catch (error) {
    ended.abort();
    throw error;
  } finally {
    await fs.rm(staging, { recursive: true, force: true, maxRetries: 5 });
  }
  // What an older Glist Studio made of them.
  for (const entry of await fs.readdir(place(home))) {
    if (/^\d+$/.test(entry) && entry !== recipe) await fs.rm(path.join(place(home), entry), { recursive: true, force: true });
  }
  return installedMacLibraries(home) as MacLibraries;
};

// ---- A build with them

// For CMake: both processors, these libraries, and none this Mac has installed.
// The rest is in the export's include (app-export.ts), after the app's own settings.
export const universalArguments = ({ folder, minimum }: MacLibraries): string[] => [
  `-DGLIST_STUDIO_MAC_LIBRARIES=${folder}`, '-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64', `-DCMAKE_OSX_DEPLOYMENT_TARGET=${minimum}`,
  `-DCMAKE_PREFIX_PATH=${folder}`, `-DCMAKE_BUILD_RPATH=${path.join(folder, 'lib')}`, `-DCMAKE_IGNORE_PREFIX_PATH=${installedPrefixes.join(';')}`,
];
// Where Homebrew, on Apple silicon and on Intel, and MacPorts install.
export const installedPrefixes = ['/opt/homebrew', '/opt/local', '/usr/local'];
export const universalEnvironment = ({ folder }: MacLibraries): Record<string, string> => ({ PKG_CONFIG_LIBDIR: path.join(folder, 'lib', 'pkgconfig'), PKG_CONFIG_PATH: '' });

// The libraries a build folder was made for; what CMake found there it keeps.
export const builtWith = (cmakeCache: string): string => /^GLIST_STUDIO_MAC_LIBRARIES:[^=\n]*=(.*)$/m.exec(cmakeCache)?.[1] ?? '';

// What kept a build from being for both processors, by its name: a library that
// is for one only, as a plugin's own or one installed on this Mac may be, or one
// that is not among these. Null when it failed for another reason.
export const forOneOnly = (built: string, prefixes = installedPrefixes): string | null => {
  // eslint-disable-next-line no-control-regex
  const text = built.replace(/\x1b\[[\d;]*[A-Za-z]/g, '');
  const library = /ignoring file '?([^',\n]+)'?[,:].*(?:found architecture|but attempting to link|missing required architecture)/.exec(text)?.[1]
    ?? /ld: library '([^'\n]+)' not found/.exec(text)?.[1]
    ?? /required packages were not found:\s*\n\s*(?:-- )?- ([^\n]+)/.exec(text)?.[1]
    ?? /CMake Error at [^\n]*\n\s*Could (?:NOT|not) find (?:a package configuration file provided by )?"?([\w.+-]+)/.exec(text)?.[1];
  if (library) return path.basename(library.trim());
  // A header this Mac has, from a library of its own.
  const header = /fatal error: '([^'\n]+)' file not found/.exec(text)?.[1];
  return header && prefixes.some((folder) => existsSync(path.join(folder, 'include', header))) ? header : null;
};
