// A table of translations as Glist Engine's gLocalization reads it
// (engine/utils/gLocalization.cpp): a SQLite table, WORDS unless the app
// names another, whose first column holds each text's key and is named Key,
// as its lookups say (WHERE Key = '...'), and whose every other column is a
// language, named by the column. It learns the columns by splitting the
// table's CREATE TABLE on commas, and writes their names and the table's into
// its SQL unquoted, so names that would trip either are told of here.

export const translationTableName = 'WORDS';

// A table the engine can read translations from: its first column is Key.
export const isTranslationTable = (table: { kind: string; columns: Array<{ name: string }> }): boolean =>
  table.kind === 'table' && table.columns.length > 0 && table.columns[0].name.toLowerCase() === 'key';

// The columns as gLocalization::parseColumnNames finds them in the table's SQL.
export const engineColumns = (sql: string): string[] => {
  const create = sql.indexOf('CREATE TABLE');
  if (create < 0) return [];
  const open = sql.indexOf('(', create);
  const close = sql.lastIndexOf(')');
  if (open < 0 || close < 0 || open >= close) return [];
  return sql.slice(open + 1, close).split(',').flatMap((definition) => {
    const trimmed = definition.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '');
    if (!trimmed) return [];
    if (trimmed.startsWith('"')) {
      const end = trimmed.indexOf('"', 1);
      return end > 0 && end > 1 ? [trimmed.slice(1, end)] : [];
    }
    const space = trimmed.indexOf(' ');
    return [space < 0 ? trimmed : trimmed.slice(0, space)];
  });
};

// The statement gLocalization runs for a language's text, as it writes it.
export const engineLookup = (table: string, language: string, key: string): string => `SELECT ${language} FROM ${table} WHERE Key = '${key}'`;

// A plain name, which the engine's unquoted SQL takes as it is.
const plainName = /^[A-Za-z_][A-Za-z0-9_]*$/;

export type TranslationWarning =
  // The engine reads the columns otherwise than they are: a constraint at the end of
  // CREATE TABLE as a language, or a type with a comma cutting a column in two.
  | { kind: 'columns'; engine: string[]; actual: string[] }
  // A table or language name the engine's SQL cannot use unquoted.
  | { kind: 'name'; name: string }
  // A key with ' in it, which ends the engine's quoted key early: never found.
  | { kind: 'quote'; key: string }
  // A text with | in it, which the engine cuts at the first |.
  | { kind: 'bar'; key: string; language: string }
  // A key twice: the engine finds only one of them.
  | { kind: 'duplicate'; key: string }
  // A row with no key, which nothing can look up.
  | { kind: 'emptyKey' };

export interface TranslationRow { key: string | null; texts: Array<string | null> }

// What would go wrong for the engine reading this table, each once.
export const translationWarnings = (table: string, sql: string, columns: string[], rows: TranslationRow[]): TranslationWarning[] => {
  const warnings: TranslationWarning[] = [];
  const engine = engineColumns(sql);
  if (engine.length !== columns.length || engine.some((name, index) => name.toLowerCase() !== columns[index].toLowerCase())) {
    warnings.push({ kind: 'columns', engine, actual: columns });
  }
  [table, ...columns.slice(1)].filter((name) => !plainName.test(name)).forEach((name) => warnings.push({ kind: 'name', name }));
  const seen = new Set<string>();
  const told = new Set<string>();
  let emptyKey = false;
  rows.forEach((row) => {
    if (row.key === null || row.key === '') { emptyKey = true; return; }
    if (row.key.includes("'")) warnings.push({ kind: 'quote', key: row.key });
    if (seen.has(row.key) && !told.has(row.key)) { told.add(row.key); warnings.push({ kind: 'duplicate', key: row.key }); }
    seen.add(row.key);
    row.texts.forEach((text, index) => {
      if (text?.includes('|')) warnings.push({ kind: 'bar', key: row.key ?? '', language: columns[index + 1] });
    });
  });
  if (emptyKey) warnings.push({ kind: 'emptyKey' });
  return warnings;
};

// How much of each language is translated: a text that is not empty.
export const translatedCounts = (languages: number, rows: TranslationRow[]): number[] =>
  Array.from({ length: languages }, (_, index) => rows.filter((row) => (row.texts[index] ?? '') !== '').length);

// A language's name as the table takes it: a plain name, as the engine needs.
export const isLanguageName = (name: string): boolean => plainName.test(name) && name.toLowerCase() !== 'key';

export const createTranslationTableSql = (table: string, language: string): string =>
  `CREATE TABLE "${table.replace(/"/g, '""')}" ("Key" TEXT PRIMARY KEY NOT NULL, "${language.replace(/"/g, '""')}" TEXT);`;

// The keys a project's code looks up with a string written out: localizeWord("Start").
export const keysInCode = (text: string): Array<{ key: string; line: number }> => {
  const found: Array<{ key: string; line: number }> = [];
  const pattern = /\blocalizeWord\s*\(\s*"((?:[^"\\\n]|\\.)*)"\s*\)/g;
  for (const match of text.matchAll(pattern)) {
    const key = match[1].replace(/\\(.)/g, (_, escaped: string) => ({ n: '\n', t: '\t' } as Record<string, string>)[escaped] ?? escaped);
    found.push({ key, line: text.slice(0, match.index ?? 0).split('\n').length });
  }
  return found;
};
