import type { SumikotoDesktopAPI, WindowDisplayState } from '../types/platform';
import type { PlatformServices } from './ports';
import { STORAGE_LS_PREFIX } from './webDevAdapter';

const DEFAULT_WINDOW_STATE: WindowDisplayState = {
  displayMode: 'windowed',
  isBorderlessFloating: false,
  showCustomWindowBar: false,
};

function readLocalSync<T>(storage: Storage | null, key: string): T | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${STORAGE_LS_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocalSync(storage: Storage | null, key: string, data: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(`${STORAGE_LS_PREFIX}${key}`, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function createElectronPlatformAdapter(
  api: SumikotoDesktopAPI,
  fallbackStorage?: Storage | null,
): PlatformServices {
  const localStore =
    fallbackStorage !== undefined
      ? fallbackStorage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;

  return {
    storage: {
      read: <T>(key: string) => api.readSave<T>(key),
      write: (key: string, data: unknown) => api.writeSave(key, data),
      readSync: <T>(key: string) => readLocalSync<T>(localStore, key),
      writeSync: (key: string, data: unknown) => writeLocalSync(localStore, key, data),
    },
    window: {
      isDesktop: Boolean(api.isDesktop),
      getDisplay: () =>
        api.getWindowDisplay ? api.getWindowDisplay() : Promise.resolve(DEFAULT_WINDOW_STATE),
      applyDisplay: (payload) =>
        api.applyWindowDisplay
          ? api.applyWindowDisplay(payload)
          : Promise.resolve(DEFAULT_WINDOW_STATE),
      setFullscreen: (value) => api.setFullscreen(value),
      isFullscreen: () => api.isFullscreen(),
      toggleFullscreen: () =>
        api.toggleFullscreen ? api.toggleFullscreen() : Promise.resolve(DEFAULT_WINDOW_STATE),
      setResolution: (width, height) => api.setResolution(width, height),
      minimize: () => (api.minimizeWindow ? api.minimizeWindow() : Promise.resolve(false)),
      setPreventSleep: (enabled) => api.setPreventSleep(enabled),
      openExternal: (url) => (api.openExternal ? api.openExternal(url) : Promise.resolve(false)),
      quit: () => api.quitApp(),
    },
    fileDialog: {
      openDeckFile: () => api.openDeckFileDialog(),
      parseApkg: (payload) => api.parseApkg(payload),
      saveExportFile: (payload) => api.saveExportFile(payload),
    },
    handwriting: {
      recognize: (payload) =>
        api.recognizeHandwriting ? api.recognizeHandwriting(payload) : Promise.resolve(null),
    },
    aiTransport: {
      fetch: (payload) =>
        api.aiFetch
          ? api.aiFetch(payload)
          : Promise.resolve({
              ok: false,
              status: 0,
              statusText: 'Unavailable',
              error: 'aiFetch no disponible',
            }),
      streamStart: (payload) =>
        api.aiStreamStart
          ? api.aiStreamStart(payload)
          : Promise.resolve({ ok: false, error: 'aiStreamStart no disponible' }),
      streamAbort: (streamId) =>
        api.aiStreamAbort ? api.aiStreamAbort(streamId) : Promise.resolve(false),
      onStreamEvent: (cb) => (api.onAiStreamEvent ? api.onAiStreamEvent(cb) : () => {}),
      discoverLocal: (customBaseUrl) =>
        api.discoverLocalAi ? api.discoverLocalAi(customBaseUrl) : Promise.resolve([]),
      lookupJaWordsBatch: (words) =>
        api.lookupJaWordsBatch ? api.lookupJaWordsBatch(words) : Promise.resolve({ ok: false }),
      searchWeb: (query, opts) =>
        api.searchWeb
          ? api.searchWeb(query, opts)
          : Promise.resolve({ ok: false, results: [], error: 'searchWeb no disponible' }),
      readWebPages: (urls, query) =>
        api.readWebPages
          ? api.readWebPages(urls, query)
          : Promise.resolve({ ok: false, pages: [] }),
    },
    stt: {
      warmup: () => (api.warmupStt ? api.warmupStt() : Promise.resolve({ ok: false })),
      transcribe: (payload) =>
        api.transcribeAudio
          ? api.transcribeAudio(payload)
          : Promise.resolve({ ok: false, text: '', error: 'transcribeAudio no disponible' }),
      streamChunk: (payload) =>
        api.sttStreamChunk
          ? api.sttStreamChunk(payload)
          : Promise.resolve({ ok: false, state: 'idle', error: 'sttStreamChunk no disponible' }),
      streamReset: (channel) =>
        api.sttStreamReset ? api.sttStreamReset(channel) : Promise.resolve({ ok: false }),
      canSilentSystemLoopback: () =>
        api.canSilentSystemLoopback ? api.canSilentSystemLoopback() : Promise.resolve(false),
      setConfig: (payload) =>
        api.sttSetConfig
          ? api.sttSetConfig(payload)
          : Promise.resolve({ ok: false, error: 'sttSetConfig no disponible' }),
      pickModelDialog: () =>
        api.pickSttModelDialog ? api.pickSttModelDialog() : Promise.resolve(null),
      inspectModelPath: (rawPath) =>
        api.inspectSttModelPath
          ? api.inspectSttModelPath(rawPath)
          : Promise.resolve({ exists: false, path: rawPath }),
      setScreenContext: (payload) =>
        api.sttSetScreenContext ? api.sttSetScreenContext(payload) : Promise.resolve({ ok: false }),
    },
    tts: {
      speakJa: (text) => (api.ttsJa ? api.ttsJa(text) : Promise.resolve({ ok: false })),
      speak: (text, lang) =>
        api.ttsSpeak ? api.ttsSpeak(text, lang) : Promise.resolve({ ok: false }),
    },
    screenOverlay: {
      listScreenSources: () =>
        api.listScreenSources ? api.listScreenSources() : Promise.resolve([]),
      selectScreenSource: (sourceId) =>
        api.selectScreenSource ? api.selectScreenSource(sourceId) : Promise.resolve(false),
      setSubtitleOverlayVisible: (visible) =>
        api.setSubtitleOverlayVisible
          ? api.setSubtitleOverlayVisible(visible)
          : Promise.resolve(false),
      updateSubtitleOverlay: (payload) => {
        api.updateSubtitleOverlay?.(payload);
      },
      onSubtitleOverlayAction: (cb) =>
        api.onSubtitleOverlayAction ? api.onSubtitleOverlayAction(cb) : () => {},
    },
  };
}
