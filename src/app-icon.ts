// An app's icon in the files Windows and macOS keep one in, both of which take
// it as PNGs of several sizes. The window makes those (export-dialog.ts), as it
// can draw images and the backend cannot.

export type IconSizes = Map<number, Buffer>;

const pngMark = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const iconPixels = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

// The PNGs as the window sends them, in base64 by size, without what is not one.
export const readIconSizes = (value: unknown): IconSizes => {
  const sizes: IconSizes = new Map();
  if (typeof value !== 'object' || value === null) return sizes;
  for (const size of iconPixels) {
    const data = (value as Record<string, unknown>)[size];
    const png = typeof data === 'string' ? Buffer.from(data, 'base64') : Buffer.alloc(0);
    if (png.length > 24 && png.subarray(0, 8).equals(pngMark) && png.readUInt32BE(16) === size && png.readUInt32BE(20) === size) sizes.set(size, png);
  }
  return sizes;
};

// Windows: a list of the images, then the images. A side of 256 is written as 0.
export const icoFile = (sizes: IconSizes): Buffer | null => {
  const images = [...sizes].filter(([size]) => size <= 256);
  if (images.length === 0) return null;
  const list = Buffer.alloc(6 + images.length * 16);
  list.writeUInt16LE(1, 2);
  list.writeUInt16LE(images.length, 4);
  let offset = list.length;
  images.forEach(([size, png], index) => {
    const at = 6 + index * 16;
    list.writeUInt8(size % 256, at);
    list.writeUInt8(size % 256, at + 1);
    list.writeUInt16LE(1, at + 4);
    list.writeUInt16LE(32, at + 6);
    list.writeUInt32LE(png.length, at + 8);
    list.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([list, ...images.map(([, png]) => png)]);
};

// macOS: each image under the name its size has, for plain and Retina screens.
const icnsNames: Array<[string, number]> = [
  ['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024],
];
export const icnsFile = (sizes: IconSizes): Buffer | null => {
  const part = (name: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.write(name, 0, 'latin1');
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  };
  const parts = icnsNames.flatMap(([name, size]) => { const png = sizes.get(size); return png ? [part(name, png)] : []; });
  return parts.length > 0 ? part('icns', Buffer.concat(parts)) : null;
};
