const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('artireiSettings', {
  get: () => ipcRenderer.invoke('settings:get'),
  set: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  siteAllow: (allow) => ipcRenderer.invoke('settings:site-allow', allow),
  clearData: () => ipcRenderer.invoke('settings:clear-data'),
  close: () => ipcRenderer.send('settings:close'),
  onShow: (cb) => ipcRenderer.on('settings:show', () => cb()),
});
