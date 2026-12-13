// eslint-disable-next-line import/no-unresolved
import * as monaco from 'monaco-editor/editor/editor.api';
import { engineShaderNames } from './shader-variants';

// GLSL, which Monaco has no grammar for: Glist Engine's shaders, and any other.
// Keywords are named as Monaco's C++ grammar names them (keyword.if,
// keyword.float), so a theme colors both alike; the names Glist Engine's
// shader preprocessor defines (VERTEX, GLES, GLIST_MAX_LIGHTS) as macros.

export const glslExtensions = ['glsl', 'vert', 'frag', 'geom', 'comp', 'tesc', 'tese', 'vs', 'fs', 'gs', 'vsh', 'fsh', 'gsh'];

const control = ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'discard'];
const scalarTypes = ['void', 'bool', 'int', 'uint', 'float', 'double'];
const constants = ['true', 'false'];
const qualifiers = [
  'const', 'uniform', 'buffer', 'shared', 'attribute', 'varying', 'in', 'out', 'inout', 'layout', 'centroid', 'flat', 'smooth',
  'noperspective', 'patch', 'sample', 'invariant', 'precise', 'coherent', 'volatile', 'restrict', 'readonly', 'writeonly',
  'subroutine', 'highp', 'mediump', 'lowp', 'precision', 'struct',
];

const vectorTypes = ['', 'b', 'i', 'u', 'd'].flatMap((prefix) => [2, 3, 4].map((size) => `${prefix}vec${size}`));
const matrixTypes = ['', 'd'].flatMap((prefix) => [2, 3, 4].flatMap((columns) => [
  `${prefix}mat${columns}`, ...[2, 3, 4].map((rows) => `${prefix}mat${columns}x${rows}`),
]));
const samplerShapes = ['1D', '2D', '3D', 'Cube', '2DRect', '1DArray', '2DArray', 'CubeArray', 'Buffer', '2DMS', '2DMSArray'];
const opaqueTypes = ['', 'i', 'u'].flatMap((prefix) => samplerShapes.flatMap((shape) => [`${prefix}sampler${shape}`, `${prefix}image${shape}`]))
  .concat(['sampler1DShadow', 'sampler2DShadow', 'samplerCubeShadow', 'sampler2DRectShadow', 'sampler1DArrayShadow',
    'sampler2DArrayShadow', 'samplerCubeArrayShadow', 'samplerExternalOES', 'atomic_uint', 'sampler', 'samplerShadow']);
const types = [...vectorTypes, ...matrixTypes, ...opaqueTypes];

const functions = [
  'radians', 'degrees', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'pow', 'exp', 'log', 'exp2', 'log2', 'sqrt', 'inversesqrt', 'abs', 'sign', 'floor', 'trunc', 'round', 'roundEven', 'ceil',
  'fract', 'mod', 'modf', 'min', 'max', 'clamp', 'mix', 'step', 'smoothstep', 'isnan', 'isinf', 'floatBitsToInt',
  'floatBitsToUint', 'intBitsToFloat', 'uintBitsToFloat', 'fma', 'frexp', 'ldexp', 'packUnorm2x16', 'packSnorm2x16',
  'packUnorm4x8', 'packSnorm4x8', 'unpackUnorm2x16', 'unpackSnorm2x16', 'unpackUnorm4x8', 'unpackSnorm4x8', 'packHalf2x16',
  'unpackHalf2x16', 'packDouble2x32', 'unpackDouble2x32', 'length', 'distance', 'dot', 'cross', 'normalize', 'faceforward',
  'reflect', 'refract', 'matrixCompMult', 'outerProduct', 'transpose', 'determinant', 'inverse', 'lessThan', 'lessThanEqual',
  'greaterThan', 'greaterThanEqual', 'equal', 'notEqual', 'any', 'all', 'not', 'uaddCarry', 'usubBorrow', 'umulExtended',
  'imulExtended', 'bitfieldExtract', 'bitfieldInsert', 'bitfieldReverse', 'bitCount', 'findLSB', 'findMSB', 'textureSize',
  'textureQueryLod', 'textureQueryLevels', 'textureSamples', 'texture', 'textureProj', 'textureLod', 'textureOffset',
  'texelFetch', 'texelFetchOffset', 'textureProjOffset', 'textureLodOffset', 'textureProjLod', 'textureProjLodOffset',
  'textureGrad', 'textureGradOffset', 'textureProjGrad', 'textureProjGradOffset', 'textureGather', 'textureGatherOffset',
  'textureGatherOffsets', 'texture2D', 'texture2DProj', 'texture2DLod', 'textureCube', 'textureCubeLod', 'texture3D',
  'shadow2D', 'atomicCounterIncrement', 'atomicCounterDecrement', 'atomicCounter', 'atomicAdd', 'atomicMin', 'atomicMax',
  'atomicAnd', 'atomicOr', 'atomicXor', 'atomicExchange', 'atomicCompSwap', 'imageSize', 'imageSamples', 'imageLoad',
  'imageStore', 'imageAtomicAdd', 'imageAtomicMin', 'imageAtomicMax', 'imageAtomicAnd', 'imageAtomicOr', 'imageAtomicXor',
  'imageAtomicExchange', 'imageAtomicCompSwap', 'dFdx', 'dFdy', 'dFdxFine', 'dFdyFine', 'dFdxCoarse', 'dFdyCoarse', 'fwidth',
  'fwidthFine', 'fwidthCoarse', 'interpolateAtCentroid', 'interpolateAtSample', 'interpolateAtOffset', 'EmitVertex',
  'EndPrimitive', 'EmitStreamVertex', 'EndStreamPrimitive', 'barrier', 'memoryBarrier', 'memoryBarrierAtomicCounter',
  'memoryBarrierBuffer', 'memoryBarrierShared', 'memoryBarrierImage', 'groupMemoryBarrier', 'subpassLoad',
];

const variables = [
  'gl_Position', 'gl_PointSize', 'gl_ClipDistance', 'gl_CullDistance', 'gl_VertexID', 'gl_InstanceID', 'gl_VertexIndex',
  'gl_InstanceIndex', 'gl_DrawID', 'gl_BaseVertex', 'gl_BaseInstance', 'gl_FragCoord', 'gl_FrontFacing', 'gl_PointCoord',
  'gl_FragDepth', 'gl_SampleID', 'gl_SamplePosition', 'gl_SampleMask', 'gl_SampleMaskIn', 'gl_PrimitiveID', 'gl_Layer',
  'gl_ViewportIndex', 'gl_HelperInvocation', 'gl_FragColor', 'gl_FragData', 'gl_NumWorkGroups', 'gl_WorkGroupSize',
  'gl_WorkGroupID', 'gl_LocalInvocationID', 'gl_GlobalInvocationID', 'gl_LocalInvocationIndex', 'gl_InvocationID',
  'gl_PatchVerticesIn', 'gl_TessLevelOuter', 'gl_TessLevelInner', 'gl_TessCoord', 'gl_in', 'gl_out', 'gl_PerVertex',
];

const directives = ['version', 'if', 'ifdef', 'ifndef', 'else', 'elif', 'endif', 'define', 'undef', 'extension', 'pragma', 'line', 'error', 'include'];

export const registerGlslLanguage = (): void => {
  monaco.languages.register({ id: 'glsl', extensions: glslExtensions.map((extension) => `.${extension}`), aliases: ['GLSL'] });
  monaco.languages.setLanguageConfiguration('glsl', {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: [
      { open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' },
      { open: '/*', close: ' */', notIn: ['string'] },
    ],
    surroundingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' }],
    folding: { markers: { start: /^\s*#\s*if/, end: /^\s*#\s*endif/ } },
  });
  monaco.languages.setMonarchTokensProvider('glsl', {
    tokenPostfix: '.glsl',
    words: [...control, ...scalarTypes, ...constants],
    qualifiers,
    types,
    functions,
    variables,
    engine: engineShaderNames,
    tokenizer: {
      root: [
        // #if VERTEX and #define NAME: the name as a macro.
        [/^(\s*#\s*(?:if|ifdef|ifndef|elif|define|undef))(\s+)([A-Za-z_]\w*)/, ['keyword.directive', '', 'macro']],
        [/^\s*#\s*[a-z]+/, 'keyword.directive'],
        { include: '@whitespace' },
        [/[A-Za-z_]\w*/, {
          cases: {
            '@words': 'keyword.$0',
            '@qualifiers': 'keyword',
            '@types': 'type',
            '@functions': 'function',
            '@variables': 'variable.predefined',
            '@engine': 'macro',
            '~gl_\\w+': 'variable.predefined',
            '@default': 'identifier',
          },
        }],
        [/(\d+\.\d*|\.\d+)([eE][-+]?\d+)?(lf|LF|f|F)?/, 'number.float'],
        [/\d+[eE][-+]?\d+(lf|LF|f|F)?/, 'number.float'],
        [/0[xX][0-9a-fA-F]+[uU]?/, 'number.hex'],
        [/\d+[uU]?/, 'number'],
        [/[{}()[\]]/, '@brackets'],
        [/[;,.]/, 'delimiter'],
        [/[=><!~?:&|+\-*/^%]+/, 'delimiter'],
      ],
      whitespace: [
        [/[ \t\r\n]+/, ''],
        [/\/\*/, 'comment', '@comment'],
        [/\/\/.*$/, 'comment'],
      ],
      comment: [
        [/[^/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[/*]/, 'comment'],
      ],
    },
  });

  // Every built-in name, and the engine's, alongside the words Monaco suggests from the file itself.
  const { CompletionItemKind } = monaco.languages;
  const entries: Array<[string[], monaco.languages.CompletionItemKind]> = [
    [[...control, ...qualifiers, ...constants], CompletionItemKind.Keyword],
    [[...scalarTypes, ...types], CompletionItemKind.Class],
    [functions, CompletionItemKind.Function],
    [variables, CompletionItemKind.Variable],
    [engineShaderNames, CompletionItemKind.Constant],
  ];
  monaco.languages.registerCompletionItemProvider('glsl', {
    provideCompletionItems: (model, position) => {
      const line = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
      // After a # only the directives.
      if (/^\s*#\s*\w*$/.test(line)) {
        return { suggestions: directives.map((label) => ({ label, kind: CompletionItemKind.Keyword, insertText: label, range })) };
      }
      return {
        suggestions: entries.flatMap(([labels, kind]) => labels.map((label) => ({ label, kind, insertText: label, range }))),
      };
    },
  });
};
