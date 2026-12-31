import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import {
  isVirtualCameraLabel,
  sortCameraDevicesRealFirst,
  useScreenCameraCapture,
} from './useScreenCameraCapture';

function makeDevice(deviceId: string, label: string, kind: MediaDeviceKind = 'videoinput') {
  return {
    deviceId,
    groupId: 'g1',
    kind,
    label,
    toJSON: () => ({ deviceId, groupId: 'g1', kind, label }),
  } as MediaDeviceInfo;
}

function makeFakeStream(deviceId: string, label: string) {
  const track = {
    kind: 'video',
    label,
    readyState: 'live',
    stop: vi.fn(),
    addEventListener: vi.fn(),
    getSettings: () => ({ deviceId }),
  } as unknown as MediaStreamTrack;
  return {
    track,
    stream: {
      getTracks: () => [track],
      getVideoTracks: () => [track],
      getAudioTracks: () => [],
    } as unknown as MediaStream,
  };
}

function makeHookParams() {
  return {
    subTab: 'call' as const,
    hasAnyCallMessages: false,
    callPhase: 'idle' as const,
    aiConfigRef: { current: { ...DEFAULT_AI_CONFIG } },
    modelQuotaRef: {
      current: {
        contextWindow: 128000,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        isLocal: false,
        source: 'catalog' as const,
      },
    },
    callActiveRef: { current: true },
    callMicLiveRef: { current: false },
    localSttFallbackRef: { current: false },
    sessionPromptRef: { current: null },
    callScreenSubsOnRef: { current: false },
    stopSystemEchoRefCapture: vi.fn(),
    startSystemEchoRefCapture: vi.fn().mockResolvedValue(undefined),
    stopScreenAudioCapture: vi.fn(),
    startScreenAudioCapture: vi.fn(),
    resetSubtitlesOnScreenStop: vi.fn(),
    flashCallNotice: vi.fn(),
    onCallPhaseChange: vi.fn(),
    onSendObservationTurn: vi.fn().mockResolvedValue(undefined),
  };
}

describe('useScreenCameraCapture camera selection and switching', () => {
  const origMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it('detects virtual camera labels and sorts real cameras first', () => {
    expect(isVirtualCameraLabel('OBS Virtual Camera')).toBe(true);
    expect(isVirtualCameraLabel('Iriun Camera')).toBe(true);
    expect(isVirtualCameraLabel('Cámara FaceTime HD')).toBe(false);

    const sorted = sortCameraDevicesRealFirst([
      makeDevice('obs', 'OBS Virtual Camera'),
      makeDevice('iriun', 'Iriun Camera'),
      makeDevice('ft', 'Cámara FaceTime HD'),
    ]);
    expect(sorted.map((d) => d.deviceId)).toEqual(['ft', 'obs', 'iriun']);
  });

  it('prefers the physical camera over virtual cameras and updates video.srcObject immediately on cycle', async () => {
    const devices = [
      makeDevice('obs', 'OBS Virtual Camera'),
      makeDevice('ft', 'Cámara FaceTime HD'),
      makeDevice('iriun', 'Iriun Camera'),
    ];
    const obsStream = makeFakeStream('obs', 'OBS Virtual Camera');
    const ftStream = makeFakeStream('ft', 'Cámara FaceTime HD');
    const iriunStream = makeFakeStream('iriun', 'Iriun Camera');

    const getUserMedia = vi.fn().mockImplementation(async (constraints: MediaStreamConstraints) => {
      const video = constraints.video as MediaTrackConstraints | undefined;
      const devId =
        video && typeof video.deviceId === 'object' && 'exact' in video.deviceId
          ? String(video.deviceId.exact)
          : 'obs';
      if (devId === 'ft') return ftStream.stream;
      if (devId === 'iriun') return iriunStream.stream;
      return obsStream.stream;
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue(devices),
        getUserMedia,
      },
    });

    const { result } = renderHook(() => useScreenCameraCapture(makeHookParams()));
    const fakeVideo = document.createElement('video');
    fakeVideo.play = vi.fn().mockResolvedValue(undefined);
    result.current.cameraVideoRef.current = fakeVideo;

    await act(async () => {
      result.current.toggleCallCamera();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.callCameraOn).toBe(true);
    expect(result.current.callCameraLabel).toBe('Cámara FaceTime HD');
    expect(fakeVideo.srcObject).toBe(ftStream.stream);
    expect(result.current.callCameraDevices.map((d) => d.deviceId)).toEqual(['ft', 'obs', 'iriun']);

    await act(async () => {
      await result.current.cycleCallCamera();
    });

    expect(result.current.callCameraLabel).toBe('OBS Virtual Camera');
    expect(fakeVideo.srcObject).toBe(obsStream.stream);
  });

  it('retries without resolution constraints when a selected camera throws OverconstrainedError', async () => {
    const devices = [makeDevice('ft', 'Cámara FaceTime HD')];
    const ftStream = makeFakeStream('ft', 'Cámara FaceTime HD');
    const overErr = Object.assign(new Error('Overconstrained'), { name: 'OverconstrainedError' });

    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(overErr)
      .mockResolvedValueOnce(ftStream.stream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue(devices),
        getUserMedia,
      },
    });

    const { result } = renderHook(() => useScreenCameraCapture(makeHookParams()));
    await act(async () => {
      result.current.toggleCallCamera();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia.mock.calls[1][0]).toEqual({
      video: { deviceId: { exact: 'ft' } },
      audio: false,
    });
    expect(result.current.callCameraOn).toBe(true);
    expect(result.current.callCameraLabel).toBe('Cámara FaceTime HD');
  });
});
