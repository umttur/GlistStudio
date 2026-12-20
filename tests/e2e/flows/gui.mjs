// The GUI designer: an empty .glistui opens as a frame with a 2 by 2 grid; a button is placed by
// clicking it and then a slot, a list box by dragging it onto one; a name and a title changed, the
// grid given another line; each change saved a moment later with the C++ header made from it; a
// name that is no C++ name keeps the header as it was and says why; Delete removes what is chosen;
// opened again, the design is as it was left.
import fs from 'node:fs';
import path from 'node:path';
import { e2e, glistApp } from '../common.mjs';

await e2e({
  setup: (w) => { glistApp(w, 'GuiApp', { 'src/MainLayout.glistui': '' }); },
}, async (t) => {
  const { page } = t;
  const design = path.join(t.project('GuiApp'), 'src', 'MainLayout.glistui');
  const header = path.join(t.project('GuiApp'), 'src', 'MainLayout.h');
  const view = '.readme-view:not([hidden])';
  const slots = () => page.locator(`${view} .gui-frame .gui-slot`);
  const field = (label) => page.locator(`${view} .gui-inspector .gui-field`, { hasText: label }).locator('input, textarea').first();
  const written = () => (fs.existsSync(header) ? fs.readFileSync(header, 'utf8') : '');
  const status = () => page.locator(`${view} .gui-status`).innerText().catch(() => '');

  await t.openProject('GuiApp');
  await (await t.reveal(design)).dblclick();
  await page.locator(`${view} .gui-frame`).waitFor();
  await t.eventually('an empty design is a frame with a 2 by 2 grid', () => slots().count(), (count) => count === 4);
  await t.eventually('and its header is written at once', written, (text) => text.includes('class MainLayout {') && text.includes('sizer.setSize(2, 2);'));

  // Clicked, then placed.
  await page.locator(`${view} .gui-palette-item[data-kind="button"]`).click();
  await slots().nth(0).click();
  await t.eventually('a button placed in the first slot', () => page.locator(`${view} .gui-frame .gui-mock-button`).innerText().catch(() => ''), (text) => text === 'Button');
  await field('Name').fill('start');
  await field('Title').fill('Start');
  await t.eventually('its name and title in the header', written,
    (text) => text.includes('\tgGUIButton start;') && text.includes('start.setTitle("Start");') && text.includes('sizer.setControl(0, 0, &start);'));

  // Dragged onto a slot.
  await page.locator(`${view} .gui-palette-item[data-kind="listbox"]`).dragTo(slots().nth(1));
  await t.eventually('a list box dragged onto the second slot', written, (text) => text.includes('\tgGUIListbox listbox1;') && text.includes('sizer.setControl(0, 1, &listbox1);'));

  // The grid itself: an empty slot chooses it.
  await slots().nth(2).click();
  await field('Lines').fill('3');
  await t.eventually('another line', () => slots().count(), (count) => count === 6);
  await t.eventually('in the header too', written, (text) => text.includes('sizer.setSize(3, 2);'));

  // A name that is no C++ name: the design saved, the header kept, and why.
  await page.locator(`${view} .gui-frame .gui-button`).click();
  await field('Name').fill('2bad');
  await t.eventually('a bad name said so', status, (text) => /2bad is no C\+\+ member name/.test(text));
  t.check('the header kept as it was', written().includes('gGUIButton start;') && !written().includes('2bad'));
  await field('Name').fill('start');
  await t.eventually('fixed, written again', status, (text) => /^Saved, and MainLayout\.h written\./.test(text));

  // A class named as a header written by hand: that header is left, and why.
  const canvas = path.join(t.project('GuiApp'), 'src', 'gCanvas.h');
  const byHand = fs.readFileSync(canvas, 'utf8');
  await page.locator(`${view} .gui-class`).fill('gCanvas');
  await t.eventually('a header written by hand said so', status, (text) => /gCanvas\.h is not written/.test(text));
  t.check('and left as it was', fs.readFileSync(canvas, 'utf8') === byHand);
  await page.locator(`${view} .gui-class`).fill('MainLayout');
  await t.eventually('named back, written again', status, (text) => /^Saved, and MainLayout\.h written\./.test(text));

  // Delete removes what is chosen.
  await page.locator(`${view} .gui-frame .gui-listbox`).click();
  await page.keyboard.press('Delete');
  await t.eventually('removed from the header', written, (text) => !text.includes('listbox1'));

  // Opened again: as it was left.
  const saved = JSON.parse(fs.readFileSync(design, 'utf8'));
  t.check('the design file holds it', saved.className === 'MainLayout' && saved.root.lines === 3 && saved.root.cells[0]?.name === 'start', saved);
  await page.locator(`.editor-tab[data-path="${design}"] .tab-close`).click();
  await (await t.reveal(design)).dblclick();
  await t.eventually('opened again, as it was', async () => [await slots().count(), await page.locator(`${view} .gui-frame .gui-mock-button`).innerText().catch(() => '')],
    ([count, title]) => count === 6 && title === 'Start');
});
