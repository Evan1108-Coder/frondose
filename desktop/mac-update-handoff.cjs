'use strict';

// MacUpdater.downloadUpdate has already configured Electron's autoUpdater
// with the authenticated loopback endpoint. Own the native event lifecycle:
// MacUpdater.quitAndInstall otherwise leaves a permanent listener on failure.
function handoff(updater, recheck, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    let active = true;
    const timer = setTimeout(failed, timeoutMs);
    function stop() {
      active = false;
      clearTimeout(timer);
      updater.removeListener('error', failed);
      updater.removeListener('update-not-available', failed);
      updater.removeListener('update-downloaded', ready);
    }
    function failed() {
      stop();
      reject(Error('macOS could not finish the update. Save your work and reopen Frondose before retrying.'));
    }
    async function ready() {
      try {
        await recheck();
        if (!active) return;
        updater.quitAndInstall();
        if (!active) return;
        stop();
        resolve();
      } catch { failed(); }
    }
    updater.once('error', failed);
    updater.once('update-not-available', failed);
    updater.once('update-downloaded', ready);
    try { updater.checkForUpdates(); } catch { failed(); }
  });
}

module.exports = { handoff };
