// A table of translations as Glist Engine reads them opens as a grid of languages: how much of each
// is translated, what is not, a text the engine would cut at its | told of, and the keys the code
// looks up that the table lacks, added in one go; a text written in place; the untranslated only;
// a language added, a bad name refused; all waiting until Commit writes it, checked in the file.
// An empty database offers a new table of translations, which the engine reads as it is made.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { e2e, glistApp } from '../common.mjs';

let file = '';
let empty = '';

await e2e({
  setup: (w) => {
    const app = glistApp(w, 'WordsApp', {
      'src/gCanvas.cpp': '#include "gCanvas.h"\n\nvoid gCanvas::draw() {\n\tfont.drawText(words.localizeWord("Start"), 10, 10);\n\tfont.drawText(words.localizeWord("Options"), 10, 40);\n}\n',
    });
    fs.mkdirSync(`${app}/assets/databases`, { recursive: true });
    file = `${app}/assets/databases/localization.db`;
    empty = `${app}/assets/databases/empty.db`;
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE "WORDS" ("Key" TEXT PRIMARY KEY NOT NULL, "EN" TEXT, "TR" TEXT);
      INSERT INTO WORDS VALUES ('Start', 'Start', 'Başla'), ('Quit', 'Quit', NULL), ('Score', 'Score | Best', 'Skor');`);
    db.close();
    fs.writeFileSync(empty, '');
  },
}, async (t) => {
  const { page } = t;
  const view = '.readme-view:not([hidden])';
  const inFile = (sql, at = file) => { const db = new DatabaseSync(at, { readOnly: true, timeout: 5000 }); try { return db.prepare(sql).all().map((row) => ({ ...row })); } finally { db.close(); } };
  const columnsOf = (at = file) => inFile('PRAGMA table_info("WORDS")', at).map((column) => column.name);
  const headers = () => page.locator(`${view} .translations-grid thead th`).allInnerTexts().then((texts) => texts.map((text) => text.replace(/\s+/g, ' ').trim()));
  const keys = () => page.locator(`${view} .translations-grid tbody td.translations-key`).allInnerTexts();
  const cellOf = (key, column) => page.locator(`${view} .translations-grid tbody tr`, { has: page.locator('td.translations-key', { hasText: new RegExp(`^${key}$`) }) }).locator('td').nth(column);
  const status = () => page.locator(`${view} .database-status`).innerText().catch(() => '');
  const waiting = () => page.locator(`${view} .database-pending:not([hidden]) .database-pending-text`).innerText({ timeout: 500 }).catch(() => '');
  const commit = async () => { await page.locator(`${view} .database-pending .database-button`, { hasText: 'Commit' }).click(); await t.settle(waiting, (text) => text === ''); };

  await t.openProject('WordsApp');
  await (await t.reveal(file)).dblclick();
  await page.locator(`${view} .translations-grid`).waitFor({ timeout: 15000 });
  t.check('a table of translations opens as one', (await page.locator(`${view} .database-tab.active`).innerText()) === 'Translations');
  await t.eventually('a key on each row, a language in each column, how much of each is translated', async () => [await headers(), await keys()],
    ([head, rows]) => head.join(',') === ',Key,EN 100%,TR 67%' && rows.join(',') === 'Quit,Score,Start');
  t.check('what is not translated said so', (await cellOf('Quit', 3).innerText()) === 'not translated');
  const notes = await page.locator(`${view} .translations-notes`).innerText();
  t.check('a text the engine would cut at its | told of', notes.includes('The EN text of Score has a | in it'), notes);
  t.check('the key the code looks up that the table lacks', /lacks \(1\):\s*Options/.test(notes), notes);

  await page.locator(`${view} .translations-code .database-button`, { hasText: 'Add Them' }).click();
  await t.eventually('added in one go, waiting until Commit', async () => [await keys(), await waiting()],
    ([rows, text]) => rows.join(',') === 'Options,Quit,Score,Start' && /1 change/.test(text));

  await cellOf('Quit', 3).dblclick();
  await page.keyboard.type('Çık');
  await page.keyboard.press('Enter');
  await t.eventually('a text written in place', () => cellOf('Quit', 3).innerText(), (text) => text === 'Çık');

  await page.locator(`${view} .translations-toggle input`).check();
  await t.eventually('untranslated only', keys, (rows) => rows.join(',') === 'Options');
  await page.locator(`${view} .translations-toggle input`).uncheck();

  await page.fill(`${view} .translations-new-language`, 'pt-BR');
  await page.press(`${view} .translations-new-language`, 'Enter');
  await t.eventually('a language name the engine cannot use refused', status, (text) => /pt-BR cannot be a language/.test(text));
  await page.fill(`${view} .translations-new-language`, 'FR');
  await page.locator(`${view} .database-button`, { hasText: 'Add Language' }).click();
  await t.eventually('a language added', headers, (head) => head.join(',') === ',Key,EN 75%,TR 75%,FR 0%');
  t.check('nothing written yet', columnsOf().join(',') === 'Key,EN,TR' && inFile("SELECT * FROM WORDS WHERE Key = 'Options'").length === 0);

  await commit();
  t.check('Commit writes it all to the file', columnsOf().join(',') === 'Key,EN,TR,FR'
    && inFile("SELECT TR FROM WORDS WHERE Key = 'Quit'")[0]?.TR === 'Çık'
    && inFile("SELECT Key FROM WORDS WHERE Key = 'Options'").length === 1, [columnsOf(), inFile('SELECT * FROM WORDS')]);

  // An empty database offers a new table of translations.
  await (await t.reveal(empty)).dblclick();
  await page.locator(`${view} .database-item`, { hasText: 'New Translations Table' }).click();
  await t.eventually('a new table of translations, with English to begin with', headers, (head) => head.join(',') === ',Key,EN');
  await page.fill(`${view} .translations-new`, 'Hello');
  await page.press(`${view} .translations-new`, 'Enter');
  await t.eventually('a key added', keys, (rows) => rows.join(',') === 'Hello');
  await commit();
  t.check('in the file, as the engine reads it', columnsOf(empty).join(',') === 'Key,EN'
    && inFile("SELECT EN FROM WORDS WHERE Key = 'Hello'", empty).length === 1);
});
