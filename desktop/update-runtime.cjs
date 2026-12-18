'use strict';
const { randomUUID } = require('node:crypto');
const { createDesktopUpdateService, releaseConfiguration } = require('./update-service.cjs');
const { createUpdateStorage } = require('./update-storage.cjs');
const { createLocalAdapter } = require('./local-update.cjs');
const { blocked, cleanBlockers, leaseBlockers, rendererKinds } = require('./update-blockers.cjs');
const { createUpdateCleanup } = require('./update-cleanup.cjs');
const { createPublicUpdateNotice } = require('./public-update-notice.cjs');
const { macFeedUrl, verifyMacUpdateLocation } = require('./mac-update-release.cjs');
const { verificationKey } = require('./release-signature.cjs');
const { artifactFor, verifyCached, verifyWindowsPublisher } = require('./update-artifact.cjs');
const { createUpdateDiscovery } = require('./update-discovery.cjs');

// Only immutable, owner-provisioned packaging configuration selects a feed.
// No renderer URL, GH_TOKEN, Orca endpoint or caller-supplied executable is used.
async function createNativeUpdater({ app, origin, window: getWindow, browserHost: getBrowserHost, ownsServer = () => false, terminalTargets = () => [], powerMonitor, onPhase = () => {}, publicNotices = true, config = require('./release-config.json') }) {
  let configured = false, validConfig = true, reason = 'Automatic updates are not configured for this build.', settings, feedUrl;
  try { settings = releaseConfiguration(config); }
  catch { validConfig = false; settings = releaseConfiguration(); reason = 'The packaged release configuration is invalid. No update requests will be made.'; }
  let linuxKey, expected;
  if (app.isPackaged && settings.feedUrl && app.getVersion() !== '0.0.0') {
    feedUrl = settings.feedUrl;
    if (process.platform === 'darwin' && settings.macTeamId) {
      try {
        feedUrl = macFeedUrl(settings, process.arch);
        await verifyMacUpdateLocation(process.execPath, settings.macTeamId);
        configured = true;
      } catch { reason = 'In-app updates need a verified Frondose installation in a writable folder. Move Frondose to Applications and reopen it.'; }
    } else if (process.platform === 'win32' && process.arch === 'x64' && settings.windowsPublisherName && !process.env.PORTABLE_EXECUTABLE_FILE) {
      try { await verifyWindowsPublisher(process.execPath, settings.windowsPublisherName); configured = true; }
      catch { reason = 'Cannot verify the installed Windows publisher.'; }
    } else if (process.platform === 'linux' && process.arch === 'x64' && process.env.APPIMAGE) {
      try { linuxKey = verificationKey(config.linuxUpdatePublicKey); configured = true; }
      catch { reason = 'This AppImage has no authenticated release feed. Use a verified manual download.'; }
    }
    else reason = 'This build uses manual installation. A signed publisher build or supported AppImage is needed for automatic updates.';
  }
  let native, progressCallback, timer, safetyRequest = null, lastState, nativeInstallRequested = false;
  if (configured) {
    const { MacUpdater, NsisUpdater, AppImageUpdater } = require('electron-updater');
    const Type = process.platform === 'darwin' ? MacUpdater : process.platform === 'win32' ? NsisUpdater : AppImageUpdater;
    native = new Type({ provider: 'generic', url: feedUrl, useMultipleRangeRequest: false });
    native.requestHeaders = { 'x-user-staging-id': '' };
    native.disableDifferentialDownload = Boolean(linuxKey);
    native.logger = null;
    native.autoDownload = false;
    native.autoInstallOnAppQuit = false;
    native.allowDowngrade = false;
    native.allowPrerelease = false;
    native.disableWebInstaller = true;
    native.on('error', () => {}); // operation promises expose sanitized errors in the UI
    native.on('download-progress', info => progressCallback?.(info.percent));
  }
  const send = (channel, payload) => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(`frondose-desktop:${channel}`, payload); };
  async function rendererSafety() {
    const browser = getBrowserHost();
    const pages = browser?.updatePages?.() ?? (browser?.count() ? [{ kind: 'browser-page', count: browser.count() }] : []);
    const window = getWindow();
    if (!window || window.isDestroyed() || window.webContents.isLoading()) return [...pages, { kind: 'window-loading' }];
    if (safetyRequest) throw Error('An update safety check is already in progress.');
    return new Promise(resolve => {
      const nonce = randomUUID();
      const timeout = setTimeout(() => { safetyRequest = null; resolve([...pages, { kind: 'window-unresponsive' }]); }, 4000);
      safetyRequest = { nonce, finish(payload) {
        clearTimeout(timeout); safetyRequest = null;
        const items = cleanBlockers(payload.blockers, rendererKinds);
        resolve(payload.safe === true ? pages : [...pages, ...(items.length ? items : [{ kind: 'draft-check' }])]);
      } };
      send('update-safety', { nonce });
    });
  }
  async function request(action, body = {}) {
    const window = getWindow();
    if (!window || window.isDestroyed()) throw Error('The workspace window is unavailable.');
    const read = action === 'status';
    const response = await window.webContents.session.fetch(`${origin}/api/desktop-updates/${action}`, { method: read ? 'GET' : 'POST', credentials: 'include', headers: { 'content-type': 'application/json', origin }, ...(read ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5000) });
    const result = await response.json();
    if (!response.ok || !result.result) throw Error('The local server could not confirm update safety. Keep working, then restart it safely before installing.');
    return result.result;
  }
  async function prepare() {
    if (!ownsServer()) throw blocked([{ kind: 'separate-server' }]);
    const local = await rendererSafety();
    if (local.length) throw blocked([...local, ...leaseBlockers(await request('status').catch(() => ({})))]);
    const lease = await request('prepare');
    if (!lease.allowed) throw blocked(leaseBlockers(lease));
    let alive = true, failure = null, renewBusy = false;
    async function renew() {
      const result = await request('renew', { token: lease.token });
      if (!result.allowed) throw blocked(leaseBlockers(result));
    }
    const heartbeat = setInterval(async () => {
      if (!alive || renewBusy) return;
      renewBusy = true;
      try { await renew(); } catch (error) { failure = error; }
      finally { renewBusy = false; }
    }, 10000); heartbeat.unref?.();
    return {
      async recheck() { if (!alive || failure) throw failure || Error('The update safety check expired.'); const items = await rendererSafety(); if (items.length) throw blocked(items); await renew(); },
      async release() { if (!alive) return; alive = false; clearInterval(heartbeat); await request('release', { token: lease.token }).catch(() => {}); },
    };
  }
  // A signed-feed configuration never falls back to an owner-staged build.
  const local = validConfig && !settings.feedUrl ? await createLocalAdapter({ app, origin }) : null;
  configured ||= Boolean(local);
  const storage = createUpdateStorage(app.getPath('userData'));
  const service = createDesktopUpdateService({ configured, reason, version: app.getVersion(), ...storage, prepare, adapter: native ? {
    async check() {
      const result = await native.checkForUpdates();
      if (!result?.isUpdateAvailable) return null;
      expected = artifactFor(result.updateInfo, process.platform, process.arch, linuxKey);
      return result.updateInfo;
    },
    async download(callback) {
      if (nativeInstallRequested) throw Error('Reopen Frondose before retrying the installer.');
      progressCallback = callback;
      try {
        await native.downloadUpdate();
        const path = native.downloadedUpdateHelper?.file;
        if (!path || !expected) throw Error('No verified update is available.');
        await verifyCached(path, expected);
        if (process.platform === 'win32') await verifyWindowsPublisher(path, settings.windowsPublisherName);
        callback(100);
      } finally { progressCallback = null; }
    },
    install(recheck) {
      if (nativeInstallRequested) throw Error('Reopen Frondose before retrying the installer.');
      nativeInstallRequested = true;
      if (process.platform === 'darwin') {
        return require('./mac-update-handoff.cjs').handoff(require('electron').autoUpdater, recheck)
          .finally(() => native.closeServerIfExists());
      }
      return new Promise((_resolve, reject) => {
        const failed = () => reject(Error('The verified installer could not start. Reopen Frondose before retrying.'));
        native.once('error', failed);
        try { native.quitAndInstall(process.platform === 'win32', true); }
        catch { native.removeListener('error', failed); failed(); }
      });
    },
  } : local });
  const targets = () => [...terminalTargets(), ...(getBrowserHost()?.updaterBlankPageTargets?.() || [])];
  const discovery = native ? createUpdateDiscovery({ service }) : null;
  const cleanup = createUpdateCleanup({ targets });
  let cleanupBusy = false;
  let publicStartup, publicTimer;
  const publicNotice = validConfig && !settings.feedUrl && config.publicMacNotices === true && publicNotices && app.isPackaged && app.getVersion() !== '0.0.0' && process.platform === 'darwin' && ['arm64', 'x64'].includes(process.arch)
    ? createPublicUpdateNotice({ installed: app.getVersion(), arch: process.arch, ...createUpdateStorage(app.getPath('userData'), { publicNotice: true }), onChange: () => send('update-state', state()) })
    : null;
  const state = () => {
    const snapshot = service.snapshot();
    return { ...snapshot, publicNotice: publicNotice?.snapshot() ?? null, platform: process.platform, native: true, downloadsAvailable: Boolean(settings.downloadsUrl), canCleanup: snapshot.phase === 'blocked' && ownsServer() && targets().length > 0 };
  };
  service.onState(value => {
    const changed = value.phase !== lastState?.phase;
    lastState = value;
    if (changed) onPhase(value.phase);
    send('update-state', state());
  });
  await Promise.all([service.init(), publicNotice?.init()]);
  const checkPublicIfStale = () => { void publicNotice?.check({ ifStale: true }); };
  const resumed = () => { void service.tick({ resumed: true }); void discovery?.check(); checkPublicIfStale(); };
  powerMonitor.on('resume', resumed);
  let localFingerprint, polling = false;
  async function pollLocal() {
    if (!local || polling || !['idle', 'available', 'error'].includes(lastState?.phase || service.snapshot().phase)) return;
    polling = true;
    try {
      const fingerprint = await local.fingerprint();
      if (fingerprint !== localFingerprint) { await service.check(); localFingerprint = fingerprint; }
    } catch { /* A temporarily unavailable owner staging directory is not an offer. */ }
    finally { polling = false; }
  }
  timer = setInterval(() => { void service.tick(); void discovery?.check(); void pollLocal(); }, local ? 3000 : 15000); timer.unref?.();
  return {
    state,
    async command(payload) {
      if (payload?.operation === 'status') return state();
      if (cleanupBusy) throw Error('Wait for the reviewed cleanup to finish.');
      if (payload?.operation === 'cleanup-cancel') { cleanup.clear(); return { cancelled: true }; }
      if (['cleanup-preview', 'cleanup-confirm'].includes(payload?.operation)) {
        const permitted = () => ownsServer() && service.canReviewCleanup(payload.version);
        if (!permitted()) throw Error('Review a blocked update before closing any items.');
        cleanupBusy = true;
        try {
          await request('status'); // Revalidate the unlocked local owner, without acquiring an install lease.
          if (!permitted()) throw Error('The update changed. Review it again.');
          if (payload.operation === 'cleanup-preview') return cleanup.preview(payload.version);
          const result = await cleanup.confirm(payload.version, payload.token);
          const [local, server] = await Promise.all([rendererSafety().catch(() => null), request('status').catch(() => null)]);
          if (local && server) service.reportBlockers([...local, ...leaseBlockers(server)]);
          return { result, state: state() };
        } finally { cleanupBusy = false; }
      }
      if (payload?.operation === 'check') { cleanup.clear(); await Promise.all([discovery ? discovery.check({ manual: true }) : service.check(), publicNotice?.check()]); return state(); }
      if (payload?.operation === 'public-dismiss' && publicNotice) { await publicNotice.dismiss(payload.version); return state(); }
      if (payload?.operation === 'public-download' && publicNotice) return { url: publicNotice.download(payload.version) };
      if (payload?.operation === 'choose') { cleanup.clear(); await service.choose(payload.choice, payload.version); return state(); }
      if (payload?.operation === 'downloads' && settings.downloadsUrl) return { url: settings.downloadsUrl };
      throw Error('Unsupported update operation.');
    },
    safety(payload) { if (safetyRequest && payload?.nonce === safetyRequest.nonce) safetyRequest.finish(payload); return { received: true }; },
    critical() { return lastState?.phase === 'installing'; },
    start() {
      send('update-state', state());
      if (local) void pollLocal(); else void discovery?.check();
      if (publicNotice && !publicStartup) {
        publicStartup = setTimeout(checkPublicIfStale, 5000); publicStartup.unref?.();
        // Check for staleness on a short timer, so manual and wake checks also reset the six-hour window.
        publicTimer = setInterval(checkPublicIfStale, 60_000); publicTimer.unref?.();
      }
    },
    close() { cleanup.clear(); clearInterval(timer); clearTimeout(publicStartup); clearInterval(publicTimer); publicNotice?.close(); powerMonitor.removeListener('resume', resumed); service.close(); },
  };
}
module.exports = { createNativeUpdater };
