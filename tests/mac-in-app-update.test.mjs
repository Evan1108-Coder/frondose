import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createUpdateDiscovery } = require('../desktop/update-discovery.cjs');
const { createDesktopUpdateService } = require('../desktop/update-service.cjs');
const { macFeedUrl, signedMacReleaseConfig, validateMacOffer, verifyMacUpdateLocation } = require('../desktop/mac-update-release.cjs');
const signedOptions = { feedUrl: 'https://frondose.com/updates/mac', macTeamId: 'ABC1234567', platform: 'darwin', arch: 'x64', args: ['--mac', '--x64'] };

test('signed Mac releases use separate feeds for Apple Silicon and Intel', () => {
  const config = signedMacReleaseConfig(signedOptions);
  assert.equal(config.publicMacNotices, false);
  assert.equal(macFeedUrl(config, 'x64'), 'https://frondose.com/updates/mac/x64/');
  assert.equal(macFeedUrl(config, 'arm64'), 'https://frondose.com/updates/mac/arm64/');
  assert.equal(macFeedUrl({ ...config, feedUrl: config.feedUrl + '/' }, 'arm64'), 'https://frondose.com/updates/mac/arm64/');
});
test('missing, manual-build, insecure, or mismatched Mac release inputs fail closed', async () => {
  assert.equal(signedMacReleaseConfig({}), null);
  for (const overrides of [{ feedUrl: undefined }, { macTeamId: '' }, { feedUrl: 'http://frondose.com/' }, { platform: 'linux' }, { arch: 'universal' }, { args: ['--dir'] }, { buildVersion: '0.1.24' }]) {
    assert.throws(() => signedMacReleaseConfig({ ...signedOptions, ...overrides }));
  }
  await assert.rejects(verifyMacUpdateLocation('/AppTranslocation/Frondose.app/Contents/MacOS/Frondose', signedOptions.macTeamId), /Applications/);
});
test('only the correct versioned ZIP in the architecture feed can be offered', () => {
  const digest = Buffer.alloc(64, 7).toString('base64');
  for (const arch of ['arm64', 'x64']) {
    const base = 'Frondose-1.1.0' + (arch === 'arm64' ? '-arm64' : '');
    const zip = { url: base + '-mac.zip', size: 100, sha512: digest };
    const dmg = { url: base + '.dmg', size: 101, sha512: digest };
    const info = { version: '1.1.0', files: [zip, dmg] };
    assert.equal(validateMacOffer(info, arch), info);
    assert.equal(validateMacOffer({ ...info, files: [zip] }, arch).files[0], zip);
    assert.throws(() => validateMacOffer(info, arch === 'arm64' ? 'x64' : 'arm64'));
    assert.throws(() => validateMacOffer({ ...info, version: '1.2.0' }, arch));
    for (const files of [[dmg], [zip, zip], null, [{ ...zip, size: -1 }], [{ ...zip, sha512: 'x' }],
      [{ ...zip, url: '../' + zip.url }], [zip, { ...zip, url: 'https://example.org/' + zip.url }]]) {
      assert.throws(() => validateMacOffer({ ...info, files }, arch));
    }
  }
});
test('start and periodic discovery offer an update without auto-installing it', async () => {
  const versions = [];
  let time = 0, remote = null, calls = 0, installs = 0;
  const service = createDesktopUpdateService({ version: '1.0.0', configured: true, now: () => time, adapter: {
    async check() { calls++; if (remote instanceof Error) throw remote; return remote; },
    async install() { installs++; },
  } });
  service.onState(state => { if (state.phase === 'available' && !state.dismissed) versions.push(state.release.version); });
  const discovery = createUpdateDiscovery({ service, now: () => time });
  await service.init();
  await discovery.check();
  remote = { version: '1.1.0', artifactIdentity: 'release-1' };
  await discovery.check();
  assert.equal(calls, 1);
  time += 900_000;
  await discovery.check();
  assert.deepEqual(versions, ['1.1.0']);
  remote = Error('unreachable');
  time += 900_000;
  await discovery.check();
  assert.equal(service.snapshot().phase, 'available');
  assert.equal(service.snapshot().release.version, '1.1.0');
  await service.choose('later', '1.1.0');
  remote = { version: '1.2.0', artifactIdentity: 'release-2' };
  await discovery.check({ manual: true });
  assert.deepEqual(versions, ['1.1.0', '1.2.0']);
  assert.equal(installs, 0);
  service.close();
});
test('background probes do not interrupt a queued install or a blocked update', async () => {
  let calls = 0, phase = 'blocked';
  const discovery = createUpdateDiscovery({ service: { snapshot: () => ({ phase }), check: async () => calls++ } });
  for (const value of ['blocked', 'scheduled', 'preparing', 'downloading', 'installing']) {
    phase = value;
    await discovery.check();
  }
  assert.equal(calls, 0);
});

test('clicking Update during a refresh waits for the same artifact to be confirmed', async () => {
  let unblock, calls = 0, installs = 0;
  const release = { version: '1.1.0', artifactIdentity: 'pinned' };
  const service = createDesktopUpdateService({ version: '1.0.0', configured: true,
    prepare: async () => ({ release: async () => {}, recheck: async () => {} }),
    adapter: {
      async check() { return ++calls === 2 ? new Promise(resolve => { unblock = resolve; }) : release; },
      async download() {},
      async install() { installs++; },
    },
  });
  await service.check();
  const refresh = service.check({ background: true });
  await Promise.resolve();
  const install = service.choose('now', release.version);
  assert.equal(installs, 0);
  unblock(release);
  await Promise.all([refresh, install]);
  assert.equal(installs, 1);
  service.close();
});
