const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getServerUrl: () => ipcRenderer.invoke('get-server-url'),
  onServerLog: callback => {
    // Placeholder for future IPC
  }
});

// Expose a minimal electron API for the frontend
window.electron = {
  getServerUrl: () => ipcRenderer.sendSync('get-server-url')
};