import { useCallback, useRef, useState } from 'react';
import { synthesizeAiSpeech } from '../../core/aiProviders';
import { annotatedToPlainKanji } from '../../core/aiTutor';
import {
  soundEngine,
  splitBilingualSegments,
  splitLongChunk,
  type TtsLang,
} from '../../core/audio';
import { countBilingualWords } from '../../core/longResponse';
import type { AiChatMessageRecord, AiConfig, AiLanguageMode } from '../../types/app';
import {
  TTS_SPEED_OPTIONS,
  estimateSessionRemainingSec,
  recordSessionChunkDuration,
  sanitizeTextForSpeech,
  type ReadAloudProgressState,
  type ReadAloudSessionState,
  type TtsScrubHoverState,
} from './aiPracticeUtils';

export interface UseReadAloudParams {
  aiConfigRef: React.MutableRefObject<AiConfig>;
  muted: boolean;
  voiceVolume: number;
  callActiveRef: React.MutableRefObject<boolean>;
  callMicLiveRef: React.MutableRefObject<boolean>;
  callMicMutedRef: React.MutableRefObject<boolean>;
  busyRef: React.MutableRefObject<boolean>;
  speechSessionSeqRef: React.MutableRefObject<number>;
  speechQueueRef: React.MutableRefObject<
    {
      text: string;
      lang: 'auto' | TtsLang;
      defaultLang: TtsLang;
      urlPromise: Promise<string | null>;
    }[]
  >;
  speechDrainingRef: React.MutableRefObject<boolean>;
  readAloudSessionRef?: React.MutableRefObject<ReadAloudSessionState | null>;
  echoCooldownUntilRef?: React.MutableRefObject<number>;
  screenSubAiCooldownUntilRef?: React.MutableRefObject<number>;
  onBumpSttStreamGen?: () => void;
  onCallPhaseChange: (
    phase: 'idle' | 'listening' | 'speaking' | 'thinking' | 'ai_speaking',
  ) => void;
}

export function useReadAloud({
  aiConfigRef,
  muted,
  voiceVolume,
  callActiveRef,
  callMicLiveRef,
  callMicMutedRef,
  busyRef,
  speechSessionSeqRef,
  speechQueueRef,
  speechDrainingRef,
  readAloudSessionRef: externalReadAloudSessionRef,
  echoCooldownUntilRef,
  screenSubAiCooldownUntilRef,
  onBumpSttStreamGen,
  onCallPhaseChange,
}: UseReadAloudParams) {
  const [readAloudRate, setReadAloudRate] = useState<number>(1.0);
  const [readAloudProgress, setReadAloudProgress] = useState<ReadAloudProgressState | null>(null);
  const [ttsScrubHover, setTtsScrubHover] = useState<TtsScrubHoverState | null>(null);

  const readAloudSeqRef = useRef(0);
  const readAloudPausedRef = useRef(false);
  const readAloudResumeResolverRef = useRef<(() => void) | null>(null);
  const internalReadAloudSessionRef = useRef<ReadAloudSessionState | null>(null);
  const readAloudSessionRef = externalReadAloudSessionRef ?? internalReadAloudSessionRef;
  const readAloudSeekTargetRef = useRef<{ idx: number; localFrac: number } | null>(null);
  const readAloudRateRef = useRef(1.0);
  const ttsDraggingRef = useRef(false);
  const liveTtsGeneratingRef = useRef(false);
  const liveTtsNotifyResolverRef = useRef<(() => void) | null>(null);

  const mapFractionToSegment = useCallback((fraction: number) => {
    const sess = readAloudSessionRef.current;
    if (!sess || sess.segments.length === 0) return null;
    const clamped = Math.max(0, Math.min(1, fraction));
    const targetChar = clamped * sess.totalChars;
    let idx = sess.segments.length - 1;
    for (let k = 0; k < sess.segments.length; k += 1) {
      if (targetChar <= sess.prefixChars[k] + sess.weights[k]) {
        idx = k;
        break;
      }
    }
    const w = Math.max(1, sess.weights[idx]);
    const localFrac = Math.max(0, Math.min(0.99, (targetChar - sess.prefixChars[idx]) / w));
    const pct = Math.max(0, Math.min(100, Math.round(clamped * 100)));
    const spokenWords = Math.min(sess.totalWords, Math.round(clamped * sess.totalWords));
    const rawText = sess.segments[idx].text.replace(/\s+/g, ' ').trim();
    const snippet = rawText.length > 56 ? `${rawText.slice(0, 55)}…` : rawText;
    const remainingSec = estimateSessionRemainingSec(
      sess,
      idx,
      localFrac,
      readAloudRateRef.current,
    );
    return {
      idx,
      localFrac,
      pct,
      spokenWords,
      snippet,
      totalChunks: sess.segments.length,
      remainingSec,
    };
  }, [readAloudSessionRef]);

  const stopReadAloud = useCallback(() => {
    const hadSession = Boolean(readAloudSessionRef.current);
    readAloudSeqRef.current += 1;
    readAloudPausedRef.current = false;
    liveTtsGeneratingRef.current = false;
    readAloudSessionRef.current = null;
    readAloudSeekTargetRef.current = null;
    ttsDraggingRef.current = false;
    if (liveTtsNotifyResolverRef.current) {
      const r = liveTtsNotifyResolverRef.current;
      liveTtsNotifyResolverRef.current = null;
      r();
    }
    if (readAloudResumeResolverRef.current) {
      const r = readAloudResumeResolverRef.current;
      readAloudResumeResolverRef.current = null;
      r();
    }
    soundEngine.stopVoice();
    setTtsScrubHover(null);
    setReadAloudProgress(null);
    if (
      hadSession &&
      callActiveRef.current &&
      !busyRef.current &&
      !speechDrainingRef.current
    ) {
      if (echoCooldownUntilRef) {
        echoCooldownUntilRef.current = performance.now() + 350;
      }
      if (screenSubAiCooldownUntilRef) {
        screenSubAiCooldownUntilRef.current = Date.now() + 400;
      }
      onCallPhaseChange(
        callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
      );
    }
  }, [
    busyRef,
    callActiveRef,
    callMicLiveRef,
    callMicMutedRef,
    echoCooldownUntilRef,
    onCallPhaseChange,
    readAloudSessionRef,
    screenSubAiCooldownUntilRef,
    speechDrainingRef,
  ]);

  const seekReadAloudTo = useCallback((targetIdx: number, localFrac = 0) => {
    const sess = readAloudSessionRef.current;
    if (!sess || sess.segments.length === 0) return;
    const idx = Math.max(0, Math.min(sess.segments.length - 1, Math.round(targetIdx)));
    const clampedLocal = Math.max(0, Math.min(0.98, localFrac));
    const currChars = Math.min(
      sess.totalChars,
      sess.prefixChars[idx] + sess.weights[idx] * clampedLocal,
    );
    const pct = Math.max(0, Math.min(100, Math.round((currChars / sess.totalChars) * 100)));
    const spokenWords = Math.min(
      sess.totalWords,
      Math.round((currChars / sess.totalChars) * sess.totalWords),
    );
    const rawText = sess.segments[idx].text.replace(/\s+/g, ' ').trim();
    const snippet = rawText.length > 56 ? `${rawText.slice(0, 55)}…` : rawText;
    const remainingSec = estimateSessionRemainingSec(
      sess,
      idx,
      clampedLocal,
      readAloudRateRef.current,
    );
    sess.lastSegFrac = clampedLocal;

    if (
      idx === sess.currentIdx &&
      !readAloudPausedRef.current &&
      soundEngine.seekActiveAudioFraction(clampedLocal)
    ) {
      setReadAloudProgress((prev) =>
        prev
          ? {
              ...prev,
              pct,
              chunkIdx: idx + 1,
              spokenWords,
              currentSnippet: snippet,
              remainingSec,
            }
          : prev,
      );
      return;
    }

    readAloudSeekTargetRef.current = { idx, localFrac: clampedLocal };
    sess.currentIdx = idx;
    setReadAloudProgress((prev) =>
      prev
        ? {
            ...prev,
            pct,
            chunkIdx: idx + 1,
            spokenWords,
            currentSnippet: snippet,
            status: readAloudPausedRef.current ? 'paused' : 'loading',
            remainingSec,
          }
        : prev,
    );
    if (!readAloudPausedRef.current) {
      soundEngine.stopVoice();
    }
  }, [readAloudSessionRef]);

  const stepReadAloudChunk = useCallback(
    (delta: -1 | 1) => {
      const sess = readAloudSessionRef.current;
      if (!sess) return;
      soundEngine.playHover();
      seekReadAloudTo(sess.currentIdx + delta, 0);
    },
    [readAloudSessionRef, seekReadAloudTo],
  );

  const togglePauseReadAloud = useCallback(() => {
    soundEngine.playHover();
    if (!readAloudPausedRef.current) {
      readAloudPausedRef.current = true;
      soundEngine.pauseVoice();
      setReadAloudProgress((prev) => (prev ? { ...prev, paused: true, status: 'paused' } : null));
    } else {
      readAloudPausedRef.current = false;
      soundEngine.resumeVoice();
      if (readAloudResumeResolverRef.current) {
        const r = readAloudResumeResolverRef.current;
        readAloudResumeResolverRef.current = null;
        r();
      }
      setReadAloudProgress((prev) => (prev ? { ...prev, paused: false, status: 'playing' } : null));
    }
  }, []);

  const cycleReadAloudRate = useCallback(() => {
    const cur = readAloudRateRef.current || 1.0;
    const matchIdx = TTS_SPEED_OPTIONS.findIndex((s) => Math.abs(s - cur) < 0.05);
    const nextIdx = (matchIdx + 1) % TTS_SPEED_OPTIONS.length;
    const nextRate = TTS_SPEED_OPTIONS[nextIdx];
    readAloudRateRef.current = nextRate;
    setReadAloudRate(nextRate);
    soundEngine.setActivePlaybackRate(nextRate);
    const sess = readAloudSessionRef.current;
    if (sess) {
      const remSec = estimateSessionRemainingSec(sess, sess.currentIdx, sess.lastSegFrac, nextRate);
      setReadAloudProgress((prev) => (prev ? { ...prev, remainingSec: remSec } : prev));
    }
  }, [readAloudSessionRef]);

  const startMessageReadAloud = useCallback(
    async (msg: AiChatMessageRecord) => {
      const mainPlain = annotatedToPlainKanji(msg.annotatedJa).trim();
      const extraEs =
        aiConfigRef.current.languageMode === 'mixed' && msg.translationEs?.trim()
          ? msg.translationEs.trim()
          : '';
      const fullText = sanitizeTextForSpeech([mainPlain, extraEs].filter(Boolean).join('\n\n'));
      if (!fullText) return;

      stopReadAloud();
      speechSessionSeqRef.current += 1;
      speechQueueRef.current = [];
      speechDrainingRef.current = false;
      soundEngine.stopVoice();

      const mySeq = readAloudSeqRef.current;
      const cfg = aiConfigRef.current;
      const segments =
        cfg.languageMode === 'es_only'
          ? splitLongChunk(fullText, 160).map((t) => ({ text: t, lang: 'es' as TtsLang }))
          : cfg.languageMode === 'jp_only'
            ? splitLongChunk(fullText, 160).map((t) => ({ text: t, lang: 'ja' as TtsLang }))
            : splitBilingualSegments(fullText, 'ja');
      if (segments.length === 0) return;

      const weights = segments.map((s) => Math.max(1, s.text.length));
      const prefixChars: number[] = [];
      let running = 0;
      for (const w of weights) {
        prefixChars.push(running);
        running += w;
      }
      const totalChars = running;
      const totalWords = Math.max(1, countBilingualWords(fullText));
      const sessionObj: ReadAloudSessionState = {
        msgId: msg.id,
        segments,
        weights,
        prefixChars,
        totalChars,
        totalWords,
        currentIdx: 0,
        measuredSecAt1x: new Array<number | null>(segments.length).fill(null),
        calSecEs: 0,
        calCharsEs: 0,
        calSecJa: 0,
        calCharsJa: 0,
        lastSegFrac: 0,
        isLiveStream: false,
      };
      readAloudSessionRef.current = sessionObj;
      readAloudSeekTargetRef.current = null;
      if (callActiveRef.current) {
        onBumpSttStreamGen?.();
        onCallPhaseChange('ai_speaking');
      }
      let doneChars = 0;

      const snippetFor = (idx: number) => {
        const raw = segments[idx]?.text.replace(/\s+/g, ' ').trim() ?? '';
        return raw.length > 56 ? `${raw.slice(0, 55)}…` : raw;
      };

      const waitIfPaused = async () => {
        while (readAloudPausedRef.current && mySeq === readAloudSeqRef.current) {
          await new Promise<void>((resolve) => {
            readAloudResumeResolverRef.current = resolve;
          });
        }
      };

      const updateProgress = (
        idx: number,
        segFrac: number,
        status: 'loading' | 'playing' | 'paused',
      ) => {
        if (mySeq !== readAloudSeqRef.current) return;
        const clampedFrac = Math.max(0, Math.min(1, segFrac));
        sessionObj.lastSegFrac = clampedFrac;
        const currChars = Math.min(totalChars, doneChars + weights[idx] * clampedFrac);
        const pct = Math.max(0, Math.min(100, Math.round((currChars / totalChars) * 100)));
        const spokenWords = Math.min(totalWords, Math.round((currChars / totalChars) * totalWords));
        const remainingSec = estimateSessionRemainingSec(
          sessionObj,
          idx,
          clampedFrac,
          readAloudRateRef.current,
        );
        setReadAloudProgress({
          msgId: msg.id,
          pct,
          chunkIdx: Math.min(segments.length, idx + 1),
          totalChunks: segments.length,
          spokenWords,
          totalWords,
          paused: readAloudPausedRef.current,
          status: readAloudPausedRef.current ? 'paused' : status,
          currentSnippet: snippetFor(idx),
          isLiveStream: false,
          remainingSec,
        });
      };

      updateProgress(0, 0, 'loading');
      let prefetchedNext: { idx: number; promise: Promise<string | null> } | null = null;
      const prefetchSeg = (s: { text: string; lang: TtsLang }): Promise<string | null> => {
        const cfgNow = aiConfigRef.current;
        const canNeural = cfgNow.voiceProvider !== 'native' && s.lang === 'ja';
        if (canNeural) {
          return synthesizeAiSpeech(cfgNow, s.text).then(
            (u) => u ?? soundEngine.prefetchTts(s.text, s.lang),
          );
        }
        return soundEngine.prefetchTts(s.text, s.lang);
      };

      try {
        let i = 0;
        let pendingLocalFrac = 0;
        while (i < segments.length) {
          await waitIfPaused();
          if (mySeq !== readAloudSeqRef.current) return;

          const seekTarget = readAloudSeekTargetRef.current as {
            idx: number;
            localFrac: number;
          } | null;
          if (seekTarget !== null) {
            readAloudSeekTargetRef.current = null;
            i = Math.max(0, Math.min(segments.length - 1, seekTarget.idx));
            pendingLocalFrac = seekTarget.localFrac;
            doneChars = prefixChars[i];
            prefetchedNext = null;
          }

          sessionObj.currentIdx = i;
          const seg = segments[i];
          const startFrac = pendingLocalFrac;
          pendingLocalFrac = 0;

          updateProgress(i, startFrac, 'loading');
          const urlPromise =
            prefetchedNext && prefetchedNext.idx === i ? prefetchedNext.promise : prefetchSeg(seg);
          prefetchedNext =
            i + 1 < segments.length ? { idx: i + 1, promise: prefetchSeg(segments[i + 1]) } : null;

          const audioUrl = await urlPromise;
          await waitIfPaused();
          if (mySeq !== readAloudSeqRef.current) return;
          if (readAloudSeekTargetRef.current !== null) continue;

          updateProgress(i, startFrac, 'playing');
          const playbackRate = Math.max(0.5, Math.min(2.0, readAloudRateRef.current || 1.0));

          if (audioUrl) {
            const ok = await soundEngine.playUrlAsyncWithProgress(
              audioUrl,
              playbackRate,
              (frac, _curSec, durSec) => {
                if (durSec && durSec > 0.15) {
                  recordSessionChunkDuration(sessionObj, i, durSec);
                }
                if (readAloudSeekTargetRef.current !== null) return;
                updateProgress(i, frac, 'playing');
              },
              startFrac,
            );
            if (mySeq !== readAloudSeqRef.current) return;
            if (readAloudSeekTargetRef.current !== null) continue;
            if (!ok) {
              await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
            }
          } else {
            await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
          }

          if (mySeq !== readAloudSeqRef.current) return;
          if (readAloudSeekTargetRef.current !== null) continue;
          doneChars = prefixChars[i] + weights[i];
          updateProgress(i, 1, 'playing');
          i += 1;
        }
      } finally {
        if (mySeq === readAloudSeqRef.current) {
          readAloudSessionRef.current = null;
          readAloudSeekTargetRef.current = null;
          setTtsScrubHover(null);
          setReadAloudProgress(null);
          if (echoCooldownUntilRef) {
            echoCooldownUntilRef.current = performance.now() + 650;
          }
          if (screenSubAiCooldownUntilRef) {
            screenSubAiCooldownUntilRef.current = Date.now() + 700;
          }
          if (callActiveRef.current && !busyRef.current && !speechDrainingRef.current) {
            onCallPhaseChange(
              callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
            );
          }
        }
      }
    },
    [
      aiConfigRef,
      busyRef,
      callActiveRef,
      callMicLiveRef,
      callMicMutedRef,
      echoCooldownUntilRef,
      onBumpSttStreamGen,
      onCallPhaseChange,
      readAloudSessionRef,
      screenSubAiCooldownUntilRef,
      speechDrainingRef,
      speechQueueRef,
      speechSessionSeqRef,
      stopReadAloud,
    ],
  );

  const startLiveStreamingReadAloud = useCallback(
    (msgId: string, langMode: AiLanguageMode) => {
      if (muted || voiceVolume <= 0.01) return;
      stopReadAloud();
      speechSessionSeqRef.current += 1;
      speechQueueRef.current = [];
      speechDrainingRef.current = false;
      soundEngine.stopVoice();

      const mySeq = readAloudSeqRef.current;
      liveTtsGeneratingRef.current = true;
      const sessionObj: ReadAloudSessionState = {
        msgId,
        segments: [],
        weights: [],
        prefixChars: [],
        totalChars: 0,
        totalWords: 0,
        currentIdx: 0,
        measuredSecAt1x: [],
        calSecEs: 0,
        calCharsEs: 0,
        calSecJa: 0,
        calCharsJa: 0,
        lastSegFrac: 0,
        isLiveStream: true,
      };
      readAloudSessionRef.current = sessionObj;
      readAloudSeekTargetRef.current = null;

      const waitIfPaused = async () => {
        while (readAloudPausedRef.current && mySeq === readAloudSeqRef.current) {
          await new Promise<void>((resolve) => {
            readAloudResumeResolverRef.current = resolve;
          });
        }
      };

      const waitForMoreSegments = async () => {
        await new Promise<void>((resolve) => {
          liveTtsNotifyResolverRef.current = resolve;
        });
      };

      const prefetchCache = new Map<number, Promise<string | null>>();
      const getOrPrefetch = (idx: number): Promise<string | null> => {
        const existing = prefetchCache.get(idx);
        if (existing) return existing;
        const s = sessionObj.segments[idx];
        if (!s) return Promise.resolve(null);
        const cfgNow = aiConfigRef.current;
        const canNeural = cfgNow.voiceProvider !== 'native' && s.lang === 'ja';
        const p = canNeural
          ? synthesizeAiSpeech(cfgNow, s.text).then(
              (u) => u ?? soundEngine.prefetchTts(s.text, s.lang),
            )
          : soundEngine.prefetchTts(s.text, s.lang);
        prefetchCache.set(idx, p);
        if (prefetchCache.size > 8) {
          const oldest = prefetchCache.keys().next().value;
          if (oldest !== undefined) prefetchCache.delete(oldest);
        }
        return p;
      };

      const snippetFor = (idx: number) => {
        const raw = sessionObj.segments[idx]?.text.replace(/\s+/g, ' ').trim() ?? '';
        return raw.length > 56 ? `${raw.slice(0, 55)}…` : raw;
      };

      const updateLiveProg = (
        idx: number,
        segFrac: number,
        status: 'loading' | 'playing' | 'paused' | 'waiting_ai',
      ) => {
        if (mySeq !== readAloudSeqRef.current) return;
        const clampedFrac = Math.max(0, Math.min(1, segFrac));
        sessionObj.lastSegFrac = clampedFrac;
        const safeTotal = Math.max(1, sessionObj.totalChars);
        const baseChars = sessionObj.prefixChars[idx] ?? sessionObj.totalChars;
        const w = sessionObj.weights[idx] ?? 0;
        const currChars = Math.min(safeTotal, baseChars + w * clampedFrac);
        const pct = Math.max(0, Math.min(100, Math.round((currChars / safeTotal) * 100)));
        const spokenWords = Math.min(
          sessionObj.totalWords,
          Math.round((currChars / safeTotal) * sessionObj.totalWords),
        );
        const remainingSec =
          status === 'waiting_ai'
            ? 0
            : estimateSessionRemainingSec(sessionObj, idx, clampedFrac, readAloudRateRef.current);
        setReadAloudProgress({
          msgId,
          pct: status === 'waiting_ai' && sessionObj.segments.length === 0 ? 0 : pct,
          chunkIdx: Math.min(Math.max(1, sessionObj.segments.length), idx + 1),
          totalChunks: Math.max(1, sessionObj.segments.length),
          spokenWords,
          totalWords: sessionObj.totalWords,
          paused: readAloudPausedRef.current,
          status: readAloudPausedRef.current ? 'paused' : status,
          currentSnippet:
            status === 'waiting_ai'
              ? 'La voz alcanzó a la IA · esperando siguiente oración…'
              : snippetFor(idx),
          isLiveStream: sessionObj.isLiveStream,
          remainingSec,
        });
      };

      void (async () => {
        try {
          let i = 0;
          let pendingLocalFrac = 0;
          while (mySeq === readAloudSeqRef.current) {
            await waitIfPaused();
            if (mySeq !== readAloudSeqRef.current) return;

            const seekTarget = readAloudSeekTargetRef.current as {
              idx: number;
              localFrac: number;
            } | null;
            if (seekTarget !== null) {
              readAloudSeekTargetRef.current = null;
              i = Math.max(
                0,
                Math.min(Math.max(0, sessionObj.segments.length - 1), seekTarget.idx),
              );
              pendingLocalFrac = seekTarget.localFrac;
            }

            if (i >= sessionObj.segments.length) {
              if (!liveTtsGeneratingRef.current) break;
              if (callActiveRef.current) onCallPhaseChange('thinking');
              updateLiveProg(Math.max(0, sessionObj.segments.length - 1), 1, 'waiting_ai');
              await waitForMoreSegments();
              continue;
            }

            sessionObj.currentIdx = i;
            const seg = sessionObj.segments[i];
            const startFrac = pendingLocalFrac;
            pendingLocalFrac = 0;

            updateLiveProg(i, startFrac, 'loading');
            if (callActiveRef.current) {
              onBumpSttStreamGen?.();
              onCallPhaseChange('ai_speaking');
            }
            const urlP = getOrPrefetch(i);
            if (i + 1 < sessionObj.segments.length) void getOrPrefetch(i + 1);
            if (i + 2 < sessionObj.segments.length) void getOrPrefetch(i + 2);

            const audioUrl = await urlP;
            await waitIfPaused();
            if (mySeq !== readAloudSeqRef.current) return;
            if (readAloudSeekTargetRef.current !== null) continue;

            if (callActiveRef.current) {
              onBumpSttStreamGen?.();
              onCallPhaseChange('ai_speaking');
            }
            updateLiveProg(i, startFrac, 'playing');
            const playbackRate = Math.max(0.5, Math.min(2.0, readAloudRateRef.current || 1.0));

            if (audioUrl) {
              const ok = await soundEngine.playUrlAsyncWithProgress(
                audioUrl,
                playbackRate,
                (frac, _curSec, durSec) => {
                  if (durSec && durSec > 0.15) {
                    recordSessionChunkDuration(sessionObj, i, durSec);
                  }
                  if (readAloudSeekTargetRef.current !== null) return;
                  updateLiveProg(i, frac, 'playing');
                },
                startFrac,
              );
              if (mySeq !== readAloudSeqRef.current) return;
              if (readAloudSeekTargetRef.current !== null) continue;
              if (!ok) {
                await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
              }
            } else {
              await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
            }
            if (mySeq !== readAloudSeqRef.current) return;
            if (readAloudSeekTargetRef.current !== null) continue;
            updateLiveProg(i, 1, 'playing');
            i += 1;
          }
        } finally {
          if (mySeq === readAloudSeqRef.current) {
            readAloudSessionRef.current = null;
            readAloudSeekTargetRef.current = null;
            liveTtsGeneratingRef.current = false;
            setTtsScrubHover(null);
            setReadAloudProgress(null);
            if (echoCooldownUntilRef) {
              echoCooldownUntilRef.current = performance.now() + 650;
            }
            if (screenSubAiCooldownUntilRef) {
              screenSubAiCooldownUntilRef.current = Date.now() + 700;
            }
            if (callActiveRef.current && !busyRef.current && !speechDrainingRef.current) {
              onCallPhaseChange(
                callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
              );
            }
          }
        }
      })();
      void langMode;
    },
    [
      aiConfigRef,
      busyRef,
      callActiveRef,
      callMicLiveRef,
      callMicMutedRef,
      echoCooldownUntilRef,
      muted,
      onBumpSttStreamGen,
      onCallPhaseChange,
      readAloudSessionRef,
      screenSubAiCooldownUntilRef,
      speechDrainingRef,
      speechQueueRef,
      speechSessionSeqRef,
      stopReadAloud,
      voiceVolume,
    ],
  );

  const appendLiveReadAloudSentence = useCallback((rawText: string, langMode: AiLanguageMode) => {
    const sess = readAloudSessionRef.current;
    if (!sess || !liveTtsGeneratingRef.current) return;
    const clean = sanitizeTextForSpeech(annotatedToPlainKanji(rawText));
    if (!clean) return;
    const segs =
      langMode === 'es_only'
        ? splitLongChunk(clean, 160).map((t) => ({ text: t, lang: 'es' as TtsLang }))
        : langMode === 'jp_only'
          ? splitLongChunk(clean, 160).map((t) => ({ text: t, lang: 'ja' as TtsLang }))
          : splitBilingualSegments(clean, 'ja');
    if (segs.length === 0) return;
    for (const s of segs) {
      const w = Math.max(1, s.text.length);
      sess.prefixChars.push(sess.totalChars);
      sess.weights.push(w);
      sess.segments.push(s);
      sess.measuredSecAt1x.push(null);
      sess.totalChars += w;
    }
    sess.totalWords += Math.max(1, countBilingualWords(clean));
    if (liveTtsNotifyResolverRef.current) {
      const r = liveTtsNotifyResolverRef.current;
      liveTtsNotifyResolverRef.current = null;
      r();
    }
  }, [readAloudSessionRef]);

  const finishLiveReadAloudStream = useCallback(() => {
    liveTtsGeneratingRef.current = false;
    const sess = readAloudSessionRef.current;
    if (sess) {
      sess.isLiveStream = false;
      const remSec = estimateSessionRemainingSec(
        sess,
        sess.currentIdx,
        sess.lastSegFrac,
        readAloudRateRef.current,
      );
      setReadAloudProgress((prev) =>
        prev && prev.msgId === sess.msgId
          ? {
              ...prev,
              isLiveStream: false,
              totalChunks: Math.max(1, sess.segments.length),
              totalWords: sess.totalWords,
              remainingSec: remSec,
            }
          : prev,
      );
    }
    if (liveTtsNotifyResolverRef.current) {
      const r = liveTtsNotifyResolverRef.current;
      liveTtsNotifyResolverRef.current = null;
      r();
    }
  }, [readAloudSessionRef]);

  return {
    readAloudRate,
    readAloudRateRef,
    readAloudProgress,
    readAloudSessionRef,
    ttsScrubHover,
    ttsDraggingRef,
    setTtsScrubHover,
    mapFractionToSegment,
    stopReadAloud,
    seekReadAloudTo,
    stepReadAloudChunk,
    togglePauseReadAloud,
    cycleReadAloudRate,
    startMessageReadAloud,
    startLiveStreamingReadAloud,
    appendLiveReadAloudSentence,
    finishLiveReadAloudStream,
  };
}
