import { useCallback, useEffect, useRef, useState } from 'react';
import { isAiConfigReady } from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import {
  buildObservationStoryboards,
  formatElapsedDurationEs,
  thinCapturedMoments,
  type CapturedScreenMoment,
} from '../../core/screenObserver';
import type { AiConfig, AiModelQuotaInfo } from '../../types/app';
import { captureLiveTrackFrame, hasLumaChanged, type AiSubTab } from './aiPracticeUtils';

const VIRTUAL_CAMERA_LABEL_RE =
  /(obs\s*virtual|virtual\s*cam|iriun|snap\s*cam|manycam|camo\b|epoccam|droidcam|splitcam|\bndi\b|mmhmm|loom\b|xsplit|vcam|ecamm|dummy)/i;

export function isVirtualCameraLabel(label: string): boolean {
  return VIRTUAL_CAMERA_LABEL_RE.test(String(label || '').trim());
}

export function sortCameraDevicesRealFirst(devices: MediaDeviceInfo[]): MediaDeviceInfo[] {
  const real: MediaDeviceInfo[] = [];
  const virtual: MediaDeviceInfo[] = [];
  for (const d of devices) {
    if (d.label && isVirtualCameraLabel(d.label)) {
      virtual.push(d);
    } else {
      real.push(d);
    }
  }
  return [...real, ...virtual];
}

export interface ObservationAnalysisRequest {
  kind: 'call';
  userText: string;
  demoMode: boolean;
  overrideImages: { base64: string; mimeType: string }[];
  observationMeta: {
    goal: string;
    durationSec: number;
    timestamps: string[];
    gridCount: number;
  };
}

export interface UseScreenCameraCaptureParams {
  subTab: AiSubTab;
  hasAnyCallMessages: boolean;
  callPhase: 'idle' | 'listening' | 'speaking' | 'thinking' | 'ai_speaking';
  aiConfigRef: React.MutableRefObject<AiConfig>;
  modelQuotaRef: React.MutableRefObject<AiModelQuotaInfo>;
  callActiveRef: React.MutableRefObject<boolean>;
  callMicLiveRef: React.MutableRefObject<boolean>;
  localSttFallbackRef: React.MutableRefObject<boolean>;
  sessionPromptRef: React.MutableRefObject<{ sig: string; prompt: string } | null>;
  callScreenSubsOnRef: React.MutableRefObject<boolean>;
  stopSystemEchoRefCapture: () => void;
  startSystemEchoRefCapture: (existingStream?: MediaStream | null) => Promise<void>;
  stopScreenAudioCapture: () => void;
  startScreenAudioCapture: (stream: MediaStream) => void;
  resetSubtitlesOnScreenStop: () => void;
  flashCallNotice: (msg: string, ms?: number) => void;
  onCallPhaseChange: (
    phase: 'idle' | 'listening' | 'speaking' | 'thinking' | 'ai_speaking',
  ) => void;
  onSendObservationTurn: (req: ObservationAnalysisRequest) => Promise<void>;
}

export function useScreenCameraCapture({
  subTab,
  hasAnyCallMessages,
  callPhase,
  aiConfigRef,
  modelQuotaRef,
  callActiveRef,
  callMicLiveRef,
  localSttFallbackRef,
  sessionPromptRef,
  callScreenSubsOnRef,
  stopSystemEchoRefCapture,
  startSystemEchoRefCapture,
  stopScreenAudioCapture,
  startScreenAudioCapture,
  resetSubtitlesOnScreenStop,
  flashCallNotice,
  onCallPhaseChange,
  onSendObservationTurn,
}: UseScreenCameraCaptureParams) {
  const [callCameraOn, setCallCameraOn] = useState(false);
  const [callCameraExpanded, setCallCameraExpanded] = useState(false);
  const [callCameraDevices, setCallCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [callCameraDeviceId, setCallCameraDeviceId] = useState('');
  const [callCameraLabel, setCallCameraLabel] = useState('');
  const [callCameraNotice, setCallCameraNotice] = useState('');
  const [cameraStreamSeq, setCameraStreamSeq] = useState(0);

  const [callScreenOn, setCallScreenOn] = useState(false);
  const [callScreenExpanded, setCallScreenExpanded] = useState(false);
  const [callScreenHasAudio, setCallScreenHasAudio] = useState(false);
  const [callScreenSources, setCallScreenSources] = useState<{ id: string; name: string }[]>([]);
  const [callScreenSourceId, setCallScreenSourceId] = useState('');
  const [callScreenNotice, setCallScreenNotice] = useState('');
  const [screenStreamSeq, setScreenStreamSeq] = useState(0);

  const [screenObsActive, setScreenObsActive] = useState(false);
  const [screenObsElapsedSec, setScreenObsElapsedSec] = useState(0);
  const [screenObsTargetSec, setScreenObsTargetSec] = useState<number | null>(null);
  const [screenObsFramesCount, setScreenObsFramesCount] = useState(0);
  const [screenObsPickerOpen, setScreenObsPickerOpen] = useState(false);

  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const callCameraOnRef = useRef(false);
  const cameraAttemptSeqRef = useRef(0);
  const cameraNoticeTimerRef = useRef<number | null>(null);

  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenLumaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const callScreenOnRef = useRef(false);
  const callScreenSourcesRef = useRef<{ id: string; name: string }[]>([]);
  const callScreenSourceIdRef = useRef('');
  const screenAttemptSeqRef = useRef(0);
  const screenNoticeTimerRef = useRef<number | null>(null);

  const screenObsActiveRef = useRef(false);
  const screenObsGoalRef = useRef('');
  const screenObsStartedAtRef = useRef(0);
  const screenObsTargetSecRef = useRef<number | null>(null);
  const screenObsFramesRef = useRef<CapturedScreenMoment[]>([]);
  const screenObsCaptureTimerRef = useRef<number | null>(null);
  const screenObsClockTimerRef = useRef<number | null>(null);
  const screenObsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenObsLumaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenObsLastLumaRef = useRef<Uint8Array | null>(null);
  const screenObsLastPushAtRef = useRef(0);
  const screenObsFinishingRef = useRef(false);
  const finishScreenObservationRef = useRef<((stopUserText?: string) => Promise<void>) | null>(
    null,
  );

  useEffect(() => {
    callScreenSourcesRef.current = callScreenSources;
  }, [callScreenSources]);

  useEffect(() => {
    callScreenSourceIdRef.current = callScreenSourceId;
  }, [callScreenSourceId]);

  const showCameraNotice = useCallback((msg: string) => {
    setCallCameraNotice(msg);
    if (cameraNoticeTimerRef.current !== null) {
      window.clearTimeout(cameraNoticeTimerRef.current);
    }
    cameraNoticeTimerRef.current = window.setTimeout(() => {
      cameraNoticeTimerRef.current = null;
      setCallCameraNotice('');
    }, 5500);
  }, []);

  const stopCameraResources = useCallback(() => {
    cameraAttemptSeqRef.current += 1;
    if (cameraNoticeTimerRef.current !== null) {
      window.clearTimeout(cameraNoticeTimerRef.current);
      cameraNoticeTimerRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    callCameraOnRef.current = false;
    setCallCameraOn(false);
    setCallCameraLabel('');
    setCallCameraExpanded(false);
    setCallCameraNotice('');
  }, []);

  const openCameraStreamWithConstraints = useCallback(
    async (targetDeviceId?: string): Promise<MediaStream> => {
      const videoConstraints: MediaTrackConstraints = targetDeviceId
        ? {
            deviceId: { exact: targetDeviceId },
            width: { ideal: 640 },
            height: { ideal: 480 },
          }
        : {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          };
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (
          targetDeviceId &&
          (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError')
        ) {
          return navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: targetDeviceId } },
            audio: false,
          });
        }
        throw err;
      }
    },
    [],
  );

  const startCallCamera = useCallback(
    async (
      preferredDeviceId?: string,
      opts?: { allowAutoPhysicalFallback?: boolean; announceSwitch?: boolean },
    ): Promise<boolean> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        showCameraNotice('Tu dispositivo no permite acceso a la cámara.');
        return false;
      }
      const allowAutoPhysicalFallback = opts?.allowAutoPhysicalFallback !== false;
      const seq = ++cameraAttemptSeqRef.current;
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        cameraStreamRef.current = null;
      }
      try {
        let initialDeviceId = preferredDeviceId;
        if (!initialDeviceId && navigator.mediaDevices.enumerateDevices) {
          try {
            const existing = await navigator.mediaDevices.enumerateDevices();
            if (seq !== cameraAttemptSeqRef.current) return false;
            const videoInputs = existing.filter((d) => d.kind === 'videoinput' && d.deviceId);
            const hasLabels = videoInputs.some((d) => Boolean(d.label));
            if (hasLabels) {
              const sorted = sortCameraDevicesRealFirst(videoInputs);
              setCallCameraDevices(sorted);
              const firstPhysical = sorted.find((d) => d.label && !isVirtualCameraLabel(d.label));
              if (firstPhysical?.deviceId) {
                initialDeviceId = firstPhysical.deviceId;
              }
            }
          } catch {
            // Continuar con getUserMedia por defecto
          }
        }

        const stream = await openCameraStreamWithConstraints(initialDeviceId);
        if (seq !== cameraAttemptSeqRef.current || !callActiveRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }

        const activeTrack = stream.getVideoTracks()[0];
        const activeId = activeTrack?.getSettings?.().deviceId || initialDeviceId || '';
        let sortedDevices: MediaDeviceInfo[] = [];

        if (navigator.mediaDevices.enumerateDevices) {
          try {
            const list = await navigator.mediaDevices.enumerateDevices();
            if (seq !== cameraAttemptSeqRef.current) {
              stream.getTracks().forEach((t) => t.stop());
              return false;
            }
            sortedDevices = sortCameraDevicesRealFirst(
              list.filter((d) => d.kind === 'videoinput'),
            );
            setCallCameraDevices(sortedDevices);
          } catch {
            // Ignorar si no se pueden listar cámaras
          }
        }

        const matchedInfo = sortedDevices.find((d) => d.deviceId && d.deviceId === activeId);
        const resolvedLabel = (activeTrack?.label || matchedInfo?.label || '').trim();

        // Si el SO eligió una cámara virtual (OBS/Iriun) al abrir por defecto, cambiar a la cámara física real
        if (
          !preferredDeviceId &&
          allowAutoPhysicalFallback &&
          isVirtualCameraLabel(resolvedLabel)
        ) {
          const physical = sortedDevices.find(
            (d) =>
              d.deviceId &&
              d.deviceId !== activeId &&
              d.label &&
              !isVirtualCameraLabel(d.label),
          );
          if (physical) {
            stream.getTracks().forEach((t) => t.stop());
            return startCallCamera(physical.deviceId, {
              allowAutoPhysicalFallback: false,
              announceSwitch: false,
            });
          }
        }

        cameraStreamRef.current = stream;
        callCameraOnRef.current = true;
        sessionPromptRef.current = null;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          void cameraVideoRef.current.play().catch(() => {});
        }
        setCallCameraNotice('');
        setCallCameraOn(true);
        setCallCameraLabel(resolvedLabel);
        if (activeId) setCallCameraDeviceId(activeId);
        setCameraStreamSeq((v) => v + 1);
        if (opts?.announceSwitch && resolvedLabel) {
          showCameraNotice(`Cámara: ${resolvedLabel}`);
        }
        return true;
      } catch (err) {
        if (seq !== cameraAttemptSeqRef.current) return false;
        callCameraOnRef.current = false;
        setCallCameraOn(false);
        setCallCameraLabel('');
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          showCameraNotice('Permiso de cámara denegado · la llamada de voz sigue activa.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          showCameraNotice('No se encontró ninguna cámara conectada.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          showCameraNotice('La cámara está siendo usada por otra aplicación.');
        } else {
          showCameraNotice('No se pudo abrir la cámara · la llamada de voz sigue activa.');
        }
        return false;
      }
    },
    [callActiveRef, openCameraStreamWithConstraints, sessionPromptRef, showCameraNotice],
  );

  const toggleCallCamera = useCallback(() => {
    soundEngine.playHover();
    if (callCameraOnRef.current) {
      stopCameraResources();
      sessionPromptRef.current = null;
    } else {
      void startCallCamera(callCameraDeviceId || undefined);
    }
  }, [callCameraDeviceId, sessionPromptRef, startCallCamera, stopCameraResources]);

  const cycleCallCamera = useCallback(async () => {
    if (callCameraDevices.length < 2) return;
    soundEngine.playHover();
    const curIdx = callCameraDevices.findIndex((d) => d.deviceId === callCameraDeviceId);
    const startIdx = curIdx >= 0 ? curIdx : 0;
    for (let offset = 1; offset <= callCameraDevices.length; offset += 1) {
      const nextIdx = (startIdx + offset) % callCameraDevices.length;
      const nextId = callCameraDevices[nextIdx]?.deviceId;
      if (!nextId) continue;
      if (offset < callCameraDevices.length && nextId === callCameraDeviceId) continue;
      const ok = await startCallCamera(nextId, {
        allowAutoPhysicalFallback: false,
        announceSwitch: true,
      });
      if (ok) return;
    }
  }, [callCameraDeviceId, callCameraDevices, startCallCamera]);

  const captureCameraFrame = useCallback(async (): Promise<{
    base64: string;
    mimeType: string;
  } | null> => {
    if (!callCameraOnRef.current) return null;
    return captureLiveTrackFrame(
      cameraStreamRef.current,
      cameraVideoRef.current,
      cameraCanvasRef,
      512,
    );
  }, []);

  const showScreenNotice = useCallback((msg: string, ms = 6000) => {
    setCallScreenNotice(msg);
    if (screenNoticeTimerRef.current !== null) {
      window.clearTimeout(screenNoticeTimerRef.current);
    }
    screenNoticeTimerRef.current = window.setTimeout(() => {
      screenNoticeTimerRef.current = null;
      setCallScreenNotice('');
    }, ms);
  }, []);

  const cancelScreenObservation = useCallback(() => {
    if (screenObsCaptureTimerRef.current !== null) {
      window.clearInterval(screenObsCaptureTimerRef.current);
      screenObsCaptureTimerRef.current = null;
    }
    if (screenObsClockTimerRef.current !== null) {
      window.clearInterval(screenObsClockTimerRef.current);
      screenObsClockTimerRef.current = null;
    }
    screenObsActiveRef.current = false;
    screenObsFinishingRef.current = false;
    screenObsGoalRef.current = '';
    screenObsStartedAtRef.current = 0;
    screenObsTargetSecRef.current = null;
    screenObsFramesRef.current = [];
    screenObsLastLumaRef.current = null;
    screenObsLastPushAtRef.current = 0;
    setScreenObsActive(false);
    setScreenObsElapsedSec(0);
    setScreenObsTargetSec(null);
    setScreenObsFramesCount(0);
    setScreenObsPickerOpen(false);
  }, []);

  const captureObservationFrame = useCallback(async (forceKeep = false) => {
    if (!callScreenOnRef.current) return;
    const frame = await captureLiveTrackFrame(
      screenStreamRef.current,
      screenVideoRef.current,
      screenObsCanvasRef,
      640,
      { quality: 0.72, lumaScratchRef: screenObsLumaCanvasRef },
    );
    if (!frame) return;
    const now = Date.now();
    const elapsedSec = Math.max(0, (now - screenObsStartedAtRef.current) / 1000);
    const visualDiff = hasLumaChanged(screenObsLastLumaRef.current, frame.luma ?? null, 6);
    const heartbeatDue = now - screenObsLastPushAtRef.current >= 8000;
    if (!forceKeep && screenObsFramesRef.current.length > 0 && !visualDiff && !heartbeatDue) {
      return;
    }
    if (frame.luma) screenObsLastLumaRef.current = frame.luma;
    screenObsLastPushAtRef.current = now;
    const nextList = thinCapturedMoments(
      [
        ...screenObsFramesRef.current,
        {
          elapsedSec,
          dataUrl: `data:${frame.mimeType};base64,${frame.base64}`,
          luma: frame.luma ?? null,
        },
      ],
      140,
    );
    screenObsFramesRef.current = nextList;
    setScreenObsFramesCount(nextList.length);
  }, []);

  const finishScreenObservationAndAnalyze = useCallback(
    async (stopUserText?: string) => {
      if (!screenObsActiveRef.current || screenObsFinishingRef.current) return;
      screenObsFinishingRef.current = true;
      const goal = screenObsGoalRef.current || 'Analiza lo que hice en la pantalla paso a paso.';
      const startedAt = screenObsStartedAtRef.current || Date.now();
      const totalDurationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      try {
        await captureObservationFrame(true);
      } catch {
        // Usar las capturas ya acumuladas
      }
      const frames = [...screenObsFramesRef.current];
      cancelScreenObservation();
      if (frames.length === 0) {
        flashCallNotice('No se pudieron capturar fotogramas de la pantalla.');
        return;
      }
      onCallPhaseChange('thinking');
      const storyboards = await buildObservationStoryboards(
        frames,
        totalDurationSec,
        modelQuotaRef.current.isLocal,
      );
      if (storyboards.images.length === 0) {
        flashCallNotice('No se pudo preparar la secuencia visual para analizar.');
        return;
      }
      const promptText =
        stopUserText?.trim() ||
        `Terminé la observación de ${formatElapsedDurationEs(totalDurationSec)}. Analiza todo lo que hice paso a paso.`;
      await onSendObservationTurn({
        kind: 'call',
        userText: promptText,
        demoMode: !isAiConfigReady(aiConfigRef.current),
        overrideImages: storyboards.images,
        observationMeta: {
          goal,
          durationSec: totalDurationSec,
          timestamps: storyboards.selectedTimestamps,
          gridCount: storyboards.images.length,
        },
      });
    },
    [
      aiConfigRef,
      cancelScreenObservation,
      captureObservationFrame,
      flashCallNotice,
      modelQuotaRef,
      onCallPhaseChange,
      onSendObservationTurn,
    ],
  );
  finishScreenObservationRef.current = finishScreenObservationAndAnalyze;

  const startScreenObservation = useCallback(
    (durationSec: number | null, goalText: string) => {
      if (!callScreenOnRef.current || !callActiveRef.current) {
        flashCallNotice('Primero comparte tu pantalla para que la IA pueda observarla.');
        return false;
      }
      cancelScreenObservation();
      const safeDur =
        typeof durationSec === 'number' && Number.isFinite(durationSec)
          ? Math.max(5, Math.min(900, Math.round(durationSec)))
          : null;
      screenObsActiveRef.current = true;
      screenObsGoalRef.current =
        goalText.trim() || 'Analiza lo que hago en pantalla paso a paso y dime cómo mejorar.';
      screenObsStartedAtRef.current = Date.now();
      screenObsTargetSecRef.current = safeDur;
      screenObsFramesRef.current = [];
      screenObsLastLumaRef.current = null;
      screenObsLastPushAtRef.current = 0;
      setScreenObsActive(true);
      setScreenObsElapsedSec(0);
      setScreenObsTargetSec(safeDur);
      setScreenObsFramesCount(0);
      setScreenObsPickerOpen(false);

      void captureObservationFrame(true);
      screenObsCaptureTimerRef.current = window.setInterval(() => {
        if (!screenObsActiveRef.current || !callScreenOnRef.current) {
          cancelScreenObservation();
          return;
        }
        void captureObservationFrame(false);
      }, 1800);
      screenObsClockTimerRef.current = window.setInterval(() => {
        if (!screenObsActiveRef.current) return;
        const elapsed = Math.floor((Date.now() - screenObsStartedAtRef.current) / 1000);
        setScreenObsElapsedSec(elapsed);
        const target = screenObsTargetSecRef.current;
        if (target !== null && elapsed >= target && !screenObsFinishingRef.current) {
          void finishScreenObservationRef.current?.();
        }
      }, 1000);
      return true;
    },
    [callActiveRef, cancelScreenObservation, captureObservationFrame, flashCallNotice],
  );

  const stopScreenShareResources = useCallback(() => {
    screenAttemptSeqRef.current += 1;
    cancelScreenObservation();
    stopSystemEchoRefCapture();
    stopScreenAudioCapture();
    if (screenNoticeTimerRef.current !== null) {
      window.clearTimeout(screenNoticeTimerRef.current);
      screenNoticeTimerRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    callScreenOnRef.current = false;
    setCallScreenOn(false);
    setCallScreenExpanded(false);
    setCallScreenHasAudio(false);
    setCallScreenNotice('');
    resetSubtitlesOnScreenStop();
    if (callActiveRef.current && callMicLiveRef.current && !localSttFallbackRef.current) {
      void startSystemEchoRefCapture();
    }
  }, [
    callActiveRef,
    callMicLiveRef,
    cancelScreenObservation,
    localSttFallbackRef,
    resetSubtitlesOnScreenStop,
    startSystemEchoRefCapture,
    stopScreenAudioCapture,
    stopSystemEchoRefCapture,
  ]);

  const startCallScreenShare = useCallback(
    async (preferredSourceId?: string) => {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        showScreenNotice('Tu entorno no permite compartir pantalla.');
        return;
      }
      const seq = ++screenAttemptSeqRef.current;
      stopSystemEchoRefCapture();
      stopScreenAudioCapture();
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      const isDesktop = Boolean(typeof window !== 'undefined' && window.sumikotoAPI?.isDesktop);
      try {
        if (typeof window !== 'undefined' && window.sumikotoAPI?.listScreenSources) {
          try {
            const list = await window.sumikotoAPI.listScreenSources();
            if (seq === screenAttemptSeqRef.current) {
              setCallScreenSources(list);
              if (preferredSourceId) {
                setCallScreenSourceId(preferredSourceId);
              } else if (list[0]?.id) {
                setCallScreenSourceId(list[0].id);
              }
            }
          } catch {
            // Ignorar
          }
        }
        if (typeof window !== 'undefined' && window.sumikotoAPI?.selectScreenSource) {
          await window.sumikotoAPI.selectScreenSource(preferredSourceId || null);
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              displaySurface: 'monitor',
              frameRate: { ideal: 12, max: 20 },
            } as MediaTrackConstraints,
            audio: true,
          });
        } catch (err) {
          const name = err instanceof Error ? err.name : '';
          if (!isDesktop && (name === 'AbortError' || name === 'NotAllowedError')) {
            throw err;
          }
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: false,
          });
        }

        if (seq !== screenAttemptSeqRef.current || !callActiveRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.addEventListener('ended', () => {
            if (seq === screenAttemptSeqRef.current) {
              stopScreenShareResources();
              sessionPromptRef.current = null;
            }
          });
        }

        const hasAudio = stream.getAudioTracks().length > 0;
        screenStreamRef.current = stream;
        callScreenOnRef.current = true;
        sessionPromptRef.current = null;
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = stream;
          void screenVideoRef.current.play().catch(() => {});
        }
        setCallScreenNotice('');
        setCallScreenOn(true);
        setCallScreenHasAudio(hasAudio);
        setScreenStreamSeq((v) => v + 1);

        if (hasAudio && callScreenSubsOnRef.current) {
          startScreenAudioCapture(stream);
        } else if (hasAudio) {
          void startSystemEchoRefCapture(stream);
        } else {
          callScreenSubsOnRef.current = false;
          showScreenNotice(
            'Pantalla compartida sin audio · activa audio del sistema para subtítulos JP.',
          );
          if (callActiveRef.current && callMicLiveRef.current && !localSttFallbackRef.current) {
            void startSystemEchoRefCapture();
          }
        }
      } catch (err) {
        if (seq !== screenAttemptSeqRef.current) return;
        if (isDesktop && window.sumikotoAPI?.canSilentSystemLoopback) {
          const hasScreenPerm = await window.sumikotoAPI
            .canSilentSystemLoopback()
            .catch(() => true);
          if (seq !== screenAttemptSeqRef.current) return;
          if (!hasScreenPerm) {
            showScreenNotice(
              'Falta permiso de Grabación de pantalla en macOS: actívalo en Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla y reinicia SUMIKOTO.',
              9500,
            );
            return;
          }
        }
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError' || name === 'NotAllowedError') {
          showScreenNotice('Transmisión de pantalla cancelada.');
        } else {
          showScreenNotice('No se pudo compartir la pantalla.');
        }
      }
    },
    [
      callActiveRef,
      callMicLiveRef,
      callScreenSubsOnRef,
      localSttFallbackRef,
      sessionPromptRef,
      showScreenNotice,
      startScreenAudioCapture,
      startSystemEchoRefCapture,
      stopScreenAudioCapture,
      stopScreenShareResources,
      stopSystemEchoRefCapture,
    ],
  );

  const toggleCallScreenShare = useCallback(() => {
    soundEngine.playHover();
    if (callScreenOnRef.current) {
      stopScreenShareResources();
      sessionPromptRef.current = null;
    } else {
      void startCallScreenShare(callScreenSourceId || undefined);
    }
  }, [callScreenSourceId, sessionPromptRef, startCallScreenShare, stopScreenShareResources]);

  const cycleCallScreenSource = useCallback(() => {
    if (callScreenSources.length < 2) return;
    soundEngine.playHover();
    const curIdx = callScreenSources.findIndex((s) => s.id === callScreenSourceId);
    const nextIdx = (curIdx + 1) % callScreenSources.length;
    const nextId = callScreenSources[nextIdx]?.id;
    if (nextId) {
      void startCallScreenShare(nextId);
    }
  }, [callScreenSourceId, callScreenSources, startCallScreenShare]);

  const captureScreenFrame = useCallback(async (): Promise<{
    base64: string;
    mimeType: string;
  } | null> => {
    if (!callScreenOnRef.current) return null;
    return captureLiveTrackFrame(
      screenStreamRef.current,
      screenVideoRef.current,
      screenCanvasRef,
      896,
    );
  }, []);

  useEffect(() => {
    const video = cameraVideoRef.current;
    if (!callCameraOn || subTab !== 'call' || !video || !cameraStreamRef.current) return;
    if (video.srcObject !== cameraStreamRef.current) {
      video.srcObject = cameraStreamRef.current;
    }
    void video.play().catch(() => {});
  }, [callCameraOn, subTab, hasAnyCallMessages, callPhase, cameraStreamSeq]);

  useEffect(() => {
    const video = screenVideoRef.current;
    if (!callScreenOn || subTab !== 'call' || !video || !screenStreamRef.current) return;
    if (video.srcObject !== screenStreamRef.current) {
      video.srcObject = screenStreamRef.current;
    }
    void video.play().catch(() => {});
  }, [callScreenOn, subTab, hasAnyCallMessages, callPhase, screenStreamSeq]);

  return {
    callCameraOn,
    callCameraOnRef,
    callCameraExpanded,
    setCallCameraExpanded,
    callCameraDevices,
    callCameraLabel,
    callCameraNotice,
    cameraVideoRef,
    showCameraNotice,
    stopCameraResources,
    toggleCallCamera,
    cycleCallCamera,
    captureCameraFrame,
    callScreenOn,
    callScreenOnRef,
    callScreenExpanded,
    setCallScreenExpanded,
    callScreenHasAudio,
    callScreenSources,
    callScreenSourcesRef,
    callScreenSourceIdRef,
    callScreenNotice,
    screenStreamRef,
    screenVideoRef,
    screenCanvasRef,
    screenLumaCanvasRef,
    showScreenNotice,
    stopScreenShareResources,
    toggleCallScreenShare,
    cycleCallScreenSource,
    captureScreenFrame,
    screenObsActive,
    screenObsActiveRef,
    screenObsElapsedSec,
    screenObsTargetSec,
    screenObsFramesCount,
    screenObsPickerOpen,
    setScreenObsPickerOpen,
    startScreenObservation,
    cancelScreenObservation,
    finishScreenObservationAndAnalyze,
    finishScreenObservationRef,
  };
}
