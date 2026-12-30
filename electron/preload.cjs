const { contextBridge, ipcRenderer } = require('electron');

// All that the page and the app share. Everything else goes through the server.
contextBridge.exposeInMainWorld('agentHood', {
  chooseFolder: (current) => ipcRenderer.invoke('choose-folder', current),
  onOpenAgent: (open) => ipcRenderer.on('open-agent', (event, name) => open(name)),
});
