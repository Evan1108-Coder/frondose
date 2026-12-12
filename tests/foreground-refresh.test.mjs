import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startForegroundRefresh } from '../src/lib/foreground-refresh.js';
import { repositoryConnectionKey } from '../src/lib/tab-apps.js';

test('focus and online events coalesce; hiding stops reads and returning checks immediately', async () => {
  const win = new EventTarget(), doc = new EventTarget();
  doc.hidden = false;
  const reads = [], timers = new Set();
  const poll = startForegroundRefresh({
    windowTarget: win, documentTarget: doc, delayMs: 5000,
    setTimer: fn => { timers.add(fn); return fn; }, clearTimer: fn => timers.delete(fn),
    read: signal => new Promise(resolve => reads.push({ signal, resolve })),
  });
  win.dispatchEvent(new Event('focus'));
  win.dispatchEvent(new Event('online'));
  assert.equal(reads.length, 1);
  doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(reads[0].signal.aborted, true);
  assert.equal(timers.size, 0);
  win.dispatchEvent(new Event('focus'));
  assert.equal(reads.length, 1);
  doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange'));
  reads[0].resolve();
  await Promise.resolve();
  assert.equal(reads.length, 2);
  reads[1].resolve();
  await Promise.resolve();
  assert.equal(timers.size, 1);
  poll.stop();
  assert.equal(timers.size, 0);
  win.dispatchEvent(new Event('focus'));
  assert.equal(reads.length, 2);
});

test('a manual refresh queues exactly one follow-up while a read is in flight', async () => {
  const work = [];
  const poll = startForegroundRefresh({
    read: () => new Promise(resolve => work.push(resolve)), delayMs: 5000,
  });
  await poll.refresh({ afterCurrent: true });
  await poll.refresh({ afterCurrent: true });
  assert.equal(work.length, 1);
  work[0](); await Promise.resolve();
  assert.equal(work.length, 2);
  poll.stop(); work[1](); await Promise.resolve();
  assert.equal(work.length, 2);
});

test('live reads are consent-scoped to the exact workspace, directory and GitHub connection', () => {
  const repo = { connected: true, workspaceId: 'ws1', bindingVersion: 'root1', github: { slug: 'a/b' }, connectionVersion: 'grant1', head: 'one' };
  const key = repositoryConnectionKey(repo);
  assert.ok(key);
  assert.equal(repositoryConnectionKey({ ...repo, head: 'two' }), key);
  assert.equal(repositoryConnectionKey({ ...repo, connected: false }), null);
  for (const patch of [{ workspaceId: 'ws2' }, { bindingVersion: 'root2' }, { github: { slug: 'a/c' } }, { connectionVersion: 'grant2' }]) {
    assert.notEqual(repositoryConnectionKey({ ...repo, ...patch }), key);
  }
});
