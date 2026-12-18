'use strict';
const { join } = require('node:path');
const { releaseConfiguration } = require('../desktop/update-service.cjs');
const { macFeedUrl, verifyMacPublisher } = require('../desktop/mac-update-release.cjs');
const release = releaseConfiguration(require('../desktop/release-config.json'));
const signedMac = process.platform === 'darwin' && Boolean(release.feedUrl && release.macTeamId);
const signing = process.platform === 'win32' && release.feedUrl && require('../desktop/release-build.cjs').windowsSigning(process.env, release);
if (release.feedUrl && process.platform === 'win32' && (!signing || !release.windowsPublisherName)) throw Error('Windows signing is required.');
const args = process.argv.slice(2);
const arch = args.includes('--arm64') ? 'arm64' : args.includes('--x64') ? 'x64' : args.includes('--universal') ? 'universal' : process.arch;
const publishUrl = signedMac ? macFeedUrl(release, arch) : release.feedUrl;
module.exports = {
  appId: 'app.frondose.desktop', productName: 'Frondose',
  protocols: [{ name: 'Frondose navigation', schemes: ['frondose'] }],
  directories: { output: 'dist-desktop' },
  extraMetadata: { main: 'desktop/main.cjs' },
  files: ['desktop/**', 'server/**', 'src/lib/**', 'scripts/*.mjs', 'third-party/**', 'public/brand/frondose-frond-icon.png', 'dist/client/**', 'package.json', '!**/*.test.*', '!desktop/open-in-apps.cjs', '!desktop/editor-tab-setup.cjs', '!node_modules/@anthropic-ai/claude-agent-sdk-*/**'],
  asarUnpack: ['**/*.node', '**/node-pty/**', 'desktop/bin/**'],
  npmRebuild: true,
  forceCodeSigning: Boolean(signedMac || signing),
  icon: 'public/brand/frondose-frond.png',
  // A sealed ad-hoc local signature enables macOS notification identity without
  // accessing signing credentials. This is not Developer ID/notarization.
  mac: { icon: 'desktop/assets/mac/Frondose.icns', target: ['dmg', 'zip'], category: 'public.app-category.productivity',
    ...(signedMac ? { identity: `(${release.macTeamId})`, hardenedRuntime: true, notarize: true } : { identity: '-' }),
    extendInfo: {
    NSMicrophoneUsageDescription: 'Frondose uses your microphone only while you explicitly record dictation.',
    NSSpeechRecognitionUsageDescription: 'Frondose transcribes dictation on this Mac when an on-device language is available.',
    NSAppleEventsUsageDescription: 'Frondose operates only the applications you explicitly select for Computer Use.',
    CFBundleDocumentTypes: [{ CFBundleTypeName: 'Frondose text preview', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate', CFBundleTypeExtensions: ['md', 'markdown', 'txt', 'csv', 'tsv'] }],
  } },
  win: signing ? { target: ['nsis'], azureSignOptions: signing } : { target: ['nsis', 'zip'] },
  linux: { target: ['AppImage', 'deb'], category: 'Development', maintainer: 'Frondose <270086281+Evan1108-Coder@users.noreply.github.com>' },
  // Signed installers and update distribution require owner-provisioned
  // certificates and release infrastructure; no Orca update service is used.
  publish: publishUrl ? { provider: 'generic', url: publishUrl } : null,
  ...(signedMac ? { async afterSign({ appOutDir }) { await verifyMacPublisher(join(appOutDir, 'Frondose.app'), release.macTeamId, { distribution: true }); } } : {}),
};
