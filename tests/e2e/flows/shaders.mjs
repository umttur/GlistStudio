// Shaders: a .glsl file shows the shader icon and opens colored as GLSL, built-in types, gl_
// variables and the engine's VERTEX and FRAGMENT each their own color. With glslangValidator
// installed (skipped otherwise), a mistake in a one-file shader of the engine's kind is underlined
// at its line, said of the stages and dialects that have it, and goes once fixed.
import { e2e, glistApp, mod, which } from '../common.mjs';

const glslang = which('glslangValidator');

const shader = [
  '#if GLES',
  '#version 300 es',
  'precision highp float;',
  '#else',
  '#version 330 core',
  '#endif',
  '#if VERTEX',
  'layout(location = 0) in vec3 position;',
  'void main() { gl_Position = vec4(position, 1.0); }',
  '#endif',
  '#if FRAGMENT',
  'out vec4 color;',
  'void main() { color = vec4(missing, 1.0); }',
  '#endif',
  '',
].join('\n');

await e2e({
  setup: (w) => { glistApp(w, 'ShaderApp', { 'assets/shaders/sprite.glsl': shader }); },
}, async (t) => {
  const { page } = t;
  const file = `${t.project('ShaderApp')}/assets/shaders/sprite.glsl`;
  await t.openProject('ShaderApp');
  const row = await t.reveal(file);
  t.check('the shader icon in the explorer', (await row.locator('.file-icon').innerText().catch(() => '')).codePointAt(0) === 0xe0a1);
  await t.openFile(file);

  // The color each word is drawn in, from the line it is on.
  const colorOf = (lineText, word) => page.evaluate(([wantedLine, wantedWord]) => {
    const plain = (text) => text.replace(/ /g, ' ');
    const line = [...document.querySelectorAll('#editor-host .view-line')].find((node) => plain(node.textContent) === wantedLine);
    const span = [...(line?.querySelectorAll('span span') ?? [])].find((node) => plain(node.textContent).trim() === wantedWord);
    return span ? getComputedStyle(span).color : null;
  }, [lineText, word]);
  const line = 'void main() { gl_Position = vec4(position, 1.0); }';
  const colored = (found) => Object.values(found).every(Boolean) && new Set([found.type, found.builtIn, found.name]).size === 3;
  const colors = await t.settle(async () => ({
    type: await colorOf(line, 'vec4'),
    builtIn: await colorOf(line, 'gl_Position'),
    name: await colorOf(line, 'position'),
    marker: await colorOf('#if VERTEX', 'VERTEX'),
  }), colored);
  t.check('colored as GLSL: a type, a gl_ variable and a name each their own color', colored(colors), colors);
  t.check('the engine\'s pass names as macros, not plain names', colors.marker !== colors.name, colors);

  if (!glslang) {
    console.log('glslangValidator is not installed: the check is skipped.');
    return;
  }
  const squiggles = () => page.locator('#editor-host .squiggly-error').count();
  await t.eventually('a mistake underlined', squiggles, (count) => count > 0, 15000);
  // The problem at the cursor's line, as F8 shows it.
  await page.locator('#editor-host .view-line', { hasText: 'missing' }).click();
  await page.keyboard.press('F8');
  await t.eventually('said of both dialects of the fragment stage', () => page.locator('#editor-host .marker-widget').innerText().catch(() => ''),
    (text) => text.includes("'missing' : undeclared identifier (OpenGL fragment, OpenGL ES fragment)"));
  await page.keyboard.press('Escape');
  // Fixed: the underline goes.
  await page.locator('#editor-host .view-line', { hasText: 'missing' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.type('void main() { color = vec4(0.5); }');
  await t.eventually('fixed, not underlined any more', squiggles, (count) => count === 0, 15000);
  await page.keyboard.press(`${mod}+s`);
});
