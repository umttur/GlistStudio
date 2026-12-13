import { promises as fs } from 'node:fs';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';

// A zip archive unpacked without a program of the system's: GNU tar, which
// Linux has, cannot read one, and unzip is not always installed. Entries
// stored or deflated, each checked against its CRC; Unix modes kept, so a
// program stays runnable; a name that would land outside the folder, or a
// link, refused. Archives over 4 GB (zip64) are not read.

export interface ZipEntry {
  name: string;
  directory: boolean;
  // Unix mode bits, when the archive was made on Unix.
  mode: number | null;
  data(): Buffer;
}

const endOfDirectory = 0x06054b50;
const directoryEntry = 0x02014b50;
const localEntry = 0x04034b50;

export const readZip = (buffer: Buffer): ZipEntry[] => {
  // The end record is the last thing in the file, before a comment of at most 64 KB.
  let end = -1;
  for (let at = buffer.length - 22; at >= Math.max(0, buffer.length - 22 - 0xffff); at -= 1) {
    if (buffer.readUInt32LE(at) === endOfDirectory) { end = at; break; }
  }
  if (end < 0) throw new Error('not a zip archive');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error('a zip64 archive, which is not read');
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > buffer.length || buffer.readUInt32LE(at) !== directoryEntry) throw new Error('a damaged zip archive');
    const system = buffer.readUInt16LE(at + 4) >> 8;
    const method = buffer.readUInt16LE(at + 10);
    const crc = buffer.readUInt32LE(at + 16);
    const compressed = buffer.readUInt32LE(at + 20);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const skipped = buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
    const external = buffer.readUInt32LE(at + 38);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + skipped;
    entries.push({
      name,
      directory: name.endsWith('/'),
      // 3 is Unix, whose mode is the high half of the external attributes.
      mode: system === 3 ? (external >>> 16) & 0xffff : null,
      data: () => {
        if (buffer.readUInt32LE(local) !== localEntry) throw new Error(`${name}: a damaged zip archive`);
        const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        const raw = buffer.subarray(start, start + compressed);
        let data: Buffer;
        if (method === 0) data = raw;
        else if (method === 8) data = inflateRawSync(raw);
        else throw new Error(`${name}: packed in a way that is not read (${method})`);
        if (data.length !== size || crc32(data) !== crc) throw new Error(`${name}: damaged`);
        return data;
      },
    });
  }
  return entries;
};

// The parts of an entry's name, or null when it would leave the folder.
const safeParts = (name: string): string[] | null => {
  if (name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/.test(name)) return null;
  const parts = name.split('/').filter((part) => part !== '' && part !== '.');
  return parts.some((part) => part === '..') ? null : parts;
};

export const extractZip = async (archive: string, folder: string): Promise<void> => {
  const entries = readZip(await fs.readFile(archive));
  for (const entry of entries) {
    const parts = safeParts(entry.name);
    if (!parts) throw new Error(`${entry.name}: outside the folder it is unpacked into`);
    if (parts.length === 0) continue;
    const target = path.join(folder, ...parts);
    if (entry.directory) {
      await fs.mkdir(target, { recursive: true });
      continue;
    }
    if (entry.mode !== null && (entry.mode & 0o170000) === 0o120000) throw new Error(`${entry.name}: a link, which is not unpacked`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, entry.data(), { mode: entry.mode !== null && entry.mode & 0o777 ? entry.mode & 0o777 : 0o644 });
  }
};
