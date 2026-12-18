# Public Mac update notices

The first public macOS build that can discover updates is 0.1.19. Preview builds still hand off to the browser; they do not install, quit the app, move data, or override macOS security. Signed builds can use the separate [in-app Mac updater](./mac-in-app-updates.md). Users on a preview build need to install the first signed build once. Windows, Linux and owner-staged updates are unchanged by the preview channel.

Packaged Mac builds with `publicMacNotices: true` and no native installer feed read `https://frondose.com/updates/stable.json`. The static endpoint needs no login, query, token, cookie, redirect or workspace data. Serve it over HTTPS with `Content-Type: application/json` and `Cache-Control: no-cache`. Before each release:

1. Push and test the versioned source, then build and smoke-test both Mac architectures.
2. Upload the actual DMGs to `/downloads/frondose-<version>/Frondose-<version>-mac-<arch>.dmg`. Compare served hashes to the tested files.
3. Point the download page at the new files. Publish the manifest only after both new URLs work. Keep a private rollback copy of the old site and downloads.
4. Publish matching GitHub release notes with links to the website and the source commit. Do not attach DMGs to GitHub.

The manifest uses numeric `schemaVersion: 1`, string `channel: "stable"`, and a stable `version` (e.g. `0.1.19`). The `installers.darwin` object maps `arm64` and `x64` to objects with an absolute, versioned `url` as above and a lowercase hexadecimal `sha256`. Use the hashes of the final, downloadable files. The hash is release metadata for deployment and manual verification; Frondose does not verify a DMG downloaded by the browser. Never overwrite a published version with different binaries.

Serve the same or an older version to withdraw an offer, or restore the previous manifest. A late or failed check never stops work. Validate the flow with a private fixture rather than publishing a fictitious higher version to the production endpoint.
