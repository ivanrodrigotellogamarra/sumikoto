import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ADAPTIVE_BLOCK_SIZE } from '../../core/adaptiveScheduler';
import { soundEngine } from '../../core/audio';
import { SumiSelect } from '../SumiSelect';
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
import type {
  AppOptions,
  CustomDeck,
  KanjiOrderMode,
  KanjiPracticeSettings,
  KanjiProgressState,
  PracticeCard,
  Profile,
} from '../../types/app';
import { KanjiDrawCanvas } from '../KanjiDrawCanvas';

interface KanjiModalProps {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  onChangeDeckId: (deckId: string) => void;
  onClose: () => void;
}

type KanjiView = 'setup' | 'session' | 'summary';
type KanjiScope = 'all' | 'unlearned' | 'learned' | 'selected';
type WordPhase = 'drawing' | 'completed' | 'skipped' | 'failed';

function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function shuffleCards(list: PracticeCard[]): PracticeCard[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const KanjiModal: React.FC<KanjiModalProps> = ({
  activeProfile,
  builtinCards,
  customDecks,
  activeDeckId,
  options,
  onChangeDeckId,
  onClose,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel
    ? './assets/pixel/bg_kotobako.png'
    : './assets/sumie/bg_kana_sumie.png';

  const [view, setView] = useState<KanjiView>('setup');
  const [settings, setSettings] = useState<KanjiPracticeSettings>(DEFAULT_KANJI_SETTINGS);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [progress, setProgress] = useState<KanjiProgressState>({
    masteredWordIds: [],
    drawnKanjiCounts: {},
    sessionsCompleted: 0,
  });

  // Filtros en setup
  const [searchQuery, setSearchQuery] = useState('');
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [scope, setScope] = useState<KanjiScope>('all');

  // Sesión activa (100% tableta gráfica)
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

  // Fuente del mazo activo filtrada a tarjetas con al menos 1 kanji
  const sourceKanjiCards = useMemo(() => {
    const raw =
      activeDeckId === 'builtin'
        ? builtinCards
        : customDecks.find((d) => d.id === activeDeckId)?.cards ?? builtinCards;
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
    map.set(
      'builtin',
      builtinCards.filter((c) => extractKanjiChars(c.kanji).length > 0).length,
    );
    for (const d of customDecks) {
      map.set(
        d.id,
        d.cards.filter((c) => extractKanjiChars(c.kanji).length > 0).length,
      );
    }
    return map;
  }, [builtinCards, customDecks]);

  const activeDeckName = useMemo(() => {
    if (activeDeckId === 'builtin') return 'Mazo integrado';
    return customDecks.find((d) => d.id === activeDeckId)?.name ?? 'Mazo integrado';
  }, [activeDeckId, customDecks]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const masteredSet = useMemo(
    () => new Set(progress.masteredWordIds),
    [progress.masteredWordIds],
  );

  const numericBounds = useMemo(() => {
    const fromVal = rangeFrom.trim() !== '' ? Number(rangeFrom) : null;
    const toVal = rangeTo.trim() !== '' ? Number(rangeTo) : null;
    const validFrom = fromVal !== null && Number.isFinite(fromVal) ? fromVal : null;
    const validTo = toVal !== null && Number.isFinite(toVal) ? toVal : null;
    if (validFrom !== null && validTo !== null) {
      return { min: Math.min(validFrom, validTo), max: Math.max(validFrom, validTo) };
    }
    return { min: validFrom, max: validTo };
  }, [rangeFrom, rangeTo]);

  const filteredCards = useMemo(() => {
    const qRaw = searchQuery.trim();
    const q = foldText(qRaw);
    const rangeMatch = qRaw.match(/^#?\s*(\d+)\s*(?:-|–|—|\.\.|a|hasta|al)\s*#?\s*(\d+)$/i);
    const singleMatch = !rangeMatch ? qRaw.match(/^#?\s*(\d+)$/) : null;

    return sourceKanjiCards.filter((w) => {
      if (scope === 'selected' && !selectedSet.has(w.id)) return false;
      if (scope === 'unlearned' && masteredSet.has(w.id)) return false;
      if (scope === 'learned' && !masteredSet.has(w.id)) return false;
      if (numericBounds.min !== null && w.rank < numericBounds.min) return false;
      if (numericBounds.max !== null && w.rank > numericBounds.max) return false;

      if (rangeMatch) {
        const a = Number(rangeMatch[1]);
        const b = Number(rangeMatch[2]);
        if (w.rank < Math.min(a, b) || w.rank > Math.max(a, b)) return false;
      } else if (singleMatch) {
        if (w.rank !== Number(singleMatch[1])) return false;
      } else if (q) {
        const hit =
          foldText(w.meaningEs).includes(q) ||
          w.kanji.includes(qRaw) ||
          w.kana.includes(qRaw) ||
          w.romajiHints.some((r) => r.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [masteredSet, numericBounds, scope, searchQuery, selectedSet, sourceKanjiCards]);

  // Agrupación en bloques de 5 siguiendo el orden del mazo
  const groupedBlocks = useMemo(() => {
    const sorted = [...filteredCards].sort((a, b) => a.rank - b.rank);
    const blocks: {
      blockIndex: number;
      blockNumber: number;
      rangeStart: number;
      rangeEnd: number;
      cards: PracticeCard[];
    }[] = [];
    for (let i = 0; i < sorted.length; i += ADAPTIVE_BLOCK_SIZE) {
      const slice = sorted.slice(i, i + ADAPTIVE_BLOCK_SIZE);
      blocks.push({
        blockIndex: Math.floor(i / ADAPTIVE_BLOCK_SIZE),
        blockNumber: Math.floor(i / ADAPTIVE_BLOCK_SIZE) + 1,
        rangeStart: slice[0].rank,
        rangeEnd: slice[slice.length - 1].rank,
        cards: slice,
      });
    }
    return blocks;
  }, [filteredCards]);

  const nextIncompleteBlock = useMemo(() => {
    return (
      groupedBlocks.find((g) => g.cards.some((c) => !selectedSet.has(c.id))) ?? null
    );
  }, [groupedBlocks, selectedSet]);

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
          ? shuffleCards(cardsToStudy)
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
          // ¡Último kanji de la palabra completado!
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

  return (
    <div
      className={`kotobako-screen is-kanji-screen ${isPixel ? 'is-pixel-kanji' : 'is-sumie-kanji'}`}
      role="dialog"
      aria-modal="true"
      aria-label="Práctica de Kanji con tableta gráfica"
    >
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        <header className="kotobako-ink-header">
          <button
            type="button"
            className="kotobako-ink-btn is-back"
            onClick={() => {
              clearTimers();
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">KANJI</h2>
            {view === 'setup' ? (
              <div className="kotobako-ink-meta">
                <span>
                  {activeDeckName} · {sourceKanjiCards.length} palabras con kanji · Solo tableta
                </span>
              </div>
            ) : (
              <div className="kotobako-ink-meta">
                <span>
                  {view === 'summary' ? deck.length : Math.min(deck.length, index + 1)} / {deck.length}
                </span>
                <span>·</span>
                <span>Kanjis: {kanjisDrawnCount}</span>
                <span>·</span>
                <span>Aciertos: {wordsCompletedCount}</span>
                <span>·</span>
                <span>Racha: {streak}</span>
              </div>
            )}
          </div>

          <div className="kotobako-ink-tags">
            {view === 'session' ? (
              <button
                type="button"
                className="kotobako-ink-btn is-header-action"
                onClick={() => {
                  clearTimers();
                  soundEngine.playHover();
                  setView('setup');
                }}
              >
                Lista
              </button>
            ) : null}
            <span className="kotobako-ink-tag is-category">✎ Solo tableta</span>
            {activeProfile ? (
              <span className="kotobako-ink-tag is-user">{activeProfile.name}</span>
            ) : null}
          </div>
        </header>

        <div className={`kotobako-scroll-body ${view === 'setup' ? 'is-selector' : 'is-kanji-body'}`}>
          {view === 'setup' ? (
            <section className="kotobako-selector" aria-label="Selector de palabras con kanji">
              <div className="selector-deck-mode-bar">
                <div className="selector-deck-picker">
                  <span className="selector-bar-label">Mazo</span>
                  <SumiSelect
                    className="kotobako-selector-select is-deck-select"
                    value={activeDeckId}
                    ariaLabel="Seleccionar mazo de estudio"
                    options={[
                      {
                        value: 'builtin',
                        label: 'Mazo integrado',
                        badge: `${deckKanjiCounts.get('builtin') ?? 0} kanji`,
                      },
                      ...customDecks.map((d) => ({
                        value: d.id,
                        label: d.name,
                        badge: `${deckKanjiCounts.get(d.id) ?? 0} kanji`,
                      })),
                    ]}
                    onChange={(val) => {
                      setScope('all');
                      onChangeDeckId(val);
                    }}
                  />
                </div>

                <div className="selector-mode-pills" role="group" aria-label="Orden de práctica">
                  {(
                    [
                      ['sequential', 'En orden'],
                      ['shuffle', 'Aleatorio'],
                    ] as [KanjiOrderMode, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`mode-pill-btn ${settings.orderMode === id ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playHover();
                        updateSettings({ orderMode: id });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="selector-mode-pills" role="group" aria-label="Mostrar lectura">
                  <button
                    type="button"
                    className={`mode-pill-btn ${settings.showKanaReading ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      updateSettings({ showKanaReading: true });
                    }}
                  >
                    Con kana
                  </button>
                  <button
                    type="button"
                    className={`mode-pill-btn ${!settings.showKanaReading ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      updateSettings({ showKanaReading: false });
                    }}
                  >
                    Solo significado
                  </button>
                </div>
              </div>

              {sourceKanjiCards.length === 0 ? (
                <div className="kotobako-selector-empty">
                  <p>Este mazo no contiene palabras con kanji. Elige otro mazo o importa uno con kanji.</p>
                </div>
              ) : (
                <>
                  <div className="kotobako-selector-toolbar">
                    <div className="kotobako-selector-filters">
                      <div className="kotobako-search-wrap">
                        <input
                          type="text"
                          className="kotobako-selector-input is-search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Buscar kanji, lectura, significado o rango (ej. 1-50)..."
                          aria-label="Buscar palabras con kanji"
                        />
                      </div>

                      <div className="kotobako-range-group">
                        <label className="kotobako-range-field">
                          <span>Del #</span>
                          <input
                            type="number"
                            min={1}
                            className="kotobako-selector-input is-num"
                            value={rangeFrom}
                            onChange={(e) => setRangeFrom(e.target.value)}
                            placeholder="1"
                          />
                        </label>
                        <label className="kotobako-range-field">
                          <span>al #</span>
                          <input
                            type="number"
                            min={1}
                            className="kotobako-selector-input is-num"
                            value={rangeTo}
                            onChange={(e) => setRangeTo(e.target.value)}
                            placeholder={String(sourceKanjiCards[sourceKanjiCards.length - 1]?.rank ?? 456)}
                          />
                        </label>
                      </div>

                      <SumiSelect
                        className="kotobako-selector-select"
                        value={scope}
                        ariaLabel="Filtrar palabras con kanji"
                        options={[
                          { value: 'all', label: 'Todas', badge: String(sourceKanjiCards.length) },
                          { value: 'unlearned', label: 'Sin trazar' },
                          { value: 'learned', label: 'Trazadas' },
                          { value: 'selected', label: 'Solo seleccionadas', badge: String(selectedIds.length) },
                        ]}
                        onChange={(val) => setScope(val as KanjiScope)}
                      />
                    </div>

                    <div className="kotobako-selector-bulk">
                      <div className="kotobako-bulk-btns">
                        <button
                          type="button"
                          className="kotobako-ink-btn is-mini"
                          disabled={!nextIncompleteBlock}
                          onClick={selectNextBlock}
                        >
                          +1 bloque (5)
                        </button>
                        <button
                          type="button"
                          className="kotobako-ink-btn is-mini"
                          disabled={filteredCards.length === 0}
                          onClick={() => {
                            soundEngine.playConfirm();
                            const next = new Set(selectedIds);
                            for (const c of filteredCards) next.add(c.id);
                            updateSelection(Array.from(next));
                          }}
                        >
                          ✓ Seleccionar visibles ({filteredCards.length})
                        </button>
                        <button
                          type="button"
                          className="kotobako-ink-btn is-mini"
                          disabled={selectedIds.length === 0}
                          onClick={() => {
                            soundEngine.playCancel();
                            const visibleSet = new Set(filteredCards.map((c) => c.id));
                            updateSelection(selectedIds.filter((id) => !visibleSet.has(id)));
                          }}
                        >
                          Quitar visibles
                        </button>
                        <button
                          type="button"
                          className="kotobako-ink-btn is-mini"
                          disabled={selectedIds.length === 0}
                          onClick={() => {
                            soundEngine.playCancel();
                            updateSelection([]);
                          }}
                        >
                          Limpiar
                        </button>
                      </div>

                      <span className="kotobako-selector-count">
                        Mostrando {filteredCards.length} · Seleccionadas:{' '}
                        <strong>{selectedIds.length}</strong> / {sourceKanjiCards.length}
                      </span>
                    </div>
                  </div>

                  <div className="kotobako-word-grid-scroll">
                    {filteredCards.length === 0 ? (
                      <div className="kotobako-selector-empty">
                        <p>No hay palabras con kanji que coincidan con tu búsqueda.</p>
                      </div>
                    ) : (
                      <div className="selector-blocks-list" role="list" aria-label="Bloques de 5 palabras con kanji">
                        {groupedBlocks.map((group) => {
                          const selectedInBlock = group.cards.reduce(
                            (acc, c) => acc + (selectedSet.has(c.id) ? 1 : 0),
                            0,
                          );
                          const allSelected = selectedInBlock === group.cards.length;
                          const isPartial = selectedInBlock > 0 && !allSelected;
                          const rangeLabel =
                            group.rangeStart === group.rangeEnd
                              ? `#${group.rangeStart}`
                              : `#${group.rangeStart}–#${group.rangeEnd}`;
                          return (
                            <div
                              key={group.blockIndex}
                              role="listitem"
                              className={`selector-block-group ${allSelected ? 'is-full' : isPartial ? 'is-partial' : ''}`}
                            >
                              <button
                                type="button"
                                className="selector-block-header"
                                aria-pressed={allSelected}
                                onClick={() => toggleBlock(group.cards)}
                              >
                                <span className="selector-block-check" aria-hidden="true">
                                  {allSelected ? '✓' : isPartial ? '−' : ''}
                                </span>
                                <strong className="selector-block-title">Bloque {group.blockNumber}</strong>
                                <span className="selector-block-range">{rangeLabel}</span>
                                <span className="selector-block-count">
                                  {selectedInBlock}/{group.cards.length}
                                </span>
                              </button>

                              <div className="selector-block-cards">
                                {group.cards.map((w) => {
                                  const isSelected = selectedSet.has(w.id);
                                  const isDone = masteredSet.has(w.id);
                                  const kCount = extractKanjiChars(w.kanji).length;
                                  return (
                                    <button
                                      key={w.id}
                                      type="button"
                                      aria-pressed={isSelected}
                                      title={`#${w.rank} ${w.kanji} (${w.kana}) — ${w.meaningEs} · ${kCount} kanji`}
                                      className={`kotobako-word-tile is-block-tile ${isSelected ? 'is-selected' : ''} ${isDone ? 'is-learned' : ''}`}
                                      onClick={() => toggleCard(w.id)}
                                    >
                                      <span className="kotobako-word-check" aria-hidden="true">
                                        {isSelected ? '✓' : ''}
                                      </span>
                                      <div className="kotobako-word-tile-body">
                                        <div className="kotobako-word-tile-top">
                                          <span className="kotobako-word-rank">#{w.rank}</span>
                                          <strong className="kotobako-word-kanji">{w.kanji}</strong>
                                          <span className="kanji-count-chip">{kCount}</span>
                                          {isDone ? (
                                            <span className="kotobako-word-learned" title="Trazada">
                                              ★
                                            </span>
                                          ) : null}
                                        </div>
                                        <span className="kotobako-word-kana">{w.kana}</span>
                                        <span className="kotobako-word-meaning">{w.meaningEs}</span>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              <footer className="kotobako-selector-footer">
                <span className="kotobako-selector-prefs-note">
                  Solo se trazan los <strong>kanji</strong> (el kana aparece escrito)
                </span>
                <button
                  type="button"
                  className="kotobako-ink-btn is-accent"
                  disabled={targetStartCards.length === 0}
                  onClick={() => {
                    soundEngine.playConfirm();
                    startSessionWithCards(targetStartCards);
                  }}
                >
                  Trazar ({targetStartCards.length}{' '}
                  {targetStartCards.length === 1 ? 'palabra' : 'palabras'} ·{' '}
                  {targetStartKanjiCount} {targetStartKanjiCount === 1 ? 'kanji' : 'kanjis'}) →
                </button>
              </footer>
            </section>
          ) : view === 'summary' ? (
            <section className="kotobako-summary">
              <div className="kotobako-summary-head">
                <h3>¡Sesión de Kanji completada!</h3>
                <p>Resumen de tu práctica con tableta en {activeDeckName}</p>
              </div>

              <div className="kotobako-summary-stats">
                <div className="summary-stat-card">
                  <strong>
                    {wordsCompletedCount} / {deck.length}
                  </strong>
                  <span>Palabras</span>
                </div>
                <div className="summary-stat-card">
                  <strong>{kanjisDrawnCount}</strong>
                  <span>Kanjis trazados</span>
                </div>
                <div className="summary-stat-card">
                  <strong>{bestStreak}</strong>
                  <span>Mejor racha</span>
                </div>
              </div>

              {missedCards.length > 0 ? (
                <div className="kotobako-skipped-list">
                  <h4>Palabras para repasar ({missedCards.length})</h4>
                  <div className="skipped-grid">
                    {missedCards.slice(0, 12).map((w) => (
                      <div key={w.id} className="skipped-item">
                        <div className="skipped-thumb">
                          <span className="skipped-glyph" lang="ja">
                            {Array.from(w.kanji)[0]}
                          </span>
                        </div>
                        <div>
                          <strong lang="ja">{w.kanji}</strong>
                          <span>
                            {w.kana} · {w.meaningEs}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="kotobako-perfect-msg">
                  ¡Impecable! Trazaste todos los kanji de las {deck.length} palabras sin fallos.
                </p>
              )}

              <div className="kotobako-summary-actions">
                <button
                  type="button"
                  className="kotobako-ink-btn"
                  onClick={() => {
                    soundEngine.playCancel();
                    onClose();
                  }}
                >
                  Volver al Menú
                </button>
                <button
                  type="button"
                  className="kotobako-ink-btn"
                  onClick={() => setView('setup')}
                >
                  Elegir palabras
                </button>
                <button
                  type="button"
                  className="kotobako-ink-btn is-accent"
                  onClick={() => {
                    soundEngine.playConfirm();
                    startSessionWithCards(deck);
                  }}
                >
                  Practicar otra vez
                </button>
              </div>
            </section>
          ) : currentCard ? (
            <section className="kanji-studio-layout" aria-label="Práctica de trazo de kanji">
              <div className={`kanji-word-panel ${wrongShake ? 'is-wrong-shake' : ''}`}>
                <span className="kanji-word-kicker">
                  {currentCard.category} · #{currentCard.rank}
                </span>

                <h3 className="kanji-word-meaning">{currentCard.meaningEs}</h3>

                {settings.showKanaReading ? (
                  <p className="kanji-word-kana" lang="ja">
                    {currentCard.kana}
                  </p>
                ) : null}

                {options.showNuance && currentCard.nuanceEs ? (
                  <p className="kanji-word-nuance">({currentCard.nuanceEs})</p>
                ) : null}

                <div className="kanji-word-slots" lang="ja" aria-label="Progreso de kanjis de la palabra">
                  {wordChars.map((ch, charIdx) => {
                    const isKanji = KANJI_CHAR_RE.test(ch);
                    if (!isKanji) {
                      return (
                        <span key={`${charIdx}-${ch}`} className="kanji-slot-kana">
                          {ch}
                        </span>
                      );
                    }
                    const kanjiPos = kanjiIndices.indexOf(charIdx);
                    const isDone =
                      wordPhase === 'completed' || completedPositions.includes(kanjiPos);
                    const isActive =
                      wordPhase === 'drawing' && kanjiPos === activeKanjiPos && !isDone;
                    const showChar = isDone || isRevealed;

                    return (
                      <div
                        key={`${charIdx}-${ch}`}
                        className={`kanji-slot-box ${isDone ? 'is-done' : ''} ${isActive ? 'is-active' : ''} ${isRevealed && !isDone ? 'is-revealed' : ''}`}
                      >
                        {showChar ? (
                          <span className="kanji-slot-char">{ch}</span>
                        ) : (
                          <span className="kanji-slot-index" aria-hidden="true">
                            {kanjiPos + 1}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <p
                  className={`kanji-feedback-line is-${feedbackTone}`}
                  role="status"
                  aria-live="polite"
                >
                  {feedbackMsg ??
                    `Kanji ${activeKanjiPos + 1} de ${kanjiIndices.length} · Traza el kanji en el lienzo y pulsa OK`}
                </p>

                {wordPhase !== 'drawing' ? (
                  <button
                    type="button"
                    className="kotobako-ink-btn is-mini"
                    onClick={advanceToNextWord}
                  >
                    Siguiente →
                  </button>
                ) : null}
              </div>

              <div className="kanji-draw-panel">
                <KanjiDrawCanvas
                  expectedKanji={expectedKanji}
                  extraKanjiChars={extraKanjiChars}
                  disabled={wordPhase !== 'drawing'}
                  resetKey={`${currentCard.id}-${index}-${activeKanjiPos}`}
                  isPixel={isPixel}
                  tabletUsePressure={options.tabletUsePressure}
                  tabletPressureSensitivity={options.tabletPressureSensitivity}
                  tabletStrokeWidth={options.tabletStrokeWidth}
                  tabletSmoothing={options.tabletSmoothing}
                  tabletBindings={options.tabletBindings}
                  onRecognized={handleKanjiRecognized}
                  onSkip={handleSkipWord}
                  statusHint={`Palabra con ${kanjiIndices.length} ${kanjiIndices.length === 1 ? 'kanji' : 'kanjis'} · Solo tableta gráfica`}
                />
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};
