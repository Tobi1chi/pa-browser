import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const expectedVersion = '2.0.3';
const relativePath = 'dist/src/browser/stealth.js';
const expectedSha256 = 'b1b12cc69eb91cb098c04caedea12dffbb0cb5a7420c4fac3f046318811dfb62';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function applyNoStealth(copyDirectory) {
  const directory = await realpath(copyDirectory);
  const scratch = await realpath(join(root, 'tmp'));
  if (!directory.startsWith(scratch + '/')) throw new Error('补丁仅允许安装副本');
  const version = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8')).version;
  if (version !== expectedVersion) throw new Error('OpenCLI 版本不符');
  const file = join(directory, relativePath);
  const original = await readFile(file, 'utf8');
  if (digest(original) !== expectedSha256) throw new Error('OpenCLI 模块原始 SHA-256 不符');
  const { parse } = createRequire(join(root, 'deps/opencli/package.json'))('acorn');
  const declarations = parse(original, { ecmaVersion: 'latest', sourceType: 'module' }).body
    .map((node) => node.declaration)
    .filter((node) => node?.type === 'FunctionDeclaration' && node.id?.name === 'generateStealthJs');
  if (declarations.length !== 1) throw new Error('无法唯一定位目标函数');
  const { start, end } = declarations[0].body;
  const patched = original.slice(0, start) + "{ return ''; }" + original.slice(end);
  await writeFile(file, patched);
  const readback = await readFile(file, 'utf8');
  const checked = /^export function generateStealthJs\(\) \{ return ''; \}$/m.test(readback);
  if (!checked || (await import(pathToFileURL(file).href)).generateStealthJs() !== '') throw new Error('补丁自检失败');
  return { version, file: relativePath, originalSha256: expectedSha256, patchedSha256: digest(readback), checked };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('用法: node apply-nostealth.mjs <OpenCLI 安装副本>');
  console.log(JSON.stringify(await applyNoStealth(process.argv[2])));
}
