# Desktop updates

Website changes still ship when vidtools.co is published. Native Windows changes ship separately through public GitHub Releases and Electron's official update service.

## First release

1. Use a public GitHub repository with these desktop files and `.github/workflows/desktop-release.yml`. No private website credentials belong in it.
2. Run **Windows desktop release** in GitHub Actions. The job builds on Windows and embeds that repository's name in the app; no feed URL is controlled by the website.
3. Share `vidtools-win32-x64-Setup.exe` from the resulting release. Existing portable ZIP users need this one-time install. Keep the product name unchanged to preserve Electron's existing user-data directory. Keep the old ZIP until existing projects have been checked in the installed version.

## Later native releases

Bump `electron/package.json` to a new three-part version and run the workflow again (or create a matching `vX.Y.Z` tag). It publishes the installer, `RELEASES` and `.nupkg` files. Never overwrite an existing release version. Website publishing alone does not publish a native release.

Installed apps check shortly after opening and every six hours, download through Squirrel, and offer **Later** or **Restart and update**. Updates do not force a restart during editing or an active native export; downloaded updates apply on the next app launch. Offline checks do not block normal use or closing. Portable ZIPs and development builds skip updates.

## Limits and verification

Windows installers built by this workflow are unsigned and can show Windows publisher warnings. Add code signing before a wider distribution; no certificate or signing secret is bundled in the app. macOS updating is not enabled because it requires an Apple-signed app and a separate Mac release pipeline.

Before distributing: install on Windows, open an existing saved project, publish a higher test version, verify download and restart, and verify XML export and folder reveal. The Linux workspace cannot execute the Windows installer or certify this end-to-end check.