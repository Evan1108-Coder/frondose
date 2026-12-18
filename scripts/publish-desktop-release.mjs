import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import macRelease from '../desktop/mac-update-release.cjs';
import releaseSignature from '../desktop/release-signature.cjs';

export const targets = {
  'mac-arm64': { manifest: 'latest-mac.yml', update: ['.zip'], download: '.dmg' },
  'mac-x64': { manifest: 'latest-mac.yml', update: ['.zip'], download: '.dmg' },
  'windows-x64': { manifest: 'latest.yml', update: ['.exe'], download: '.exe' },
  'linux-x64': { manifest: 'latest-linux.yml', update: ['.AppImage'], download: '.AppImage', alternate: '.deb' },
};
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const filenamePattern = /^Frondose[- _A-Za-z0-9.]*\.(?:dmg|zip|exe|AppImage|blockmap)$|^frondose[-_A-Za-z0-9.]*\.deb$/;
const hashFile = async (path, algorithm, encoding) => {
  const hash = createHash(algorithm);
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest(encoding);
};

export async function reviewTarget(dir, target, version, parse) {
  if (!Object.hasOwn(targets, target) || !versionPattern.test(version) || version === '0.0.0') throw Error('Invalid release target or version.');
  const contract = targets[target];
  const meta = join(dir, contract.manifest);
  const metaInfo = await lstat(meta);
  if (!metaInfo.isFile() || metaInfo.size > 65536) throw Error('Expected a small regular update manifest.');
  const manifest = parse(await readFile(meta, 'utf8'));
  if (manifest?.version !== version || manifest.stagingPercentage != null || !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > 12) throw Error('Manifest has the wrong version, unsupported rollout settings, or no files.');
  if (target.startsWith('mac-')) macRelease.validateMacOffer(manifest, target.slice(4));
  const entries = new Map();
  for (const name of await readdir(dir)) {
    if (name === contract.manifest) continue;
    if (!filenamePattern.test(name) || !name.match(/(?:^|[-_ ])(\d+\.\d+\.\d+)(?=[-_. ])/)?.[1] || name.match(/(?:^|[-_ ])(\d+\.\d+\.\d+)(?=[-_. ])/)[1] !== version) throw Error('Unexpected release artifact: ' + name);
    const file = join(dir, name);
    const info = await lstat(file);
    if (!info.isFile() || info.size < 1) throw Error('Expected a nonempty regular release artifact.');
    entries.set(name, { name, file, size: info.size, sha256: await hashFile(file, 'sha256', 'hex') });
  }
  function fileFor(url) {
    if (typeof url !== 'string' || /[\/\\?#:]/.test(url)) throw Error('An update asset must be a relative file in its target directory.');
    const key = decodeURIComponent(url);
    const entry = entries.get(key);
    if (!entry) throw Error('Missing local update asset: ' + key);
    return entry;
  }
  const seen = new Set();
  for (const file of manifest.files) {
    const asset = fileFor(file.url);
    if (seen.has(asset.name) || file.size !== asset.size || file.sha512 !== await hashFile(asset.file, 'sha512', 'base64')) throw Error('Duplicate asset or invalid manifest size/hash: ' + asset.name);
    seen.add(asset.name);
  }
  if (manifest.path != null) {
    const top = fileFor(manifest.path);
    if (!seen.has(top.name) || manifest.sha512 !== await hashFile(top.file, 'sha512', 'base64')) throw Error('Legacy update path and hash must match the verified manifest.');
  }
  for (const ext of contract.update) if (![...seen].some(name => name.endsWith(ext))) throw Error('No supported update binary in the manifest: ' + ext);
  for (const ext of [contract.download, contract.alternate].filter(Boolean)) {
    if ([...entries.keys()].filter(name => name.endsWith(ext)).length !== 1) throw Error('Expected exactly one downloadable package: ' + ext);
  }
  return { entries: [...entries.values()], meta, manifest: contract.manifest, info: manifest };
}

export async function signLinuxManifest(plan, dump, env = process.env) {
  // electron-builder merges the AppImage and DEB into latest-linux.yml.
  // reviewTarget verifies every listed file first. Publish only the verified
  // AppImage in the signed update feed; the DEB remains a manual download.
  const appImages = plan.info.files.filter(file => file.url.endsWith('.AppImage'));
  if (appImages.length !== 1) throw Error('Expected exactly one verified AppImage update.');
  const { url, size, sha512 } = appImages[0];
  const signed = releaseSignature.signLinuxRelease({
    version: plan.info.version, files: [{ url, size, sha512 }], path: url, sha512,
  }, {
    privateKey: env.FRONDOSE_RELEASE_LINUX_SIGNING_KEY,
    publicKey: env.FRONDOSE_RELEASE_LINUX_PUBLIC_KEY,
  });
  await writeFile(plan.meta, dump(signed));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const require = createRequire(import.meta.url);
  const { load: parse, dump } = createRequire(require.resolve('electron-updater/package.json'))('js-yaml');
  const [operation, directory, targetOrVersion, version] = process.argv.slice(2);
  if (operation === 'review') {
    const plan = await reviewTarget(directory, targetOrVersion, version, parse);
    console.log('Verified release manifest and hashes for ' + plan.entries.length + ' files.');
  } else if (operation === 'sign-linux-qa' || operation === 'sign-linux') {
    const plan = await reviewTarget(directory, 'linux-x64', targetOrVersion, parse);
    await signLinuxManifest(plan, dump);
  } else {
    throw Error('Use review <dir> <target> <version>, or sign-linux <dir> <version>.');
  }
}
