import { copyText } from './clipboard';
import {
  controlKinds, designHeader, designProblems, freeName, items, parseDesign, resize, serializeDesign, sizer, usageCode,
  type ControlKind, type ControlProp, type GuiControl, type GuiDesign, type GuiItem, type GuiSizer,
} from './gui-design';
import { t, type TranslationKey } from './localization';
import { notify } from './notifications';

// The GUI designer: a .glistui file (gui-design.ts) in a tab of its own. The
// frame is drawn as the engine lays it out, a grid of slots at its
// proportions, each control as the engine draws it; controls come from the
// palette, dragged onto an empty slot or clicked and then placed, and move by
// dragging; what is chosen is changed beside it. Every change is saved a
// moment later, the design and the C++ header made from it.

export interface GuiDesignerPage {
  name: string;
  text?: string;
  error?: string;
  // Writes the design, and the header beside it when there is one: the header's
  // file name, and whether a file of that name written by hand was kept instead.
  save(design: string, className: string, header: string | null): Promise<{ header: string; kept: boolean }>;
}

const kinds: Array<ControlKind | 'sizer'> = ['button', 'text', 'textbox', 'checkbox', 'slider', 'switch', 'progress', 'numberbox', 'listbox', 'radio', 'sizer'];
const labels: Record<ControlKind | 'sizer', TranslationKey> = {
  button: 'guiButton', text: 'guiText', textbox: 'guiTextbox', checkbox: 'guiCheckbox', slider: 'guiSlider', switch: 'guiSwitch',
  progress: 'guiProgress', numberbox: 'guiNumberbox', listbox: 'guiListbox', radio: 'guiRadio', sizer: 'guiSizer',
};

// What a control starts with, so that it looks like itself.
const fresh = (design: GuiDesign, kind: ControlKind | 'sizer'): GuiItem => {
  if (kind === 'sizer') return sizer(freeName(design, 'sizer'), 2, 1);
  const control: GuiControl = { kind, name: freeName(design, kind) };
  if (kind === 'button') control.title = 'Button';
  if (kind === 'checkbox') control.title = 'Checkbox';
  if (kind === 'text') control.text = 'Text';
  if (kind === 'slider') Object.assign(control, { min: 0, max: 100 });
  if (kind === 'progress') Object.assign(control, { min: 0, max: 100, value: 50 });
  if (kind === 'numberbox') Object.assign(control, { min: 0, max: 10, value: 0 });
  if (kind === 'listbox') control.items = ['Item 1', 'Item 2', 'Item 3'];
  if (kind === 'radio') control.items = ['One', 'Two'];
  return control;
};

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

// A class name from the file's: MainMenu.glistui is MainMenu.
const classFromFile = (name: string): string => {
  const base = name.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_]+/g, '');
  const cleaned = /^\d/.test(base) || !base ? `Gui${base}` : base;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

export const renderGuiDesigner = (target: HTMLElement, page: GuiDesignerPage): { dispose(): void } => {
  let disposed = false;
  let saveTimer = 0;
  let unsaved = false;
  const design = page.error ? null : parseDesign(page.text ?? '', classFromFile(page.name));
  if (!design) {
    target.replaceChildren(element('p', 'readme-status', page.error ? `${t('guiNotDesign')}: ${page.error}` : t('guiNotDesign')));
    return { dispose: () => undefined };
  }
  let selected: GuiItem = design.root;
  let armed: ControlKind | 'sizer' | null = null;

  const view = element('div', 'gui-designer');
  const toolbar = element('div', 'gui-toolbar');
  const classInput = element('input', 'gui-class');
  classInput.spellcheck = false;
  classInput.value = design.className;
  const classLabel = element('label', 'gui-class-label');
  classLabel.append(element('span', '', t('guiClass')), classInput);
  const status = element('span', 'gui-status');
  const copyUsage = element('button', 'database-button', t('guiCopyUsage'));
  copyUsage.type = 'button';
  toolbar.append(classLabel, status, copyUsage);
  const palette = element('aside', 'gui-palette');
  const stage = element('div', 'gui-stage');
  const frame = element('div', 'gui-frame');
  frame.tabIndex = 0;
  stage.append(frame);
  const inspector = element('aside', 'gui-inspector');
  const body = element('div', 'gui-body');
  body.append(palette, stage, inspector);
  view.append(toolbar, body);
  target.replaceChildren(view);

  // Saved a moment after the last change: the design always, the header only when it is sound.
  const saveNow = async (): Promise<void> => {
    if (!unsaved) return;
    unsaved = false;
    const problems = designProblems(design);
    try {
      const { header, kept } = await page.save(serializeDesign(design), design.className, problems.length ? null : designHeader(design, page.name));
      if (disposed) return;
      status.classList.toggle('error', problems.length > 0 || kept);
      status.textContent = problems.length ? t('guiProblem').replace('{problem}', problems[0])
        : t(kept ? 'guiHeaderKept' : 'guiSaved').replace('{header}', header);
    } catch (error) {
      unsaved = true;
      if (!disposed) {
        status.classList.add('error');
        status.textContent = `${t('guiSaveFailed')}: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
  };
  const changed = (): void => {
    unsaved = true;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { void saveNow(); }, 400);
  };
  // A file that was empty or older is written as the designer keeps it.
  if (!page.text?.trim()) changed();

  // Where an item is: its sizer and slot.
  const slotOf = (item: GuiItem): { grid: GuiSizer; index: number } | null => {
    for (const grid of items(design.root).filter((each): each is GuiSizer => each.kind === 'sizer')) {
      const index = grid.cells.indexOf(item);
      if (index >= 0) return { grid, index };
    }
    return null;
  };
  const place = (grid: GuiSizer, index: number, item: GuiItem): void => {
    const from = slotOf(item);
    if (from) from.grid.cells[from.index] = null;
    grid.cells[index] = item;
    selected = item;
    armed = null;
    changed();
    draw();
  };
  const remove = (item: GuiItem): void => {
    const from = slotOf(item);
    if (!from) return;
    from.grid.cells[from.index] = null;
    selected = from.grid;
    changed();
    draw();
  };
  // Is one item inside another: a sizer never goes into itself.
  const contains = (outer: GuiItem, inner: GuiItem): boolean => outer === inner || (outer.kind === 'sizer' && items(outer).includes(inner));

  // A control as the engine draws it, roughly: its shape and its words.
  const drawControl = (control: GuiControl): HTMLElement => {
    const box = element('div', `gui-control gui-${control.kind}`);
    const range = Math.max(1e-6, (control.max ?? 100) - (control.min ?? 0));
    switch (control.kind) {
      case 'button': box.append(element('span', 'gui-mock-button', control.title || control.name)); break;
      case 'text': box.append(element('span', 'gui-mock-text', control.text ?? '')); break;
      case 'textbox': box.append(element('span', 'gui-mock-field', control.text ?? '')); break;
      case 'checkbox': {
        const tick = element('span', `gui-mock-tick${control.checked ? ' checked' : ''}`);
        box.append(tick, element('span', 'gui-mock-label', control.title ?? ''));
        break;
      }
      case 'slider': {
        const track = element('span', 'gui-mock-track');
        track.append(element('span', 'gui-mock-thumb'));
        box.append(track);
        break;
      }
      case 'switch': box.append(element('span', 'gui-mock-switch')); break;
      case 'progress': {
        const bar = element('span', 'gui-mock-progress');
        const fill = element('span', 'gui-mock-fill');
        fill.style.width = `${Math.max(0, Math.min(100, (((control.value ?? 0) - (control.min ?? 0)) / range) * 100))}%`;
        bar.append(fill);
        box.append(bar);
        break;
      }
      case 'numberbox': box.append(element('span', 'gui-mock-field', String(control.value ?? 0)), element('span', 'gui-mock-spin')); break;
      case 'listbox': {
        if (control.title) box.append(element('span', 'gui-mock-title', control.title));
        const list = element('span', 'gui-mock-list');
        (control.items ?? []).forEach((item, index) => list.append(element('span', `gui-mock-line${index === 0 ? ' chosen' : ''}`, item)));
        box.append(list);
        break;
      }
      case 'radio':
        (control.items ?? []).forEach((item, index) => {
          const row = element('span', 'gui-mock-radio');
          row.append(element('span', `gui-mock-dot${index === 0 ? ' chosen' : ''}`), element('span', 'gui-mock-label', item));
          box.append(row);
        });
        break;
      default: break;
    }
    return box;
  };

  // A sizer: its slots at its proportions, each empty or holding what was put there.
  const drawSizer = (grid: GuiSizer): HTMLElement => {
    const node = element('div', `gui-sizer${grid.borders ? ' bordered' : ''}${selected === grid ? ' selected' : ''}`);
    node.style.gridTemplateRows = grid.lineWeights.map((weight) => `minmax(0, ${weight}fr)`).join(' ');
    node.style.gridTemplateColumns = grid.columnWeights.map((weight) => `minmax(0, ${weight}fr)`).join(' ');
    node.dataset.name = grid.name;
    grid.cells.forEach((cell, index) => {
      const slot = element('div', 'gui-slot');
      slot.dataset.slot = `${grid.name}:${index}`;
      if (cell) {
        const shown = cell.kind === 'sizer' ? drawSizer(cell) : drawControl(cell);
        shown.dataset.name = cell.name;
        if (selected === cell) shown.classList.add('selected');
        shown.draggable = true;
        shown.title = cell.name;
        shown.addEventListener('dragstart', (event) => {
          event.stopPropagation();
          event.dataTransfer?.setData('text/x-glist-gui', `move:${cell.name}`);
        });
        slot.append(shown);
      } else {
        slot.classList.add('empty');
        if (armed) slot.classList.add('ready');
      }
      slot.addEventListener('click', (event) => {
        event.stopPropagation();
        if (!cell && armed) { place(grid, index, fresh(design, armed)); return; }
        selected = cell ?? grid;
        draw();
      });
      slot.addEventListener('dragover', (event) => {
        if (cell) return;
        event.preventDefault();
        event.stopPropagation();
        slot.classList.add('drop');
      });
      slot.addEventListener('dragleave', () => slot.classList.remove('drop'));
      slot.addEventListener('drop', (event) => {
        event.preventDefault();
        event.stopPropagation();
        slot.classList.remove('drop');
        if (cell) return;
        const data = event.dataTransfer?.getData('text/x-glist-gui') ?? '';
        if (data.startsWith('new:')) {
          const kind = data.slice(4) as ControlKind | 'sizer';
          if (kinds.includes(kind)) place(grid, index, fresh(design, kind));
        } else if (data.startsWith('move:')) {
          const moved = items(design.root).find((item) => item.name === data.slice(5));
          if (moved && moved !== design.root && !contains(moved, grid)) place(grid, index, moved);
        }
      });
      node.append(slot);
    });
    return node;
  };

  // What is chosen, to change: a field for each property its kind takes.
  const drawInspector = (): void => {
    inspector.replaceChildren();
    const item = selected;
    const heading = element('h3', 'gui-inspector-title', item === design.root ? `${t('guiSizer')} · frame` : t(labels[item.kind === 'sizer' ? 'sizer' : item.kind]));
    inspector.append(heading);
    const field = (label: TranslationKey, input: HTMLInputElement | HTMLTextAreaElement, hint?: TranslationKey): void => {
      const row = element('label', 'gui-field');
      row.append(element('span', '', t(label)), input);
      if (hint) row.append(element('span', 'gui-hint', t(hint)));
      inspector.append(row);
    };
    const text = (label: TranslationKey, value: string, set: (next: string) => void, hint?: TranslationKey): HTMLInputElement => {
      const input = element('input', 'gui-input');
      input.value = value;
      input.spellcheck = false;
      input.addEventListener('input', () => { set(input.value); changed(); drawFrame(); });
      field(label, input, hint);
      return input;
    };
    const numeric = (label: TranslationKey, value: number | undefined, set: (next: number | undefined) => void): void => {
      const input = element('input', 'gui-input');
      input.type = 'number';
      input.value = value === undefined ? '' : String(value);
      input.addEventListener('input', () => { set(input.value === '' ? undefined : Number(input.value)); changed(); drawFrame(); });
      field(label, input);
    };
    const check = (label: TranslationKey, value: boolean, set: (next: boolean) => void): void => {
      const input = element('input');
      input.type = 'checkbox';
      input.checked = value;
      input.addEventListener('change', () => { set(input.checked); changed(); drawFrame(); });
      const row = element('label', 'gui-check');
      row.append(input, element('span', '', t(label)));
      inspector.append(row);
    };
    const weights = (value: number[]): string => value.join(', ');
    const parseWeights = (value: string, count: number): number[] => {
      const read = value.split(/[,\s]+/).map(Number);
      return Array.from({ length: count }, (_, index) => (Number.isFinite(read[index]) && read[index] > 0 ? read[index] : 1));
    };
    text('guiName', item.name, (next) => { item.name = next.trim(); });
    if (item.kind === 'sizer') {
      const grid = item;
      const size = (lines: number, columns: number): void => {
        const next = resize(grid, lines, columns);
        Object.assign(grid, next);
        changed();
        draw();
      };
      numeric('guiLines', grid.lines, (next) => size(next ?? 1, grid.columns));
      numeric('guiColumns', grid.columns, (next) => size(grid.lines, next ?? 1));
      text('guiLineWeights', weights(grid.lineWeights), (next) => { grid.lineWeights = parseWeights(next, grid.lines); }, 'guiWeightsHint');
      text('guiColumnWeights', weights(grid.columnWeights), (next) => { grid.columnWeights = parseWeights(next, grid.columns); }, 'guiWeightsHint');
      check('guiBorders', grid.borders, (next) => { grid.borders = next; });
    } else {
      const control = item;
      const props: ControlProp[] = controlKinds[control.kind].props;
      if (props.includes('title')) text('guiTitle', control.title ?? '', (next) => { control.title = next; });
      if (props.includes('text')) text('guiTextValue', control.text ?? '', (next) => { control.text = next; });
      if (props.includes('checked')) check('guiChecked', control.checked === true, (next) => { control.checked = next; });
      if (props.includes('range')) {
        numeric('guiMin', control.min, (next) => { control.min = next; });
        numeric('guiMax', control.max, (next) => { control.max = next; });
      }
      if (props.includes('value')) numeric('guiValue', control.value, (next) => { control.value = next; });
      if (props.includes('items')) {
        const area = element('textarea', 'gui-input gui-items');
        area.value = (control.items ?? []).join('\n');
        area.rows = 5;
        area.addEventListener('input', () => { control.items = area.value.split('\n').filter((line) => line.trim() !== ''); changed(); drawFrame(); });
        field('guiItems', area);
      }
      if (props.includes('disabled')) check('guiDisabled', control.disabled === true, (next) => { control.disabled = next || undefined; });
    }
    if (item !== design.root) {
      const removing = element('button', 'database-button danger', t('guiRemove'));
      removing.type = 'button';
      removing.addEventListener('click', () => remove(item));
      inspector.append(removing);
    }
  };

  const drawPalette = (): void => {
    palette.replaceChildren(element('h3', 'gui-inspector-title', t('guiPalette')), ...kinds.map((kind) => {
      const button = element('button', `gui-palette-item${armed === kind ? ' armed' : ''}`, t(labels[kind]));
      button.type = 'button';
      button.draggable = true;
      button.dataset.kind = kind;
      button.addEventListener('dragstart', (event) => event.dataTransfer?.setData('text/x-glist-gui', `new:${kind}`));
      button.addEventListener('click', () => { armed = armed === kind ? null : kind; draw(); });
      return button;
    }), element('p', 'gui-hint', t('guiPlaceHint')));
  };
  const drawFrame = (): void => { frame.replaceChildren(drawSizer(design.root)); };
  const draw = (): void => {
    if (disposed) return;
    drawPalette();
    drawFrame();
    drawInspector();
  };

  classInput.addEventListener('input', () => { design.className = classInput.value.trim(); changed(); });
  copyUsage.addEventListener('click', () => {
    void copyText(usageCode(design, `${design.className}.h`)).then(() => notify({ text: t('guiUsageCopied'), kind: 'success' }));
  });
  frame.addEventListener('click', () => { selected = design.root; armed = null; draw(); });
  frame.addEventListener('keydown', (event) => {
    if ((event.key === 'Delete' || event.key === 'Backspace') && selected !== design.root) {
      event.preventDefault();
      remove(selected);
    }
    if (event.key === 'Escape' && armed) { armed = null; draw(); }
  });
  draw();
  return {
    dispose: () => {
      disposed = true;
      window.clearTimeout(saveTimer);
      if (unsaved) void saveNow();
    },
  };
};
