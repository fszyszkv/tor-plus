const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('torPlus', {
  newTab: (url) => ipcRenderer.send('tab:new', url),
  switchTab: (id) => ipcRenderer.send('tab:switch', id),
  closeTab: (id) => ipcRenderer.send('tab:close', id),
  navigate: (input) => ipcRenderer.send('tab:navigate', input),
  goBack: () => ipcRenderer.send('tab:back'),
  goForward: () => ipcRenderer.send('tab:forward'),
  reload: () => ipcRenderer.send('tab:reload'),
  goHome: () => ipcRenderer.send('tab:home'),
  burnSession: () => ipcRenderer.invoke('session:burn'),
  openMenu: () => ipcRenderer.send('app:open-menu'),

  toggleNetworkPanel: (open) => ipcRenderer.send('net:panel-toggle', open),
  applyNetworkConfig: (config) => ipcRenderer.invoke('net:apply', config),
  newTorCircuit: () => ipcRenderer.invoke('net:new-circuit'),
  pickWgConfigFile: () => ipcRenderer.invoke('net:pick-wg-file'),

  onStateUpdate: (cb) => ipcRenderer.on('tabs:state', (_, state) => cb(state)),
  onTorProgress: (cb) => ipcRenderer.on('tor:progress', (_, data) => cb(data)),
  onTorReady: (cb) => ipcRenderer.on('tor:ready', () => cb()),
  onTorError: (cb) => ipcRenderer.on('tor:error', (_, msg) => cb(msg)),
  onFocusUrl: (cb) => ipcRenderer.on('ui:focus-url', () => cb()),
  onToggleNetPanel: (cb) => ipcRenderer.on('ui:toggle-net-panel', () => cb()),
  onCircuitReset: (cb) => ipcRenderer.on('ui:circuit-reset', (_, data) => cb(data))
});
