// An image as a sprite sheet: a strip of four frames opens as a picture, Sprite Sheet guesses its
// frames, plays them (the preview's color changes), takes another frame size, copies the code that
// draws it with gImage::drawSub, and splits it into a file per frame, beside it, with the code that
// plays them with gSpriteAnimation; opened again, the image is a sprite sheet again.
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { e2e, glistApp } from '../common.mjs';

// A PNG of RGBA pixels, made here.
const png = (width, height, pixel) => {
  const row = width * 4 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) raw.set(pixel(x, y), y * row + 1 + x * 4);
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const colors = [[230, 40, 40, 255], [40, 200, 60, 255], [40, 80, 230, 255], [240, 210, 40, 255]];
const sizeOf = (file) => { const data = fs.readFileSync(file); return [data.readUInt32BE(16), data.readUInt32BE(20)]; };

await e2e({
  clipboard: true,
  setup: (w) => {
    const app = glistApp(w, 'SpriteApp');
    fs.mkdirSync(path.join(app, 'assets', 'images'), { recursive: true });
    fs.writeFileSync(path.join(app, 'assets', 'images', 'hero.png'), png(64, 16, (x) => colors[Math.floor(x / 16)]));
  },
}, async (t) => {
  const { page } = t;
  const image = path.join(t.project('SpriteApp'), 'assets', 'images', 'hero.png');
  const view = '.readme-view:not([hidden])';
  const summary = () => page.locator(`${view} .sprite-summary`).innerText().catch(() => '');
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const field = (name) => page.locator(`${view} .sprite-input[data-field="${name}"]`);
  // The preview's middle pixel, as red, green and blue.
  const previewColor = () => page.locator(`${view} .sprite-preview`).evaluate((canvas) => {
    const [r, g, b] = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
    return `${r},${g},${b}`;
  });

  await t.openProject('SpriteApp');
  await (await t.reveal(image)).dblclick();
  await page.locator(`${view} .image-mode`).waitFor();
  await page.locator(`${view} .image-mode`).click();
  await t.eventually('a strip of square frames guessed', summary, (text) => text === '4 frames of 16 × 16');
  const seen = new Set();
  for (let sample = 0; sample < 12 && seen.size < 3; sample += 1) {
    seen.add(await previewColor());
    await page.waitForTimeout(90);
  }
  t.check('the frames played, each its own color', seen.size >= 3, [...seen]);

  await field('frameWidth').fill('32');
  await t.eventually('another frame size taken', summary, (text) => text === '2 frames of 32 × 16');
  await field('frameWidth').fill('16');
  await t.settle(summary, (text) => text.startsWith('4 frames'));

  await page.locator(`${view} .database-button`, { hasText: 'Copy Code' }).click();
  const drawn = await t.settle(clipboard, (text) => text.includes('drawSub'));
  t.check('the code that draws it with drawSub', drawn.includes('hero.loadImage("hero.png");')
    && drawn.includes('int heroframe = int(herotime * 12) % 4;') && drawn.includes('hero.drawSub(x, y, 16, 16, 0 + (heroframe % 4) * 16, 0 + (heroframe / 4) * 16, 16, 16);'), drawn);

  await page.locator(`${view} .database-button`, { hasText: 'Split into Frames' }).click();
  const folder = path.join(path.dirname(image), 'hero_frames');
  await t.eventually('a file per frame beside it', () => (fs.existsSync(folder) ? fs.readdirSync(folder).sort() : []),
    (files) => files.join(',') === 'hero_0.png,hero_1.png,hero_2.png,hero_3.png');
  t.check('each the size of a frame', ['hero_0.png', 'hero_3.png'].every((file) => sizeOf(path.join(folder, file)).join('x') === '16x16'));
  const played = await t.settle(clipboard, (text) => text.includes('gSpriteAnimation'));
  t.check('and the code that plays them with gSpriteAnimation', played.includes('hero.loadFrame("hero_frames/hero_0.png");')
    && played.includes('hero.loadFrame("hero_frames/hero_3.png");') && played.includes('hero.setFps(4);'), played);

  // Opened again: still a sprite sheet, with the frames as they were.
  await page.locator(`.editor-tab[data-path="${image}"] .tab-close`).click();
  await (await t.reveal(image)).dblclick();
  await t.eventually('opened again, a sprite sheet again', summary, (text) => text === '4 frames of 16 × 16');
});
