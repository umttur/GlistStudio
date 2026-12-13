// A sprite sheet: one image holding an animation's frames in a grid, as the
// image tab's Sprite Sheet view slices and plays it (image-page.ts), and the
// code that draws it with Glist Engine. The engine's gSpriteAnimation takes a
// frame per image file, so a sheet is either drawn a part at a time with
// gImage::drawSub, or split into frame files that gSpriteAnimation loads.

export interface SpriteGrid {
  frameWidth: number;
  frameHeight: number;
  // Before the first frame, and between two frames.
  margin: number;
  spacing: number;
  // How many frames, row by row; 0 for every one the sheet holds.
  count: number;
  fps: number;
}

export interface FrameRect { x: number; y: number; width: number; height: number }

const whole = (value: number, least = 0): number => (Number.isFinite(value) ? Math.max(least, Math.floor(value)) : least);

// The grid made sound: a frame at least a pixel, no negative space, a rate of at least one frame a second.
export const soundGrid = (grid: SpriteGrid): SpriteGrid => ({
  frameWidth: whole(grid.frameWidth, 1), frameHeight: whole(grid.frameHeight, 1), margin: whole(grid.margin), spacing: whole(grid.spacing),
  count: whole(grid.count), fps: Math.min(120, whole(grid.fps, 1)),
});

// Where each frame is in the sheet, row by row, as many as fit or as asked for.
export const frameRects = (imageWidth: number, imageHeight: number, given: SpriteGrid): FrameRect[] => {
  const grid = soundGrid(given);
  const fit = (size: number, frame: number): number => Math.max(0, Math.floor((size - grid.margin + grid.spacing) / (frame + grid.spacing)));
  const columns = fit(imageWidth, grid.frameWidth);
  const rows = fit(imageHeight, grid.frameHeight);
  const total = columns * rows;
  const count = grid.count > 0 ? Math.min(grid.count, total) : total;
  return Array.from({ length: count }, (_, index) => ({
    x: grid.margin + (index % columns) * (grid.frameWidth + grid.spacing),
    y: grid.margin + Math.floor(index / columns) * (grid.frameHeight + grid.spacing),
    width: grid.frameWidth,
    height: grid.frameHeight,
  }));
};

// A first guess: a strip of square frames across or down, or the image as one frame.
export const guessGrid = (width: number, height: number): SpriteGrid => {
  let frame = { frameWidth: width, frameHeight: height };
  if (width > height && height > 0 && width % height === 0) frame = { frameWidth: height, frameHeight: height };
  else if (height > width && width > 0 && height % width === 0) frame = { frameWidth: width, frameHeight: width };
  return { ...frame, margin: 0, spacing: 0, count: 0, fps: 12 };
};

// The path gImage::loadImage takes: from assets/images, with / between names;
// null for an image outside a project's assets/images.
export const imagesPath = (filePath: string): string | null => {
  const parts = filePath.replace(/\\/g, '/').split('/');
  for (let index = parts.length - 2; index > 0; index -= 1) {
    if (parts[index] === 'images' && parts[index - 1] === 'assets') return parts.slice(index + 1).join('/');
  }
  return null;
};

// A C++ name from a file's: letters, digits and _, not starting with a digit.
export const codeName = (fileName: string): string => {
  const base = fileName.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'sprite';
  return /^\d/.test(base) ? `sprite_${base}` : base;
};

const quoted = (text: string): string => `"${text.replace(/["\\]/g, '\\$&')}"`;

// The sheet drawn a frame at a time with gImage::drawSub, timed by the time
// between updates, so the rate holds whatever the app's frame rate.
export const drawSubCode = (name: string, imagePath: string, rects: FrameRect[], fps: number): string => {
  const first = rects[0] ?? { x: 0, y: 0, width: 0, height: 0 };
  const columns = rects.filter((rect) => rect.y === first.y).length || 1;
  const step = { x: (rects[1]?.y === first.y ? rects[1].x - first.x : first.width), y: (rects[columns]?.y ?? first.y + first.height) - first.y };
  return [
    '// gCanvas.h, among the members:',
    `gImage ${name};`,
    `double ${name}time = 0;`,
    '',
    '// gCanvas.cpp, in setup():',
    `${name}.loadImage(${quoted(imagePath)});`,
    '',
    '// In update():',
    `${name}time += appmanager->getElapsedTime();`,
    '',
    `// In draw(), at x and y: ${rects.length} frames of ${first.width} x ${first.height}, ${fps} a second.`,
    `int ${name}frame = int(${name}time * ${fps}) % ${rects.length};`,
    `${name}.drawSub(x, y, ${first.width}, ${first.height}, ${first.x} + (${name}frame % ${columns}) * ${step.x}, ${first.y} + (${name}frame / ${columns}) * ${step.y}, ${first.width}, ${first.height});`,
  ].join('\n');
};

// gSpriteAnimation's setFps is not frames a second: a frame stays for that
// many updates and one more. This is the value nearest a rate, at the app's
// default 60 updates a second.
export const engineFps = (fps: number, updates = 60): number => Math.max(0, Math.round(updates / Math.max(1, fps)) - 1);

// Split frames loaded into a gSpriteAnimation, which a gSpriteAnimator can play among others.
export const spriteAnimationCode = (name: string, framePaths: string[], fps: number): string => [
  '// gCanvas.h, among the members:',
  `gSpriteAnimation ${name};`,
  '',
  '// gCanvas.cpp, in setup():',
  ...framePaths.map((framePath) => `${name}.loadFrame(${quoted(framePath)});`),
  `// A frame stays ${engineFps(fps) + 1} updates: about ${fps} frames a second at 60 updates a second.`,
  `${name}.setFps(${engineFps(fps)});`,
  `${name}.setLoop(true);`,
  '',
  '// In update():',
  `${name}.update();`,
  '',
  '// In draw(), at x and y:',
  `${name}.draw(x, y);`,
].join('\n');

// The frame files' names, numbered to sort as they play.
export const frameFileNames = (name: string, count: number): string[] => {
  const digits = String(Math.max(0, count - 1)).length;
  return Array.from({ length: count }, (_, index) => `${name}_${String(index).padStart(digits, '0')}.png`);
};
