import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SumikotoDesktopAPI } from '../types/platform';
import {
  STORAGE_LS_PREFIX,
  createElectronPlatformAdapter,
  createWebDevPlatformAdapter,
  getPlatform,
  resetPlatform,
  setPlatform,
} from './index';

function makeMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null,
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    removeItem: (k: string) => {
      data.delete(k);
    },
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
}

function makeMinimalDesktopApi(overrides: Partial<SumikotoDesktopAPI> = {}): SumikotoDesktopAPI {
  return {
    isDesktop: true,
    readSave: vi.fn(async () => null),
    writeSave: vi.fn(async () => true),
    openDeckFileDialog: vi.fn(async () => null),
    parseApkg: vi.fn(async () => ({ ok: false as const, error: 'none' })),
    saveExportFile: vi.fn(async () => true),
    setFullscreen: vi.fn(async () => true),
    isFullscreen: vi.fn(async () => false),
    setResolution: vi.fn(async () => true),
    setPreventSleep: vi.fn(async () => true),
    quitApp: vi.fn(async () => undefined),
    ...overrides,
  };
}

afterEach(() => {
  resetPlatform();
  delete (window as unknown as { sumikotoAPI?: unknown }).sumikotoAPI;
  vi.restoreAllMocks();
});

describe('createElectronPlatformAdapter', () => {
  it('delegates all ports to the desktop API when methods are provided', async () => {
    const unsubStream = vi.fn();
    const unsubOverlay = vi.fn();
    const api = makeMinimalDesktopApi({
      readSave: vi.fn(async () => ({ ok: 1 }) as unknown as never),
      recognizeHandwriting: vi.fn(async () => ['水']),
      aiFetch: vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', text: 'hi' })),
      aiStreamStart: vi.fn(async () => ({ ok: true, streamId: 's1' })),
      aiStreamAbort: vi.fn(async () => true),
      onAiStreamEvent: vi.fn(() => unsubStream),
      discoverLocalAi: vi.fn(async () => [
        { provider: 'ollama' as const, baseUrl: 'http://x', models: [] },
      ]),
      lookupJaWordsBatch: vi.fn(async () => ({ ok: true, entries: {} })),
      searchWeb: vi.fn(async () => ({ ok: true, results: [] })),
      readWebPages: vi.fn(async () => ({ ok: true, pages: [] })),
      warmupStt: vi.fn(async () => ({ ok: true, available: true })),
      transcribeAudio: vi.fn(async () => ({ ok: true, text: 'hola' })),
      sttStreamChunk: vi.fn(async () => ({ ok: true, state: 'final' as const, text: 'hi' })),
      sttStreamReset: vi.fn(async () => ({ ok: true })),
      canSilentSystemLoopback: vi.fn(async () => true),
      sttSetConfig: vi.fn(async () => ({ ok: true })),
      sttSetScreenContext: vi.fn(async () => ({ ok: true })),
      ttsJa: vi.fn(async () => ({ ok: true, dataUrl: 'data:audio/mp3;base64,AA' })),
      ttsSpeak: vi.fn(async () => ({ ok: true, dataUrl: 'data:audio/mp3;base64,BB' })),
      listScreenSources: vi.fn(async () => [{ id: 'scr1', name: 'Main' }]),
      selectScreenSource: vi.fn(async () => true),
      setSubtitleOverlayVisible: vi.fn(async () => true),
      updateSubtitleOverlay: vi.fn(),
      onSubtitleOverlayAction: vi.fn(() => unsubOverlay),
      openExternal: vi.fn(async () => true),
    });

    const store = makeMemoryStorage();
    const p = createElectronPlatformAdapter(api, store);

    expect(p.window.isDesktop).toBe(true);
    expect(await p.storage.read('k')).toEqual({ ok: 1 });
    expect(p.storage.writeSync('sync', { a: 2 })).toBe(true);
    expect(p.storage.readSync('sync')).toEqual({ a: 2 });
    expect(await p.handwriting.recognize({ width: 280, height: 280, ink: [] })).toEqual(['水']);
    expect((await p.aiTransport.fetch({ url: 'https://x' })).text).toBe('hi');
    expect((await p.aiTransport.streamStart({ url: 'https://x' })).streamId).toBe('s1');
    expect(await p.aiTransport.streamAbort('s1')).toBe(true);
    expect(p.aiTransport.onStreamEvent(vi.fn())).toBe(unsubStream);
    expect(await p.aiTransport.discoverLocal()).toHaveLength(1);
    expect((await p.stt.transcribe({ audioBase64: 'AA' })).text).toBe('hola');
    expect(await p.stt.canSilentSystemLoopback()).toBe(true);
    expect((await p.tts.speakJa('水')).ok).toBe(true);
    expect((await p.tts.speak('hola', 'es')).ok).toBe(true);
    expect(await p.screenOverlay.listScreenSources()).toEqual([{ id: 'scr1', name: 'Main' }]);
    expect(p.screenOverlay.onSubtitleOverlayAction(vi.fn())).toBe(unsubOverlay);
    expect(await p.window.openExternal('https://example.com')).toBe(true);
  });

  it('returns safe defaults when optional desktop API methods are omitted', async () => {
    const p = createElectronPlatformAdapter(makeMinimalDesktopApi(), null);

    expect(p.storage.readSync('x')).toBeNull();
    expect(p.storage.writeSync('x', 1)).toBe(false);
    expect(await p.handwriting.recognize({ width: 280, height: 280, ink: [] })).toBeNull();
    expect((await p.aiTransport.fetch({ url: 'https://x' })).ok).toBe(false);
    expect(await p.aiTransport.discoverLocal()).toEqual([]);
    expect(await p.stt.canSilentSystemLoopback()).toBe(false);
    expect(await p.screenOverlay.listScreenSources()).toEqual([]);
    expect(await p.window.openExternal('https://example.com')).toBe(false);
    expect(() => p.aiTransport.onStreamEvent(vi.fn())()).not.toThrow();
    expect(() => p.screenOverlay.onSubtitleOverlayAction(vi.fn())()).not.toThrow();
  });
});

describe('createWebDevPlatformAdapter', () => {
  it('reads and writes prefixed localStorage safely including corrupt JSON and quota errors', async () => {
    const store = makeMemoryStorage();
    const p = createWebDevPlatformAdapter({ storage: store, fetchFn: vi.fn() });

    expect(await p.storage.write('opts', { muted: true })).toBe(true);
    expect(store.getItem(`${STORAGE_LS_PREFIX}opts`)).toBe('{"muted":true}');
    expect(await p.storage.read('opts')).toEqual({ muted: true });

    store.setItem(`${STORAGE_LS_PREFIX}bad`, '{not-json');
    expect(p.storage.readSync('bad')).toBeNull();

    const throwingStore: Storage = {
      ...store,
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
    };
    const pQuota = createWebDevPlatformAdapter({ storage: throwingStore, fetchFn: vi.fn() });
    expect(pQuota.storage.writeSync('k', 'v')).toBe(false);
  });

  it('calls web dev proxy routes for handwriting, AI transport, STT, and TTS', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s === '/api/handwriting') {
        return { ok: true, json: async () => ['SUCCESS', [['', ['水', '氷']]]] } as Response;
      }
      if (s === 'https://text.test') {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'content-type': 'text/plain' }),
          text: async () => 'hello',
        } as Response;
      }
      if (s === 'https://bin.test') {
        const bytes = new Uint8Array([65, 66, 67]);
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'content-type': 'application/octet-stream' }),
          arrayBuffer: async () => bytes.buffer,
        } as Response;
      }
      return { ok: true, json: async () => ({ ok: true }) } as Response;
    });

    const openUrl = vi.fn();
    const p = createWebDevPlatformAdapter({
      fetchFn: fetchMock as unknown as typeof fetch,
      storage: makeMemoryStorage(),
      openUrl,
    });

    expect(p.window.isDesktop).toBe(false);
    expect(await p.window.openExternal('https://example.com')).toBe(true);
    expect(openUrl).toHaveBeenCalledWith('https://example.com/');
    expect((await p.fileDialog.parseApkg({})).ok).toBe(false);

    expect(await p.handwriting.recognize({ width: 280, height: 280, ink: [] })).toEqual([
      '水',
      '氷',
    ]);
    expect((await p.aiTransport.fetch({ url: 'https://text.test' })).text).toBe('hello');
    expect(
      (await p.aiTransport.fetch({ url: 'https://bin.test', responseType: 'base64' })).base64,
    ).toBe(btoa('ABC'));

    await p.aiTransport.lookupJaWordsBatch(['水']);
    await p.aiTransport.searchWeb('kanji');
    await p.aiTransport.readWebPages(['https://example.com']);
    await p.stt.warmup();
    await p.stt.transcribe({ audioBase64: 'AA' });
    await p.stt.streamChunk({ pcm16Base64: 'AA' });
    await p.stt.streamReset('mic');
    await p.stt.setConfig({ quality: 'fast' });
    await p.stt.setScreenContext({ contextWords: ['水'] });
    await p.tts.speakJa('水');
    await p.tts.speak('hola', 'es');

    const calledUrls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calledUrls).toEqual(
      expect.arrayContaining([
        '/api/handwriting',
        '/api/dict-ja',
        '/api/web-search',
        '/api/web-read',
        '/api/stt-warmup',
        '/api/stt',
        '/api/stt-stream',
        '/api/stt-reset',
        '/api/stt-config',
        '/api/stt-screen-context',
        '/api/tts-ja',
        '/api/tts',
      ]),
    );
  });

  it('degrades gracefully when fetch fails or returns non-OK', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('network down');
    });
    const p = createWebDevPlatformAdapter({
      fetchFn: fetchMock as unknown as typeof fetch,
      storage: null,
    });

    expect(await p.handwriting.recognize({ width: 280, height: 280, ink: [] })).toBeNull();
    expect(await p.aiTransport.fetch({ url: 'https://fail.test' })).toMatchObject({
      ok: false,
      error: 'network down',
    });
    expect((await p.stt.transcribe({ audioBase64: 'AA' })).ok).toBe(false);
    expect((await p.tts.speakJa('水')).ok).toBe(false);
  });
});

describe('platform DI container', () => {
  it('auto-selects web vs Electron adapter, supports setPlatform, and resets cleanly', () => {
    expect(getPlatform().window.isDesktop).toBe(false);

    resetPlatform();
    (window as unknown as { sumikotoAPI: SumikotoDesktopAPI }).sumikotoAPI =
      makeMinimalDesktopApi();
    expect(getPlatform().window.isDesktop).toBe(true);

    const custom = createWebDevPlatformAdapter({ storage: makeMemoryStorage() });
    setPlatform(custom);
    expect(getPlatform()).toBe(custom);

    resetPlatform();
    expect(getPlatform().window.isDesktop).toBe(true);
  });
});
