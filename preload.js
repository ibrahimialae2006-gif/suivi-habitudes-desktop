const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (payload) => ipcRenderer.invoke('data:save', payload),
  exportJson: (payload) => ipcRenderer.invoke('data:export', payload),
  importJson: () => ipcRenderer.invoke('data:import'),
  getStoragePath: () => ipcRenderer.invoke('app:getStoragePath')
});
