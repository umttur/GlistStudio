// A Glist Engine GUI, as the GUI designer edits it (gui-designer-page.ts) and
// keeps it in a .glistui file: a frame holding a grid sizer whose slots hold
// controls or more sizers. Saved, it is also written out as a C++ class, a
// header of its own beside it, that builds the same frame with the engine's
// gGUIFrame, gGUISizer and gGUI controls (engine/ui). A canvas includes it,
// calls setup(root) in its own setup(), and tells its controls' events apart
// in onGuiEvent by their getId().

export type ControlKind = 'button' | 'text' | 'textbox' | 'checkbox' | 'slider' | 'switch' | 'progress' | 'numberbox' | 'listbox' | 'radio';

export interface GuiControl {
  kind: ControlKind;
  // Its member's name in the generated class.
  name: string;
  title?: string;
  text?: string;
  checked?: boolean;
  min?: number;
  max?: number;
  value?: number;
  // A list box's lines, or a radio group's buttons.
  items?: string[];
  disabled?: boolean;
}

export interface GuiSizer {
  kind: 'sizer';
  name: string;
  lines: number;
  columns: number;
  // How much of the height each line takes, and of the width each column, relative to the others.
  lineWeights: number[];
  columnWeights: number[];
  borders: boolean;
  // Line by line, a control, a sizer or nothing in each slot.
  cells: Array<GuiItem | null>;
}

export type GuiItem = GuiSizer | GuiControl;

export interface GuiDesign {
  version: 1;
  // The generated class, and the header it is written to.
  className: string;
  root: GuiSizer;
}

// Each control: its engine class, and which properties it takes. A title only
// where the engine draws one: a text box, slider, switch or number box draws
// none, even told to. Disabled only where the class has setDisabled: a switch
// and a progress bar have none.
export type ControlProp = 'title' | 'text' | 'checked' | 'range' | 'value' | 'items' | 'disabled';
export const controlKinds: Record<ControlKind, { type: string; props: ControlProp[] }> = {
  button: { type: 'gGUIButton', props: ['title', 'disabled'] },
  text: { type: 'gGUIText', props: ['text', 'disabled'] },
  textbox: { type: 'gGUITextbox', props: ['text', 'disabled'] },
  checkbox: { type: 'gGUICheckbox', props: ['title', 'checked', 'disabled'] },
  slider: { type: 'gGUISlider', props: ['range', 'disabled'] },
  switch: { type: 'gGUISwitchButton', props: [] },
  progress: { type: 'gGUIProgressBar', props: ['range', 'value'] },
  numberbox: { type: 'gGUINumberBox', props: ['range', 'value', 'disabled'] },
  listbox: { type: 'gGUIListbox', props: ['title', 'items', 'disabled'] },
  radio: { type: 'gGUIRadioButton', props: ['items', 'disabled'] },
};

export const isControlKind = (value: unknown): value is ControlKind => typeof value === 'string' && value in controlKinds;

// A C++ name: letters, digits and _, not starting with a digit, and none of the class's own.
const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const reserved = new Set(['frame', 'setup', 'class', 'int', 'float', 'bool', 'void', 'return', 'new', 'delete', 'public', 'private', 'this', 'default', 'switch', 'case', 'auto', 'const', 'static']);
export const isMemberName = (name: string): boolean => identifier.test(name) && !reserved.has(name);

export const sizer = (name: string, lines = 1, columns = 1): GuiSizer => ({
  kind: 'sizer', name, lines, columns, lineWeights: Array(lines).fill(1), columnWeights: Array(columns).fill(1), borders: false,
  cells: Array(lines * columns).fill(null),
});

export const newDesign = (className: string): GuiDesign => ({ version: 1, className, root: { ...sizer('sizer', 2, 2), borders: true } });

// Every item in the design, the root first, depth first.
export const items = (root: GuiSizer): GuiItem[] => [root, ...root.cells.flatMap((cell) => (cell ? (cell.kind === 'sizer' ? items(cell) : [cell]) : []))];

// A name not yet in the design, from a kind's: button1, button2.
export const freeName = (design: GuiDesign, base: string): string => {
  const taken = new Set(items(design.root).map((item) => item.name));
  for (let index = 1; ; index += 1) if (!taken.has(`${base}${index}`)) return `${base}${index}`;
};

// A sizer of a new size, what fitted kept in place, its weights kept where they still apply.
export const resize = (grid: GuiSizer, lines: number, columns: number): GuiSizer => {
  const nextLines = Math.max(1, Math.min(20, Math.floor(lines) || 1));
  const nextColumns = Math.max(1, Math.min(20, Math.floor(columns) || 1));
  const cells: Array<GuiItem | null> = [];
  for (let line = 0; line < nextLines; line += 1) {
    for (let column = 0; column < nextColumns; column += 1) {
      cells.push(line < grid.lines && column < grid.columns ? grid.cells[line * grid.columns + column] : null);
    }
  }
  const weights = (old: number[], count: number): number[] => Array.from({ length: count }, (_, index) => old[index] ?? 1);
  return { ...grid, lines: nextLines, columns: nextColumns, cells, lineWeights: weights(grid.lineWeights, nextLines), columnWeights: weights(grid.columnWeights, nextColumns) };
};

// What is wrong with a design for the engine: a name that is no C++ name, or used twice.
export const designProblems = (design: GuiDesign): string[] => {
  const problems: string[] = [];
  if (!identifier.test(design.className)) problems.push(`${design.className} is no C++ class name`);
  const seen = new Set<string>();
  items(design.root).forEach((item) => {
    if (!isMemberName(item.name)) problems.push(`${item.name} is no C++ member name`);
    else if (seen.has(item.name)) problems.push(`${item.name} is used twice`);
    seen.add(item.name);
  });
  return problems;
};

const positive = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback);

// A design read from its file, made sound; null for one that is none.
export const parseDesign = (text: string, fallbackClass: string): GuiDesign | null => {
  if (!text.trim()) return newDesign(fallbackClass);
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  const read = (value: unknown): GuiItem | null => {
    if (!value || typeof value !== 'object') return null;
    const item = value as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name : 'item';
    if (item.kind === 'sizer') {
      const grid = resize({ ...sizer(name), borders: item.borders === true }, Number(item.lines) || 1, Number(item.columns) || 1);
      const cells = Array.isArray(item.cells) ? item.cells : [];
      return {
        ...grid,
        lineWeights: grid.lineWeights.map((weight, index) => positive((item.lineWeights as unknown[] | undefined)?.[index], weight)),
        columnWeights: grid.columnWeights.map((weight, index) => positive((item.columnWeights as unknown[] | undefined)?.[index], weight)),
        cells: grid.cells.map((_, index) => read(cells[index])),
      };
    }
    if (!isControlKind(item.kind)) return null;
    const control: GuiControl = { kind: item.kind, name };
    if (typeof item.title === 'string') control.title = item.title;
    if (typeof item.text === 'string') control.text = item.text;
    if (typeof item.checked === 'boolean') control.checked = item.checked;
    for (const key of ['min', 'max', 'value'] as const) if (typeof item[key] === 'number' && Number.isFinite(item[key])) control[key] = item[key] as number;
    if (Array.isArray(item.items)) control.items = item.items.filter((entry): entry is string => typeof entry === 'string');
    if (item.disabled === true) control.disabled = true;
    return control;
  };
  const design = data as Record<string, unknown>;
  const root = read(design.root);
  return {
    version: 1,
    className: typeof design.className === 'string' ? design.className : fallbackClass,
    root: root?.kind === 'sizer' ? root : newDesign(fallbackClass).root,
  };
};

export const serializeDesign = (design: GuiDesign): string => `${JSON.stringify(design, null, 2)}\n`;

const quoted = (text: string): string => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
const floatLiteral = (value: number): string => `${Number.isInteger(value) ? `${value}.0` : String(value)}f`;
const fractions = (weights: number[]): string[] => {
  const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  return weights.map((weight) => floatLiteral(Math.round((weight / total) * 10000) / 10000));
};

// The lines that set a control up before it is placed.
const controlSetup = (control: GuiControl): string[] => {
  const { name } = control;
  const lines: string[] = [];
  const titled = controlKinds[control.kind].props.includes('title') && control.title !== undefined && control.title !== '';
  if (titled) lines.push(`${name}.setTitle(${quoted(control.title ?? '')});`);
  // A list box shows its title above itself only when asked to.
  if (titled && control.kind === 'listbox') lines.push(`${name}.setTitleOn(true);`);
  if (control.kind === 'checkbox' && control.checked) lines.push(`${name}.setChecked(true);`);
  if (control.kind === 'text') lines.push(`${name}.setText(${quoted(control.text ?? '')});`);
  if (control.kind === 'textbox' && control.text) lines.push(`${name}.setText(${quoted(control.text)});`);
  if (control.kind === 'slider' || control.kind === 'progress') {
    if (control.min !== undefined) lines.push(`${name}.setMinValue(${floatLiteral(control.min)});`);
    if (control.max !== undefined) lines.push(`${name}.setMaxValue(${floatLiteral(control.max)});`);
  }
  if (control.kind === 'progress' && control.value !== undefined) lines.push(`${name}.setValue(${floatLiteral(control.value)});`);
  if (control.kind === 'numberbox') {
    // Whole numbers: the box has integer and float setters of the same names.
    if (control.min !== undefined) lines.push(`${name}.setMinValue(${Math.round(control.min)});`);
    if (control.max !== undefined) lines.push(`${name}.setMaxValue(${Math.round(control.max)});`);
    if (control.value !== undefined) lines.push(`${name}.setInteger(${Math.round(control.value)});`);
  }
  if (control.kind === 'listbox') (control.items ?? []).forEach((item) => lines.push(`${name}.addData(${quoted(item)});`));
  if (control.kind === 'radio') {
    const titles = control.items ?? [];
    lines.push(`${name}.setButtonCount(${titles.length});`);
    titles.forEach((title, index) => lines.push(`${name}.setRadioTitle(${index}, ${quoted(title)});`));
  }
  if (control.disabled && controlKinds[control.kind].props.includes('disabled')) lines.push(`${name}.setDisabled(true);`);
  return lines;
};

// A sizer set up, its controls and sizers set up and placed, deepest first so
// that a sizer is filled before it is placed.
const sizerSetup = (grid: GuiSizer): string[] => {
  const lines: string[] = [`${grid.name}.setSize(${grid.lines}, ${grid.columns});`];
  // Proportions after setSize, which sets them even; the sizer keeps a copy.
  if (grid.lineWeights.some((weight) => weight !== grid.lineWeights[0])) {
    lines.push(`float ${grid.name}lines[] = {${fractions(grid.lineWeights).join(', ')}};`, `${grid.name}.setLineProportions(${grid.name}lines);`);
  }
  if (grid.columnWeights.some((weight) => weight !== grid.columnWeights[0])) {
    lines.push(`float ${grid.name}columns[] = {${fractions(grid.columnWeights).join(', ')}};`, `${grid.name}.setColumnProportions(${grid.name}columns);`);
  }
  if (grid.borders) lines.push(`${grid.name}.enableBorders(true);`);
  grid.cells.forEach((cell, index) => {
    if (!cell) return;
    lines.push(...(cell.kind === 'sizer' ? sizerSetup(cell) : controlSetup(cell)));
    lines.push(`${grid.name}.setControl(${Math.floor(index / grid.columns)}, ${index % grid.columns}, &${cell.name});`);
  });
  return lines;
};

// How every header made here begins: a file of the header's name that begins
// otherwise was written by hand, and is never replaced.
export const designHeaderMark = '// Made by Glist Studio\'s GUI designer';

// The C++ class that builds the design: a header of its own, written whole on every save.
export const designHeader = (design: GuiDesign, source: string): string => {
  const all = items(design.root);
  const sizers = all.filter((item): item is GuiSizer => item.kind === 'sizer');
  const controls = all.filter((item): item is GuiControl => item.kind !== 'sizer');
  const types = [...new Set(controls.map((control) => controlKinds[control.kind].type))].sort();
  const guard = `${design.className.toUpperCase()}_H_`;
  const member = (type: string, name: string): string => `\t${type} ${name};`;
  return [
    `${designHeaderMark} from ${source}: open that to change it,`,
    '// since what is written here by hand goes when it is saved again.',
    '//',
    '// In the canvas: #include this header, keep one as a member, call its',
    '// setup(root) in setup(), and in onGuiEvent compare guiObjectId with a',
    '// control\'s getId().',
    '',
    `#ifndef ${guard}`,
    `#define ${guard}`,
    '',
    '#include "gBaseApp.h"',
    '#include "gGUIFrame.h"',
    '#include "gGUISizer.h"',
    ...types.map((type) => `#include "${type}.h"`),
    '',
    `class ${design.className} {`,
    'public:',
    member('gGUIFrame', 'frame'),
    ...sizers.map((grid) => member('gGUISizer', grid.name)),
    ...controls.map((control) => member(controlKinds[control.kind].type, control.name)),
    '',
    '\t// Shows the frame, as the app\'s current one.',
    '\tvoid setup(gBaseApp* root) {',
    '\t\troot->getGUIManager()->setCurrentFrame(&frame);',
    `\t\tframe.setSizer(&${design.root.name});`,
    ...sizerSetup(design.root).map((line) => `\t\t${line}`),
    '\t}',
    '};',
    '',
    `#endif /* ${guard} */`,
    '',
  ].join('\n');
};

// What a canvas adds to use it.
export const usageCode = (design: GuiDesign, header: string): string => {
  const member = design.className.charAt(0).toLowerCase() + design.className.slice(1);
  const first = items(design.root).find((item): item is GuiControl => item.kind !== 'sizer');
  return [
    `// gCanvas.h: #include "${header}", and among the members:`,
    `${design.className} ${member};`,
    '',
    '// gCanvas.cpp, in setup():',
    `${member}.setup(root);`,
    '',
    '// In onGuiEvent(int guiObjectId, int eventType, std::string value1, std::string value2):',
    first ? `if(guiObjectId == ${member}.${first.name}.getId()) {\n\t// ${first.name} was used.\n}` : '// Compare guiObjectId with a control\'s getId().',
  ].join('\n');
};

