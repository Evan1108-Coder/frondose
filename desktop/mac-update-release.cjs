'use strict';

const { execFile } = require('node:child_process');
const { access } = require('node:fs/promises');
const { constants } = require('node:fs');
const { dirname } = require('node:path');
const { promisify } = require('node:util');
const { releaseConfiguration } = require('./update-service.cjs');

const run = promisify(execFile);
const bundleId = 'app.frondose.desktop';
function macFeedUrl(config, arch) {
  if (!config.feedUrl || !config.macTeamId || !['arm64', 'x64'].includes(arch)) throw Error('Mac in-app updates require a release feed, Developer ID team and one architecture.');
  const url = new URL(config.feedUrl);
  if (url.pathname.startsWith('/stable/')) {
    if (url.pathname !== '/stable/mac-' + arch + '/') throw Error('Wrong Mac feed architecture.');
    return url.href;
  }
  return new URL(arch + '/', config.feedUrl.replace(/\/?$/, '/')).href;
}
// Match the actual electron-builder output. A DMG can accompany a ZIP in
// latest-mac.yml, but it must never become the in-app install target.
function validateMacOffer(info, arch) {
  if (!['arm64', 'x64'].includes(arch) || typeof info?.version !== 'string' ||
      info.version.length > 60 || !/^\d+\.\d+\.\d+$/.test(info.version) || !Array.isArray(info.files) ||
      info.packages != null || info.stagingPercentage != null || info.sha2 != null ||
      !info.files.length || info.files.length > 2) throw Error('Invalid Mac release information.');
  const base = 'Frondose-' + info.version + (arch === 'arm64' ? '-arm64' : '');
  const packages = info.files.filter(file => file?.url === base + '-mac.zip');
  if (packages.length !== 1 || info.files.some(file => file !== packages[0] && file?.url !== base + '.dmg')) {
    throw Error('A matching Mac update ZIP is unavailable for this processor.');
  }
  const { size, sha512 } = packages[0];
  if (packages[0].sha2 != null || !Number.isSafeInteger(size) || size <= 0 || size > 2147483648 || typeof sha512 !== 'string' ||
      !/^[a-zA-Z0-9+/]{86}==$/.test(sha512) || Buffer.from(sha512, 'base64').toString('base64') !== sha512) {
    throw Error('The Mac update ZIP has an invalid size or checksum.');
  }
  return info;
}
function signedMacReleaseConfig({ feedUrl, macTeamId, platform, arch, args, buildVersion }) {
  if (feedUrl === undefined && macTeamId === undefined) return null;
  const config = releaseConfiguration({ feedUrl, macTeamId });
  if (platform !== 'darwin' || args.includes('--dir') || buildVersion) throw Error('Build a versioned Mac DMG and ZIP to enable in-app updates (no --dir or local version override).');
  macFeedUrl(config, arch);
  return { feedUrl: config.feedUrl, macTeamId: config.macTeamId, publicMacNotices: false };
}
async function verifyMacPublisher(bundle, team, { distribution = false } = {}) {
  if (!/^[A-Z0-9]{10}$/.test(team || '')) throw Error('A Developer ID team is required.');
  // Apple-issued Developer ID Application certificate, exact publisher team,
  // and Frondose identity. Squirrel independently verifies the next bundle.
  const requirement = `anchor apple generic and identifier "${bundleId}" and certificate leaf[subject.OU] = "${team}" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists`;
  await run('/usr/bin/codesign', ['--verify', '--strict', ...(distribution ? ['--deep', '--all-architectures'] : []), '-R', requirement, bundle], { timeout: distribution ? 120000 : 8000, maxBuffer: 32768 });
  if (distribution) await run('/usr/bin/xcrun', ['stapler', 'validate', bundle], { timeout: 60000, maxBuffer: 32768 });
}
async function verifyMacUpdateLocation(execPath, team) {
  const suffix = '/Frondose.app/Contents/MacOS/Frondose';
  if (!execPath.endsWith(suffix) || execPath.includes('/AppTranslocation/')) throw Error('Move Frondose to a writable Applications folder before updating.');
  const bundle = execPath.slice(0, -'/Contents/MacOS/Frondose'.length);
  await access(dirname(bundle), constants.W_OK);
  await verifyMacPublisher(bundle, team);
}

module.exports = { macFeedUrl, validateMacOffer, signedMacReleaseConfig, verifyMacPublisher, verifyMacUpdateLocation };
