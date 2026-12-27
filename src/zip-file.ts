import { promises as fs } from 'node:fs';
import path from 'node:path';
import { crc32, deflateRaw } from 'node:zlib';
import { promisify } from 'node:util';

// A folder as a .zip, for exported apps. Written here since Windows' own tar
// puts names such as "şarkı.ogg" into one in the computer's code page, which
// other systems then read as something else; here they are marked as UTF-8.

const deflate = promisify<Buffer, Buffer>(deflateRaw);
// Without zip64, which some unpackers still lack, sizes have 32 bits and the count 16.
const largest = 0xffff_fffe;
const most = 0xfffe;

const dosTime = (date: Date): number => (
  (((Math.max(1980, date.getFullYear()) - 1980) << 25) | ((date.getMonth() + 1) << 21) | (date.getDate() << 16)
  | (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) >>> 0
);

export class ZipTooLarge extends Error {}

// Every file and folder in `folder`, under `prefix`, one file in memory at a time.
export const zipFolder = async (folder: string, target: string, prefix = ''): Promise<void> => {
  const names: string[] = [];
  const list = async (relative: string): Promise<void> => {
    const entries = await fs.readdir(path.join(folder, relative), { withFileTypes: true });
    if (relative) names.push(`${relative}/`);
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await list(name);
      else names.push(name);
    }
  };
  await list('');
  if (names.length > most) throw new ZipTooLarge();
  const file = await fs.open(target, 'w');
  const index: Buffer[] = [];
  let offset = 0;
  const write = async (data: Buffer): Promise<void> => {
    if (offset + data.length > largest) throw new ZipTooLarge();
    if (data.length > 0) await file.writeFile(data);
    offset += data.length;
  };
  try {
    for (const name of names) {
      const source = path.join(folder, name);
      const stats = await fs.stat(source);
      if (stats.size > largest) throw new ZipTooLarge();
      const directory = name.endsWith('/');
      const content = directory ? Buffer.alloc(0) : await fs.readFile(source);
      const packed = content.length > 0 ? await deflate(content) : content;
      const smaller = packed.length < content.length;
      const data = smaller ? packed : content;
      const stored = Buffer.from(prefix + name, 'utf8');
      // What the entry's header and the index's line have in common.
      const facts = Buffer.alloc(26);
      facts.writeUInt16LE(20, 0);
      facts.writeUInt16LE(0x0800, 2);
      facts.writeUInt16LE(smaller ? 8 : 0, 4);
      facts.writeUInt32LE(dosTime(stats.mtime), 6);
      facts.writeUInt32LE(crc32(content), 10);
      facts.writeUInt32LE(data.length, 14);
      facts.writeUInt32LE(content.length, 18);
      facts.writeUInt16LE(stored.length, 22);
      const line = Buffer.alloc(46);
      line.write('PK\x01\x02', 0, 'latin1');
      // Made on Unix, so that its file modes are read.
      line.writeUInt16LE((3 << 8) | 20, 4);
      facts.copy(line, 6);
      line.writeUInt32LE((((directory ? 0o40755 : 0o100000 | (stats.mode & 0o111 ? 0o755 : 0o644)) << 16) | (directory ? 0x10 : 0)) >>> 0, 38);
      line.writeUInt32LE(offset, 42);
      index.push(line, stored);
      await write(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), facts, stored]));
      await write(data);
    }
    const start = offset;
    const lines = Buffer.concat(index);
    const end = Buffer.alloc(22);
    end.write('PK\x05\x06', 0, 'latin1');
    end.writeUInt16LE(names.length, 8);
    end.writeUInt16LE(names.length, 10);
    end.writeUInt32LE(lines.length, 12);
    end.writeUInt32LE(start, 16);
    await write(lines);
    await write(end);
  } catch (error) {
    await file.close();
    await fs.rm(target, { force: true });
    throw error;
  }
  await file.close();
};
