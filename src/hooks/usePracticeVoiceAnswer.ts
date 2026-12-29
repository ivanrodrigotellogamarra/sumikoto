import { useCallback, useEffect, useRef, useState } from 'react';
import { pushSttStreamChunk, resetSttStream } from '../core/aiProviders';

const VIRTUAL_LOOPBACK_MIC_RE =
  /(stereo mix|mezcla est[eé]reo|what u hear|loopback|blackhole|soundflower|vb-audio|cable output|voicemeeter|wave out)/i;

function downsampleTo16k(input: Float32Array, sampleRate: number): Int16Array {
  if (sampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }
  const ratio = sampleRate / 16000;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
      count += 1;
    }
    const avg = count > 0 ? sum / count : input[start] ?? 0;
    const s = Math.max(-1, Math.min(1, avg));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type PracticeVoiceState = 'idle' | 'listening' | 'hearing' | 'paused' | 'error';

export function usePracticeVoiceAnswer(params: {
  isPaused: boolean;
  resetTrigger: string;
  onFinalTranscript: (text: string) => void;
}) {
  const { isPaused, resetTrigger, onFinalTranscript } = params;

  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceState, setVoiceState] = useState<PracticeVoiceState>('idle');
  const [partialText, setPartialText] = useState('');
  const [lastHeardText, setLastHeardText] = useState('');
  const [voiceError, setVoiceError] = useState('');

  const activeRef = useRef(false);
  const mutedRef = useRef(false);
  const pausedRef = useRef(isPaused);
  const onFinalRef = useRef(onFinalTranscript);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const accumRef = useRef<number[]>([]);
  const queueRef = useRef<Int16Array[]>([]);
  const sendingRef = useRef(false);
  const genRef = useRef(0);
  const resumeGuardUntilRef = useRef(0);
  const speechRecRef = useRef<SpeechRecLike | null>(null);

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  useEffect(() => {
    const wasPaused = pausedRef.current;
    pausedRef.current = isPaused;
    if (!activeRef.current) return;
    if (isPaused) {
      accumRef.current = [];
      queueRef.current = [];
      setPartialText('');
      if (!mutedRef.current) setVoiceState('paused');
      void resetSttStream('practice');
    } else if (wasPaused) {
      // Guarda post-TTS de 380 ms para no captar la cola de los altavoces
      resumeGuardUntilRef.current = Date.now() + 380;
      accumRef.current = [];
      queueRef.current = [];
      setPartialText('');
      void resetSttStream('practice');
      if (!mutedRef.current) setVoiceState('listening');
    }
  }, [isPaused]);

  const resetStream = useCallback(() => {
    accumRef.current = [];
    queueRef.current = [];
    setPartialText('');
    void resetSttStream('practice');
  }, []);

  useEffect(() => {
    if (!activeRef.current) return;
    resetStream();
  }, [resetStream, resetTrigger]);

  const stopAll = useCallback(() => {
    genRef.current += 1;
    activeRef.current = false;
    mutedRef.current = false;
    accumRef.current = [];
    queueRef.current = [];
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {
        // Ignorar
      }
      speechRecRef.current = null;
    }
    if (procRef.current) {
      try {
        procRef.current.disconnect();
        procRef.current.onaudioprocess = null;
      } catch {
        // Ignorar
      }
      procRef.current = null;
    }
    if (gainRef.current) {
      try {
        gainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      gainRef.current = null;
    }
    if (ctxRef.current) {
      try {
        void ctxRef.current.close();
      } catch {
        // Ignorar
      }
      ctxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    void resetSttStream('practice');
    setVoiceActive(false);
    setVoiceMuted(false);
    setVoiceState('idle');
    setPartialText('');
  }, []);

  useEffect(() => () => stopAll(), [stopAll]);

  const startWebSpeechFallback = useCallback((myGen: number) => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceError('No se detectó Whisper local ni reconocimiento de voz del navegador.');
      setVoiceState('error');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'ja-JP';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        if (genRef.current !== myGen || !activeRef.current) return;
        if (mutedRef.current || pausedRef.current || Date.now() < resumeGuardUntilRef.current) return;
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          const txt = item?.[0]?.transcript?.trim() ?? '';
          if (!txt) continue;
          if (item.isFinal) {
            setPartialText('');
            setLastHeardText(txt);
            setVoiceState('listening');
            onFinalRef.current(txt);
          } else {
            interim += txt;
          }
        }
        if (interim) {
          setPartialText(interim);
          setVoiceState('hearing');
        }
      };
      rec.onerror = () => {
        if (genRef.current !== myGen) return;
      };
      rec.onend = () => {
        if (genRef.current === myGen && activeRef.current) {
          try {
            rec.start();
          } catch {
            // Ignorar reinicio rápido
          }
        }
      };
      speechRecRef.current = rec;
      rec.start();
      setVoiceState(pausedRef.current ? 'paused' : 'listening');
    } catch {
      setVoiceError('No se pudo iniciar el micrófono de respaldo.');
      setVoiceState('error');
    }
  }, []);

  const startVoice = useCallback(async () => {
    stopAll();
    setVoiceError('');
    setLastHeardText('');
    const myGen = ++genRef.current;
    try {
      // Buscar un micrófono físico real saltando dispositivos loopback virtuales
      let preferredDeviceId: string | undefined;
      if (navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const realMic = devices.find(
          (d) =>
            d.kind === 'audioinput' &&
            d.deviceId &&
            !VIRTUAL_LOOPBACK_MIC_RE.test(d.label || ''),
        );
        if (realMic) preferredDeviceId = realMic.deviceId;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(preferredDeviceId ? { deviceId: { ideal: preferredDeviceId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
        video: false,
      });
      if (myGen !== genRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      activeRef.current = true;
      mutedRef.current = false;
      setVoiceActive(true);
      setVoiceMuted(false);
      setVoiceState(pausedRef.current ? 'paused' : 'listening');
      void resetSttStream('practice');

      const audioCtx = new AudioContext();
      ctxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;
      procRef.current = processor;
      gainRef.current = muteGain;
      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);

      const TARGET_CHUNK = 4096;
      const drain = async () => {
        if (sendingRef.current) return;
        sendingRef.current = true;
        try {
          while (
            queueRef.current.length > 0 &&
            myGen === genRef.current &&
            activeRef.current
          ) {
            const chunk = queueRef.current.shift();
            if (!chunk) continue;
            if (mutedRef.current || pausedRef.current || Date.now() < resumeGuardUntilRef.current) {
              continue;
            }
            const res = await pushSttStreamChunk(
              int16ToBase64(chunk),
              'jp_only',
              false,
              'practice',
            );
            if (myGen !== genRef.current || !activeRef.current) break;
            if (res === null) {
              // Sin backend Whisper -> cambiar limpiamente a Web Speech API si existe
              if (procRef.current) {
                try {
                  procRef.current.disconnect();
                  procRef.current.onaudioprocess = null;
                } catch {
                  // Ignorar
                }
                procRef.current = null;
              }
              startWebSpeechFallback(myGen);
              break;
            }
            if (mutedRef.current || pausedRef.current || Date.now() < resumeGuardUntilRef.current) {
              continue;
            }
            if (res.state === 'hearing_words' && res.partial_text) {
              setPartialText(res.partial_text.trim());
              setVoiceState('hearing');
            } else if (res.state === 'final' && res.text) {
              const finalText = res.text.trim();
              setPartialText('');
              if (finalText) {
                setLastHeardText(finalText);
                setVoiceState('listening');
                onFinalRef.current(finalText);
              }
            } else {
              setVoiceState(pausedRef.current ? 'paused' : 'listening');
            }
          }
        } finally {
          sendingRef.current = false;
        }
      };

      processor.onaudioprocess = (ev) => {
        if (myGen !== genRef.current || !activeRef.current) return;
        if (mutedRef.current || pausedRef.current || Date.now() < resumeGuardUntilRef.current) {
          accumRef.current = [];
          return;
        }
        const raw = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16k(raw, audioCtx.sampleRate);
        const acc = accumRef.current;
        for (let i = 0; i < pcm16.length; i += 1) acc.push(pcm16[i]);
        while (acc.length >= TARGET_CHUNK) {
          const slice = Int16Array.from(acc.splice(0, TARGET_CHUNK));
          queueRef.current.push(slice);
        }
        if (queueRef.current.length > 10) {
          queueRef.current.splice(0, queueRef.current.length - 6);
        }
        void drain();
      };
    } catch (err) {
      if (myGen !== genRef.current) return;
      const name = err instanceof Error ? err.name : '';
      setVoiceError(
        name === 'NotAllowedError'
          ? 'Permiso de micrófono denegado.'
          : 'No se pudo abrir el micrófono.',
      );
      setVoiceState('error');
      setVoiceActive(false);
    }
  }, [startWebSpeechFallback, stopAll]);

  const toggleVoiceActive = useCallback(() => {
    if (activeRef.current) {
      stopAll();
    } else {
      void startVoice();
    }
  }, [startVoice, stopAll]);

  const toggleVoiceMute = useCallback(() => {
    if (!activeRef.current) return;
    const next = !mutedRef.current;
    mutedRef.current = next;
    setVoiceMuted(next);
    if (next) {
      accumRef.current = [];
      queueRef.current = [];
      setPartialText('');
      setVoiceState('paused');
      void resetSttStream('practice');
    } else {
      resumeGuardUntilRef.current = Date.now() + 200;
      setVoiceState(pausedRef.current ? 'paused' : 'listening');
    }
  }, []);

  return {
    voiceActive,
    voiceMuted,
    voiceState,
    partialText,
    lastHeardText,
    voiceError,
    toggleVoiceActive,
    toggleVoiceMute,
    resetStream,
  };
}
