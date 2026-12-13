import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  createTranslationTableSql, engineColumns, engineLookup, isLanguageName, isTranslationTable, keysInCode, translatedCounts, translationWarnings,
} from '../src/translations.ts';

// Translations as Glist Engine's gLocalization reads them: the columns as it
// splits them out of CREATE TABLE, what it would read wrongly, how much is
// translated, the table the studio makes staying readable as languages are
// added, renamed and dropped, and the keys a project's code looks up. Run with jiti.

// Columns as gLocalization::parseColumnNames finds them.
assert.deepEqual(engineColumns('CREATE TABLE WORDS (Key TEXT, EN TEXT, TR TEXT)'), ['Key', 'EN', 'TR']);
assert.deepEqual(engineColumns('CREATE TABLE "WORDS" ("Key" TEXT PRIMARY KEY NOT NULL, "EN" TEXT)'), ['Key', 'EN']);
assert.deepEqual(engineColumns('CREATE TABLE WORDS (\n\tKey TEXT,\n\tEN TEXT\n)'), ['Key', 'EN']);
assert.deepEqual(engineColumns('CREATE TABLE WORDS (Key TEXT, EN TEXT, PRIMARY KEY(Key))'), ['Key', 'EN', 'PRIMARY'], 'a constraint read as a language');
assert.deepEqual(engineColumns('CREATE TABLE WORDS (Key TEXT, Price DECIMAL(10,2))'), ['Key', 'Price', '2)'], 'a type with a comma cut in two');
assert.deepEqual(engineColumns('create table words (Key TEXT, EN TEXT)'), [], 'it looks for CREATE TABLE in capitals');

// A table is one of translations when its first column is Key.
assert.equal(isTranslationTable({ kind: 'table', columns: [{ name: 'Key' }, { name: 'EN' }] }), true);
assert.equal(isTranslationTable({ kind: 'table', columns: [{ name: 'key' }] }), true, 'SQL takes Key in any case');
assert.equal(isTranslationTable({ kind: 'table', columns: [{ name: 'id' }, { name: 'Key' }] }), false);
assert.equal(isTranslationTable({ kind: 'view', columns: [{ name: 'Key' }] }), false);

assert.equal(engineLookup('WORDS', 'TR', 'Start'), "SELECT TR FROM WORDS WHERE Key = 'Start'");
assert.equal(isLanguageName('TR'), true);
assert.equal(isLanguageName('pt_BR'), true);
assert.equal(isLanguageName('pt-BR'), false);
assert.equal(isLanguageName('2nd'), false);
assert.equal(isLanguageName('key'), false);

// What the engine would read wrongly, each once.
{
  const columns = ['Key', 'EN', 'pt-BR'];
  const rows = [
    { key: 'Start', texts: ['Start', 'Iniciar'] },
    { key: "Player's turn", texts: ['Your turn', null] },
    { key: 'Score', texts: ['Score | Best', ''] },
    { key: 'Score', texts: ['Score', 'Pontos'] },
    { key: 'Score', texts: ['Score', 'Pontos'] },
    { key: null, texts: ['x', 'y'] },
  ];
  const sql = 'CREATE TABLE "WORDS" ("Key" TEXT, "EN" TEXT, "pt-BR" TEXT, UNIQUE(Key))';
  assert.deepEqual(translationWarnings('WORDS', sql, columns, rows), [
    { kind: 'columns', engine: ['Key', 'EN', 'pt-BR', 'UNIQUE(Key)'], actual: columns },
    { kind: 'name', name: 'pt-BR' },
    { kind: 'quote', key: "Player's turn" },
    { kind: 'bar', key: 'Score', language: 'EN' },
    { kind: 'duplicate', key: 'Score' },
    { kind: 'emptyKey' },
  ]);
  assert.deepEqual(translationWarnings('WORDS', 'CREATE TABLE WORDS (Key TEXT, EN TEXT)', ['Key', 'EN'], [{ key: 'A', texts: ['a'] }]), []);
  assert.deepEqual(translationWarnings('My Words', 'CREATE TABLE "My Words" (Key TEXT)', ['Key'], []), [{ kind: 'name', name: 'My Words' }]);
  // Translated: a text that is not empty.
  assert.deepEqual(translatedCounts(2, rows), [6, 4]);
}

// The table the studio makes stays one the engine reads as languages are added, renamed and dropped.
{
  const db = new DatabaseSync(':memory:');
  const sqlOf = () => db.prepare("SELECT sql FROM sqlite_master WHERE name = 'WORDS'").get().sql;
  const columnsOf = () => db.prepare('PRAGMA table_info("WORDS")').all().map((column) => column.name);
  db.exec(createTranslationTableSql('WORDS', 'EN'));
  assert.deepEqual(engineColumns(sqlOf()), ['Key', 'EN']);
  db.exec('ALTER TABLE "WORDS" ADD COLUMN "TR" TEXT; ALTER TABLE "WORDS" ADD COLUMN "FR" TEXT;');
  assert.deepEqual(engineColumns(sqlOf()), columnsOf());
  db.exec('ALTER TABLE "WORDS" RENAME COLUMN "FR" TO "DE";');
  assert.deepEqual(engineColumns(sqlOf()), ['Key', 'EN', 'TR', 'DE']);
  db.exec('ALTER TABLE "WORDS" DROP COLUMN "TR";');
  assert.deepEqual(engineColumns(sqlOf()), ['Key', 'EN', 'DE']);
  assert.deepEqual(translationWarnings('WORDS', sqlOf(), columnsOf(), []), []);
  // The key is the table's own: a second Start is refused.
  db.exec("INSERT INTO WORDS (Key, EN) VALUES ('Start', 'Start')");
  assert.throws(() => db.exec("INSERT INTO WORDS (Key) VALUES ('Start')"), /UNIQUE/);
  // And the engine's own statement finds the text.
  assert.deepEqual(db.prepare(engineLookup('WORDS', 'EN', 'Start')).all().map((row) => ({ ...row })), [{ EN: 'Start' }]);
  db.close();
}

// The keys a project's code looks up with a string written out, and on which line.
assert.deepEqual(keysInCode([
  '#include "gLocalization.h"',
  'void draw() {',
  '  font.drawText(localization.localizeWord("Start"), 10, 10);',
  '  std::string a = loc.localizeWord( "Say \\"hi\\"" ), b = loc.localizeWord(name);',
  '  text = localizeWord("Back\\\\slash");',
  '}',
].join('\n')), [
  { key: 'Start', line: 3 },
  { key: 'Say "hi"', line: 4 },
  { key: 'Back\\slash', line: 5 },
]);

console.log('Translation tests passed.');
