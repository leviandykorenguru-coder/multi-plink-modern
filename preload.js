const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('appApi', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (data) => ipcRenderer.invoke('settings:save', data),
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  activateProfile: (name) => ipcRenderer.invoke('profiles:activate', name),
  restoreDefaults: () => ipcRenderer.invoke('profiles:restore-defaults'),
  deleteProfile: (name) => ipcRenderer.invoke('profiles:delete', name),
  saveCustom: (data) => ipcRenderer.invoke('profiles:save-custom', data),
  importLink: (url) => ipcRenderer.invoke('profiles:import-link', url),
  chooseFiles: (credentials) => ipcRenderer.invoke('profiles:choose-files', credentials),
  importQr: () => ipcRenderer.invoke('profiles:import-qr'),
  createSsh: (account) => ipcRenderer.invoke('profiles:create-ssh', account),
  validateProfile: (name) => ipcRenderer.invoke('profiles:validate', name),
  openProfilesFolder: () => ipcRenderer.invoke('profiles:open-folder'),
  startCore: () => ipcRenderer.invoke('core:start'),
  stopCore: () => ipcRenderer.invoke('core:stop'),
  coreStatus: () => ipcRenderer.invoke('core:status'),
  coreLogs: () => ipcRenderer.invoke('core:logs'),
  copyLogs: () => ipcRenderer.invoke('core:copy-logs'),
  onLog: (handler) => ipcRenderer.on('core:log', (_, line) => handler(line)),
});
