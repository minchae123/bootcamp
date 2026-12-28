'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('plc', {
  hello: () => ipcRenderer.invoke('plc:hello'),
  cmd: (c) => ipcRenderer.invoke('plc:cmd', c),
  csv: () => ipcRenderer.invoke('file:csv'),
  onPacket: (fn) => { ipcRenderer.on('plc:packet', (_e, p) => fn(p)); },
});
