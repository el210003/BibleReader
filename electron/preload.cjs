const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getCatalog: () => ipcRenderer.invoke('catalog:get'),
  getBooks: (args) => ipcRenderer.invoke('scripture:books', args),
  getChapter: (args) => ipcRenderer.invoke('scripture:chapter', args),
  speak: (args) => ipcRenderer.invoke('tts:speak', args),
  dictLookup: (args) => ipcRenderer.invoke('dict:lookup', args),
  dictConfig: () => ipcRenderer.invoke('dict:config'),
  cacheStats: () => ipcRenderer.invoke('cache:stats'),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
});
