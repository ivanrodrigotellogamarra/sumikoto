import { useCallback, useEffect, useRef, useState } from 'react';
import { pushSttStreamChunk, resetSttStream, transcribeSpokenAudio } from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import { int16ToBase64 } from '../../shared/audioEncoding';
import type { AiConfig } from '../../types/app';
import {
  buildProcessedMicStream,
  downsampleFloat32ToInt16,
  encodeBlobToWav16kBase64,
  isTextOverlapVideoEcho,
  joinDictatedText,
  pickPhysicalMicConstraints,
  type AiSubTab,
} from './aiPracticeUtils';

export type CallPhase = 'idle' | 'listening' | 'speaking' | 'thinking' | 'ai_speaking';

export interface SendTurnPayload {
  userText?: string;
  preTranscribedText?: string;
  kind: 'chat' | 'call';
  audioBlob?: Blob;
  demoMode?: boolean;
}

export interface UseLiveVoiceCallParams {
  aiReady: boolean;
  inputText: string;
  setInputText: React.Dispatch<React.SetStateAction<string>>;
  setErrorMsg: React.Dispatch<React.SetStateAction<string>>;
  setSubTab: React.Dispatch<React.SetStateAction<AiSubTab>>;
  setEditingMsgId: React.Dispatch<React.SetStateAction<string | null>>;
  setEditingText: React.Dispatch<React.SetStateAction<string>>;
  closePopovers: () => void;
  updateAiPrefs: (patch: Partial<AiConfig>) => Promise<void>;
  sttDeckWordsJa: string[];
  aiConfigRef: React.MutableRefObject<AiConfig>;
  busyRef: React.MutableRefObject<boolean>;
  editingMsgIdRef: React.MutableRefObject<string | null>;
  callCameraOnRef: React.MutableRefObject<boolean>;
  callScreenOnRef: React.MutableRefObject<boolean>;
  callScreenSubsOnRef: React.MutableRefObject<boolean>;
  screenStreamRef: React.MutableRefObject<MediaStream | null>;
  recentScreenSubEntriesRef: React.MutableRefObject<Array<{ text: string; at: number }>>;
  speechDrainingRef?: React.MutableRefObject<boolean>;
  readAloudSessionRef?: React.MutableRefObject<unknown>;
  chatInputRef: React.RefObject<HTMLInputElement | null>;
  stopCameraResourcesRef: React.MutableRefObject<() => void>;
  stopScreenShareResourcesRef: React.MutableRefObject<() => void>;
  resetStreamingAndVoiceRef: React.MutableRefObject<() => void>;
  sendTurnRef: React.MutableRefObject<((params: SendTurnPayload) => Promise<void>) | null>;
}

export function useLiveVoiceCall({
  aiReady,
  inputText,
  setInputText,
  setErrorMsg,
  setSubTab,
  setEditingMsgId,
  setEditingText,
  closePopovers,
  updateAiPrefs,
  sttDeckWordsJa,
  aiConfigRef,
  busyRef,
  editingMsgIdRef,
  callScreenOnRef,
  callScreenSubsOnRef,
  screenStreamRef,
  recentScreenSubEntriesRef,
  speechDrainingRef,
  readAloudSessionRef,
  chatInputRef,
  stopCameraResourcesRef,
  stopScreenShareResourcesRef,
  resetStreamingAndVoiceRef,
  sendTurnRef,
}: UseLiveVoiceCallParams) {
  const [callActive, setCallActive] = useState(false);
  const [callMicLive, setCallMicLive] = useState(false);
  const [callMicMuted, setCallMicMuted] = useState(false);
  const [callMicNotice, setCallMicNotice] = useState('');
  const [liveHeardPreview, setLiveHeardPreview] = useState('');
  const [callInputText, setCallInputText] = useState('');
  const [callPhase, setCallPhase] = useState<CallPhase>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [chatRecording, setChatRecording] = useState(false);
  const [chatTranscribing, setChatTranscribing] = useState(false);

  const callActiveRef = useRef(false);
  const callMicLiveRef = useRef(false);
  const callMicMutedRef = useRef(false);
  const callPhaseRef = useRef<CallPhase>('idle');

  const streamRef = useRef<MediaStream | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardNextRecordingRef = useRef(false);
  const noiseFloorRef = useRef(0.012);
  const vadOnsetStartRef = useRef<number | null>(null);
  const vadSpeakingRef = useRef(false);
  const vadSilenceStartRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef(0);
  const echoCooldownUntilRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const pcmProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmMuteGainRef = useRef<GainNode | null>(null);
  const pcmAccumRef = useRef<number[]>([]);
  const pcmQueueRef = useRef<Int16Array[]>([]);
  const pcmSendingRef = useRef(false);
  const muteFlushPendingRef = useRef(false);
  const localSttFallbackRef = useRef(false);
  const fallbackLoopActiveRef = useRef(false);
  const callAttemptSeqRef = useRef(0);
  const sttStreamGenRef = useRef(0);
  const sttModelSwitchingRef = useRef(false);

  const sysEchoRefStreamRef = useRef<MediaStream | null>(null);
  const sysEchoRefOwnsStreamRef = useRef(false);
  const sysEchoRefCtxRef = useRef<AudioContext | null>(null);
  const sysEchoRefProcRef = useRef<ScriptProcessorNode | null>(null);
  const sysEchoRefMuteGainRef = useRef<GainNode | null>(null);
  const sysEchoRefAccumRef = useRef<number[]>([]);
  const sysEchoRefQueueRef = useRef<Int16Array[]>([]);
  const sysEchoRefSendingRef = useRef(false);
  const sysEchoRefGenRef = useRef(0);
  const sysEchoRefWasLoudRef = useRef(false);

  const discardChatRecRef = useRef(false);
  const chatRecRef = useRef<MediaRecorder | null>(null);
  const chatChunksRef = useRef<Blob[]>([]);
  const chatAudioCtxRef = useRef<AudioContext | null>(null);
  const chatRecordingRef = useRef(false);
  const chatStreamRef = useRef<MediaStream | null>(null);
  const chatPcmProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const chatPcmMuteGainRef = useRef<GainNode | null>(null);
  const chatPcmAccumRef = useRef<number[]>([]);
  const chatPcmQueueRef = useRef<Int16Array[]>([]);
  const chatPcmSendingRef = useRef(false);
  const chatFlushPendingRef = useRef(false);
  const chatDictateGenRef = useRef(0);
  const chatDictateTurnGenRef = useRef(0);
  const chatNeedStreamResetRef = useRef(false);
  const chatHadEditWithoutAudioRef = useRef(false);
  const chatTranscribingRef = useRef(false);
  const chatDictateBaseRef = useRef('');
  const chatSttFallbackRef = useRef(false);
  const stopChatDictationRef = useRef<((flushFinal: boolean) => void) | null>(null);
  const drainPcmStreamQueueRef = useRef<(() => Promise<void>) | null>(null);

  const setChatTranscribingSync = useCallback((next: boolean) => {
    chatTranscribingRef.current = next;
    setChatTranscribing(next);
  }, []);

  useEffect(() => {
    callActiveRef.current = callActive;
  }, [callActive]);
  useEffect(() => {
    callMicLiveRef.current = callMicLive;
  }, [callMicLive]);
  useEffect(() => {
    callMicMutedRef.current = callMicMuted;
  }, [callMicMuted]);
  useEffect(() => {
    callPhaseRef.current = callPhase;
  }, [callPhase]);
  useEffect(() => {
    chatRecordingRef.current = chatRecording;
  }, [chatRecording]);

  const setCallPhaseSync = useCallback<React.Dispatch<React.SetStateAction<CallPhase>>>(
    (next) => {
      if (typeof next === 'function') {
        setCallPhase((prev) => {
          const resolved = next(prev);
          callPhaseRef.current = resolved;
          return resolved;
        });
      } else {
        callPhaseRef.current = next;
        setCallPhase(next);
      }
    },
    [],
  );

  const isAiAudioPlaying = useCallback(
    () =>
      callPhaseRef.current === 'ai_speaking' ||
      Boolean(speechDrainingRef?.current) ||
      Boolean(readAloudSessionRef?.current),
    [readAloudSessionRef, speechDrainingRef],
  );

  const bumpSttStreamGen = useCallback(() => {
    sttStreamGenRef.current += 1;
    muteFlushPendingRef.current = false;
    pcmAccumRef.current = [];
    pcmQueueRef.current = [];
    void resetSttStream();
  }, []);

  const flashCallNotice = useCallback((msg: string, ms = 2600) => {
    setCallMicNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setCallMicNotice((curr) => (curr === msg ? '' : curr));
    }, ms);
  }, []);

  const stopSystemEchoRefCapture = useCallback(() => {
    sysEchoRefGenRef.current += 1;
    sysEchoRefAccumRef.current = [];
    sysEchoRefQueueRef.current = [];
    sysEchoRefSendingRef.current = false;
    sysEchoRefWasLoudRef.current = false;
    if (sysEchoRefProcRef.current) {
      try {
        sysEchoRefProcRef.current.onaudioprocess = null;
        sysEchoRefProcRef.current.disconnect();
      } catch {
        // Ignorar
      }
      sysEchoRefProcRef.current = null;
    }
    if (sysEchoRefMuteGainRef.current) {
      try {
        sysEchoRefMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      sysEchoRefMuteGainRef.current = null;
    }
    if (sysEchoRefCtxRef.current) {
      sysEchoRefCtxRef.current.close().catch(() => {});
      sysEchoRefCtxRef.current = null;
    }
    if (sysEchoRefOwnsStreamRef.current && sysEchoRefStreamRef.current) {
      sysEchoRefStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignorar
        }
      });
    }
    sysEchoRefStreamRef.current = null;
    sysEchoRefOwnsStreamRef.current = false;
    void resetSttStream('sys_ref');
  }, []);

  const startSystemEchoRefCapture = useCallback(
    async (existingStream?: MediaStream | null) => {
      stopSystemEchoRefCapture();
      const myGen = sysEchoRefGenRef.current;
      if (!callActiveRef.current || callScreenSubsOnRef.current) return;

      let refStream: MediaStream | null = null;
      let ownsStream = false;

      const candidate =
        existingStream && existingStream.getAudioTracks().length > 0
          ? existingStream
          : screenStreamRef.current && screenStreamRef.current.getAudioTracks().length > 0
            ? screenStreamRef.current
            : null;

      if (candidate) {
        refStream = candidate;
        ownsStream = false;
      } else if (window.sumikotoAPI?.isDesktop && navigator.mediaDevices?.getDisplayMedia) {
        try {
          const allowed = await window.sumikotoAPI.canSilentSystemLoopback?.();
          if (
            !allowed ||
            myGen !== sysEchoRefGenRef.current ||
            !callActiveRef.current ||
            callScreenSubsOnRef.current
          ) {
            return;
          }
          const raw = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: 16 },
              height: { ideal: 16 },
              frameRate: { ideal: 1, max: 2 },
            },
            audio: true,
          });
          // Detener de inmediato las pistas de video para evitar borde amarillo/consumo GPU en Windows WGC
          raw.getVideoTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignorar
            }
          });
          if (
            myGen !== sysEchoRefGenRef.current ||
            !callActiveRef.current ||
            callScreenSubsOnRef.current ||
            !raw.getAudioTracks().some((t) => t.readyState === 'live')
          ) {
            raw.getTracks().forEach((t) => {
              try {
                t.stop();
              } catch {
                // Ignorar
              }
            });
            return;
          }
          refStream = raw;
          ownsStream = true;
        } catch {
          return;
        }
      }

      if (
        !refStream ||
        myGen !== sysEchoRefGenRef.current ||
        !callActiveRef.current ||
        callScreenSubsOnRef.current
      ) {
        if (ownsStream && refStream) {
          refStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignorar
            }
          });
        }
        return;
      }

      const audioTracks = refStream.getAudioTracks().filter((t) => t.readyState === 'live');
      if (audioTracks.length === 0) {
        if (ownsStream) {
          refStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignorar
            }
          });
        }
        return;
      }

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        const source = audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        const muteGain = audioCtx.createGain();
        muteGain.gain.value = 0; // Cero audio duplicado por parlantes
        source.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(audioCtx.destination);

        sysEchoRefStreamRef.current = refStream;
        sysEchoRefOwnsStreamRef.current = ownsStream;
        sysEchoRefCtxRef.current = audioCtx;
        sysEchoRefProcRef.current = processor;
        sysEchoRefMuteGainRef.current = muteGain;

        const TARGET_CHUNK = 4096; // 256 ms a 16 kHz

        const drainSysEchoRef = async () => {
          if (sysEchoRefSendingRef.current) return;
          sysEchoRefSendingRef.current = true;
          try {
            while (
              sysEchoRefQueueRef.current.length > 0 &&
              myGen === sysEchoRefGenRef.current &&
              callActiveRef.current &&
              !callScreenSubsOnRef.current
            ) {
              const chunk = sysEchoRefQueueRef.current.shift();
              if (!chunk) continue;
              const b64 = int16ToBase64(chunk);
              await pushSttStreamChunk(b64, 'mixed', false, 'sys_ref');
            }
          } finally {
            sysEchoRefSendingRef.current = false;
          }
        };

        processor.onaudioprocess = (ev) => {
          if (
            myGen !== sysEchoRefGenRef.current ||
            !callActiveRef.current ||
            callScreenSubsOnRef.current
          ) {
            return;
          }
          const ch = ev.inputBuffer.getChannelData(0);
          const resampled = downsampleFloat32ToInt16(ch, audioCtx.sampleRate, 16000);
          for (let i = 0; i < resampled.length; i += 1) {
            sysEchoRefAccumRef.current.push(resampled[i]);
          }
          if (sysEchoRefAccumRef.current.length >= TARGET_CHUNK) {
            const slice = Int16Array.from(sysEchoRefAccumRef.current.splice(0, TARGET_CHUNK));
            let sumSq = 0;
            for (let i = 0; i < slice.length; i += 1) {
              const v = slice[i] / 32768;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / slice.length);
            if (rms < 0.0018) {
              if (!sysEchoRefWasLoudRef.current) {
                return;
              }
              sysEchoRefWasLoudRef.current = false;
            } else {
              sysEchoRefWasLoudRef.current = true;
            }
            while (sysEchoRefQueueRef.current.length >= 2) {
              sysEchoRefQueueRef.current.shift();
            }
            sysEchoRefQueueRef.current.push(slice);
            void drainSysEchoRef();
          }
        };
      } catch {
        stopSystemEchoRefCapture();
      }
    },
    [callScreenSubsOnRef, screenStreamRef, stopSystemEchoRefCapture],
  );

  const stopCallResources = useCallback(() => {
    callAttemptSeqRef.current += 1;
    callActiveRef.current = false;
    stopCameraResourcesRef.current();
    stopSystemEchoRefCapture();
    stopScreenShareResourcesRef.current();
    recentScreenSubEntriesRef.current = [];
    soundEngine.setCallDucking(false);
    bumpSttStreamGen();
    callMicLiveRef.current = false;
    callMicMutedRef.current = false;
    fallbackLoopActiveRef.current = false;
    pcmSendingRef.current = false;
    setCallActive(false);
    setCallMicLive(false);
    setCallMicMuted(false);
    setCallMicNotice('');
    setLiveHeardPreview('');
    setCallPhaseSync('idle');
    setMicLevel(0);
    vadSpeakingRef.current = false;
    vadSilenceStartRef.current = null;
    vadOnsetStartRef.current = null;
    echoCooldownUntilRef.current = 0;
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pcmProcessorRef.current) {
      try {
        pcmProcessorRef.current.onaudioprocess = null;
        pcmProcessorRef.current.disconnect();
      } catch {
        // Ignorar
      }
      pcmProcessorRef.current = null;
    }
    if (pcmMuteGainRef.current) {
      try {
        pcmMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      pcmMuteGainRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      discardNextRecordingRef.current = true;
      try {
        recorderRef.current.stop();
      } catch {
        // Ignorar
      }
    }
    recorderRef.current = null;
    recordStreamRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, [
    bumpSttStreamGen,
    recentScreenSubEntriesRef,
    setCallPhaseSync,
    stopCameraResourcesRef,
    stopScreenShareResourcesRef,
    stopSystemEchoRefCapture,
  ]);

  const startCallTurnRecording = useCallback(() => {
    const stream = recordStreamRef.current ?? streamRef.current;
    if (!stream || recorderRef.current) return;
    try {
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      recordingStartedAtRef.current = performance.now();
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        recorderRef.current = null;
        const durationMs = performance.now() - recordingStartedAtRef.current;
        const discard = discardNextRecordingRef.current;
        discardNextRecordingRef.current = false;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        chunksRef.current = [];
        if (discard || !callActiveRef.current || durationMs < 220 || blob.size < 900) return;
        void sendTurnRef.current?.({ kind: 'call', audioBlob: blob });
      };
      recorderRef.current = rec;
      rec.start();
      setCallPhaseSync('speaking');
    } catch {
      setErrorMsg('No se pudo iniciar la grabación de audio para la llamada.');
    }
  }, [sendTurnRef, setCallPhaseSync, setErrorMsg]);

  const stopCallTurnRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    vadSpeakingRef.current = false;
    vadSilenceStartRef.current = null;
  }, []);

  const handleBargeIn = useCallback(() => {
    resetStreamingAndVoiceRef.current();
    bumpSttStreamGen();
    echoCooldownUntilRef.current = performance.now() + 250;
    if (callActiveRef.current) {
      setCallPhaseSync(callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle');
    }
  }, [bumpSttStreamGen, resetStreamingAndVoiceRef, setCallPhaseSync]);

  const startFallbackRmsLoop = useCallback(() => {
    if (fallbackLoopActiveRef.current || !analyserRef.current || !audioCtxRef.current) return;
    fallbackLoopActiveRef.current = true;
    const analyser = analyserRef.current;
    const samples = new Uint8Array(analyser.frequencyBinCount);
    const loop = () => {
      if (!callActiveRef.current || !analyserRef.current || !fallbackLoopActiveRef.current) return;
      const now = performance.now();
      if (
        callMicMutedRef.current ||
        isAiAudioPlaying() ||
        now < echoCooldownUntilRef.current
      ) {
        setMicLevel(0);
        vadOnsetStartRef.current = null;
        rafRef.current = requestAnimationFrame(loop);
        return;
      }
      analyser.getByteTimeDomainData(samples);
      let sumSq = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const v = (samples[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / samples.length);
      const nsOn = aiConfigRef.current.noiseSuppression;
      if (!vadSpeakingRef.current && rms < noiseFloorRef.current * 1.9 + 0.015) {
        noiseFloorRef.current = Math.max(
          0.006,
          Math.min(0.055, noiseFloorRef.current * 0.94 + rms * 0.06),
        );
      }
      const speechThreshold = nsOn ? Math.max(0.025, noiseFloorRef.current * 2.0 + 0.012) : 0.03;
      if (!busyRef.current && !editingMsgIdRef.current) {
        if (rms > speechThreshold) {
          vadSilenceStartRef.current = null;
          if (!vadSpeakingRef.current) {
            if (vadOnsetStartRef.current === null) vadOnsetStartRef.current = now;
            if (now - vadOnsetStartRef.current >= 140) {
              vadOnsetStartRef.current = null;
              vadSpeakingRef.current = true;
              startCallTurnRecording();
            }
          }
        } else {
          vadOnsetStartRef.current = null;
          if (vadSpeakingRef.current) {
            if (vadSilenceStartRef.current === null) {
              vadSilenceStartRef.current = now;
            } else if (now - vadSilenceStartRef.current > 1150) {
              stopCallTurnRecording();
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [
    aiConfigRef,
    busyRef,
    editingMsgIdRef,
    isAiAudioPlaying,
    startCallTurnRecording,
    stopCallTurnRecording,
  ]);

  const drainPcmStreamQueue = useCallback(async () => {
    if (pcmSendingRef.current) return;
    pcmSendingRef.current = true;
    try {
      while (
        (pcmQueueRef.current.length > 0 || muteFlushPendingRef.current) &&
        callActiveRef.current
      ) {
        if (
          sttModelSwitchingRef.current ||
          editingMsgIdRef.current !== null ||
          busyRef.current ||
          isAiAudioPlaying() ||
          (callMicMutedRef.current && !muteFlushPendingRef.current) ||
          (!muteFlushPendingRef.current && performance.now() < echoCooldownUntilRef.current)
        ) {
          muteFlushPendingRef.current = false;
          pcmQueueRef.current = [];
          break;
        }
        const isFlush = muteFlushPendingRef.current;
        muteFlushPendingRef.current = false;
        const pendingChunks = pcmQueueRef.current.splice(0, pcmQueueRef.current.length);
        const totalLen = pendingChunks.reduce((acc, c) => acc + c.length, 0);
        let b64 = '';
        if (totalLen > 0) {
          const merged = new Int16Array(totalLen);
          let offset = 0;
          for (const c of pendingChunks) {
            merged.set(c, offset);
            offset += c.length;
          }
          b64 = int16ToBase64(merged);
        }
        const myGen = sttStreamGenRef.current;
        const res = await pushSttStreamChunk(b64, aiConfigRef.current.languageMode, isFlush);
        if (
          myGen !== sttStreamGenRef.current ||
          editingMsgIdRef.current !== null ||
          !callActiveRef.current ||
          busyRef.current ||
          isAiAudioPlaying()
        ) {
          break;
        }

        if (!res) {
          localSttFallbackRef.current = true;
          if (pcmProcessorRef.current) {
            try {
              pcmProcessorRef.current.onaudioprocess = null;
              pcmProcessorRef.current.disconnect();
            } catch {
              // Ignorar
            }
            pcmProcessorRef.current = null;
          }
          if (
            callMicMutedRef.current &&
            !busyRef.current &&
            !isAiAudioPlaying()
          ) {
            setLiveHeardPreview('');
            setMicLevel(0);
            setCallPhaseSync('idle');
          } else {
            startFallbackRmsLoop();
          }
          break;
        }

        if (res.state === 'final' && res.word_detected && res.text) {
          if (isTextOverlapVideoEcho(res.text, recentScreenSubEntriesRef.current)) {
            pcmQueueRef.current = [];
            pcmAccumRef.current = [];
            muteFlushPendingRef.current = false;
            setLiveHeardPreview('');
            setMicLevel(0);
            if (callPhaseRef.current === 'speaking') {
              setCallPhaseSync('listening');
            }
            flashCallNotice('Audio de video ignorado · escuchando solo tu voz');
            continue;
          }
          pcmQueueRef.current = [];
          pcmAccumRef.current = [];
          muteFlushPendingRef.current = false;
          setLiveHeardPreview('');
          setMicLevel(0);
          void sendTurnRef.current?.({ kind: 'call', preTranscribedText: res.text });
          break;
        }

        if (callMicMutedRef.current && !muteFlushPendingRef.current) {
          setLiveHeardPreview('');
          setMicLevel(0);
          if (!busyRef.current && !isAiAudioPlaying()) {
            setCallPhaseSync('idle');
          }
          break;
        }

        if (res.state === 'hearing_words' && res.word_detected) {
          if (
            res.partial_text &&
            isTextOverlapVideoEcho(res.partial_text, recentScreenSubEntriesRef.current)
          ) {
            setLiveHeardPreview('');
            setMicLevel(0);
            if (callPhaseRef.current === 'speaking') {
              setCallPhaseSync('listening');
            }
            continue;
          }
          setCallPhaseSync('speaking');
          setLiveHeardPreview(res.partial_text || '');
          setMicLevel(0.65);
        } else if (
          res.echo_blocked ||
          res.reason === 'pc_audio_echo' ||
          res.reason === 'video_subtitle_echo'
        ) {
          setLiveHeardPreview('');
          setMicLevel(0);
          if (callPhaseRef.current === 'speaking') {
            setCallPhaseSync('listening');
          }
        } else {
          setLiveHeardPreview('');
          setMicLevel(0);
          if (callPhaseRef.current === 'speaking') {
            setCallPhaseSync('listening');
          }
        }
      }
    } finally {
      pcmSendingRef.current = false;
    }
  }, [
    aiConfigRef,
    busyRef,
    editingMsgIdRef,
    flashCallNotice,
    isAiAudioPlaying,
    recentScreenSubEntriesRef,
    sendTurnRef,
    setCallPhaseSync,
    startFallbackRmsLoop,
  ]);
  drainPcmStreamQueueRef.current = drainPcmStreamQueue;

  const startVoiceCall = useCallback(
    async (overrideNs?: boolean, keepMuted = false) => {
      const attemptSeq = ++callAttemptSeqRef.current;
      setErrorMsg('');
      setCallMicNotice('');
      setLiveHeardPreview('');
      const useNs =
        typeof overrideNs === 'boolean' ? overrideNs : aiConfigRef.current.noiseSuppression;

      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      fallbackLoopActiveRef.current = false;
      pcmSendingRef.current = false;
      if (pcmProcessorRef.current) {
        try {
          pcmProcessorRef.current.onaudioprocess = null;
          pcmProcessorRef.current.disconnect();
        } catch {
          // Ignorar
        }
        pcmProcessorRef.current = null;
      }
      if (pcmMuteGainRef.current) {
        try {
          pcmMuteGainRef.current.disconnect();
        } catch {
          // Ignorar
        }
        pcmMuteGainRef.current = null;
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        discardNextRecordingRef.current = true;
        try {
          recorderRef.current.stop();
        } catch {
          // Ignorar
        }
      }
      recorderRef.current = null;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      recordStreamRef.current = null;
      analyserRef.current = null;
      vadSpeakingRef.current = false;
      vadSilenceStartRef.current = null;
      vadOnsetStartRef.current = null;
      noiseFloorRef.current = 0.012;
      bumpSttStreamGen();

      soundEngine.setCallDucking(true);
      callActiveRef.current = true;
      callMicMutedRef.current = keepMuted;
      setCallActive(true);
      setCallMicMuted(keepMuted);

      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        callMicLiveRef.current = false;
        setCallMicLive(false);
        setCallPhaseSync('idle');
        setCallMicNotice(
          'Micrófono no disponible · puedes escribir abajo y la IA te responderá con voz.',
        );
        return;
      }

      try {
        const audioConstraints = await pickPhysicalMicConstraints(useNs);
        if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) return;
        const rawStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
        });
        if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) {
          rawStream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (keepMuted) {
          rawStream.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
        }
        const primaryTrack = rawStream.getAudioTracks()[0];
        if (primaryTrack) {
          primaryTrack.onended = () => {
            if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) return;
            callMicLiveRef.current = false;
            setCallMicLive(false);
            setMicLevel(0);
            setLiveHeardPreview('');
            if (pcmProcessorRef.current) {
              try {
                pcmProcessorRef.current.onaudioprocess = null;
                pcmProcessorRef.current.disconnect();
              } catch {
                // Ignorar
              }
              pcmProcessorRef.current = null;
            }
            fallbackLoopActiveRef.current = false;
            if (!busyRef.current && !isAiAudioPlaying()) {
              setCallPhaseSync('idle');
            }
            setCallMicNotice(
              'Se desconectó el micrófono · pulsa el icono de micrófono para reconectar o escribe abajo.',
            );
          };
        }
        streamRef.current = rawStream;
        const { audioCtx, outputNode, analyser, recordStream } = buildProcessedMicStream(
          rawStream,
          useNs,
        );
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) {
          rawStream.getTracks().forEach((t) => t.stop());
          audioCtx.close().catch(() => {});
          return;
        }
        audioCtxRef.current = audioCtx;
        analyserRef.current = analyser;
        recordStreamRef.current = recordStream;

        callMicLiveRef.current = true;
        setCallMicLive(true);
        if (!busyRef.current && !isAiAudioPlaying()) {
          setCallPhaseSync(keepMuted ? 'idle' : 'listening');
        }

        if (localSttFallbackRef.current || typeof audioCtx.createScriptProcessor !== 'function') {
          startFallbackRmsLoop();
          return;
        }

        if (!callScreenSubsOnRef.current) {
          void startSystemEchoRefCapture(callScreenOnRef.current ? screenStreamRef.current : null);
        }

        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        const muteGain = audioCtx.createGain();
        muteGain.gain.value = 0;
        outputNode.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(audioCtx.destination);
        pcmProcessorRef.current = processor;
        pcmMuteGainRef.current = muteGain;

        const TARGET_CHUNK = 4096;
        processor.onaudioprocess = (ev) => {
          if (!callActiveRef.current || callMicMutedRef.current) return;
          if (
            busyRef.current ||
            isAiAudioPlaying() ||
            performance.now() < echoCooldownUntilRef.current
          ) {
            pcmAccumRef.current = [];
            return;
          }
          const channel = ev.inputBuffer.getChannelData(0);
          const resampled = downsampleFloat32ToInt16(channel, audioCtx.sampleRate, 16000);
          for (let i = 0; i < resampled.length; i += 1) {
            pcmAccumRef.current.push(resampled[i]);
          }
          if (pcmAccumRef.current.length >= TARGET_CHUNK) {
            const slice = Int16Array.from(pcmAccumRef.current.splice(0, TARGET_CHUNK));
            if (pcmQueueRef.current.length < 48) {
              pcmQueueRef.current.push(slice);
            }
            void drainPcmStreamQueueRef.current?.();
          }
        };
      } catch {
        if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) return;
        callMicLiveRef.current = false;
        setCallMicLive(false);
        setCallPhaseSync('idle');
        setMicLevel(0);
        setCallMicNotice(
          'Micrófono no disponible · puedes escribir abajo y la IA te responderá con voz.',
        );
      }
    },
    [
      aiConfigRef,
      bumpSttStreamGen,
      busyRef,
      callScreenOnRef,
      callScreenSubsOnRef,
      isAiAudioPlaying,
      screenStreamRef,
      setCallPhaseSync,
      setErrorMsg,
      startFallbackRmsLoop,
      startSystemEchoRefCapture,
    ],
  );

  const toggleNoiseSuppression = useCallback(() => {
    soundEngine.playHover();
    const nextNs = !aiConfigRef.current.noiseSuppression;
    void updateAiPrefs({ noiseSuppression: nextNs });
    if (callActiveRef.current && callMicLiveRef.current) {
      void startVoiceCall(nextNs, callMicMutedRef.current);
    }
  }, [aiConfigRef, startVoiceCall, updateAiPrefs]);

  const toggleCallMicMute = useCallback(() => {
    soundEngine.playHover();
    if (!callMicLiveRef.current) {
      void startVoiceCall();
      return;
    }
    const nextMuted = !callMicMutedRef.current;
    callMicMutedRef.current = nextMuted;
    setCallMicMuted(nextMuted);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted;
      });
    }
    if (nextMuted) {
      setMicLevel(0);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        discardNextRecordingRef.current = false;
        stopCallTurnRecording();
      } else if (
        !localSttFallbackRef.current &&
        !busyRef.current &&
        !isAiAudioPlaying() &&
        editingMsgIdRef.current === null
      ) {
        if (pcmAccumRef.current.length > 0) {
          const tail = pcmAccumRef.current.splice(0, pcmAccumRef.current.length);
          pcmQueueRef.current.push(Int16Array.from(tail));
        }
        muteFlushPendingRef.current = true;
        void drainPcmStreamQueueRef.current?.();
      } else if (!busyRef.current && !isAiAudioPlaying()) {
        setLiveHeardPreview('');
        setCallPhaseSync('idle');
      }
    } else if (!busyRef.current && !isAiAudioPlaying()) {
      muteFlushPendingRef.current = false;
      bumpSttStreamGen();
      setCallPhaseSync('listening');
    } else {
      muteFlushPendingRef.current = false;
    }
  }, [
    bumpSttStreamGen,
    busyRef,
    editingMsgIdRef,
    isAiAudioPlaying,
    setCallPhaseSync,
    startVoiceCall,
    stopCallTurnRecording,
  ]);

  const handleHangUp = useCallback(() => {
    soundEngine.playCancel();
    resetStreamingAndVoiceRef.current();
    stopCallResources();
    setEditingMsgId(null);
    setEditingText('');
    setCallInputText('');
    setSubTab('chat');
  }, [resetStreamingAndVoiceRef, setEditingMsgId, setEditingText, setSubTab, stopCallResources]);

  const handleOpenLiveCall = useCallback(() => {
    soundEngine.playHover();
    closePopovers();
    stopChatDictationRef.current?.(false);
    setSubTab('call');
    void startVoiceCall();
  }, [closePopovers, setSubTab, startVoiceCall]);

  const handleSendCallText = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const text = callInputText.trim();
      if (!text) return;
      if (busyRef.current && !isAiAudioPlaying()) return;
      resetStreamingAndVoiceRef.current();
      setLiveHeardPreview('');
      bumpSttStreamGen();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        discardNextRecordingRef.current = true;
        stopCallTurnRecording();
      }
      setCallInputText('');
      void sendTurnRef.current?.({ kind: 'call', userText: text, demoMode: !aiReady });
    },
    [
      aiReady,
      bumpSttStreamGen,
      busyRef,
      callInputText,
      isAiAudioPlaying,
      resetStreamingAndVoiceRef,
      sendTurnRef,
      stopCallTurnRecording,
    ],
  );

  const releaseChatMicHardware = useCallback(() => {
    if (chatPcmProcessorRef.current) {
      try {
        chatPcmProcessorRef.current.onaudioprocess = null;
        chatPcmProcessorRef.current.disconnect();
      } catch {
        // Ignorar
      }
      chatPcmProcessorRef.current = null;
    }
    if (chatPcmMuteGainRef.current) {
      try {
        chatPcmMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      chatPcmMuteGainRef.current = null;
    }
    if (chatStreamRef.current) {
      chatStreamRef.current.getTracks().forEach((t) => t.stop());
      chatStreamRef.current = null;
    }
    if (chatAudioCtxRef.current) {
      chatAudioCtxRef.current.close().catch(() => {});
      chatAudioCtxRef.current = null;
    }
    if (!callActiveRef.current) {
      soundEngine.setCallDucking(false);
    }
  }, []);

  const startChatFallbackRecorder = useCallback(
    async (myGen: number) => {
      if (typeof MediaRecorder === 'undefined' || !chatStreamRef.current) return;
      try {
        const useNs = aiConfigRef.current.noiseSuppression;
        const { recordStream } = buildProcessedMicStream(chatStreamRef.current, useNs);
        const rec = new MediaRecorder(recordStream);
        const startedAt = performance.now();
        chatChunksRef.current = [];
        chatRecRef.current = rec;
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chatChunksRef.current.push(ev.data);
        };
        rec.onstop = () => {
          chatRecRef.current = null;
          const discard = discardChatRecRef.current;
          discardChatRecRef.current = false;
          const durMs = performance.now() - startedAt;
          const blob = new Blob(chatChunksRef.current, { type: rec.mimeType || 'audio/webm' });
          chatChunksRef.current = [];
          releaseChatMicHardware();
          if (discard || myGen !== chatDictateGenRef.current || durMs < 220 || blob.size < 600) {
            setChatTranscribingSync(false);
            return;
          }
          const myTurnGen = chatDictateTurnGenRef.current;
          setChatTranscribingSync(true);
          void (async () => {
            try {
              const wav = await encodeBlobToWav16kBase64(blob);
              const sttRes = await transcribeSpokenAudio(
                aiConfigRef.current,
                wav.base64,
                wav.mimeType,
                aiConfigRef.current.languageMode,
                sttDeckWordsJa,
              );
              if (myGen !== chatDictateGenRef.current || myTurnGen !== chatDictateTurnGenRef.current) {
                return;
              }
              if (sttRes?.ok && !sttRes.ignored && sttRes.text) {
                const combined = joinDictatedText(chatDictateBaseRef.current, sttRes.text);
                chatDictateBaseRef.current = combined;
                setInputText(combined);
                requestAnimationFrame(() => chatInputRef.current?.focus());
              } else if (!sttRes) {
                setErrorMsg(
                  'No se detectó el motor de voz local (faster-whisper) para dictar en el chat.',
                );
              }
            } catch {
              if (myGen === chatDictateGenRef.current && myTurnGen === chatDictateTurnGenRef.current) {
                setErrorMsg('No se pudo transcribir el dictado.');
              }
            } finally {
              if (myGen === chatDictateGenRef.current && myTurnGen === chatDictateTurnGenRef.current) {
                setChatTranscribingSync(false);
              }
            }
          })();
        };
        rec.start();
      } catch {
        setChatTranscribingSync(false);
        setErrorMsg('No se pudo iniciar la grabación de dictado.');
      }
    },
    [
      aiConfigRef,
      chatInputRef,
      releaseChatMicHardware,
      setChatTranscribingSync,
      setErrorMsg,
      setInputText,
      sttDeckWordsJa,
    ],
  );

  const drainChatDictateQueue = useCallback(async () => {
    if (chatPcmSendingRef.current) return;
    chatPcmSendingRef.current = true;
    try {
      while (
        chatPcmQueueRef.current.length > 0 ||
        chatFlushPendingRef.current ||
        chatNeedStreamResetRef.current
      ) {
        const myGen = chatDictateGenRef.current;
        if (chatNeedStreamResetRef.current) {
          chatNeedStreamResetRef.current = false;
          await resetSttStream();
          if (myGen !== chatDictateGenRef.current) break;
          if (chatPcmQueueRef.current.length === 0 && !chatFlushPendingRef.current) {
            break;
          }
        }
        if (!chatRecordingRef.current && !chatFlushPendingRef.current) {
          chatPcmQueueRef.current = [];
          break;
        }
        const isFlush = chatFlushPendingRef.current;
        chatFlushPendingRef.current = false;
        const pendingChunks = chatPcmQueueRef.current.splice(0, chatPcmQueueRef.current.length);
        const totalLen = pendingChunks.reduce((acc, c) => acc + c.length, 0);
        let b64 = '';
        if (totalLen > 0) {
          const merged = new Int16Array(totalLen);
          let offset = 0;
          for (const c of pendingChunks) {
            merged.set(c, offset);
            offset += c.length;
          }
          b64 = int16ToBase64(merged);
        }
        const myTurnGen = chatDictateTurnGenRef.current;
        if (totalLen > 0) {
          chatHadEditWithoutAudioRef.current = false;
        }
        const res = await pushSttStreamChunk(b64, aiConfigRef.current.languageMode, isFlush);
        if (myGen !== chatDictateGenRef.current) break;
        if (myTurnGen !== chatDictateTurnGenRef.current) continue;

        if (!res) {
          chatSttFallbackRef.current = true;
          if (chatPcmProcessorRef.current) {
            try {
              chatPcmProcessorRef.current.onaudioprocess = null;
              chatPcmProcessorRef.current.disconnect();
            } catch {
              // Ignorar
            }
            chatPcmProcessorRef.current = null;
          }
          if (chatRecordingRef.current) {
            void startChatFallbackRecorder(myGen);
          } else {
            setChatTranscribingSync(false);
          }
          break;
        }

        if (res.state === 'final' && res.word_detected && res.text) {
          const combined = joinDictatedText(chatDictateBaseRef.current, res.text);
          chatDictateBaseRef.current = combined;
          setInputText(combined);
          requestAnimationFrame(() => chatInputRef.current?.focus());
          if (isFlush || !chatRecordingRef.current) {
            setChatTranscribingSync(false);
            break;
          }
        } else if (
          res.state === 'hearing_words' &&
          res.word_detected &&
          res.partial_text &&
          chatRecordingRef.current
        ) {
          setInputText(joinDictatedText(chatDictateBaseRef.current, res.partial_text));
        } else if (isFlush || !chatRecordingRef.current) {
          setChatTranscribingSync(false);
          break;
        }
      }
    } finally {
      chatPcmSendingRef.current = false;
      if (!chatRecordingRef.current && !chatFlushPendingRef.current && !chatNeedStreamResetRef.current) {
        setChatTranscribingSync(false);
      }
    }
  }, [aiConfigRef, chatInputRef, setChatTranscribingSync, setInputText, startChatFallbackRecorder]);

  const handleChatInputChange = useCallback(
    (nextVal: string) => {
      setInputText(nextVal);
      if (
        chatRecordingRef.current ||
        chatTranscribingRef.current ||
        chatFlushPendingRef.current
      ) {
        chatDictateBaseRef.current = nextVal;
        chatDictateTurnGenRef.current += 1;
        chatPcmAccumRef.current = [];
        chatPcmQueueRef.current = [];
        if (chatRecordingRef.current) {
          chatNeedStreamResetRef.current = true;
          chatHadEditWithoutAudioRef.current = true;
          if (!chatPcmSendingRef.current) {
            void drainChatDictateQueue();
          }
        } else {
          chatFlushPendingRef.current = false;
          chatNeedStreamResetRef.current = false;
          chatHadEditWithoutAudioRef.current = false;
          setChatTranscribingSync(false);
          if (!callActiveRef.current) {
            void resetSttStream();
          }
        }
      }
    },
    [drainChatDictateQueue, setChatTranscribingSync, setInputText],
  );

  const stopChatDictation = useCallback(
    (flushFinal: boolean) => {
      const wasFallbackActive = Boolean(
        chatRecRef.current && chatRecRef.current.state !== 'inactive',
      );
      chatRecordingRef.current = false;
      setChatRecording(false);

      if (!flushFinal) {
        chatDictateGenRef.current += 1;
        chatDictateTurnGenRef.current += 1;
        chatNeedStreamResetRef.current = false;
        chatHadEditWithoutAudioRef.current = false;
        chatDictateBaseRef.current = '';
        chatFlushPendingRef.current = false;
        chatPcmAccumRef.current = [];
        chatPcmQueueRef.current = [];
        setChatTranscribingSync(false);
        if (wasFallbackActive) {
          discardChatRecRef.current = true;
          try {
            chatRecRef.current?.stop();
          } catch {
            // Ignorar
          }
        }
        releaseChatMicHardware();
        if (!callActiveRef.current) {
          void resetSttStream();
        }
        return;
      }

      if (wasFallbackActive) {
        discardChatRecRef.current = false;
        setChatTranscribingSync(true);
        try {
          chatRecRef.current?.stop();
        } catch {
          releaseChatMicHardware();
          setChatTranscribingSync(false);
        }
        return;
      }

      releaseChatMicHardware();
      if (
        (chatNeedStreamResetRef.current || chatHadEditWithoutAudioRef.current) &&
        chatPcmAccumRef.current.length < 1600 &&
        chatPcmQueueRef.current.length === 0
      ) {
        chatPcmAccumRef.current = [];
        chatNeedStreamResetRef.current = false;
        chatHadEditWithoutAudioRef.current = false;
        chatFlushPendingRef.current = false;
        setChatTranscribingSync(false);
        if (!callActiveRef.current) {
          void resetSttStream();
        }
        return;
      }
      if (chatPcmAccumRef.current.length > 0) {
        const tail = chatPcmAccumRef.current.splice(0, chatPcmAccumRef.current.length);
        chatPcmQueueRef.current.push(Int16Array.from(tail));
      }
      chatFlushPendingRef.current = true;
      setChatTranscribingSync(true);
      void drainChatDictateQueue();
    },
    [drainChatDictateQueue, releaseChatMicHardware, setChatTranscribingSync],
  );
  stopChatDictationRef.current = stopChatDictation;

  const toggleChatMic = useCallback(async () => {
    soundEngine.playHover();
    if (chatRecordingRef.current) {
      stopChatDictation(true);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Este dispositivo no permite dictar por micrófono en el chat.');
      return;
    }
    const myGen = ++chatDictateGenRef.current;
    chatDictateTurnGenRef.current += 1;
    chatNeedStreamResetRef.current = false;
    chatHadEditWithoutAudioRef.current = false;
    setErrorMsg('');
    chatSttFallbackRef.current = false;
    chatFlushPendingRef.current = false;
    chatPcmAccumRef.current = [];
    chatPcmQueueRef.current = [];
    chatDictateBaseRef.current = inputText;
    setChatTranscribingSync(false);
    try {
      await resetSttStream();
      if (myGen !== chatDictateGenRef.current) return;
      const useNs = aiConfigRef.current.noiseSuppression;
      soundEngine.setCallDucking(true);
      soundEngine.stopVoice();
      const audioConstraints = await pickPhysicalMicConstraints(useNs);
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });
      if (myGen !== chatDictateGenRef.current) {
        rawStream.getTracks().forEach((t) => t.stop());
        if (!callActiveRef.current) soundEngine.setCallDucking(false);
        return;
      }
      chatStreamRef.current = rawStream;
      rawStream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (chatRecordingRef.current && myGen === chatDictateGenRef.current) {
            stopChatDictation(false);
            setErrorMsg('Se desconectó el micrófono.');
          }
        };
      });

      const { audioCtx, outputNode } = buildProcessedMicStream(rawStream, useNs);
      chatAudioCtxRef.current = audioCtx;
      await audioCtx.resume().catch(() => {});
      if (myGen !== chatDictateGenRef.current) {
        releaseChatMicHardware();
        return;
      }

      const sourceRate = audioCtx.sampleRate;
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;
      outputNode.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);
      chatPcmProcessorRef.current = processor;
      chatPcmMuteGainRef.current = muteGain;

      processor.onaudioprocess = (ev) => {
        if (!chatRecordingRef.current || chatSttFallbackRef.current) return;
        const inputData = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleFloat32ToInt16(inputData, sourceRate, 16000);
        const acc = chatPcmAccumRef.current;
        for (let i = 0; i < pcm16.length; i += 1) acc.push(pcm16[i]);
        while (acc.length >= 4096) {
          const slice = Int16Array.from(acc.splice(0, 4096));
          chatPcmQueueRef.current.push(slice);
        }
        if (chatPcmQueueRef.current.length > 0) {
          void drainChatDictateQueue();
        }
      };

      chatRecordingRef.current = true;
      setChatRecording(true);
      requestAnimationFrame(() => chatInputRef.current?.focus());
    } catch {
      releaseChatMicHardware();
      setErrorMsg('No se pudo acceder al micrófono.');
    }
  }, [
    aiConfigRef,
    chatInputRef,
    drainChatDictateQueue,
    inputText,
    releaseChatMicHardware,
    setChatTranscribingSync,
    setErrorMsg,
    stopChatDictation,
  ]);

  return {
    callActive,
    callActiveRef,
    callMicLive,
    callMicLiveRef,
    callMicMuted,
    callMicMutedRef,
    callMicNotice,
    liveHeardPreview,
    callInputText,
    setCallInputText,
    callPhase,
    setCallPhase: setCallPhaseSync,
    callPhaseRef,
    micLevel,
    chatRecording,
    chatRecordingRef,
    chatTranscribing,
    echoCooldownUntilRef,
    pcmAccumRef,
    pcmQueueRef,
    sttStreamGenRef,
    sttModelSwitchingRef,
    localSttFallbackRef,
    stopChatDictationRef,
    bumpSttStreamGen,
    flashCallNotice,
    stopSystemEchoRefCapture,
    startSystemEchoRefCapture,
    stopCallResources,
    handleBargeIn,
    startVoiceCall,
    toggleNoiseSuppression,
    toggleCallMicMute,
    handleHangUp,
    handleOpenLiveCall,
    handleSendCallText,
    handleChatInputChange,
    stopChatDictation,
    toggleChatMic,
  };
}
