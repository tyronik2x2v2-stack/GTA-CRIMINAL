// Мост между клиентом игры (www/) и ПК-оболочкой Electron.
// Клиент видит только безопасный объект window.crpDesktop — без доступа к Node.
const { contextBridge, ipcRenderer } = require('electron');

const api = {
  isDesktop: true,
  platform: process.platform,           // win32 | darwin | linux
  versions: { electron: process.versions.electron },
  serverInfo: () => ipcRenderer.invoke('crp:server-info'),
  openServerWindow: () => ipcRenderer.invoke('crp:open-server-window'),
  toggleFullscreen: () => ipcRenderer.invoke('crp:window', 'fullscreen'),
  toggleDevTools: () => ipcRenderer.invoke('crp:window', 'devtools'),
  reload: () => ipcRenderer.invoke('crp:window', 'reload'),
  onOpenHints: (fn) => ipcRenderer.on('crp:open-hints', () => fn()),
};

contextBridge.exposeInMainWorld('crpDesktop', api);
