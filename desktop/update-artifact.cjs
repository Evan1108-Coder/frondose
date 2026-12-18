'use strict';
const { createHash } = require('node:crypto');
const { open, lstat } = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { join } = require('node:path');
const { validateMacOffer } = require('./mac-update-release.cjs');
const { verifyLinuxRelease } = require('./release-signature.cjs');

function artifactFor(info, platform, arch, linuxKey) {
  if (platform === 'darwin') return validateMacOffer(info, arch).files.find(f => f.url.endsWith('.zip'));
  if (arch !== 'x64') throw Error('Unsupported update architecture.');
  if (platform === 'linux') {
    if (!verifyLinuxRelease(info, linuxKey)) throw Error('Invalid AppImage signature.');
    return info.files[0];
  }
  const file = info?.files?.[0];
  if (platform !== 'win32' || !/^\d+\.\d+\.\d+$/.test(info?.version) ||
      !Array.isArray(info.files) || info.files.length !== 1 || info.packages != null ||
      !['Frondose-Setup-', 'Frondose Setup '].some(prefix => file?.url === prefix + info.version + '.exe') ||
      file.sha2 != null || info.sha2 != null || !Number.isSafeInteger(file.size) || file.size <= 0 ||
      typeof file.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512)) throw Error('Invalid Frondose installer.');
  return file;
}

// electron-updater may reuse a cached file on a retry. Check the bytes even
// then, before passing control to the platform installer.
async function verifyCached(path, file) {
  const before = await lstat(path);
  if (!before.isFile() || before.size !== file.size) throw Error('Invalid update size or file type.');
  const handle = await open(path, 'r');
  try {
    const stat = await handle.stat();
    if (stat.dev !== before.dev || stat.ino !== before.ino) throw Error('Update cache changed.');
    const hash = createHash('sha512');
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    if (hash.digest('base64') !== file.sha512) throw Error('The cached update failed verification.');
  } finally { await handle.close(); }
}

async function verifyWindowsPublisher(path, publisher) {
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = "$ErrorActionPreference='Stop';$s=Get-AuthenticodeSignature -LiteralPath $env:FRONDOSE_CHECK_FILE; if($s.Status -ne 'Valid' -or $s.SignerCertificate.GetNameInfo('SimpleName',$false) -cne $env:FRONDOSE_CHECK_NAME){exit 1}";
  await promisify(execFile)(shell, ['-NoProfile','-NonInteractive','-Command',script], {
    timeout: 45000, windowsHide: true, env: { ...process.env, FRONDOSE_CHECK_FILE: path, FRONDOSE_CHECK_NAME: publisher },
  });
}

module.exports = { artifactFor, verifyCached, verifyWindowsPublisher };
