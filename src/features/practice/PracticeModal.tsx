import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getBlockContextForCard,
  pickNextAdaptiveCard,
  type AdaptivePickResult,
} from '../../core/adaptiveScheduler';
import { soundEngine } from '../../core/audio';
import { buildFullSentenceTarget, hasSentenceContext } from '../../core/japaneseInput';
import { buildReverseKanjiReadingMap, matchVoiceAnswer } from '../../core/japaneseVoiceMatch';
import { buildAnswerBlindKanjiLexicon } from '../../core/kanaKanjiDict';
import { isFirstEncounterInMode, recordSrsOutcome } from '../../core/srs';
import { loadCardSelection, saveCardSelection } from '../../core/storage';
import { usePracticeVoiceAnswer } from '../../hooks/usePracticeVoiceAnswer';
import type {
  AppOptions,
  CardOutcomeTelemetry,
  CustomDeck,
  PracticeCard,
  PracticeMode,
  Profile,
  SrsProgressMap,
} from '../../types/app';
import { PracticeAnswerBox } from './PracticeAnswerBox';
import { PracticeHeader } from './PracticeHeader';
import { PracticeStageCard } from './PracticeStageCard';
import {
  buildDeck,
  buildEligiblePool,
  computeClozeBlankText,
  formatIntervalFeedbackHint,
  isEditableTarget,
  sanitizePromptNote,
  shouldShowCardFurigana,
  type CardPhase,
  type PracticeView,
  type VoiceFeedback,
} from './practiceUtils';
import { usePracticeAudio } from './usePracticeAudio';
import { usePracticeIme } from './usePracticeIme';

const PracticeCardSelector = lazy(() =>
  import('../../components/PracticeCardSelector').then((m) => ({
    default: m.PracticeCardSelector,
  })),
);
const PracticeSummaryView = lazy(() =>
  import('./PracticeSummaryView').then((m) => ({ default: m.PracticeSummaryView })),
);

export interface PracticeModalProps {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  srsWordIds?: string[] | null;
  isTimeSrsSession?: boolean;
  onUpdateOptions: (next: AppOptions) => void;
  onChangeDeckId: (deckId: string) => void;
  onClose: () => void;
  onRecordCardOutcome: (
    cardId: string,
    isCorrect: boolean,
    telemetry?: CardOutcomeTelemetry,
  ) => Promise<void>;
}

export const PracticeModal: React.FC<PracticeModalProps> = ({
  activeProfile,
  builtinCards,
  customDecks,
  activeDeckId,
  options,
  srsWordIds,
  isTimeSrsSession = false,
  onUpdateOptions,
  onChangeDeckId,
  onClose,
  onRecordCardOutcome,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel
    ? './assets/pixel/bg_kotobako.png'
    : './assets/sumie/bg_pizarron_sumie.png';
  const deskBackdropBg = isPixel
    ? './assets/pixel/bg_kotobako.png'
    : options.visualTheme === 'indigo_night'
      ? './assets/sumie/bg_menu_indigo.png'
      : options.visualTheme === 'sumie_dark'
        ? './assets/sumie/bg_menu_dark.png'
        : options.visualTheme === 'sakura_warm'
          ? './assets/sumie/bg_menu_sumie.png'
          : './assets/sumie/bg_pizarron_sumie.png';
  const isSrsMode = Boolean(srsWordIds && srsWordIds.length > 0);
  const isAdaptiveMode = !isSrsMode && options.orderMode === 'adaptive';
  const isTabletMode = options.inputMode === 'tablet';
  const isListeningMode = options.practiceMode === 'listening';
  const [listeningScope, setListeningScope] = useState<'word' | 'sentence'>('word');
  const [voiceFeedback, setVoiceFeedback] = useState<VoiceFeedback | null>(null);
  const voiceHandlerRef = useRef<((heard: string) => void) | null>(null);

  const isSentenceMode =
    options.practiceMode === 'sentence' || (isListeningMode && listeningScope === 'sentence');
  const isClozeMode = options.practiceMode === 'cloze';
  const isWordMode = options.practiceMode === 'word';

  const sourceCards = useMemo(() => {
    if (isSrsMode) {
      const idSet = new Set(srsWordIds ?? []);
      const allPool = [...builtinCards, ...customDecks.flatMap((d) => d.cards)];
      return allPool.filter((c) => idSet.has(c.id));
    }
    if (activeDeckId === 'builtin') return builtinCards;
    const found = customDecks.find((d) => d.id === activeDeckId);
    return found ? found.cards : builtinCards;
  }, [activeDeckId, builtinCards, customDecks, isSrsMode, srsWordIds]);

  const activeDeckName = useMemo(() => {
    if (isSrsMode) return isTimeSrsSession ? 'Repaso SRS' : 'Práctica seleccionada';
    if (activeDeckId === 'builtin') return 'Mazo integrado';
    return customDecks.find((d) => d.id === activeDeckId)?.name ?? 'Mazo integrado';
  }, [activeDeckId, customDecks, isSrsMode, isTimeSrsSession]);

  const [view, setView] = useState<PracticeView>(() =>
    isSrsMode || !options.showWordSelector ? 'session' : 'selector',
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    isSrsMode ? [...(srsWordIds ?? [])] : [],
  );
  const [deck, setDeck] = useState<PracticeCard[]>(() =>
    buildDeck(
      sourceCards,
      options,
      activeDeckId,
      false,
      isSrsMode ? (srsWordIds ?? []) : undefined,
    ),
  );
  const [adaptivePick, setAdaptivePick] = useState<AdaptivePickResult | null>(() => {
    if (isSrsMode || options.orderMode !== 'adaptive') return null;
    const pool = buildEligiblePool(sourceCards, options, activeDeckId);
    return pickNextAdaptiveCard(
      pool,
      activeProfile?.srsMap ?? {},
      activeProfile?.studyStep ?? 0,
      null,
      options.practiceMode,
    );
  });
  const [liveSrsMap, setLiveSrsMap] = useState<SrsProgressMap>(() => ({
    ...(activeProfile?.srsMap ?? {}),
  }));
  const [sessionStepsDone, setSessionStepsDone] = useState(0);
  const [lastIntervalHint, setLastIntervalHint] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [rawInput, setRawInput] = useState('');
  const [phase, setPhase] = useState<CardPhase>('typing');
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [skippedCards, setSkippedCards] = useState<PracticeCard[]>([]);
  const [roundDone, setRoundDone] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [clickPulse, setClickPulse] = useState(false);
  const [wrongAttempts, setWrongAttempts] = useState(0);
  const [wrongShake, setWrongShake] = useState(false);
  const [cardTurnSeq, setCardTurnSeq] = useState(0);

  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  const liveSrsRef = useRef<SrsProgressMap>({ ...(activeProfile?.srsMap ?? {}) });
  const liveStepRef = useRef<number>(activeProfile?.studyStep ?? 0);
  const lastCardIdRef = useRef<string | null>(null);
  const consecutiveReviewsRef = useRef<number>(0);
  const cardShownAtRef = useRef<number>(performance.now());
  const rebuildSigRef = useRef(
    `${activeDeckId}|${options.deckScope}|${options.orderMode}|${options.roundSize}`,
  );
  const profileSeedRef = useRef<{ id: string | null; srsMap?: SrsProgressMap; studyStep?: number }>(
    {
      id: activeProfile?.id ?? null,
      srsMap: activeProfile?.srsMap,
      studyStep: activeProfile?.studyStep,
    },
  );

  useEffect(() => {
    const nextId = activeProfile?.id ?? null;
    if (profileSeedRef.current.id === nextId) return;
    profileSeedRef.current = {
      id: nextId,
      srsMap: activeProfile?.srsMap,
      studyStep: activeProfile?.studyStep,
    };
    const nextMap = { ...(activeProfile?.srsMap ?? {}) };
    liveSrsRef.current = nextMap;
    liveStepRef.current = activeProfile?.studyStep ?? 0;
    setLiveSrsMap(nextMap);
  }, [activeProfile?.id, activeProfile?.srsMap, activeProfile?.studyStep]);

  const eligibleOrderedPool = useMemo(
    () => buildEligiblePool(sourceCards, options, activeDeckId, selectedIds),
    [activeDeckId, options, selectedIds, sourceCards],
  );

  const adaptivePool = useMemo(
    () => (isAdaptiveMode ? eligibleOrderedPool : []),
    [eligibleOrderedPool, isAdaptiveMode],
  );

  const defaultDeckCount = useMemo(
    () => buildDeck(sourceCards, options, activeDeckId).length,
    [activeDeckId, options, sourceCards],
  );
  const currentCard = isAdaptiveMode ? adaptivePick?.card : deck[index];
  const hasKanji = Boolean(currentCard?.kanji && currentCard.kanji !== currentCard.kana);
  const sentenceTarget = useMemo(
    () => (currentCard ? buildFullSentenceTarget(currentCard) : null),
    [currentCard],
  );
  const canListenSentence = Boolean(sentenceTarget);
  const activeListeningSentence =
    isListeningMode && listeningScope === 'sentence' && canListenSentence;
  const isFirstEncounter = useMemo(() => {
    if (!currentCard || isSrsMode || isListeningMode) return false;
    return isFirstEncounterInMode(liveSrsMap[currentCard.id], isSentenceMode);
  }, [currentCard, isListeningMode, isSentenceMode, isSrsMode, liveSrsMap]);

  const reverseKanjiMap = useMemo(
    () => buildReverseKanjiReadingMap(builtinCards, customDecks),
    [builtinCards, customDecks],
  );
  const kanjiLexicon = useMemo(
    () => buildAnswerBlindKanjiLexicon(builtinCards, customDecks),
    [builtinCards, customDecks],
  );

  const {
    isCardAudioPlaying,
    playCardAudioTracked,
    playFirstEncounterAudio,
    playCurrentListeningAudio,
  } = usePracticeAudio({
    view,
    roundDone,
    phase,
    currentCard,
    isFirstEncounter,
    isListeningMode,
    isSentenceMode,
    activeListeningSentence,
    sentenceTarget,
    autoVoice: options.autoVoice,
  });

  // Si la tarjeta actual no tiene oración y estaba seleccionado "Oración", volver a "Palabra"
  useEffect(() => {
    if (isListeningMode && listeningScope === 'sentence' && currentCard && !canListenSentence) {
      setListeningScope('word');
    }
  }, [canListenSentence, currentCard, isListeningMode, listeningScope]);

  const {
    resetImeState,
    liveConverted,
    liveImeResult,
    selectImeCandidate,
    cycleImeCandidate,
    commitTrailingPendingN,
    handleSentenceRawChange,
    handleWordRawChange,
    checkCurrentInput,
    setSingleKanaReady,
  } = usePracticeIme({
    currentCard,
    practiceMode: options.practiceMode,
    rawInput,
    setRawInput,
    isSentenceMode,
    isTabletMode,
    phase,
    kanjiLexicon,
  });

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  const resetRoundState = useCallback(
    (nextDeck: PracticeCard[]) => {
      clearAdvanceTimer();
      setDeck(nextDeck);
      setIndex(0);
      setRawInput('');
      setPhase('typing');
      setWrongAttempts(0);
      setWrongShake(false);
      setCorrectCount(0);
      setStreak(0);
      setBestStreak(0);
      setSkippedCards([]);
      setRoundDone(false);
      setSessionStepsDone(0);
      setLastIntervalHint(null);
      setCardTurnSeq((n) => n + 1);
      resetImeState();
      lastCardIdRef.current = null;
      cardShownAtRef.current = performance.now();
    },
    [clearAdvanceTimer, resetImeState],
  );

  const startAdaptiveRound = useCallback(
    (optsForRound: AppOptions, customIds?: string[]) => {
      clearAdvanceTimer();
      const pool = buildEligiblePool(sourceCards, optsForRound, activeDeckId, customIds);
      const firstPick = pickNextAdaptiveCard(
        pool,
        liveSrsRef.current,
        liveStepRef.current,
        null,
        optsForRound.practiceMode,
      );
      setAdaptivePick(firstPick);
      setDeck(pool);
      setIndex(0);
      setRawInput('');
      setPhase('typing');
      setWrongAttempts(0);
      setWrongShake(false);
      setCorrectCount(0);
      setStreak(0);
      setBestStreak(0);
      setSkippedCards([]);
      setRoundDone(false);
      setSessionStepsDone(0);
      setLastIntervalHint(null);
      setCardTurnSeq((n) => n + 1);
      resetImeState();
      lastCardIdRef.current = null;
      cardShownAtRef.current = performance.now();
    },
    [activeDeckId, clearAdvanceTimer, resetImeState, sourceCards],
  );

  const selectionHydrateRef = useRef<{
    options: AppOptions;
    sourceCards: PracticeCard[];
    isAdaptiveMode: boolean;
    startAdaptiveRound: typeof startAdaptiveRound;
    resetRoundState: typeof resetRoundState;
  }>({ options, sourceCards, isAdaptiveMode, startAdaptiveRound, resetRoundState });
  useEffect(() => {
    selectionHydrateRef.current = {
      options,
      sourceCards,
      isAdaptiveMode,
      startAdaptiveRound,
      resetRoundState,
    };
  }, [isAdaptiveMode, options, resetRoundState, sourceCards, startAdaptiveRound]);

  useEffect(() => {
    if (isSrsMode) return;
    let cancelled = false;
    loadCardSelection(activeProfile?.id, activeDeckId)
      .then((ids) => {
        if (cancelled) return;
        selectedIdsRef.current = ids;
        setSelectedIds(ids);
        const latest = selectionHydrateRef.current;
        if (!latest.options.showWordSelector && ids.length > 0) {
          if (latest.isAdaptiveMode) {
            latest.startAdaptiveRound(latest.options, ids);
          } else {
            latest.resetRoundState(
              buildDeck(latest.sourceCards, latest.options, activeDeckId, false, ids),
            );
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeDeckId, activeProfile?.id, isSrsMode]);

  useEffect(() => {
    const sig = `${activeDeckId}|${options.deckScope}|${options.orderMode}|${options.roundSize}`;
    if (sig === rebuildSigRef.current) return;
    rebuildSigRef.current = sig;
    if (!isSrsMode) {
      if (options.orderMode === 'adaptive') {
        startAdaptiveRound(options, selectedIdsRef.current);
      } else {
        setAdaptivePick(null);
        resetRoundState(
          buildDeck(sourceCards, options, activeDeckId, false, selectedIdsRef.current),
        );
      }
    }
  }, [activeDeckId, isSrsMode, options, resetRoundState, sourceCards, startAdaptiveRound]);

  const handleSelectedIdsChange = useCallback(
    (nextIds: string[]) => {
      selectedIdsRef.current = nextIds;
      setSelectedIds(nextIds);
      if (!isSrsMode) {
        saveCardSelection(nextIds, activeProfile?.id, activeDeckId).catch(() => {});
      }
    },
    [activeDeckId, activeProfile?.id, isSrsMode],
  );

  const handleStartFromSelector = useCallback(() => {
    if (options.orderMode === 'adaptive' && !isSrsMode) {
      const pool = buildEligiblePool(sourceCards, options, activeDeckId, selectedIdsRef.current);
      if (pool.length === 0) return;
      startAdaptiveRound(options, selectedIdsRef.current);
      setView('session');
      return;
    }
    const nextDeck = buildDeck(sourceCards, options, activeDeckId, false, selectedIdsRef.current);
    if (nextDeck.length === 0) return;
    resetRoundState(nextDeck);
    setView('session');
  }, [activeDeckId, isSrsMode, options, resetRoundState, sourceCards, startAdaptiveRound]);

  const handleQuickModeChange = (mode: PracticeMode) => {
    if (mode === options.practiceMode) return;
    soundEngine.playHover();
    const nextOpts = { ...options, practiceMode: mode };
    onUpdateOptions(nextOpts);

    if (isSrsMode) {
      clearAdvanceTimer();
      setRawInput('');
      setPhase('typing');
      setWrongAttempts(0);
      setWrongShake(false);
      setLastIntervalHint(null);
      setCardTurnSeq((n) => n + 1);
      resetImeState();
      cardShownAtRef.current = performance.now();
      return;
    }

    const sig = `${activeDeckId}|${nextOpts.deckScope}|${nextOpts.orderMode}|${nextOpts.roundSize}`;
    rebuildSigRef.current = sig;

    if (view !== 'session' || roundDone) {
      if (nextOpts.orderMode === 'adaptive') {
        startAdaptiveRound(nextOpts, selectedIdsRef.current);
      } else {
        resetRoundState(
          buildDeck(sourceCards, nextOpts, activeDeckId, false, selectedIdsRef.current),
        );
      }
      return;
    }

    // Preservar progreso, racha y botón Resumen al cambiar de modo en medio de la sesión
    clearAdvanceTimer();
    setRawInput('');
    setPhase('typing');
    setWrongAttempts(0);
    setWrongShake(false);
    setLastIntervalHint(null);
    setCardTurnSeq((n) => n + 1);
    resetImeState();
    cardShownAtRef.current = performance.now();

    if (nextOpts.orderMode === 'adaptive') {
      const nextPool = buildEligiblePool(
        sourceCards,
        nextOpts,
        activeDeckId,
        selectedIdsRef.current,
      );
      setDeck(nextPool);
      const keepCard = currentCard ? (nextPool.find((c) => c.id === currentCard.id) ?? null) : null;
      const basePick = pickNextAdaptiveCard(
        nextPool,
        liveSrsRef.current,
        liveStepRef.current,
        null,
        nextOpts.practiceMode,
      );
      if (keepCard && basePick) {
        const blockCtx = getBlockContextForCard(nextPool, keepCard.id);
        setAdaptivePick({
          ...basePick,
          card: keepCard,
          cardBlockNumber: blockCtx?.blockNumber ?? basePick.cardBlockNumber,
        });
      } else {
        setAdaptivePick(basePick);
      }
      return;
    }

    const nextDeck = buildDeck(sourceCards, nextOpts, activeDeckId, false, selectedIdsRef.current);
    setDeck(nextDeck);
    const keepIdx = currentCard ? nextDeck.findIndex((c) => c.id === currentCard.id) : -1;
    setIndex(keepIdx >= 0 ? keepIdx : 0);
  };

  const advanceToNext = useCallback(() => {
    clearAdvanceTimer();
    setLastIntervalHint(null);
    if (isAdaptiveMode) {
      const nextDone = sessionStepsDone + 1;
      setSessionStepsDone(nextDone);
      if (options.roundSize > 0 && nextDone >= options.roundSize) {
        setRoundDone(true);
        return;
      }
      const prevId = currentCard?.id ?? lastCardIdRef.current;
      lastCardIdRef.current = prevId ?? null;
      const nextPick = pickNextAdaptiveCard(
        adaptivePool,
        liveSrsRef.current,
        liveStepRef.current,
        prevId ?? null,
        options.practiceMode,
        consecutiveReviewsRef.current,
      );
      if (!nextPick) {
        setAdaptivePick(null);
        setRoundDone(true);
        return;
      }
      if (nextPick.reason === 'block_new' || nextPick.reason === 'block_drill') {
        consecutiveReviewsRef.current = 0;
      } else {
        consecutiveReviewsRef.current += 1;
      }
      setAdaptivePick(nextPick);
      setRawInput('');
      setPhase('typing');
      setWrongAttempts(0);
      setWrongShake(false);
      setCardTurnSeq((n) => n + 1);
      resetImeState();
      cardShownAtRef.current = performance.now();
      return;
    }
    if (index + 1 >= deck.length) {
      setRoundDone(true);
      return;
    }
    setIndex((i) => i + 1);
    setRawInput('');
    setPhase('typing');
    setWrongAttempts(0);
    setWrongShake(false);
    setCardTurnSeq((n) => n + 1);
    resetImeState();
    cardShownAtRef.current = performance.now();
  }, [
    adaptivePool,
    clearAdvanceTimer,
    currentCard?.id,
    deck.length,
    index,
    isAdaptiveMode,
    options.practiceMode,
    options.roundSize,
    resetImeState,
    sessionStepsDone,
  ]);

  useEffect(() => {
    return () => {
      clearAdvanceTimer();
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    };
  }, [clearAdvanceTimer]);

  const triggerWrongShake = useCallback(() => {
    if (options.disableScreenShake) return;
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    setWrongShake(false);
    window.requestAnimationFrame(() => {
      setWrongShake(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setWrongShake(false);
        shakeTimerRef.current = null;
      }, 480);
    });
  }, [options.disableScreenShake]);

  const triggerClickPulse = useCallback(() => {
    if (options.disableFlashingEffects) return;
    if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    setClickPulse(false);
    window.requestAnimationFrame(() => {
      setClickPulse(true);
      pulseTimerRef.current = window.setTimeout(() => {
        setClickPulse(false);
        pulseTimerRef.current = null;
      }, 360);
    });
  }, [options.disableFlashingEffects]);

  useEffect(() => {
    if (view === 'session' && !isTabletMode && !roundDone && phase === 'typing') {
      inputRef.current?.focus();
    }
  }, [index, isTabletMode, phase, roundDone, view]);

  const recordOutcomeSyncAndPersist = useCallback(
    (card: PracticeCard, isCorrect: boolean, attemptsUsed: number) => {
      const responseMs = Math.max(0, Math.round(performance.now() - cardShownAtRef.current));
      const expectedCharCount =
        isSentenceMode && sentenceTarget ? sentenceTarget.kanaSentence.length : card.kana.length;
      const blockCtx = getBlockContextForCard(eligibleOrderedPool, card.id);
      const hasSentence = hasSentenceContext(card);
      const telemetry: CardOutcomeTelemetry = {
        wrongAttempts: attemptsUsed,
        responseMs,
        expectedCharCount,
        isSentenceMode,
        practiceMode: options.practiceMode,
        poolSize: blockCtx?.poolSize ?? eligibleOrderedPool.length,
        hasSentence,
        blockCardIds: blockCtx?.blockCardIds,
        blockHasSentenceMap: blockCtx?.blockHasSentenceMap,
        isTimeSrsReview: isTimeSrsSession,
        isFirstEncounterIntro: isFirstEncounter,
      };
      const nowIso = new Date().toISOString();
      const prevStep = liveStepRef.current;
      const prevEntry = liveSrsRef.current[card.id];
      const wasMastered = prevEntry?.status === 'mastered';
      const wasInTimeSrs = Boolean(
        isSentenceMode ? prevEntry?.sentenceTimeSrs : prevEntry?.wordTimeSrs,
      );
      const nextSrs = recordSrsOutcome(
        liveSrsRef.current,
        card.id,
        isCorrect,
        false,
        nowIso,
        prevStep,
        telemetry,
      );
      liveSrsRef.current = nextSrs;
      liveStepRef.current = prevStep + 1;
      setLiveSrsMap(nextSrs);

      const { hint, shouldRequeueCard } = formatIntervalFeedbackHint({
        isFirstEncounter,
        isTimeSrsSession,
        isAdaptiveMode,
        isSentenceMode,
        isCorrect,
        attemptsUsed,
        wasMastered,
        wasInTimeSrs,
        hasSentence,
        updated: nextSrs[card.id],
        nextSrs,
        blockCtx,
      });
      if (hint) setLastIntervalHint(hint);
      if (shouldRequeueCard) setDeck((curr) => [...curr, card]);

      if (activeProfile) {
        onRecordCardOutcome(card.id, isCorrect, telemetry).catch(() => {});
      }
    },
    [
      activeProfile,
      eligibleOrderedPool,
      isAdaptiveMode,
      isFirstEncounter,
      isSentenceMode,
      isTimeSrsSession,
      onRecordCardOutcome,
      options.practiceMode,
      sentenceTarget,
    ],
  );

  const completeSuccess = useCallback(() => {
    if (!currentCard) return;
    setRawInput('');
    resetImeState();
    setPhase('transformed');
    soundEngine.playKanjiTransform();

    if (options.autoVoice) {
      const speakTarget =
        isSentenceMode && sentenceTarget ? sentenceTarget.kanjiSentence : currentCard.kana;
      playCardAudioTracked(
        speakTarget,
        isSentenceMode ? currentCard.customSentenceAudioDataUrl : currentCard.customAudioDataUrl,
      );
    }

    setCorrectCount((c) => c + 1);
    setStreak((s) => {
      const next = s + 1;
      setBestStreak((b) => Math.max(b, next));
      return next;
    });

    recordOutcomeSyncAndPersist(currentCard, true, wrongAttempts);

    clearAdvanceTimer();
    const delayMs = isSentenceMode ? 1900 : 1300;
    advanceTimerRef.current = window.setTimeout(advanceToNext, delayMs);
  }, [
    advanceToNext,
    clearAdvanceTimer,
    currentCard,
    isSentenceMode,
    options.autoVoice,
    playCardAudioTracked,
    recordOutcomeSyncAndPersist,
    resetImeState,
    sentenceTarget,
    wrongAttempts,
  ]);

  const handleTabletConfirmText = useCallback(
    (text: string) => {
      if (phase !== 'typing' || !currentCard || text === '') return;
      const nextRaw = `${rawInput}${text}`;
      if (checkCurrentInput(nextRaw, sentenceTarget)) {
        completeSuccess();
        return;
      }
      soundEngine.playHover();
      setRawInput(nextRaw);
    },
    [checkCurrentInput, completeSuccess, currentCard, phase, rawInput, sentenceTarget],
  );

  const recordVoiceWrongAttempt = useCallback(
    (heardText: string) => {
      if (phase !== 'typing' || !currentCard) return;
      setVoiceFeedback({
        kind: 'wrong',
        text: `Escuché: 「${heardText}」`,
      });
      const nextAttempts = wrongAttempts + 1;
      setWrongAttempts(nextAttempts);
      setRawInput('');
      resetImeState();
      const limit = options.maxAttempts;
      const outOfAttempts = limit > 0 && nextAttempts >= limit;
      soundEngine.playWrong(outOfAttempts);
      triggerWrongShake();
      if (outOfAttempts) {
        setPhase('failed');
        setStreak(0);
        setSkippedCards((prev) =>
          prev.some((w) => w.id === currentCard.id) ? prev : [...prev, currentCard],
        );
        recordOutcomeSyncAndPersist(currentCard, false, nextAttempts);
        clearAdvanceTimer();
        advanceTimerRef.current = window.setTimeout(advanceToNext, isSentenceMode ? 2200 : 1400);
      }
    },
    [
      advanceToNext,
      clearAdvanceTimer,
      currentCard,
      isSentenceMode,
      options.maxAttempts,
      phase,
      recordOutcomeSyncAndPersist,
      resetImeState,
      triggerWrongShake,
      wrongAttempts,
    ],
  );

  const isVoicePaused = view !== 'session' || roundDone || phase !== 'typing' || isCardAudioPlaying;

  const {
    voiceActive,
    voiceMuted,
    voiceState,
    partialText: voicePartialText,
    lastHeardText: voiceLastHeardText,
    voiceError,
    toggleVoiceActive,
    toggleVoiceMute,
    resetStream: resetVoiceStream,
  } = usePracticeVoiceAnswer({
    isPaused: isVoicePaused,
    resetTrigger: `${currentCard?.id ?? 'none'}-${index}-${cardTurnSeq}-${options.practiceMode}`,
    onFinalTranscript: (heard) => {
      voiceHandlerRef.current?.(heard);
    },
  });

  useEffect(() => {
    setVoiceFeedback(null);
  }, [currentCard?.id, index, cardTurnSeq, options.practiceMode]);

  useEffect(() => {
    voiceHandlerRef.current = (heard: string) => {
      if (
        view !== 'session' ||
        roundDone ||
        phase !== 'typing' ||
        !currentCard ||
        isCardAudioPlaying
      ) {
        return;
      }
      const res = matchVoiceAnswer({
        heardText: heard,
        card: currentCard,
        isSentenceMode,
        sentenceTarget,
        reverseMap: reverseKanjiMap,
      });
      if (res.matched) {
        setVoiceFeedback({
          kind: 'ok',
          text: `Por voz ✓ 「${res.matchedDisplay}」`,
        });
        resetVoiceStream();
        completeSuccess();
        return;
      }
      // En Primera vez jamás penalizamos errores
      if (isFirstEncounter) {
        setVoiceFeedback({
          kind: 'noise',
          text: res.isNoise
            ? 'Repítela cuando quieras o sigue con Enter'
            : `Escuché: 「${heard}」 · Inténtala de nuevo o pulsa Enter`,
        });
        return;
      }
      if (res.isNoise) {
        setVoiceFeedback({
          kind: 'noise',
          text: 'No se escuchó claro, dilo de nuevo',
        });
        return;
      }
      recordVoiceWrongAttempt(heard);
    };
  }, [
    completeSuccess,
    currentCard,
    isCardAudioPlaying,
    isFirstEncounter,
    isSentenceMode,
    phase,
    recordVoiceWrongAttempt,
    resetVoiceStream,
    reverseKanjiMap,
    roundDone,
    sentenceTarget,
    view,
  ]);

  const handleSubmitAnswer = useCallback(() => {
    if (phase !== 'typing' || !currentCard || rawInput.trim() === '') return;

    if (checkCurrentInput(rawInput, sentenceTarget)) {
      completeSuccess();
      return;
    }

    const nextAttempts = wrongAttempts + 1;
    setWrongAttempts(nextAttempts);
    setRawInput('');
    resetImeState();

    const limit = options.maxAttempts;
    const outOfAttempts = limit > 0 && nextAttempts >= limit;

    soundEngine.playWrong(outOfAttempts);
    triggerWrongShake();

    if (outOfAttempts) {
      setPhase('failed');
      setStreak(0);
      setSkippedCards((prev) =>
        prev.some((w) => w.id === currentCard.id) ? prev : [...prev, currentCard],
      );
      recordOutcomeSyncAndPersist(currentCard, false, nextAttempts);
      clearAdvanceTimer();
      advanceTimerRef.current = window.setTimeout(advanceToNext, isSentenceMode ? 2200 : 1400);
    } else if (!isTabletMode) {
      inputRef.current?.focus();
    }
  }, [
    advanceToNext,
    checkCurrentInput,
    clearAdvanceTimer,
    completeSuccess,
    currentCard,
    isSentenceMode,
    isTabletMode,
    options.maxAttempts,
    phase,
    rawInput,
    recordOutcomeSyncAndPersist,
    resetImeState,
    sentenceTarget,
    triggerWrongShake,
    wrongAttempts,
  ]);

  const handleSkip = useCallback(() => {
    if (phase !== 'typing' || !currentCard) return;
    soundEngine.playCancel();
    setPhase('skipped');
    setStreak(0);
    setSkippedCards((prev) =>
      prev.some((w) => w.id === currentCard.id) ? prev : [...prev, currentCard],
    );
    recordOutcomeSyncAndPersist(currentCard, false, wrongAttempts);
    clearAdvanceTimer();
    advanceTimerRef.current = window.setTimeout(advanceToNext, isSentenceMode ? 2000 : 1200);
  }, [
    advanceToNext,
    clearAdvanceTimer,
    currentCard,
    isSentenceMode,
    phase,
    recordOutcomeSyncAndPersist,
    wrongAttempts,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' ||
        (!isEditableTarget(e.target) && e.key === options.keyBindings.back)
      ) {
        e.stopPropagation();
        clearAdvanceTimer();
        soundEngine.playCancel();
        onClose();
        return;
      }

      if (view !== 'session' || isEditableTarget(e.target)) return;

      if (
        e.key === 'Enter' &&
        (phase === 'transformed' || phase === 'skipped' || phase === 'failed') &&
        !roundDone
      ) {
        e.preventDefault();
        advanceToNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advanceToNext, clearAdvanceTimer, onClose, options.keyBindings.back, phase, roundDone, view]);

  const shouldShowFurigana = useMemo(
    () => shouldShowCardFurigana(options, activeProfile, currentCard, phase),
    [activeProfile, currentCard, options, phase],
  );

  const isRevealed = phase !== 'typing';
  const visibleNuanceEs = useMemo(() => {
    if (!currentCard?.nuanceEs) return '';
    return isRevealed
      ? currentCard.nuanceEs
      : sanitizePromptNote(currentCard.nuanceEs, currentCard);
  }, [currentCard, isRevealed]);
  const visibleGrammarNoteEs = useMemo(() => {
    if (!currentCard?.grammarNoteEs) return '';
    return isRevealed
      ? currentCard.grammarNoteEs
      : sanitizePromptNote(currentCard.grammarNoteEs, currentCard);
  }, [currentCard, isRevealed]);
  const remainingAttempts =
    options.maxAttempts > 0 ? Math.max(0, options.maxAttempts - wrongAttempts) : null;
  const clozeBlankText = useMemo(
    () => computeClozeBlankText(currentCard, options.hideAnswerCharCount),
    [currentCard, options.hideAnswerCharCount],
  );

  const handleBackspaceChar = useCallback(() => {
    setRawInput((prev) => {
      const chars = Array.from(prev);
      chars.pop();
      return chars.join('');
    });
  }, []);

  const sessionProgressPct = useMemo(() => {
    if (view !== 'session' || roundDone) return 0;
    if (isAdaptiveMode && options.roundSize > 0) {
      return Math.min(100, Math.round((sessionStepsDone / options.roundSize) * 100));
    }
    if (isAdaptiveMode && options.roundSize === 0 && adaptivePick) {
      const [rangeStart, rangeEnd] = adaptivePick.activeBlockRange;
      const blockCards = eligibleOrderedPool.filter(
        (c) => c.rank >= rangeStart && c.rank <= rangeEnd,
      );
      if (blockCards.length > 0) {
        const touched = blockCards.filter((c) => {
          const entry = liveSrsMap[c.id];
          if (!entry) return false;
          if (isSentenceMode) {
            return (entry.sentenceModeLevel ?? 0) >= 1 || Boolean(entry.sentenceIntroSeen);
          }
          return (entry.wordModeLevel ?? 0) >= 1 || Boolean(entry.wordIntroSeen);
        }).length;
        if (touched > 0) {
          return Math.min(100, Math.round((touched / blockCards.length) * 100));
        }
      }
      return Math.min(100, Math.round(((sessionStepsDone % 5) / 5) * 100));
    }
    const denom = Math.max(1, deck.length);
    const done = index + (phase !== 'typing' ? 1 : 0);
    return Math.min(100, Math.round((done / denom) * 100));
  }, [
    adaptivePick,
    deck.length,
    eligibleOrderedPool,
    index,
    isAdaptiveMode,
    isSentenceMode,
    liveSrsMap,
    options.roundSize,
    phase,
    roundDone,
    sessionStepsDone,
    view,
  ]);

  return (
    <div
      className={`kotobako-screen ${!isPixel ? 'is-pizarron' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Práctica Comenzar"
    >
      <img src={deskBackdropBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        {view === 'session' && !roundDone ? (
          <div
            className="kotobako-progress-track"
            role="progressbar"
            aria-label="Progreso de la sesión"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={sessionProgressPct}
          >
            <div className="kotobako-progress-fill" style={{ width: `${sessionProgressPct}%` }} />
          </div>
        ) : null}

        <PracticeHeader
          isSrsMode={isSrsMode}
          view={view}
          canReturnToSelector={view === 'session' && !isSrsMode && options.showWordSelector}
          activeDeckName={activeDeckName}
          sourceCardsCount={sourceCards.length}
          isAdaptiveMode={isAdaptiveMode}
          adaptivePick={adaptivePick}
          options={options}
          roundDone={roundDone}
          sessionStepsDone={sessionStepsDone}
          deckLength={deck.length}
          index={index}
          phase={phase}
          streak={streak}
          correctCount={correctCount}
          isTabletMode={isTabletMode}
          currentCard={currentCard}
          activeProfile={activeProfile}
          isWordMode={isWordMode}
          isClozeMode={isClozeMode}
          isSentenceMode={isSentenceMode}
          isListeningMode={isListeningMode}
          voiceActive={voiceActive}
          onBack={() => {
            clearAdvanceTimer();
            if (view === 'session' && !isSrsMode && options.showWordSelector) {
              setView('selector');
              return;
            }
            onClose();
          }}
          onOpenSelector={() => {
            clearAdvanceTimer();
            setView('selector');
          }}
          onShowSummary={() => {
            clearAdvanceTimer();
            setRoundDone(true);
          }}
          onToggleInputMode={() =>
            onUpdateOptions({
              ...options,
              inputMode: isTabletMode ? 'keyboard' : 'tablet',
            })
          }
          onQuickModeChange={handleQuickModeChange}
          onToggleVoice={toggleVoiceActive}
        />

        <div className={`kotobako-scroll-body ${view === 'selector' ? 'is-selector' : ''}`}>
          <Suspense fallback={null}>
            {view === 'selector' ? (
              <PracticeCardSelector
                cards={sourceCards}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                selectedIds={selectedIds}
                learnedWordIds={activeProfile?.learnedWords ?? []}
                srsMap={activeProfile?.srsMap}
                options={options}
                defaultDeckCount={defaultDeckCount}
                onChangeDeckId={(nextDeckId) => {
                  onChangeDeckId(nextDeckId);
                }}
                onChangePracticeMode={(mode) => {
                  onUpdateOptions({ ...options, practiceMode: mode });
                }}
                onChangeOrderMode={(orderMode) => {
                  onUpdateOptions({ ...options, orderMode });
                }}
                onChangeSelectedIds={handleSelectedIdsChange}
                onStartPractice={handleStartFromSelector}
              />
            ) : deck.length === 0 ? (
              <PracticeSummaryView
                variant="empty"
                isClozeMode={isClozeMode}
                isSentenceMode={isSentenceMode}
                isPixel={isPixel}
                activeDeckName={activeDeckName}
                isAdaptiveMode={isAdaptiveMode}
                correctCount={correctCount}
                sessionStepsDone={sessionStepsDone}
                deckLength={deck.length}
                bestStreak={bestStreak}
                skippedCards={skippedCards}
                onSwitchToWordMode={() => handleQuickModeChange('word')}
                onOpenSelector={() => setView('selector')}
                onPracticeSequential={() => {
                  onUpdateOptions({ ...options, orderMode: 'sequential' });
                  resetRoundState(
                    buildDeck(
                      sourceCards,
                      { ...options, orderMode: 'sequential' },
                      activeDeckId,
                      false,
                      selectedIdsRef.current,
                    ),
                  );
                }}
                onClose={onClose}
                onPracticeAgain={() => {}}
              />
            ) : isAdaptiveMode && adaptivePool.length > 0 && !adaptivePick ? (
              <PracticeSummaryView
                variant="adaptive_complete"
                isClozeMode={isClozeMode}
                isSentenceMode={isSentenceMode}
                isPixel={isPixel}
                activeDeckName={activeDeckName}
                isAdaptiveMode={isAdaptiveMode}
                correctCount={correctCount}
                sessionStepsDone={sessionStepsDone}
                deckLength={deck.length}
                bestStreak={bestStreak}
                skippedCards={skippedCards}
                onSwitchToWordMode={() => handleQuickModeChange('word')}
                onOpenSelector={() => setView('selector')}
                onPracticeSequential={() => {
                  onUpdateOptions({ ...options, orderMode: 'sequential' });
                  resetRoundState(
                    buildDeck(
                      sourceCards,
                      { ...options, orderMode: 'sequential' },
                      activeDeckId,
                      false,
                      selectedIdsRef.current,
                    ),
                  );
                }}
                onClose={onClose}
                onPracticeAgain={() => {}}
              />
            ) : roundDone ? (
              <PracticeSummaryView
                variant="round_done"
                isClozeMode={isClozeMode}
                isSentenceMode={isSentenceMode}
                isPixel={isPixel}
                activeDeckName={activeDeckName}
                isAdaptiveMode={isAdaptiveMode}
                correctCount={correctCount}
                sessionStepsDone={sessionStepsDone}
                deckLength={deck.length}
                bestStreak={bestStreak}
                skippedCards={skippedCards}
                onSwitchToWordMode={() => handleQuickModeChange('word')}
                onOpenSelector={() => setView('selector')}
                onPracticeSequential={() => {
                  onUpdateOptions({ ...options, orderMode: 'sequential' });
                  resetRoundState(
                    buildDeck(
                      sourceCards,
                      { ...options, orderMode: 'sequential' },
                      activeDeckId,
                      false,
                      selectedIdsRef.current,
                    ),
                  );
                }}
                onClose={onClose}
                onPracticeAgain={() => {
                  if (isAdaptiveMode) {
                    startAdaptiveRound(options, selectedIds);
                  } else {
                    resetRoundState(
                      buildDeck(sourceCards, options, activeDeckId, true, selectedIds),
                    );
                  }
                }}
              />
            ) : currentCard ? (
            <section
              key={`${currentCard.id}-${options.practiceMode}`}
              className={`kotobako-board ${
                isWordMode
                  ? 'is-scene-only'
                  : isSentenceMode
                    ? 'is-sentence-mode'
                    : 'is-context-only'
              } ${isTabletMode ? 'is-tablet-mode' : ''}`}
            >
              <PracticeStageCard
                currentCard={currentCard}
                options={options}
                isPixel={isPixel}
                phase={phase}
                isRevealed={isRevealed}
                isWordMode={isWordMode}
                isClozeMode={isClozeMode}
                isSentenceMode={isSentenceMode}
                isListeningMode={isListeningMode}
                listeningScope={listeningScope}
                canListenSentence={canListenSentence}
                activeListeningSentence={activeListeningSentence}
                sentenceTarget={sentenceTarget}
                hasKanji={hasKanji}
                shouldShowFurigana={shouldShowFurigana}
                isFirstEncounter={isFirstEncounter}
                visibleNuanceEs={visibleNuanceEs}
                visibleGrammarNoteEs={visibleGrammarNoteEs}
                clozeBlankText={clozeBlankText}
                onChangeListeningScope={(scope) => {
                  setListeningScope(scope);
                  setRawInput('');
                  resetImeState();
                }}
                onPlayListeningAudio={playCurrentListeningAudio}
                onPlayFirstEncounterAudio={playFirstEncounterAudio}
              />

              <PracticeAnswerBox
                currentCard={currentCard}
                index={index}
                options={options}
                isPixel={isPixel}
                isSentenceMode={isSentenceMode}
                isListeningMode={isListeningMode}
                activeListeningSentence={activeListeningSentence}
                isTabletMode={isTabletMode}
                isFirstEncounter={isFirstEncounter}
                phase={phase}
                rawInput={rawInput}
                wrongAttempts={wrongAttempts}
                remainingAttempts={remainingAttempts}
                lastIntervalHint={lastIntervalHint}
                isInputFocused={isInputFocused}
                clickPulse={clickPulse}
                wrongShake={wrongShake}
                hasKanji={hasKanji}
                shouldShowFurigana={shouldShowFurigana}
                sentenceTarget={sentenceTarget}
                liveConverted={liveConverted}
                liveImeResult={liveImeResult}
                kanjiLexicon={kanjiLexicon}
                inputRef={inputRef}
                voiceActive={voiceActive}
                voiceMuted={voiceMuted}
                voiceState={voiceState}
                voicePartialText={voicePartialText}
                voiceLastHeardText={voiceLastHeardText}
                voiceError={voiceError}
                voiceFeedback={voiceFeedback}
                isCardAudioPlaying={isCardAudioPlaying}
                onFocusChange={setIsInputFocused}
                onTriggerClickPulse={triggerClickPulse}
                onSentenceRawChange={handleSentenceRawChange}
                onWordRawChange={handleWordRawChange}
                onBackspaceChar={handleBackspaceChar}
                onClearAnswer={() => setRawInput('')}
                onSubmitAnswer={handleSubmitAnswer}
                onSkip={handleSkip}
                onCommitTrailingPendingN={commitTrailingPendingN}
                onCycleImeCandidate={cycleImeCandidate}
                onSelectImeCandidate={selectImeCandidate}
                onSetSingleKanaReady={setSingleKanaReady}
                onToggleVoiceMute={toggleVoiceMute}
                onTabletConfirmText={handleTabletConfirmText}
              />
            </section>
          ) : null}
          </Suspense>
        </div>
      </div>
    </div>
  );
};
