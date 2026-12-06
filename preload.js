const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('artirei', {
  ready: () => ipcRenderer.send('ui:ready'),
  newTab: () => ipcRenderer.send('tab:new'),
  closeTab: (id) => ipcRenderer.send('tab:close', id),
  switchTab: (id) => ipcRenderer.send('tab:switch', id),
  go: (text) => ipcRenderer.send('nav:go', text),
  back: () => ipcRenderer.send('nav:back'),
  forward: () => ipcRenderer.send('nav:forward'),
  reload: () => ipcRenderer.send('nav:reload'),
  stop: () => ipcRenderer.send('nav:stop'),
  minimize: () => ipcRenderer.send('win:minimize'),
  toggleMaximize: () => ipcRenderer.send('win:maximize'),
  closeWindow: () => ipcRenderer.send('win:close'),
  engineMenu: (x, y) => ipcRenderer.send('engine:menu', { x, y }),
  newPrivateTab: () => ipcRenderer.send('tab:new-private'),
  toggleSettings: () => ipcRenderer.send('settings:toggle'),
  onState: (cb) => ipcRenderer.on('state', (e, s) => cb(s)),
  onFocusUrl: (cb) => ipcRenderer.on('focus-url', () => cb()),
});
