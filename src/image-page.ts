import { copyText } from './clipboard';
import { getLanguage, t } from './localization';
import { notify } from './notifications';
import {
  codeName, drawSubCode, frameFileNames, frameRects, guessGrid, imagesPath, soundGrid, spriteAnimationCode, type FrameRect, type SpriteGrid,
} from './sprite-sheet';

// An image file in a tab of its own: fitted to the tab, or at its own size after
// a click, on a checkerboard where it is see-through, with its size beneath.
// As a sprite sheet (sprite-sheet.ts), its frames are marked on it and played
// beside it, and the code that draws them is a click away; in a project, the
// frames can be split into files of their own for gSpriteAnimation.

export interface ImagePage {
  name: string;
  path: string;
  image?: GlistImageFile;
  error?: string;
  // Writes the frames into a new folder beside the image: the folder made, or null. Only for a project's images.
  split?(folder: string, files: Array<{ name: string; data: string }>): Promise<string | null>;
}

const bytes = (size: number): string => {
  const [unit, value] = size >= 1024 * 1024 ? ['megabyte', size / 1024 / 1024] : size >= 1024 ? ['kilobyte', size / 1024] : ['byte', size];
  return new Intl.NumberFormat(getLanguage(), { style: 'unit', unit, maximumFractionDigits: 1 }).format(value as number);
};

// What each sheet was sliced into, and whether it was shown as one, kept while the studio is used.
const storageKey = 'glist-studio-sprite-sheets';
interface SavedSheet { on: boolean; grid: SpriteGrid }
const savedSheets = (): Record<string, SavedSheet> => {
  try { return JSON.parse(window.localStorage.getItem(storageKey) ?? '{}') as Record<string, SavedSheet>; } catch { return {}; }
};
const saveSheet = (path: string, sheet: SavedSheet): void => {
  try {
    const all = savedSheets();
    delete all[path];
    // The newest hundred.
    const kept = Object.entries({ ...all, [path]: sheet }).slice(-100);
    window.localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(kept)));
  } catch { /* Not kept, then. */ }
};

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export const renderImagePage = (target: HTMLElement, page: ImagePage): { dispose(): void } => {
  let disposed = false;
  let frame = 0;
  let observer: ResizeObserver | null = null;
  const done = {
    dispose: (): void => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
    },
  };
  const failed = (detail?: string): void => {
    const paragraph = element('p', 'readme-status', detail ? `${t('imageFailed')}: ${detail}` : t('imageFailed'));
    target.replaceChildren(paragraph);
  };
  if (page.error) { failed(page.error); return done; }
  const { image } = page;
  if (!image) { target.replaceChildren(); return done; }
  const stage = element('div', 'image-stage');
  const picture = element('img', 'image-picture');
  picture.alt = page.name;
  const facts = element('div', 'image-facts', bytes(image.size));
  const toggle = element('button', 'image-mode', t('spriteSheet'));
  toggle.type = 'button';
  toggle.hidden = true;
  const sheetView = element('div', 'sprite-view');
  sheetView.hidden = true;
  // An SVG without its own size has none to tell, and is no sprite sheet.
  picture.addEventListener('load', () => {
    if (picture.naturalWidth <= 0) return;
    facts.textContent = `${picture.naturalWidth} × ${picture.naturalHeight} · ${bytes(image.size)}`;
    toggle.hidden = image.type === 'image/svg+xml';
    const saved = savedSheets()[page.path];
    if (saved?.on && !toggle.hidden) showSheet(saved.grid);
  });
  picture.addEventListener('error', () => failed());
  picture.addEventListener('click', () => stage.classList.toggle('actual'));
  picture.src = `data:${image.type};base64,${image.data}`;
  stage.append(picture);
  target.replaceChildren(stage, sheetView, toggle, facts);

  // The sheet with its frames marked, the frames played, and what to slice it into.
  let built = false;
  // Shown again: drawn for its place now and played from its first frame.
  let resume = (): void => undefined;
  const showSheet = (initial: SpriteGrid): void => {
    stage.hidden = true;
    sheetView.hidden = false;
    toggle.classList.add('active');
    if (!built) build(initial); else resume();
  };
  const hideSheet = (): void => {
    stage.hidden = false;
    sheetView.hidden = true;
    toggle.classList.remove('active');
    cancelAnimationFrame(frame);
  };
  toggle.addEventListener('click', () => {
    const on = sheetView.hidden;
    const grid = savedSheets()[page.path]?.grid ?? guessGrid(picture.naturalWidth, picture.naturalHeight);
    saveSheet(page.path, { on, grid });
    if (on) showSheet(grid); else hideSheet();
  });

  const build = (initial: SpriteGrid): void => {
    built = true;
    let grid = soundGrid(initial);
    let rects: FrameRect[] = [];
    let playing = true;
    let started = performance.now();
    const sheetHost = element('div', 'sprite-sheet');
    const sheet = element('canvas', 'sprite-canvas');
    sheetHost.append(sheet);
    const side = element('aside', 'sprite-side');
    const preview = element('canvas', 'sprite-preview');
    const summary = element('p', 'sprite-summary');
    const fields = element('div', 'sprite-fields');
    const field = (key: keyof SpriteGrid, label: string, least: number, placeholder = ''): HTMLInputElement => {
      const input = element('input', 'sprite-input');
      input.type = 'number';
      input.min = String(least);
      input.value = grid[key] ? String(grid[key]) : '';
      input.placeholder = placeholder;
      input.dataset.field = key;
      const row = element('label', 'sprite-field');
      row.append(element('span', '', label), input);
      fields.append(row);
      input.addEventListener('input', () => {
        grid = soundGrid({ ...grid, [key]: Number(input.value || 0) });
        saveSheet(page.path, { on: true, grid });
        started = performance.now();
        redraw();
      });
      return input;
    };
    field('frameWidth', t('spriteFrameWidth'), 1);
    field('frameHeight', t('spriteFrameHeight'), 1);
    field('margin', t('spriteMargin'), 0, '0');
    field('spacing', t('spriteSpacing'), 0, '0');
    field('count', t('spriteFrames'), 0, t('spriteFramesAll'));
    field('fps', t('spriteFps'), 1);
    const play = element('button', 'database-button', t('spritePause'));
    play.type = 'button';
    play.addEventListener('click', () => {
      playing = !playing;
      play.textContent = t(playing ? 'spritePause' : 'spritePlay');
      started = performance.now();
      if (playing) animate();
    });
    const copy = element('button', 'database-button', t('spriteCopyCode'));
    copy.type = 'button';
    const actions = element('div', 'sprite-actions');
    actions.append(play, copy);
    const location = imagesPath(page.path);
    const imagePath = location ?? page.name;
    const name = codeName(page.name);
    copy.addEventListener('click', () => {
      const code = drawSubCode(name, imagePath, rects, grid.fps);
      void copyText(location ? code : `// ${t('spriteOutsideAssets')}\n${code}`).then(() => notify({ text: t('spriteCodeCopied'), kind: 'success' }));
    });
    if (page.split) {
      const split = element('button', 'database-button', t('spriteSplit'));
      split.type = 'button';
      split.addEventListener('click', () => { void splitFrames(split); });
      actions.append(split);
    }
    side.append(preview, summary, fields, actions);
    sheetView.replaceChildren(sheetHost, side);

    // The frames into files of their own, beside the sheet, and the code that plays them.
    const splitFrames = async (button: HTMLButtonElement): Promise<void> => {
      if (!page.split || rects.length === 0) return;
      button.disabled = true;
      const canvas = element('canvas');
      const names = frameFileNames(name, rects.length);
      const files = rects.map((rect, index) => {
        canvas.width = rect.width;
        canvas.height = rect.height;
        const context = canvas.getContext('2d');
        context?.clearRect(0, 0, rect.width, rect.height);
        context?.drawImage(picture, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
        return { name: names[index], data: canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '') };
      });
      try {
        const folder = await page.split(`${name}_frames`, files);
        if (!folder) throw new Error(t('spriteSplitFailed'));
        const folderName = folder.replace(/\\/g, '/').split('/').pop() ?? '';
        const base = location ? location.split('/').slice(0, -1).concat(folderName).join('/') : folderName;
        await copyText(spriteAnimationCode(name, names.map((file) => `${base}/${file}`), grid.fps));
        notify({ text: t('spriteSplitDone').replace('{count}', String(files.length)).replace('{folder}', folderName), kind: 'success' });
      } catch (error) {
        notify({ text: t('spriteSplitFailed'), detail: error instanceof Error ? error.message : String(error), kind: 'error' });
      } finally {
        button.disabled = false;
      }
    };

    // The sheet fitted to its place, never blurred when made larger, the frames outlined and numbered.
    const drawSheet = (): void => {
      const width = picture.naturalWidth;
      const height = picture.naturalHeight;
      const room = sheetHost.getBoundingClientRect();
      const scale = Math.max(0.05, Math.min((room.width - 24) / width, (room.height - 24) / height, 8));
      const ratio = window.devicePixelRatio || 1;
      sheet.width = Math.round(width * scale * ratio);
      sheet.height = Math.round(height * scale * ratio);
      sheet.style.width = `${Math.round(width * scale)}px`;
      sheet.style.height = `${Math.round(height * scale)}px`;
      const context = sheet.getContext('2d');
      if (!context) return;
      context.imageSmoothingEnabled = scale < 1;
      context.setTransform(scale * ratio, 0, 0, scale * ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.drawImage(picture, 0, 0);
      const accent = getComputedStyle(target).getPropertyValue('--ui-accent').trim() || '#2f6fe0';
      context.lineWidth = 1 / scale;
      context.strokeStyle = accent;
      context.fillStyle = accent;
      context.font = `${11 / scale}px sans-serif`;
      rects.forEach((rect, index) => {
        context.strokeStyle = accent;
        context.strokeRect(rect.x + 0.5 / scale, rect.y + 0.5 / scale, rect.width - 1 / scale, rect.height - 1 / scale);
        if (rect.width * scale < 18) return;
        // Its number on a dark patch, legible on a frame of any color.
        const label = String(index);
        const width = context.measureText(label).width;
        context.fillStyle = 'rgba(0, 0, 0, 0.6)';
        context.fillRect(rect.x + 1 / scale, rect.y + 1 / scale, width + 6 / scale, 14 / scale);
        context.fillStyle = '#ffffff';
        context.fillText(label, rect.x + 4 / scale, rect.y + 12 / scale);
      });
    };
    // The frame of now, as large as fits beside the sheet, in whole steps.
    const drawPreview = (): void => {
      const context = preview.getContext('2d');
      if (!context) return;
      const current = rects.length ? rects[Math.floor(((performance.now() - started) / 1000) * grid.fps) % rects.length] : null;
      const size = { width: grid.frameWidth, height: grid.frameHeight };
      const scale = Math.max(1, Math.floor(Math.min(180 / size.width, 180 / size.height)));
      if (preview.width !== size.width * scale || preview.height !== size.height * scale) {
        preview.width = size.width * scale;
        preview.height = size.height * scale;
      }
      context.imageSmoothingEnabled = false;
      context.clearRect(0, 0, preview.width, preview.height);
      if (current) context.drawImage(picture, current.x, current.y, current.width, current.height, 0, 0, preview.width, preview.height);
    };
    const animate = (): void => {
      cancelAnimationFrame(frame);
      drawPreview();
      if (playing && !disposed && !sheetView.hidden) frame = requestAnimationFrame(animate);
    };
    const redraw = (): void => {
      rects = frameRects(picture.naturalWidth, picture.naturalHeight, grid);
      summary.textContent = rects.length
        ? t('spriteCount').replace('{count}', String(rects.length)).replace('{width}', String(grid.frameWidth)).replace('{height}', String(grid.frameHeight))
        : t('spriteNone');
      copy.disabled = rects.length === 0;
      drawSheet();
      animate();
    };
    resume = () => { started = performance.now(); drawSheet(); animate(); };
    observer = new ResizeObserver(() => { if (!sheetView.hidden) drawSheet(); });
    observer.observe(sheetHost);
    redraw();
  };
  return done;
};
