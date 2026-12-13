// eslint-disable-next-line import/no-unresolved
import * as monaco from 'monaco-editor/editor/editor.api';
import { uriPath } from './paths';

// A mistake in a shader underlined where it is, a moment after typing stops,
// as glslangValidator finds it in every way Glist Engine compiles the file
// (shader-check.ts). Without glslangValidator nothing is underlined.

const owner = 'glist-shader';

const check = async (model: monaco.editor.ITextModel): Promise<void> => {
  if (model.getLanguageId() !== 'glsl') {
    monaco.editor.setModelMarkers(model, owner, []);
    return;
  }
  const version = model.getVersionId();
  const result = await window.glistAPI.checkShader(uriPath(model.uri), model.getValue()).catch((): null => null);
  // Typed into meanwhile: the next check says where the mistakes are now.
  if (model.isDisposed() || model.getVersionId() !== version) return;
  monaco.editor.setModelMarkers(model, owner, (result?.problems ?? []).map((problem) => {
    const word = model.getWordAtPosition({ lineNumber: problem.line, column: problem.column });
    return {
      severity: problem.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message: problem.message,
      source: 'glslang',
      startLineNumber: problem.line,
      startColumn: word?.startColumn ?? problem.column,
      endLineNumber: problem.line,
      // A problem said of a whole line underlines all of it.
      endColumn: word?.endColumn ?? (problem.column > 1 ? problem.column + 1 : model.getLineMaxColumn(problem.line)),
    };
  }));
};

export const checkShaderFiles = (): void => {
  monaco.editor.onDidCreateModel((model) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (): void => {
      if (model.getLanguageId() !== 'glsl') return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (!model.isDisposed()) void check(model); }, 400);
    };
    if (model.getLanguageId() === 'glsl') void check(model);
    const changes = model.onDidChangeContent(later);
    const language = model.onDidChangeLanguage(() => { void check(model); });
    model.onWillDispose(() => {
      clearTimeout(timer);
      changes.dispose();
      language.dispose();
    });
  });
};
