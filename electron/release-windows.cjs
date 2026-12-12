// Run on a Windows release runner, not inside the web app or its build.
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createWindowsInstaller } = require("electron-winstaller");

async function release() {
  if (process.platform !== "win32") throw new Error("The Squirrel installer must be built on Windows.");
  const repository = process.env.GITHUB_REPOSITORY;
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository || "")) throw new Error("Set GITHUB_REPOSITORY to the public release repository.");
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "vidtools-release-"));
  const stage = path.join(temporary, "app");
  await fs.mkdir(stage);
  for (const file of ["main.cjs", "preload.cjs", "updates.cjs", "squirrel.cjs", "package.json"]) {
    await fs.copyFile(path.join(__dirname, file), path.join(stage, file));
  }
  await fs.writeFile(path.join(stage, "release-config.json"), JSON.stringify({ repository }));
  // @electron/packager is an ES module: load it with import(), which also needs the
  // packages to live in this repository's own node_modules (see the release workflow).
  const packagerModule = await import("@electron/packager");
  const packager = packagerModule.packager ?? packagerModule.default;
  if (typeof packager !== "function") throw new Error("Unexpected @electron/packager export shape.");
  const [appDirectory] = await packager({
    dir: stage, name: "vidtools.co", platform: "win32", arch: "x64",
    electronVersion: "45.7.0", out: path.join(temporary, "packed"),
    icon: path.join(__dirname, "icon.ico"), asar: true, overwrite: true,
  });
  if (!appDirectory) throw new Error("Packaging did not produce an app.");
  const output = process.env.DESKTOP_RELEASE_OUT || path.join(os.tmpdir(), "vidtools-release-output");
  await createWindowsInstaller({
    appDirectory, outputDirectory: output, authors: "vidtools.co",
    exe: "vidtools.co.exe", name: "VidtoolsDesktop", setupExe: "vidtools-win32-x64-Setup.exe",
    setupIcon: path.join(__dirname, "icon.ico"), noMsi: true,
  });
  console.log(`Installer and update packages ready in ${output}`);
  await fs.rm(temporary, { recursive: true, force: true });
}
release().catch((error) => { console.error(error.message); process.exitCode = 1; });