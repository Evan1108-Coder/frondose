// Run with Electron on a Mac. This exercises its real HTTP downloader and
// ZIP cache against a loopback-only feed. Never call quitAndInstall here.
'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { createReadStream } = require('node:fs');
const { stat, writeFile, mkdtemp } = require('node:fs/promises');
const { createServer } = require('node:http');
const { basename, join } = require('node:path');
const { app } = require('electron');
const { MacUpdater } = require('electron-updater');
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor');
const { validateMacOffer } = require('../desktop/mac-update-release.cjs');
const { verifyCached } = require('../desktop/update-artifact.cjs');
const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap');

async function digest(path) {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('base64');
}

async function run() {
  const path = process.argv[2], url = basename(path);
  const version = /^Frondose-(\d+\.\d+\.\d+)(?:-arm64)?-mac\.zip$/.exec(url)?.[1];
  assert.ok(version && process.platform === 'darwin');
  const root = await mkdtemp('/private/tmp/frondose-feed-test-');
  const zip = { url, size: (await stat(path)).size, sha512: await digest(path) };
  const info = validateMacOffer({ version, files: [zip] }, process.arch);
  const config = join(root, 'app-update.yml');
  await writeFile(config, 'updaterCacheDirName: isolated-cache\n');
  const previous = process.env.FRONDOSE_QA_PREVIOUS_ZIP;
  const oldVersion = previous ? /^Frondose-(\d+\.\d+\.\d+)(?:-arm64)?-mac\.zip$/.exec(basename(previous))?.[1] : '0.0.1';
  assert.ok(oldVersion);
  let broken = true, requests = 0, downloaded = false, rangeBytes = 0, fullTransfers = 0;
  const maps = new Map();
  const server = createServer((req, res) => {
    const route = req.url.split('?')[0];
    if (route === '/latest-mac.yml') return res.end(JSON.stringify(info));
    if (maps.has(route)) return createReadStream(maps.get(route)).pipe(res);
    if (route !== '/' + url) { res.writeHead(404); return res.end(); }
    requests++;
    if (broken) return res.end('damaged data');
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    if (range) {
      const start = Number(range[1]), end = Number(range[2]);
      rangeBytes += end - start + 1;
      res.writeHead(206, { 'Content-Length': end-start+1, 'Content-Range': 'bytes '+start+'-'+end+'/'+zip.size, 'Accept-Ranges':'bytes' });
      return createReadStream(path, {start,end}).pipe(res);
    }
    fullTransfers++;
    res.writeHead(200, { 'Content-Length': zip.size, 'Content-Type': 'application/zip' });
    createReadStream(path).pipe(res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const updater = new MacUpdater(null, {
    version: oldVersion, name: 'Frondose download test', isPackaged: true,
    appUpdateConfigPath: config, userDataPath: root, baseCachePath: root,
    whenReady: () => app.whenReady(),
  });
  updater.logger = null;
  updater.autoInstallOnAppQuit = false;
  updater.autoDownload = false;
  updater.httpExecutor = new ElectronHttpExecutor();
  updater.setFeedURL({ provider: 'generic', useMultipleRangeRequest:false, url: 'http://127.0.0.1:' + server.address().port + '/' });
  updater.on('update-downloaded', () => { downloaded = true; });
  try {
    const result = await updater.checkForUpdates();
    assert.equal(result.isUpdateAvailable, true);
    validateMacOffer(result.updateInfo, process.arch);
    assert.equal(requests, 0);
    await assert.rejects(updater.downloadUpdate(), /checksum|sha512/i);
    assert.equal(downloaded, false);
    if (previous) {
      const { copyFile } = require('node:fs/promises');
      await copyFile(previous, join(root,'isolated-cache','update.zip'));
      for (const archive of [previous,path]) {
        const map = join(root,basename(archive)+'.blockmap');
        await buildBlockMap(archive,'gzip',map);
        maps.set('/'+basename(map),map);
      }
    }
    broken = false;
    await updater.checkForUpdates();
    await updater.downloadUpdate();
    assert.equal(downloaded, true);
    assert.equal(fullTransfers, previous ? 0 : 1);
    if (previous) {
      assert.ok(rangeBytes > 0 && rangeBytes < zip.size && requests > 1);
      console.log('RANGE_BYTES',rangeBytes);
    } else assert.equal(requests, 2);
    await verifyCached(updater.downloadedUpdateHelper.file,zip);
    assert.equal(await digest(join(root, 'isolated-cache', 'pending', url)), zip.sha512);
    console.log('MAC_DOWNLOAD_QA_OK', url, zip.size, 'bytes, rejected bad checksum, verified cached ZIP');
    console.log('QA_CACHE',updater.downloadedUpdateHelper.file);
  } finally {
    updater.closeServerIfExists();
    server.close();
  }
}

app.whenReady().then(run).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
