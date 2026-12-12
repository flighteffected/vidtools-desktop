const { app, BrowserWindow, shell, dialog, ipcMain, autoUpdater } = require("electron");
const { startUpdates } = require("./updates.cjs");
const { handleSquirrel } = require("./squirrel.cjs");
const squirrelStartup = handleSquirrel(app);
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { finished } = require("node:stream/promises");

// The app is a thin window on the live site, so every publish updates it with
// no new download for the user.
const SITE_URL = "https://vidtools.co/";
const SITE_HOSTS = new Set(["vidtools.co", "www.vidtools.co"]);

function isSiteUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && SITE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

const activeSaves = new Map();
let sourceRecords;
function importedSources() {
  if (sourceRecords) return sourceRecords;
  try {
    const records = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "imported-sources.json"), "utf8"));
    sourceRecords = Array.isArray(records) ? records : [];
  } catch { sourceRecords = []; }
  return sourceRecords;
}

async function recordSource(sourcePath) {
  if (typeof sourcePath !== "string" || !path.isAbsolute(sourcePath)) throw new Error("Invalid source file.");
  const stat = await fs.promises.stat(sourcePath);
  if (!stat.isFile()) throw new Error("Choose a video file.");
  const records = importedSources();
  const record = { path: sourcePath, name: path.basename(sourcePath), size: stat.size };
  sourceRecords = [...records.filter((item) => item.path !== sourcePath), record];
  const directory = app.getPath("userData");
  await fs.promises.mkdir(directory, { recursive: true });
  await fs.promises.writeFile(path.join(directory, "imported-sources.json"), JSON.stringify(sourceRecords));
  return record;
}

function trustedSaveRequest(event) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !isSiteUrl(frame.url)) {
    throw new Error("Export saving is only available on vidtools.co.");
  }
}

function ownedSave(event, id) {
  trustedSaveRequest(event);
  const save = activeSaves.get(id);
  if (!save || save.owner !== event.sender.id) throw new Error("This export save is no longer active.");
  return save;
}

async function discardSave(save) {
  activeSaves.delete(save.id);
  save.stream.destroy();
  await fs.promises.unlink(save.path).catch(() => {});
}

// Raw path registration is exposed only inside the isolated preload, not to the site.
ipcMain.handle("vidtools:register-source", async (event, sourcePath) => {
  trustedSaveRequest(event);
  await recordSource(sourcePath);
});

ipcMain.handle("vidtools:resolve-source", async (event, candidate, filename, size) => {
  trustedSaveRequest(event);
  if (typeof filename !== "string" || !Number.isSafeInteger(size) || size < 0) throw new Error("Invalid source video.");
  const matches = importedSources().filter((item) => item.name === filename && item.size === size);
  const recorded = matches.find((item) => item.path === candidate) || (matches.length === 1 ? matches[0] : undefined);
  if (recorded) {
    try {
      const stat = await fs.promises.stat(recorded.path);
      if (stat.isFile() && stat.size === size) return { path: recorded.path };
    } catch { /* The original video was moved; ask for its new location. */ }
  }
  const options = { title: `Locate original video: ${path.basename(filename)}`, properties: ["openFile"], buttonLabel: "Use original video" };
  const win = BrowserWindow.fromWebContents(event.sender);
  const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
  const source = await recordSource(picked.filePaths[0]);
  if (source.name !== filename || source.size !== size) throw new Error("Select the same original video used in this project. Your cuts have not changed.");
  return { path: source.path };
});

ipcMain.handle("vidtools:save-start", async (event, rawFilename, destination) => {
  trustedSaveRequest(event);
  const filename = String(rawFilename || "vidtools-export.mp4")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .slice(-180) || "vidtools-export.mp4";
  const extension = path.extname(filename).slice(1).replace(/[^a-z0-9]/gi, "") || "mp4";
  const win = BrowserWindow.fromWebContents(event.sender);
  const options = {
    title: "Save vidtools.co export",
    defaultPath: filename,
    buttonLabel: "Save export",
    filters: [{ name: `${extension.toUpperCase()} export`, extensions: [extension] }],
  };
  let filePath;
  let downloadsHandle;
  if (destination === "downloads") {
    if (!/^(xml|fcpxml)$/i.test(extension)) throw new Error("Only XML cut lists can save directly to Downloads.");
    const downloads = app.getPath("downloads");
    await fs.promises.mkdir(downloads, { recursive: true });
    const base = filename.slice(0, -(extension.length + 1));
    for (let index = 0; index < 10000; index++) {
      filePath = path.join(downloads, index ? `${base} (${index}).${extension}` : filename);
      try {
        downloadsHandle = await fs.promises.open(filePath, "wx");
        break;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    }
    if (!downloadsHandle) throw new Error("Could not create a unique XML filename in Downloads.");
  } else {
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return { canceled: true };
    filePath = picked.filePath;
  }

  const id = randomUUID();
  const stream = downloadsHandle ? downloadsHandle.createWriteStream() : fs.createWriteStream(filePath, { flags: "w" });
  // Write/finish handlers also observe errors; this prevents an early filesystem
  // error from becoming an uncaught EventEmitter exception.
  stream.on("error", () => {});
  activeSaves.set(id, { id, owner: event.sender.id, stream, path: filePath });
  event.sender.once("destroyed", () => {
    const save = activeSaves.get(id);
    if (save) void discardSave(save);
  });
  return { id, path: filePath };
});

ipcMain.handle("vidtools:save-chunk", async (event, id, chunk) => {
  const save = ownedSave(event, id);
  const bytes = chunk instanceof ArrayBuffer
    ? new Uint8Array(chunk)
    : ArrayBuffer.isView(chunk)
      ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      : null;
  if (!bytes || bytes.byteLength > 8 * 1024 * 1024) throw new Error("Invalid export data.");
  const buffer = Buffer.from(bytes);
  await new Promise((resolve, reject) => {
    save.stream.write(buffer, (error) => error ? reject(error) : resolve());
  });
});

ipcMain.handle("vidtools:save-finish", async (event, id) => {
  const save = ownedSave(event, id);
  try {
    save.stream.end();
    await finished(save.stream);
    activeSaves.delete(id);
    // Reveal only the completed file owned by this save, never a site-supplied path.
    try { shell.showItemInFolder(save.path); } catch (error) { console.warn("Could not reveal export", error); }
    return { path: save.path };
  } catch (error) {
    await discardSave(save);
    throw error;
  }
});

ipcMain.handle("vidtools:save-cancel", async (event, id) => {
  const save = ownedSave(event, id);
  await discardSave(save);
  return { canceled: true };
});

const ERROR_PAGE =
  "data:text/html;charset=utf-8," +
  encodeURIComponent(
    `<!doctype html><html><head><meta charset="utf-8"><title>vidtools.co</title>
<style>
  html,body{height:100%;margin:0}
  body{display:flex;align-items:center;justify-content:center;background:#fff;color:#111;
       font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
  .card{max-width:420px;padding:32px;text-align:center}
  h1{font-size:20px;margin:0 0 8px}
  p{margin:0 0 20px;color:#555}
  a{display:inline-block;background:#e11d2a;color:#fff;text-decoration:none;
    padding:12px 22px;border-radius:10px;font-weight:600}
</style></head><body><div class="card">
<h1>vidtools.co isn't reachable</h1>
<p>Check your internet connection, then try again.</p>
<a href="${SITE_URL}">Try again</a>
</div></body></html>`,
  );

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 560,
    backgroundColor: "#ffffff",
    title: "vidtools.co",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  win.removeMenu();

  // Keep the app on vidtools.co; everything else opens in the user's browser.
  win.webContents.on("will-navigate", (event, url) => {
    if (isSiteUrl(url) || url.startsWith("data:")) return;
    event.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });

  win.webContents.on("did-fail-load", (_event, errorCode, _description, _url, isMainFrame) => {
    if (isMainFrame && errorCode !== -3) win.loadURL(ERROR_PAGE);
  });

  win.loadURL(SITE_URL);
}

app.on("web-contents-created", (_event, contents) => {
  // The editor's browser beforeunload warning otherwise vetoes closing the native
  // window without showing a browser confirmation. Cuts still use normal autosave.
  // Electron's preventDefault here allows the unload (the inverse of beforeunload).
  contents.on("will-prevent-unload", (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    const own = `${URL.parse(contents.getURL())?.origin}/`;
    if (url === "about:blank" || url.startsWith(own) || url.startsWith(`blob:${own}`)) return { action: "allow" };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
});

if (!squirrelStartup && !app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => {
  const [win] = BrowserWindow.getAllWindows();
  if (win?.isMinimized()) win.restore();
  win?.focus();
});
app.on("window-all-closed", () => app.quit());
if (!squirrelStartup) app.whenReady().then(() => {
  createWindow();
  let repository;
  try { repository = JSON.parse(fs.readFileSync(path.join(__dirname, "release-config.json"), "utf8")).repository; }
  catch { /* Development and legacy ZIPs do not have a release feed. */ }
  startUpdates({ app, autoUpdater, dialog, BrowserWindow }, {
    repository, hasActiveExports: () => activeSaves.size > 0,
  });
});
