const fs = require("node:fs");
const path = require("node:path");

// Configuration is embedded by the release job, never supplied by the website.
function updateFeed(repository, version, arch) {
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository || "")) return null;
  if (!/^\d+\.\d+\.\d+$/.test(version) || !["x64", "arm64"].includes(arch)) return null;
  return `https://update.electronjs.org/${repository}/win32-${arch}/${version}`;
}

function startUpdates({ app, autoUpdater, dialog, BrowserWindow }, options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const exists = options.exists || fs.existsSync;
  const executable = options.executable || process.execPath;
  // Portable ZIPs have no Squirrel installation and cannot safely self-update.
  if (platform !== "win32" || !app.isPackaged || !exists(path.resolve(path.dirname(executable), "..", "Update.exe"))) return null;
  const feed = updateFeed(options.repository, app.getVersion(), arch);
  if (!feed) return null;
  autoUpdater.setFeedURL({ url: feed });
  let checking = false;
  let downloaded = false;
  let stopped = false;
  const check = () => {
    if (checking || downloaded || stopped) return;
    checking = true;
    try { autoUpdater.checkForUpdates(); }
    catch (error) { checking = false; console.warn("Desktop update check failed", error.message); }
  };
  autoUpdater.on("update-not-available", () => { checking = false; });
  // Offline/missing releases must never prevent opening or closing the app.
  autoUpdater.on("error", (error) => { checking = false; console.warn("Desktop update unavailable", error.message); });
  autoUpdater.on("update-downloaded", async () => {
    checking = false;
    downloaded = true;
    if (stopped || options.hasActiveExports?.()) return;
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    try {
      const result = await dialog.showMessageBox(win, {
        type: "info", title: "vidtools.co update ready",
        message: "A new desktop version is ready.",
        detail: "Restart to install it. Choose Later to keep editing; the update will be applied when you next open the app.",
        buttons: ["Later", "Restart and update"], defaultId: 0, cancelId: 0,
      });
      if (result.response === 1 && !stopped && !options.hasActiveExports?.()) autoUpdater.quitAndInstall();
    } catch (error) { console.warn("Could not show update notice", error.message); }
  });
  const schedule = options.setInterval || setInterval;
  const delay = options.setTimeout || setTimeout;
  const interval = schedule(check, 6 * 60 * 60 * 1000);
  interval.unref?.();
  // Squirrel holds the installer lock briefly on first launch.
  const timer = delay(check, process.argv.includes("--squirrel-firstrun") ? 10000 : 1000);
  timer.unref?.();
  app.once("before-quit", () => {
    stopped = true;
    clearInterval(interval);
    clearTimeout(timer);
  });
  return { check, feed };
}

module.exports = { startUpdates, updateFeed };