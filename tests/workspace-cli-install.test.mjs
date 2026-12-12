import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createWorkspaceCliInstaller, supportedWorkspaceCliNode} from '../server/workspace-cli-install.mjs';

test('desktop installer enforces the same supported runtime floor as the CLI package', () => {
  for (const release of ['v22.17.0', 'v22.18.1', 'v24.0.0', 'v25.1.0']) assert.equal(supportedWorkspaceCliNode(release), true, release);
  for (const release of ['v20.18.0', 'v22.16.0', 'v23.4.0', 'v24.0.0-spoof', '24.0.0', '']) assert.equal(supportedWorkspaceCliNode(release), false, release);
});

test('missing runtime and failed installs never report a successful installation', async () => {
  const absent = createWorkspaceCliInstaller({ detect: async () => null });
  assert.equal((await absent.status()).state, 'unavailable');
  await assert.rejects(() => absent.install(), /Node and npm/);
  const stage = await mkdtemp(join(tmpdir(), 'frondose-cli-fixture-'));
  try {
    const processFlags = [];
    const installer = createWorkspaceCliInstaller({
      detect: async () => ({node: 'test-only-node', npm: 'test-only-npm', env: {}}),
      run: async (command, flags, options) => {
        assert.equal(command, 'test-only-node');
        assert.equal(options.shell, false);
        if (flags[0] === '--version') return {stdout:'v24.2.0'};
        processFlags.push(flags);
        if (flags[1] === 'root') return {stdout: stage};
        throw Error('fixture write failure');
      },
    });
    assert.deepEqual(await installer.status(), {state: 'not-installed'});
    await assert.rejects(() => installer.install(), /could not install/);
    assert.deepEqual(await installer.status(), {state: 'not-installed'});
    assert.equal(processFlags.filter(flags => flags[1] === 'install').length, 1);
    assert.ok(processFlags.every(flags => flags.includes('--offline') && flags.includes('--ignore-scripts')));
  } finally { await rm(stage, { recursive: true, force: true }); }
});
