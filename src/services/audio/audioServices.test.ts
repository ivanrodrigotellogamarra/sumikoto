import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine as coreSoundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS } from '../../core/storage';
import type { AppOptions } from '../../types/app';
import {
  AudioContextManager,
  BgmPlayer,
  SfxPlayer,
  SoundEngine,
  TtsOrchestrator,
  detectTtsLang,
  normalizeElapsedTimestampsForTts,
  splitBilingualSegments,
  splitLongChunk,
} from './index';

function makeOptions(overrides: Partial<AppOptions> = {}): AppOptions {
  return {
    ...DEFAULT_OPTIONS,
    muted: false,
    sfxVolume: 0.8,
    musicVolume: 0.5,
    voiceVolume: 0.9,
    ...overrides,
  };
}

interface MockAudioContextHandle {
  ctx: AudioContext;
  createOscillator: ReturnType<typeof vi.fn>;
  createBufferSource: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  AudioContextCtor: ReturnType<typeof vi.fn>;
}

function installMockAudioContext(): MockAudioContextHandle {
  const setTargetAtTime = vi.fn();
  const makeAudioParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime,
  });

  const makeGainNode = () => ({
    gain: makeAudioParam(1),
    connect: vi.fn(),
  });

  const makeFilterNode = () => ({
    type: 'lowpass',
    frequency: makeAudioParam(1000),
    Q: makeAudioParam(1),
    connect: vi.fn(),
  });

  const createOscillator = vi.fn(() => ({
    type: 'sine',
    frequency: makeAudioParam(440),
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));

  const createBufferSource = vi.fn(() => ({
    buffer: null as AudioBuffer | null,
    loop: false,
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));

  const createGain = vi.fn(makeGainNode);

  const ctx = {
    state: 'running',
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const chData = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        sampleRate,
        length,
        numberOfChannels: channels,
        getChannelData: (ch: number) => chData[ch],
      };
    }),
    createConvolver: vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(makeFilterNode),
    createOscillator,
    createBufferSource,
    createGain,
  } as unknown as AudioContext;

  const AudioContextCtor = vi.fn(() => ctx);
  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    writable: true,
    value: AudioContextCtor,
  });

  return {
    ctx,
    createOscillator,
    createBufferSource,
    createGain,
    setTargetAtTime,
    AudioContextCtor,
  };
}

class FakeAudioElement {
  public volume = 1;
  public playbackRate = 1;
  public duration = 10;
  public currentTime = 0;
  public readyState = 1;
  public paused = false;
  public preservesPitch = false;
  public onended: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  public ontimeupdate: (() => void) | null = null;
  public onloadedmetadata: (() => void) | null = null;

  public constructor(public readonly src: string) {}

  public play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }

  public pause(): void {
    this.paused = true;
  }

  public emitEnded(): void {
    this.onended?.();
  }

  public emitError(): void {
    this.onerror?.();
  }

  public emitTimeUpdate(sec: number): void {
    this.currentTime = sec;
    this.ontimeupdate?.();
  }
}

describe('ttsTextUtils', () => {
  it('detects Japanese, Spanish, mixed (tie goes to ja), and punctuation fallback', () => {
    expect(detectTtsLang('こんにちは')).toBe('ja');
    expect(detectTtsLang('hola mundo')).toBe('es');
    expect(detectTtsLang('あa')).toBe('ja');
    expect(detectTtsLang('あab')).toBe('es');
    expect(detectTtsLang('123 !?')).toBe('ja');
    expect(detectTtsLang('123 !?', 'es')).toBe('es');
  });

  it('splits long text by sentence boundaries and hard-wraps oversized sentences', () => {
    expect(splitLongChunk('   ')).toEqual([]);
    expect(splitLongChunk('Hola mundo.', 40)).toEqual(['Hola mundo.']);
    expect(splitLongChunk('Primera frase. Segunda frase! Tercera frase?', 30)).toEqual([
      'Primera frase. Segunda frase!',
      'Tercera frase?',
    ]);
    expect(splitLongChunk('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('splits bilingual text into alternating segments while keeping punctuation attached', () => {
    expect(splitBilingualSegments('')).toEqual([]);
    expect(splitBilingualSegments('こんにちは世界')).toEqual([
      { text: 'こんにちは世界', lang: 'ja' },
    ]);
    expect(splitBilingualSegments('Hola mundo')).toEqual([{ text: 'Hola mundo', lang: 'es' }]);
    expect(splitBilingualSegments('Hola 水！ significa agua.')).toEqual([
      { text: 'Hola', lang: 'es' },
      { text: '水！', lang: 'ja' },
      { text: 'significa agua.', lang: 'es' },
    ]);
  });
});

describe('BgmPlayer', () => {
  const originalAudioContext = (window as unknown as { AudioContext?: unknown }).AudioContext;

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
  });

  it('computes music gain considering muted, callDucking, and volume scaling', () => {
    const manager = new AudioContextManager();
    let opts = makeOptions({ musicVolume: 0.5, muted: false });
    const bgm = new BgmPlayer(manager, () => opts);

    expect(bgm.getMusicGain()).toBeCloseTo(0.26);

    opts = makeOptions({ musicVolume: 0.5, muted: true });
    expect(bgm.getMusicGain()).toBe(0);

    opts = makeOptions({ musicVolume: 0.5, muted: false });
    bgm.setCallDucking(true);
    expect(bgm.getMusicGain()).toBe(0);
  });

  it('starts scheduler, ducks bus gain, and stops cleanly', () => {
    vi.useFakeTimers();
    const mock = installMockAudioContext();
    const manager = new AudioContextManager();
    const bgm = new BgmPlayer(manager, () => makeOptions({ musicVolume: 0.5 }));

    expect(bgm.isRunning()).toBe(false);
    bgm.start();
    expect(bgm.isRunning()).toBe(true);
    expect(mock.createOscillator).toHaveBeenCalled();

    bgm.setCallDucking(true);
    expect(mock.setTargetAtTime).toHaveBeenLastCalledWith(0, 0, 0.05);

    bgm.stop();
    expect(bgm.isRunning()).toBe(false);
  });
});

describe('SfxPlayer', () => {
  const originalAudioContext = (window as unknown as { AudioContext?: unknown }).AudioContext;

  afterEach(() => {
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
  });

  it('does not create an AudioContext when muted or sfxVolume is zero', () => {
    const mock = installMockAudioContext();
    const manager = new AudioContextManager();
    let opts = makeOptions({ muted: true, sfxVolume: 0.8 });
    const sfx = new SfxPlayer(manager, () => opts);

    sfx.playHover();
    sfx.playConfirm();
    expect(mock.AudioContextCtor).not.toHaveBeenCalled();

    opts = makeOptions({ muted: false, sfxVolume: 0 });
    sfx.playPageTurn();
    expect(mock.AudioContextCtor).not.toHaveBeenCalled();
  });

  it('plays all organic SFX without errors when volume is active', () => {
    const mock = installMockAudioContext();
    const manager = new AudioContextManager();
    const sfx = new SfxPlayer(manager, () => makeOptions({ sfxVolume: 0.7 }));

    expect(() => sfx.playHover()).not.toThrow();
    expect(() => sfx.playConfirm()).not.toThrow();
    expect(() => sfx.playCancel()).not.toThrow();
    expect(() => sfx.playWrong(false)).not.toThrow();
    expect(() => sfx.playWrong(true)).not.toThrow();
    expect(() => sfx.playDelete()).not.toThrow();
    expect(() => sfx.playKanjiTransform()).not.toThrow();
    expect(() => sfx.playKanaCorrect()).not.toThrow();
    expect(() => sfx.playPageTurn()).not.toThrow();

    expect(mock.createOscillator).toHaveBeenCalled();
    expect(mock.createBufferSource).toHaveBeenCalled();
  });
});

describe('TtsOrchestrator', () => {
  let createdAudios: FakeAudioElement[] = [];

  beforeEach(() => {
    createdAudios = [];
  });

  it('caches prefetchTts results and evicts oldest entry beyond LRU limit of 160', async () => {
    const fetchAudioUrl = vi.fn(async (text: string, lang: string) => `url:${lang}:${text}`);
    const tts = new TtsOrchestrator(() => makeOptions(), { fetchAudioUrl });

    const first = await tts.prefetchTts('水', 'ja');
    const second = await tts.prefetchTts('水', 'ja');
    expect(first).toBe('url:ja:水');
    expect(second).toBe('url:ja:水');
    expect(fetchAudioUrl).toHaveBeenCalledTimes(1);

    // Fill cache to 160 entries total (already has '水', add 159 more), then add 161st
    for (let i = 1; i <= 160; i += 1) {
      await tts.prefetchTts(`word-${i}`, 'ja');
    }
    expect(fetchAudioUrl).toHaveBeenCalledTimes(161);

    // '水' should have been evicted as oldest
    await tts.prefetchTts('水', 'ja');
    expect(fetchAudioUrl).toHaveBeenCalledTimes(162);
  });

  it('supports progress reporting, startFraction seek, rate clamping, and stopVoice abort', async () => {
    const tts = new TtsOrchestrator(() => makeOptions(), {
      createAudio: (url) => {
        const el = new FakeAudioElement(url);
        createdAudios.push(el);
        return el as unknown as HTMLAudioElement;
      },
    });

    const onProgress = vi.fn();
    const playPromise = tts.playUrlAsyncWithProgress('blob:test', 3.5, onProgress, 0.25);
    const audio = createdAudios[0];

    expect(audio.playbackRate).toBe(2.0);
    expect(audio.currentTime).toBeCloseTo(2.5);

    audio.emitTimeUpdate(5);
    expect(onProgress).toHaveBeenCalledWith(0.5, 5, 10);

    expect(tts.seekActiveAudioFraction(0.75)).toBe(true);
    expect(audio.currentTime).toBeCloseTo(7.5);

    tts.setActivePlaybackRate(0.2);
    expect(audio.playbackRate).toBe(0.5);

    tts.stopVoice();
    expect(await playPromise).toBe(false);
    expect(audio.paused).toBe(true);
  });

  it('plays bilingual segments sequentially and prefetches the next segment', async () => {
    const fetchAudioUrl = vi.fn(async (text: string, lang: string) => `url:${lang}:${text}`);
    const tts = new TtsOrchestrator(() => makeOptions(), {
      fetchAudioUrl,
      createAudio: (url) => {
        const el = new FakeAudioElement(url);
        createdAudios.push(el);
        queueMicrotask(() => el.emitEnded());
        return el as unknown as HTMLAudioElement;
      },
    });

    await tts.speakTextAsync('Hola 水', 1.0, { lang: 'auto' });
    expect(createdAudios.map((a) => a.src)).toEqual(['url:es:Hola', 'url:ja:水']);
    expect(fetchAudioUrl).toHaveBeenCalledWith('Hola', 'es');
    expect(fetchAudioUrl).toHaveBeenCalledWith('水', 'ja');
  });

  it('stops remaining bilingual segments when stopVoice is called mid-playback', async () => {
    const fetchAudioUrl = vi.fn(async (text: string, lang: string) => `url:${lang}:${text}`);
    const tts = new TtsOrchestrator(() => makeOptions(), {
      fetchAudioUrl,
      createAudio: (url) => {
        const el = new FakeAudioElement(url);
        createdAudios.push(el);
        return el as unknown as HTMLAudioElement;
      },
    });

    const promise = tts.speakTextAsync('Hola 水', 1.0, { lang: 'auto' });
    await vi.waitFor(() => expect(createdAudios.length).toBe(1));
    tts.stopVoice();
    await promise;
    expect(createdAudios.length).toBe(1);
  });

  it('plays customAudioDataUrl when provided, and strips furigana when falling back to TTS', async () => {
    const fetchAudioUrl = vi.fn(async (text: string, lang: string) => `url:${lang}:${text}`);
    const onEnsureContext = vi.fn();
    const tts = new TtsOrchestrator(() => makeOptions(), {
      onEnsureContext,
      fetchAudioUrl,
      createAudio: (url) => {
        const el = new FakeAudioElement(url);
        createdAudios.push(el);
        queueMicrotask(() => {
          if (url === 'data:audio/mp3;base64,BAD') {
            el.emitError();
          } else {
            el.emitEnded();
          }
        });
        return el as unknown as HTMLAudioElement;
      },
    });

    await tts.playWordAudioAsync('{水|みず}', 'data:audio/mp3;base64,OK', 1.0);
    expect(onEnsureContext).toHaveBeenCalled();
    expect(createdAudios[0].src).toBe('data:audio/mp3;base64,OK');
    expect(fetchAudioUrl).not.toHaveBeenCalled();

    await tts.playWordAudioAsync('{水|みず}', 'data:audio/mp3;base64,BAD', 1.0);
    expect(fetchAudioUrl).toHaveBeenCalledWith('みず', 'ja');
    expect(createdAudios[createdAudios.length - 1].src).toBe('url:ja:みず');
  });
});

describe('SoundEngine facade', () => {
  it('propagates options and callDucking and preserves core/audio public API', () => {
    const engine = new SoundEngine();
    engine.setOptions(makeOptions({ musicVolume: 0.5, muted: false }));
    expect(engine.bgm.getMusicGain()).toBeCloseTo(0.26);

    engine.setCallDucking(true);
    expect(engine.bgm.getMusicGain()).toBe(0);

    engine.setOptions(makeOptions({ musicVolume: 0.5, muted: true }));
    expect(engine.sfx.getGain()).toBe(0);

    const expectedMethods: (keyof SoundEngine)[] = [
      'setOptions',
      'setCallDucking',
      'startBgm',
      'stopBgm',
      'playHover',
      'playConfirm',
      'playCancel',
      'playWrong',
      'playDelete',
      'playKanjiTransform',
      'playKanaCorrect',
      'playPageTurn',
      'stopVoice',
      'prefetchTts',
      'prefetchJapaneseTts',
      'playUrlAsync',
      'playUrlAsyncWithProgress',
      'seekActiveAudioFraction',
      'setActivePlaybackRate',
      'pauseVoice',
      'resumeVoice',
      'speakSegmentFallbackAsync',
      'speakTextAsync',
      'speakJapaneseAsync',
      'playWordAudio',
      'playWordAudioAsync',
      'speakKana',
    ];
    for (const method of expectedMethods) {
      expect(typeof coreSoundEngine[method]).toBe('function');
    }
  });
});

describe('normalizeElapsedTimestampsForTts', () => {
  it('converts elapsed 00:SS timestamps and night clock hallucinations to Spanish seconds', () => {
    expect(normalizeElapsedTimestampsForTts('a las 00:12 de la noche')).toBe('al segundo 12');
    expect(normalizeElapsedTimestampsForTts('a las 0:00 de la madrugada')).toBe('al inicio');
    expect(normalizeElapsedTimestampsForTts('en 0:30 se ve el fallo')).toBe(
      'en el segundo 30 se ve el fallo',
    );
    expect(normalizeElapsedTimestampsForTts('[1:05] cambia de pantalla')).toBe(
      'minuto 1 con 5 segundos cambia de pantalla',
    );
    expect(normalizeElapsedTimestampsForTts('Tramo 00:05-00:12 avanza')).toBe(
      'Tramo del segundo 5 al segundo 12 avanza',
    );
    // Preserva horas reales del día
    expect(normalizeElapsedTimestampsForTts('Nos vemos a las 8:30 de la mañana')).toBe(
      'Nos vemos a las 8:30 de la mañana',
    );
    expect(normalizeElapsedTimestampsForTts('Reunión a las 14:30')).toBe('Reunión a las 14:30');
  });
});
