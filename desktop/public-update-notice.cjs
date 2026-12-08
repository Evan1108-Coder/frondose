'use strict';
const { newerStableVersion } = require('./update-service.cjs');

const origin = 'https://frondose.com';
const publicManifestUrl = `${origin}/updates/stable.json`;
const intervalMs = 6 * 60 * 60 * 1000;
const maxManifestBytes = 16 * 1024;
const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const validVersion = value => typeof value === 'string' && value.length <= 60 && stableVersion.test(value);
const supportedArch = arch => arch === 'arm64' || arch === 'x64';

function selectInstaller(manifest, installed, arch) {
  const version = manifest?.version;
  if (manifest?.schemaVersion !== 1 || manifest.channel !== 'stable' || !validVersion(version)) throw Error('Invalid stable manifest');
  if (!supportedArch(arch) || !newerStableVersion(version, installed)) return null;
  const installer = manifest.installers?.darwin?.[arch];
  if (!installer) return null; // A release may not yet support this architecture.
  const url = `${origin}/downloads/frondose-${version}/Frondose-${version}-mac-${arch}.dmg`;
  if (installer.url !== url || typeof installer.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(installer.sha256)) throw Error('Invalid Mac installer');
  return { version, url };
}

async function fetchManifest(fetcher, signal) {
  const response = await fetcher(publicManifestUrl, {
    redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { accept: 'application/json' }, signal,
  });
  if (!response.ok || !response.body || !/^application\/json\b/i.test(response.headers.get('content-type') || '') || Number(response.headers.get('content-length')) > maxManifestBytes) {
    await response.body?.cancel();
    throw Error('Invalid manifest response');
  }
  const reader = response.body.getReader();
  try {
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxManifestBytes) throw Error('Manifest too large');
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function createPublicUpdateNotice({ installed, arch, load, save, onChange, fetcher = globalThis.fetch, now = Date.now }) {
  let pack = null, dismissed, pending, controller, lastAttempt, closed = false, phase = 'idle';
  const init = async () => {
    const receipt = await load().catch(() => null);
    if (validVersion(receipt?.version)) dismissed = receipt.version;
  };
  const snapshot = () => ({ phase, version: pack?.version ?? null, dismissed: Boolean(pack && pack.version === dismissed), lastCheckedAt: lastAttempt ?? null });
  function check({ ifStale = false } = {}) {
    if (pending) return pending;
    if (closed || (ifStale && lastAttempt != null && now() - lastAttempt < intervalMs)) return Promise.resolve();
    lastAttempt = now();
    controller = new AbortController();
    phase = 'checking';
    pending = Promise.resolve().then(async () => {
      try {
        const manifest = await fetchManifest(fetcher, AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]));
        if (closed) return;
        pack = selectInstaller(manifest, installed, arch);
        phase = pack ? 'available' : 'current';
      } catch {
        if (closed) return;
        pack = null;
        phase = 'unreachable'; // No unsolicited popup on network/metadata failures.
      }
    }).finally(() => { controller = null; pending = null; if (!closed) onChange(); });
    onChange();
    return pending;
  }
  function download(version) {
    if (closed || phase !== 'available' || !pack || pack.version !== version) throw Error('This download offer changed. Check for updates again.');
    return pack.url;
  }
  return {
    init, snapshot, check, download,
    async dismiss(version) {
      download(version);
      try { await save({ version }); }
      catch { throw Error('Frondose could not save your update preference.'); }
      dismissed = version;
      if (!closed) onChange();
    },
    close() { closed = true; controller?.abort(); },
  };
}

module.exports = { publicManifestUrl, intervalMs, selectInstaller, createPublicUpdateNotice };
