import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLocalApi } from '../server/local-api.mjs';

async function fixture(t, productMode = 'local') {
  const dataDir = await mkdtemp(join(tmpdir(), 'frondose-cli-settings-'));
  const api = createLocalApi({ productMode, dataDir, integrationOptions: { env: {} }, localDiscovery: async () => [] });
  const server = createServer((req, res) => api.middleware(req, res));
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    api.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  return async (path, { method = 'GET', body, headers } = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers },
      ...(body && { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
}

const cli = { 'X-Frondose-Client': 'app-cli-v1' };
const update = (request, body, headers = cli) => request('cli-settings', { method: 'PATCH', body, headers });
const valueFor = (catalog, key) => catalog.settings.find(record => record.key === key)?.value;

test('local CLI settings share desktop persistence without exposing arbitrary, sensitive, or unknown preferences', async t => {
  const request = await fixture(t);
  assert.equal((await request('health')).body.appCliSettings, 1);
  assert.equal((await request('settings', { method: 'PATCH', body: { personalization: { instructions: 'Synthetic private instruction' } } })).status, 200);
  const catalog = (await request('cli-settings')).body;
  assert.match(catalog.revision, /^[0-9a-f]{64}$/);
  assert.deepEqual(catalog.settings.map(row => row.key), [
    'appearance.theme', 'appearance.density', 'appearance.reduceMotion', 'appearance.textSize',
    'appearance.underlineLinks', 'appearance.workspaceTabSize', 'appearance.workspaceTabCloseButtons',
    'preferences.weekStart', 'codeReview.wrap',
  ]);
  assert.equal(valueFor(catalog, 'appearance.theme'), 'dark');
  assert.equal(valueFor(catalog, 'appearance.workspaceTabCloseButtons'), 'always');
  assert.equal(valueFor(catalog, 'preferences.weekStart'), 'monday');
  assert.equal(valueFor(catalog, 'codeReview.wrap'), true);
  assert.doesNotMatch(JSON.stringify(catalog), /Synthetic|privacy|agentDefaults|personalization/);
  const updated = await update(request, { key: 'appearance.theme', value: 'light', expected_revision: catalog.revision });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.body.revision, catalog.revision);
  assert.equal(valueFor(updated.body, 'appearance.theme'), 'light');
  assert.equal((await request('cli-sync')).body.revision, 1);
  const desktop = (await request('events')).body.bootstrap.settings;
  assert.equal(desktop.appearance.theme, 'light');
  assert.equal(desktop.personalization.instructions, 'Synthetic private instruction');
  assert.deepEqual(desktop.privacy, { localOnly: true, analytics: false, crashReports: false });
  assert.equal((await request('settings', { method: 'PATCH', body: { appearance: { theme: 'system' } } })).status, 200);
  const unsafe = await update(request, { key: 'appearance.theme', value: 'dark', expected_revision: updated.body.revision });
  assert.equal(unsafe.status, 409);
  assert.equal(unsafe.body.error.code, 'stale_settings');
  assert.equal(valueFor((await request('cli-settings')).body, 'appearance.theme'), 'system');
  assert.equal((await request('cli-sync')).body.revision, 1);
});

test('CLI settings require strict inputs and one of two concurrent writers loses a stale race', async t => {
  const request = await fixture(t);
  const revision = (await request('cli-settings')).body.revision;
  const expected_revision = revision;
  for (const payload of [
    { key: 'appearance.theme', value: 'blue', expected_revision },
    { key: 'appearance.reduceMotion', value: 'true', expected_revision },
    { key: 'appearance.reduceMotion', value: 1, expected_revision },
    { key: 'appearance.reduceMotion', value: false },
    { key: 'personalization.instructions', value: 'no', expected_revision },
    { key: 'privacy.analytics', value: true, expected_revision },
    { key: '__proto__', value: true, expected_revision },
    { key: 'appearance.theme', value: 'dark', expected_revision, extra: 1 },
    { key: 'appearance.theme', value: 'dark', expected_revision: 'empty' },
  ]) {
    const refused = await update(request, payload);
    assert.equal(refused.status, 400, JSON.stringify(payload));
    assert.equal(refused.body.error.code, 'validation_error');
  }
  const refusedOrigin = await update(request, { key: 'appearance.reduceMotion', value: true, expected_revision },
    { ...cli, Origin: 'https://untrusted.invalid' });
  assert.equal(refusedOrigin.status, 403);
  assert.equal((await request('cli-settings')).body.revision, revision);
  const results = await Promise.all([
    update(request, { key: 'appearance.reduceMotion', value: true, expected_revision }),
    update(request, { key: 'appearance.theme', value: 'light', expected_revision }),
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  assert.equal(results.find(result => result.status === 409).body.error.code, 'stale_settings');
  assert.equal((await request('cli-sync')).body.revision, 1);
  const finalCatalog = (await request('cli-settings')).body;
  assert.deepEqual(finalCatalog, results.find(result => result.status === 200).body);
  const prepare = await request('desktop-updates/prepare', { method: 'POST', body: {} });
  assert.equal(prepare.body.result.allowed, true);
  const blocked = await update(request, { key: 'appearance.theme', value: 'dark', expected_revision: finalCatalog.revision });
  assert.equal(blocked.status, 423);
  assert.equal(blocked.body.error.code, 'desktop_update_busy');
  assert.equal((await request('cli-settings')).body.revision, finalCatalog.revision);
});

test('compatible hosts neither advertise nor expose CLI settings', async t => {
  const request = await fixture(t, 'compatible');
  assert.equal((await request('health')).body.appCliSettings, undefined);
  assert.equal((await request('cli-settings', { headers: cli })).status, 404);
});
