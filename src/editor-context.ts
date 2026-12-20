// What a window's editor shows, as agents are told of it by the editor_context
// tool of Glist Engine's tools (mcp/glist-mcp.js): the file in front, where its
// cursor is, what is selected in it, and the files open in tabs. The window
// says it as it changes (renderer.ts); its backend keeps it, and writes it
// where the tools' server reads it while an agent runs (studio.ts).

// At most this much of a selection's text is told, and this many open files.
export const selectionLimit = 20000;
const openLimit = 100;

// As kept and written: with when the window said it, in milliseconds.
export type EditorContext = GlistEditorContext & { at: number };

const whole = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined);
const isPath = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 4096;

// What a window sent, made sound: whatever is not what it should be is left out.
export const editorContext = (value: unknown, at = Date.now()): EditorContext => {
  const said = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const context: EditorContext = {
    at,
    file: isPath(said.file) ? said.file : null,
    openFiles: (Array.isArray(said.openFiles) ? said.openFiles : []).filter(isPath).slice(0, openLimit),
  };
  if (!context.file) return context;
  const [line, column] = [whole(said.line), whole(said.column)];
  if (line && column) Object.assign(context, { line, column });
  const chosen = said.selection && typeof said.selection === 'object' ? said.selection as Record<string, unknown> : {};
  const [startLine, startColumn, endLine, endColumn] = [chosen.startLine, chosen.startColumn, chosen.endLine, chosen.endColumn].map(whole);
  if (startLine && startColumn && endLine && endColumn && typeof chosen.text === 'string' && chosen.text) {
    const truncated = chosen.truncated === true || chosen.text.length > selectionLimit;
    context.selection = { startLine, startColumn, endLine, endColumn, text: chosen.text.slice(0, selectionLimit), ...(truncated ? { truncated } : {}) };
  }
  return context;
};
