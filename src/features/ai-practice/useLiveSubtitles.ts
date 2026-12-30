import { useCallback, useEffect, useRef, useState } from 'react';
import {
  extractScreenContextKeywords,
  isAiConfigReady,
  pushSttStreamChunk,
  refineJapaneseSubtitleWithVision,
  resetSttStream,
  updateLocalSttScreenContext,
} from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import { segmentAnnotatedJapanese, type WordGlossDictionary } from '../../core/japaneseWordGloss';
import { loadSubtitleHistory, saveSubtitleHistory } from '../../core/storage';
import { int16ToBase64 } from '../../shared/audioEncoding';
import type { AiConfig, SubtitleHistorySession, VisualTheme } from '../../types/app';
import {
  captureLiveTrackFrame,
  downsampleFloat32ToInt16,
  hasLumaChanged,
  type AiSubTab,
} from './aiPracticeUtils';

export interface UseLiveSubtitlesParams {
  activeProfileId: string | undefined;
  subTab: AiSubTab;
  visualTheme: VisualTheme;
  wordGlossDict: WordGlossDictionary;
  aiReady: boolean;
  aiConfigRef: React.MutableRefObject<AiConfig>;
  busyRef: React.MutableRefObject<boolean>;
  callActiveRef: React.MutableRefObject<boolean>;
  callMicLiveRef: React.MutableRefObject<boolean>;
  localSttFallbackRef: React.MutableRefObject<boolean>;
  callPhaseRef: React.MutableRefObject<
    'idle' | 'listening' | 'speaking' | 'thinking' | 'ai_speaking'
  >;
  callScreenOn: boolean;
  callScreenOnRef: React.MutableRefObject<boolean>;
  callScreenSourcesRef: React.MutableRefObject<{ id: string; name: string }[]>;
  callScreenSourceIdRef: React.MutableRefObject<string>;
  screenStreamRef: React.MutableRefObject<MediaStream | null>;
  screenVideoRef: React.MutableRefObject<HTMLVideoElement | null>;
  screenCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  screenLumaCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  showScreenNotice: (msg: string) => void;
  stopSystemEchoRefCapture: () => void;
  startSystemEchoRefCapture: (existingStream?: MediaStream | null) => Promise<void>;
}

export function useLiveSubtitles({
  activeProfileId,
  subTab,
  visualTheme,
  wordGlossDict,
  aiReady,
  aiConfigRef,
  busyRef,
  callActiveRef,
  callMicLiveRef,
  localSttFallbackRef,
  callPhaseRef,
  callScreenOn,
  callScreenOnRef,
  callScreenSourcesRef,
  callScreenSourceIdRef,
  screenStreamRef,
  screenVideoRef,
  screenCanvasRef,
  screenLumaCanvasRef,
  showScreenNotice,
  stopSystemEchoRefCapture,
  startSystemEchoRefCapture,
}: UseLiveSubtitlesParams) {
  const SUB_HISTORY_RECORD_KEY = 'sumikoto_sub_history_record_v1';
  const [callScreenSubsOn, setCallScreenSubsOn] = useState(false);
  const [callScreenAiContextOn, setCallScreenAiContextOn] = useState(true);
  const [callScreenReadEsSubsOn, setCallScreenReadEsSubsOn] = useState(true);
  const [callSubHistoryRecordOn, setCallSubHistoryRecordOn] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(SUB_HISTORY_RECORD_KEY);
      if (raw === '0' || raw === 'false') return false;
      return true;
    } catch {
      return true;
    }
  });
  const [screenSubCurrent, setScreenSubCurrent] = useState<{
    text: string;
    isFinal: boolean;
  } | null>(null);
  const [screenSubHistory, setScreenSubHistory] = useState<string[]>([]);
  const [screenSubViewOffset, setScreenSubViewOffset] = useState(0);
  const [screenSubListeningLive, setScreenSubListeningLive] = useState(false);
  const [screenSubRefining, setScreenSubRefining] = useState(false);
  const [screenSubRefined, setScreenSubRefined] = useState(false);
  const [screenSubCopied, setScreenSubCopied] = useState(false);
  const [callSubOverlayOn, setCallSubOverlayOn] = useState(false);
  const [subtitleSessions, setSubtitleSessions] = useState<SubtitleHistorySession[]>([]);

  const callScreenSubsOnRef = useRef(false);
  const callScreenAiContextOnRef = useRef(true);
  const callScreenReadEsSubsOnRef = useRef(true);
  const callSubHistoryRecordOnRef = useRef(callSubHistoryRecordOn);
  const pendingRefineRef = useRef<{ finalText: string; prevLinesBeforeFinal: string[] } | null>(
    null,
  );
  const lastVisionModelKeyRef = useRef('');
  const screenAudioCtxRef = useRef<AudioContext | null>(null);
  const screenLowpassRef = useRef<BiquadFilterNode | null>(null);
  const screenSinkAudioRef = useRef<HTMLAudioElement | null>(null);
  const screenPcmProcRef = useRef<ScriptProcessorNode | null>(null);
  const screenPcmMuteGainRef = useRef<GainNode | null>(null);
  const screenPcmAccumRef = useRef<number[]>([]);
  const screenPcmQueueRef = useRef<Int16Array[]>([]);
  const screenPcmSendingRef = useRef(false);
  const screenSubGenRef = useRef(0);
  const screenSubAiCooldownUntilRef = useRef(0);
  const screenSubCopyTimerRef = useRef<number | null>(null);
  const screenSubHistoryRef = useRef<string[]>([]);
  const subtitleSessionsRef = useRef<SubtitleHistorySession[]>([]);
  const activeSubSessionIdRef = useRef<string | null>(null);
  const subSaveTimerRef = useRef<number | null>(null);
  const recentScreenSubEntriesRef = useRef<Array<{ text: string; at: number }>>([]);
  const screenSubCurrentRef = useRef<{ text: string; isFinal: boolean } | null>(null);
  const screenContextWordsRef = useRef<string[]>([]);
  const subtitleRefineAbortRef = useRef<AbortController | null>(null);
  const subtitleRefineGenRef = useRef(0);
  const lastScreenScanLumaRef = useRef<Uint8Array | null>(null);
  const lastScreenRefineAtRef = useRef(0);
  const screenVisionUnsupportedRef = useRef(false);

  useEffect(() => {
    callScreenReadEsSubsOnRef.current = callScreenReadEsSubsOn;
  }, [callScreenReadEsSubsOn]);

  useEffect(() => {
    callSubHistoryRecordOnRef.current = callSubHistoryRecordOn;
  }, [callSubHistoryRecordOn]);

  const toggleSubHistoryRecord = useCallback(() => {
    setCallSubHistoryRecordOn((prev) => {
      const next = !prev;
      callSubHistoryRecordOnRef.current = next;
      try {
        window.localStorage.setItem(SUB_HISTORY_RECORD_KEY, next ? '1' : '0');
      } catch {
        // Ignorar si localStorage no está disponible
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadSubtitleHistory(activeProfileId).then((loaded) => {
      if (cancelled) return;
      subtitleSessionsRef.current = loaded;
      setSubtitleSessions(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [activeProfileId]);

  useEffect(() => {
    return () => {
      if (screenSubCopyTimerRef.current !== null) {
        window.clearTimeout(screenSubCopyTimerRef.current);
      }
      if (subSaveTimerRef.current !== null) {
        window.clearTimeout(subSaveTimerRef.current);
        void saveSubtitleHistory(subtitleSessionsRef.current, activeProfileId);
      }
    };
  }, [activeProfileId]);

  const abortSubtitleRefiner = useCallback(() => {
    pendingRefineRef.current = null;
    subtitleRefineGenRef.current += 1;
    if (subtitleRefineAbortRef.current) {
      subtitleRefineAbortRef.current.abort();
      subtitleRefineAbortRef.current = null;
    }
    setScreenSubRefining(false);
  }, []);

  useEffect(() => {
    callScreenAiContextOnRef.current = callScreenAiContextOn;
    if (!callScreenAiContextOn) {
      abortSubtitleRefiner();
    }
  }, [abortSubtitleRefiner, callScreenAiContextOn]);

  const mergeAndSyncScreenContext = useCallback(
    (newWords: string[] = [], recentLinesOverride?: string[]) => {
      if (newWords.length > 0) {
        const merged: string[] = [];
        const seen = new Set<string>();
        for (const rawW of [...newWords, ...screenContextWordsRef.current]) {
          const w = rawW.trim();
          if (!w || w.length > 20 || seen.has(w)) continue;
          seen.add(w);
          merged.push(w);
          if (merged.length >= 24) break;
        }
        screenContextWordsRef.current = merged;
      }
      const recentLines = (recentLinesOverride ?? screenSubHistoryRef.current).slice(-3);
      void updateLocalSttScreenContext({
        contextWords: screenContextWordsRef.current,
        recentLines,
      });
    },
    [],
  );

  const recordRecentScreenSubText = useCallback((rawText: string) => {
    const clean = rawText.trim();
    if (!clean) return;
    const now = Date.now();
    const pruned = recentScreenSubEntriesRef.current.filter((e) => now - e.at <= 12000);
    const last = pruned[pruned.length - 1];
    if (last && last.text === clean && now - last.at < 2000) {
      last.at = now;
    } else {
      pruned.push({ text: clean, at: now });
    }
    recentScreenSubEntriesRef.current = pruned.slice(-16);
  }, []);

  const persistSubtitleSessionsDebounced = useCallback(
    (next: SubtitleHistorySession[]) => {
      subtitleSessionsRef.current = next;
      setSubtitleSessions(next);
      if (subSaveTimerRef.current !== null) {
        window.clearTimeout(subSaveTimerRef.current);
      }
      subSaveTimerRef.current = window.setTimeout(() => {
        subSaveTimerRef.current = null;
        void saveSubtitleHistory(subtitleSessionsRef.current, activeProfileId);
      }, 500);
    },
    [activeProfileId],
  );

  const appendPersistedSubtitleLine = useCallback(
    (textJa: string) => {
      if (!callSubHistoryRecordOnRef.current) return;
      const clean = textJa.trim();
      if (!clean) return;
      const nowIso = new Date().toISOString();
      const prev = subtitleSessionsRef.current;
      let targetId = activeSubSessionIdRef.current;
      let next: SubtitleHistorySession[];
      if (targetId && prev.some((s) => s.id === targetId)) {
        next = prev.map((s) => {
          if (s.id !== targetId) return s;
          if (s.lines[s.lines.length - 1]?.textJa === clean) return s;
          return {
            ...s,
            updatedAt: nowIso,
            lines: [
              ...s.lines.slice(-1499),
              {
                id: `sl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                textJa: clean,
                capturedAt: nowIso,
              },
            ],
          };
        });
      } else {
        targetId = `subsess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        activeSubSessionIdRef.current = targetId;
        const srcName = callScreenSourcesRef.current.find(
          (s) => s.id === callScreenSourceIdRef.current,
        )?.name;
        const dateLabel = new Intl.DateTimeFormat('es-ES', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date());
        const newSession: SubtitleHistorySession = {
          id: targetId,
          title: srcName ? `${srcName.slice(0, 28)} · ${dateLabel}` : `Subtítulos · ${dateLabel}`,
          createdAt: nowIso,
          updatedAt: nowIso,
          sourceLabel: srcName,
          lines: [
            {
              id: `sl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              textJa: clean,
              capturedAt: nowIso,
            },
          ],
        };
        next = [newSession, ...prev].slice(0, 60);
      }
      persistSubtitleSessionsDebounced(next);
    },
    [callScreenSourceIdRef, callScreenSourcesRef, persistSubtitleSessionsDebounced],
  );

  const syncPersistedSubtitleRefine = useCallback(
    (oldText: string, newText: string | null) => {
      const targetId = activeSubSessionIdRef.current;
      if (!targetId) return;
      const prev = subtitleSessionsRef.current;
      let changed = false;
      const next = prev.map((s) => {
        if (s.id !== targetId) return s;
        const idx = [...s.lines].map((l) => l.textJa).lastIndexOf(oldText);
        if (idx < 0) return s;
        changed = true;
        if (newText === null) {
          const copy = [...s.lines];
          copy.splice(idx, 1);
          return { ...s, updatedAt: new Date().toISOString(), lines: copy };
        }
        const copy = [...s.lines];
        copy[idx] = { ...copy[idx], textJa: newText, refined: true };
        return { ...s, updatedAt: new Date().toISOString(), lines: copy };
      });
      if (changed) {
        persistSubtitleSessionsDebounced(next);
      }
    },
    [persistSubtitleSessionsDebounced],
  );

  const renameSubtitleSession = useCallback(
    (sessionId: string, newTitle: string) => {
      const next = subtitleSessionsRef.current.map((s) =>
        s.id === sessionId ? { ...s, title: newTitle } : s,
      );
      persistSubtitleSessionsDebounced(next);
    },
    [persistSubtitleSessionsDebounced],
  );

  const deleteSubtitleSession = useCallback(
    (sessionId: string) => {
      if (activeSubSessionIdRef.current === sessionId) {
        activeSubSessionIdRef.current = null;
      }
      const next = subtitleSessionsRef.current.filter((s) => s.id !== sessionId);
      persistSubtitleSessionsDebounced(next);
    },
    [persistSubtitleSessionsDebounced],
  );

  const deleteSubtitleLine = useCallback(
    (sessionId: string, lineId: string) => {
      const next = subtitleSessionsRef.current.map((s) =>
        s.id === sessionId ? { ...s, lines: s.lines.filter((l) => l.id !== lineId) } : s,
      );
      persistSubtitleSessionsDebounced(next);
    },
    [persistSubtitleSessionsDebounced],
  );

  const copyDisplayedSubtitle = useCallback((text: string) => {
    void navigator.clipboard?.writeText(text);
    setScreenSubCopied(true);
    if (screenSubCopyTimerRef.current !== null) {
      window.clearTimeout(screenSubCopyTimerRef.current);
    }
    screenSubCopyTimerRef.current = window.setTimeout(() => setScreenSubCopied(false), 1500);
  }, []);

  const stopScreenAudioCapture = useCallback(() => {
    screenSubGenRef.current += 1;
    abortSubtitleRefiner();
    screenPcmAccumRef.current = [];
    screenPcmQueueRef.current = [];
    screenPcmSendingRef.current = false;
    if (screenPcmProcRef.current) {
      try {
        screenPcmProcRef.current.onaudioprocess = null;
        screenPcmProcRef.current.disconnect();
      } catch {
        // Ignorar
      }
      screenPcmProcRef.current = null;
    }
    if (screenPcmMuteGainRef.current) {
      try {
        screenPcmMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      screenPcmMuteGainRef.current = null;
    }
    if (screenLowpassRef.current) {
      try {
        screenLowpassRef.current.disconnect();
      } catch {
        // Ignorar
      }
      screenLowpassRef.current = null;
    }
    if (screenAudioCtxRef.current) {
      screenAudioCtxRef.current.close().catch(() => {});
      screenAudioCtxRef.current = null;
    }
    if (screenSinkAudioRef.current) {
      try {
        screenSinkAudioRef.current.pause();
        screenSinkAudioRef.current.srcObject = null;
      } catch {
        // Ignorar
      }
      screenSinkAudioRef.current = null;
    }
    setScreenSubListeningLive(false);
    setScreenSubRefining(false);
    setScreenSubRefined(false);
    void resetSttStream('screen_sub');
  }, [abortSubtitleRefiner]);

  const resetSubtitlesOnScreenStop = useCallback(() => {
    callScreenSubsOnRef.current = false;
    activeSubSessionIdRef.current = null;
    screenContextWordsRef.current = [];
    lastScreenScanLumaRef.current = null;
    screenVisionUnsupportedRef.current = false;
    pendingRefineRef.current = null;
    screenSubCurrentRef.current = null;
    screenSubHistoryRef.current = [];
    recentScreenSubEntriesRef.current = [];
    setCallScreenSubsOn(false);
    setCallSubOverlayOn(false);
    setScreenSubCurrent(null);
    setScreenSubHistory([]);
    setScreenSubViewOffset(0);
    setScreenSubListeningLive(false);
    setScreenSubRefining(false);
    setScreenSubRefined(false);
    void updateLocalSttScreenContext({ contextWords: [], recentLines: [] });
    if (typeof window !== 'undefined') {
      void window.sumikotoAPI?.setSubtitleOverlayVisible?.(false);
    }
  }, []);

  const runSubtitleRefine = useCallback(
    (finalText: string, prevLinesBeforeFinal: string[]) => {
      const cfgNow = aiConfigRef.current;
      if (
        !callScreenAiContextOnRef.current ||
        !isAiConfigReady(cfgNow) ||
        busyRef.current ||
        !callActiveRef.current ||
        !callScreenSubsOnRef.current
      ) {
        return;
      }
      const modelKey = `${cfgNow.provider}|${cfgNow.model}`;
      if (lastVisionModelKeyRef.current !== modelKey) {
        lastVisionModelKeyRef.current = modelKey;
        screenVisionUnsupportedRef.current = false;
      }
      if (subtitleRefineAbortRef.current !== null) {
        pendingRefineRef.current = { finalText, prevLinesBeforeFinal };
        return;
      }
      const refineCtrl = new AbortController();
      subtitleRefineAbortRef.current = refineCtrl;
      const myRefineGen = ++subtitleRefineGenRef.current;
      setScreenSubRefining(true);
      void (async () => {
        try {
          let frame: {
            base64: string;
            mimeType: string;
            luma?: Uint8Array | null;
          } | null = null;
          if (callScreenOnRef.current && !screenVisionUnsupportedRef.current) {
            const readEsNow = callScreenReadEsSubsOnRef.current;
            frame = await captureLiveTrackFrame(
              screenStreamRef.current,
              screenVideoRef.current,
              screenCanvasRef,
              readEsNow ? 768 : 512,
              {
                quality: readEsNow ? 0.78 : 0.72,
                lumaScratchRef: screenLumaCanvasRef,
              },
            );
            if (frame?.luma) {
              lastScreenScanLumaRef.current = frame.luma;
            }
          }
          if (
            refineCtrl.signal.aborted ||
            myRefineGen !== subtitleRefineGenRef.current ||
            !callScreenSubsOnRef.current ||
            !callActiveRef.current
          ) {
            return;
          }
          const refined = await refineJapaneseSubtitleWithVision(cfgNow, {
            rawSubtitleJa: finalText,
            recentLines: prevLinesBeforeFinal,
            contextWords: screenContextWordsRef.current.slice(0, 14),
            imageBase64: frame?.base64,
            imageMimeType: frame?.mimeType,
            signal: refineCtrl.signal,
            useEsSubtitles: callScreenReadEsSubsOnRef.current,
            onVisionUnsupported: () => {
              screenVisionUnsupportedRef.current = true;
            },
          });
          if (
            refineCtrl.signal.aborted ||
            myRefineGen !== subtitleRefineGenRef.current ||
            !callScreenSubsOnRef.current ||
            !callActiveRef.current
          ) {
            return;
          }
          lastScreenRefineAtRef.current = Date.now();
          if (refined?.contextWords?.length) {
            mergeAndSyncScreenContext(refined.contextWords);
          }
          if (refined?.discard) {
            const pruned = screenSubHistoryRef.current.filter((h) => h !== finalText);
            screenSubHistoryRef.current = pruned;
            setScreenSubHistory(pruned);
            syncPersistedSubtitleRefine(finalText, null);
            if (
              screenSubCurrentRef.current?.isFinal &&
              screenSubCurrentRef.current.text === finalText
            ) {
              const fallbackPrev = pruned[pruned.length - 1] ?? '';
              screenSubCurrentRef.current = fallbackPrev
                ? { text: fallbackPrev, isFinal: true }
                : null;
              setScreenSubCurrent(screenSubCurrentRef.current);
              setScreenSubRefined(false);
            }
            mergeAndSyncScreenContext([], pruned);
          } else if (refined?.changed && refined.refinedJa) {
            const updatedJa = refined.refinedJa.trim();
            recordRecentScreenSubText(updatedJa);
            if (
              screenSubCurrentRef.current?.isFinal &&
              screenSubCurrentRef.current.text === finalText
            ) {
              screenSubCurrentRef.current = { text: updatedJa, isFinal: true };
              setScreenSubCurrent({ text: updatedJa, isFinal: true });
              setScreenSubRefined(true);
            }
            const updatedHist = [...screenSubHistoryRef.current];
            const matchIdx = updatedHist.lastIndexOf(finalText);
            if (matchIdx >= 0) {
              updatedHist[matchIdx] = updatedJa;
              screenSubHistoryRef.current = updatedHist;
              setScreenSubHistory(updatedHist);
              syncPersistedSubtitleRefine(finalText, updatedJa);
              mergeAndSyncScreenContext([], updatedHist);
            }
          }
        } finally {
          if (subtitleRefineAbortRef.current === refineCtrl) {
            subtitleRefineAbortRef.current = null;
          }
          const nextPending = pendingRefineRef.current;
          pendingRefineRef.current = null;
          if (
            nextPending &&
            !refineCtrl.signal.aborted &&
            callScreenSubsOnRef.current &&
            callScreenAiContextOnRef.current &&
            callActiveRef.current
          ) {
            runSubtitleRefine(nextPending.finalText, nextPending.prevLinesBeforeFinal);
          } else if (myRefineGen === subtitleRefineGenRef.current) {
            setScreenSubRefining(false);
          }
        }
      })();
    },
    [
      aiConfigRef,
      busyRef,
      callActiveRef,
      callScreenOnRef,
      mergeAndSyncScreenContext,
      recordRecentScreenSubText,
      screenCanvasRef,
      screenLumaCanvasRef,
      screenStreamRef,
      screenVideoRef,
      syncPersistedSubtitleRefine,
    ],
  );

  const startScreenAudioCapture = useCallback(
    (stream: MediaStream) => {
      stopSystemEchoRefCapture();
      stopScreenAudioCapture();
      screenVisionUnsupportedRef.current = false;
      pendingRefineRef.current = null;
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        callScreenSubsOnRef.current = false;
        setCallScreenSubsOn(false);
        showScreenNotice(
          'Esta pantalla no incluye audio del sistema · comparte con audio activado para subtítulos JP.',
        );
        return;
      }
      try {
        const audioOnlyStream = new MediaStream(audioTracks);
        const audioCtx = new AudioContext();
        screenAudioCtxRef.current = audioCtx;
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        try {
          const sinkAudio = document.createElement('audio');
          sinkAudio.muted = true;
          sinkAudio.srcObject = audioOnlyStream;
          void sinkAudio.play().catch(() => {});
          screenSinkAudioRef.current = sinkAudio;
        } catch {
          // Opcional: si falla el elemento sink, seguimos con ScriptProcessorNode
        }
        const source = audioCtx.createMediaStreamSource(audioOnlyStream);
        // Filtro pasa-bajos anti-aliasing (~7.2 kHz) antes de bajar de 48 kHz -> 16 kHz
        const lowpass = audioCtx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 7200;
        lowpass.Q.value = 0.707;
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        const muteGain = audioCtx.createGain();
        muteGain.gain.value = 0;
        screenLowpassRef.current = lowpass;
        screenPcmProcRef.current = processor;
        screenPcmMuteGainRef.current = muteGain;
        source.connect(lowpass);
        lowpass.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(audioCtx.destination);
        const myGen = screenSubGenRef.current;
        const TARGET_CHUNK = 4096;
        const captureStartedAt = Date.now();
        let maxObservedRms = 0;
        let silenceNoticeShown = false;

        const drainScreenPcm = async () => {
          if (screenPcmSendingRef.current) return;
          screenPcmSendingRef.current = true;
          try {
            while (
              screenPcmQueueRef.current.length > 0 &&
              myGen === screenSubGenRef.current &&
              callScreenSubsOnRef.current &&
              callActiveRef.current
            ) {
              const batch = screenPcmQueueRef.current.splice(
                0,
                Math.min(2, screenPcmQueueRef.current.length),
              );
              if (batch.length === 0) continue;
              let merged: Int16Array;
              if (batch.length === 1) {
                merged = batch[0];
              } else {
                const totalLen = batch.reduce((acc, item) => acc + item.length, 0);
                merged = new Int16Array(totalLen);
                let off = 0;
                for (const item of batch) {
                  merged.set(item, off);
                  off += item.length;
                }
              }
              const b64 = int16ToBase64(merged);
              const res = await pushSttStreamChunk(b64, 'jp_only', false, 'screen_sub');
              if (myGen !== screenSubGenRef.current || !callScreenSubsOnRef.current) break;
              if (!res) {
                callScreenSubsOnRef.current = false;
                setCallScreenSubsOn(false);
                showScreenNotice('Subtítulos JP no disponibles · no se detectó faster-whisper.');
                break;
              }
              if (res.reason === 'stt_timeout') {
                setScreenSubListeningLive(false);
                showScreenNotice(
                  'Whisper va lento con este modelo · cambia Oído a «Med (small)» en Ajustes y uso para subtítulos fluidos.',
                );
                continue;
              }
              if (res.state === 'hearing_words' && res.partial_text) {
                recordRecentScreenSubText(res.partial_text);
                setScreenSubListeningLive(true);
                setScreenSubViewOffset(0);
                setScreenSubRefined(false);
                screenSubCurrentRef.current = { text: res.partial_text, isFinal: false };
                setScreenSubCurrent({ text: res.partial_text, isFinal: false });
              } else if (res.state === 'final' && res.text) {
                const finalText = res.text.trim();
                setScreenSubListeningLive(false);
                if (finalText) {
                  recordRecentScreenSubText(finalText);
                  const prevLinesBeforeFinal = screenSubHistoryRef.current.slice(-2);
                  const nextHistory =
                    screenSubHistoryRef.current[screenSubHistoryRef.current.length - 1] ===
                    finalText
                      ? screenSubHistoryRef.current
                      : [...screenSubHistoryRef.current.slice(-5), finalText];
                  screenSubHistoryRef.current = nextHistory;
                  screenSubCurrentRef.current = { text: finalText, isFinal: true };
                  setScreenSubViewOffset(0);
                  setScreenSubRefined(false);
                  setScreenSubCurrent({ text: finalText, isFinal: true });
                  setScreenSubHistory(nextHistory);
                  appendPersistedSubtitleLine(finalText);
                  mergeAndSyncScreenContext([], nextHistory);
                  runSubtitleRefine(finalText, prevLinesBeforeFinal);
                }
              } else {
                setScreenSubListeningLive(false);
              }
            }
          } finally {
            screenPcmSendingRef.current = false;
          }
        };

        processor.onaudioprocess = (ev) => {
          if (
            myGen !== screenSubGenRef.current ||
            !callScreenSubsOnRef.current ||
            !callActiveRef.current
          ) {
            return;
          }
          if (
            callPhaseRef.current === 'ai_speaking' ||
            Date.now() < screenSubAiCooldownUntilRef.current
          ) {
            screenPcmAccumRef.current = [];
            return;
          }
          const channel = ev.inputBuffer.getChannelData(0);
          if (!silenceNoticeShown) {
            let sumSq = 0;
            for (let i = 0; i < channel.length; i += 1) {
              sumSq += channel[i] * channel[i];
            }
            const rms = Math.sqrt(sumSq / Math.max(1, channel.length));
            if (rms > maxObservedRms) maxObservedRms = rms;
            if (Date.now() - captureStartedAt >= 6000 && maxObservedRms < 0.00005) {
              silenceNoticeShown = true;
              showScreenNotice(
                'No llega audio del sistema · reproduce un video con sonido o revisa Grabación de pantalla/audio en macOS.',
              );
            }
          }
          const resampled = downsampleFloat32ToInt16(channel, audioCtx.sampleRate, 16000);
          for (let i = 0; i < resampled.length; i += 1) {
            screenPcmAccumRef.current.push(resampled[i]);
          }
          if (screenPcmAccumRef.current.length >= TARGET_CHUNK) {
            const slice = Int16Array.from(screenPcmAccumRef.current.splice(0, TARGET_CHUNK));
            if (screenPcmQueueRef.current.length < 32) {
              screenPcmQueueRef.current.push(slice);
            }
            void drainScreenPcm();
          }
        };
      } catch {
        callScreenSubsOnRef.current = false;
        setCallScreenSubsOn(false);
        showScreenNotice('No se pudo analizar el audio del sistema para subtítulos.');
      }
    },
    [
      appendPersistedSubtitleLine,
      callActiveRef,
      callPhaseRef,
      mergeAndSyncScreenContext,
      recordRecentScreenSubText,
      runSubtitleRefine,
      showScreenNotice,
      stopScreenAudioCapture,
      stopSystemEchoRefCapture,
    ],
  );

  const toggleScreenSubtitles = useCallback(() => {
    soundEngine.playHover();
    if (callScreenSubsOnRef.current) {
      callScreenSubsOnRef.current = false;
      activeSubSessionIdRef.current = null;
      setCallScreenSubsOn(false);
      setCallSubOverlayOn(false);
      void window.sumikotoAPI?.setSubtitleOverlayVisible?.(false);
      stopScreenAudioCapture();
      if (callActiveRef.current && callMicLiveRef.current && !localSttFallbackRef.current) {
        void startSystemEchoRefCapture(callScreenOnRef.current ? screenStreamRef.current : null);
      }
      return;
    }
    const stream = screenStreamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) {
      showScreenNotice(
        'Esta pantalla no incluye audio del sistema · comparte con audio activado para subtítulos JP.',
      );
      return;
    }
    callScreenSubsOnRef.current = true;
    setCallScreenSubsOn(true);
    if (typeof window !== 'undefined' && window.sumikotoAPI?.setSubtitleOverlayVisible) {
      setCallSubOverlayOn(true);
      void window.sumikotoAPI.setSubtitleOverlayVisible(true);
    }
    startScreenAudioCapture(stream);
  }, [
    callActiveRef,
    callMicLiveRef,
    callScreenOnRef,
    localSttFallbackRef,
    screenStreamRef,
    showScreenNotice,
    startScreenAudioCapture,
    startSystemEchoRefCapture,
    stopScreenAudioCapture,
  ]);

  // Escuchar acciones desde la ventana flotante de subtítulos sobre videos
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const off = window.sumikotoAPI?.onSubtitleOverlayAction?.((action) => {
      if (action === 'close') {
        setCallSubOverlayOn(false);
      } else if (action === 'prev') {
        setScreenSubViewOffset((v) => Math.min(Math.max(0, screenSubHistory.length - 1), v + 1));
      } else if (action === 'next') {
        setScreenSubViewOffset((v) => Math.max(0, v - 1));
      }
    });
    return () => {
      off?.();
    };
  }, [screenSubHistory.length]);

  // Sincronizar en vivo subtítulos pre-segmentados hacia la ventana flotante sobre videos
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const active = callScreenOn && callScreenSubsOn && callSubOverlayOn && subTab === 'call';
    if (!active) {
      void window.sumikotoAPI?.setSubtitleOverlayVisible?.(false);
      return;
    }
    const text =
      screenSubViewOffset > 0
        ? (screenSubHistory[screenSubHistory.length - 1 - screenSubViewOffset] ?? '')
        : (screenSubCurrent?.text ?? '');
    const segments = text ? segmentAnnotatedJapanese(text, wordGlossDict, 'kanji') : [];
    window.sumikotoAPI?.updateSubtitleOverlay?.({
      text,
      segments,
      isLive: screenSubListeningLive && screenSubViewOffset === 0,
      isRefining: screenSubRefining && screenSubViewOffset === 0,
      isRefined: screenSubRefined && screenSubViewOffset === 0,
      historyIndex: screenSubViewOffset,
      historyTotal: screenSubHistory.length,
      theme: visualTheme,
    });
  }, [
    callScreenOn,
    callScreenSubsOn,
    callSubOverlayOn,
    subTab,
    screenSubCurrent,
    screenSubCurrentRef,
    screenSubHistory,
    screenSubViewOffset,
    screenSubListeningLive,
    screenSubRefining,
    screenSubRefined,
    visualTheme,
    wordGlossDict,
  ]);

  // Escaneo visual proactivo periódico
  useEffect(() => {
    const active =
      callScreenOn && callScreenSubsOn && callScreenAiContextOn && aiReady && subTab === 'call';
    if (!active) return;

    let cancelled = false;
    let activeCtrl: AbortController | null = null;

    const runVisualScan = async (forceInitial: boolean) => {
      if (cancelled || busyRef.current || subtitleRefineAbortRef.current !== null) return;
      const cfgScan = aiConfigRef.current;
      const scanModelKey = `${cfgScan.provider}|${cfgScan.model}`;
      if (lastVisionModelKeyRef.current !== scanModelKey) {
        lastVisionModelKeyRef.current = scanModelKey;
        screenVisionUnsupportedRef.current = false;
      }
      if (screenVisionUnsupportedRef.current) return;
      if (!forceInitial && Date.now() - lastScreenRefineAtRef.current < 10000) return;

      const frame = await captureLiveTrackFrame(
        screenStreamRef.current,
        screenVideoRef.current,
        screenCanvasRef,
        512,
        { quality: 0.72, lumaScratchRef: screenLumaCanvasRef },
      );
      if (cancelled || !frame) return;
      if (!forceInitial && !hasLumaChanged(lastScreenScanLumaRef.current, frame.luma ?? null, 11)) {
        return;
      }
      if (frame.luma) {
        lastScreenScanLumaRef.current = frame.luma;
      }

      const ctrl = new AbortController();
      activeCtrl = ctrl;
      try {
        const words = await extractScreenContextKeywords(aiConfigRef.current, {
          imageBase64: frame.base64,
          imageMimeType: frame.mimeType,
          signal: ctrl.signal,
          onVisionUnsupported: () => {
            screenVisionUnsupportedRef.current = true;
          },
        });
        if (!cancelled && !ctrl.signal.aborted && words.length > 0) {
          lastScreenRefineAtRef.current = Date.now();
          mergeAndSyncScreenContext(words);
        }
      } finally {
        if (activeCtrl === ctrl) activeCtrl = null;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runVisualScan(true);
    }, 1200);
    const intervalId = window.setInterval(() => {
      void runVisualScan(false);
    }, 14000);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      if (activeCtrl) {
        activeCtrl.abort();
        activeCtrl = null;
      }
    };
  }, [
    aiConfigRef,
    aiReady,
    busyRef,
    callScreenAiContextOn,
    callScreenOn,
    callScreenSubsOn,
    mergeAndSyncScreenContext,
    screenCanvasRef,
    screenLumaCanvasRef,
    screenStreamRef,
    screenVideoRef,
    subTab,
  ]);

  return {
    callScreenSubsOn,
    callScreenSubsOnRef,
    callScreenAiContextOn,
    setCallScreenAiContextOn,
    callScreenReadEsSubsOn,
    setCallScreenReadEsSubsOn,
    callSubHistoryRecordOn,
    toggleSubHistoryRecord,
    screenSubCurrent,
    screenSubCurrentRef,
    screenSubHistory,
    screenSubHistoryRef,
    screenSubViewOffset,
    setScreenSubViewOffset,
    screenSubListeningLive,
    screenSubRefining,
    screenSubRefined,
    screenSubCopied,
    callSubOverlayOn,
    setCallSubOverlayOn,
    subtitleSessions,
    subtitleSessionsRef,
    recentScreenSubEntriesRef,
    screenSubAiCooldownUntilRef,
    abortSubtitleRefiner,
    mergeAndSyncScreenContext,
    recordRecentScreenSubText,
    stopScreenAudioCapture,
    resetSubtitlesOnScreenStop,
    startScreenAudioCapture,
    toggleScreenSubtitles,
    renameSubtitleSession,
    deleteSubtitleSession,
    deleteSubtitleLine,
    copyDisplayedSubtitle,
  };
}
