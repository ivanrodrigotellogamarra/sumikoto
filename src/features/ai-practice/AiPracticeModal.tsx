import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_PROVIDER_PRESETS,
  configureLocalStt,
  detectProviderFromApiKey,
  discoverLocalProviders,
  estimateJapaneseMixTokens,
  fetchLiveModelQuota,
  fetchProviderModels,
  fetchProviderModelsDetailed,
  formatDurationSec,
  formatShortModelDesc,
  formatSttEngineBadge,
  formatTokenCount,
  formatUsdCost,
  getCatalogModelQuota,
  getProviderApiKey,
  getSttModelMeta,
  isAiConfigReady,
  loadCachedDynamicGlosses,
  lookupJapaneseWordsBatch,
  lookupSingleJapaneseWordWithAi,
  probeCustomOpenAiEndpoint,
  probeLocalAiHealth,
  saveCachedDynamicGlosses,
  smartDetectApiKey,
  testAiConnection,
  warmupLocalStt,
  type LocalAiDiscovery,
} from '../../core/aiProviders';
import { buildDeckLearningContext, getAnnotatedDisplayText } from '../../core/aiTutor';
import { soundEngine, type TtsLang } from '../../core/audio';
import {
  buildCombinedRollingSubtitleSegments,
  buildProgressiveSubtitleSegments,
  buildWordGlossDictionary,
  collectUnresolvedJapaneseWords,
  segmentAnnotatedJapanese,
  type DynamicWordGloss,
  type GlossedTextSegment,
} from '../../core/japaneseWordGloss';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_SEAL,
  loadAiConfig,
  loadAiSessions,
  loadGrammarProgress,
  saveAiConfig,
  saveAiSessions,
} from '../../core/storage';
import {
  collectKnownVocabularyKeys,
  parseGeneratedDeckFromAiText,
  type ParsedSubtitleDeckResult,
} from '../../core/subtitleDeckGenerator';
import { SubtitleHistoryModal } from '../../components/modals/SubtitleHistoryModal';
import { HankoSeal } from '../../components/HankoSeal';
import { GRAMMAR_POINTS } from '../../data/grammarGuide';
import type {
  AiChatMessageRecord,
  AiChatSession,
  AiConfig,
  AiLanguageMode,
  AiModelQuotaInfo,
  AiProviderId,
  AiSttQuality,
  AiTurnMetrics,
  AppOptions,
  CustomAiProviderEntry,
  CustomDeck,
  PracticeCard,
  Profile,
} from '../../types/app';
import { AiChatHero } from './AiChatHero';
import { IconStop, IconWifi } from './AiIcons';
import { AiLiveCallView } from './AiLiveCallView';
import { AiMessageBubble } from './AiMessageBubble';
import { AiModelSelector, AiPillComposer } from './AiPillComposer';
import {
  extractPortFromUrl,
  shortModelLabel,
  trackFromProvider,
  type AiSubTab,
  type SetupTrack,
} from './aiPracticeUtils';
import { AiSetupWizard } from './AiSetupWizard';
import { AiSidebar } from './AiSidebar';
import { useAiChatStream } from './useAiChatStream';
import { useLiveSubtitles } from './useLiveSubtitles';
import { useLiveVoiceCall, type CallPhase, type SendTurnPayload } from './useLiveVoiceCall';
import { useReadAloud } from './useReadAloud';
import { useScreenCameraCapture } from './useScreenCameraCapture';

export interface AiPracticeModalProps {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  onChangeDeckId: (deckId: string) => void;
  onUpdateOptions?: (next: AppOptions) => void;
  onDiscoverCards: (wordIds: string[]) => Promise<void>;
  onPracticeWordIds: (wordIds: string[]) => void;
  onSaveCustomDeck?: (deck: CustomDeck) => Promise<void>;
  onPracticeCustomDeck?: (deckId: string) => Promise<void>;
  onClose: () => void;
}

export const AiPracticeModal: React.FC<AiPracticeModalProps> = ({
  activeProfile,
  builtinCards,
  customDecks,
  activeDeckId,
  options,
  onChangeDeckId,
  onUpdateOptions,
  onDiscoverCards,
  onSaveCustomDeck,
  onPracticeCustomDeck,
  onClose,
}) => {
  const [subTab, setSubTab] = useState<AiSubTab>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [aiConfig, setAiConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [aiConfigLoaded, setAiConfigLoaded] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [draftConfig, setDraftConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [detectedProvider, setDetectedProvider] = useState<AiProviderId | null>(null);
  const [localServers, setLocalServers] = useState<LocalAiDiscovery[]>([]);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [setupTrack, setSetupTrack] = useState<SetupTrack>('gemini');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [detectingKey, setDetectingKey] = useState(false);
  const [refreshingProviderId, setRefreshingProviderId] = useState<AiProviderId | null>(null);
  const [promptCustomUrl, setPromptCustomUrl] = useState(false);
  const [connStatus, setConnStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [localReachable, setLocalReachable] = useState<
    'unknown' | 'checking' | 'online' | 'offline'
  >('unknown');
  const [studiedGrammarIds, setStudiedGrammarIds] = useState<string[]>([]);

  // Popovers del compositor píldora ([+] y [Modelo ▾])
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusSubmenuOpen, setPlusSubmenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [thinkingSubmenuOpen, setThinkingSubmenuOpen] = useState(false);
  const [thinkingFlipLeft, setThinkingFlipLeft] = useState(false);

  // Sesiones guardadas por perfil
  const [sessions, setSessions] = useState<AiChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessageRecord[]>([]);

  const [inputText, setInputText] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [chatUnpinned, setChatUnpinned] = useState(false);
  const [subHistoryOpen, setSubHistoryOpen] = useState(false);
  const [sttLoadingLabel, setSttLoadingLabel] = useState('');
  const [hoveredWordTip, setHoveredWordTip] = useState<{
    surface?: string;
    reading?: string;
    meaningEs?: string;
    hasKanji: boolean;
    isParticle?: boolean;
    isGrammar?: boolean;
    isLoading?: boolean;
    x: number;
    y: number;
    flipBelow: boolean;
  } | null>(null);
  const [dynamicGlossMap, setDynamicGlossMap] = useState<Record<string, DynamicWordGloss>>(() =>
    loadCachedDynamicGlosses(),
  );
  const [modelQuota, setModelQuota] = useState<AiModelQuotaInfo>(() =>
    getCatalogModelQuota(DEFAULT_AI_CONFIG.provider, DEFAULT_AI_CONFIG.model),
  );

  // Refs compartidos para romper ciclos entre hooks sin recrear closures
  const aiConfigRef = useRef(aiConfig);
  const modelQuotaRef = useRef<AiModelQuotaInfo>(modelQuota);
  const dynamicGlossMapRef = useRef<Record<string, DynamicWordGloss>>(dynamicGlossMap);
  const triedDynamicWordsRef = useRef<Set<string>>(new Set());
  const parsedDeckCacheRef = useRef<Map<string, ParsedSubtitleDeckResult | null>>(new Map());
  const activeSessionIdRef = useRef<string | null>(null);
  const messagesRef = useRef<AiChatMessageRecord[]>([]);
  const editingMsgIdRef = useRef<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const sessionPromptRef = useRef<{ sig: string; prompt: string } | null>(null);
  const lastSttConfigSigRef = useRef('');
  const lastSttQualityRef = useRef<AiSttQuality>('auto');
  const lastSttCustomPathRef = useRef('');

  const chatFeedRef = useRef<HTMLDivElement | null>(null);
  const callFeedRef = useRef<HTMLDivElement | null>(null);
  const chatPinnedRef = useRef(true);
  const chatLastScrollTopRef = useRef(0);
  const chatProgrammaticScrollRef = useRef(false);
  const callPinnedRef = useRef(true);
  const callLastScrollTopRef = useRef(0);
  const callProgrammaticScrollRef = useRef(false);
  const callInputRef = useRef<HTMLInputElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const plusWrapRef = useRef<HTMLDivElement | null>(null);
  const modelWrapRef = useRef<HTMLDivElement | null>(null);
  const thinkingAnchorRef = useRef<HTMLDivElement | null>(null);

  // Refs puente entre hooks
  const busyRef = useRef(false);
  const callCameraOnRef = useRef(false);
  const callScreenOnRef = useRef(false);
  const callScreenSubsOnRef = useRef(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const recentScreenSubEntriesRef = useRef<Array<{ text: string; at: number }>>([]);
  const screenSubAiCooldownUntilRef = useRef(0);
  const screenSubHistoryRef = useRef<string[]>([]);
  const screenSubCurrentRef = useRef<{ text: string; isFinal: boolean } | null>(null);
  const subtitleSessionsRef = useRef<import('../../types/app').SubtitleHistorySession[]>([]);
  const screenObsActiveRef = useRef(false);
  const screenObsElapsedSecRef = useRef(0);
  const finishScreenObservationRef = useRef<((stopUserText?: string) => Promise<void>) | null>(
    null,
  );
  const stopCameraResourcesRef = useRef<() => void>(() => {});
  const stopScreenShareResourcesRef = useRef<() => void>(() => {});
  const stopScreenAudioCaptureRef = useRef<() => void>(() => {});
  const startScreenAudioCaptureRef = useRef<(stream: MediaStream) => void>(() => {});
  const resetSubtitlesOnScreenStopRef = useRef<() => void>(() => {});
  const abortSubtitleRefinerRef = useRef<() => void>(() => {});
  const cancelScreenObservationRef = useRef<() => void>(() => {});
  const startScreenObservationRef = useRef<
    (durationSec: number | null, goalText: string) => boolean
  >(() => false);
  const captureScreenFrameRef = useRef<() => Promise<{ base64: string; mimeType: string } | null>>(
    async () => null,
  );
  const captureCameraFrameRef = useRef<() => Promise<{ base64: string; mimeType: string } | null>>(
    async () => null,
  );
  const showScreenNoticeRef = useRef<(msg: string) => void>(() => {});
  const showCameraNoticeRef = useRef<(msg: string) => void>(() => {});
  const resetStreamingAndVoiceRef = useRef<() => void>(() => {});
  const sendTurnRef = useRef<((params: SendTurnPayload) => Promise<void>) | null>(null);
  const sendFullTurnRef = useRef<
    ((params: import('./useAiChatStream').SendTurnParams) => Promise<void>) | null
  >(null);
  const bumpSttStreamGenRef = useRef<() => void>(() => {});
  const flashCallNoticeRef = useRef<(msg: string, ms?: number) => void>(() => {});
  const setCallPhaseRef = useRef<React.Dispatch<React.SetStateAction<CallPhase>>>(() => {});
  const speechSessionSeqRef = useRef(0);
  const speechQueueRef = useRef<
    {
      text: string;
      lang: 'auto' | TtsLang;
      defaultLang: TtsLang;
      urlPromise: Promise<string | null>;
    }[]
  >([]);
  const speechDrainingRef = useRef(false);
  const readAloudSessionRef = useRef<unknown>(null);
  const startLiveTtsRef = useRef<((msgId: string, langMode: AiLanguageMode) => void) | null>(null);
  const stopReadAloudRef = useRef<() => void>(() => {});
  const appendLiveReadAloudSentenceRef = useRef<(text: string, langMode: AiLanguageMode) => void>(
    () => {},
  );
  const finishLiveReadAloudStreamRef = useRef<() => void>(() => {});

  useEffect(() => {
    aiConfigRef.current = aiConfig;
  }, [aiConfig]);
  useEffect(() => {
    modelQuotaRef.current = modelQuota;
  }, [modelQuota]);
  useEffect(() => {
    dynamicGlossMapRef.current = dynamicGlossMap;
  }, [dynamicGlossMap]);
  useEffect(() => {
    editingMsgIdRef.current = editingMsgId;
  }, [editingMsgId]);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const closePopovers = useCallback(() => {
    setPlusMenuOpen(false);
    setPlusSubmenuOpen(false);
    setModelMenuOpen(false);
    setThinkingSubmenuOpen(false);
  }, []);

  const openThinkingSubmenu = useCallback(() => {
    const rect = thinkingAnchorRef.current?.getBoundingClientRect();
    setThinkingFlipLeft(rect ? rect.right + 228 > window.innerWidth - 12 : false);
    setThinkingSubmenuOpen(true);
  }, []);

  const updateAiPrefs = useCallback(async (patch: Partial<AiConfig>) => {
    const next = { ...aiConfigRef.current, ...patch };
    aiConfigRef.current = next;
    setAiConfig(next);
    setDraftConfig(next);
    await saveAiConfig(next);
  }, []);

  const activeCustomDeck = useMemo(
    () =>
      activeDeckId !== 'builtin' ? (customDecks.find((d) => d.id === activeDeckId) ?? null) : null,
    [activeDeckId, customDecks],
  );
  const sourceCards = useMemo(
    () => (activeCustomDeck ? activeCustomDeck.cards : builtinCards),
    [activeCustomDeck, builtinCards],
  );
  const allVocabCardsForSub = useMemo(() => {
    if (!activeCustomDeck) return builtinCards;
    return [...sourceCards, ...builtinCards];
  }, [activeCustomDeck, builtinCards, sourceCards]);
  const wordGlossDict = useMemo(
    () => buildWordGlossDictionary(sourceCards, builtinCards, dynamicGlossMap),
    [sourceCards, builtinCards, dynamicGlossMap],
  );
  const activeDeckName = activeCustomDeck?.name ?? 'Mazo integrado';
  const deckContext = useMemo(
    () => buildDeckLearningContext(sourceCards, activeProfile?.srsMap ?? {}, 5),
    [activeProfile?.srsMap, sourceCards],
  );
  const sttDeckWordsJa = useMemo(() => {
    const ordered = [
      ...deckContext.trouble,
      ...deckContext.learning,
      ...deckContext.nextUnknown,
      ...deckContext.mastered,
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const card of ordered) {
      const w = (card.kanji || card.kana || '').trim();
      if (!w || w.length > 16 || seen.has(w)) continue;
      seen.add(w);
      out.push(w);
      if (out.length >= 40) break;
    }
    return out;
  }, [deckContext]);
  const studiedGrammarTitles = useMemo(() => {
    const set = new Set(studiedGrammarIds);
    const pool = [...(activeCustomDeck?.grammarPoints ?? []), ...GRAMMAR_POINTS];
    return pool.filter((g) => set.has(g.id)).map((g) => `${g.badge} ${g.title}`);
  }, [activeCustomDeck?.grammarPoints, studiedGrammarIds]);
  const aiReady = useMemo(() => isAiConfigReady(aiConfig), [aiConfig]);
  const isLocalActiveProvider = useMemo(() => {
    const preset = AI_PROVIDER_PRESETS[aiConfig.provider];
    if (preset?.isLocal) return true;
    try {
      const host = new URL(aiConfig.baseUrl).hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost' || host === '::1';
    } catch {
      return false;
    }
  }, [aiConfig.baseUrl, aiConfig.provider]);

  const persistMessagesToSession = useCallback(
    async (nextMessages: AiChatMessageRecord[], titleHint?: string) => {
      const hasReal = nextMessages.some((m) => !m.isDemo);
      if (!hasReal || nextMessages.length === 0) return;

      let sessionId = activeSessionIdRef.current;
      if (!sessionId) {
        sessionId = `ai_s_${Date.now().toString(36)}`;
        activeSessionIdRef.current = sessionId;
        setActiveSessionId(sessionId);
      }

      const firstUser = nextMessages.find((m) => m.role === 'user');
      const fallbackTitle = (titleHint || firstUser?.annotatedJa || 'Práctica en japonés')
        .replace(/\{([^|{}]+)\|[^|{}]+\}/g, '$1')
        .trim()
        .slice(0, 28);

      setSessions((prev) => {
        const updated: AiChatSession = {
          id: sessionId,
          title: fallbackTitle || 'Práctica en japonés',
          deckId: activeDeckId,
          updatedAt: new Date().toISOString(),
          messages: nextMessages,
        };
        const rest = prev.filter((s) => s.id !== sessionId);
        const nextList = [updated, ...rest].slice(0, 25);
        void saveAiSessions(nextList, activeProfile?.id);
        return nextList;
      });
    },
    [activeDeckId, activeProfile?.id],
  );

  // Hook de llamada de voz en vivo + dictado en chat
  const [streamErrorMsg, setStreamErrorMsg] = useState('');
  const liveCall = useLiveVoiceCall({
    aiReady,
    inputText,
    setInputText,
    setErrorMsg: setStreamErrorMsg,
    setSubTab,
    setEditingMsgId,
    setEditingText,
    closePopovers,
    updateAiPrefs,
    sttDeckWordsJa,
    aiConfigRef,
    busyRef,
    editingMsgIdRef,
    callCameraOnRef,
    callScreenOnRef,
    callScreenSubsOnRef,
    screenStreamRef,
    recentScreenSubEntriesRef,
    chatInputRef,
    stopCameraResourcesRef,
    stopScreenShareResourcesRef,
    resetStreamingAndVoiceRef,
    sendTurnRef,
  });
  bumpSttStreamGenRef.current = liveCall.bumpSttStreamGen;
  flashCallNoticeRef.current = liveCall.flashCallNotice;
  setCallPhaseRef.current = liveCall.setCallPhase;

  const stopScreenAudioCaptureStable = useCallback(() => {
    stopScreenAudioCaptureRef.current();
  }, []);
  const startScreenAudioCaptureStable = useCallback((stream: MediaStream) => {
    startScreenAudioCaptureRef.current(stream);
  }, []);
  const resetSubtitlesOnScreenStopStable = useCallback(() => {
    resetSubtitlesOnScreenStopRef.current();
  }, []);
  const handleSendObservationTurn = useCallback(
    async (req: import('./useScreenCameraCapture').ObservationAnalysisRequest) => {
      await sendFullTurnRef.current?.(req);
    },
    [],
  );

  // Hook de cámara, pantalla compartida y observación continua
  const media = useScreenCameraCapture({
    subTab,
    hasAnyCallMessages: messages.length > 0,
    callPhase: liveCall.callPhase,
    aiConfigRef,
    modelQuotaRef,
    callActiveRef: liveCall.callActiveRef,
    callMicLiveRef: liveCall.callMicLiveRef,
    localSttFallbackRef: liveCall.localSttFallbackRef,
    sessionPromptRef,
    callScreenSubsOnRef,
    stopSystemEchoRefCapture: liveCall.stopSystemEchoRefCapture,
    startSystemEchoRefCapture: liveCall.startSystemEchoRefCapture,
    stopScreenAudioCapture: stopScreenAudioCaptureStable,
    startScreenAudioCapture: startScreenAudioCaptureStable,
    resetSubtitlesOnScreenStop: resetSubtitlesOnScreenStopStable,
    flashCallNotice: liveCall.flashCallNotice,
    onCallPhaseChange: liveCall.setCallPhase,
    onSendObservationTurn: handleSendObservationTurn,
  });
  callCameraOnRef.current = media.callCameraOnRef.current;
  callScreenOnRef.current = media.callScreenOnRef.current;
  screenStreamRef.current = media.screenStreamRef.current;
  screenObsActiveRef.current = media.screenObsActiveRef.current;
  screenObsElapsedSecRef.current = media.screenObsElapsedSec;
  finishScreenObservationRef.current = media.finishScreenObservationRef.current;
  stopCameraResourcesRef.current = media.stopCameraResources;
  stopScreenShareResourcesRef.current = media.stopScreenShareResources;
  cancelScreenObservationRef.current = media.cancelScreenObservation;
  startScreenObservationRef.current = media.startScreenObservation;
  captureScreenFrameRef.current = media.captureScreenFrame;
  captureCameraFrameRef.current = media.captureCameraFrame;
  showScreenNoticeRef.current = media.showScreenNotice;
  showCameraNoticeRef.current = media.showCameraNotice;

  // Hook de subtítulos en vivo + historial + overlay + refinador visual
  const subs = useLiveSubtitles({
    activeProfileId: activeProfile?.id,
    subTab,
    visualTheme: options.visualTheme,
    wordGlossDict,
    aiReady,
    aiConfigRef,
    busyRef,
    callActiveRef: liveCall.callActiveRef,
    callMicLiveRef: liveCall.callMicLiveRef,
    localSttFallbackRef: liveCall.localSttFallbackRef,
    callPhaseRef: liveCall.callPhaseRef,
    callScreenOn: media.callScreenOn,
    callScreenOnRef: media.callScreenOnRef,
    callScreenSourcesRef: media.callScreenSourcesRef,
    callScreenSourceIdRef: media.callScreenSourceIdRef,
    screenStreamRef: media.screenStreamRef,
    screenVideoRef: media.screenVideoRef,
    screenCanvasRef: media.screenCanvasRef,
    screenLumaCanvasRef: media.screenLumaCanvasRef,
    showScreenNotice: media.showScreenNotice,
    stopSystemEchoRefCapture: liveCall.stopSystemEchoRefCapture,
    startSystemEchoRefCapture: liveCall.startSystemEchoRefCapture,
  });
  callScreenSubsOnRef.current = subs.callScreenSubsOnRef.current;
  recentScreenSubEntriesRef.current = subs.recentScreenSubEntriesRef.current;
  screenSubAiCooldownUntilRef.current = subs.screenSubAiCooldownUntilRef.current;
  screenSubHistoryRef.current = subs.screenSubHistoryRef.current;
  screenSubCurrentRef.current = subs.screenSubCurrentRef.current;
  subtitleSessionsRef.current = subs.subtitleSessionsRef.current;
  stopScreenAudioCaptureRef.current = subs.stopScreenAudioCapture;
  startScreenAudioCaptureRef.current = subs.startScreenAudioCapture;
  resetSubtitlesOnScreenStopRef.current = subs.resetSubtitlesOnScreenStop;
  abortSubtitleRefinerRef.current = subs.abortSubtitleRefiner;

  // Hook de streaming de chat/llamada y cola de voz
  const chatStream = useAiChatStream({
    aiConfig,
    aiConfigRef,
    aiReady,
    subTab,
    muted: options.muted,
    voiceVolume: options.voiceVolume,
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
    callActiveRef: liveCall.callActiveRef,
    callMicLiveRef: liveCall.callMicLiveRef,
    callMicMutedRef: liveCall.callMicMutedRef,
    callCameraOnRef: media.callCameraOnRef,
    callScreenOnRef: media.callScreenOnRef,
    callScreenSubsOnRef: subs.callScreenSubsOnRef,
    echoCooldownUntilRef: liveCall.echoCooldownUntilRef,
    screenSubAiCooldownUntilRef: subs.screenSubAiCooldownUntilRef,
    screenSubHistoryRef: subs.screenSubHistoryRef,
    screenSubCurrentRef: subs.screenSubCurrentRef,
    subtitleSessionsRef: subs.subtitleSessionsRef,
    screenObsActiveRef: media.screenObsActiveRef,
    screenObsElapsedSecRef,
    finishScreenObservationRef: media.finishScreenObservationRef,
    readAloudSessionRef,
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
  });
  busyRef.current = chatStream.busyRef.current;
  speechSessionSeqRef.current = chatStream.speechSessionSeqRef.current;
  speechQueueRef.current = chatStream.speechQueueRef.current;
  speechDrainingRef.current = chatStream.speechDrainingRef.current;
  resetStreamingAndVoiceRef.current = chatStream.resetStreamingAndVoice;
  sendFullTurnRef.current = chatStream.sendTurn;
  sendTurnRef.current = (payload) => chatStream.sendTurn(payload);

  // Sincronizar errores emitidos por useLiveVoiceCall hacia useAiChatStream
  useEffect(() => {
    if (streamErrorMsg) {
      chatStream.setErrorMsg(streamErrorMsg);
      setStreamErrorMsg('');
    }
  }, [chatStream, streamErrorMsg]);

  // Hook de lectura en voz alta con scrub y velocidad
  const readAloud = useReadAloud({
    aiConfigRef,
    muted: options.muted,
    voiceVolume: options.voiceVolume,
    callActiveRef: liveCall.callActiveRef,
    callMicLiveRef: liveCall.callMicLiveRef,
    callMicMutedRef: liveCall.callMicMutedRef,
    busyRef: chatStream.busyRef,
    speechSessionSeqRef: chatStream.speechSessionSeqRef,
    speechQueueRef: chatStream.speechQueueRef,
    speechDrainingRef: chatStream.speechDrainingRef,
    onCallPhaseChange: liveCall.setCallPhase,
  });
  readAloudSessionRef.current = readAloud.readAloudSessionRef.current;
  startLiveTtsRef.current = readAloud.startLiveStreamingReadAloud;
  stopReadAloudRef.current = readAloud.stopReadAloud;
  appendLiveReadAloudSentenceRef.current = readAloud.appendLiveReadAloudSentence;
  finishLiveReadAloudStreamRef.current = readAloud.finishLiveReadAloudStream;

  // Consultar ventana de contexto real al cambiar proveedor/modelo
  useEffect(() => {
    if (!aiConfigLoaded) return;
    const baseQuota = getCatalogModelQuota(aiConfig.provider, aiConfig.model);
    setModelQuota(baseQuota);
    modelQuotaRef.current = baseQuota;
    let cancelled = false;
    void fetchLiveModelQuota(aiConfig).then((live) => {
      if (!cancelled) {
        setModelQuota(live);
        modelQuotaRef.current = live;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [aiConfig, aiConfigLoaded]);

  useEffect(() => {
    void warmupLocalStt();
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadAiConfig(),
      loadGrammarProgress(activeProfile?.id),
      loadAiSessions(activeProfile?.id),
    ])
      .then(([cfg, gram, loadedSessions]) => {
        if (cancelled) return;
        aiConfigRef.current = cfg;
        setAiConfig(cfg);
        setDraftConfig({ ...cfg });
        lastSttQualityRef.current = cfg.sttQuality;
        lastSttCustomPathRef.current = cfg.customSttModelPath || '';
        setAiConfigLoaded(true);
        setStudiedGrammarIds(gram.studiedIds);
        setSessions(loadedSessions);
        if (loadedSessions.length > 0) {
          activeSessionIdRef.current = loadedSessions[0].id;
          messagesRef.current = loadedSessions[0].messages;
          setActiveSessionId(loadedSessions[0].id);
          setMessages(loadedSessions[0].messages);
        } else {
          activeSessionIdRef.current = null;
          messagesRef.current = [];
          setActiveSessionId(null);
          setMessages([]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeProfile?.id]);

  // Cierre de popovers al hacer clic fuera
  useEffect(() => {
    if (!plusMenuOpen && !modelMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (plusMenuOpen && plusWrapRef.current && !plusWrapRef.current.contains(target)) {
        setPlusMenuOpen(false);
        setPlusSubmenuOpen(false);
      }
      if (modelMenuOpen && modelWrapRef.current && !modelWrapRef.current.contains(target)) {
        setModelMenuOpen(false);
        setThinkingSubmenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [modelMenuOpen, plusMenuOpen]);

  const scrollFeedToBottom = useCallback(
    (
      el: HTMLDivElement | null,
      lastTopRef: React.MutableRefObject<number>,
      progRef: React.MutableRefObject<boolean>,
    ) => {
      if (!el) return;
      progRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastTopRef.current = el.scrollTop;
      window.requestAnimationFrame(() => {
        progRef.current = false;
      });
    },
    [],
  );

  const handleFeedScroll = useCallback(
    (
      el: HTMLDivElement,
      pinnedRef: React.MutableRefObject<boolean>,
      lastTopRef: React.MutableRefObject<number>,
      progRef: React.MutableRefObject<boolean>,
      setUnpinned?: (unpinned: boolean) => void,
    ) => {
      setHoveredWordTip(null);
      if (progRef.current) {
        lastTopRef.current = el.scrollTop;
        return;
      }
      const distBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (el.scrollTop < lastTopRef.current - 3 && distBottom > 48) {
        pinnedRef.current = false;
        setUnpinned?.(true);
      } else if (distBottom <= 44) {
        pinnedRef.current = true;
        setUnpinned?.(false);
      }
      lastTopRef.current = el.scrollTop;
    },
    [],
  );

  useEffect(() => {
    if (subTab !== 'chat' || !chatPinnedRef.current) return;
    scrollFeedToBottom(chatFeedRef.current, chatLastScrollTopRef, chatProgrammaticScrollRef);
  }, [
    messages,
    chatStream.genProgress?.currentWords,
    chatStream.researchProgress?.stageLabel,
    chatStream.busy,
    subTab,
    scrollFeedToBottom,
  ]);

  useEffect(() => {
    if (subTab !== 'call' || !callPinnedRef.current) return;
    scrollFeedToBottom(callFeedRef.current, callLastScrollTopRef, callProgrammaticScrollRef);
  }, [
    subTab,
    messages,
    liveCall.liveHeardPreview,
    liveCall.callPhase,
    chatStream.busy,
    scrollFeedToBottom,
  ]);

  useEffect(() => {
    setHoveredWordTip(null);
  }, [subTab, activeSessionId, messages.length]);

  const resolveUnresolvedWords = useCallback(async (words: string[], allowOfflineAi = false) => {
    const pending = Array.from(
      new Set(
        words
          .map((w) => w.trim())
          .filter(
            (w) => w && !dynamicGlossMapRef.current[w] && !triedDynamicWordsRef.current.has(w),
          ),
      ),
    ).slice(0, 16);
    if (pending.length === 0) return;

    const cfgNow = aiConfigRef.current;
    const isOnline = Boolean(cfgNow.webSearchEnabled);
    const isLocalProvider = cfgNow.provider === 'ollama' || cfgNow.provider === 'lmstudio';

    if (!isOnline) {
      if (
        allowOfflineAi &&
        pending.length === 1 &&
        isLocalProvider &&
        isAiConfigReady(cfgNow) &&
        !busyRef.current
      ) {
        const word = pending[0];
        triedDynamicWordsRef.current.add(word);
        const aiEntry = await lookupSingleJapaneseWordWithAi(cfgNow, word);
        if (aiEntry) {
          setDynamicGlossMap((prev) => {
            const next = { ...prev, [word]: aiEntry };
            dynamicGlossMapRef.current = next;
            saveCachedDynamicGlosses(next);
            return next;
          });
          setHoveredWordTip((prev) =>
            prev?.surface === word
              ? {
                  ...prev,
                  reading: prev.hasKanji ? (aiEntry.reading ?? prev.reading) : undefined,
                  meaningEs: aiEntry.meaningEs,
                  isLoading: false,
                }
              : prev,
          );
          return;
        }
      }
      setHoveredWordTip((prev) =>
        prev?.surface && prev.surface === pending[0] && prev.isLoading
          ? { ...prev, isLoading: false }
          : prev,
      );
      return;
    }

    for (const w of pending) {
      triedDynamicWordsRef.current.add(w);
    }

    const found = await lookupJapaneseWordsBatch(pending);
    const additions: Record<string, DynamicWordGloss> = { ...found };

    if (
      allowOfflineAi &&
      pending.length === 1 &&
      !additions[pending[0]] &&
      isAiConfigReady(cfgNow) &&
      !busyRef.current
    ) {
      const aiEntry = await lookupSingleJapaneseWordWithAi(cfgNow, pending[0]);
      if (aiEntry) {
        additions[pending[0]] = aiEntry;
      }
    }

    if (Object.keys(additions).length === 0) return;
    setDynamicGlossMap((prev) => {
      const next = { ...prev, ...additions };
      dynamicGlossMapRef.current = next;
      saveCachedDynamicGlosses(next);
      return next;
    });
    setHoveredWordTip((prev) => {
      if (!prev?.surface || !additions[prev.surface]) return prev;
      const hit = additions[prev.surface];
      return {
        ...prev,
        reading: prev.hasKanji ? (hit.reading ?? prev.reading) : undefined,
        meaningEs: hit.meaningEs,
        isLoading: false,
      };
    });
  }, []);

  useEffect(() => {
    if (!aiConfig.webSearchEnabled) return;
    const texts: string[] = [];
    if (subs.screenSubCurrent?.text) texts.push(subs.screenSubCurrent.text);
    for (const h of subs.screenSubHistory.slice(-2)) {
      if (h) texts.push(h);
    }
    if (texts.length === 0) return;
    const missing: string[] = [];
    for (const t of texts) {
      const segs = segmentAnnotatedJapanese(t, wordGlossDict, 'kanji');
      missing.push(...collectUnresolvedJapaneseWords(segs));
    }
    if (missing.length > 0) {
      void resolveUnresolvedWords(missing, false);
    }
  }, [
    aiConfig.webSearchEnabled,
    resolveUnresolvedWords,
    subs.screenSubCurrent,
    subs.screenSubHistory,
    wordGlossDict,
  ]);

  useEffect(() => {
    if (!aiConfig.webSearchEnabled) return;
    const missing: string[] = [];
    for (const m of messages.slice(-6)) {
      if (m.id === chatStream.streamingMsgId || !m.annotatedJa) continue;
      if (m.role === 'assistant') {
        const segs = segmentAnnotatedJapanese(m.annotatedJa, wordGlossDict, 'kanji');
        missing.push(...collectUnresolvedJapaneseWords(segs));
      }
    }
    if (missing.length > 0) {
      void resolveUnresolvedWords(missing, false);
    }
  }, [
    aiConfig.webSearchEnabled,
    chatStream.streamingMsgId,
    messages,
    resolveUnresolvedWords,
    wordGlossDict,
  ]);

  // Sincronizar mazo + idioma + precisión STT local + modelo propio
  const { sttModelSwitchingRef, pcmAccumRef, pcmQueueRef } = liveCall;
  useEffect(() => {
    if (!aiConfigLoaded) return;
    const quality = aiConfig.sttQuality;
    const hintLang = aiConfig.languageMode;
    const customModelPath = (aiConfig.customSttModelPath || '').trim();
    const sig = `${quality}|${customModelPath}|${hintLang}|${sttDeckWordsJa.join(',')}`;
    if (lastSttConfigSigRef.current === sig) return;
    const isQualityChange =
      lastSttQualityRef.current !== quality ||
      lastSttCustomPathRef.current !== customModelPath ||
      !lastSttConfigSigRef.current;
    lastSttConfigSigRef.current = sig;
    lastSttQualityRef.current = quality;
    lastSttCustomPathRef.current = customModelPath;

    let cancelled = false;
    if (isQualityChange) {
      sttModelSwitchingRef.current = true;
      pcmAccumRef.current = [];
      pcmQueueRef.current = [];
      setSttLoadingLabel(
        /^https?:\/\//i.test(customModelPath)
          ? 'Oído propio (HTTP ASR)'
          : customModelPath
            ? `Cargando oído propio (${aiConfig.customSttModelLabel || 'personalizado'})…`
            : `Cargando oído (${getSttModelMeta(quality).shortLabel})…`,
      );
    }
    void configureLocalStt({
      quality,
      deckWordsJa: sttDeckWordsJa,
      hintLang,
      customModelPath,
    })
      .then((res) => {
        if (cancelled) return;
        if (!res) {
          if (isQualityChange) setSttLoadingLabel('');
          return;
        }
        if (!res.ok) {
          setSttLoadingLabel(`Error de oído: ${res.error || 'no disponible'}`);
          return;
        }
        const resolvedId = res.resolvedQuality ?? res.resolved_quality ?? quality;
        const resolvedLabel = getSttModelMeta(resolvedId).shortLabel;
        const engineBadge = formatSttEngineBadge(res.engine);
        const suffix = engineBadge ? ` · ${engineBadge}` : '';
        const fallbackNote = res.fallbackNote ?? res.fallback_note;
        const customTier = res.customModelTier ?? res.custom_model_tier;
        if (fallbackNote) {
          setSttLoadingLabel(`${fallbackNote}${suffix}`);
        } else if (res.engine === 'http-asr') {
          setSttLoadingLabel('Oído propio (HTTP ASR)');
        } else if (res.customModelPath && customTier) {
          const tierEs = customTier === 'fast' ? 'Rápido' : customTier === 'high' ? 'Alto' : 'Medio';
          setSttLoadingLabel(`Oído propio (${tierEs})${suffix}`);
        } else if (quality === 'auto') {
          setSttLoadingLabel(`Auto → ${resolvedLabel}${suffix}`);
        } else {
          setSttLoadingLabel(`Activo: ${resolvedLabel}${suffix}`);
        }
      })
      .finally(() => {
        if (isQualityChange) sttModelSwitchingRef.current = false;
      });
    return () => {
      cancelled = true;
      if (isQualityChange) sttModelSwitchingRef.current = false;
    };
  }, [
    aiConfig.customSttModelLabel,
    aiConfig.customSttModelPath,
    aiConfig.languageMode,
    aiConfig.sttQuality,
    aiConfigLoaded,
    pcmAccumRef,
    pcmQueueRef,
    sttDeckWordsJa,
    sttModelSwitchingRef,
  ]);

  useEffect(() => {
    if (!configOpen) {
      setDraftConfig((prev) =>
        prev.sttQuality === aiConfig.sttQuality ? prev : { ...prev, sttQuality: aiConfig.sttQuality },
      );
    }
  }, [aiConfig.sttQuality, configOpen]);

  const probeActiveLocalProvider = useCallback(async (cfg: AiConfig) => {
    const preset = AI_PROVIDER_PRESETS[cfg.provider];
    let local = Boolean(preset?.isLocal);
    if (!local) {
      try {
        const host = new URL(cfg.baseUrl).hostname.toLowerCase();
        local = host === '127.0.0.1' || host === 'localhost' || host === '::1';
      } catch {
        local = false;
      }
    }
    if (!local || !isAiConfigReady(cfg)) {
      setLocalReachable('unknown');
      return;
    }
    setLocalReachable('checking');
    const ok = await probeLocalAiHealth(cfg);
    setLocalReachable(ok ? 'online' : 'offline');
  }, []);

  useEffect(() => {
    if (!aiConfigLoaded) return;
    if (!aiReady || !isLocalActiveProvider) {
      setLocalReachable('unknown');
      return;
    }
    void probeActiveLocalProvider(aiConfig);
    const onFocus = () => {
      void probeActiveLocalProvider(aiConfigRef.current);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [aiConfig, aiConfigLoaded, aiReady, isLocalActiveProvider, probeActiveLocalProvider]);

  const { resetStreamingAndVoice } = chatStream;
  const { stopCallResources, stopChatDictation, stopChatDictationRef, chatRecordingRef } = liveCall;

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
      stopChatDictation(false);
      soundEngine.setCallDucking(false);
      resetStreamingAndVoice();
      stopCallResources();
    };
  }, [resetStreamingAndVoice, stopCallResources, stopChatDictation]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      soundEngine.playCancel();
      if (chatRecordingRef.current) {
        stopChatDictationRef.current?.(true);
        return;
      }
      if (editingMsgIdRef.current) {
        setEditingMsgId(null);
        setEditingText('');
        return;
      }
      if (configOpen) {
        setConfigOpen(false);
        return;
      }
      if (plusMenuOpen || modelMenuOpen) {
        closePopovers();
        return;
      }
      if (subTab === 'call') {
        resetStreamingAndVoice();
        stopCallResources();
        liveCall.setCallInputText('');
        setSubTab('chat');
        return;
      }
      resetStreamingAndVoice();
      stopCallResources();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    chatRecordingRef,
    closePopovers,
    configOpen,
    liveCall,
    modelMenuOpen,
    onClose,
    plusMenuOpen,
    resetStreamingAndVoice,
    stopCallResources,
    stopChatDictationRef,
    subTab,
  ]);

  const handleScanLocal = useCallback(
    async (overrideBaseUrl?: string) => {
      setScanningLocal(true);
      setConnStatus(null);
      chatStream.setErrorMsg('');
      const targetBaseUrl = overrideBaseUrl ?? draftConfig.baseUrl;
      try {
        const found = await discoverLocalProviders(targetBaseUrl);
        setLocalServers(found);
        if (found[0]) {
          const chosen = found[0];
          setDraftConfig((prev) => ({
            ...prev,
            provider: chosen.provider,
            baseUrl: chosen.baseUrl,
            model: chosen.models[0] || AI_PROVIDER_PRESETS[chosen.provider].defaultModel,
          }));
          setAvailableModels(chosen.models);
          const port = extractPortFromUrl(
            chosen.baseUrl,
            chosen.provider === 'lmstudio' ? '1234' : '11434',
          );
          setConnStatus({
            ok: chosen.models.length > 0,
            message:
              chosen.models.length > 0
                ? `Listo: se encontró ${AI_PROVIDER_PRESETS[chosen.provider].name} en el puerto ${port} (${chosen.models.length} modelos).`
                : `Se encontró ${AI_PROVIDER_PRESETS[chosen.provider].name} en el puerto ${port}, pero aún no tiene modelos descargados.`,
          });
        } else {
          setConnStatus({
            ok: false,
            message: 'No se encontró Ollama ni LM Studio abierto en tu PC. Revisa el puerto abajo.',
          });
        }
      } finally {
        setScanningLocal(false);
      }
    },
    [chatStream, draftConfig.baseUrl],
  );

  const openConnectModal = useCallback(() => {
    soundEngine.playHover();
    closePopovers();
    const current = aiConfigRef.current;
    const track = trackFromProvider(current.provider);
    setDraftConfig({ ...current });
    setSetupTrack(track);
    setDetectedProvider(detectProviderFromApiKey(current.apiKey));
    setShowApiKey(false);
    setShowAdvanced(false);
    setConnStatus(null);
    setConfigOpen(true);
    if (track === 'local') {
      void handleScanLocal(current.baseUrl);
    } else {
      void discoverLocalProviders(current.localUrlsByProvider?.custom)
        .then((found) => setLocalServers(found))
        .catch(() => {});
    }
  }, [closePopovers, handleScanLocal]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnStatus(null);
    try {
      const res = await testAiConnection(draftConfig);
      setConnStatus({ ok: res.ok, message: res.message });
      if (
        draftConfig.provider === aiConfigRef.current.provider &&
        draftConfig.baseUrl === aiConfigRef.current.baseUrl
      ) {
        setLocalReachable(res.ok ? 'online' : 'offline');
      }
      if (res.models && res.models.length > 0) {
        setAvailableModels(res.models);
        if (!res.models.includes(draftConfig.model)) {
          setDraftConfig((prev) => ({ ...prev, model: res.models![0] }));
        }
      }
    } finally {
      setTestingConn(false);
    }
  };

  const handlePasteApiKey = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      const auto = detectProviderFromApiKey(text);
      setDetectedProvider(auto);
      setConnStatus(null);
      if (auto) {
        setSetupTrack(trackFromProvider(auto));
        setDraftConfig((prev) => ({
          ...prev,
          apiKey: text,
          provider: auto,
          baseUrl: AI_PROVIDER_PRESETS[auto].baseUrl,
          model: AI_PROVIDER_PRESETS[auto].defaultModel,
        }));
      } else {
        setDraftConfig((prev) => ({ ...prev, apiKey: text }));
      }
      soundEngine.playConfirm();
    } catch {
      setConnStatus({
        ok: false,
        message: 'No se pudo leer el portapapeles. Pega la clave con Ctrl+V.',
      });
    }
  };

  const handleSelectSetupTrack = (track: SetupTrack) => {
    soundEngine.playHover();
    setSetupTrack(track);
    setConnStatus(null);
    setDetectedProvider(null);
    if (track === 'gemini') {
      setDraftConfig((prev) => ({
        ...prev,
        provider: 'gemini',
        baseUrl: AI_PROVIDER_PRESETS.gemini.baseUrl,
        model: AI_PROVIDER_PRESETS.gemini.defaultModel,
      }));
    } else if (track === 'local') {
      const localPid: 'ollama' | 'lmstudio' =
        draftConfig.provider === 'lmstudio' ? 'lmstudio' : 'ollama';
      const nextBaseUrl =
        draftConfig.provider === localPid
          ? draftConfig.baseUrl
          : AI_PROVIDER_PRESETS[localPid].baseUrl;
      setDraftConfig((prev) => ({
        ...prev,
        provider: localPid,
        baseUrl: nextBaseUrl,
        model: AI_PROVIDER_PRESETS[localPid].defaultModel,
      }));
      void handleScanLocal(nextBaseUrl);
    } else if (
      draftConfig.provider === 'gemini' ||
      draftConfig.provider === 'ollama' ||
      draftConfig.provider === 'lmstudio'
    ) {
      setDraftConfig((prev) => ({
        ...prev,
        provider: 'openai',
        baseUrl: AI_PROVIDER_PRESETS.openai.baseUrl,
        model: AI_PROVIDER_PRESETS.openai.defaultModel,
      }));
    }
  };

  const handleLoadModels = async () => {
    setLoadingModels(true);
    try {
      const models = await fetchProviderModels(draftConfig);
      setAvailableModels(models);
      if (models.length > 0 && !models.includes(draftConfig.model)) {
        setDraftConfig((prev) => ({ ...prev, model: models[0] }));
      }
    } finally {
      setLoadingModels(false);
    }
  };

  const upsertCustomProvider = (entry: CustomAiProviderEntry, selectedModel?: string) => {
    const nextModel = selectedModel || entry.models[0]?.id || 'default';
    setDetectedProvider('custom');
    setSetupTrack(entry.pricingHint === 'local' ? 'local' : 'other');
    if (entry.models.length > 0) {
      setAvailableModels(entry.models.map((m) => m.id));
    }
    setDraftConfig((prev) => {
      const existing = prev.customProviders ?? [];
      const nextList = existing.some((c) => c.id === entry.id)
        ? existing.map((c) => (c.id === entry.id ? entry : c))
        : [entry, ...existing];
      return {
        ...prev,
        provider: 'custom',
        activeCustomProviderId: entry.id,
        apiKey: entry.apiKey,
        baseUrl: entry.baseUrl,
        model: nextModel,
        customProviders: nextList,
      };
    });
  };

  const handleSmartConnectKey = async (rawKey: string, customUrlOrDomain?: string) => {
    const clean = rawKey.trim();
    const urlClean = (customUrlOrDomain || '').trim();
    if (!clean && !urlClean) return;
    setDetectingKey(true);
    setPromptCustomUrl(false);
    setConnStatus(null);
    try {
      const result = await smartDetectApiKey(clean, draftConfig.provider, urlClean || undefined);
      setConnStatus({ ok: result.ok, message: result.message });
      if (result.needsCustomUrl) {
        setPromptCustomUrl(true);
      }
      if (result.customProvider) {
        upsertCustomProvider(result.customProvider, result.selectedModel);
        if (result.ok) soundEngine.playConfirm();
        return;
      }
      if (result.provider) {
        const pid = result.provider;
        setDetectedProvider(pid);
        setSetupTrack(trackFromProvider(pid));
        const nextModel = result.selectedModel || AI_PROVIDER_PRESETS[pid].defaultModel;
        if (result.models.length > 0) {
          setAvailableModels(result.models.map((m) => m.id));
        }
        setDraftConfig((prev) => ({
          ...prev,
          provider: pid,
          activeCustomProviderId: '',
          apiKey: clean,
          baseUrl: AI_PROVIDER_PRESETS[pid].baseUrl,
          model: nextModel,
          apiKeysByProvider: {
            ...(prev.apiKeysByProvider ?? {}),
            [pid]: clean,
          },
          modelsByProvider:
            result.models.length > 0
              ? {
                  ...(prev.modelsByProvider ?? {}),
                  [pid]: result.models,
                }
              : prev.modelsByProvider,
        }));
        if (result.ok) soundEngine.playConfirm();
      }
    } finally {
      setDetectingKey(false);
    }
  };

  const handleConnectCustomProvider = async (
    urlOrDomain: string,
    rawKey: string,
    preferredName?: string,
  ) => {
    setDetectingKey(true);
    setConnStatus(null);
    try {
      const result = await probeCustomOpenAiEndpoint(urlOrDomain, rawKey, preferredName);
      setConnStatus({ ok: result.ok, message: result.message });
      if (result.customProvider) {
        upsertCustomProvider(result.customProvider, result.selectedModel);
        if (result.ok) {
          setPromptCustomUrl(false);
          soundEngine.playConfirm();
        }
      }
    } finally {
      setDetectingKey(false);
    }
  };

  const handleRefreshCustomProvider = async (customId: string) => {
    const target = (draftConfig.customProviders ?? []).find((c) => c.id === customId);
    if (!target) return;
    setRefreshingProviderId(`custom:${customId}` as unknown as AiProviderId);
    setConnStatus(null);
    try {
      const result = await probeCustomOpenAiEndpoint(target.baseUrl, target.apiKey, target.name);
      setConnStatus({ ok: result.ok, message: result.message });
      if (result.customProvider) {
        upsertCustomProvider(
          { ...result.customProvider, id: target.id },
          draftConfig.activeCustomProviderId === target.id
            ? draftConfig.model
            : result.selectedModel,
        );
        if (result.ok) soundEngine.playConfirm();
      }
    } finally {
      setRefreshingProviderId(null);
    }
  };

  const handleRemoveCustomProvider = (customId: string) => {
    soundEngine.playCancel();
    const target = (draftConfig.customProviders ?? []).find((c) => c.id === customId);
    setDraftConfig((prev) => {
      const nextList = (prev.customProviders ?? []).filter((c) => c.id !== customId);
      const removingActive =
        prev.provider === 'custom' && prev.activeCustomProviderId === customId;
      return {
        ...prev,
        customProviders: nextList,
        ...(removingActive
          ? {
              provider: 'gemini' as const,
              activeCustomProviderId: '',
              apiKey: prev.apiKeysByProvider?.gemini ?? '',
              baseUrl: AI_PROVIDER_PRESETS.gemini.baseUrl,
              model: AI_PROVIDER_PRESETS.gemini.defaultModel,
            }
          : {}),
      };
    });
    setConnStatus({
      ok: true,
      message: target ? `${target.name} eliminada.` : 'Empresa eliminada.',
    });
  };

  const handleSelectCustomProviderModel = (customId: string, modelId: string) => {
    const target = (draftConfig.customProviders ?? []).find((c) => c.id === customId);
    if (!target) return;
    setSetupTrack(target.pricingHint === 'local' ? 'local' : 'other');
    setDraftConfig((prev) => ({
      ...prev,
      provider: 'custom',
      activeCustomProviderId: target.id,
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      model: modelId,
    }));
    setAvailableModels(target.models.map((m) => m.id));
    setConnStatus({
      ok: true,
      message: `Seleccionado: ${target.name} · ${modelId}`,
    });
  };

  const handleRefreshProviderModels = async (provider: AiProviderId) => {
    const key = getProviderApiKey(draftConfig, provider);
    if (!key) return;
    setRefreshingProviderId(provider);
    setConnStatus(null);
    try {
      const detailed = await fetchProviderModelsDetailed({
        ...draftConfig,
        provider,
        apiKey: key,
        baseUrl:
          draftConfig.provider === provider && draftConfig.baseUrl.trim()
            ? draftConfig.baseUrl.trim()
            : AI_PROVIDER_PRESETS[provider].baseUrl,
      });
      setDraftConfig((prev) => ({
        ...prev,
        modelsByProvider: {
          ...(prev.modelsByProvider ?? {}),
          [provider]: detailed,
        },
      }));
      if (draftConfig.provider === provider) {
        setAvailableModels(detailed.map((m) => m.id));
      }
      setConnStatus({
        ok: true,
        message: `${AI_PROVIDER_PRESETS[provider].name}: ${detailed.length} modelos actualizados.`,
      });
      soundEngine.playConfirm();
    } catch {
      setConnStatus({
        ok: false,
        message: `No se pudieron cargar los modelos de ${AI_PROVIDER_PRESETS[provider].name}.`,
      });
    } finally {
      setRefreshingProviderId(null);
    }
  };

  const handleRemoveProviderKey = (provider: AiProviderId) => {
    soundEngine.playCancel();
    setDraftConfig((prev) => {
      const nextKeys = { ...(prev.apiKeysByProvider ?? {}) };
      delete nextKeys[provider];
      return {
        ...prev,
        apiKeysByProvider: nextKeys,
        ...(prev.provider === provider ? { apiKey: '' } : {}),
      };
    });
    setConnStatus({
      ok: true,
      message: `Clave de ${AI_PROVIDER_PRESETS[provider].name} eliminada.`,
    });
  };

  const handleSelectProviderModel = (provider: AiProviderId, modelId: string) => {
    const preset = AI_PROVIDER_PRESETS[provider];
    const isLocalP = preset.isLocal || provider === 'custom';
    const providerKey = getProviderApiKey(draftConfig, provider);
    const localHit = localServers.find((s) => s.provider === provider);
    const baseUrl = isLocalP
      ? localHit?.baseUrl ||
        draftConfig.localUrlsByProvider?.[provider as 'ollama' | 'lmstudio' | 'custom'] ||
        preset.baseUrl
      : preset.baseUrl;
    setSetupTrack(trackFromProvider(provider));
    setDraftConfig((prev) => ({
      ...prev,
      provider,
      activeCustomProviderId: '',
      model: modelId,
      baseUrl,
      apiKey: providerKey,
    }));
    const savedModels = draftConfig.modelsByProvider?.[provider];
    if (savedModels && savedModels.length > 0) {
      setAvailableModels(savedModels.map((m) => m.id));
    }
    setConnStatus({
      ok: true,
      message: `Seleccionado: ${preset.name} · ${modelId}`,
    });
  };

  const handleSaveConfig = async () => {
    const nextConfig: AiConfig = {
      ...draftConfig,
      apiKeysByProvider: {
        ...(draftConfig.apiKeysByProvider ?? {}),
        ...(draftConfig.apiKey.trim() ? { [draftConfig.provider]: draftConfig.apiKey.trim() } : {}),
      },
    };
    sessionPromptRef.current = null;
    aiConfigRef.current = nextConfig;
    setAiConfig(nextConfig);
    setDraftConfig(nextConfig);
    await saveAiConfig(nextConfig);
    void probeActiveLocalProvider(nextConfig);
    soundEngine.playConfirm();
    setConfigOpen(false);
  };

  const handleNewChat = () => {
    soundEngine.playHover();
    stopChatDictationRef.current?.(false);
    resetStreamingAndVoice();
    stopCallResources();
    sessionPromptRef.current = null;
    activeSessionIdRef.current = null;
    messagesRef.current = [];
    chatPinnedRef.current = true;
    setChatUnpinned(false);
    callPinnedRef.current = true;
    setActiveSessionId(null);
    setMessages([]);
    setEditingMsgId(null);
    setEditingText('');
    setInputText('');
    chatStream.setErrorMsg('');
    closePopovers();
    setSubTab('chat');
  };

  const handleOpenSession = (session: AiChatSession) => {
    soundEngine.playHover();
    stopChatDictationRef.current?.(false);
    resetStreamingAndVoice();
    stopCallResources();
    activeSessionIdRef.current = session.id;
    messagesRef.current = session.messages;
    chatPinnedRef.current = true;
    setChatUnpinned(false);
    callPinnedRef.current = true;
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setEditingMsgId(null);
    setEditingText('');
    chatStream.setErrorMsg('');
    setSubTab('chat');
    if (session.deckId && session.deckId !== activeDeckId) {
      const deckExists =
        session.deckId === 'builtin' || customDecks.some((d) => d.id === session.deckId);
      if (deckExists) onChangeDeckId(session.deckId);
    }
  };

  const handleDeleteSession = (sessionId: string) => {
    soundEngine.playCancel();
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      void saveAiSessions(next, activeProfile?.id);
      return next;
    });
    if (activeSessionIdRef.current === sessionId) {
      stopChatDictationRef.current?.(false);
      resetStreamingAndVoice();
      if (liveCall.callActiveRef.current) {
        stopCallResources();
        setSubTab('chat');
      }
      activeSessionIdRef.current = null;
      messagesRef.current = [];
      setActiveSessionId(null);
      setMessages([]);
      setEditingMsgId(null);
      setEditingText('');
    }
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    if (!text) return;
    soundEngine.playHover();
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Ignorar si el portapapeles está bloqueado
      }
    }
    setCopiedMsgId(msgId);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      copiedTimerRef.current = null;
    }, 1400);
  };

  const showWordTooltip = (el: HTMLElement, seg: GlossedTextSegment) => {
    const rect = el.getBoundingClientRect();
    const x = Math.max(96, Math.min(window.innerWidth - 96, rect.left + rect.width / 2));
    const flipBelow = rect.top < 78;
    const y = flipBelow ? rect.bottom + 8 : rect.top - 8;
    const cachedHit = dynamicGlossMapRef.current[seg.text];
    const resolvedMeaning = seg.meaningEs ?? cachedHit?.meaningEs;
    const resolvedReading = seg.hasKanji ? (seg.reading ?? cachedHit?.reading) : undefined;
    const cfgTip = aiConfigRef.current;
    const canLookupTip =
      Boolean(cfgTip.webSearchEnabled) ||
      ((cfgTip.provider === 'ollama' || cfgTip.provider === 'lmstudio') && isAiConfigReady(cfgTip));
    const needsFetch = Boolean(
      seg.needsLookup &&
        !resolvedMeaning &&
        !resolvedReading &&
        canLookupTip &&
        !triedDynamicWordsRef.current.has(seg.text),
    );
    setHoveredWordTip({
      surface: seg.text,
      reading: resolvedReading,
      meaningEs: resolvedMeaning,
      hasKanji: seg.hasKanji,
      isParticle: Boolean(seg.isParticle),
      isGrammar: Boolean(seg.isGrammar),
      isLoading: needsFetch,
      x,
      y,
      flipBelow,
    });
    if (needsFetch) {
      void resolveUnresolvedWords([seg.text], true);
    }
  };

  const renderGlossedJapanese = (annotated: string, isStreaming = false): React.ReactNode[] => {
    if (isStreaming) {
      return [getAnnotatedDisplayText(annotated, 'kanji')];
    }
    return segmentAnnotatedJapanese(annotated, wordGlossDict, 'kanji').map((seg, idx) => {
      if (!seg.isWord || (!seg.meaningEs && !(seg.hasKanji && seg.reading) && !seg.needsLookup)) {
        return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
      }
      return (
        <span
          key={idx}
          className={`ai-gloss-word ${seg.isParticle ? 'is-particle' : seg.isGrammar ? 'is-grammar' : seg.hasKanji ? 'has-kanji' : ''}`}
          tabIndex={0}
          onMouseEnter={(e) => showWordTooltip(e.currentTarget, seg)}
          onMouseLeave={() => setHoveredWordTip(null)}
          onFocus={(e) => showWordTooltip(e.currentTarget, seg)}
          onBlur={() => setHoveredWordTip(null)}
        >
          {seg.text}
        </span>
      );
    });
  };

  const renderSubtitleJapanese = (
    text: string,
    isLive: boolean,
    kanaHint?: string,
    lockedPrefix?: string,
    liveTail?: string,
    liveStablePrefix?: string,
  ): React.ReactNode[] => {
    const allowOnlineLookup = Boolean(aiConfigRef.current.webSearchEnabled);
    const segments =
      lockedPrefix !== undefined || liveTail !== undefined || liveStablePrefix !== undefined
        ? buildCombinedRollingSubtitleSegments({
            lockedPrefix: lockedPrefix ?? '',
            liveStablePrefix,
            liveTail: liveTail ?? '',
            lockedKanaHint: kanaHint,
            dict: wordGlossDict,
            allowOnlineLookup,
            unresolvedWords: triedDynamicWordsRef.current,
          })
        : buildProgressiveSubtitleSegments(text, wordGlossDict, {
            isLive,
            kanaHint,
            allowOnlineLookup,
            unresolvedWords: triedDynamicWordsRef.current,
          });
    return segments.map((seg, idx) => {
      if (seg.isLiveKana) {
        return (
          <span key={idx} className="ai-sub-live-draft ai-sub-live-kana">
            {seg.text}
          </span>
        );
      }
      if (!seg.isWord || (!seg.meaningEs && !(seg.hasKanji && seg.reading) && !seg.needsLookup)) {
        if (seg.isLiveDraft) {
          return (
            <span key={idx} className="ai-sub-live-draft">
              {seg.text}
            </span>
          );
        }
        return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
      }
      return (
        <span
          key={idx}
          className={`ai-gloss-word ${seg.isLiveDraft ? 'ai-sub-live-draft' : ''} ${seg.isParticle ? 'is-particle' : seg.isGrammar ? 'is-grammar' : seg.hasKanji ? 'has-kanji' : ''}`}
          tabIndex={0}
          onMouseEnter={(e) => showWordTooltip(e.currentTarget, seg)}
          onMouseLeave={() => setHoveredWordTip(null)}
          onFocus={(e) => showWordTooltip(e.currentTarget, seg)}
          onBlur={() => setHoveredWordTip(null)}
        >
          {seg.text}
        </span>
      );
    });
  };

  const handleSaveEditMessage = (msgIdx: number) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    soundEngine.playConfirm();
    setEditingMsgId(null);
    setEditingText('');
    setHoveredWordTip(null);
    resetStreamingAndVoice();
    liveCall.bumpSttStreamGen();
    if (!isAiConfigReady(aiConfigRef.current)) {
      const next = messagesRef.current.map((item, i) =>
        i === msgIdx ? { ...item, annotatedJa: trimmed } : item,
      );
      messagesRef.current = next;
      setMessages(next);
      if (next.some((item) => !item.isDemo)) {
        void persistMessagesToSession(next);
      }
      return;
    }
    const prefix = messagesRef.current.slice(0, msgIdx);
    messagesRef.current = prefix;
    setMessages(prefix);
    void chatStream.sendTurn({
      kind: subTab === 'call' ? 'call' : 'chat',
      userText: trimmed,
      baseMessages: prefix,
      forceReplaceTurn: true,
    });
  };

  const openExternalUrl = (url: string) => {
    if (!/^https?:\/\//i.test(url)) return;
    soundEngine.playHover();
    if (window.sumikotoAPI?.openExternal) {
      void window.sumikotoAPI.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const toggleWebSearch = () => {
    soundEngine.playHover();
    void updateAiPrefs({ webSearchEnabled: !aiConfigRef.current.webSearchEnabled });
  };

  const aiConnDotState: 'online' | 'offline' | 'checking' = !aiReady
    ? 'offline'
    : !isLocalActiveProvider
      ? 'online'
      : localReachable === 'online'
        ? 'online'
        : localReachable === 'offline'
          ? 'offline'
          : 'checking';

  const aiConnSidebarLabel = !aiReady
    ? 'Conectar IA'
    : aiConnDotState === 'online'
      ? 'IA conectada'
      : aiConnDotState === 'offline'
        ? 'IA desconectada'
        : 'Comprobando IA…';

  const activeCustomEntry =
    aiConfig.provider === 'custom' && aiConfig.activeCustomProviderId
      ? (aiConfig.customProviders ?? []).find((c) => c.id === aiConfig.activeCustomProviderId) ??
        null
      : null;

  const aiConnSidebarBadge = !aiReady
    ? 'Empezar'
    : aiConnDotState === 'offline'
      ? 'Apagado'
      : activeCustomEntry?.name || AI_PROVIDER_PRESETS[aiConfig.provider].name;

  const chatUsageSummary = useMemo(() => {
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let costUsd = 0;
    let estimatedCount = 0;
    let lastMetrics: AiTurnMetrics | null = null;
    for (const m of messages) {
      if (m.role !== 'assistant' || m.isDemo) continue;
      if (m.metrics) {
        inputTokens += m.metrics.inputTokens;
        outputTokens += m.metrics.outputTokens;
        totalTokens += m.metrics.totalTokens;
        costUsd += m.metrics.costUsd;
        if (m.metrics.isEstimated) estimatedCount += 1;
        lastMetrics = m.metrics;
      } else if (m.annotatedJa && m.id !== chatStream.streamingMsgId) {
        const estOut = estimateJapaneseMixTokens(m.annotatedJa);
        outputTokens += estOut;
        totalTokens += estOut;
        estimatedCount += 1;
      }
    }
    return { inputTokens, outputTokens, totalTokens, costUsd, estimatedCount, lastMetrics };
  }, [chatStream.streamingMsgId, messages]);

  const contextUsage = useMemo(() => {
    let used = 0;
    if (chatUsageSummary.lastMetrics) {
      used = chatUsageSummary.lastMetrics.totalTokens;
    } else if (messages.length > 0) {
      for (const m of messages.slice(-8)) {
        used += estimateJapaneseMixTokens(m.annotatedJa);
      }
    }
    if (chatStream.liveGenStats) {
      used = Math.max(
        used,
        chatStream.liveGenStats.estInputTokens + chatStream.liveGenStats.estOutputTokens,
      );
    }
    const maxWin = Math.max(1, modelQuota.contextWindow);
    const available = Math.max(0, maxWin - used);
    const pct = Math.min(100, (used / maxWin) * 100);
    return { used, available, maxWin, pct };
  }, [chatStream.liveGenStats, chatUsageSummary.lastMetrics, messages, modelQuota.contextWindow]);

  const modelChoices = useMemo(() => {
    const preset = AI_PROVIDER_PRESETS[aiConfig.provider];
    const savedEntries = aiConfig.modelsByProvider?.[aiConfig.provider] ?? [];
    const rawIds =
      savedEntries.length > 0
        ? savedEntries.map((m) => m.id)
        : availableModels.length > 0
          ? availableModels
          : preset.suggestedModels;
    const unique = Array.from(new Set([aiConfig.model, ...rawIds].filter(Boolean)));
    return unique.slice(0, 10).map((id) => {
      const liveMeta = savedEntries.find((m) => m.id === id);
      return {
        id,
        label: shortModelLabel(id),
        desc: formatShortModelDesc(aiConfig.provider, id, liveMeta),
      };
    });
  }, [aiConfig.model, aiConfig.modelsByProvider, aiConfig.provider, availableModels]);

  const renderConversationMessage = (m: AiChatMessageRecord, idx: number) => {
    let parsedChatDeck: ParsedSubtitleDeckResult | null = null;
    if (
      m.role === 'assistant' &&
      chatStream.streamingMsgId !== m.id &&
      m.annotatedJa.includes('"cards"') &&
      m.annotatedJa.includes('{')
    ) {
      const cacheKey = `${m.id}:${m.annotatedJa.length}`;
      if (parsedDeckCacheRef.current.has(cacheKey)) {
        parsedChatDeck = parsedDeckCacheRef.current.get(cacheKey) ?? null;
      } else {
        const { masteredKeys } = collectKnownVocabularyKeys(
          allVocabCardsForSub,
          activeProfile?.srsMap,
        );
        parsedChatDeck = parseGeneratedDeckFromAiText(m.annotatedJa, {
          fallbackTitle: 'Mazo de subtítulos',
          masteredKeys,
          excludeMastered: true,
          includeGrammar: true,
        });
        parsedDeckCacheRef.current.set(cacheKey, parsedChatDeck);
      }
    }

    return (
      <AiMessageBubble
        key={m.id}
        message={m}
        idx={idx}
        isStreaming={chatStream.streamingMsgId === m.id}
        isEditing={editingMsgId === m.id}
        editingText={editingText}
        isCopied={copiedMsgId === m.id}
        languageMode={aiConfig.languageMode}
        parsedChatDeck={parsedChatDeck}
        liveGenStats={chatStream.liveGenStats}
        genProgress={chatStream.genProgress}
        readAloudProgress={readAloud.readAloudProgress}
        readAloudRate={readAloud.readAloudRate}
        ttsScrubHover={readAloud.ttsScrubHover}
        ttsDraggingRef={readAloud.ttsDraggingRef}
        renderGlossedJapanese={renderGlossedJapanese}
        onEditingTextChange={setEditingText}
        onCancelEdit={() => {
          soundEngine.playCancel();
          setEditingMsgId(null);
          setEditingText('');
        }}
        onSaveEdit={handleSaveEditMessage}
        onStartEdit={(msg) => {
          soundEngine.playHover();
          setHoveredWordTip(null);
          setEditingMsgId(msg.id);
          setEditingText(msg.annotatedJa);
        }}
        onCopyMessage={(msgId, text) => void handleCopyMessage(msgId, text)}
        onSaveCustomDeck={onSaveCustomDeck}
        onPracticeCustomDeck={onPracticeCustomDeck}
        onStopGeneration={chatStream.stopGenerationGracefully}
        onToggleReadAloud={(msg) => {
          if (readAloud.readAloudProgress?.msgId === msg.id) {
            readAloud.stopReadAloud();
          } else {
            soundEngine.playHover();
            void readAloud.startMessageReadAloud(msg);
          }
        }}
        onCycleReadAloudRate={readAloud.cycleReadAloudRate}
        onStepReadAloudChunk={readAloud.stepReadAloudChunk}
        onTogglePauseReadAloud={readAloud.togglePauseReadAloud}
        onStopReadAloud={readAloud.stopReadAloud}
        onMapFractionToSegment={readAloud.mapFractionToSegment}
        onSetTtsScrubHover={readAloud.setTtsScrubHover}
        onSeekReadAloudTo={readAloud.seekReadAloudTo}
        onOpenExternalUrl={openExternalUrl}
      />
    );
  };

  const renderModelSelector = (direction: 'up' | 'down') => (
    <AiModelSelector
      direction={direction}
      aiConfig={aiConfig}
      aiReady={aiReady}
      modelChoices={modelChoices}
      modelMenuOpen={modelMenuOpen}
      thinkingSubmenuOpen={thinkingSubmenuOpen}
      thinkingFlipLeft={thinkingFlipLeft}
      modelWrapRef={modelWrapRef}
      thinkingAnchorRef={thinkingAnchorRef}
      onToggleModelMenu={() => {
        setPlusMenuOpen(false);
        setPlusSubmenuOpen(false);
        setThinkingSubmenuOpen(false);
        setModelMenuOpen((v) => !v);
      }}
      onSelectModel={(modelId) => {
        setModelMenuOpen(false);
        setThinkingSubmenuOpen(false);
        void updateAiPrefs({ model: modelId });
      }}
      onOpenThinkingSubmenu={openThinkingSubmenu}
      onCloseThinkingSubmenu={() => setThinkingSubmenuOpen(false)}
      onToggleThinkingSubmenu={() => {
        if (thinkingSubmenuOpen) setThinkingSubmenuOpen(false);
        else openThinkingSubmenu();
      }}
      onSelectThinkingLevel={(level) => {
        setThinkingSubmenuOpen(false);
        setModelMenuOpen(false);
        void updateAiPrefs({ thinkingLevel: level });
      }}
      onOpenConnectModal={openConnectModal}
    />
  );

  const renderPillComposer = (isDocked: boolean) => (
    <AiPillComposer
      isDocked={isDocked}
      inputText={inputText}
      busy={chatStream.busy}
      aiReady={aiReady}
      aiConfig={aiConfig}
      chatRecording={liveCall.chatRecording}
      chatTranscribing={liveCall.chatTranscribing}
      plusMenuOpen={plusMenuOpen}
      plusSubmenuOpen={plusSubmenuOpen}
      hasSubtitleLines={subs.subtitleSessions.some((s) => s.lines.length > 0)}
      plusWrapRef={plusWrapRef}
      chatInputRef={chatInputRef}
      modelSelectorNode={renderModelSelector(isDocked ? 'up' : 'down')}
      onInputChange={setInputText}
      onSubmit={() => {
        stopChatDictationRef.current?.(false);
        const text = inputText.trim();
        setInputText('');
        void chatStream.sendTurn({ kind: 'chat', userText: text, demoMode: !aiReady });
      }}
      onTogglePlusMenu={() => {
        setModelMenuOpen(false);
        setThinkingSubmenuOpen(false);
        setPlusMenuOpen((v) => {
          if (v) setPlusSubmenuOpen(false);
          return !v;
        });
      }}
      onSetPlusSubmenuOpen={setPlusSubmenuOpen}
      onQuickPrompt={(text) => {
        closePopovers();
        void chatStream.sendTurn({ kind: 'chat', userText: text, demoMode: !aiReady });
      }}
      onCreateDeckFromSubtitles={() => {
        closePopovers();
        void chatStream.sendTurn({
          kind: 'chat',
          userText: 'Créame un mazo con los subtítulos recientes',
          demoMode: !aiReady,
        });
      }}
      onDemoPreview={() => {
        closePopovers();
        void chatStream.sendTurn({
          kind: 'chat',
          userText: aiConfig.languageMode === 'es_only' ? 'Hola, quiero practicar' : 'こんにちは！',
          demoMode: true,
        });
      }}
      onOpenConnectModal={openConnectModal}
      onSelectLanguageMode={(mode) => {
        setPlusSubmenuOpen(false);
        void updateAiPrefs({ languageMode: mode });
      }}
      onSelectSttQuality={(quality) => {
        setPlusSubmenuOpen(false);
        void updateAiPrefs({ sttQuality: quality });
      }}
      onToggleWebSearch={toggleWebSearch}
      onToggleAutoTeachUnknown={() => {
        void updateAiPrefs({ autoTeachUnknown: !aiConfig.autoTeachUnknown });
      }}
      onToggleChatMic={() => void liveCall.toggleChatMic()}
      onOpenLiveCall={liveCall.handleOpenLiveCall}
    />
  );

  const isHeroChat = subTab === 'chat' && messages.length === 0;
  const isPixel = options.visualTheme === 'pixel';

  return (
    <div
      className={`ai-studio-shell ${isPixel ? 'is-pixel-studio' : ''} ${!sidebarOpen ? 'is-sidebar-collapsed' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Práctica IA"
    >
      {sidebarOpen ? (
        <AiSidebar
          activeDeckId={activeDeckId}
          builtinCardsCount={builtinCards.length}
          customDecks={customDecks}
          aiConfig={aiConfig}
          options={options}
          subtitleSessionsCount={subs.subtitleSessions.length}
          aiReady={aiReady}
          aiConnDotState={aiConnDotState}
          aiConnSidebarLabel={aiConnSidebarLabel}
          aiConnSidebarBadge={aiConnSidebarBadge}
          sttLoadingLabel={sttLoadingLabel}
          modelQuota={modelQuota}
          contextUsage={contextUsage}
          chatUsageSummary={chatUsageSummary}
          busy={chatStream.busy}
          liveGenStats={chatStream.liveGenStats}
          sessions={sessions}
          activeSessionId={activeSessionId}
          onCollapse={() => setSidebarOpen(false)}
          onNewChat={handleNewChat}
          onChangeDeckId={onChangeDeckId}
          onUpdateAiPrefs={(patch, opts) => {
            if (opts?.resetSessionPrompt) sessionPromptRef.current = null;
            void updateAiPrefs(patch);
          }}
          onToggleWebSearch={toggleWebSearch}
          onOpenSubtitleHistory={() => setSubHistoryOpen(true)}
          onOpenConnectModal={openConnectModal}
          onUpdateOptions={onUpdateOptions}
          onOpenSession={handleOpenSession}
          onDeleteSession={handleDeleteSession}
        />
      ) : null}

      <div className="ai-main-stage">
        <div className="ai-ink-halo" aria-hidden="true" />

        <header className="ai-topbar">
          <div className="ai-topbar-left">
            {!sidebarOpen ? (
              <button
                type="button"
                className="ai-rail-icon-btn"
                title="Mostrar barra lateral"
                aria-label="Mostrar barra lateral"
                onClick={() => {
                  soundEngine.playHover();
                  setSidebarOpen(true);
                }}
              >
                ◧
              </button>
            ) : null}
            <button
              type="button"
              className="ai-top-back-btn"
              onClick={() => {
                soundEngine.playCancel();
                stopChatDictationRef.current?.(false);
                stopCallResources();
                onClose();
              }}
            >
              ← Atrás
            </button>
          </div>

          <div className="ai-topbar-right">
            <span
              className={`ai-top-usage-pill ${chatStream.busy && chatStream.liveGenStats ? 'is-live' : ''}`}
              title={`Contexto disponible: ${contextUsage.available.toLocaleString()} / ${contextUsage.maxWin.toLocaleString()} tok · Usados en chat: ${chatUsageSummary.totalTokens.toLocaleString()} tok (entrada ${chatUsageSummary.inputTokens.toLocaleString()} / salida ${chatUsageSummary.outputTokens.toLocaleString()}) · Costo: ${
                modelQuota.isLocal ? '$0.00 (Local)' : formatUsdCost(chatUsageSummary.costUsd)
              }`}
            >
              {chatStream.busy && chatStream.liveGenStats ? (
                <>
                  <span className="ai-live-dot" aria-hidden="true" />
                  <span>
                    {formatDurationSec(chatStream.liveGenStats.elapsedMs)} · ~
                    {chatStream.liveGenStats.estOutputTokens} tok
                  </span>
                </>
              ) : (
                <span>
                  {formatTokenCount(contextUsage.available)} disp ·{' '}
                  {formatTokenCount(chatUsageSummary.totalTokens)} tok ·{' '}
                  {modelQuota.isLocal ? '$0.00' : formatUsdCost(chatUsageSummary.costUsd)}
                </span>
              )}
            </span>
            <span className="ai-top-deck-pill">{activeDeckName}</span>
            <button
              type="button"
              className="ai-top-config-btn"
              onClick={openConnectModal}
              title={aiConnDotState === 'offline' && aiReady ? 'Servidor local apagado' : undefined}
            >
              {aiReady ? (
                <span
                  className={`ai-ready-dot ${
                    aiConnDotState === 'offline'
                      ? 'is-offline'
                      : aiConnDotState === 'checking'
                        ? 'is-checking'
                        : ''
                  }`}
                  aria-hidden="true"
                />
              ) : null}
              <span>
                {!aiReady
                  ? 'Conectar IA'
                  : aiConnDotState === 'offline'
                    ? `${shortModelLabel(aiConfig.model)} (off)`
                    : shortModelLabel(aiConfig.model)}
              </span>
            </button>
            <div className="ai-top-profile-pill">
              <HankoSeal seal={activeProfile?.seal ?? DEFAULT_SEAL} size={22} />
              <strong>{activeProfile?.name ?? 'Perfil'}</strong>
            </div>
          </div>
        </header>

        {chatStream.errorMsg ? (
          <div className="import-banner is-error ai-studio-err">{chatStream.errorMsg}</div>
        ) : null}

        {isHeroChat ? (
          <AiChatHero
            subtitleNode={renderGlossedJapanese(
              '{今日|きょう}は{何|なに}を{練習|れんしゅう}しましょうか？',
              false,
            )}
            composer={renderPillComposer(false)}
            showConnectPill={!aiReady}
            onOpenConnectModal={openConnectModal}
          />
        ) : null}

        {subTab === 'chat' && !isHeroChat ? (
          <main className="ai-conversation-wrap">
            <div
              className="ai-chat-feed is-studio-feed"
              ref={chatFeedRef}
              onScroll={(e) =>
                handleFeedScroll(
                  e.currentTarget,
                  chatPinnedRef,
                  chatLastScrollTopRef,
                  chatProgrammaticScrollRef,
                  setChatUnpinned,
                )
              }
              onWheel={(e) => {
                if (e.deltaY < 0) {
                  chatPinnedRef.current = false;
                  setChatUnpinned(true);
                }
              }}
            >
              {messages.map((m, idx) => renderConversationMessage(m, idx))}
              {chatStream.busy &&
              (!chatStream.streamingMsgId ||
                !messages.some((m) => m.id === chatStream.streamingMsgId && m.annotatedJa)) ? (
                chatStream.researchProgress ? (
                  <div className="ai-research-live-card" aria-live="polite">
                    <div className="ai-progress-head">
                      <span className="ai-progress-status">
                        {aiConfig.webSearchEnabled ||
                        chatStream.researchProgress.queries.length > 0 ? (
                          <IconWifi online />
                        ) : (
                          <span className="ai-live-dot" aria-hidden="true" />
                        )}
                        <span>{chatStream.researchProgress.stageLabel}</span>
                      </span>
                      <span className="ai-progress-right">
                        {aiConfig.thinkingLevel === 'ultra' ? (
                          <button
                            type="button"
                            className="ai-progress-btn"
                            onClick={() => {
                              soundEngine.playConfirm();
                              chatStream.skipResearchToAnswerRef.current = true;
                            }}
                            title="Dejar de investigar y responder ya con lo leído"
                          >
                            Responder ya
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="ai-progress-btn is-stop"
                          onClick={chatStream.stopGenerationGracefully}
                        >
                          <IconStop />
                          <span>Detener</span>
                        </button>
                      </span>
                    </div>
                    {chatStream.researchProgress.queries.length > 0 ? (
                      <div className="ai-research-meta">
                        Ronda {chatStream.researchProgress.round}/
                        {chatStream.researchProgress.totalRounds} ·{' '}
                        {chatStream.researchProgress.queries.length} consultas ·{' '}
                        {chatStream.researchProgress.pagesRead} fuente(s) leídas
                      </div>
                    ) : null}
                  </div>
                ) : aiConfig.webSearchEnabled && chatStream.webSearchingQuery ? (
                  <div className="ai-thinking-pill is-web">
                    <IconWifi online />
                    <span>{chatStream.webSearchingQuery}</span>
                  </div>
                ) : (
                  <div className="ai-thinking-pill">Pensando en japonés…</div>
                )
              ) : null}
            </div>

            <div className="ai-composer-anchor is-docked">
              {chatUnpinned && (chatStream.busy || Boolean(chatStream.streamingMsgId)) ? (
                <button
                  type="button"
                  className="ai-scroll-anchor-btn"
                  onClick={() => {
                    chatPinnedRef.current = true;
                    setChatUnpinned(false);
                    scrollFeedToBottom(
                      chatFeedRef.current,
                      chatLastScrollTopRef,
                      chatProgrammaticScrollRef,
                    );
                  }}
                >
                  ↓ Seguir respuesta
                </button>
              ) : null}
              {renderPillComposer(true)}
              {!aiReady ? (
                <div className="ai-mode-pills-row" aria-label="Conexión de IA">
                  <button
                    type="button"
                    className="ai-mode-pill ai-hero-connect-pill"
                    onClick={openConnectModal}
                  >
                    Conectar IA →
                  </button>
                </div>
              ) : null}
            </div>
          </main>
        ) : null}

        {subTab === 'call' ? (
          <AiLiveCallView
            messages={messages}
            renderMessage={renderConversationMessage}
            callPhase={liveCall.callPhase}
            micLevel={liveCall.micLevel}
            busy={chatStream.busy}
            streamingMsgId={chatStream.streamingMsgId}
            aiReady={aiReady}
            aiConfig={aiConfig}
            researchProgress={chatStream.researchProgress}
            webSearchingQuery={chatStream.webSearchingQuery}
            liveHeardPreview={liveCall.liveHeardPreview}
            callMicLive={liveCall.callMicLive}
            callMicMuted={liveCall.callMicMuted}
            callMicNotice={liveCall.callMicNotice}
            callScreenOn={media.callScreenOn}
            callScreenExpanded={media.callScreenExpanded}
            callScreenHasAudio={media.callScreenHasAudio}
            callScreenSources={media.callScreenSources}
            callScreenNotice={media.callScreenNotice}
            callCameraOn={media.callCameraOn}
            callCameraExpanded={media.callCameraExpanded}
            callCameraDevices={media.callCameraDevices}
            callCameraNotice={media.callCameraNotice}
            callScreenSubsOn={subs.callScreenSubsOn}
            callScreenAiContextOn={subs.callScreenAiContextOn}
            callScreenReadEsSubsOn={subs.callScreenReadEsSubsOn}
            callSubOverlayOn={subs.callSubOverlayOn}
            callSubHistoryRecordOn={subs.callSubHistoryRecordOn}
            screenSubCurrent={subs.screenSubCurrent}
            screenSubHistory={subs.screenSubHistory}
            screenSubViewOffset={subs.screenSubViewOffset}
            screenSubListeningLive={subs.screenSubListeningLive}
            screenSubAudioActive={subs.screenSubAudioActive}
            screenSubMusicActive={subs.screenSubMusicActive}
            screenSubAiStatus={subs.screenSubAiStatus}
            screenSubRefining={subs.screenSubRefining}
            screenSubRefined={subs.screenSubRefined}
            screenSubCopied={subs.screenSubCopied}
            subtitleSessionsCount={subs.subtitleSessions.length}
            screenObsActive={media.screenObsActive}
            screenObsElapsedSec={media.screenObsElapsedSec}
            screenObsTargetSec={media.screenObsTargetSec}
            screenObsPickerOpen={media.screenObsPickerOpen}
            callInputText={liveCall.callInputText}
            screenVideoRef={media.screenVideoRef}
            cameraVideoRef={media.cameraVideoRef}
            callFeedRef={callFeedRef}
            callInputRef={callInputRef}
            modelSelectorNode={renderModelSelector('up')}
            renderGlossedJapanese={renderGlossedJapanese}
            renderSubtitleJapanese={renderSubtitleJapanese}
            onFeedScroll={(el) =>
              handleFeedScroll(el, callPinnedRef, callLastScrollTopRef, callProgrammaticScrollRef)
            }
            onFeedWheelUp={() => {
              callPinnedRef.current = false;
            }}
            onBargeIn={liveCall.handleBargeIn}
            onDemoOral={() => void chatStream.sendTurn({ kind: 'call', demoMode: true })}
            onCycleScreenSource={media.cycleCallScreenSource}
            onToggleScreenExpanded={() => media.setCallScreenExpanded((v) => !v)}
            onStopScreenShare={media.stopScreenShareResources}
            onToggleScreenSubtitles={subs.toggleScreenSubtitles}
            onOpenSubtitleHistory={() => setSubHistoryOpen(true)}
            onFinishScreenObservation={() => void media.finishScreenObservationAndAnalyze()}
            onCancelScreenObservation={media.cancelScreenObservation}
            onToggleScreenObsPicker={() => media.setScreenObsPickerOpen((v) => !v)}
            onStartScreenObservation={(targetSec, goal) => {
              media.setScreenObsPickerOpen(false);
              media.startScreenObservation(targetSec, goal);
            }}
            onCycleCamera={() => void media.cycleCallCamera()}
            onToggleCameraExpanded={() => media.setCallCameraExpanded((v) => !v)}
            onStopCamera={media.stopCameraResources}
            onToggleReadEsSubs={() => subs.setCallScreenReadEsSubsOn((v) => !v)}
            onToggleAiContextSubs={() => subs.setCallScreenAiContextOn((v) => !v)}
            onToggleSubOverlay={() => subs.setCallSubOverlayOn((v) => !v)}
            onToggleSubHistoryRecord={subs.toggleSubHistoryRecord}
            onStepSubBack={() =>
              subs.setScreenSubViewOffset((o) => Math.min(subs.screenSubHistory.length, o + 1))
            }
            onStepSubForward={() => subs.setScreenSubViewOffset((o) => Math.max(0, o - 1))}
            onCopySubtitle={(text) => void subs.copyDisplayedSubtitle(text)}
            onAskSubtitle={(text) => {
              void chatStream.sendTurn({
                kind: 'call',
                userText: `Explícame en detalle esta frase del video: «${text}»`,
                demoMode: !aiReady,
              });
            }}
            onCallInputChange={liveCall.setCallInputText}
            onSendCallText={liveCall.handleSendCallText}
            onToggleNoiseSuppression={liveCall.toggleNoiseSuppression}
            onToggleScreenShare={() => void media.toggleCallScreenShare()}
            onToggleCamera={() => void media.toggleCallCamera()}
            onToggleMicMute={liveCall.toggleCallMicMute}
            onHangUp={liveCall.handleHangUp}
          />
        ) : null}
      </div>

      {configOpen ? (
        <AiSetupWizard
          setupTrack={setupTrack}
          draftConfig={draftConfig}
          showApiKey={showApiKey}
          availableModels={availableModels}
          scanningLocal={scanningLocal}
          localServers={localServers}
          detectedProvider={detectedProvider}
          showAdvanced={showAdvanced}
          loadingModels={loadingModels}
          testingConn={testingConn}
          connStatus={connStatus}
          detectingKey={detectingKey}
          refreshingProviderId={refreshingProviderId}
          promptCustomUrl={promptCustomUrl}
          onClose={() => setConfigOpen(false)}
          onSelectSetupTrack={handleSelectSetupTrack}
          onDraftConfigChange={setDraftConfig}
          onSetSetupTrack={setSetupTrack}
          onSetDetectedProvider={setDetectedProvider}
          onSetConnStatus={setConnStatus}
          onToggleShowApiKey={() => setShowApiKey((v) => !v)}
          onPasteApiKey={() => void handlePasteApiKey()}
          onScanLocal={() => void handleScanLocal()}
          onToggleShowAdvanced={() => setShowAdvanced((v) => !v)}
          onLoadModels={() => void handleLoadModels()}
          onTestConnection={() => void handleTestConnection()}
          onSaveConfig={() => void handleSaveConfig()}
          onSmartConnectKey={(k, u) => void handleSmartConnectKey(k, u)}
          onRefreshProviderModels={(p) => void handleRefreshProviderModels(p)}
          onRemoveProviderKey={handleRemoveProviderKey}
          onSelectProviderModel={handleSelectProviderModel}
          onConnectCustomProvider={(u, k, n) => void handleConnectCustomProvider(u, k, n)}
          onRefreshCustomProvider={(id) => void handleRefreshCustomProvider(id)}
          onRemoveCustomProvider={handleRemoveCustomProvider}
          onSelectCustomProviderModel={handleSelectCustomProviderModel}
        />
      ) : null}

      {subHistoryOpen ? (
        <SubtitleHistoryModal
          sessions={subs.subtitleSessions}
          aiConfig={aiConfig}
          allCards={allVocabCardsForSub}
          srsMap={activeProfile?.srsMap}
          renderJaLine={(text) => renderGlossedJapanese(text, false)}
          onRenameSession={subs.renameSubtitleSession}
          onDeleteSession={subs.deleteSubtitleSession}
          onDeleteLine={subs.deleteSubtitleLine}
          onSaveDeck={onSaveCustomDeck}
          onPracticeDeck={onPracticeCustomDeck}
          historyRecordEnabled={subs.callSubHistoryRecordOn}
          onToggleHistoryRecord={subs.toggleSubHistoryRecord}
          onOpenConnectAi={() => {
            setSubHistoryOpen(false);
            openConnectModal();
          }}
          onClose={() => setSubHistoryOpen(false)}
        />
      ) : null}

      {hoveredWordTip ? (
        <div
          className={`ai-word-floating-tip ${hoveredWordTip.flipBelow ? 'is-below' : ''} ${hoveredWordTip.isParticle ? 'is-particle-tip' : ''}`}
          style={{ left: `${hoveredWordTip.x}px`, top: `${hoveredWordTip.y}px` }}
          role="tooltip"
        >
          {hoveredWordTip.isParticle ? (
            <span className="ai-word-tip-tag">Partícula</span>
          ) : hoveredWordTip.isGrammar ? (
            <span className="ai-word-tip-tag is-grammar">Gramática</span>
          ) : hoveredWordTip.hasKanji && hoveredWordTip.reading ? (
            <span className="ai-word-tip-furi" lang="ja">
              {hoveredWordTip.reading}
            </span>
          ) : null}
          {hoveredWordTip.meaningEs ? (
            <span className="ai-word-tip-es">{hoveredWordTip.meaningEs}</span>
          ) : hoveredWordTip.isLoading ? (
            <span className="ai-word-tip-es">Buscando…</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
