import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseGlslang, shaderVariants, type ShaderProblem, type ShaderStage, type ShaderVariant } from './shader-variants';

// A shader checked with glslangValidator, from the Vulkan SDK or a package
// manager, as every way Glist Engine compiles it (shader-variants.ts). Without
// glslangValidator nothing is checked, and the editor only colors the file.

const program = process.platform === 'win32' ? 'glslangValidator.exe' : 'glslangValidator';

// On the PATH builds get, then in the Vulkan SDK the VULKAN_SDK variable names.
export const findGlslang = (environment: NodeJS.ProcessEnv): string | null => {
  const searchPath = environment.PATH ?? environment.Path ?? '';
  const sdk = environment.VULKAN_SDK;
  const folders = [...searchPath.split(path.delimiter), ...(sdk ? [path.join(sdk, 'bin'), path.join(sdk, 'Bin')] : [])].filter(Boolean);
  return folders.map((folder) => path.join(folder, program)).find((candidate) => existsSync(candidate)) ?? null;
};

const dialects: Record<ShaderVariant['dialect'], string> = {
  GLCORE: 'OpenGL', GLES: 'OpenGL ES', VULKAN: 'Vulkan', VULKAN2D: 'Vulkan 2D', VULKAN3D: 'Vulkan 3D',
};
const stages: Record<ShaderStage, string> = {
  vert: 'vertex', frag: 'fragment', geom: 'geometry', comp: 'compute', tesc: 'tessellation control', tese: 'tessellation evaluation',
};
export const variantName = (variant: ShaderVariant): string => `${dialects[variant.dialect]} ${stages[variant.stage]}`;

// What glslangValidator printed, whatever its exit code, which is not 0 for a shader with mistakes.
const run = (file: string, args: string[], environment: NodeJS.ProcessEnv): Promise<string> => new Promise((resolve) => {
  execFile(file, args, { env: environment, timeout: 10000, windowsHide: true, maxBuffer: 1024 * 1024 }, (_error, stdout, stderr) => {
    resolve(`${stdout ?? ''}\n${stderr ?? ''}`);
  });
});

const checkVariant = async (
  glslang: string, folder: string, index: number, variant: ShaderVariant, environment: NodeJS.ProcessEnv,
): Promise<ShaderProblem[]> => {
  const file = path.join(folder, `${index}.${variant.stage}`);
  await fs.writeFile(file, variant.source, 'utf8');
  const args = ['-S', variant.stage];
  // Desktop OpenGL takes a shader without #version as 1.10, as drivers do.
  if (variant.dialect === 'GLCORE') args.push('-d');
  if (variant.vulkan) args.push('-V', '--target-env', 'vulkan1.2', '-o', path.join(folder, `${index}.spv`));
  if (variant.version) args.push('--glsl-version', variant.version);
  if (variant.define) args.push(`-D${variant.define}=1`);
  args.push(file);
  const output = await run(glslang, ['--error-column', ...args], environment);
  // A glslangValidator from before --error-column says lines only.
  if (/error-column/.test(output) && parseGlslang(output).length === 0) return parseGlslang(await run(glslang, args, environment));
  return parseGlslang(output);
};

export interface ShaderCheck {
  // Whether glslangValidator was there to check with, and the stage could be told.
  checked: boolean;
  problems: ShaderProblem[];
}

// Each problem once, said of every way of compiling that has it when not all do.
export const checkShader = async (filePath: string, text: string, environment: NodeJS.ProcessEnv): Promise<ShaderCheck> => {
  const glslang = findGlslang(environment);
  const variants = shaderVariants(filePath, text);
  if (!glslang || variants.length === 0) return { checked: false, problems: [] };
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'glist-shader-'));
  try {
    const found = await Promise.all(variants.map((variant, index) => checkVariant(glslang, folder, index, variant, environment)));
    const lineCount = text.split('\n').length;
    const merged = new Map<string, { problem: ShaderProblem; variants: string[] }>();
    found.forEach((problems, index) => problems.forEach((problem) => {
      const { versionLine } = variants[index];
      const line = Math.min(Math.max(problem.line === 1 && versionLine ? versionLine : problem.line, 1), lineCount);
      const key = `${line}:${problem.column}:${problem.severity}:${problem.message}`;
      const entry = merged.get(key) ?? { problem: { ...problem, line }, variants: [] };
      entry.variants.push(variantName(variants[index]));
      merged.set(key, entry);
    }));
    const problems = [...merged.values()].map(({ problem, variants: names }) => ({
      ...problem,
      message: names.length === variants.length ? problem.message : `${problem.message} (${names.join(', ')})`,
    }));
    return { checked: true, problems: problems.sort((left, right) => left.line - right.line || left.column - right.column) };
  } finally {
    await fs.rm(folder, { recursive: true, force: true }).catch((): undefined => undefined);
  }
};
