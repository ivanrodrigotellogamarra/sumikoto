import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordGlossDictionary } from '../../core/japaneseWordGloss';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import type { AiConfig, SttStreamChunkResult, SumikotoDesktopAPI } from '../../types/app';
import { useLiveSubtitles, type UseLiveSubtitlesParams } from './useLiveSubtitles';

vi.mock('../../core/aiProviders', () => ({
  extractScreenContextKeywords: vi.fn().mockResolvedValue([]),
  isAiConfigReady: vi.fn().mockReturnValue(false),
  pushSttStreamChunk: vi.fn(),
  refineJapaneseSubtitleWithVision: vi.fn().mockResolvedValue(null),
  resetSttStream: vi.fn().mockResolvedValue(undefined),
  updateLocalSttScreenContext: vi.fn().mockResolvedValue(undefined),
  warmSubtitleVerifier: vi.fn(),
}));

vi.mock('../../core/storage', async () => {
  const actual = await vi.importActual<typeof import('../../core/storage')>('../../core/storage');
  return {
    ...actual,
    loadSubtitleHistory: vi.fn().mockResolvedValue([]),
    saveSubtitleHistory: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../../core/audio', () => ({
  soundEngine: {
    playHover: vi.fn(),
    playConfirm: vi.fn(),
    playCancel: vi.fn(),
    speakKana: vi.fn(),
  },
}));

import { pushSttStreamChunk, resetSttStream } from '../../core/aiProviders';
import { saveSubtitleHistory } from '../../core/storage';

interface FakeAudioNode {
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface FakeBiquadFilter extends FakeAudioNode {
  type: string;
  frequency: { value: number };
  Q: { value: number };
}

interface FakeScriptProcessor extends FakeAudioNode {
  onaudioprocess: ((ev: { inputBuffer: AudioBuffer }) => void) | null;
}

class FakeMediaStream {
  private readonly tracks: MediaStreamTrack[];
  constructor(tracks: MediaStreamTrack[] = []) {
    this.tracks = tracks;
  }
  getAudioTracks(): MediaStreamTrack[] {
    return this.tracks;
  }
  getVideoTracks(): MediaStreamTrack[] {
    return [];
  }
}

function makeFakeAudioBuffer(samples: Float32Array, channels = 2): AudioBuffer {
  return {
    numberOfChannels: channels,
    length: samples.length,
    getChannelData: () => samples,
  } as unknown as AudioBuffer;
}

const EMPTY_DICT: WordGlossDictionary = {
  bySurface: new Map(),
  kanjiByKana: new Map(),
  maxKeyLen: 0,
};

describe('useLiveSubtitles', () => {
  let capturedSource: FakeAudioNode;
  let capturedLowpass: FakeBiquadFilter;
  let capturedProcessor: FakeScriptProcessor;
  let capturedMuteGain: FakeAudioNode;
  let capturedOverlayActionCb: ((action: string) => void) | null;
  let mockSetOverlayVisible: ReturnType<typeof vi.fn>;
  let mockUpdateOverlay: ReturnType<typeof vi.fn>;
  let mockWriteText: ReturnType<typeof vi.fn>;
  let origAudioContext: typeof globalThis.AudioContext | undefined;
  let origMediaStream: typeof globalThis.MediaStream | undefined;
  let origSumikotoApi: SumikotoDesktopAPI | undefined;
  let origPlay: typeof HTMLMediaElement.prototype.play;
  let origPause: typeof HTMLMediaElement.prototype.pause;
  let origClipboard: Clipboard | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    capturedOverlayActionCb = null;

    capturedSource = { connect: vi.fn(), disconnect: vi.fn() };
    capturedLowpass = {
      type: '',
      frequency: { value: 0 },
      Q: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    capturedProcessor = {
      onaudioprocess: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    capturedMuteGain = { connect: vi.fn(), disconnect: vi.fn() };

    origAudioContext = globalThis.AudioContext;
    origMediaStream = globalThis.MediaStream;
    origSumikotoApi = window.sumikotoAPI;
    origPlay = HTMLMediaElement.prototype.play;
    origPause = HTMLMediaElement.prototype.pause;
    origClipboard = navigator.clipboard;

    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();

    globalThis.MediaStream = FakeMediaStream as unknown as typeof MediaStream;

    class FakeAudioContext {
      sampleRate = 48000;
      state: AudioContextState = 'running';
      destination = {};
      onstatechange: (() => void) | null = null;
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
      createMediaStreamSource = vi.fn().mockReturnValue(capturedSource);
      createBiquadFilter = vi.fn().mockReturnValue(capturedLowpass);
      createScriptProcessor = vi.fn().mockReturnValue(capturedProcessor);
      createGain = vi.fn().mockReturnValue({
        gain: { value: 1 },
        connect: capturedMuteGain.connect,
        disconnect: capturedMuteGain.disconnect,
      });
    }
    globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext;

    mockSetOverlayVisible = vi.fn().mockResolvedValue(undefined);
    mockUpdateOverlay = vi.fn();
    window.sumikotoAPI = {
      isDesktop: true,
      setSubtitleOverlayVisible: mockSetOverlayVisible,
      updateSubtitleOverlay: mockUpdateOverlay,
      onSubtitleOverlayAction: vi.fn((cb: (action: string) => void) => {
        capturedOverlayActionCb = cb;
        return vi.fn();
      }),
    } as unknown as SumikotoDesktopAPI;

    mockWriteText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: mockWriteText },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origAudioContext === undefined) {
      delete (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    } else {
      globalThis.AudioContext = origAudioContext;
    }
    if (origMediaStream === undefined) {
      delete (globalThis as { MediaStream?: typeof MediaStream }).MediaStream;
    } else {
      globalThis.MediaStream = origMediaStream;
    }
    window.sumikotoAPI = origSumikotoApi as SumikotoDesktopAPI;
    HTMLMediaElement.prototype.play = origPlay;
    HTMLMediaElement.prototype.pause = origPause;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: origClipboard,
    });
  });

  function makeParams(overrides: Partial<UseLiveSubtitlesParams> = {}): UseLiveSubtitlesParams {
    const aiConfigRef = { current: { ...DEFAULT_AI_CONFIG } as AiConfig };
    const track = { kind: 'audio', stop: vi.fn() } as unknown as MediaStreamTrack;
    const screenStreamRef = {
      current: new FakeMediaStream([track]) as unknown as MediaStream,
    };
    return {
      activeProfileId: 'prof_1',
      subTab: 'call',
      visualTheme: 'sumie',
      wordGlossDict: EMPTY_DICT,
      aiReady: false,
      aiConfigRef,
      busyRef: { current: false },
      callActiveRef: { current: true },
      callMicLiveRef: { current: false },
      localSttFallbackRef: { current: true },
      callPhaseRef: { current: 'listening' },
      callScreenOn: true,
      callScreenOnRef: { current: true },
      callScreenSourcesRef: { current: [{ id: 'src_1', name: 'Anime Tab' }] },
      callScreenSourceIdRef: { current: 'src_1' },
      screenStreamRef,
      screenVideoRef: { current: null },
      screenCanvasRef: { current: null },
      screenLumaCanvasRef: { current: null },
      showScreenNotice: vi.fn(),
      stopSystemEchoRefCapture: vi.fn(),
      startSystemEchoRefCapture: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  it('muestra aviso y no activa subtítulos si la pantalla no tiene pista de audio', async () => {
    const showScreenNotice = vi.fn();
    const params = makeParams({
      screenStreamRef: { current: new FakeMediaStream([]) as unknown as MediaStream },
      showScreenNotice,
    });
    const { result } = renderHook(() => useLiveSubtitles(params));

    act(() => {
      result.current.toggleScreenSubtitles();
    });

    expect(result.current.callScreenSubsOn).toBe(false);
    expect(showScreenNotice).toHaveBeenCalledWith(
      expect.stringContaining('Esta pantalla no incluye audio del sistema'),
    );
    expect(mockSetOverlayVisible).not.toHaveBeenCalledWith(true);
  });

  it('configura filtro pasa-bajos anti-aliasing 7.2 kHz, envía PCM y sincroniza parciales/finales al overlay', async () => {
    const mockPush = vi.mocked(pushSttStreamChunk);
    mockPush
      .mockResolvedValueOnce({
        ok: true,
        state: 'hearing_words',
        partial_text: 'こころ',
        music_detected: true,
      } satisfies SttStreamChunkResult)
      .mockResolvedValueOnce({
        ok: true,
        state: 'final',
        text: '心に',
        ended_sentence: true,
        music_detected: false,
      } satisfies SttStreamChunkResult);

    const params = makeParams();
    const { result } = renderHook(() => useLiveSubtitles(params));

    act(() => {
      result.current.toggleScreenSubtitles();
    });

    expect(result.current.callScreenSubsOn).toBe(true);
    expect(capturedLowpass.type).toBe('lowpass');
    expect(capturedLowpass.frequency.value).toBe(7200);
    expect(capturedLowpass.Q.value).toBe(0.707);
    expect(capturedSource.connect).toHaveBeenCalledWith(capturedLowpass);
    expect(capturedLowpass.connect).toHaveBeenCalledWith(capturedProcessor);
    expect(mockSetOverlayVisible).toHaveBeenCalledWith(true);

    const loudFrame = new Float32Array(1024).fill(0.15);
    await act(async () => {
      for (let i = 0; i < 4; i += 1) {
        capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(loudFrame) });
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockPush).toHaveBeenCalledWith(expect.any(String), 'jp_only', false, 'screen_sub');
    expect(result.current.screenSubCurrent?.isFinal).toBe(false);
    expect(result.current.screenSubCurrent?.text).toContain('こころ');
    expect(result.current.screenSubMusicActive).toBe(true);
    expect(mockUpdateOverlay).toHaveBeenCalledWith(
      expect.objectContaining({
        isMusic: true,
        isLive: true,
      }),
    );

    await act(async () => {
      for (let i = 0; i < 4; i += 1) {
        capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(loudFrame) });
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.screenSubCurrent?.isFinal).toBe(true);
    expect(result.current.screenSubHistory).toContain('心に');
    expect(result.current.subtitleSessions.length).toBe(1);
    expect(result.current.subtitleSessions[0].lines[0].textJa).toBe('心に');
  });

  it('muestra aviso de silencio tras >= 6 s sin audio y lo limpia al detectar señal audible', async () => {
    vi.useFakeTimers();
    const showScreenNotice = vi.fn();
    const params = makeParams({ showScreenNotice });
    const { result } = renderHook(() => useLiveSubtitles(params));

    act(() => {
      result.current.toggleScreenSubtitles();
    });

    const silentFrame = new Float32Array(512).fill(0);
    act(() => {
      capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(silentFrame) });
    });
    expect(showScreenNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(6200);
      capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(silentFrame) });
    });

    expect(showScreenNotice).toHaveBeenCalledWith(
      expect.stringContaining('No llega audio del sistema'),
    );
    expect(mockUpdateOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        statusNote: expect.stringContaining('No llega audio del sistema'),
      }),
    );

    const audibleFrame = new Float32Array(512).fill(0.1);
    act(() => {
      capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(audibleFrame) });
    });

    expect(result.current.screenSubAudioActive).toBe(true);
    expect(mockUpdateOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({
        statusNote: undefined,
      }),
    );
  });

  it('maneja stt_timeout reiniciando el canal screen_sub y mostrando guía de modelo lento', async () => {
    vi.mocked(pushSttStreamChunk).mockResolvedValueOnce({
      ok: true,
      state: 'idle',
      reason: 'stt_timeout',
    });
    const showScreenNotice = vi.fn();
    const params = makeParams({ showScreenNotice });
    const { result } = renderHook(() => useLiveSubtitles(params));

    act(() => {
      result.current.toggleScreenSubtitles();
    });

    const loudFrame = new Float32Array(1024).fill(0.15);
    await act(async () => {
      for (let i = 0; i < 4; i += 1) {
        capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(loudFrame) });
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(resetSttStream).toHaveBeenCalledWith('screen_sub');
    expect(showScreenNotice).toHaveBeenCalledWith(
      expect.stringContaining('El modelo de voz va lento'),
    );
  });

  it('atiende acciones IPC del overlay (lookup:<word>, prev, next, close)', async () => {
    vi.mocked(pushSttStreamChunk)
      .mockResolvedValueOnce({
        ok: true,
        state: 'final',
        text: '一期一会',
        ended_sentence: true,
      })
      .mockResolvedValueOnce({
        ok: true,
        state: 'final',
        text: '高齢者',
        ended_sentence: true,
      });

    const onLookupWord = vi.fn();
    const params = makeParams({ onLookupWord });
    const { result } = renderHook(() => useLiveSubtitles(params));

    act(() => {
      result.current.toggleScreenSubtitles();
    });

    const loudFrame = new Float32Array(1024).fill(0.2);
    await act(async () => {
      for (let i = 0; i < 8; i += 1) {
        capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(loudFrame) });
      }
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(capturedOverlayActionCb).not.toBeNull();

    act(() => {
      capturedOverlayActionCb?.('lookup:高齢者');
    });
    expect(onLookupWord).toHaveBeenCalledWith('高齢者');

    act(() => {
      capturedOverlayActionCb?.('prev');
    });
    expect(result.current.screenSubViewOffset).toBe(1);

    act(() => {
      capturedOverlayActionCb?.('next');
    });
    expect(result.current.screenSubViewOffset).toBe(0);

    act(() => {
      capturedOverlayActionCb?.('close');
    });
    expect(result.current.callSubOverlayOn).toBe(false);
  });

  it('persiste toggle Historial ON/OFF, gestiona sesiones/líneas y copia al portapapeles', async () => {
    vi.useFakeTimers();
    vi.mocked(pushSttStreamChunk).mockResolvedValueOnce({
      ok: true,
      state: 'final',
      text: 'テストです',
      ended_sentence: true,
    });

    const params = makeParams();
    const { result } = renderHook(() => useLiveSubtitles(params));

    expect(result.current.callSubHistoryRecordOn).toBe(true);
    act(() => {
      result.current.toggleSubHistoryRecord();
    });
    expect(result.current.callSubHistoryRecordOn).toBe(false);
    expect(window.localStorage.getItem('sumikoto_sub_history_record_v1')).toBe('0');

    act(() => {
      result.current.toggleSubHistoryRecord();
    });
    expect(result.current.callSubHistoryRecordOn).toBe(true);
    expect(window.localStorage.getItem('sumikoto_sub_history_record_v1')).toBe('1');

    act(() => {
      result.current.toggleScreenSubtitles();
    });

    const loudFrame = new Float32Array(1024).fill(0.18);
    await act(async () => {
      for (let i = 0; i < 4; i += 1) {
        capturedProcessor.onaudioprocess?.({ inputBuffer: makeFakeAudioBuffer(loudFrame) });
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    const sessionId = result.current.subtitleSessions[0].id;
    const lineId = result.current.subtitleSessions[0].lines[0].id;

    act(() => {
      result.current.renameSubtitleSession(sessionId, 'Sesión renombrada');
    });
    expect(result.current.subtitleSessions[0].title).toBe('Sesión renombrada');

    act(() => {
      result.current.deleteSubtitleLine(sessionId, lineId);
    });
    expect(result.current.subtitleSessions[0].lines).toHaveLength(0);

    act(() => {
      result.current.deleteSubtitleSession(sessionId);
    });
    expect(result.current.subtitleSessions).toHaveLength(0);

    act(() => {
      result.current.copyDisplayedSubtitle('こんにちは');
    });
    expect(mockWriteText).toHaveBeenCalledWith('こんにちは');
    expect(result.current.screenSubCopied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(result.current.screenSubCopied).toBe(false);
    expect(saveSubtitleHistory).toHaveBeenCalled();
  });
});
