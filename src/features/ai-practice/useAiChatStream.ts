import { useCallback, useEffect, useRef, useState } from 'react';
import {
  callAiTutorModel,
  callAiTutorModelStream,
  computeAiTurnCostUsd,
  estimateJapaneseMixTokens,
  formatWebSearchContextBlock,
  isAiConfigReady,
  synthesizeAiSpeech,
  transcribeSpokenAudio,
  warmLocalAiPrefix,
  type AiChatTurn,
  type AiUsageReport,
} from '../../core/aiProviders';
import {
  annotatedToPlainKanji,
  buildDemoTutorReply,
  buildOnDemandProgressContext,
  buildTutorSystemPrompt,
  extractStreamingPreview,
  getAnnotatedDisplayText,
  parseAiTutorReply,
  sanitizeStreamingAnnotatedJa,
  scanDeckWordsInText,
  type DeckLearningContext,
} from '../../core/aiTutor';
import { soundEngine, splitLongChunk, type TtsLang } from '../../core/audio';
import { runSmartWebResearch, type ResearchProgressEvent } from '../../core/localAiBoost';
import {
  buildLongFormContinuationTurn,
  buildLongFormInitialTurn,
  buildLongFormSystemPrompt,
  buildRescueCloseTurn,
  computeLongFormWordBounds,
  countBilingualWords,
  evaluateAutoResponseLength,
  findCleanSentenceCutoff,
  isAbruptEnding,
  planNextLongFormChunk,
  sanitizeLongStreamingText,
  stitchLongChunk,
} from '../../core/longResponse';
import {
  detectObservationStartIntent,
  detectObservationStopIntent,
  formatElapsedDurationEs,
} from '../../core/screenObserver';
import {
  buildSubtitleDeckPrompt,
  collectKnownVocabularyKeys,
  detectSubtitleDeckChatIntent,
} from '../../core/subtitleDeckGenerator';
import type {
  AiChatMessageRecord,
  AiConfig,
  AiLanguageMode,
  AiModelQuotaInfo,
  AiResearchTrace,
  AiTurnMetrics,
  AiWebSource,
  PracticeCard,
  Profile,
  SubtitleHistorySession,
} from '../../types/app';
import { encodeBlobToWav16kBase64, type AiSubTab } from './aiPracticeUtils';
import type { CallPhase } from './useLiveVoiceCall';

export interface SendTurnParams {
  userText?: string;
  preTranscribedText?: string;
  kind: 'chat' | 'call';
  audioBlob?: Blob;
  demoMode?: boolean;
  baseMessages?: AiChatMessageRecord[];
  forceReplaceTurn?: boolean;
  overrideImages?: { base64: string; mimeType: string }[];
  observationMeta?: {
    goal: string;
    durationSec: number;
    timestamps: string[];
    gridCount: number;
  };
}

export interface LiveGenStatsState {
  msgId: string | null;
  startedAt: number;
  elapsedMs: number;
  estInputTokens: number;
  estOutputTokens: number;
  firstTokenAt: number | null;
  modelId?: string;
}

export interface GenProgressState {
  msgId: string | null;
  pct: number;
  currentWords: number;
  targetWords: number;
  chunkIndex: number;
  elapsedMs: number;
  isLongForm: boolean;
  autoLabel?: string;
}

export interface UseAiChatStreamParams {
  aiConfig: AiConfig;
  aiConfigRef: React.MutableRefObject<AiConfig>;
  aiReady: boolean;
  subTab: AiSubTab;
  muted: boolean;
  voiceVolume: number;
  activeDeckId: string;
  activeDeckName: string;
  activeProfile: Profile | null;
  deckContext: DeckLearningContext;
  sourceCards: PracticeCard[];
  allVocabCardsForSub: PracticeCard[];
  studiedGrammarTitles: string[];
  sttDeckWordsJa: string[];
  modelQuotaRef: React.MutableRefObject<AiModelQuotaInfo>;
  messagesRef: React.MutableRefObject<AiChatMessageRecord[]>;
  setMessages: React.Dispatch<React.SetStateAction<AiChatMessageRecord[]>>;
  persistMessagesToSession: (
    nextMessages: AiChatMessageRecord[],
    titleHint?: string,
  ) => Promise<void>;
  onDiscoverCards: (wordIds: string[]) => Promise<void>;
  sessionPromptRef: React.MutableRefObject<{ sig: string; prompt: string } | null>;
  callActiveRef: React.MutableRefObject<boolean>;
  callMicLiveRef: React.MutableRefObject<boolean>;
  callMicMutedRef: React.MutableRefObject<boolean>;
  callCameraOnRef: React.MutableRefObject<boolean>;
  callScreenOnRef: React.MutableRefObject<boolean>;
  callScreenSubsOnRef: React.MutableRefObject<boolean>;
  echoCooldownUntilRef: React.MutableRefObject<number>;
  screenSubAiCooldownUntilRef: React.MutableRefObject<number>;
  screenSubHistoryRef: React.MutableRefObject<string[]>;
  screenSubCurrentRef: React.MutableRefObject<{ text: string; isFinal: boolean } | null>;
  subtitleSessionsRef: React.MutableRefObject<SubtitleHistorySession[]>;
  screenObsActiveRef: React.MutableRefObject<boolean>;
  screenObsElapsedSecRef: React.MutableRefObject<number>;
  finishScreenObservationRef: React.MutableRefObject<
    ((stopUserText?: string) => Promise<void>) | null
  >;
  readAloudSessionRef: React.MutableRefObject<unknown>;
  busyRef?: React.MutableRefObject<boolean>;
  speechSessionSeqRef?: React.MutableRefObject<number>;
  speechQueueRef?: React.MutableRefObject<
    {
      text: string;
      lang: 'auto' | TtsLang;
      defaultLang: TtsLang;
      urlPromise: Promise<string | null>;
    }[]
  >;
  speechDrainingRef?: React.MutableRefObject<boolean>;
  startLiveTtsRef: React.MutableRefObject<
    ((msgId: string, langMode: AiLanguageMode) => void) | null
  >;
  stopReadAloudRef: React.MutableRefObject<() => void>;
  appendLiveReadAloudSentenceRef: React.MutableRefObject<
    (text: string, langMode: AiLanguageMode) => void
  >;
  finishLiveReadAloudStreamRef: React.MutableRefObject<() => void>;
  abortSubtitleRefinerRef: React.MutableRefObject<() => void>;
  cancelScreenObservationRef: React.MutableRefObject<() => void>;
  startScreenObservationRef: React.MutableRefObject<
    (durationSec: number | null, goalText: string) => boolean
  >;
  captureScreenFrameRef: React.MutableRefObject<
    () => Promise<{ base64: string; mimeType: string } | null>
  >;
  captureCameraFrameRef: React.MutableRefObject<
    () => Promise<{ base64: string; mimeType: string } | null>
  >;
  showScreenNoticeRef: React.MutableRefObject<(msg: string) => void>;
  showCameraNoticeRef: React.MutableRefObject<(msg: string) => void>;
  bumpSttStreamGenRef: React.MutableRefObject<() => void>;
  flashCallNoticeRef: React.MutableRefObject<(msg: string, ms?: number) => void>;
  setCallPhaseRef: React.MutableRefObject<React.Dispatch<React.SetStateAction<CallPhase>>>;
  chatPinnedRef: React.MutableRefObject<boolean>;
  callPinnedRef: React.MutableRefObject<boolean>;
  setChatUnpinned: React.Dispatch<React.SetStateAction<boolean>>;
  closePopovers: () => void;
}

export function useAiChatStream({
  aiConfig,
  aiConfigRef,
  aiReady,
  subTab,
  muted,
  voiceVolume,
  activeDeckId,
  activeDeckName,
  activeProfile,
  deckContext,
  sourceCards,
  allVocabCardsForSub,
  studiedGrammarTitles,
  sttDeckWordsJa,
  modelQuotaRef,
  messagesRef,
  setMessages,
  persistMessagesToSession,
  onDiscoverCards,
  sessionPromptRef,
  callActiveRef,
  callMicLiveRef,
  callMicMutedRef,
  callCameraOnRef,
  callScreenOnRef,
  callScreenSubsOnRef,
  echoCooldownUntilRef,
  screenSubAiCooldownUntilRef,
  screenSubHistoryRef,
  screenSubCurrentRef,
  subtitleSessionsRef,
  screenObsActiveRef,
  screenObsElapsedSecRef,
  finishScreenObservationRef,
  readAloudSessionRef,
  busyRef: externalBusyRef,
  speechSessionSeqRef: externalSpeechSessionSeqRef,
  speechQueueRef: externalSpeechQueueRef,
  speechDrainingRef: externalSpeechDrainingRef,
  startLiveTtsRef,
  stopReadAloudRef,
  appendLiveReadAloudSentenceRef,
  finishLiveReadAloudStreamRef,
  abortSubtitleRefinerRef,
  cancelScreenObservationRef,
  startScreenObservationRef,
  captureScreenFrameRef,
  captureCameraFrameRef,
  showScreenNoticeRef,
  showCameraNoticeRef,
  bumpSttStreamGenRef,
  flashCallNoticeRef,
  setCallPhaseRef,
  chatPinnedRef,
  callPinnedRef,
  setChatUnpinned,
  closePopovers,
}: UseAiChatStreamParams) {
  const [busy, setBusy] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [webSearchingQuery, setWebSearchingQuery] = useState<string | null>(null);
  const [researchProgress, setResearchProgress] = useState<ResearchProgressEvent | null>(null);
  const [genProgress, setGenProgress] = useState<GenProgressState | null>(null);
  const [liveGenStats, setLiveGenStats] = useState<LiveGenStatsState | null>(null);
  const [resolvedAutoModelId, setResolvedAutoModelId] = useState<string | null>(null);

  useEffect(() => {
    setResolvedAutoModelId(null);
  }, [aiConfig.provider, aiConfig.model, aiConfig.autoRouteEnabled]);

  const internalBusyRef = useRef(false);
  const busyRef = externalBusyRef ?? internalBusyRef;
  const activeTurnSeqRef = useRef(0);
  const userStoppedLongGenRef = useRef(false);
  const skipResearchToAnswerRef = useRef(false);
  const activeStreamAbortRef = useRef<AbortController | null>(null);
  const internalSpeechQueueRef = useRef<
    {
      text: string;
      lang: 'auto' | TtsLang;
      defaultLang: TtsLang;
      urlPromise: Promise<string | null>;
    }[]
  >([]);
  const speechQueueRef = externalSpeechQueueRef ?? internalSpeechQueueRef;
  const internalSpeechDrainingRef = useRef(false);
  const speechDrainingRef = externalSpeechDrainingRef ?? internalSpeechDrainingRef;
  const internalSpeechSessionSeqRef = useRef(0);
  const speechSessionSeqRef = externalSpeechSessionSeqRef ?? internalSpeechSessionSeqRef;

  useEffect(() => {
    busyRef.current = busy;
  }, [busy, busyRef]);

  // Cronómetro en vivo (100 ms) únicamente mientras la IA está generando una respuesta
  const liveGenStartedAt = liveGenStats?.startedAt ?? null;
  useEffect(() => {
    if (!busy || liveGenStartedAt === null) return;
    const timer = window.setInterval(() => {
      setLiveGenStats((prev) =>
        prev
          ? { ...prev, elapsedMs: Math.max(0, Math.round(performance.now() - prev.startedAt)) }
          : null,
      );
    }, 100);
    return () => window.clearInterval(timer);
  }, [busy, liveGenStartedAt]);

  const resetStreamingAndVoice = useCallback(() => {
    speechSessionSeqRef.current += 1;
    activeTurnSeqRef.current += 1;
    userStoppedLongGenRef.current = false;
    skipResearchToAnswerRef.current = false;
    if (activeStreamAbortRef.current) {
      activeStreamAbortRef.current.abort();
      activeStreamAbortRef.current = null;
    }
    speechQueueRef.current = [];
    speechDrainingRef.current = false;
    busyRef.current = false;
    setBusy(false);
    setStreamingMsgId(null);
    setGenProgress(null);
    setResearchProgress(null);
    setWebSearchingQuery(null);
    setLiveGenStats(null);
    stopReadAloudRef.current();
  }, [busyRef, speechDrainingRef, speechQueueRef, speechSessionSeqRef, stopReadAloudRef]);

  const stopGenerationGracefully = useCallback(() => {
    soundEngine.playCancel();
    userStoppedLongGenRef.current = true;
    skipResearchToAnswerRef.current = true;
    if (activeStreamAbortRef.current) {
      activeStreamAbortRef.current.abort();
      activeStreamAbortRef.current = null;
    }
    speechSessionSeqRef.current += 1;
    speechQueueRef.current = [];
    speechDrainingRef.current = false;
    finishLiveReadAloudStreamRef.current();
    soundEngine.stopVoice();
  }, [finishLiveReadAloudStreamRef, speechDrainingRef, speechQueueRef, speechSessionSeqRef]);

  const drainSpeechQueue = useCallback(
    async (isCall: boolean, mySeq: number) => {
      if (speechDrainingRef.current) return;
      speechDrainingRef.current = true;
      if (isCall && callActiveRef.current) {
        setCallPhaseRef.current('ai_speaking');
        bumpSttStreamGenRef.current();
      }
      try {
        while (speechQueueRef.current.length > 0) {
          if (mySeq !== speechSessionSeqRef.current) return;
          const nextItem = speechQueueRef.current.shift()!;
          if (isCall && callActiveRef.current) {
            setCallPhaseRef.current('ai_speaking');
            bumpSttStreamGenRef.current();
          }
          const cfg = aiConfigRef.current;
          const url = await nextItem.urlPromise;
          if (mySeq !== speechSessionSeqRef.current) return;
          if (url && !muted && voiceVolume > 0.01) {
            const playbackRate =
              cfg.voiceProvider === 'native' ? Math.max(0.5, Math.min(1.8, cfg.speechRate)) : 1;
            await soundEngine.playUrlAsync(url, playbackRate);
          } else {
            await soundEngine.speakTextAsync(nextItem.text, cfg.speechRate, {
              lang: nextItem.lang,
              defaultLang: nextItem.defaultLang,
              cancelPrevious: false,
            });
          }
        }
      } finally {
        speechDrainingRef.current = false;
        echoCooldownUntilRef.current = performance.now() + 500;
        screenSubAiCooldownUntilRef.current = Date.now() + 550;
        if (
          isCall &&
          mySeq === speechSessionSeqRef.current &&
          callActiveRef.current &&
          !busyRef.current &&
          !readAloudSessionRef.current
        ) {
          setCallPhaseRef.current(
            callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
          );
        }
      }
    },
    [
      aiConfigRef,
      bumpSttStreamGenRef,
      busyRef,
      callActiveRef,
      callMicLiveRef,
      callMicMutedRef,
      echoCooldownUntilRef,
      muted,
      readAloudSessionRef,
      screenSubAiCooldownUntilRef,
      setCallPhaseRef,
      speechDrainingRef,
      speechQueueRef,
      speechSessionSeqRef,
      voiceVolume,
    ],
  );

  const enqueueSpeechSentence = useCallback(
    (
      plainText: string,
      isCall: boolean,
      mySeq: number,
      opts?: { lang?: 'auto' | TtsLang; defaultLang?: TtsLang },
    ) => {
      const clean = plainText.trim();
      if (!clean || muted || voiceVolume <= 0.01) return;
      if (mySeq !== speechSessionSeqRef.current) return;
      const cfg = aiConfigRef.current;
      const reqLang = opts?.lang ?? 'ja';
      const defaultLang = opts?.defaultLang ?? 'ja';
      const prefetchLang: TtsLang =
        reqLang === 'auto'
          ? /[\u3040-\u30ff\u4e00-\u9faf]/.test(clean) && !/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}/.test(clean)
            ? 'ja'
            : defaultLang
          : reqLang;
      const isMono =
        reqLang !== 'auto' ||
        !(/[\u3040-\u30ff\u4e00-\u9faf]/.test(clean) && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(clean));
      if (isMono) {
        const chunks = splitLongChunk(clean, 170);
        for (const chunk of chunks) {
          const chunkClean = chunk.trim();
          if (!chunkClean) continue;
          const urlPromise =
            cfg.voiceProvider !== 'native'
              ? synthesizeAiSpeech(cfg, chunkClean).then(
                  (u) => u ?? soundEngine.prefetchTts(chunkClean, prefetchLang),
                )
              : soundEngine.prefetchTts(chunkClean, prefetchLang);
          speechQueueRef.current.push({
            text: chunkClean,
            lang: reqLang,
            defaultLang,
            urlPromise,
          });
        }
      } else {
        speechQueueRef.current.push({
          text: clean,
          lang: reqLang,
          defaultLang,
          urlPromise: Promise.resolve(null),
        });
      }
      void drainSpeechQueue(isCall, mySeq);
    },
    [aiConfigRef, drainSpeechQueue, muted, speechQueueRef, speechSessionSeqRef, voiceVolume],
  );

  const speakTutorText = useCallback(
    async (annotatedText: string, translationEs?: string, onDone?: () => void) => {
      const plain = annotatedToPlainKanji(annotatedText);
      if (!plain && !translationEs?.trim()) {
        onDone?.();
        return;
      }
      const cfg = aiConfigRef.current;
      resetStreamingAndVoice();
      const mySeq = speechSessionSeqRef.current;
      if (callActiveRef.current) {
        bumpSttStreamGenRef.current();
        setCallPhaseRef.current('ai_speaking');
      }

      const speakOne = async (txt: string, lang: 'auto' | TtsLang, defaultLang: TtsLang) => {
        if (mySeq !== speechSessionSeqRef.current) return;
        if (!txt.trim() || muted || voiceVolume <= 0.01) return;
        const canNeural = cfg.voiceProvider !== 'native' && lang === 'ja';
        if (canNeural) {
          const customUrl = await synthesizeAiSpeech(cfg, txt);
          if (mySeq !== speechSessionSeqRef.current) return;
          if (customUrl) {
            const ok = await soundEngine.playUrlAsync(customUrl, 1);
            if (ok || mySeq !== speechSessionSeqRef.current) return;
          }
        }
        if (mySeq !== speechSessionSeqRef.current) return;
        await soundEngine.speakTextAsync(txt, cfg.speechRate, {
          lang,
          defaultLang,
          cancelPrevious: false,
        });
      };

      try {
        if (cfg.languageMode === 'es_only') {
          await speakOne(plain, 'auto', 'es');
        } else if (cfg.languageMode === 'mixed') {
          if (plain) await speakOne(plain, 'auto', 'ja');
          if (mySeq !== speechSessionSeqRef.current) return;
          if (translationEs?.trim()) await speakOne(translationEs.trim(), 'es', 'es');
        } else {
          await speakOne(plain, 'ja', 'ja');
        }
      } finally {
        echoCooldownUntilRef.current = performance.now() + 500;
        screenSubAiCooldownUntilRef.current = Date.now() + 550;
        if (mySeq === speechSessionSeqRef.current && callActiveRef.current && !busyRef.current) {
          setCallPhaseRef.current(
            callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
          );
        }
        onDone?.();
      }
    },
    [
      aiConfigRef,
      bumpSttStreamGenRef,
      busyRef,
      callActiveRef,
      callMicLiveRef,
      callMicMutedRef,
      echoCooldownUntilRef,
      muted,
      resetStreamingAndVoice,
      screenSubAiCooldownUntilRef,
      setCallPhaseRef,
      speechSessionSeqRef,
      voiceVolume,
    ],
  );

  const getFrozenSystemPrompt = useCallback(
    (kind: 'chat' | 'call', callInputWasTyped: boolean) => {
      const cfg = aiConfigRef.current;
      const camOn = kind === 'call' && callCameraOnRef.current;
      const scrOn = kind === 'call' && callScreenOnRef.current;
      const srsFp = `${activeProfile?.id ?? 'none'}:${deckContext.mastered.length}:${deckContext.learning.length}:${deckContext.trouble.length}:${deckContext.allUnknownCount}:${deckContext.learning
        .slice(0, 6)
        .map((c) => `${c.id}@${activeProfile?.srsMap?.[c.id]?.wordModeLevel ?? 0}`)
        .join(',')}`;
      const sig = `${activeDeckId}|${srsFp}|${cfg.languageMode}|${cfg.thinkingLevel}|${kind}|${callInputWasTyped ? 'typed' : 'voice'}|${camOn ? 'cam' : 'nocam'}|${scrOn ? 'scr' : 'noscr'}`;
      if (sessionPromptRef.current?.sig === sig) {
        return sessionPromptRef.current.prompt;
      }
      const prompt = buildTutorSystemPrompt({
        deckName: activeDeckName,
        context: deckContext,
        languageMode: cfg.languageMode,
        interactionKind: kind,
        autoTeachUnknown: cfg.autoTeachUnknown,
        studiedGrammarTitles,
        callInputWasTyped,
        thinkingLevel: cfg.thinkingLevel,
        cameraActive: camOn,
        screenActive: scrOn,
        srsMap: activeProfile?.srsMap,
      });
      sessionPromptRef.current = { sig, prompt };
      return prompt;
    },
    [
      activeDeckId,
      activeDeckName,
      activeProfile?.id,
      activeProfile?.srsMap,
      aiConfigRef,
      callCameraOnRef,
      callScreenOnRef,
      deckContext,
      sessionPromptRef,
      studiedGrammarTitles,
    ],
  );

  // Pre-calentar KV-cache de LM Studio / Ollama en segundo plano al abrir PRÁCTICA IA
  useEffect(() => {
    if (!aiReady) return;
    if (aiConfig.provider !== 'lmstudio' && aiConfig.provider !== 'ollama') return;
    const warmKind = subTab === 'call' ? 'call' : 'chat';
    warmLocalAiPrefix(aiConfig, getFrozenSystemPrompt(warmKind, true));
  }, [aiConfig, aiReady, getFrozenSystemPrompt, subTab]);

  const applyStructuredAssistantReply = useCallback(
    async (
      rawReply: ReturnType<typeof parseAiTutorReply>,
      kind: 'chat' | 'call',
      isDemo = false,
      baseMessages?: AiChatMessageRecord[],
      webSources?: AiWebSource[],
      webSearchQuery?: string,
    ) => {
      const { matchedCards, newlyDiscoveredIds } = scanDeckWordsInText(
        rawReply.replyAnnotatedJa,
        sourceCards,
        activeProfile?.srsMap ?? {},
      );

      if (!isDemo && newlyDiscoveredIds.length > 0 && aiConfigRef.current.autoTeachUnknown) {
        await onDiscoverCards(newlyDiscoveredIds);
      }

      const item: AiChatMessageRecord = {
        id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        annotatedJa: rawReply.replyAnnotatedJa,
        translationEs: rawReply.translationEs,
        feedbackEs: rawReply.feedbackEs,
        heardJa: rawReply.heardJa,
        pronunciationScore: rawReply.pronunciationScore,
        pronunciationFeedbackEs: rawReply.pronunciationFeedbackEs,
        matchedCardIds: matchedCards.map((c) => c.id),
        newlyDiscoveredIds,
        isDemo,
        webSources: webSources && webSources.length > 0 ? webSources : undefined,
        webSearchQuery: webSearchQuery || undefined,
      };

      const nextList = [...(baseMessages ?? messagesRef.current), item];
      messagesRef.current = nextList;
      setMessages(nextList);
      if (!isDemo && (kind === 'chat' || kind === 'call')) {
        void persistMessagesToSession(nextList);
      }

      if (kind === 'call') {
        setCallPhaseRef.current('ai_speaking');
        await speakTutorText(item.annotatedJa, item.translationEs);
      } else if (kind === 'chat' && aiConfigRef.current.autoSpeakChat) {
        void speakTutorText(item.annotatedJa, item.translationEs);
      }
    },
    [
      activeProfile?.srsMap,
      aiConfigRef,
      messagesRef,
      onDiscoverCards,
      persistMessagesToSession,
      setCallPhaseRef,
      setMessages,
      sourceCards,
      speakTutorText,
    ],
  );

  const sendTurn = useCallback(
    async (params: SendTurnParams) => {
      if (!params.forceReplaceTurn && !params.observationMeta) {
        if (busyRef.current && !params.preTranscribedText && params.kind !== 'call') return;
        if (params.kind === 'call' && busyRef.current) return;
      } else {
        resetStreamingAndVoice();
      }
      const previewUserText = (params.preTranscribedText ?? params.userText ?? '').trim();
      let isWatchTogetherSideComment = false;
      if (
        params.kind === 'call' &&
        callScreenOnRef.current &&
        !params.observationMeta &&
        previewUserText
      ) {
        if (screenObsActiveRef.current) {
          const stopIntent = detectObservationStopIntent(previewUserText);
          if (stopIntent === 'cancel') {
            cancelScreenObservationRef.current();
            const baseMsgs = params.baseMessages ?? messagesRef.current;
            const uMsg: AiChatMessageRecord = {
              id: `u_${Date.now()}`,
              role: 'user',
              annotatedJa: previewUserText,
            };
            const aMsg: AiChatMessageRecord = {
              id: `ai_${Date.now()}_obs_cancel`,
              role: 'assistant',
              annotatedJa: 'Entendido, cancelé la observación de pantalla.',
              isDemo: false,
            };
            const nextMsgs = [...baseMsgs, uMsg, aMsg];
            messagesRef.current = nextMsgs;
            setMessages(nextMsgs);
            void persistMessagesToSession(nextMsgs);
            void speakTutorText(aMsg.annotatedJa);
            return;
          }
          if (stopIntent === 'analyze') {
            void finishScreenObservationRef.current?.(previewUserText);
            return;
          }
          isWatchTogetherSideComment = true;
        } else {
          const startIntent = detectObservationStartIntent(previewUserText);
          if (startIntent) {
            const started = startScreenObservationRef.current(
              startIntent.durationSec,
              startIntent.goalText,
            );
            if (started) {
              const baseMsgs = params.baseMessages ?? messagesRef.current;
              const uMsg: AiChatMessageRecord = {
                id: `u_${Date.now()}`,
                role: 'user',
                annotatedJa: previewUserText,
              };
              const ackText =
                startIntent.mode === 'timed' && startIntent.durationSec
                  ? `Entendido, observo tu pantalla durante ${formatElapsedDurationEs(startIntent.durationSec)}. Cuando termine analizo todo paso a paso.`
                  : 'Perfecto, ya estoy observando tu pantalla. Haz lo que quieras y dime «para» o «¿cómo me salió?» cuando termines.';
              const aMsg: AiChatMessageRecord = {
                id: `ai_${Date.now()}_obs_start`,
                role: 'assistant',
                annotatedJa: ackText,
                isDemo: false,
              };
              const nextMsgs = [...baseMsgs, uMsg, aMsg];
              messagesRef.current = nextMsgs;
              setMessages(nextMsgs);
              void persistMessagesToSession(nextMsgs);
              void speakTutorText(ackText);
              return;
            }
          }
        }
      }

      const myTurnId = ++activeTurnSeqRef.current;
      if (params.kind === 'call') {
        callPinnedRef.current = true;
      } else if (params.kind === 'chat') {
        chatPinnedRef.current = true;
        setChatUnpinned(false);
      }
      abortSubtitleRefinerRef.current();
      const isStale = () =>
        myTurnId !== activeTurnSeqRef.current || (params.kind === 'call' && !callActiveRef.current);
      const cfg = aiConfigRef.current;
      setErrorMsg('');
      closePopovers();
      busyRef.current = true;
      setBusy(true);
      if (params.kind === 'call') {
        setCallPhaseRef.current('thinking');
      }

      try {
        const currentMessages = params.baseMessages ?? messagesRef.current;
        const preText = (params.preTranscribedText ?? '').trim();
        let spokenText = preText || (params.userText ?? '').trim();
        let sttTranscript = preText;
        let audioBase64: string | undefined;
        let audioMimeType: string | undefined;

        if (!preText && params.audioBlob && params.audioBlob.size > 0) {
          const wav = await encodeBlobToWav16kBase64(params.audioBlob);
          if (isStale()) return;
          const sttRes = await transcribeSpokenAudio(
            cfg,
            wav.base64,
            wav.mimeType,
            cfg.languageMode,
            sttDeckWordsJa,
          );
          if (isStale()) return;
          if (sttRes?.ignored) {
            if (params.kind === 'call') {
              if (callActiveRef.current) {
                setCallPhaseRef.current(
                  callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
                );
              }
            } else {
              setErrorMsg('No se detectaron palabras claras en español o japonés.');
            }
            return;
          }
          if (sttRes?.ok && sttRes.text) {
            sttTranscript = sttRes.text.trim();
            spokenText = spokenText ? `${spokenText}\n${sttTranscript}` : sttTranscript;
            if (
              cfg.provider === 'gemini' &&
              params.kind === 'call' &&
              cfg.languageMode !== 'es_only'
            ) {
              audioBase64 = wav.base64;
              audioMimeType = wav.mimeType;
            }
          } else if (cfg.provider === 'gemini') {
            audioBase64 = wav.base64;
            audioMimeType = wav.mimeType;
          } else {
            setErrorMsg(
              'No se detectó el motor de voz local (faster-whisper). Para hablar usa Google Gemini, OpenAI o Groq, o instala faster-whisper.',
            );
            if (params.kind === 'call' && callActiveRef.current) {
              setCallPhaseRef.current(
                callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
              );
            }
            return;
          }
        }

        const userText = spokenText;
        const callInputWasTyped =
          params.kind === 'call' && Boolean(userText) && !params.audioBlob && !preText;

        let webSources: AiWebSource[] = [];
        let activeWebQuery = '';
        let researchContextBlock = '';
        let researchOutline = '';
        let researchTrace: AiResearchTrace | undefined;
        skipResearchToAnswerRef.current = false;

        if (
          !params.observationMeta &&
          userText &&
          (cfg.webSearchEnabled || cfg.thinkingLevel === 'ultra')
        ) {
          const researchCtrl = new AbortController();
          activeStreamAbortRef.current = researchCtrl;
          const recentForPlanner: AiChatTurn[] = currentMessages.slice(-4).map((m) => ({
            role: m.role,
            text: m.role === 'assistant' ? annotatedToPlainKanji(m.annotatedJa) : m.annotatedJa,
          }));
          try {
            const res = await runSmartWebResearch({
              cfg,
              userText,
              recentTurns: recentForPlanner,
              webEnabled: cfg.webSearchEnabled,
              isAiReady: !params.demoMode && isAiConfigReady(cfg),
              abortSignal: researchCtrl.signal,
              skipToAnswerRef: skipResearchToAnswerRef,
              onProgress: (evt) => {
                if (myTurnId === activeTurnSeqRef.current) {
                  setResearchProgress(evt);
                  setWebSearchingQuery(cfg.webSearchEnabled ? evt.stageLabel : null);
                }
              },
            });
            webSources = cfg.webSearchEnabled ? res.sources : [];
            activeWebQuery = cfg.webSearchEnabled ? res.primaryQuery : '';
            researchContextBlock = cfg.webSearchEnabled ? res.contextBlock : '';
            researchOutline = res.reasoningOutline;
            researchTrace = cfg.webSearchEnabled ? (res.trace ?? undefined) : undefined;
          } finally {
            if (myTurnId === activeTurnSeqRef.current) {
              setWebSearchingQuery(null);
              setResearchProgress(null);
              if (activeStreamAbortRef.current === researchCtrl) {
                activeStreamAbortRef.current = null;
              }
            }
          }
          if (isStale()) return;
        }

        if (params.demoMode || !isAiConfigReady(cfg)) {
          if (!params.demoMode) {
            setErrorMsg(
              'Configura tu API Key o una IA local en ⚙ Conectar IA, o elige «Vista previa demostrativa» en [ + ].',
            );
            if (params.kind === 'call') {
              setCallPhaseRef.current(
                callActiveRef.current && callMicLiveRef.current && !callMicMutedRef.current
                  ? 'listening'
                  : 'idle',
              );
            }
            return;
          }
          const demo = buildDemoTutorReply(
            deckContext,
            params.kind,
            cfg.languageMode,
            callInputWasTyped,
          );
          if (webSources.length > 0) {
            const top = webSources[0];
            demo.replyAnnotatedJa = `${top.title}${top.snippet ? ` — ${top.snippet}` : ''}`;
            demo.translationEs = `Resultados encontrados en internet para «${activeWebQuery}». Conecta una IA para que analice las ${webSources.length} fuentes y te responda en japonés o español.`;
          }
          await applyStructuredAssistantReply(
            demo,
            params.kind,
            true,
            currentMessages,
            webSources,
            activeWebQuery,
          );
          return;
        }

        let updatedMessages = currentMessages;
        if (userText) {
          const userMsg: AiChatMessageRecord = {
            id: `u_${Date.now()}`,
            role: 'user',
            annotatedJa: userText,
          };
          updatedMessages = [...currentMessages, userMsg];
          messagesRef.current = updatedMessages;
          setMessages(updatedMessages);
        }

        const historyTurns: AiChatTurn[] = [];
        for (const m of currentMessages.slice(-8)) {
          if (cfg.languageMode === 'es_only' && m.role === 'assistant') {
            const plainPrev = annotatedToPlainKanji(m.annotatedJa);
            const jaN = (plainPrev.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
            const latN = (plainPrev.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
            if (jaN >= 4 && latN < jaN) {
              if (m.translationEs?.trim()) {
                historyTurns.push({ role: 'assistant', text: m.translationEs.trim() });
              } else if (
                historyTurns.length > 0 &&
                historyTurns[historyTurns.length - 1].role === 'user'
              ) {
                historyTurns.pop();
              }
              continue;
            }
          }
          historyTurns.push({
            role: m.role,
            text:
              m.role === 'assistant'
                ? getAnnotatedDisplayText(m.annotatedJa, 'furigana')
                : m.annotatedJa,
          });
        }

        let turnTextForModel =
          userText ||
          (params.audioBlob
            ? 'Escucha este audio. Si hay palabras en español o japonés, respóndeme según el modo de idioma; si solo hay ruido o sonidos sin palabras, responde exactamente SILENCIO.'
            : cfg.languageMode === 'es_only'
              ? 'Hola'
              : 'こんにちは');

        const isSubDeckIntent =
          params.kind === 'chat' &&
          !params.observationMeta &&
          detectSubtitleDeckChatIntent(userText);
        const latestSubSession = isSubDeckIntent
          ? (subtitleSessionsRef.current.find((s) => s.lines.length > 0) ?? null)
          : null;
        const useSubtitleDeckMode = Boolean(isSubDeckIntent && latestSubSession);

        if (useSubtitleDeckMode && latestSubSession) {
          const { masteredLabels } = collectKnownVocabularyKeys(
            allVocabCardsForSub,
            activeProfile?.srsMap,
          );
          turnTextForModel = buildSubtitleDeckPrompt(latestSubSession.lines, {
            deckNameHint: latestSubSession.title,
            excludeMastered: true,
            masteredLabels,
            includeGrammar: true,
            maxWords: 20,
          });
        } else {
          if (researchContextBlock) {
            turnTextForModel += `\n\n${researchContextBlock}`;
          } else if (webSources.length > 0) {
            turnTextForModel += `\n${formatWebSearchContextBlock(activeWebQuery, webSources)}`;
          }
          if (researchOutline) {
            turnTextForModel += `\n\n[ESQUEMA DE ANÁLISIS INTERNO VERIFICADO (Úsalo para dar una respuesta más precisa y completa, sin copiar esta etiqueta)]:\n${researchOutline}`;
          }
        }

        const onDemandProg = userText
          ? buildOnDemandProgressContext(userText, sourceCards, activeProfile?.srsMap ?? {})
          : '';
        if (onDemandProg) {
          turnTextForModel += `\n\n${onDemandProg}`;
        }

        if (isWatchTogetherSideComment) {
          turnTextForModel += `\n\n[MODO VER JUNTOS ACTIVO: Estás acompañando al usuario viendo su pantalla/video (${formatElapsedDurationEs(screenObsElapsedSecRef.current)} grabados hasta ahora). Responde brevemente a su comentario o pregunta actual sobre lo que está viendo. NO cierres ni analices todavía toda la grabación completa.]`;
        }

        if (params.kind === 'call' && callScreenOnRef.current && callScreenSubsOnRef.current) {
          const recentSubs = [...screenSubHistoryRef.current.slice(-3)];
          const currSub = screenSubCurrentRef.current?.text?.trim();
          if (currSub && recentSubs[recentSubs.length - 1] !== currSub) {
            recentSubs.push(currSub);
          }
          const compactSubs = recentSubs.slice(-3).filter(Boolean);
          if (compactSubs.length > 0) {
            turnTextForModel += `\n[Últimos subtítulos escuchados del video en pantalla: ${compactSubs.join(' / ')}]`;
          }
        }

        if (params.observationMeta) {
          const obsDur = params.observationMeta.durationSec;
          turnTextForModel += `\n\n[SECUENCIA VISUAL DE PANTALLA COMPLETA: Te adjunto ${params.observationMeta.gridCount} cuadrícula(s) 2×2 en orden cronológico (izquierda→derecha, arriba→abajo) grabadas durante ${formatElapsedDurationEs(obsDur)}. Marcas de tiempo exactas: ${params.observationMeta.timestamps.join(', ')}. Objetivo del usuario: «${params.observationMeta.goal}». Elabora un análisis PROFUNDO y estructurado por tramos de tiempo. Cita cada momento de forma natural en español, por ejemplo «al segundo 12», «en el segundo 18» o «en el minuto 1 con 5 segundos»; PROHIBIDO escribir horas de reloj como «00:12» o frases como «de la noche» / «de la madrugada». Indica qué salió bien, errores o oportunidades perdidas y recomendaciones concretas para mejorar. NO resumas en 1–2 frases: desarrolla cada segmento observado con detalle.]`;
        }

        if (cfg.languageMode === 'es_only' && !params.observationMeta) {
          turnTextForModel +=
            '\n\n[Modo Full Español activo: responde ÚNICAMENTE en español, no en japonés.]';
        }

        historyTurns.push({
          role: 'user',
          text: turnTextForModel,
        });

        const baseSystemPrompt = getFrozenSystemPrompt(params.kind, callInputWasTyped);
        const isCallKindEarly = params.kind === 'call';
        const lengthPlan = evaluateAutoResponseLength(userText, cfg.targetResponseWords || 0, {
          isCall: isCallKindEarly,
          hasWebResearch: Boolean(researchContextBlock),
          thinkingLevel: cfg.thinkingLevel,
          isObservation: Boolean(params.observationMeta),
          isWatchTogetherSideComment,
        });
        if (lengthPlan.shortHintWords) {
          turnTextForModel += `\n\n[Extensión solicitada: aproximadamente ${lengthPlan.shortHintWords} palabras.]`;
        }
        const systemPrompt = useSubtitleDeckMode
          ? 'Eres un generador preciso de mazos de japonés para SUMIKOTO. Devuelve únicamente el bloque JSON solicitado sin texto extra.'
          : params.observationMeta
            ? `${baseSystemPrompt}\n\n[MODO ANÁLISIS EXTENSO DE PANTALLA]: El usuario grabó ${formatElapsedDurationEs(params.observationMeta.durationSec)}. Ignora la regla de 1–2 frases cortas y entrega un análisis completo, profundo y estructurado cronológicamente diciendo «al segundo 12» o «en el minuto 1 con 5 segundos» (nunca «00:12» ni «de la noche»).`
            : researchContextBlock
              ? `${baseSystemPrompt}\n\n[MODO CON INFORMACIÓN WEB]: Ignora el límite de 1–2 frases cortas cuando sea necesario explicar bien los datos reales de internet aportados en el mensaje del usuario.`
              : lengthPlan.reason === 'implicit_medium'
                ? `${baseSystemPrompt}\n\n[MODO EXPLICACIÓN COMPLETA]: Ignora el límite de 1–2 frases cortas y responde con una explicación clara, completa y bien estructurada.`
                : baseSystemPrompt;
        const turnStartedAt = performance.now();
        const estPromptTokens =
          estimateJapaneseMixTokens(systemPrompt) +
          historyTurns.reduce((acc, t) => acc + estimateJapaneseMixTokens(t.text), 0);
        let reportedUsage: AiUsageReport | null = null;

        if (isStale()) return;
        speechSessionSeqRef.current += 1;
        if (activeStreamAbortRef.current) {
          activeStreamAbortRef.current.abort();
          activeStreamAbortRef.current = null;
        }
        speechQueueRef.current = [];
        speechDrainingRef.current = false;
        soundEngine.stopVoice();
        const mySpeechSeq = speechSessionSeqRef.current;
        const streamAbort = new AbortController();
        activeStreamAbortRef.current = streamAbort;
        const streamId = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const isCallKind = params.kind === 'call';
        const shouldAutoSpeak = !useSubtitleDeckMode && (isCallKind || cfg.autoSpeakChat);
        const langMode = cfg.languageMode;

        setStreamingMsgId(streamId);
        setMessages([
          ...updatedMessages,
          {
            id: streamId,
            role: 'assistant',
            annotatedJa: '',
            heardJa: isCallKind && sttTranscript ? sttTranscript : undefined,
          },
        ]);

        let spokenCursorLen = 0;
        let lastEnqueuedPlain = '';
        let esEnqueued = false;
        const flushCompleteSentences = (
          safeAnnotatedMain: string,
          translationEs: string,
          forceTail: boolean,
          isEsComplete: boolean,
        ) => {
          if (!shouldAutoSpeak) return;
          const mainOnly = safeAnnotatedMain.replace(
            /(?:^|\n|\s+|(?<=[。！？!?.）)」』]))(?:ES|NOTA|OIDO|PUNTOS|VOZ)\s*:[\s\S]*$/i,
            '',
          );
          if (/^\s*SILENCIO\s*$/i.test(mainOnly)) return;
          const plainNow = annotatedToPlainKanji(mainOnly).trim();
          const mainLang: 'auto' | TtsLang = langMode === 'es_only' ? 'es' : 'ja';
          const mainDefaultLang: TtsLang = langMode === 'es_only' ? 'es' : 'ja';

          if (plainNow.length > spokenCursorLen) {
            const pending = plainNow.slice(spokenCursorLen);
            if (langMode === 'es_only' && !forceTail) {
              const jaChk = (pending.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
              const latChk = (pending.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
              if (jaChk >= 4 && latChk < 4) return;
            }
            if (forceTail) {
              if (pending && pending !== lastEnqueuedPlain) {
                spokenCursorLen = plainNow.length;
                lastEnqueuedPlain = pending;
                enqueueSpeechSentence(pending, isCallKind, mySpeechSeq, {
                  lang: mainLang,
                  defaultLang: mainDefaultLang,
                });
              }
            } else {
              const endRe = /[。！？!?]|\.(?=\s|$)/g;
              let match: RegExpExecArray | null = null;
              let lastEnd = -1;
              while ((match = endRe.exec(pending)) !== null) {
                lastEnd = match.index + match[0].length;
              }
              if (lastEnd > 0) {
                const sentence = pending.slice(0, lastEnd).trim();
                spokenCursorLen += lastEnd;
                if (sentence && sentence !== lastEnqueuedPlain) {
                  lastEnqueuedPlain = sentence;
                  enqueueSpeechSentence(sentence, isCallKind, mySpeechSeq, {
                    lang: mainLang,
                    defaultLang: mainDefaultLang,
                  });
                }
              }
            }
          }

          if (
            langMode === 'mixed' &&
            !esEnqueued &&
            (isEsComplete || forceTail) &&
            translationEs.trim()
          ) {
            esEnqueued = true;
            enqueueSpeechSentence(translationEs.trim(), isCallKind, mySpeechSeq, {
              lang: 'es',
              defaultLang: 'es',
            });
          }
        };

        const callImages: { base64: string; mimeType: string }[] = [];
        if (params.overrideImages && params.overrideImages.length > 0) {
          callImages.push(...params.overrideImages);
        } else if (params.kind === 'call') {
          if (callScreenOnRef.current) {
            const sf = await captureScreenFrameRef.current();
            if (sf) callImages.push(sf);
          }
          if (callCameraOnRef.current) {
            const cf = await captureCameraFrameRef.current();
            if (cf) callImages.push(cf);
          }
        }
        const estInputWithMedia = estPromptTokens + callImages.length * 256;
        const targetWords = useSubtitleDeckMode ? 0 : lengthPlan.targetWords;
        const isLongForm = useSubtitleDeckMode ? false : lengthPlan.useLongForm;
        userStoppedLongGenRef.current = false;

        setLiveGenStats({
          msgId: streamId,
          startedAt: turnStartedAt,
          elapsedMs: 0,
          estInputTokens: estInputWithMedia,
          estOutputTokens: 0,
          firstTokenAt: null,
          modelId: cfg.autoRouteEnabled ? undefined : cfg.model,
        });
        setGenProgress({
          msgId: streamId,
          pct: 0,
          currentWords: 0,
          targetWords,
          chunkIndex: 1,
          elapsedMs: 0,
          isLongForm,
          autoLabel: lengthPlan.autoLabel,
        });

        let rawText = '';
        let resolvedModelId = cfg.model;
        let resolvedProvider = cfg.provider;
        let totalInTok = 0;
        let totalOutTok = 0;
        let totalTokSum = 0;
        let totalProviderCost = 0;
        let hasExactUsage = false;
        let hasAnyProviderCost = false;
        let longChunkWordCount = 0;

        if (isLongForm) {
          const bounds = computeLongFormWordBounds(targetWords);
          const longSystemPrompt = buildLongFormSystemPrompt(
            systemPrompt,
            cfg.languageMode,
            targetWords,
            isCallKind,
          );
          const baseHistory = historyTurns.slice(0, -1);
          const originalUserForLong = turnTextForModel;
          let accumulated = '';
          let chunkIdx = 1;
          let emptyStreak = 0;
          let maxChunkTokensCap = 8192;
          let liveTtsCursor = 0;
          let lastFinishReason: 'stop' | 'length' | 'other' = 'stop';
          const maxSafeChunks = Math.max(12, Math.ceil(targetWords / 250) + 6);
          if (shouldAutoSpeak) {
            startLiveTtsRef.current?.(streamId, cfg.languageMode);
          }

          const flushLongLiveSentences = (mergedText: string, forceTail = false) => {
            if (!shouldAutoSpeak || !mergedText) return;
            const plain = annotatedToPlainKanji(mergedText);
            if (plain.length <= liveTtsCursor) return;
            const pending = plain.slice(liveTtsCursor);
            if (forceTail) {
              if (pending.trim()) {
                liveTtsCursor = plain.length;
                appendLiveReadAloudSentenceRef.current(pending.trim(), cfg.languageMode);
              }
              return;
            }
            const endRe = /[。！？!?\n]|\.(?=\s|$)/g;
            let m: RegExpExecArray | null = null;
            let lastEnd = -1;
            while ((m = endRe.exec(pending)) !== null) {
              lastEnd = m.index + m[0].length;
            }
            if (lastEnd > 0) {
              const ready = pending.slice(0, lastEnd).trim();
              liveTtsCursor += lastEnd;
              if (ready) appendLiveReadAloudSentenceRef.current(ready, cfg.languageMode);
            }
          };

          while (
            !userStoppedLongGenRef.current &&
            !isStale() &&
            emptyStreak < 3 &&
            chunkIdx <= maxSafeChunks
          ) {
            const currentWords = countBilingualWords(accumulated);
            if (currentWords >= bounds.minWords) break;
            const plan = planNextLongFormChunk(
              currentWords,
              targetWords,
              chunkIdx,
              cfg.languageMode,
              maxChunkTokensCap,
            );
            const chunkPromptTurn =
              chunkIdx === 1
                ? buildLongFormInitialTurn(originalUserForLong, targetWords, cfg.languageMode, plan)
                : buildLongFormContinuationTurn(
                    originalUserForLong,
                    accumulated,
                    currentWords,
                    targetWords,
                    chunkIdx,
                    cfg.languageMode,
                    plan,
                  );

            const chunkMessages: AiChatTurn[] =
              chunkIdx === 1
                ? [...baseHistory, { role: 'user', text: chunkPromptTurn }]
                : [{ role: 'user', text: chunkPromptTurn }];

            let chunkUsage: AiUsageReport | null = null;
            let chunkFinishReason: 'stop' | 'length' | 'other' = 'stop';
            let chunkText = '';
            let gracefulCutText: string | null = null;
            const chunkCapsToTry =
              chunkIdx === 1
                ? [plan.maxTokens, 4096, 2048, 1024].filter(
                    (v, i, arr) => v <= plan.maxTokens && arr.indexOf(v) === i,
                  )
                : [plan.maxTokens];

            let succeeded = false;
            let lastChunkErr: unknown = null;
            for (const capTokens of chunkCapsToTry) {
              const chunkAbort = new AbortController();
              const onParentAbort = () => chunkAbort.abort();
              if (streamAbort.signal.aborted) chunkAbort.abort();
              else streamAbort.signal.addEventListener('abort', onParentAbort, { once: true });
              try {
                chunkUsage = null;
                chunkFinishReason = 'stop';
                gracefulCutText = null;
                chunkText = await callAiTutorModelStream(
                  cfg,
                  {
                    systemPrompt: longSystemPrompt,
                    messages: chunkMessages,
                    images: chunkIdx === 1 && callImages.length > 0 ? callImages : undefined,
                    maxTokensOverride: capTokens,
                    timeoutMsOverride: 0,
                    onVisionUnsupported: () => {
                      const msg =
                        'El modelo actual no admite visión · respondiendo solo con voz/texto.';
                      if (callScreenOnRef.current) showScreenNoticeRef.current(msg);
                      else showCameraNoticeRef.current(msg);
                    },
                    interactionKind: 'chat',
                  },
                  {
                    signal: chunkAbort.signal,
                    onModelResolved: (info) => {
                      resolvedModelId = info.model;
                      resolvedProvider = info.provider;
                      setResolvedAutoModelId(info.model);
                      setLiveGenStats((prev) =>
                        prev && prev.msgId === streamId ? { ...prev, modelId: info.model } : prev,
                      );
                    },
                    onUsage: (u) => {
                      chunkUsage = u;
                    },
                    onFinishReason: (r) => {
                      chunkFinishReason = r;
                    },
                    onToken: (_delta, partialChunk) => {
                      if (chunkAbort.signal.aborted || streamAbort.signal.aborted) return;
                      const safeChunk = sanitizeLongStreamingText(partialChunk);
                      const mergedLive = accumulated
                        ? stitchLongChunk(accumulated, safeChunk)
                        : safeChunk;
                      const liveWords = countBilingualWords(mergedLive);
                      const estOutLive = totalOutTok + estimateJapaneseMixTokens(partialChunk);
                      const nowMs = performance.now();
                      const pctLive = Math.min(
                        99,
                        Math.max(1, Math.round((liveWords / targetWords) * 100)),
                      );
                      setLiveGenStats((prev) =>
                        prev && prev.msgId === streamId
                          ? {
                              ...prev,
                              elapsedMs: Math.max(0, Math.round(nowMs - prev.startedAt)),
                              estOutputTokens: estOutLive,
                              firstTokenAt: prev.firstTokenAt ?? nowMs,
                            }
                          : prev,
                      );
                      setGenProgress({
                        msgId: streamId,
                        pct: pctLive,
                        currentWords: liveWords,
                        targetWords,
                        chunkIndex: chunkIdx,
                        elapsedMs: Math.max(0, Math.round(nowMs - turnStartedAt)),
                        isLongForm: true,
                        autoLabel: lengthPlan.autoLabel,
                      });
                      if (!plan.isFinalPhase && liveWords >= plan.liveBoundaryStopWords) {
                        const cut = findCleanSentenceCutoff(
                          mergedLive,
                          currentWords + plan.chunkTargetWords,
                        );
                        if (cut) {
                          gracefulCutText = cut;
                          setMessages((prev) =>
                            prev.map((m) => (m.id === streamId ? { ...m, annotatedJa: cut } : m)),
                          );
                          flushLongLiveSentences(cut, false);
                          chunkAbort.abort();
                          return;
                        }
                      } else if (plan.isFinalPhase && liveWords >= bounds.softMaxWords + 20) {
                        const cut = findCleanSentenceCutoff(mergedLive, bounds.minWords);
                        if (cut && countBilingualWords(cut) <= bounds.softMaxWords + 40) {
                          gracefulCutText = cut;
                          setMessages((prev) =>
                            prev.map((m) => (m.id === streamId ? { ...m, annotatedJa: cut } : m)),
                          );
                          flushLongLiveSentences(cut, false);
                          chunkAbort.abort();
                          return;
                        }
                      }
                      if (mergedLive) {
                        setMessages((prev) =>
                          prev.map((m) =>
                            m.id === streamId ? { ...m, annotatedJa: mergedLive } : m,
                          ),
                        );
                        flushLongLiveSentences(mergedLive, false);
                      }
                    },
                  },
                );
                if (capTokens < maxChunkTokensCap && chunkIdx === 1) {
                  maxChunkTokensCap = capTokens;
                }
                succeeded = true;
                break;
              } catch (err) {
                lastChunkErr = err;
                if (gracefulCutText) {
                  succeeded = true;
                  break;
                }
                if (userStoppedLongGenRef.current || streamAbort.signal.aborted) {
                  break;
                }
                const errMsg = err instanceof Error ? err.message : '';
                if (/400|422|max_tokens|context/i.test(errMsg) && capTokens > 1024) {
                  continue;
                }
                throw err;
              } finally {
                streamAbort.signal.removeEventListener('abort', onParentAbort);
              }
            }

            if (userStoppedLongGenRef.current) {
              if (chunkText.trim()) {
                accumulated = accumulated
                  ? stitchLongChunk(accumulated, chunkText)
                  : sanitizeLongStreamingText(chunkText);
              }
              break;
            }
            if (!succeeded) {
              if (accumulated.trim().length > 0) break;
              throw lastChunkErr ?? new Error('No se pudo generar la respuesta larga.');
            }

            const effectiveChunkText = gracefulCutText ?? chunkText;
            const uDone = chunkUsage as AiUsageReport | null;
            if (uDone) {
              hasExactUsage = true;
              totalInTok += uDone.inputTokens;
              totalOutTok += uDone.outputTokens;
              totalTokSum += uDone.totalTokens;
              if (typeof uDone.providerCostUsd === 'number') {
                hasAnyProviderCost = true;
                totalProviderCost += uDone.providerCostUsd;
              }
            } else {
              const estIn =
                estimateJapaneseMixTokens(longSystemPrompt) +
                chunkMessages.reduce((acc, t) => acc + estimateJapaneseMixTokens(t.text), 0);
              const estOut = estimateJapaneseMixTokens(effectiveChunkText);
              totalInTok += estIn;
              totalOutTok += estOut;
              totalTokSum += estIn + estOut;
            }

            const beforeWords = countBilingualWords(accumulated);
            const nextMerged = gracefulCutText
              ? gracefulCutText
              : accumulated
                ? stitchLongChunk(accumulated, chunkText)
                : sanitizeLongStreamingText(chunkText);
            const afterWords = countBilingualWords(nextMerged);
            if (afterWords <= beforeWords + 3) {
              emptyStreak += 1;
            } else {
              emptyStreak = 0;
              accumulated = nextMerged;
              lastFinishReason = gracefulCutText ? 'stop' : chunkFinishReason;
            }
            longChunkWordCount = afterWords;
            setMessages((prev) =>
              prev.map((m) => (m.id === streamId ? { ...m, annotatedJa: accumulated } : m)),
            );
            setGenProgress({
              msgId: streamId,
              pct: Math.min(100, Math.round((afterWords / targetWords) * 100)),
              currentWords: afterWords,
              targetWords,
              chunkIndex: chunkIdx,
              elapsedMs: Math.max(0, Math.round(performance.now() - turnStartedAt)),
              isLongForm: true,
              autoLabel: lengthPlan.autoLabel,
            });
            chunkIdx += 1;
          }

          let rescueCount = 0;
          while (
            !userStoppedLongGenRef.current &&
            !isStale() &&
            accumulated.trim().length > 0 &&
            rescueCount < 2 &&
            (lastFinishReason === 'length' || isAbruptEnding(accumulated))
          ) {
            rescueCount += 1;
            const rescuePrompt = buildRescueCloseTurn(
              originalUserForLong,
              accumulated,
              cfg.languageMode,
              110,
            );
            let rescueFinish = 'stop' as 'stop' | 'length' | 'other';
            let rescueUsage: AiUsageReport | null = null;
            try {
              const rescueChunk = await callAiTutorModelStream(
                cfg,
                {
                  systemPrompt: longSystemPrompt,
                  messages: [{ role: 'user', text: rescuePrompt }],
                  maxTokensOverride: 340,
                  timeoutMsOverride: 0,
                  interactionKind: 'chat',
                },
                {
                  signal: streamAbort.signal,
                  onUsage: (u) => {
                    rescueUsage = u;
                  },
                  onFinishReason: (r) => {
                    rescueFinish = r;
                  },
                  onToken: (_delta, partialRescue) => {
                    if (streamAbort.signal.aborted) return;
                    const mergedLive = stitchLongChunk(
                      accumulated,
                      sanitizeLongStreamingText(partialRescue),
                    );
                    if (mergedLive) {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === streamId ? { ...m, annotatedJa: mergedLive } : m,
                        ),
                      );
                    }
                  },
                },
              );
              const mergedRescue = stitchLongChunk(accumulated, rescueChunk);
              if (countBilingualWords(mergedRescue) > countBilingualWords(accumulated)) {
                accumulated = mergedRescue;
                longChunkWordCount = countBilingualWords(accumulated);
                const ru = rescueUsage as AiUsageReport | null;
                if (ru) {
                  hasExactUsage = true;
                  totalInTok += ru.inputTokens;
                  totalOutTok += ru.outputTokens;
                  totalTokSum += ru.totalTokens;
                }
                lastFinishReason = rescueFinish;
                setMessages((prev) =>
                  prev.map((m) => (m.id === streamId ? { ...m, annotatedJa: accumulated } : m)),
                );
              } else {
                break;
              }
            } catch {
              break;
            }
          }

          rawText = accumulated.trim();
          flushLongLiveSentences(rawText, true);
          finishLiveReadAloudStreamRef.current();
        } else {
          const obsDur = params.observationMeta?.durationSec ?? 0;
          const obsMaxTokens = params.observationMeta
            ? obsDur <= 60
              ? 1400
              : obsDur <= 180
                ? 2400
                : obsDur <= 420
                  ? 3600
                  : 4096
            : lengthPlan.reason === 'implicit_medium'
              ? isCallKind
                ? 950
                : 1600
              : undefined;
          const estNormalWords = params.observationMeta
            ? Math.max(180, Math.round(obsDur * 1.4))
            : isCallKind
              ? 55
              : 95;
          let normalFinishReason = 'stop' as 'stop' | 'length' | 'other';
          rawText = await callAiTutorModelStream(
            cfg,
            {
              systemPrompt,
              messages: historyTurns,
              audioBase64,
              audioMimeType,
              images: callImages.length > 0 ? callImages : undefined,
              maxTokensOverride: useSubtitleDeckMode ? 4096 : obsMaxTokens,
              timeoutMsOverride: 0,
              onVisionUnsupported: () => {
                const msg = 'El modelo actual no admite visión · respondiendo solo con voz/texto.';
                if (callScreenOnRef.current) showScreenNoticeRef.current(msg);
                else showCameraNoticeRef.current(msg);
              },
              interactionKind: params.kind,
            },
            {
              signal: streamAbort.signal,
              onModelResolved: (info) => {
                resolvedModelId = info.model;
                resolvedProvider = info.provider;
                setResolvedAutoModelId(info.model);
                setLiveGenStats((prev) =>
                  prev && prev.msgId === streamId ? { ...prev, modelId: info.model } : prev,
                );
              },
              onUsage: (u) => {
                reportedUsage = u;
              },
              onFinishReason: (r) => {
                normalFinishReason = r;
              },
              onToken: (_delta, fullText) => {
                if (streamAbort.signal.aborted) return;
                const estOutNow = estimateJapaneseMixTokens(fullText);
                const nowMs = performance.now();
                const wordsNow = countBilingualWords(fullText);
                const pctNow = Math.min(
                  96,
                  Math.max(4, Math.round((wordsNow / estNormalWords) * 90)),
                );
                setLiveGenStats((prev) =>
                  prev && prev.msgId === streamId
                    ? {
                        ...prev,
                        elapsedMs: Math.max(0, Math.round(nowMs - prev.startedAt)),
                        estOutputTokens: estOutNow,
                        firstTokenAt: prev.firstTokenAt ?? nowMs,
                      }
                    : prev,
                );
                setGenProgress({
                  msgId: streamId,
                  pct: pctNow,
                  currentWords: wordsNow,
                  targetWords: 0,
                  chunkIndex: 1,
                  elapsedMs: Math.max(0, Math.round(nowMs - turnStartedAt)),
                  isLongForm: false,
                });
                if (/^\s*SILENCIO\s*$/i.test(fullText)) return;
                const preview = extractStreamingPreview(fullText);
                const safeJa = sanitizeStreamingAnnotatedJa(preview.annotatedJa);
                if (!safeJa) return;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === streamId
                      ? {
                          ...m,
                          annotatedJa: safeJa,
                          translationEs: preview.translationEs || m.translationEs,
                        }
                      : m,
                  ),
                );
                flushCompleteSentences(
                  safeJa,
                  preview.translationEs || '',
                  preview.isJaComplete,
                  preview.isEsComplete,
                );
              },
            },
          );

          if (
            !streamAbort.signal.aborted &&
            !isStale() &&
            !/^\s*SILENCIO\s*[.。!]?\s*$/i.test(rawText.trim()) &&
            (normalFinishReason === 'length' ||
              (isAbruptEnding(rawText) && rawText.trim().length >= 80))
          ) {
            try {
              const rescuePrompt = buildRescueCloseTurn(
                userText || turnTextForModel,
                rawText,
                cfg.languageMode,
                100,
              );
              const rescueTail = await callAiTutorModelStream(
                cfg,
                {
                  systemPrompt: buildLongFormSystemPrompt(
                    systemPrompt,
                    cfg.languageMode,
                    Math.max(120, countBilingualWords(rawText) + 60),
                    isCallKind,
                  ),
                  messages: [{ role: 'user', text: rescuePrompt }],
                  maxTokensOverride: 360,
                  timeoutMsOverride: 0,
                  interactionKind: 'chat',
                },
                {
                  signal: streamAbort.signal,
                  onToken: (_delta, partialRescue) => {
                    if (streamAbort.signal.aborted) return;
                    const mergedLive = stitchLongChunk(
                      rawText,
                      sanitizeLongStreamingText(partialRescue),
                    );
                    if (mergedLive) {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === streamId ? { ...m, annotatedJa: mergedLive } : m,
                        ),
                      );
                    }
                  },
                },
              );
              const stitched = stitchLongChunk(rawText, rescueTail);
              if (countBilingualWords(stitched) > countBilingualWords(rawText)) {
                rawText = stitched;
              }
            } catch {
              // Mantener la respuesta ya generada
            }
          }
        }

        if ((streamAbort.signal.aborted && !userStoppedLongGenRef.current) || isStale()) return;
        if (!isLongForm && params.audioBlob && /^\s*SILENCIO\s*[.。!]?\s*$/i.test(rawText.trim())) {
          messagesRef.current = currentMessages;
          setMessages(currentMessages);
          if (isCallKind) {
            flashCallNoticeRef.current('Sonido sin palabras ignorado · escuchando…');
            if (callActiveRef.current) {
              setCallPhaseRef.current(
                callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
              );
            }
          }
          return;
        }

        const parsed = useSubtitleDeckMode
          ? {
              replyAnnotatedJa: rawText || '',
              translationEs: undefined,
              feedbackEs: undefined,
              heardJa: undefined,
              pronunciationScore: undefined,
              pronunciationFeedbackEs: undefined,
            }
          : isLongForm
            ? {
                replyAnnotatedJa: rawText || 'Respuesta detenida antes de generar texto.',
                translationEs: undefined,
                feedbackEs: undefined,
                heardJa: undefined,
                pronunciationScore: undefined,
                pronunciationFeedbackEs: undefined,
              }
            : parseAiTutorReply(rawText);

        if (
          cfg.languageMode === 'es_only' &&
          !useSubtitleDeckMode &&
          !isLongForm &&
          !streamAbort.signal.aborted &&
          !isStale()
        ) {
          const userAskedJapanese =
            /\b(c[oó]mo\s+se\s+dice|en\s+japon[eé]s|escribe\s+en\s+japon[eé]s|dilo\s+en\s+japon[eé]s|traduce\s+al\s+japon[eé]s)\b/i.test(
              userText,
            );
          const replyPlainChk = annotatedToPlainKanji(parsed.replyAnnotatedJa);
          const jaOutN = (replyPlainChk.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
          const latOutN = (replyPlainChk.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
          if (!userAskedJapanese && jaOutN >= 4 && latOutN < 6) {
            try {
              const rewriteRaw = await callAiTutorModel(cfg, {
                systemPrompt:
                  'Responde ÚNICAMENTE en español natural y claro. PROHIBIDO escribir caracteres japoneses.',
                messages: [
                  {
                    role: 'user',
                    text: `El usuario dijo: "${userText || 'Hola'}".\nResponde o traduce esta respuesta al español natural en 1–2 frases cortas (sin japonés): "${replyPlainChk}"`,
                  },
                ],
                maxTokensOverride: 160,
                thinkingLevelOverride: 'low',
                temperatureOverride: 0.3,
                timeoutMsOverride: 0,
                interactionKind: 'chat',
              });
              const cleanRewrite = rewriteRaw
                .replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '')
                .replace(/^\s*(?:RESP|ES|JA)\s*:\s*/i, '')
                .replace(/^["'«»]+|["'«»]+$/g, '')
                .trim();
              const rwLatN = (cleanRewrite.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
              if (rwLatN >= 4) {
                parsed.replyAnnotatedJa = cleanRewrite;
                setMessages((prev) =>
                  prev.map((m) => (m.id === streamId ? { ...m, annotatedJa: cleanRewrite } : m)),
                );
              }
            } catch {
              // Conservar respuesta original si falla la reescritura
            }
          }
        }
        const { matchedCards, newlyDiscoveredIds } = scanDeckWordsInText(
          parsed.replyAnnotatedJa,
          sourceCards,
          activeProfile?.srsMap ?? {},
        );
        if (newlyDiscoveredIds.length > 0 && aiConfigRef.current.autoTeachUnknown) {
          await onDiscoverCards(newlyDiscoveredIds);
        }

        const durationMs = Math.max(1, Math.round(performance.now() - turnStartedAt));
        const usageNow = reportedUsage as AiUsageReport | null;
        const inpTok = isLongForm ? totalInTok : (usageNow?.inputTokens ?? estInputWithMedia);
        const outTok = isLongForm
          ? totalOutTok
          : (usageNow?.outputTokens ?? estimateJapaneseMixTokens(rawText));
        const totTok = isLongForm ? totalTokSum : (usageNow?.totalTokens ?? inpTok + outTok);
        const provCost = isLongForm
          ? hasAnyProviderCost
            ? totalProviderCost
            : undefined
          : usageNow?.providerCostUsd;
        const finalWordCount = isLongForm
          ? longChunkWordCount || countBilingualWords(parsed.replyAnnotatedJa)
          : countBilingualWords(parsed.replyAnnotatedJa);
        const turnMetrics: AiTurnMetrics = {
          inputTokens: inpTok,
          outputTokens: outTok,
          totalTokens: totTok,
          durationMs,
          costUsd: computeAiTurnCostUsd(modelQuotaRef.current, inpTok, outTok, provCost),
          isLocal: modelQuotaRef.current.isLocal,
          isEstimated: isLongForm ? !hasExactUsage : !usageNow,
          modelId: resolvedModelId,
          provider: resolvedProvider,
        };

        const finalItem: AiChatMessageRecord = {
          id: streamId,
          role: 'assistant',
          annotatedJa: parsed.replyAnnotatedJa,
          translationEs: parsed.translationEs,
          feedbackEs: parsed.feedbackEs,
          heardJa: parsed.heardJa || sttTranscript || undefined,
          pronunciationScore: parsed.pronunciationScore,
          pronunciationFeedbackEs: parsed.pronunciationFeedbackEs,
          matchedCardIds: matchedCards.map((c) => c.id),
          newlyDiscoveredIds,
          isDemo: false,
          metrics: turnMetrics,
          webSources: webSources.length > 0 ? webSources : undefined,
          webSearchQuery: activeWebQuery || undefined,
          wordCount: finalWordCount,
          targetWordCount: isLongForm ? targetWords : undefined,
          researchTrace,
        };

        if (!isLongForm && !useSubtitleDeckMode) {
          flushCompleteSentences(parsed.replyAnnotatedJa, parsed.translationEs || '', true, true);
        }

        const finalMessages = [...updatedMessages, finalItem];
        messagesRef.current = finalMessages;
        setMessages(finalMessages);
        void persistMessagesToSession(finalMessages);
        if (isCallKind) {
          if (
            !speechDrainingRef.current &&
            speechQueueRef.current.length === 0 &&
            !readAloudSessionRef.current &&
            callActiveRef.current
          ) {
            setCallPhaseRef.current(
              callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
            );
          }
        }
      } catch (err) {
        if (isStale()) return;
        const msg = err instanceof Error ? err.message : 'Error al comunicar con la IA.';
        setErrorMsg(msg);
        if (messagesRef.current.some((m) => m.role === 'assistant' && !m.annotatedJa)) {
          const cleaned = messagesRef.current.filter(
            (m) => !(m.role === 'assistant' && !m.annotatedJa),
          );
          messagesRef.current = cleaned;
          setMessages(cleaned);
        }
        if (params.kind === 'call') {
          if (callActiveRef.current) {
            setCallPhaseRef.current(
              callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
            );
          }
        }
      } finally {
        if (myTurnId === activeTurnSeqRef.current) {
          activeStreamAbortRef.current = null;
          setStreamingMsgId(null);
          setLiveGenStats(null);
          setGenProgress(null);
          setWebSearchingQuery(null);
          setResearchProgress(null);
          skipResearchToAnswerRef.current = false;
          userStoppedLongGenRef.current = false;
          finishLiveReadAloudStreamRef.current();
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [
      abortSubtitleRefinerRef,
      activeProfile?.srsMap,
      aiConfigRef,
      allVocabCardsForSub,
      appendLiveReadAloudSentenceRef,
      applyStructuredAssistantReply,
      busyRef,
      callActiveRef,
      callCameraOnRef,
      callMicLiveRef,
      callMicMutedRef,
      callPinnedRef,
      callScreenOnRef,
      callScreenSubsOnRef,
      cancelScreenObservationRef,
      captureCameraFrameRef,
      captureScreenFrameRef,
      chatPinnedRef,
      closePopovers,
      deckContext,
      enqueueSpeechSentence,
      finishLiveReadAloudStreamRef,
      finishScreenObservationRef,
      flashCallNoticeRef,
      getFrozenSystemPrompt,
      messagesRef,
      modelQuotaRef,
      onDiscoverCards,
      persistMessagesToSession,
      readAloudSessionRef,
      resetStreamingAndVoice,
      screenObsActiveRef,
      screenObsElapsedSecRef,
      screenSubCurrentRef,
      screenSubHistoryRef,
      setCallPhaseRef,
      setChatUnpinned,
      setMessages,
      showCameraNoticeRef,
      showScreenNoticeRef,
      sourceCards,
      speakTutorText,
      speechDrainingRef,
      speechQueueRef,
      speechSessionSeqRef,
      startLiveTtsRef,
      startScreenObservationRef,
      sttDeckWordsJa,
      subtitleSessionsRef,
    ],
  );

  return {
    busy,
    busyRef,
    streamingMsgId,
    errorMsg,
    setErrorMsg,
    webSearchingQuery,
    researchProgress,
    skipResearchToAnswerRef,
    genProgress,
    liveGenStats,
    resolvedAutoModelId,
    setResolvedAutoModelId,
    speechQueueRef,
    speechDrainingRef,
    speechSessionSeqRef,
    resetStreamingAndVoice,
    stopGenerationGracefully,
    speakTutorText,
    getFrozenSystemPrompt,
    sendTurn,
  };
}
