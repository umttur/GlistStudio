import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  designHeader, designHeaderMark, designProblems, freeName, items, newDesign, parseDesign, resize, serializeDesign, sizer, usageCode,
} from '../src/gui-design.ts';

// GUI designs: a grid resized with what fitted kept, names checked, a file read
// back sound whatever it holds, and the C++ class made from it, in the order
// the engine needs, compiling against the engine's own signatures. Run with jiti.

// Resized: what still fits keeps its slot, the weights that still apply kept.
{
  const grid = { ...sizer('grid', 2, 2), lineWeights: [1, 3], columnWeights: [2, 1] };
  const a = { kind: 'button', name: 'a' };
  const d = { kind: 'button', name: 'd' };
  grid.cells = [a, null, null, d];
  const wider = resize(grid, 2, 3);
  assert.deepEqual(wider.cells.map((cell) => cell?.name ?? null), ['a', null, null, null, 'd', null]);
  assert.deepEqual(wider.columnWeights, [2, 1, 1]);
  const smaller = resize(grid, 1, 1);
  assert.deepEqual(smaller.cells.map((cell) => cell?.name ?? null), ['a']);
  assert.deepEqual([smaller.lineWeights, smaller.columnWeights], [[1], [2]]);
  assert.deepEqual([resize(grid, 0, 99).lines, resize(grid, 0, 99).columns], [1, 20], 'between 1 and 20');
}

// Names: C++ ones, each once, none of the class's own.
{
  const design = newDesign('MainLayout');
  design.root.cells = [{ kind: 'button', name: 'start' }, { kind: 'text', name: 'start' }, { kind: 'text', name: '2nd' }, { kind: 'text', name: 'frame' }];
  assert.deepEqual(designProblems(design), ['start is used twice', '2nd is no C++ member name', 'frame is no C++ member name']);
  assert.deepEqual(designProblems({ ...newDesign('Main Layout') }), ['Main Layout is no C++ class name']);
  assert.equal(freeName(design, 'button'), 'button1');
  design.root.cells[0].name = 'button1';
  assert.equal(freeName(design, 'button'), 'button2');
}

// Read back: an empty file is a new design; anything not a design is null; what is odd is made sound.
{
  assert.deepEqual(parseDesign('', 'Menu'), newDesign('Menu'));
  assert.equal(parseDesign('{ not json', 'Menu'), null);
  const odd = parseDesign(JSON.stringify({
    className: 'Odd',
    root: {
      kind: 'sizer', name: 'root', lines: 2, columns: 1, lineWeights: [-1, 'x'], borders: 'yes',
      cells: [{ kind: 'button', name: 'b', title: 5, min: 'x', items: ['a', 3] }, { kind: 'teapot', name: 't' }, { kind: 'text', name: 'extra' }],
    },
  }), 'Fallback');
  assert.equal(odd.className, 'Odd');
  assert.deepEqual(odd.root.lineWeights, [1, 1]);
  assert.equal(odd.root.borders, false);
  assert.deepEqual(odd.root.cells, [{ kind: 'button', name: 'b', items: ['a'] }, null], 'a kind there is not, and cells past the grid, left out');
  const design = newDesign('Round');
  design.root.cells[0] = { kind: 'slider', name: 'volume', min: 0, max: 10 };
  assert.deepEqual(parseDesign(serializeDesign(design), 'x'), design, 'saved and read back the same');
}

// The class, in the engine's order: the frame shown and given its sizer, each
// sizer sized before its proportions, filled before it is placed.
const full = newDesign('MainLayout');
{
  const side = { ...sizer('side', 2, 1), lineWeights: [1, 1] };
  side.cells = [{ kind: 'checkbox', name: 'sound', title: 'Sound', checked: true }, { kind: 'radio', name: 'level', items: ['Easy', 'Hard'], disabled: true }];
  full.root = { ...sizer('main', 2, 2), borders: true, lineWeights: [1, 3], columnWeights: [1, 1] };
  full.root.cells = [
    { kind: 'text', name: 'heading', text: 'Say "hi"\\\nthere' },
    { kind: 'button', name: 'start', title: 'Start', disabled: true },
    side,
    { kind: 'listbox', name: 'saves', title: 'Saves', items: ['One'] },
  ];
  const header = designHeader(full, 'MainLayout.glistui');
  assert.ok(header.startsWith(designHeaderMark), 'begins with the mark the designer knows its own headers by');
  const body = header.slice(header.indexOf('void setup'));
  const order = (...needles) => needles.map((needle) => body.indexOf(needle));
  const isRising = (positions) => positions.every((position, index) => position >= 0 && (index === 0 || position > positions[index - 1]));
  assert.ok(isRising(order('setCurrentFrame(&frame)', 'frame.setSizer(&main)', 'main.setSize(2, 2)', 'main.setLineProportions(mainlines)', 'main.enableBorders(true)')), body);
  assert.match(body, /float mainlines\[\] = \{0\.25f, 0\.75f\};/);
  assert.doesNotMatch(body, /setColumnProportions/, 'even columns left as setSize makes them');
  assert.ok(isRising(order('side.setSize(2, 1)', 'side.setControl(0, 0, &sound)', 'side.setControl(1, 0, &level)', 'main.setControl(1, 0, &side)')), 'filled before placed');
  assert.match(body, /heading\.setText\("Say \\"hi\\"\\\\\\nthere"\);/, 'quotes, backslashes and new lines escaped');
  assert.match(body, /start\.setDisabled\(true\);/);
  assert.match(body, /level\.setButtonCount\(2\);\n\t\tlevel\.setRadioTitle\(0, "Easy"\);/);
  assert.match(body, /saves\.setTitle\("Saves"\);\n\t\tsaves\.setTitleOn\(true\);/);
  assert.match(header, /#include "gGUIButton\.h"\n#include "gGUICheckbox\.h"\n#include "gGUIListbox\.h"\n#include "gGUIRadioButton\.h"\n#include "gGUIText\.h"/);
  assert.match(header, /#ifndef MAINLAYOUT_H_[\s\S]*#endif \/\* MAINLAYOUT_H_ \*\/\n$/);
  // No title where the engine draws none, no setDisabled where the class has none.
  const quiet = newDesign('Quiet');
  quiet.root.cells = [{ kind: 'slider', name: 's', title: 'Volume' }, { kind: 'progress', name: 'p', disabled: true, value: 3 }];
  assert.doesNotMatch(designHeader(quiet, 'q'), /setTitle|setDisabled/);
  assert.match(usageCode(full, 'MainLayout.h'), /MainLayout mainLayout;[\s\S]*mainLayout\.setup\(root\);[\s\S]*guiObjectId == mainLayout\.heading\.getId\(\)/);
  assert.equal(items(full.root).length, 7);
}

// It compiles against the engine's own declarations of what it calls, where a compiler is.
let compiler = null;
for (const candidate of ['c++', 'clang++', 'g++']) {
  try { execFileSync(candidate, ['--version'], { stdio: 'ignore' }); compiler = candidate; break; } catch { /* the next */ }
}
if (compiler) {
  const folder = mkdtempSync(path.join(tmpdir(), 'gs-gui-test-'));
  try {
    const every = newDesign('EveryControl');
    every.root = sizer('grid', 4, 3);
    every.root.cells = [
      { kind: 'button', name: 'button', title: 'B', disabled: true }, { kind: 'text', name: 'text', text: 'T', disabled: true },
      { kind: 'textbox', name: 'textbox', text: 'X', disabled: true }, { kind: 'checkbox', name: 'checkbox', title: 'C', checked: true, disabled: true },
      { kind: 'slider', name: 'slider', min: 0, max: 1.5, disabled: true }, { kind: 'switch', name: 'toggle' },
      { kind: 'progress', name: 'progress', min: 0, max: 10, value: 2.5 }, { kind: 'numberbox', name: 'number', min: 0, max: 9, value: 4, disabled: true },
      { kind: 'listbox', name: 'list', title: 'L', items: ['a'], disabled: true }, { kind: 'radio', name: 'radio', items: ['x', 'y'], disabled: true },
      { ...sizer('inner', 1, 2), columnWeights: [1, 2] }, null,
    ];
    // As engine/base/gBaseGUIObject.h, engine/ui/*.h and gBaseApp declare them.
    const stubs = [
      '#include <string>',
      'class gBaseGUIObject { public: int getId() { return 0; } void setEnabled(bool isEnabled) {} void setTitleOn(bool isTitleOn) {} void setTitle(std::string title) {} };',
      'class gGUIControl : public gBaseGUIObject {};',
      'class gGUISizer : public gGUIControl { public: void setSize(int lineNum, int columnNum) {} void setLineProportions(float* proportions) {} void setColumnProportions(float* proportions) {} void setControl(int lineNo, int columnNo, gGUIControl* guiControl) {} void enableBorders(bool isEnabled) {} };',
      'class gGUIForm : public gBaseGUIObject { public: void setSizer(gGUISizer* guiSizer) {} };',
      'class gGUIFrame : public gGUIForm {};',
      'class gGUIManager { public: void setCurrentFrame(gGUIFrame* currentFrame) {} };',
      'class gBaseApp { public: gGUIManager* getGUIManager() { return nullptr; } };',
      'class gGUIButton : public gGUIControl { public: void setDisabled(bool isDisabled) {} };',
      'class gGUIText : public gGUIControl { public: void setText(std::string text) {} void setDisabled(bool isDisabled) {} };',
      'class gGUITextbox : public gGUIControl { public: void setText(const std::string& text) {} void setDisabled(bool isDisabled) {} };',
      'class gGUICheckbox : public gGUIButton { public: void setChecked(bool isChecked) {} void setTitle(std::string title) {} void setDisabled(bool isDisabled) {} };',
      'class gGUISlider : public gGUIControl { public: void setMinValue(float minValue) {} void setMaxValue(float maxValue) {} void setDisabled(bool isDisabled) {} };',
      'class gGUISwitchButton : public gGUIControl {};',
      'class gGUIProgressBar : public gGUIControl { public: void setMinValue(float value) {} void setMaxValue(float value) {} void setValue(float value) {} };',
      'class gGUIContainer : public gGUIControl {};',
      'class gGUINumberBox : public gGUIContainer { public: void setMinValue(int minValue) {} void setMinValue(float minValuef) {} void setMaxValue(int maxValue) {} void setMaxValue(float maxValuef) {} void setInteger(int value) {} void setDisabled(bool isDisabled) {} };',
      'class gGUIScrollable : public gGUIControl {};',
      'class gGUIListbox : public gGUIScrollable { public: void addData(std::string lineData) {} void setDisabled(bool isDisabled) {} };',
      'class gGUIRadioButton : public gGUIControl { public: void setButtonCount(int buttoncount) {} void setRadioTitle(int index, std::string title) {} void setDisabled(bool command) {} };',
    ].join('\n');
    for (const [name, design] of [['every', every], ['full', full]]) {
      const header = designHeader(design, 'x.glistui').replace(/#include "[^"]+"\n/g, '');
      writeFileSync(path.join(folder, `${name}.cpp`), `${stubs}\n${header}\nint main() { ${design.className} layout; layout.setup(nullptr); }\n`);
      execFileSync(compiler, ['-std=c++17', '-fsyntax-only', '-Werror', '-Wall', '-Wno-unused-parameter', path.join(folder, `${name}.cpp`)], { stdio: 'pipe' });
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
} else {
  console.log('No C++ compiler: the generated class was not compiled.');
}

console.log('GUI design tests passed.');
