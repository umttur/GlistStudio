import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  codeName, drawSubCode, engineFps, frameFileNames, frameRects, guessGrid, imagesPath, soundGrid, spriteAnimationCode,
} from '../src/sprite-sheet.ts';

// Sprite sheets: frames found in a grid with margin and spacing, a first guess
// from the image's shape, where gImage finds the image, and the code that draws
// it, which compiles against the engine's signatures. Run with jiti.

const grid = (fields) => ({ frameWidth: 16, frameHeight: 16, margin: 0, spacing: 0, count: 0, fps: 12, ...fields });

// Row by row, as many as fit, or as asked for.
assert.deepEqual(frameRects(64, 16, grid({})).map((rect) => [rect.x, rect.y]), [[0, 0], [16, 0], [32, 0], [48, 0]]);
assert.deepEqual(frameRects(48, 32, grid({})).map((rect) => [rect.x, rect.y]), [[0, 0], [16, 0], [32, 0], [0, 16], [16, 16], [32, 16]]);
assert.equal(frameRects(48, 32, grid({ count: 4 })).length, 4);
assert.equal(frameRects(48, 32, grid({ count: 99 })).length, 6, 'never more than fit');
// A margin before the first, spacing between: 2 + 16 + 1 + 16 + 1 + 16 + 2 = 54.
assert.deepEqual(frameRects(54, 20, grid({ margin: 2, spacing: 1 })).map((rect) => rect.x), [2, 19, 36]);
assert.equal(frameRects(52, 20, grid({ margin: 2, spacing: 1 })).length, 3, 'the third ends at 52, no margin needed after it');
assert.equal(frameRects(51, 20, grid({ margin: 2, spacing: 1 })).length, 2, 'a frame cut short does not count');
assert.deepEqual(frameRects(10, 10, grid({})), [], 'none fits');
assert.deepEqual(soundGrid(grid({ frameWidth: 0, margin: -3, fps: 0, count: Number.NaN })), grid({ frameWidth: 1, margin: 0, fps: 1, count: 0 }));
assert.equal(soundGrid(grid({ fps: 999 })).fps, 120);

// A strip of square frames across or down; anything else as one frame.
assert.deepEqual([guessGrid(256, 32).frameWidth, guessGrid(256, 32).frameHeight], [32, 32]);
assert.deepEqual([guessGrid(48, 192).frameWidth, guessGrid(48, 192).frameHeight], [48, 48]);
assert.deepEqual([guessGrid(100, 70).frameWidth, guessGrid(100, 70).frameHeight], [100, 70]);

// Where gImage::loadImage finds it: from assets/images, the nearest.
assert.equal(imagesPath('/g/myglistapps/Game/assets/images/hero.png'), 'hero.png');
assert.equal(imagesPath('C:\\dev\\glist\\myglistapps\\Game\\assets\\images\\chars\\hero.png'), 'chars/hero.png');
assert.equal(imagesPath('/g/assets/images/x/assets/images/y.png'), 'y.png');
assert.equal(imagesPath('/g/myglistapps/Game/art/hero.png'), null);

assert.equal(codeName('hero-run.png'), 'hero_run');
assert.equal(codeName('2d sheet.png'), 'sprite_2d_sheet');
assert.equal(codeName('.png'), 'sprite');

// gSpriteAnimation's setFps counts updates a frame stays, less one.
assert.equal(engineFps(12), 4);
assert.equal(engineFps(60), 0);
assert.equal(engineFps(1), 59);
assert.equal(engineFps(120), 0);
assert.deepEqual(frameFileNames('hero', 3), ['hero_0.png', 'hero_1.png', 'hero_2.png']);
assert.deepEqual(frameFileNames('hero', 12).slice(9, 11), ['hero_09.png', 'hero_10.png'], 'numbered to sort as they play');

// The code, as it reads.
{
  const rects = frameRects(54, 37, grid({ margin: 2, spacing: 1 }));
  const code = drawSubCode('hero', 'chars/hero.png', rects, 10);
  assert.match(code, /hero\.loadImage\("chars\/hero\.png"\);/);
  assert.match(code, /int heroframe = int\(herotime \* 10\) % 6;/);
  assert.match(code, /hero\.drawSub\(x, y, 16, 16, 2 \+ \(heroframe % 3\) \* 17, 2 \+ \(heroframe \/ 3\) \* 17, 16, 16\);/);
  const animation = spriteAnimationCode('hero', ['hero_frames/hero_0.png', 'hero_frames/hero_1.png'], 12);
  assert.match(animation, /hero\.loadFrame\("hero_frames\/hero_0\.png"\);\nhero\.loadFrame\("hero_frames\/hero_1\.png"\);/);
  assert.match(animation, /hero\.setFps\(4\);/);
  assert.match(drawSubCode('q', 'a"b\\c.png', rects, 1), /q\.loadImage\("a\\"b\\\\c\.png"\);/, 'quotes and backslashes escaped');
}

// Both compile against the engine's own signatures, where a compiler is.
let compiler = null;
for (const candidate of ['c++', 'clang++', 'g++']) {
  try { execFileSync(candidate, ['--version'], { stdio: 'ignore' }); compiler = candidate; break; } catch { /* the next */ }
}
if (compiler) {
  const folder = mkdtempSync(path.join(tmpdir(), 'gs-sprite-test-'));
  try {
    const body = (code) => {
      const members = code.split('\n// gCanvas.cpp')[0].split('\n').filter((line) => line && !line.startsWith('//')).join('\n');
      const statements = code.split('\n// gCanvas.cpp')[1].split('\n').filter((line) => line && !line.startsWith('//') && !line.startsWith(', in')).join('\n');
      return `struct Canvas {\n${members}\nvoid run(int x, int y) {\n${statements}\n}\n};\n`;
    };
    const source = [
      '#include <string>',
      // As engine/graphics/gTexture.h, gImage.h, engine/animation/gSpriteAnimation.h and gAppManager.h declare them.
      'class gTexture { public: void drawSub(int x, int y, int w, int h, int sx, int sy, int sw, int sh) {} };',
      'class gImage : public gTexture { public: unsigned int loadImage(const std::string& imagePath) { return 0; } };',
      'class gSpriteAnimation { public: void loadFrame(const std::string& framePath) {} void setLoop(bool isLooped) {} void setFps(int fps) {} void update() {} void draw(int x, int y) {} };',
      'class gAppManager { public: double getElapsedTime() { return 0; } };',
      'gAppManager* appmanager;',
      body(drawSubCode('hero', 'chars/hero.png', frameRects(64, 16, grid({})), 12)).replace('struct Canvas', 'struct SheetCanvas'),
      body(spriteAnimationCode('hero', frameFileNames('hero', 4).map((file) => `hero_frames/${file}`), 12)).replace('struct Canvas', 'struct FramesCanvas'),
    ].join('\n');
    writeFileSync(path.join(folder, 'canvas.cpp'), source);
    execFileSync(compiler, ['-std=c++17', '-fsyntax-only', '-Werror', '-Wno-unused-parameter', path.join(folder, 'canvas.cpp')], { stdio: 'pipe' });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
} else {
  console.log('No C++ compiler: the generated code was not compiled.');
}

console.log('Sprite sheet tests passed.');
