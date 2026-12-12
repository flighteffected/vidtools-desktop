# vidtools.co desktop releases

This repository contains only the desktop window and its release automation. The website stays on vidtools.co; website code, credentials, and account data are not included.

## Set up GitHub

1. Sign in to GitHub and create a repository named `vidtools-desktop`. Choose **Public** and initialize it with a README. Do not upload your full website project or secrets.
2. Unzip this download. On the repository page choose **Add file → Upload files**, drag in the `electron` folder, and commit the upload. Check that `electron/main.cjs` is inside the `electron` folder in GitHub.
3. The `.github` folder may be hidden on your computer. Instead of uploading it, choose **Add file → Create new file**. Name it `.github/workflows/desktop-release.yml`. Open the supplied file with that same name in a text editor, copy its contents into GitHub, and commit it.
4. Open the repository's **Actions** tab, choose **Windows desktop release**, and choose **Run workflow**. GitHub uses a Windows machine to make the installer; your computer does not need packaging software.
5. After the run succeeds, open **Releases** and download `vidtools-win32-x64-Setup.exe`. Install it once in place of opening the old unzipped app. Windows may show an unknown-publisher warning because this installer is not code-signed.

## After this one-time install

Website changes: publish vidtools.co normally. Users get them when the app reloads.

Native desktop changes: update the desktop files here, increase the version in `electron/package.json`, then run **Windows desktop release** again. Never reuse a published version. Installed users get the new desktop version automatically, with a choice to restart now or keep editing.

Simply publishing the website does not create a native release. This repository's releases are public. Keep all credentials out of the repository.

## Current verification status

Updater safeguards, installer lifecycle, export saving, and window-closing unit tests passed in the development workspace. An actual Windows installation followed by a newer-version upgrade still needs checking after the first release. Existing projects should also be opened and verified before deleting the old app folder. macOS automatic updating is not included; it needs an Apple-signed app and separate release process.
