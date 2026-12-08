import test from 'node:test';
import assert from 'node:assert/strict';
import api from '../desktop/public-update-notice.cjs';

const { publicManifestUrl, intervalMs, selectInstaller, createPublicUpdateNotice } = api;
const installer = (version, arch) => ({ url: `https://frondose.com/downloads/frondose-${version}/Frondose-${version}-mac-${arch}.dmg`, sha256: 'a'.repeat(64) });
const manifest = (version = '0.1.20') => ({ schemaVersion: 1, channel: 'stable', version, installers: { darwin: { x64: installer(version, 'x64'), arm64: installer(version, 'arm64') } } });
const json = value => Response.json(value);

test('public notices match the exact Mac architecture and only offer a newer stable version', () => {
  for (const arch of ['x64', 'arm64']) {
    assert.deepEqual(selectInstaller(manifest(), '0.1.19', arch), { version: '0.1.20', url: installer('0.1.20', arch).url });
    for (const version of ['0.1.19', '0.1.18']) assert.equal(selectInstaller(manifest(version), '0.1.19', arch), null);
  }
  assert.equal(selectInstaller(manifest(), '0.1.19', 'ia32'), null);
  assert.throws(() => selectInstaller(manifest('0.1.20-beta.1'), '0.1.19', 'arm64'));
  const intelOnly = manifest(); delete intelOnly.installers.darwin.arm64;
  assert.equal(selectInstaller(intelOnly, '0.1.19', 'arm64'), null);
});

test('reject external origins, lookalike name/architecture, URL extras and missing hashes', () => {
  for (const url of ['https://example.org/frondose.dmg', installer('0.1.20', 'x64').url, `${installer('0.1.20', 'arm64').url}?x=1`, `${installer('0.1.20', 'arm64').url}#x`]) {
    const data = manifest(); data.installers.darwin.arm64.url = url;
    assert.throws(() => selectInstaller(data, '0.1.19', 'arm64'));
  }
  const data = manifest(); delete data.installers.darwin.arm64.sha256;
  assert.throws(() => selectInstaller(data, '0.1.19', 'arm64'));
});

test('checks deduplicate, avoid cookies and redirects, and refresh after the interval or manual check', async () => {
  let calls = 0, time = 10, data = manifest(), stored;
  const options = {
    installed: '0.1.19', arch: 'x64', now: () => time, load: async () => stored, save: async receipt => { stored = receipt; }, onChange() {},
    fetcher: async (url, init) => {
      calls++;
      assert.equal(url, publicManifestUrl);
      assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
      assert.deepEqual(init.headers, { accept: 'application/json' }); assert.equal(init.body, undefined);
      return json(data);
    },
  };
  let notices = createPublicUpdateNotice(options);
  await notices.init();
  await Promise.all([notices.check(), notices.check()]);
  assert.equal(calls, 1);
  assert.throws(() => notices.download('0.1.21'), /offer changed/);
  assert.equal(notices.download('0.1.20'), installer('0.1.20', 'x64').url);
  time += intervalMs - 1;
  await notices.check({ ifStale: true }); assert.equal(calls, 1);
  time++;
  await notices.check({ ifStale: true }); assert.equal(calls, 2);
  await notices.dismiss('0.1.20');
  assert.equal(notices.snapshot().dismissed, true);
  notices.close();
  notices = createPublicUpdateNotice(options);
  await notices.init(); await notices.check();
  assert.equal(notices.snapshot().dismissed, true);
  data = manifest('0.1.21');
  await notices.check(); assert.equal(calls, 4);
  assert.equal(notices.snapshot().dismissed, false);
  assert.equal(notices.snapshot().version, '0.1.21');
});

test('offline, malformed, HTML and oversized responses do not create an offer', async () => {
  for (const fetcher of [async () => { throw Error('offline'); }, async () => new Response('<html/>'), async () => new Response('{', { headers: { 'Content-Type': 'application/json' } }), async () => json({ ...manifest(), oversized: 'x'.repeat(20000) })]) {
    const notices = createPublicUpdateNotice({ installed: '0.1.19', arch: 'arm64', load: async () => null, save: async () => {}, onChange() {}, fetcher });
    await notices.check();
    assert.equal(notices.snapshot().phase, 'unreachable');
    assert.equal(notices.snapshot().version, null);
    assert.throws(() => notices.download('0.1.20'), /offer changed/);
  }
});
