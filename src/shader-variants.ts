// What a shader file is to Glist Engine, so that it can be checked as the engine
// compiles it. One file may hold several stages and dialects in blocks that
// gShader's own preprocessor picks between (engine/graphics/gShader.cpp): one
// level of #if NAME, #else and #endif at the start of a line, #define as plain
// text replaced everywhere, and the names it defines for a pass. The engine's
// own Vulkan shaders are compiled by its build instead, with glslc's real
// preprocessor (engine/graphics/shaders/gen_vk_shaders.cmake).

export type ShaderStage = 'vert' | 'frag' | 'geom' | 'comp' | 'tesc' | 'tese';

// The names gShader defines for a pass, those the engine's build defines for its
// Vulkan shaders, and the light count gShader puts in (gRenderer.h).
export const engineShaderNames = ['VERTEX', 'FRAGMENT', 'GEOMETRY', 'VULKAN', 'VULKAN2D', 'VULKAN3D', 'OPENGL', 'GLES', 'GLCORE', 'GLIST_MAX_LIGHTS'];
const maxLights = '8';

const stageNames: Array<[ShaderStage, string]> = [['vert', 'VERTEX'], ['frag', 'FRAGMENT'], ['geom', 'GEOMETRY']];

// A part of a file's name that says its stage: color_vert.glsl, shadow.frag, sky.vs.
const nameParts: Array<[RegExp, ShaderStage]> = [
  [/^(vert|vs|vsh|vertex)$/, 'vert'], [/^(frag|fs|fsh|fragment|pixel)$/, 'frag'], [/^(geom|gs|gsh|geometry)$/, 'geom'],
  [/^(comp|compute)$/, 'comp'], [/^tesc$/, 'tesc'], [/^tese$/, 'tese'],
];

// The stage a file's name says, the extension first; null when it says none.
export const stageFromName = (filePath: string): ShaderStage | null => {
  const parts = (filePath.split(/[\\/]/).pop() ?? '').toLowerCase().split(/[._-]/).reverse();
  for (const part of parts) {
    const found = nameParts.find(([pattern]) => pattern.test(part));
    if (found) return found[1];
  }
  return null;
};

const lines = (text: string): string[] => text.split('\n').map((line) => line.replace(/\r/g, ''));

// The names a file's #if lines test, as gShader reads them: what follows "#if ".
const tested = (text: string): Set<string> => new Set(lines(text).filter((line) => line.startsWith('#if')).map((line) => line.slice(4)));

// Plain text replacement, longest name first so that VULKAN never cuts into VULKAN2D.
const substitute = (line: string, defines: Map<string, string>): string => [...defines.entries()]
  .sort(([left], [right]) => right.length - left.length)
  .reduce((text, [name, value]) => (name ? text.split(name).join(value) : text), line);

// A file as gShader hands it to the driver for one pass, with every line kept
// where it was, so that a problem found in it is at the same line in the file:
// a line gShader leaves out is null here.
const enginePass = (text: string, names: Record<string, string>): Array<string | null> => {
  const defines = new Map(Object.entries(names));
  const out: Array<string | null> = [];
  // Lines of the open block that it keeps, replaced only at its #endif, as gShader does.
  let kept: number[] = [];
  let inIf = false;
  let inElse = false;
  let matches = false;
  lines(text).forEach((line) => {
    if (line.startsWith('#if')) {
      matches = defines.has(line.slice(4));
      inIf = true;
      out.push(null);
    } else if (line.startsWith('#else')) {
      inElse = true;
      out.push(null);
    } else if (inIf && line.startsWith('#endif')) {
      kept.forEach((index) => { out[index] = substitute(out[index] ?? '', defines); });
      kept = [];
      inIf = false;
      inElse = false;
      matches = false;
      out.push(null);
    } else if (inIf) {
      if (matches !== inElse) kept.push(out.length);
      out.push(matches !== inElse ? line : null);
    } else if (line.startsWith('#define')) {
      const definition = line.slice(8);
      const space = definition.indexOf(' ');
      defines.set(space < 0 ? definition : definition.slice(0, space), space < 0 ? '' : definition.slice(space + 1));
      out.push(null);
    } else {
      out.push(substitute(line, defines));
    }
  });
  // A block never closed never reaches the driver.
  kept.forEach((index) => { out[index] = null; });
  return out;
};

// The pass as text. With gShader nothing is left before a #version that only
// directives came before, and OpenGL ES takes nothing before it, not even an
// empty line; so such a #version goes first, followed by a #line that keeps
// every line after it at its number. versionLine says where it was.
export const engineShaderSource = (text: string, names: Record<string, string>): { source: string; versionLine?: number } => {
  const out = enginePass(text, names);
  const first = out.findIndex((line) => line !== null);
  const version = first > 0 ? out[first] : null;
  if (version === null || !/^\s*#\s*version\b/.test(version)) return { source: out.map((line) => line ?? '').join('\n') };
  return { source: [version, `#line ${first + 2}`, ...out.slice(first + 1).map((line) => line ?? '')].join('\n'), versionLine: first + 1 };
};

// One way a file is compiled: its stage, the dialect, whether glslang checks it
// for Vulkan, the text it is given, and for the engine's build, the GLSL version
// and the name it defines.
export interface ShaderVariant {
  stage: ShaderStage;
  dialect: 'GLCORE' | 'GLES' | 'VULKAN' | 'VULKAN2D' | 'VULKAN3D';
  vulkan: boolean;
  source: string;
  // Where the #version put first was in the file: a problem said of line 1 is there.
  versionLine?: number;
  version?: string;
  define?: string;
}

// The engine's build gives glslc the version of the first #version inside an
// #if VULKAN block and takes every #version line out, which glslang would
// otherwise refuse inside an #if; the lines stay, empty.
const buildSource = (text: string): { source: string; version: string | null } => {
  let inVulkan = false;
  let version: string | null = null;
  const source = lines(text).map((line) => {
    if (/^#if[ \t]+VULKAN/.test(line)) inVulkan = true;
    else if (/^#(if|else|endif)/.test(line)) inVulkan = false;
    const found = /^#version[ \t]+([0-9]+)/.exec(line);
    if (!found) return line;
    if (inVulkan && !version) version = found[1];
    return '';
  }).join('\n');
  return { source, version };
};

// Every way the engine compiles a file: each stage it has blocks for, or the
// one its name says; as desktop OpenGL always, as OpenGL ES and Vulkan when it
// has blocks for them, and as the engine's own 2D and 3D Vulkan shaders when it
// is one of those. None when the stage cannot be told.
export const shaderVariants = (filePath: string, text: string): ShaderVariant[] => {
  const names = tested(text);
  const marked = stageNames.filter(([, name]) => names.has(name)).map(([stage]) => stage);
  const named = stageFromName(filePath);
  const stages = marked.length > 0 ? marked : named ? [named] : [];
  const variants: ShaderVariant[] = [];
  stages.forEach((stage) => {
    const passName = stageNames.find(([candidate]) => candidate === stage)?.[1];
    const pass = (dialectNames: string[]): { source: string; versionLine?: number } => engineShaderSource(text, Object.fromEntries([
      ...(passName ? [passName] : []), ...dialectNames,
    ].map((name) => [name, '']).concat([['GLIST_MAX_LIGHTS', maxLights]])));
    variants.push({ stage, dialect: 'GLCORE', vulkan: false, ...pass(['OPENGL', 'GLCORE']) });
    if (names.has('GLES')) variants.push({ stage, dialect: 'GLES', vulkan: false, ...pass(['OPENGL', 'GLES']) });
    if (names.has('VULKAN')) variants.push({ stage, dialect: 'VULKAN', vulkan: true, ...pass(['VULKAN']) });
    const build = buildSource(text);
    (['VULKAN2D', 'VULKAN3D'] as const).filter((name) => names.has(name)).forEach((name) => {
      variants.push({ stage, dialect: name, vulkan: true, source: build.source, version: build.version ?? '450', define: name });
    });
  });
  return variants;
};

export interface ShaderProblem {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

// glslangValidator's lines, ERROR: 0:12:5: 'x' : undeclared identifier, with
// the column only when asked for it; the summary lines say nothing of a place.
export const parseGlslang = (output: string): ShaderProblem[] => output.split('\n').flatMap((line): ShaderProblem[] => {
  const found = /^(ERROR|WARNING): (?:.*?):(\d+)(?::(\d+))?: (.*)$/.exec(line.replace(/\r$/, '').trimEnd());
  if (!found) return [];
  const message = found[4].trim();
  // What follows the first error is said again as a line of its own.
  if (/^'' : compilation terminated$/.test(message)) return [];
  return [{ line: Number(found[2]), column: found[3] ? Number(found[3]) : 1, severity: found[1] === 'ERROR' ? 'error' : 'warning', message }];
});
