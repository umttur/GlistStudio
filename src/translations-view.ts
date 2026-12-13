import { confirmDialog } from './confirm-dialog';
import { showMenu } from './context-menu';
import { quoteName } from './database-sql';
import { getLanguage, t, type TranslationKey } from './localization';
import {
  engineLookup, isLanguageName, translatedCounts, translationTableName, translationWarnings, type TranslationRow, type TranslationWarning,
} from './translations';

// A database table of translations, as Glist Engine's gLocalization reads it
// (translations.ts), shown as what it is: a key on each row and a language in
// each column, with how much of each language is translated, what is not, and
// what the engine would read wrongly. Texts are changed in place, keys and
// languages added, renamed and deleted, and the keys the project's code looks
// up that the table lacks are added in one go. Changes wait for Commit, as
// every change to a database does (database-page.ts).

type Words = TranslationKey;

export interface TranslationsContext {
  path: string;
  table: GlistDatabaseTable;
  editable: boolean;
  // The database page's pieces: where to draw, its helpers, and what to do after a change.
  host: HTMLElement;
  status: HTMLElement;
  make<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K];
  button(label: string, className?: string): HTMLButtonElement;
  words(key: Words, values: Record<string, string | number>): string;
  say(text: string, error?: boolean): void;
  message(error: unknown): string;
  heard(pending: GlistDatabasePending): void;
  reloadSchema(): Promise<void>;
  redraw(): Promise<void>;
  askLanguage(initial: string): Promise<string | null>;
  isOpen(): boolean;
}

// What the view keeps between drawings of a tab: the search, the filter and the keys chosen.
export interface TranslationsState { search: string; missingOnly: boolean; selected: Set<string> }
export const translationsState = (): TranslationsState => ({ search: '', missingOnly: false, selected: new Set() });

// Read at most this many keys: a table of translations is far smaller.
const keyLimit = 20000;

const asText = (value: GlistDatabaseCell): string | null => (value === null || typeof value === 'object' ? null : String(value));

export const renderTranslations = async (context: TranslationsContext, state: TranslationsState): Promise<void> => {
  const api = window.glistAPI;
  const { make, button, table, path, words } = context;
  const languages = table.columns.slice(1).map((column) => column.name);
  const keyColumn = table.columns[0].name;

  // Every row, a page at a time, in the order of their keys.
  const rows: TranslationRow[] = [];
  const rowKeys: GlistDatabaseCell[][] = [];
  let limited = false;
  try {
    let offset = 0;
    for (;;) {
      const data = await api.databaseRows(path, table.name, { offset, orderBy: keyColumn });
      const at = (name: string): number => data.columns.indexOf(name);
      data.rows.forEach((cells, index) => {
        rows.push({ key: asText(cells[at(keyColumn)]), texts: languages.map((language) => asText(cells[at(language)])) });
        rowKeys.push(data.keys?.[index] ?? []);
      });
      offset += data.rows.length;
      if (data.rows.length === 0 || (!data.moreRows && offset >= data.total)) break;
      if (offset >= keyLimit) { limited = true; break; }
    }
  } catch (error) {
    context.say(context.message(error), true);
    return;
  }
  if (!context.isOpen()) return;

  // What would go wrong for the engine, also a language its SQL cannot select,
  // found by running the statement it would run.
  const warnings = translationWarnings(table.name, table.sql, table.columns.map((column) => column.name), rows);
  const unreadable: Array<{ language: string; error: string }> = [];
  for (const language of languages.filter((name) => isLanguageName(name))) {
    const [result] = await api.databaseQuery(path, `${engineLookup(table.name, language, '')} LIMIT 0;`).catch((error: unknown) => [{ error: context.message(error) }]);
    if (result && 'error' in result && result.error) unreadable.push({ language, error: result.error });
  }
  const codeKeys = await api.localizationKeys().catch((): GlistLocalizationKey[] => []);
  if (!context.isOpen()) return;
  const known = new Set(rows.map((row) => row.key));
  const missingInTable = [...new Map(codeKeys.filter((entry) => !known.has(entry.key)).map((entry) => [entry.key, entry])).values()];

  const counts = translatedCounts(languages.length, rows);
  const percent = new Intl.NumberFormat(getLanguage(), { style: 'percent', maximumFractionDigits: 0 });
  const done = async (change: Promise<{ pending: GlistDatabasePending }>): Promise<void> => {
    try {
      context.heard((await change).pending);
      await context.redraw();
    } catch (error) { context.say(context.message(error), true); }
  };
  // A statement that changes the table itself: the schema read again after it.
  const alter = async (sql: string): Promise<void> => {
    const [result] = await api.databaseQuery(path, sql);
    if (result && 'error' in result && result.error) { context.say(result.error, true); return; }
    await context.reloadSchema();
    await context.redraw();
  };
  const insertKeys = async (keys: string[]): Promise<void> => {
    try {
      let pending: GlistDatabasePending | null = null;
      for (const key of keys) pending = (await api.databaseEdit(path, { kind: 'insert', table: table.name, values: { [keyColumn]: key } })).pending;
      if (pending) context.heard(pending);
      await context.reloadSchema();
      await context.redraw();
    } catch (error) { context.say(context.message(error), true); }
  };

  // The toolbar: search, untranslated only, a new key, a new language, deleting the keys chosen.
  const toolbar = make('div', 'database-toolbar translations-toolbar');
  const search = make('input', 'database-filter');
  search.type = 'search';
  search.spellcheck = false;
  search.placeholder = t('translationSearch');
  search.value = state.search;
  const missingOnly = make('label', 'translations-toggle');
  const missingBox = make('input');
  missingBox.type = 'checkbox';
  missingBox.checked = state.missingOnly;
  missingOnly.append(missingBox, make('span', '', t('translationMissingOnly')));
  toolbar.append(search, missingOnly);
  const remove = button(t('translationDeleteKeys'), 'database-button danger');
  if (context.editable) {
    const newKey = make('input', 'database-filter translations-new');
    newKey.placeholder = t('translationNewKey');
    newKey.spellcheck = false;
    const addKey = button(t('translationAddKey'));
    const newLanguage = make('input', 'database-filter translations-new translations-new-language');
    newLanguage.placeholder = t('translationNewLanguage');
    newLanguage.spellcheck = false;
    const addLanguage = button(t('translationAddLanguage'));
    const submitKey = (): void => {
      const key = newKey.value;
      if (!key.trim()) return;
      if (known.has(key)) { context.say(words('translationKeyExists', { key }), true); return; }
      void insertKeys([key]);
    };
    const submitLanguage = (): void => {
      const language = newLanguage.value.trim();
      if (!language) return;
      if (!isLanguageName(language)) { context.say(words('translationBadLanguage', { name: language }), true); return; }
      if (table.columns.some((column) => column.name.toLowerCase() === language.toLowerCase())) { context.say(words('translationLanguageExists', { name: language }), true); return; }
      void alter(`ALTER TABLE ${quoteName(table.name)} ADD COLUMN ${quoteName(language)} TEXT;`);
    };
    addKey.addEventListener('click', submitKey);
    newKey.addEventListener('keydown', (event) => { if (event.key === 'Enter') submitKey(); });
    addLanguage.addEventListener('click', submitLanguage);
    newLanguage.addEventListener('keydown', (event) => { if (event.key === 'Enter') submitLanguage(); });
    remove.addEventListener('click', () => {
      const chosen = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.key !== null && state.selected.has(row.key));
      void (async () => {
        if (!chosen.length || !(await confirmDialog(words('translationConfirmDelete', { count: chosen.length, table: table.name })))) return;
        state.selected.clear();
        try {
          await api.databaseEdit(path, { kind: 'delete', table: table.name, keys: chosen.map(({ index }) => rowKeys[index]) });
          await context.reloadSchema();
          await context.redraw();
        } catch (error) { context.say(context.message(error), true); }
      })();
    });
    toolbar.append(newKey, addKey, newLanguage, addLanguage, remove);
  }

  // What the engine would read wrongly, and the code's keys the table lacks.
  const notes = make('div', 'translations-notes');
  const warn = (text: string): void => { notes.append(make('p', 'translations-warning', text)); };
  const shown = (warning: TranslationWarning): string => {
    switch (warning.kind) {
      case 'columns': return words('translationWarnColumns', { engine: warning.engine.join(', ') || '-', actual: warning.actual.join(', ') });
      case 'name': return words('translationWarnName', { name: warning.name });
      case 'quote': return words('translationWarnQuote', { key: warning.key });
      case 'bar': return words('translationWarnBar', { key: warning.key, language: warning.language });
      case 'duplicate': return words('translationWarnDuplicate', { key: warning.key });
      default: return t('translationWarnEmptyKey');
    }
  };
  warnings.slice(0, 20).forEach((warning) => warn(shown(warning)));
  if (warnings.length > 20) warn(words('translationWarnMore', { count: warnings.length - 20 }));
  unreadable.forEach(({ language, error }) => warn(words('translationWarnUnreadable', { name: language, error })));
  if (limited) warn(words('translationLimited', { count: keyLimit }));
  if (missingInTable.length) {
    const line = make('p', 'translations-code');
    line.append(make('span', '', words('translationCodeKeys', { count: missingInTable.length })));
    missingInTable.slice(0, 30).forEach((entry) => {
      const key = make('code', 'translations-code-key', entry.key);
      key.title = `${entry.file}:${entry.line}`;
      line.append(' ', key);
    });
    if (missingInTable.length > 30) line.append(` ${words('translationWarnMore', { count: missingInTable.length - 30 })}`);
    if (context.editable) {
      const add = button(t('translationAddCodeKeys'), 'database-button primary');
      add.addEventListener('click', () => { void insertKeys(missingInTable.map((entry) => entry.key)); });
      line.append(' ', add);
    }
    notes.append(line);
  }

  // The grid: a key on each row, a language in each column.
  const grid = make('table', 'database-grid translations-grid');
  const head = make('tr');
  const all = make('input');
  all.type = 'checkbox';
  head.append(make('th', 'database-row-number'), make('th', 'translations-key-heading', keyColumn));
  head.firstElementChild?.append(...(context.editable ? [all] : []));
  languages.forEach((language, index) => {
    const header = make('th', 'translations-language');
    header.append(make('span', 'translations-language-name', language), ' ',
      make('span', 'translations-progress', rows.length ? percent.format(counts[index] / rows.length) : ''));
    header.title = words('translationProgress', { done: counts[index], total: rows.length });
    if (context.editable) {
      header.addEventListener('contextmenu', (event) => showMenu(event, [
        {
          label: t('translationRenameLanguage'),
          run: () => {
            void context.askLanguage(language).then((name) => {
              if (!name || name === language) return;
              if (!isLanguageName(name)) { context.say(words('translationBadLanguage', { name }), true); return; }
              void alter(`ALTER TABLE ${quoteName(table.name)} RENAME COLUMN ${quoteName(language)} TO ${quoteName(name)};`);
            });
          },
        },
        {
          label: t('translationDeleteLanguage'),
          danger: true,
          disabled: languages.length < 2,
          run: () => {
            void confirmDialog(words('translationConfirmDeleteLanguage', { name: language })).then((yes) => {
              if (yes) void alter(`ALTER TABLE ${quoteName(table.name)} DROP COLUMN ${quoteName(language)};`);
            });
          },
        },
      ]));
    }
    head.append(header);
  });
  grid.createTHead().append(head);
  const body = grid.createTBody();
  const gridHost = make('div', 'database-grid-host');
  const empty = make('p', 'database-empty');

  // A cell changed in place: Enter keeps it, Shift+Enter starts a new line, Escape leaves it.
  const edit = (cell: HTMLTableCellElement, index: number, column: string, value: string | null): void => {
    const input = make('textarea', 'database-cell-input translations-input');
    input.value = value ?? '';
    input.rows = Math.min(6, Math.max(1, input.value.split('\n').length));
    cell.replaceChildren(input);
    cell.classList.add('editing');
    input.focus();
    input.select();
    let finished = false;
    const finish = (save: boolean): void => {
      if (finished) return;
      finished = true;
      if (save && input.value !== (value ?? '')) {
        if (column === keyColumn && known.has(input.value)) { context.say(words('translationKeyExists', { key: input.value }), true); fill(); return; }
        void done(api.databaseEdit(path, { kind: 'update', table: table.name, key: rowKeys[index], column, value: input.value }));
      } else {
        fill();
      }
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); finish(true); }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  };
  const textCell = (index: number, column: string, value: string | null, isKey: boolean): HTMLTableCellElement => {
    const cell = make('td', isKey ? 'translations-key' : 'translations-text');
    if ((value ?? '') === '') {
      cell.classList.add('translations-missing');
      cell.textContent = isKey ? '' : t('translationMissing');
    } else {
      cell.textContent = value;
      if (value?.includes(isKey ? "'" : '|')) cell.classList.add('translations-flagged');
    }
    if (context.editable) {
      cell.classList.add('database-editable');
      cell.addEventListener('dblclick', () => edit(cell, index, column, value));
    }
    return cell;
  };
  // The rows the search and the filter let through, drawn again as they change.
  const fill = (): void => {
    const query = state.search.toLowerCase();
    const visible = rows.map((row, index) => ({ row, index })).filter(({ row }) => (!state.missingOnly || row.texts.some((text) => (text ?? '') === ''))
      && (!query || [row.key, ...row.texts].some((text) => (text ?? '').toLowerCase().includes(query))));
    const chosen = (): void => {
      remove.disabled = state.selected.size === 0;
      all.checked = visible.length > 0 && visible.every(({ row }) => row.key !== null && state.selected.has(row.key));
    };
    body.replaceChildren(...visible.map(({ row, index }) => {
      const line = make('tr');
      const pick = make('td', 'database-row-number');
      if (context.editable && row.key !== null) {
        const box = make('input');
        box.type = 'checkbox';
        box.checked = state.selected.has(row.key);
        box.addEventListener('change', () => {
          if (row.key === null) return;
          if (box.checked) state.selected.add(row.key); else state.selected.delete(row.key);
          chosen();
        });
        pick.append(box);
      }
      line.append(pick, textCell(index, keyColumn, row.key, true), ...row.texts.map((text, column) => textCell(index, languages[column], text, false)));
      return line;
    }));
    empty.textContent = visible.length ? '' : rows.length ? t('translationNoneShown') : t('translationEmpty');
    empty.hidden = visible.length > 0;
    all.onchange = () => {
      visible.forEach(({ row }) => { if (row.key !== null) { if (all.checked) state.selected.add(row.key); else state.selected.delete(row.key); } });
      fill();
    };
    chosen();
  };
  gridHost.append(grid, empty);
  fill();

  // How the app reads it: the file from assets/databases, the table when it is not WORDS.
  const fromDatabases = path.replace(/\\/g, '/').split('/assets/databases/')[1] ?? path.replace(/\\/g, '/').split('/').pop() ?? '';
  const usage = make('pre', 'translations-usage', [
    'gLocalization localization;',
    `localization.loadDatabase("${fromDatabases}"${table.name === translationTableName ? '' : `, "${table.name}"`});`,
    `localization.setCurrentLanguage(0); // ${languages[0] ?? ''}`,
    `std::string text = localization.localizeWord("${rows.find((row) => row.key)?.key?.replace(/["\\]/g, '\\$&') ?? 'Key'}");`,
  ].join('\n'));
  usage.title = t('translationUsage');

  search.addEventListener('input', () => { state.search = search.value; fill(); });
  missingBox.addEventListener('change', () => { state.missingOnly = missingBox.checked; fill(); });
  context.host.append(toolbar, context.status, notes, gridHost, usage);
};
