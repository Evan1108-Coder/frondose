// Actual Mac bundle swap and LaunchServices reopen. Use only disposable builds.
// PLAYWRIGHT_MODULE may name the absolute path to an existing Playwright install.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const { stageLocalUpdate } = require('../desktop/local-update.cjs');
const { _electron } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const [oldSource, nextSource] = await Promise.all(process.argv.slice(2).map(path => realpath(path)));
assert.ok(process.platform === 'darwin' && oldSource && nextSource && oldSource !== nextSource);
for (const source of [oldSource, nextSource]) assert.match(source, /^\/private\/tmp\/.+\/Frondose\.app$/);
const temp = await mkdtemp('/private/tmp/frondose-in-app-qa-');
const target = join(temp, 'Frondose.app'), profile = join(temp, 'profile');
await mkdir(profile, { mode: 0o700 });
await run('/usr/bin/ditto', [oldSource, target]);
const reserve = createServer();
reserve.listen(0, '127.0.0.1');
await once(reserve, 'listening');
const origin = `http://127.0.0.1:${reserve.address().port}`;
await new Promise(resolve => reserve.close(resolve));
const binary = join(target, 'Contents/MacOS/Frondose');
const version = async () => (await run('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', join(target, 'Contents/Info.plist')])).stdout.trim();
async function eventually(fn, timeout = 40_000) {
  for (const until = Date.now() + timeout; Date.now() < until; await delay(200)) {
    const result = await fn().catch(() => null);
    if (result) return result;
  }
  throw Error('Timed out waiting for the updated app.');
}
const firstVersion = await version();
const environment = {
  PATH: '/usr/bin:/bin', TMPDIR: temp, FRONDOSE_DESKTOP_URL: origin,
  FRONDOSE_DESKTOP_USER_DATA: profile, FRONDOSE_DESKTOP_NO_ACCOUNT_READS: '1',
};
let child;
try {
  const electron = await _electron.launch({ executablePath: binary, env: environment, timeout: 45_000 });
  child = electron.process();
  const page = await electron.firstWindow();
  await page.waitForURL(url => url.origin === origin, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.frondoseDesktop?.updates));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const request = async (route, data) => {
    const result = await fetch(origin + '/api/' + route, { ...(data && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }), signal: AbortSignal.timeout(2500) });
    assert.ok(result.ok, `${route}: ${result.status}`);
    return result.json();
  };
  // app.opened is recorded only after BrowserWindow.loadURL resolves.
  // The API and process can both be live while the renderer is still starting.
  const opened = async () => (await request('support-logs')).result.rows.filter(
    row => row.label === 'Desktop app opened' && row.status === 'completed'
  ).length;
  await eventually(async () => await opened() === 1);
  const { workspace } = await request('workspaces', { name: 'Disposable updater QA' });
  const { task } = await request('tasks', { workspace_id: workspace.id, title: 'Retain this route after updating' });
  const second = (await request('workspaces', { name: 'Product QA 二' })).workspace;
  const other = (await request('tasks', { workspace_id: second.id, title: 'Preserve a second workspace — release notes' })).task;
  await page.addInitScript(id => {
    localStorage.setItem('frondose.first-run-survey.v1', JSON.stringify({ state: 'skipped' }));
    localStorage.setItem(`frondose.workspace-onboarding.v1:${id}`, JSON.stringify({ completed: true, skipped: true }));
    localStorage.setItem('frondose.workspace-tips.v1', JSON.stringify({ enabled: false, tourSeen: true }));
  }, workspace.id);
  await page.goto(origin + '/#/workspace', { waitUntil: 'domcontentloaded' });
  await page.reload();
  await page.waitForFunction(() => Boolean(document.querySelector('.rumbo-app')));
  const popup = page.getByRole('complementary', { name: 'App update available' });
  assert.equal(await popup.count(), 0);
  const nextVersion = await stageLocalUpdate({ source: nextSource, userData: profile });
  const legacy = firstVersion === '0.1.23';
  const button = popup.getByRole('button', { name: legacy ? 'Update' : 'Update and restart', exact: true });
  await button.waitFor({ timeout: 25_000 });
  await popup.screenshot({ path: join(temp, 'automatic-update-popup.png') });
  await page.goto(origin + '/#/settings/app-updates');
  const settings = page.locator('.native-update-settings');
  const install = legacy ? button : settings.getByRole('button', { name: 'Update and restart', exact: true });
  await settings.waitFor();
  await install.waitFor({ timeout: 12_000 });
  assert.equal(await settings.getByRole('button', { name: /Download update|Open installer downloads/ }).count(), 0);
  await settings.screenshot({ path: join(temp, 'in-app-settings.png') });
  // Drive the real renderer safety listener with a synthetic open editor.
  await page.evaluate(() => {
    const dialog = document.createElement('div');
    dialog.id = 'update-qa-draft';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', 'Unfinished QA form');
    document.body.append(dialog);
  });
  await install.click();
  await page.getByText('Unfinished QA form', { exact: true }).waitFor();
  assert.equal(await version(), firstVersion);
  await page.evaluate(() => document.getElementById('update-qa-draft').remove());
  assert.deepEqual(errors, []);
  const exited = once(child, 'exit');
  await page.getByRole('button', { name: 'Try again' }).click();
  await Promise.race([exited, delay(80_000, null, { ref: false }).then(() => { throw Error('The previous app failed to quit.'); })]);
  await eventually(async () => await version() === nextVersion);
  await eventually(async () => await opened() === 2);
  await eventually(async () => {
    const { tasks } = await request('tasks?workspace_id=' + workspace.id);
    const additional = await request('tasks?workspace_id=' + second.id);
    return tasks.some(row => row.id === task.id && row.title === task.title)
      && additional.tasks.some(row => row.id === other.id && row.title === other.title);
  });
  const { stdout } = await run('/bin/ps', ['-ax', '-o', 'pid=,comm=']);
  const pid = stdout.split('\n').map(line => /^\s*(\d+)\s+(.+)$/.exec(line)).find(m => m?.[2] === binary)?.[1];
  assert.ok(pid && Number(pid) !== child.pid, 'Expected a new process at the same path.');
  // Inspect only window metadata. Never capture the owner's screen.
  await run('/usr/bin/swift', ['-e', `
    import CoreGraphics
    import Foundation
    for _ in 0..<50 {
      let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], 0) as? [[String:Any]] ?? []
      if windows.contains(where: { w in
        guard w["kCGWindowOwnerPID"] as? Int == ${pid}, w["kCGWindowLayer"] as? Int == 0,
              let b = w["kCGWindowBounds"] as? [String:Double] else { return false }
        return (b["Width"] ?? 0) >= 760 && (b["Height"] ?? 0) >= 520
      }) { exit(0) }
      Thread.sleep(forTimeInterval: 0.2)
    }
    exit(1)
  `], {timeout: 60000});
  assert.equal(await opened(), 2);
  console.log('Verified two completed page loads and an on-screen replacement window.');
  console.log(`MAC_IN_APP_QA_OK ${process.arch}: ${firstVersion} → ${nextVersion}; automatic popup, blocked by test dialog, reopened in place, retained tasks in two workspaces.`);
  console.log(join(temp, 'automatic-update-popup.png'));
} finally {
  if (child?.exitCode == null && child?.signalCode == null) child?.kill('SIGTERM');
  // Close only processes launched from this uniquely created disposable copy.
  const { stdout } = await run('/bin/ps', ['-ax', '-o', 'pid=,comm=']);
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line);
    if (match?.[2] === binary) { try { process.kill(Number(match[1]), 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
  }
}
