import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import {
  extractKanjiChars,
  KANJI_CHAR_RE,
  type SingleKanjiRecognitionResult,
} from '../../core/handwritingRecognizer';
import {
  DEFAULT_KANJI_SETTINGS,
  loadKanjiProgress,
  loadKanjiSelection,
  loadKanjiSettings,
  recordKanjiSessionCompleted,
  recordKanjiWordSuccess,
  saveKanjiSelection,
  saveKanjiSettings,
} from '../../core/storage';
import { shuffleArray } from '../../shared/array';
import type {
  AppOptions,
  CustomDeck,
  KanjiPracticeSettings,
  KanjiProgressState,
  PracticeCard,
  Profile,
} from '../../types/app';
import {
  filterKanjiCards,
  groupKanjiCardsIntoBlocks,
  type KanjiScope,
  type KanjiView,
  type WordPhase,
} from './kanjiUtils';

export interface UseKanjiSessionParams {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  onClose: () => void;
}

export function useKanjiSession({
  activeProfile,
  builtinCards,
  customDecks,
  activeDeckId,
  options,
  onClose,
}: UseKanjiSessionParams) {
  const [view, setView] = useState<KanjiView>('setup');
  const [settings, setSettings] = useState<KanjiPracticeSettings>(DEFAULT_KANJI_SETTINGS);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [progress, setProgress] = useState<KanjiProgressState>({
    masteredWordIds: [],
    drawnKanjiCounts: {},
    sessionsCompleted: 0,
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [scope, setScope] = useState<KanjiScope>('all');

  const [deck, setDeck] = useState<PracticeCard[]>([]);
  const [index, setIndex] = useState(0);
  const [activeKanjiPos, setActiveKanjiPos] = useState(0);
  const [completedPositions, setCompletedPositions] = useState<number[]>([]);
  const [slotWrongAttempts, setSlotWrongAttempts] = useState(0);
  const [wordPhase, setWordPhase] = useState<WordPhase>('drawing');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [feedbackTone, setFeedbackTone] = useState<'neutral' | 'ok' | 'wrong'>('neutral');
  const [wrongShake, setWrongShake] = useState(false);
  const [wordsCompletedCount, setWordsCompletedCount] = useState(0);
  const [kanjisDrawnCount, setKanjisDrawnCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [missedCards, setMissedCards] = useState<PracticeCard[]>([]);

  const advanceTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadKanjiSettings(activeProfile?.id),
      loadKanjiSelection(activeProfile?.id, activeDeckId),
      loadKanjiProgress(activeProfile?.id),
    ])
      .then(([loadedSettings, loadedSelection, loadedProgress]) => {
        if (cancelled) return;
        setSettings(loadedSettings);
        setSelectedIds(loadedSelection);
        setProgress(loadedProgress);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeDeckId, activeProfile?.id]);

  const sourceKanjiCards = useMemo(() => {
    const raw =
      activeDeckId === 'builtin'
        ? builtinCards
        : (customDecks.find((d) => d.id === activeDeckId)?.cards ?? builtinCards);
    return raw.filter((c) => extractKanjiChars(c.kanji).length > 0);
  }, [activeDeckId, builtinCards, customDecks]);

  const extraKanjiChars = useMemo(() => {
    const set = new Set<string>();
    for (const c of sourceKanjiCards) {
      for (const ch of extractKanjiChars(c.kanji)) set.add(ch);
    }
    return Array.from(set);
  }, [sourceKanjiCards]);

  const deckKanjiCounts = useMemo(() => {
    const map = new Map<string, number>();
    map.set('builtin', builtinCards.filter((c) => extractKanjiChars(c.kanji).length > 0).length);
    for (const d of customDecks) {
      map.set(d.id, d.cards.filter((c) => extractKanjiChars(c.kanji).length > 0).length);
    }
    return map;
  }, [builtinCards, customDecks]);

  const activeDeckName = useMemo(() => {
    if (activeDeckId === 'builtin') return 'Mazo integrado';
    return customDecks.find((d) => d.id === activeDeckId)?.name ?? 'Mazo integrado';
  }, [activeDeckId, customDecks]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const masteredSet = useMemo(() => new Set(progress.masteredWordIds), [progress.masteredWordIds]);

  const filteredCards = useMemo(
    () =>
      filterKanjiCards(sourceKanjiCards, {
        scope,
        searchQuery,
        rangeFrom,
        rangeTo,
        selectedSet,
        masteredSet,
      }),
    [masteredSet, rangeFrom, rangeTo, scope, searchQuery, selectedSet, sourceKanjiCards],
  );

  const groupedBlocks = useMemo(() => groupKanjiCardsIntoBlocks(filteredCards), [filteredCards]);

  const nextIncompleteBlock = useMemo(
    () => groupedBlocks.find((g) => g.cards.some((c) => !selectedSet.has(c.id))) ?? null,
    [groupedBlocks, selectedSet],
  );

  const updateSelection = useCallback(
    (nextIds: string[]) => {
      setSelectedIds(nextIds);
      saveKanjiSelection(nextIds, activeProfile?.id, activeDeckId).catch(() => {});
    },
    [activeDeckId, activeProfile?.id],
  );

  const updateSettings = useCallback(
    (patch: Partial<KanjiPracticeSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        saveKanjiSettings(next, activeProfile?.id).catch(() => {});
        return next;
      });
    },
    [activeProfile?.id],
  );

  const toggleCard = (id: string) => {
    soundEngine.playHover();
    if (selectedSet.has(id)) {
      updateSelection(selectedIds.filter((item) => item !== id));
    } else {
      updateSelection([...selectedIds, id]);
    }
  };

  const toggleBlock = (blockCards: PracticeCard[]) => {
    const allSelected = blockCards.every((c) => selectedSet.has(c.id));
    if (allSelected) {
      soundEngine.playCancel();
      const removeSet = new Set(blockCards.map((c) => c.id));
      updateSelection(selectedIds.filter((id) => !removeSet.has(id)));
    } else {
      soundEngine.playConfirm();
      const next = new Set(selectedIds);
      for (const c of blockCards) next.add(c.id);
      updateSelection(Array.from(next));
    }
  };

  const selectNextBlock = () => {
    if (!nextIncompleteBlock) return;
    soundEngine.playConfirm();
    const next = new Set(selectedIds);
    for (const c of nextIncompleteBlock.cards) next.add(c.id);
    updateSelection(Array.from(next));
  };

  const targetStartCards = useMemo(() => {
    if (selectedIds.length > 0) {
      const idSet = new Set(selectedIds);
      const chosen = sourceKanjiCards.filter((c) => idSet.has(c.id));
      if (chosen.length > 0) return [...chosen].sort((a, b) => a.rank - b.rank);
    }
    return [...filteredCards].sort((a, b) => a.rank - b.rank);
  }, [filteredCards, selectedIds, sourceKanjiCards]);

  const targetStartKanjiCount = useMemo(
    () => targetStartCards.reduce((acc, c) => acc + extractKanjiChars(c.kanji).length, 0),
    [targetStartCards],
  );

  const startSessionWithCards = useCallback(
    (cardsToStudy: PracticeCard[]) => {
      if (cardsToStudy.length === 0) return;
      clearTimers();
      const ordered =
        settings.orderMode === 'shuffle'
          ? shuffleArray(cardsToStudy)
          : [...cardsToStudy].sort((a, b) => a.rank - b.rank);
      setDeck(ordered);
      setIndex(0);
      setActiveKanjiPos(0);
      setCompletedPositions([]);
      setSlotWrongAttempts(0);
      setWordPhase('drawing');
      setFeedbackMsg(null);
      setFeedbackTone('neutral');
      setWrongShake(false);
      setWordsCompletedCount(0);
      setKanjisDrawnCount(0);
      setStreak(0);
      setBestStreak(0);
      setMissedCards([]);
      setView('session');
    },
    [clearTimers, settings.orderMode],
  );

  const currentCard = deck[index] ?? null;
  const wordChars = useMemo(
    () => (currentCard ? Array.from(currentCard.kanji) : []),
    [currentCard],
  );
  const kanjiIndices = useMemo(() => {
    const indices: number[] = [];
    wordChars.forEach((ch, idx) => {
      if (KANJI_CHAR_RE.test(ch)) indices.push(idx);
    });
    return indices;
  }, [wordChars]);
  const kanjiCharsOfWord = useMemo(
    () => kanjiIndices.map((i) => wordChars[i]),
    [kanjiIndices, wordChars],
  );
  const activeCharIndex = kanjiIndices[activeKanjiPos] ?? -1;
  const expectedKanji = activeCharIndex >= 0 ? wordChars[activeCharIndex] : '';

  const triggerShake = useCallback(() => {
    if (options.disableScreenShake) return;
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    setWrongShake(false);
    window.requestAnimationFrame(() => {
      setWrongShake(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setWrongShake(false);
        shakeTimerRef.current = null;
      }, 450);
    });
  }, [options.disableScreenShake]);

  const advanceToNextWord = useCallback(() => {
    clearTimers();
    if (index + 1 >= deck.length) {
      recordKanjiSessionCompleted(activeProfile?.id)
        .then(setProgress)
        .catch(() => {});
      setView('summary');
      return;
    }
    setIndex((i) => i + 1);
    setActiveKanjiPos(0);
    setCompletedPositions([]);
    setSlotWrongAttempts(0);
    setWordPhase('drawing');
    setFeedbackMsg(null);
    setFeedbackTone('neutral');
    setWrongShake(false);
  }, [activeProfile?.id, clearTimers, deck.length, index]);

  const handleKanjiRecognized = useCallback(
    (res: SingleKanjiRecognitionResult) => {
      if (!currentCard || wordPhase !== 'drawing' || !expectedKanji) return;

      if (res.matched) {
        const nextCompleted = [...completedPositions, activeKanjiPos];
        setCompletedPositions(nextCompleted);
        setSlotWrongAttempts(0);
        setKanjisDrawnCount((c) => c + 1);

        if (activeKanjiPos + 1 >= kanjiIndices.length) {
          setWordPhase('completed');
          setWordsCompletedCount((c) => c + 1);
          setStreak((s) => {
            const next = s + 1;
            setBestStreak((b) => Math.max(b, next));
            return next;
          });
          setFeedbackMsg(`¡Excelente! Completaste ${currentCard.kanji}`);
          setFeedbackTone('ok');
          soundEngine.playKanjiTransform();
          if (options.autoVoice) {
            soundEngine.playWordAudio(currentCard.kana, currentCard.customAudioDataUrl);
          }
          recordKanjiWordSuccess(currentCard.id, kanjiCharsOfWord, activeProfile?.id)
            .then(setProgress)
            .catch(() => {});
          clearTimers();
          advanceTimerRef.current = window.setTimeout(advanceToNextWord, 1550);
        } else {
          soundEngine.playConfirm();
          setActiveKanjiPos((p) => p + 1);
          setFeedbackMsg(
            `¡Bien! ${expectedKanji} listo · Siguiente: kanji ${activeKanjiPos + 2} de ${kanjiIndices.length}`,
          );
          setFeedbackTone('ok');
        }
        return;
      }

      const nextAttempts = slotWrongAttempts + 1;
      setSlotWrongAttempts(nextAttempts);
      const limit = options.maxAttempts;
      const outOfAttempts = limit > 0 && nextAttempts >= limit;

      soundEngine.playWrong(outOfAttempts);
      triggerShake();

      if (outOfAttempts) {
        setWordPhase('failed');
        setStreak(0);
        setMissedCards((prev) =>
          prev.some((w) => w.id === currentCard.id) ? prev : [...prev, currentCard],
        );
        setFeedbackMsg(
          res.detected
            ? `Detectado: ${res.detected} · Solución: ${currentCard.kanji}`
            : `Sin intentos · Solución: ${currentCard.kanji}`,
        );
        setFeedbackTone('wrong');
        clearTimers();
        advanceTimerRef.current = window.setTimeout(advanceToNextWord, 2200);
      } else {
        const remaining = limit > 0 ? limit - nextAttempts : null;
        const leftText =
          remaining !== null
            ? `te ${remaining === 1 ? 'queda 1 intento' : `quedan ${remaining} intentos`}`
            : `intento ${nextAttempts}`;
        setFeedbackMsg(
          res.detected
            ? `Detectado: ${res.detected} · Intenta de nuevo (${leftText})`
            : `No reconocí el trazo · Intenta de nuevo (${leftText})`,
        );
        setFeedbackTone('wrong');
      }
    },
    [
      activeKanjiPos,
      activeProfile?.id,
      advanceToNextWord,
      clearTimers,
      completedPositions,
      currentCard,
      expectedKanji,
      kanjiCharsOfWord,
      kanjiIndices.length,
      options.autoVoice,
      options.maxAttempts,
      slotWrongAttempts,
      triggerShake,
      wordPhase,
    ],
  );

  const handleSkipWord = useCallback(() => {
    if (!currentCard || wordPhase !== 'drawing') return;
    soundEngine.playCancel();
    setWordPhase('skipped');
    setStreak(0);
    setMissedCards((prev) =>
      prev.some((w) => w.id === currentCard.id) ? prev : [...prev, currentCard],
    );
    setFeedbackMsg(`Saltada · Solución: ${currentCard.kanji}`);
    setFeedbackTone('neutral');
    clearTimers();
    advanceTimerRef.current = window.setTimeout(advanceToNextWord, 2100);
  }, [advanceToNextWord, clearTimers, currentCard, wordPhase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        clearTimers();
        soundEngine.playCancel();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearTimers, onClose]);

  const isRevealed = wordPhase === 'skipped' || wordPhase === 'failed';

  return {
    view,
    setView,
    settings,
    selectedIds,
    selectedSet,
    masteredSet,
    searchQuery,
    setSearchQuery,
    rangeFrom,
    setRangeFrom,
    rangeTo,
    setRangeTo,
    scope,
    setScope,
    deck,
    index,
    activeKanjiPos,
    completedPositions,
    wordPhase,
    feedbackMsg,
    feedbackTone,
    wrongShake,
    wordsCompletedCount,
    kanjisDrawnCount,
    streak,
    bestStreak,
    missedCards,
    sourceKanjiCards,
    extraKanjiChars,
    deckKanjiCounts,
    activeDeckName,
    filteredCards,
    groupedBlocks,
    nextIncompleteBlock,
    targetStartCards,
    targetStartKanjiCount,
    currentCard,
    wordChars,
    kanjiIndices,
    expectedKanji,
    isRevealed,
    clearTimers,
    updateSelection,
    updateSettings,
    toggleCard,
    toggleBlock,
    selectNextBlock,
    startSessionWithCards,
    advanceToNextWord,
    handleKanjiRecognized,
    handleSkipWord,
  };
}
