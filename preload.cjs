const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('balta', {
  pickProject: () => ipcRenderer.invoke('pickProject'),
  findFile: (dir, name) => ipcRenderer.invoke('findFile', dir, name),
  readText: (p) => ipcRenderer.invoke('readText', p),
  exists: (p) => ipcRenderer.invoke('exists', p),
  writeText: (p, text) => ipcRenderer.invoke('writeText', p, text),
  listDir: (p) => ipcRenderer.invoke('listDir', p),
  confirm: (message) => ipcRenderer.invoke('confirm', message),
  joinPath: (...parts) => ipcRenderer.invoke('joinPath', ...parts),
});
