const { contextBridge, ipcRenderer, webUtils } = require("electron");

// Keep this bridge deliberately narrow: the live site can ask the user where to
// save an export, but it cannot choose an arbitrary path or access other files.
contextBridge.exposeInMainWorld("vidtoolsDesktop", {
  version: 3,
  resolveSource: (candidate, filename, size) => ipcRenderer.invoke("vidtools:resolve-source", candidate, filename, size),
  saveStart: (filename, destination) => ipcRenderer.invoke("vidtools:save-start", filename, destination),
  saveChunk: (id, chunk) => ipcRenderer.invoke("vidtools:save-chunk", id, chunk),
  saveFinish: (id) => ipcRenderer.invoke("vidtools:save-finish", id),
  saveCancel: (id) => ipcRenderer.invoke("vidtools:save-cancel", id),
  sourcePath: (file) => {
    try {
      const sourcePath = webUtils.getPathForFile(file) || null;
      if (sourcePath) void ipcRenderer.invoke("vidtools:register-source", sourcePath).catch(() => {});
      return sourcePath;
    } catch {
      return null;
    }
  },
});
