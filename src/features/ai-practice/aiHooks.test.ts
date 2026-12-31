import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { buildWordGlossDictionary } from '../../core/japaneseWordGloss';
import { getCatalogModelQuota } from '../../core/aiProviders';
import { DEFAULT_AI_CONFIG, saveSubtitleHistory } from '../../core/storage';
import { createWebDevPlatformAdapter, resetPlatform, setPlatform } from '../../platform';
import type { AiConfig, AiModelQuotaInfo, SubtitleHistorySession } from '../../types/app';
import { useLiveSubtitles } from './useLiveSubtitles';
import { useReadAloud } from './useReadAloud';
import { useScreenCameraCapture } from './useScreenCameraCapture';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

function makeRef<T>(value: T): React.MutableRefObject<T> {
  return { current: value };
}

describe('useReadAloud', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'stopVoice').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'setActivePlaybackRate').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cycles read-aloud speed across TTS_SPEED_OPTIONS', () => {
    const aiConfigRef = makeRef<AiConfig>({ ...DEFAULT_AI_CONFIG });
    const { result } = renderHook(() =>
      useReadAloud({
        aiConfigRef,
        muted: false,
        voiceVolume: 0.8,
        callActiveRef: makeRef(false),
        callMicLiveRef: makeRef(false),
        callMicMutedRef: makeRef(false),
        busyRef: makeRef(false),
        speechSessionSeqRef: makeRef(0),
        speechQueueRef: makeRef([]),
        speechDrainingRef: makeRef(false),
        onCallPhaseChange: vi.fn(),
      }),
    );

    expect(result.current.readAloudRate).toBe(1.0);
    act(() => {
      result.current.cycleReadAloudRate();
    });
    expect(result.current.readAloudRate).toBeGreaterThan(1.0);
    expect(soundEngine.setActivePlaybackRate).toHaveBeenCalled();
  });

  it('stopReadAloud clears progress, hover tooltip, and calls soundEngine.stopVoice', () => {
    const { result } = renderHook(() =>
      useReadAloud({
        aiConfigRef: makeRef<AiConfig>({ ...DEFAULT_AI_CONFIG }),
        muted: false,
        voiceVolume: 0.8,
        callActiveRef: makeRef(false),
        callMicLiveRef: makeRef(false),
        callMicMutedRef: makeRef(false),
        busyRef: makeRef(false),
        speechSessionSeqRef: makeRef(0),
        speechQueueRef: makeRef([]),
        speechDrainingRef: makeRef(false),
        onCallPhaseChange: vi.fn(),
      }),
    );

    act(() => {
      result.current.setTtsScrubHover({
        msgId: 'm1',
        pct: 50,
        idx: 1,
        totalChunks: 2,
        snippet: 'hola',
        remainingSec: 5,
      });
    });
    expect(result.current.ttsScrubHover).not.toBeNull();

    act(() => {
      result.current.stopReadAloud();
    });
    expect(result.current.ttsScrubHover).toBeNull();
    expect(result.current.readAloudProgress).toBeNull();
    expect(soundEngine.stopVoice).toHaveBeenCalled();
  });

  it('keeps live call read-aloud running across generation end and uses ai_speaking instead of speaking', async () => {
    const resolvers: Array<() => void> = [];
    vi.spyOn(soundEngine, 'prefetchTts').mockImplementation(
      async (text) => `blob:${text}`,
    );
    vi.spyOn(soundEngine, 'playUrlAsyncWithProgress').mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolvers.push(() => resolve(true));
        }),
    );

    const onCallPhaseChange = vi.fn();
    const onBumpSttStreamGen = vi.fn();
    const busyRef = makeRef(true);
    const echoCooldownUntilRef = makeRef(0);
    const screenSubAiCooldownUntilRef = makeRef(0);
    const readAloudSessionRef = makeRef<import('./aiPracticeUtils').ReadAloudSessionState | null>(
      null,
    );

    const { result } = renderHook(() =>
      useReadAloud({
        aiConfigRef: makeRef<AiConfig>({
          ...DEFAULT_AI_CONFIG,
          voiceProvider: 'native',
        }),
        muted: false,
        voiceVolume: 0.9,
        callActiveRef: makeRef(true),
        callMicLiveRef: makeRef(true),
        callMicMutedRef: makeRef(false),
        busyRef,
        speechSessionSeqRef: makeRef(0),
        speechQueueRef: makeRef([]),
        speechDrainingRef: makeRef(false),
        readAloudSessionRef,
        echoCooldownUntilRef,
        screenSubAiCooldownUntilRef,
        onBumpSttStreamGen,
        onCallPhaseChange,
      }),
    );

    act(() => {
      result.current.startLiveStreamingReadAloud('m_live', 'es_only');
      result.current.appendLiveReadAloudSentence('Primera frase.', 'es_only');
      result.current.appendLiveReadAloudSentence('Segunda frase.', 'es_only');
    });

    await waitFor(() => {
      expect(resolvers.length).toBe(1);
    });
    expect(onCallPhaseChange).toHaveBeenCalledWith('ai_speaking');
    expect(onCallPhaseChange).not.toHaveBeenCalledWith('speaking');
    expect(onBumpSttStreamGen).toHaveBeenCalled();

    // Generation finishes while segment 1 is still playing -> must NOT stop speech
    act(() => {
      result.current.finishLiveReadAloudStream();
      busyRef.current = false;
    });
    expect(readAloudSessionRef.current).not.toBeNull();
    expect(onCallPhaseChange).not.toHaveBeenCalledWith('listening');

    // Finish segment 1 -> segment 2 must play next
    await act(async () => {
      resolvers[0]();
    });
    await waitFor(() => {
      expect(resolvers.length).toBe(2);
    });
    expect(onCallPhaseChange).not.toHaveBeenCalledWith('listening');

    // Finish segment 2 -> only now advance echo cooldown and return to listening
    const beforeDone = performance.now();
    await act(async () => {
      resolvers[1]();
    });
    await waitFor(() => {
      expect(onCallPhaseChange).toHaveBeenLastCalledWith('listening');
    });
    expect(readAloudSessionRef.current).toBeNull();
    expect(echoCooldownUntilRef.current).toBeGreaterThan(beforeDone);
    expect(onCallPhaseChange).not.toHaveBeenCalledWith('speaking');
  });
});

describe('useLiveSubtitles', () => {
  const emptyDict = buildWordGlossDictionary([], [], {});

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    setPlatform(createWebDevPlatformAdapter());
  });

  afterEach(() => {
    resetPlatform();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads saved subtitle sessions and supports rename/delete operations', async () => {
    const seed: SubtitleHistorySession[] = [
      {
        id: 'sub-1',
        title: 'Anime Ep 1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        lines: [
          {
            id: 'l1',
            textJa: 'おはよう',
            capturedAt: '2026-01-01T00:00:01.000Z',
          },
          {
            id: 'l2',
            textJa: 'こんにちは',
            capturedAt: '2026-01-01T00:00:02.000Z',
          },
        ],
      },
    ];
    await saveSubtitleHistory(seed, 'prof-1');

    const { result } = renderHook(() =>
      useLiveSubtitles({
        activeProfileId: 'prof-1',
        subTab: 'chat',
        visualTheme: 'sumie',
        wordGlossDict: emptyDict,
        aiReady: false,
        aiConfigRef: makeRef<AiConfig>({ ...DEFAULT_AI_CONFIG }),
        busyRef: makeRef(false),
        callActiveRef: makeRef(false),
        callMicLiveRef: makeRef(false),
        localSttFallbackRef: makeRef(false),
        callPhaseRef: makeRef('idle'),
        callScreenOn: false,
        callScreenOnRef: makeRef(false),
        callScreenSourcesRef: makeRef([]),
        callScreenSourceIdRef: makeRef(''),
        screenStreamRef: makeRef(null),
        screenVideoRef: makeRef(null),
        screenCanvasRef: makeRef(null),
        screenLumaCanvasRef: makeRef(null),
        showScreenNotice: vi.fn(),
        stopSystemEchoRefCapture: vi.fn(),
        startSystemEchoRefCapture: vi.fn(async () => {}),
      }),
    );

    await waitFor(() => {
      expect(result.current.subtitleSessions).toHaveLength(1);
    });

    act(() => {
      result.current.renameSubtitleSession('sub-1', 'Episodio 1');
    });
    expect(result.current.subtitleSessions[0].title).toBe('Episodio 1');

    act(() => {
      result.current.deleteSubtitleLine('sub-1', 'l1');
    });
    expect(result.current.subtitleSessions[0].lines).toHaveLength(1);
    expect(result.current.subtitleSessions[0].lines[0].id).toBe('l2');

    act(() => {
      result.current.deleteSubtitleSession('sub-1');
    });
    expect(result.current.subtitleSessions).toHaveLength(0);
  });

  it('recordRecentScreenSubText tracks and deduplicates recent lines', () => {
    const { result } = renderHook(() =>
      useLiveSubtitles({
        activeProfileId: undefined,
        subTab: 'call',
        visualTheme: 'sumie',
        wordGlossDict: emptyDict,
        aiReady: false,
        aiConfigRef: makeRef<AiConfig>({ ...DEFAULT_AI_CONFIG }),
        busyRef: makeRef(false),
        callActiveRef: makeRef(true),
        callMicLiveRef: makeRef(true),
        localSttFallbackRef: makeRef(false),
        callPhaseRef: makeRef('listening'),
        callScreenOn: false,
        callScreenOnRef: makeRef(false),
        callScreenSourcesRef: makeRef([]),
        callScreenSourceIdRef: makeRef(''),
        screenStreamRef: makeRef(null),
        screenVideoRef: makeRef(null),
        screenCanvasRef: makeRef(null),
        screenLumaCanvasRef: makeRef(null),
        showScreenNotice: vi.fn(),
        stopSystemEchoRefCapture: vi.fn(),
        startSystemEchoRefCapture: vi.fn(async () => {}),
      }),
    );

    act(() => {
      result.current.recordRecentScreenSubText('テストです');
      result.current.recordRecentScreenSubText('テストです');
      result.current.recordRecentScreenSubText('次の文');
    });
    expect(result.current.recentScreenSubEntriesRef.current.length).toBeGreaterThanOrEqual(2);
  });
});

describe('useScreenCameraCapture', () => {
  it('refuses starting observation when screen share is off and clears notice cleanly', () => {
    const quota = getCatalogModelQuota(DEFAULT_AI_CONFIG.provider, DEFAULT_AI_CONFIG.model);
    const flashCallNotice = vi.fn();
    const { result } = renderHook(() =>
      useScreenCameraCapture({
        subTab: 'call',
        hasAnyCallMessages: false,
        callPhase: 'idle',
        aiConfigRef: makeRef<AiConfig>({ ...DEFAULT_AI_CONFIG }),
        modelQuotaRef: makeRef<AiModelQuotaInfo>(quota),
        callActiveRef: makeRef(true),
        callMicLiveRef: makeRef(true),
        localSttFallbackRef: makeRef(false),
        sessionPromptRef: makeRef(null),
        callScreenSubsOnRef: makeRef(false),
        stopSystemEchoRefCapture: vi.fn(),
        startSystemEchoRefCapture: vi.fn(async () => {}),
        stopScreenAudioCapture: vi.fn(),
        startScreenAudioCapture: vi.fn(),
        resetSubtitlesOnScreenStop: vi.fn(),
        flashCallNotice,
        onCallPhaseChange: vi.fn(),
        onSendObservationTurn: vi.fn(async () => {}),
      }),
    );

    let started = true;
    act(() => {
      started = result.current.startScreenObservation(60, 'Revisar kanji');
    });
    expect(started).toBe(false);
    expect(result.current.screenObsActive).toBe(false);
    expect(flashCallNotice).toHaveBeenCalledWith(expect.stringContaining('comparte tu pantalla'));

    act(() => {
      result.current.cancelScreenObservation();
    });
    expect(result.current.screenObsActive).toBe(false);
  });

  it('shows macOS screen recording permission guidance when desktop capture is denied', async () => {
    const quota = getCatalogModelQuota(DEFAULT_AI_CONFIG.provider, DEFAULT_AI_CONFIG.model);
    const prevApi = window.sumikotoAPI;
    const prevMedia = navigator.mediaDevices;
    const canSilentSystemLoopback = vi.fn(async () => false);
    const getDisplayMedia = vi.fn(async () => {
      const err = new Error('Permission denied');
      err.name = 'NotAllowedError';
      throw err;
    });

    Object.defineProperty(window, 'sumikotoAPI', {
      configurable: true,
      value: { isDesktop: true, canSilentSystemLoopback },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getDisplayMedia },
    });

    try {
      const { result } = renderHook(() =>
        useScreenCameraCapture({
          subTab: 'call',
          hasAnyCallMessages: false,
          callPhase: 'idle',
          aiConfigRef: makeRef<AiConfig>({ ...DEFAULT_AI_CONFIG }),
          modelQuotaRef: makeRef<AiModelQuotaInfo>(quota),
          callActiveRef: makeRef(true),
          callMicLiveRef: makeRef(true),
          localSttFallbackRef: makeRef(false),
          sessionPromptRef: makeRef(null),
          callScreenSubsOnRef: makeRef(false),
          stopSystemEchoRefCapture: vi.fn(),
          startSystemEchoRefCapture: vi.fn(async () => {}),
          stopScreenAudioCapture: vi.fn(),
          startScreenAudioCapture: vi.fn(),
          resetSubtitlesOnScreenStop: vi.fn(),
          flashCallNotice: vi.fn(),
          onCallPhaseChange: vi.fn(),
          onSendObservationTurn: vi.fn(async () => {}),
        }),
      );

      act(() => {
        result.current.toggleCallScreenShare();
      });

      await waitFor(() => {
        expect(result.current.callScreenNotice).toContain('Grabación de pantalla en macOS');
      });
      expect(getDisplayMedia).toHaveBeenCalledTimes(2);
      expect(canSilentSystemLoopback).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'sumikotoAPI', { configurable: true, value: prevApi });
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: prevMedia });
    }
  });
});
