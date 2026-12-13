import assert from 'node:assert/strict';
import { checkShader, findGlslang } from '../src/shader-check.ts';
import { engineShaderSource, parseGlslang, shaderVariants, stageFromName } from '../src/shader-variants.ts';

// Shaders as Glist Engine compiles them: the stage from the file's blocks or
// its name, gShader's preprocessor line for line, the engine build's Vulkan
// variants, glslangValidator's output read back, and a real check when
// glslangValidator is installed. Run with jiti.

// A stage from the extension first, then a part of the name.
assert.equal(stageFromName('/a/color_vert.glsl'), 'vert');
assert.equal(stageFromName('C:\\a\\color_frag.glsl'), 'frag');
assert.equal(stageFromName('light.frag'), 'frag');
assert.equal(stageFromName('sky.vs'), 'vert');
assert.equal(stageFromName('blur-pass.comp'), 'comp');
assert.equal(stageFromName('frag_helpers.vert'), 'vert', 'the extension wins');
assert.equal(stageFromName('common.glsl'), null);
assert.equal(stageFromName('canvas.glsl'), null, 'only whole parts of the name');

// gShader's preprocessor: one level of #if NAME, #else, #endif; #define as
// plain text everywhere after it; its names replaced in the text; every line
// kept in place.
{
  const text = [
    '#version 330 core', // 1
    '#define SCALE 2.0', // 2
    '#if VERTEX', // 3
    'void main() { gl_Position = vec4(SCALE); }', // 4
    '#else', // 5
    'void main() { float VERTEXcolor = SCALE; }', // 6
    '#endif', // 7
    'float GLIST_MAX_LIGHTSx = 1.0;', // 8
  ].join('\n');
  const vertex = engineShaderSource(text, { VERTEX: '', GLIST_MAX_LIGHTS: '8' });
  assert.deepEqual(vertex.source.split('\n'), [
    '#version 330 core', '', '', 'void main() { gl_Position = vec4(2.0); }', '', '', '', 'float 8x = 1.0;',
  ]);
  assert.equal(vertex.versionLine, undefined, 'already first');
  const fragment = engineShaderSource(text, { FRAGMENT: '' });
  assert.equal(fragment.source.split('\n')[5], 'void main() { float VERTEXcolor = 2.0; }', '#else takes the rest');
  assert.equal(fragment.source.split('\n')[3], '');
  // A block never closed never reaches the driver; #ifdef is no name gShader knows.
  assert.equal(engineShaderSource('#if VERTEX\nfloat a;', { VERTEX: '' }).source, '\n');
  assert.equal(engineShaderSource('#ifdef VERTEX\nfloat a;\n#endif', { VERTEX: '' }).source, '\n\n');
  // CRLF files read as gShader reads them.
  assert.equal(engineShaderSource('#if GLES\r\nprecision highp float;\r\n#endif\r\n', { GLES: '' }).source, '\nprecision highp float;\n\n');
}

// OpenGL ES takes nothing before #version: one only directives came before goes
// first, and a #line keeps the rest at their numbers.
{
  const text = ['#if GLES', '#version 300 es', 'precision highp float;', '#else', '#version 330 core', '#endif', 'out vec4 c;'].join('\n');
  const es = engineShaderSource(text, { GLES: '', OPENGL: '' });
  assert.deepEqual(es.source.split('\n'), ['#version 300 es', '#line 3', 'precision highp float;', '', '', '', 'out vec4 c;']);
  assert.equal(es.versionLine, 2);
  const core = engineShaderSource(text, { GLCORE: '', OPENGL: '' });
  assert.deepEqual(core.source.split('\n'), ['#version 330 core', '#line 6', '', 'out vec4 c;']);
  // A comment before it stays: OpenGL ES would refuse that too.
  assert.equal(engineShaderSource('// light\n#version 300 es', {}).versionLine, undefined);
}

// Every way a file is compiled.
{
  const describe = (file, text) => shaderVariants(file, text).map((variant) => `${variant.dialect} ${variant.stage}`);
  assert.deepEqual(describe('plain.frag', 'void main() {}'), ['GLCORE frag']);
  assert.deepEqual(describe('common.glsl', 'void main() {}'), [], 'no stage, nothing to check');
  assert.deepEqual(describe('one.glsl', '#if VERTEX\n#endif\n#if FRAGMENT\n#endif\n#if GLES\n#endif'), ['GLCORE vert', 'GLES vert', 'GLCORE frag', 'GLES frag']);
  assert.deepEqual(describe('image_frag.glsl', '#if VULKAN\n#endif\n#if OPENGL\n#endif'), ['GLCORE frag', 'VULKAN frag']);
  const engine = shaderVariants('color_frag.glsl', '#if VULKAN2D\n#version 450\n#endif\n#if VULKAN3D\n#version 450\n#endif\n#if GLCORE\n#version 330 core\n#endif');
  assert.deepEqual(engine.map((variant) => `${variant.dialect} ${variant.define ?? ''} ${variant.version ?? ''}`), ['GLCORE  ', 'VULKAN2D VULKAN2D 450', 'VULKAN3D VULKAN3D 450']);
  // The engine build takes every #version out, keeping the lines.
  assert.deepEqual(engine[1].source.split('\n'), ['#if VULKAN2D', '', '#endif', '#if VULKAN3D', '', '#endif', '#if GLCORE', '', '#endif']);
  assert.equal(engine.every((variant) => variant.vulkan === variant.dialect.startsWith('VULKAN')), true);
}

// glslangValidator's lines, with and without a column; its summaries are no problems.
assert.deepEqual(parseGlslang([
  '/tmp/glist-shader-x/0.frag',
  "ERROR: 0:4:12: 'foo' : undeclared identifier ",
  "ERROR: 0:4:15: '' : compilation terminated ",
  "WARNING: C:\\Users\\a\\0.vert:7: 'attribute' : deprecated, use 'in' instead",
  'ERROR: 2 compilation errors.  No code generated.',
  'ERROR: Linking fragment stage: Missing entry point: Each stage requires one entry point',
].join('\r\n')), [
  { line: 4, column: 12, severity: 'error', message: "'foo' : undeclared identifier" },
  { line: 7, column: 1, severity: 'warning', message: "'attribute' : deprecated, use 'in' instead" },
]);

// Without glslangValidator nothing is checked.
assert.deepEqual(await checkShader('a.frag', 'void main() {}', { PATH: '' }), { checked: false, problems: [] });

// With it, a shader of the engine's kind: a mistake in one stage's block is
// said of that stage, at its own line, also after a #version moved first.
const glslang = findGlslang(process.env);
if (glslang) {
  const text = [
    '#if GLES', // 1
    '#version 300 es', // 2
    'precision highp float;', // 3
    '#else', // 4
    '#version 330 core', // 5
    '#endif', // 6
    '#if VERTEX', // 7
    'layout(location = 0) in vec3 position;', // 8
    'void main() { gl_Position = vec4(position, 1.0); }', // 9
    '#endif', // 10
    '#if FRAGMENT', // 11
    'out vec4 color;', // 12
    'void main() { color = vec4(missing, 1.0); }', // 13
    '#endif', // 14
  ].join('\n');
  const result = await checkShader('/a/sprite.glsl', text, process.env);
  assert.equal(result.checked, true);
  assert.deepEqual(result.problems.map((problem) => [problem.line, problem.severity, problem.message]), [
    [13, 'error', "'missing' : undeclared identifier (OpenGL fragment, OpenGL ES fragment)"],
  ]);
  assert.equal(result.problems[0].column, 28, 'where the name starts');
  // Found in every way it is compiled: said without the list.
  const plain = await checkShader('/a/plain.frag', '#version 330 core\nout vec4 c;\nvoid main() { c = vec4(nope); }\n', process.env);
  assert.deepEqual(plain.problems.map((problem) => [problem.line, problem.message]), [[3, "'nope' : undeclared identifier"]]);
  // A clean one has none.
  assert.deepEqual((await checkShader('/a/ok.frag', '#version 330 core\nout vec4 c;\nvoid main() { c = vec4(1.0); }\n', process.env)).problems, []);
} else {
  console.log('glslangValidator not found: the real check was skipped.');
}

console.log('Shader tests passed.');
