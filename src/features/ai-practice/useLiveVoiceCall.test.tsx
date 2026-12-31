import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import type { AiConfig, SttStreamChunkResult } from '../../types/app';
import { useLiveVoiceCall } from './useLiveVoiceCall';

vi.mock('../../core/aiProviders', () => ({
  pushSttStreamChunk: vi.fn(),
  resetSttStream: vi.fn().mockResolvedValue(undefined),
  transcribeSpokenAudio: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../core/audio', () => ({
  soundEngine: {
    playHover: vi.fn(),
    playConfirm: vi.fn(),
    playCancel: vi.fn(),
    setCallDucking: vi.fn(),
    stopVoice: vi.fn(),
  },
}));

import { pushSttStreamChunk, resetSttStream } from '../../core/aiProviders';

interface FakeAudioNode {
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface FakeScriptProcessor extends FakeAudioNode {
  onaudioprocess: ((ev: { inputBuffer: AudioBuffer }) => void) | null;
}

class FakeMediaStream {
  private readonly tracks: MediaStreamTrack[];
  constructor(tracks: MediaStreamTrack[] = []) {
    this.tracks = tracks;
  }
  getTracks(): MediaStreamTrack[] {
    return this.tracks;
  }
  getAudioTracks(): MediaStreamTrack[] {
    return this.tracks;
  }
  getVideoTracks(): MediaStreamTrack[] {
    return [];
  }
}

function makeFakeAudioBuffer(samples: Float32Array): AudioBuffer {
  return {
    numberOfChannels: 1,
    length: samples.length,
    getChannelData: () => samples,
  } as unknown as AudioBuffer;
}

function makeDeferred<T>() {
  let resolve!: (val: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('useLiveVoiceCall chat dictation', () => {
  let capturedProcessor: FakeScriptProcessor;
  let origAudioContext: typeof globalThis.AudioContext | undefined;
  let origMediaStream: typeof globalThis.MediaStream | undefined;
  let origMediaDevices: MediaDevices | undefined;
  let origRaf: typeof globalThis.requestAnimationFrame;

  beforeEach(() => {
    vi.clearAllMocks();
    capturedProcessor = {
      onaudioprocess: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    };

    origAudioContext = globalThis.AudioContext;
    origMediaStream = globalThis.MediaStream;
    origMediaDevices = navigator.mediaDevices;
    origRaf = globalThis.requestAnimationFrame;

    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof globalThis.requestAnimationFrame;

    globalThis.MediaStream = FakeMediaStream as unknown as typeof MediaStream;

    class FakeAudioContext {
      sampleRate = 16000;
      state: AudioContextState = 'running';
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
      createMediaStreamSource = vi.fn().mockReturnValue({
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createAnalyser = vi.fn().mockReturnValue({
        fftSize: 512,
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createBiquadFilter = vi.fn().mockReturnValue({
        type: '',
        frequency: { value: 0 },
        Q: { value: 0 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createMediaStreamDestination = vi.fn().mockReturnValue({
        stream: new FakeMediaStream(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createScriptProcessor = vi.fn().mockReturnValue(capturedProcessor);
      createGain = vi.fn().mockReturnValue({
        gain: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
    }
    globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext;

    const fakeTrack = {
      kind: 'audio',
      label: 'Test Mic',
      enabled: true,
      onended: null,
      stop: vi.fn(),
    } as unknown as MediaStreamTrack;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([]),
        getUserMedia: vi.fn().mockResolvedValue(new FakeMediaStream([fakeTrack])),
      },
    });
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = origRaf;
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
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMediaDevices,
    });
  });

  function renderDictationHook(overrides?: {
    speechDrainingRef?: React.MutableRefObject<boolean>;
    readAloudSessionRef?: React.MutableRefObject<unknown>;
  }) {
    const aiConfigRef = {
      current: { ...DEFAULT_AI_CONFIG, noiseSuppression: false } as AiConfig,
    };
    return renderHook(() => {
      const [inputText, setInputText] = useState('');
      const [, setErrorMsg] = useState('');
      const [, setSubTab] = useState<'chat' | 'call'>('chat');
      const [, setEditingMsgId] = useState<string | null>(null);
      const [, setEditingText] = useState('');

      const call = useLiveVoiceCall({
        aiReady: true,
        inputText,
        setInputText,
        setErrorMsg,
        setSubTab,
        setEditingMsgId,
        setEditingText,
        closePopovers: vi.fn(),
        updateAiPrefs: vi.fn().mockResolvedValue(undefined),
        sttDeckWordsJa: [],
        aiConfigRef,
        busyRef: { current: false },
        editingMsgIdRef: { current: null },
        callCameraOnRef: { current: false },
        callScreenOnRef: { current: false },
        callScreenSubsOnRef: { current: false },
        screenStreamRef: { current: null },
        recentScreenSubEntriesRef: { current: [] },
        speechDrainingRef: overrides?.speechDrainingRef,
        readAloudSessionRef: overrides?.readAloudSessionRef,
        chatInputRef: { current: null },
        stopCameraResourcesRef: { current: vi.fn() },
        stopScreenShareResourcesRef: { current: vi.fn() },
        resetStreamingAndVoiceRef: { current: vi.fn() },
        sendTurnRef: { current: null },
      });

      return { inputText, call };
    });
  }

  function pushAudioSamples(count = 4096) {
    const samples = new Float32Array(count).fill(0.1);
    capturedProcessor.onaudioprocess?.({
      inputBuffer: makeFakeAudioBuffer(samples),
    });
  }

  it('never resurrects manually cleared text and resets backend stream before next chunk', async () => {
    const events: string[] = [];
    vi.mocked(resetSttStream).mockImplementation(async () => {
      events.push('reset');
    });
    const chunkResponses: SttStreamChunkResult[] = [
      { ok: true, state: 'final', word_detected: true, text: 'palabra mala' },
      { ok: true, state: 'final', word_detected: true, text: 'こんにちは' },
    ];
    vi.mocked(pushSttStreamChunk).mockImplementation(async () => {
      events.push('push');
      return chunkResponses.shift() ?? { ok: true, state: 'idle', word_detected: false };
    });

    const { result } = renderDictationHook();

    await act(async () => {
      await result.current.call.toggleChatMic();
    });
    expect(result.current.call.chatRecording).toBe(true);

    await act(async () => {
      pushAudioSamples(4096);
    });
    expect(result.current.inputText).toBe('palabra mala');

    events.length = 0;
    await act(async () => {
      result.current.call.handleChatInputChange('');
    });
    expect(result.current.inputText).toBe('');

    await act(async () => {
      pushAudioSamples(4096);
    });
    expect(events).toEqual(['reset', 'push']);
    expect(result.current.inputText).toBe('こんにちは');
  });

  it('discards stale in-flight partial responses after a manual edit and resets stream before next utterance', async () => {
    const events: string[] = [];
    vi.mocked(resetSttStream).mockImplementation(async () => {
      events.push('reset');
    });
    const firstDeferred = makeDeferred<SttStreamChunkResult | null>();
    let callIdx = 0;
    vi.mocked(pushSttStreamChunk).mockImplementation(async () => {
      callIdx += 1;
      events.push(`push${callIdx}`);
      if (callIdx === 1) return firstDeferred.promise;
      return { ok: true, state: 'final', word_detected: true, text: 'mundo' };
    });

    const { result } = renderDictationHook();

    await act(async () => {
      await result.current.call.toggleChatMic();
    });

    act(() => {
      pushAudioSamples(4096);
    });

    // Edit manually while push1 is still in flight
    act(() => {
      result.current.call.handleChatInputChange('hola');
    });
    expect(result.current.inputText).toBe('hola');

    // Resolve stale in-flight partial -> must be dropped and resetSttStream must execute
    await act(async () => {
      firstDeferred.resolve({
        ok: true,
        state: 'hearing_words',
        word_detected: true,
        partial_text: 'hola error',
      });
    });
    expect(result.current.inputText).toBe('hola');
    expect(events).toContain('reset');

    events.length = 0;
    await act(async () => {
      pushAudioSamples(4096);
    });
    expect(events).toEqual(['push2']);
    expect(result.current.inputText).toBe('hola mundo');
  });

  it('does not send a flush chunk when user clears input and immediately stops dictation', async () => {
    vi.mocked(pushSttStreamChunk).mockResolvedValue({
      ok: true,
      state: 'final',
      word_detected: true,
      text: 'borrable',
    });

    const { result } = renderDictationHook();

    await act(async () => {
      await result.current.call.toggleChatMic();
    });

    await act(async () => {
      pushAudioSamples(4096);
    });
    expect(result.current.inputText).toBe('borrable');

    vi.mocked(pushSttStreamChunk).mockClear();
    vi.mocked(resetSttStream).mockClear();

    await act(async () => {
      result.current.call.handleChatInputChange('');
    });

    await act(async () => {
      result.current.call.stopChatDictation(true);
    });

    expect(pushSttStreamChunk).not.toHaveBeenCalled();
    expect(resetSttStream).toHaveBeenCalled();
    expect(result.current.inputText).toBe('');
  });

  it('syncs callPhaseRef immediately and gates call mic while speechDrainingRef or readAloudSessionRef is active', async () => {
    const origMediaRecorder = globalThis.MediaRecorder;
    class FakeMediaRecorder {
      state: RecordingState = 'inactive';
      mimeType = 'audio/webm';
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
      }
    }
    globalThis.MediaRecorder = FakeMediaRecorder as unknown as typeof MediaRecorder;

    try {
      const speechDrainingRef = { current: false };
      const readAloudSessionRef: React.MutableRefObject<unknown> = { current: null };
      const { result } = renderDictationHook({ speechDrainingRef, readAloudSessionRef });

      await act(async () => {
        await result.current.call.startVoiceCall(false, false);
      });
      expect(result.current.call.callPhaseRef.current).toBe('listening');

      // Synchronous ref update on setCallPhase
      act(() => {
        result.current.call.setCallPhase('ai_speaking');
        expect(result.current.call.callPhaseRef.current).toBe('ai_speaking');
      });

      // Even if callPhase is 'listening' and busy is false, active audio refs must gate the mic
      act(() => {
        result.current.call.setCallPhase('listening');
      });
      vi.mocked(pushSttStreamChunk).mockClear();

      speechDrainingRef.current = true;
      await act(async () => {
        pushAudioSamples(4096);
      });
      expect(pushSttStreamChunk).not.toHaveBeenCalled();

      speechDrainingRef.current = false;
      readAloudSessionRef.current = { msgId: 'm1' };
      await act(async () => {
        pushAudioSamples(4096);
      });
      expect(pushSttStreamChunk).not.toHaveBeenCalled();
    } finally {
      if (origMediaRecorder === undefined) {
        delete (globalThis as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
      } else {
        globalThis.MediaRecorder = origMediaRecorder;
      }
    }
  });
});
