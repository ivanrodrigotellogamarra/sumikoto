const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sumikotoAPI', {
  isDesktop: true,
  readSave: (key) => ipcRenderer.invoke('storage:read', key),
  writeSave: (key, data) => ipcRenderer.invoke('storage:write', key, data),
  openDeckFileDialog: () => ipcRenderer.invoke('deck:openFileDialog'),
  parseApkg: (payload) => ipcRenderer.invoke('deck:parseApkg', payload),
  saveExportFile: (payload) => ipcRenderer.invoke('deck:saveExportFile', payload),
  setFullscreen: (value) => ipcRenderer.invoke('window:setFullscreen', value),
  isFullscreen: () => ipcRenderer.invoke('window:isFullscreen'),
  setResolution: (width, height) => ipcRenderer.invoke('window:setResolution', width, height),
  applyWindowDisplay: (payload) => ipcRenderer.invoke('window:applyDisplay', payload),
  getWindowDisplay: () => ipcRenderer.invoke('window:getDisplay'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggleFullscreen'),
  setPreventSleep: (enabled) => ipcRenderer.invoke('power:setPreventSleep', enabled),
  recognizeHandwriting: (payload) => ipcRenderer.invoke('handwriting:recognize', payload),
  aiFetch: (payload) => ipcRenderer.invoke('ai:fetch', payload),
  aiStreamStart: (payload) => ipcRenderer.invoke('ai:streamStart', payload),
  aiStreamAbort: (streamId) => ipcRenderer.invoke('ai:streamAbort', streamId),
  onAiStreamEvent: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on('ai:streamEvent', listener);
    return () => {
      ipcRenderer.removeListener('ai:streamEvent', listener);
    };
  },
  ttsJa: (text) => ipcRenderer.invoke('tts:ja', text),
  ttsSpeak: (text, lang) => ipcRenderer.invoke('tts:speak', { text, lang }),
  lookupJaWordsBatch: (words) => ipcRenderer.invoke('dict:lookupJaBatch', words),
  searchWeb: (query, opts) => ipcRenderer.invoke('web:search', query, opts),
  readWebPages: (urls, query) => ipcRenderer.invoke('web:readPages', urls, query),
  transcribeAudio: (payload) => ipcRenderer.invoke('stt:transcribe', payload),
  sttStreamChunk: (payload) => ipcRenderer.invoke('stt:streamChunk', payload),
  sttStreamReset: (channel) => ipcRenderer.invoke('stt:streamReset', { channel }),
  canSilentSystemLoopback: () => ipcRenderer.invoke('stt:canSilentLoopback'),
  sttSetConfig: (payload) => ipcRenderer.invoke('stt:setConfig', payload),
  pickSttModelDialog: () => ipcRenderer.invoke('stt:pickModelDialog'),
  inspectSttModelPath: (rawPath) => ipcRenderer.invoke('stt:inspectModelPath', rawPath),
  sttSetScreenContext: (payload) => ipcRenderer.invoke('stt:setScreenContext', payload),
  warmupStt: () => ipcRenderer.invoke('stt:warmup'),
  listScreenSources: () => ipcRenderer.invoke('screen:listSources'),
  selectScreenSource: (sourceId) => ipcRenderer.invoke('screen:selectSource', sourceId),
  setSubtitleOverlayVisible: (visible) =>
    ipcRenderer.invoke('subtitleOverlay:setVisible', Boolean(visible)),
  updateSubtitleOverlay: (payload) => ipcRenderer.send('subtitleOverlay:update', payload),
  onSubtitleOverlayAction: (cb) => {
    const listener = (_event, action) => cb(action);
    ipcRenderer.on('subtitleOverlay:action', listener);
    return () => {
      ipcRenderer.removeListener('subtitleOverlay:action', listener);
    };
  },
  discoverLocalAi: (customBaseUrl) => ipcRenderer.invoke('ai:discoverLocal', customBaseUrl),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  quitApp: () => ipcRenderer.invoke('app:quit'),
});
