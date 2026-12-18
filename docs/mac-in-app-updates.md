# In-app Mac updates

**December 17, 2026 — development only.** The 0.1.23 preview still opens the download page. The following describes eligible signed builds, not a live update offer.

Frondose checks on launch, again every 15 minutes while open, and on wake if the previous attempt is stale. A new eligible release shows a bottom-right popup without taking keyboard focus. **Update and restart** downloads the update into a temporary cache, verifies it, then restarts Frondose in place. It does not ask the user to open a DMG or change the workspace directory. Unsaved edits, open browser pages and running work block the restart. Frondose checks again after downloading.

## First signed release

The currently shipped ad-hoc Mac preview can discover releases, but it cannot install this updater into itself. Publish an initial Developer ID–signed, notarized DMG for each architecture. Users of the preview install that DMG once, keeping the same local profile. Future signed builds use the in-app button. Do not strip macOS quarantine, bypass Gatekeeper, or reuse the public preview manifest as an executable feed.

## Build and stage

Use **Prepare signed desktop artifacts (no publication)** on the reviewed Mac branch. Review the exact three platform branch SHAs, use protected signing environments and select the same new stable version everywhere. The workflow uses `FRONDOSE_RELEASE_BUILD=1`, a public HTTPS updates origin, and separate `/stable/mac-arm64/`, `/stable/mac-x64/`, `/stable/windows-x64/` and `/stable/linux-x64/` directories. It does not upload to the public feed. Never point downloaded previews at a QA feed. The standalone Mac-only example below uses a different compatible path; choose one layout and keep installed clients on it.

1. Provision a Developer ID Application identity and notarization credentials using electron-builder's [notarization configuration](https://www.electron.build/mac.html#notarize). Keep credentials out of Git, the website and the app.
2. Bump the tracked app version and lockfile, then build the frontend. The following builds one architecture without uploading:

   ```sh
   FRONDOSE_MAC_RELEASE_FEED=https://frondose.com/updates/mac \
   FRONDOSE_MAC_RELEASE_TEAM=YOURTEAMID \
   FRONDOSE_DESKTOP_OUTPUT_DIR=dist-desktop-arm64 \
     npm run desktop:dist -- --mac --arm64
   ```

   Use `--x64` and `dist-desktop-x64` for Intel. Signed mode refuses directory-only and local version-override builds. It requires the exact Developer ID team and a notarization ticket before packaging.
3. Stage each architecture's `latest-mac.yml`, referenced ZIP and blockmap under the matching feed directory (`/updates/mac/arm64/` or `/updates/mac/x64/`). Preserve the original archive name (`Frondose-VERSION-arm64-mac.zip` or `Frondose-VERSION-mac.zip` for Intel), byte size and SHA-512 digest. The first update may fetch the entire ZIP. Later updates can use the cached ZIP and blockmaps if the host supports HTTP range requests. Keep these architecture feeds separate and older versioned artifacts immutable. Serve metadata without stale caching.
4. Test both disposable older signed builds against a private build-configured HTTPS feed with the same signing team. Verify the popup arrives without clicking Check, dirty-work behavior, the version after reopening, and an existing workspace record. Owner-staged QA does not verify signed public updates.
5. Upload and verify artifacts first, then publish the matching `latest-mac.yml` last. To withdraw an update restore the previous feed metadata; no installed copy is downgraded. Never replace an installer version with different bytes.

## Local checks

**Desktop updater QA** runs the Mac ZIP and owner-staging tests separately on Intel and Apple Silicon. Use `FRONDOSE_QA_PREVIOUS_ZIP` to supply the prior version for the range test. The harness compares the reconstructed ZIP and extracts it before staging; this is not an end-to-end test of Squirrel or Gatekeeper.

Run these from the Mac checkout with the desktop dependencies installed.

```sh
node --test tests/mac-in-app-update.test.mjs tests/desktop-*update*.test.mjs tests/desktop-package.test.mjs tests/public-update-notice.test.mjs tests/unsaved-update-guard.test.mjs
node_modules/.bin/electron tests/qa-mac-update-download.cjs "$ZIP" --user-data-dir="$(mktemp -d)"
node tests/qa-mac-in-app-update.mjs "$OLDER_APP" "$NEWER_APP"
```

Use the original ZIP for this processor. The loopback test rejects a broken download, then verifies the real cached bytes. It stops before installation. The restart test needs Playwright and two disposable owner-staged preview bundles named `Frondose.app` under `/private/tmp`. It captures the update offer and Settings, checks the open-draft guard, then checks that the same saved task is present after restarting. Public release testing still requires two signed builds.

## Platform release gates

- **Mac:** Require the same Developer ID team and bundle identifier, Apple notarization and a stapled ticket. Check both CPUs on real matching hosts. Test full ZIP, delta ZIP, rejection of a different signer, postponed and missed installs, and a fresh draft appearing during download. Reopen at the same path and verify the saved data. Keep the independent preview notice for older clients.
- **Windows x64:** Use a signed NSIS installation and matching trusted Authenticode publisher. Test two signed builds on Windows, including a publisher mismatch, elevation refusal and restart with a retained workspace. ZIP copies are manual installs.
- **Linux x64:** Pin the Ed25519 SPKI public key in the AppImage. After reviewing hashes, sign a private copy of the manifest with `node scripts/publish-desktop-release.mjs sign-linux DIR VERSION` in an isolated signing environment. Supply matching base64 DER keys through `FRONDOSE_RELEASE_LINUX_PUBLIC_KEY` and `FRONDOSE_RELEASE_LINUX_SIGNING_KEY` (PKCS8 private key; never include it in build jobs or packages). Verify the new signature against the previously shipped public key. Run the disposable two-image TLS upgrade job and test a tampered image and interrupted install. DEB upgrades belong to the system package manager.
- **All:** Keep source tags and public announcements separate from update eligibility. Test the exact candidate artifacts first. Preserve the last working packages, verify HTTPS, cache headers and byte ranges, then publish manifests last only after approval. Update the public changelog with the actual release date.
