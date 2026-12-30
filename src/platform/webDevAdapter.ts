import { uint8ToBase64 } from '../shared/audioEncoding';
import type { AiFetchResult, SttStreamChunkResult, SttTranscribeResult } from '../types/ai';
import type { WindowDisplayState } from '../types/platform';
import type { PlatformServices } from './ports';

export const STORAGE_LS_PREFIX = 'sumikoto_';

export interface WebDevAdapterDeps {
  fetchFn?: typeof fetch;
  storage?: Storage | null;
  openUrl?: (url: string) => void;
}

const WEB_WINDOW_STATE: WindowDisplayState = {
  displayMode: 'windowed',
  isBorderlessFloating: false,
  showCustomWindowBar: false,
};

async function postJson<T>(
  fetchFn: typeof fetch | undefined,
  url: string,
  body: unknown,
  fallback: T,
): Promise<T> {
  if (!fetchFn) return fallback;
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

export function createWebDevPlatformAdapter(deps: WebDevAdapterDeps = {}): PlatformServices {
  const fetchFn =
    deps.fetchFn ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  const store =
    deps.storage !== undefined
      ? deps.storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  const openUrl =
    deps.openUrl ??
    ((url: string) => {
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    });

  const readSync = <T>(key: string): T | null => {
    if (!store) return null;
    try {
      const raw = store.getItem(`${STORAGE_LS_PREFIX}${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  };

  const writeSync = (key: string, data: unknown): boolean => {
    if (!store) return false;
    try {
      store.setItem(`${STORAGE_LS_PREFIX}${key}`, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  };

  return {
    storage: {
      read: async <T>(key: string) => readSync<T>(key),
      write: async (key: string, data: unknown) => writeSync(key, data),
      readSync,
      writeSync,
    },
    window: {
      isDesktop: false,
      getDisplay: async () => WEB_WINDOW_STATE,
      applyDisplay: async () => WEB_WINDOW_STATE,
      setFullscreen: async () => false,
      isFullscreen: async () => false,
      toggleFullscreen: async () => WEB_WINDOW_STATE,
      setResolution: async () => false,
      minimize: async () => false,
      setPreventSleep: async () => false,
      openExternal: async (url) => {
        try {
          const parsed = new URL(String(url || ''));
          if (parsed.protocol !== 'https:') return false;
          openUrl(parsed.toString());
          return true;
        } catch {
          return false;
        }
      },
      quit: async () => {},
    },
    fileDialog: {
      openDeckFile: async () => null,
      parseApkg: async () => ({
        ok: false,
        error: 'Solo disponible en la app de escritorio.',
      }),
      saveExportFile: async () => false,
    },
    handwriting: {
      recognize: async (payload) => {
        if (!fetchFn) return null;
        try {
          const res = await fetchFn('/api/handwriting', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              options: 'enable_pre_space',
              requests: [
                {
                  writing_guide: {
                    writing_area_width: payload.width,
                    writing_area_height: payload.height,
                  },
                  ink: payload.ink,
                  language: 'ja',
                  itc: 'ja-t-i0-handwrit',
                },
              ],
            }),
          });
          if (!res.ok) return null;
          const json = (await res.json()) as unknown[];
          const candidateGroup = json?.[1] as unknown[] | undefined;
          const firstEntry = candidateGroup?.[0] as unknown[] | undefined;
          const list = firstEntry?.[1];
          return Array.isArray(list) ? (list as string[]) : null;
        } catch {
          return null;
        }
      },
    },
    aiTransport: {
      fetch: async (payload): Promise<AiFetchResult> => {
        if (!fetchFn) {
          return {
            ok: false,
            status: 0,
            statusText: 'Unavailable',
            error: 'fetch no disponible',
          };
        }
        const controller = payload.timeoutMs ? new AbortController() : undefined;
        const timer =
          controller && payload.timeoutMs
            ? globalThis.setTimeout(() => controller.abort(), payload.timeoutMs)
            : undefined;
        try {
          const res = await fetchFn(payload.url, {
            method: payload.method ?? 'GET',
            headers: payload.headers,
            body: payload.body,
            signal: controller?.signal,
          });
          const contentType = res.headers?.get('content-type') ?? undefined;
          if (payload.responseType === 'base64') {
            const buf = await res.arrayBuffer();
            return {
              ok: res.ok,
              status: res.status,
              statusText: res.statusText,
              base64: uint8ToBase64(new Uint8Array(buf)),
              contentType,
            };
          }
          const text = await res.text();
          return {
            ok: res.ok,
            status: res.status,
            statusText: res.statusText,
            text,
            contentType,
          };
        } catch (err) {
          return {
            ok: false,
            status: 0,
            statusText: 'Error',
            error: err instanceof Error ? err.message : 'Error de red',
          };
        } finally {
          if (timer !== undefined) globalThis.clearTimeout(timer);
        }
      },
      streamStart: async () => ({
        ok: false,
        error: 'Streaming IPC no disponible en modo web',
      }),
      streamAbort: async () => false,
      onStreamEvent: () => () => {},
      discoverLocal: async () => [],
      lookupJaWordsBatch: (words) => postJson(fetchFn, '/api/dict-ja', { words }, { ok: false }),
      searchWeb: (query, opts) =>
        postJson(fetchFn, '/api/web-search', { query, ...opts }, { ok: false, results: [] }),
      readWebPages: (urls, query) =>
        postJson(fetchFn, '/api/web-read', { urls, query }, { ok: false, pages: [] }),
    },
    stt: {
      warmup: () => postJson(fetchFn, '/api/stt-warmup', {}, { ok: false }),
      transcribe: (payload) =>
        postJson<SttTranscribeResult>(fetchFn, '/api/stt', payload, {
          ok: false,
          text: '',
          error: 'STT no disponible',
        }),
      streamChunk: (payload) =>
        postJson<SttStreamChunkResult>(fetchFn, '/api/stt-stream', payload, {
          ok: false,
          state: 'idle',
          error: 'STT stream no disponible',
        }),
      streamReset: (channel) => postJson(fetchFn, '/api/stt-reset', { channel }, { ok: false }),
      canSilentSystemLoopback: async () => false,
      setConfig: (payload) => postJson(fetchFn, '/api/stt-config', payload, { ok: false }),
      pickModelDialog: async () => null,
      inspectModelPath: async (rawPath) => ({ exists: false, path: rawPath }),
      setScreenContext: (payload) =>
        postJson(fetchFn, '/api/stt-screen-context', payload, { ok: false }),
    },
    tts: {
      speakJa: (text) => postJson(fetchFn, '/api/tts-ja', { text }, { ok: false }),
      speak: (text, lang) => postJson(fetchFn, '/api/tts', { text, lang }, { ok: false }),
    },
    screenOverlay: {
      listScreenSources: async () => [],
      selectScreenSource: async () => false,
      setSubtitleOverlayVisible: async () => false,
      updateSubtitleOverlay: () => {},
      onSubtitleOverlayAction: () => () => {},
    },
  };
}
