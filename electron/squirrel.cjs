const path = require("node:path");
const { spawn } = require("node:child_process");

function handleSquirrel(app, args = process.argv, platform = process.platform) {
  if (platform !== "win32") return false;
  const event = args[1];
  if (!["--squirrel-install", "--squirrel-updated", "--squirrel-uninstall", "--squirrel-obsolete"].includes(event)) return false;
  if (event === "--squirrel-obsolete") { app.quit(); return true; }
  const updater = path.resolve(path.dirname(process.execPath), "..", "Update.exe");
  const action = event === "--squirrel-uninstall" ? "--removeShortcut" : "--createShortcut";
  const child = spawn(updater, [action, path.basename(process.execPath)], { windowsHide: true });
  child.once("error", () => app.quit());
  child.once("exit", () => app.quit());
  return true;
}

module.exports = { handleSquirrel };