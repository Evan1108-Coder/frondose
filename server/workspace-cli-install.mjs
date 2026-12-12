import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { resolveRunnerExecutable } from './runner-process.mjs';
import { terminalDiscoveryEnvironment } from './terminal-install-discovery.mjs';
import { workspaceCliPackage } from './workspace-cli-package.mjs';

const packageName = 'frondose-workspace-cli';
const runFile = promisify(execFile);
const commonFlags = ['--global', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier'];
const versionPattern = /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/;
const envKeys = /^(path|pathext|home|userprofile|appdata|localappdata|systemroot|windir|temp|tmp|tmpdir|user|logname|npm_config_prefix)$/i;
const readOnly = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);

export function supportedWorkspaceCliNode(value) {
  const match = /^v(\d+)\.(\d+)\.\d+$/.exec(String(value).trim());
  return !!match && (Number(match[1]) >= 24 || Number(match[1]) === 22 && Number(match[2]) >= 17);
}

async function discoverRuntime() {
  const discovered = await terminalDiscoveryEnvironment();
  const env = Object.fromEntries(Object.entries(discovered).filter(([name]) => envKeys.test(name)));
  const node = await resolveRunnerExecutable(process.platform === 'win32' ? 'node.exe' : 'node', { env });
  if (!node) return null;
  const npm = await resolveRunnerExecutable('npm', { env });
  const resolvedNode = await realpath(node.path);
  const candidates = [dirname(node.path), dirname(resolvedNode)].flatMap(dir => [
    join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ]);
  if (npm && !['cmd','batch'].includes(npm.kind)) candidates.unshift(npm.path);
  for (const candidate of candidates) {
    let file, handle;
    try {
      file = await realpath(candidate);
      if (basename(file) !== 'npm-cli.js') continue;
      handle = await open(file, readOnly);
      if ((await handle.stat()).isFile()) return { node: resolvedNode, npm: file, env };
    } catch {} finally { await handle?.close().catch(() => {}); }
  }
  return null;
}

function npmRoot(stdout) {
  const value = String(stdout).trim();
  if (!isAbsolute(value) || /[\0\r\n]/.test(value) || value.length > 4096) throw Error('Could not resolve the local npm global package folder.');
  return resolve(value);
}

async function readSmallFile(filename, limit) {
  const handle = await open(filename, readOnly);
  try {
    const entry = await handle.stat();
    if (!entry.isFile() || entry.size > limit) throw Error('Invalid CLI file.');
    const data = Buffer.alloc(limit + 1);
    const {bytesRead} = await handle.read(data, 0, data.length);
    if (bytesRead > limit) throw Error('Oversized CLI file.');
    return data.subarray(0, bytesRead);
  } finally { await handle.close(); }
}

async function installedPackage(root) {
  const directory = join(root, packageName);
  try {
    const value = JSON.parse(await readSmallFile(join(directory, 'package.json'), 8192));
    if (value.name !== packageName || !versionPattern.test(value.version || '') || value.bin?.frondose !== 'frondose.mjs') return null;
    const executable = join(directory, 'frondose.mjs');
    const resolvedExecutable = await realpath(executable);
    // Confirm that npm actually linked the command, not just package files.
    const launcher = process.platform === 'win32'
      ? join(dirname(root), 'frondose.cmd')
      : join(dirname(dirname(root)), 'bin', 'frondose');
    if (process.platform === 'win32') {
      const shim = String(await readSmallFile(launcher, 8192)).replaceAll('\\', '/');
      if (!shim.includes('/node_modules/' + packageName + '/frondose.mjs')) return null;
    } else if (await realpath(launcher) !== resolvedExecutable) return null;
    return { version: value.version, executable };
  } catch { return null; }
}

export function createWorkspaceCliInstaller({ detect = discoverRuntime, run = runFile } = {}) {
  let checking;
  let installing;
  async function runtime() {
    return detect().catch(() => null);
  }
  const exec = (tool, args, cwd = tmpdir()) => run(tool.node, args, { cwd, env: tool.env, windowsHide: true, shell: false, timeout: 15000, maxBuffer: 64 * 1024 });
  const getRoot = async tool => npmRoot((await exec(tool, [tool.npm, 'root', ...commonFlags])).stdout);
  const status = () => checking ??= (async () => {
    const tool = await runtime();
    if (!tool) return { state: 'unavailable', reason: 'Install supported Node and npm to install the Frondose CLI from the app.' };
    try {
      if (!supportedWorkspaceCliNode((await exec(tool, ['--version'])).stdout)) return {
        state: 'unavailable', reason: 'Frondose CLI requires Node 22.17+ (22.x) or Node 24+.',
      };
      const installed = await installedPackage(await getRoot(tool));
      return installed ? { state: 'installed', version: installed.version } : { state: 'not-installed' };
    } catch { return { state: 'unavailable', reason: 'Frondose could not check your global npm folder. You can install the package manually.' }; }
  })().finally(() => { checking = null; });
  const install = () => installing ??= (async () => {
    const tool = await runtime();
    if (!tool) throw Error('Install a supported version of Node and npm first.');
    const {stdout} = await exec(tool, ['--version']);
    if (!supportedWorkspaceCliNode(stdout)) throw Error('Frondose CLI requires Node 22.17+ (22.x) or Node 24+.');
    const root = await getRoot(tool);
    const existing = await installedPackage(root);
    if (existing) return { state: 'installed', version: existing.version };
    const stage = await mkdtemp(join(tmpdir(), 'frondose-cli-setup-'));
    try {
      const archive = join(stage, 'frondose-cli.tgz');
      await writeFile(archive, workspaceCliPackage(), { flag: 'wx', mode: 0o600 });
      try { await exec(tool, [tool.npm, 'install', ...commonFlags, archive], stage); }
      catch { throw Error('npm could not install Frondose CLI. Check global npm folder permissions or use the manual install in Docs. No administrator access is needed with a user-owned npm folder.'); }
      const installed = await installedPackage(root);
      if (!installed) throw Error('npm finished, but Frondose could not verify the command. Use the manual install in Docs.');
      const source = await readSmallFile(installed.executable, 1024 * 1024);
      const bundled = await readSmallFile(new URL('../scripts/frondose.mjs', import.meta.url), 1024 * 1024);
      if (!source.equals(bundled)) throw Error('The installed command did not match this Frondose build.');
      const check = await exec(tool, [installed.executable, 'help'], stage);
      if (!/frondose/i.test(check.stdout)) throw Error('Frondose CLI could not start after installation.');
      return { state: 'installed', version: installed.version };
    } finally { await rm(stage, { recursive: true, force: true }).catch(() => {}); }
  })().finally(() => { installing = null; });
  return { status, install };
}
