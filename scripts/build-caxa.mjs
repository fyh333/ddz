#!/usr/bin/env node
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target =
  process.argv.find(arg => arg.startsWith('--target='))?.split('=')[1] ?? defaultTarget();
const isWindowsTarget = target.includes('windows');
if (isWindowsTarget && process.platform !== 'win32')
  throw new Error(
    'windows-x64 executable must be built on Windows. Use the Windows VM for pnpm build:exe:win.',
  );
if (target === 'macos-arm64' && process.platform !== 'darwin')
  throw new Error('macos-arm64 executable must be built on macOS.');
const exeName = isWindowsTarget ? 'ddz-windows-x64.exe' : 'ddz-macos-arm64';
const stage = resolve(root, 'build', `caxa-${target}`);
const release = resolve(root, 'release');
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

runPnpm(['build'], root);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
mkdirSync(release, { recursive: true });
cpSync(resolve(root, 'dist'), resolve(stage, 'dist'), { recursive: true });
writeFileSync(
  resolve(stage, 'package.json'),
  JSON.stringify(
    {
      name: packageJson.name,
      version: packageJson.version,
      type: packageJson.type,
      dependencies: packageJson.dependencies,
    },
    null,
    2,
  ),
);
writeFileSync(resolve(stage, '.npmrc'), 'node-linker=hoisted\n');
runPnpm(['install', '--prod', '--ignore-scripts'], stage);
const nodeBinDir = resolve(stage, 'node_modules', '.bin');
mkdirSync(nodeBinDir, { recursive: true });
const nodeTarget = resolve(nodeBinDir, isWindowsTarget ? 'node.exe' : 'node');
cpSync(resolveNodeRuntime(), nodeTarget);
chmodSync(nodeTarget, 0o755);

runPnpm(
  [
    'exec',
    'caxa',
    '--input',
    stage,
    '--output',
    resolve(release, exeName),
    '--no-dedupe',
    '--no-include-node',
    '--',
    '{{caxa}}/node_modules/.bin/node',
    '{{caxa}}/dist/index.js',
  ],
  root,
);

console.log(`Built ${resolve(release, exeName)}`);

function defaultTarget() {
  if (process.platform === 'win32') return 'windows-x64';
  return 'macos-arm64';
}

function resolveNodeRuntime() {
  if (process.env.CAXA_NODE_BIN) return resolve(process.env.CAXA_NODE_BIN);
  if (!isWindowsTarget) {
    const nvmNode = resolve(process.env.HOME ?? '', '.nvm/versions/node/v22.13.1/bin/node');
    if (existsSync(nvmNode)) return nvmNode;
  }
  return process.execPath;
}

function runPnpm(args, cwd) {
  if (process.env.npm_execpath) {
    execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, stdio: 'inherit' });
    return;
  }
  execFileSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}
