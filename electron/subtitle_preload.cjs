const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sumikotoOverlay', {
  platform: process.platform,
  supportsNativeShape: process.platform === 'win32' || process.platform === 'linux',
  onData: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('overlay:data', listener);
    return () => {
      ipcRenderer.removeListener('overlay:data', listener);
    };
  },
  setInteractive: (interactive) => {
    ipcRenderer.send('overlay:setInteractive', Boolean(interactive));
  },
  setShape: (rects) => {
    if (Array.isArray(rects)) {
      ipcRenderer.send('overlay:setShape', rects);
    }
  },
  moveBy: (dx, dy) => {
    ipcRenderer.send('overlay:moveBy', {
      dx: Number(dx) || 0,
      dy: Number(dy) || 0,
    });
  },
  sendAction: (action) => {
    if (
      action === 'prev' ||
      action === 'next' ||
      action === 'close' ||
      (typeof action === 'string' &&
        action.startsWith('lookup:') &&
        action.length > 7 &&
        action.length <= 36)
    ) {
      ipcRenderer.send('overlay:action', action);
    }
  },
});
