const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  state: () => ipcRenderer.invoke('state'),
  save: s => ipcRenderer.invoke('save', s),
  play: () => ipcRenderer.invoke('play'),
  folder: () => ipcRenderer.invoke('folder'),
  on: (ch, fn) => ipcRenderer.on(ch, (_, d) => fn(d))
});
