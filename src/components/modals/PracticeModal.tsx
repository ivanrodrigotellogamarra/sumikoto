import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getBlockContextForCard,
  pickNextAdaptiveCard,
  type AdaptivePickResult,
} from '../../core/adaptiveScheduler';
import { soundEngine } from '../../core/audio';
import {
  buildFullSentenceTarget,
  checkFullSentenceMatch,
  checkLiveWordMatch,
  convertLiveRomaji,
  convertLiveSentenceKanjiBlind,
  convertLiveWordKanjiBlind,
  hasSentenceContext,
  katakanaToHiragana,
  parseFuriganaTokens,
  type FuriganaToken,
} from '../../core/japaneseInput';
import {
  buildReverseKanjiReadingMap,
  matchVoiceAnswer,
} from '../../core/japaneseVoiceMatch';
import { buildAnswerBlindKanjiLexicon } from '../../core/kanaKanjiDict';
import { usePracticeVoiceAnswer } from '../../hooks/usePracticeVoiceAnswer';
import {
  formatShortWaitDuration,
  isCardMaxReady,
  isFirstEncounterInMode,
  MAX_LEVEL_CLEARS_TO_TIME_SRS,
  MAX_SRS_LEVEL,
  recordSrsOutcome,
} from '../../core/srs';
import { loadCardSelection, saveCardSelection } from '../../core/storage';
import { AudioSpeakerIcon } from '../AudioIcon';
import type {
  AppOptions,
  CardOutcomeTelemetry,
  ContextFuriganaMode,
  CustomDeck,
  PracticeCard,
  PracticeMode,
  Profile,
  SrsProgressMap,
} from '../../types/app';
import { KotobakoMiniScene } from '../KotobakoMiniScene';
import { KotobakoRpgArt } from '../KotobakoRpgArt';
import { PracticeCardSelector } from '../PracticeCardSelector';
import { TabletPad } from '../TabletPad';
import type { KotobakoWord } from '../../data/kotobakoWords';

interface PracticeModalProps {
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

type CardPhase = 'typing' | 'transformed' | 'skipped' | 'failed';
type PracticeView = 'selector' | 'session';

function shuffleCards(list: PracticeCard[]): PracticeCard[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildEligiblePool(
  sourceCards: PracticeCard[],
  options: AppOptions,
  activeDeckId: string,
  customSelectedIds?: string[],
): PracticeCard[] {
  const requiresSentence =
    options.practiceMode === 'cloze' || options.practiceMode === 'sentence';
  const eligible = requiresSentence
    ? sourceCards.filter((c) => hasSentenceContext(c))
    : sourceCards;

  if (customSelectedIds && customSelectedIds.length > 0) {
    const idSet = new Set(customSelectedIds);
    const chosen = eligible.filter((c) => idSet.has(c.id));
    if (chosen.length > 0) {
      return [...chosen].sort((a, b) => a.rank - b.rank);
    }
  }

  let pool = eligible;
  if (activeDeckId === 'builtin') {
    if (options.deckScope === 'core200') {
      pool = eligible.filter((w) => w.sourceGroup === 'core200');
    } else if (options.deckScope === 'extras') {
      pool = eligible.filter((w) => w.sourceGroup === 'context_extra');
    } else if (options.deckScope === 'concrete') {
      pool = eligible.filter((w) => w.wordKind === 'concrete');
    } else if (options.deckScope === 'abstract') {
      pool = eligible.filter((w) => w.wordKind === 'abstract');
    } else if (options.deckScope === 'homophones') {
      pool = eligible.filter((w) => Boolean(w.homophoneGroup));
    }
  }

  return [...pool].sort((a, b) => a.rank - b.rank);
}

function buildDeck(
  sourceCards: PracticeCard[],
  options: AppOptions,
  activeDeckId: string,
  forceShuffle = false,
  customSelectedIds?: string[],
): PracticeCard[] {
  const pool = buildEligiblePool(sourceCards, options, activeDeckId, customSelectedIds);
  const ordered =
    forceShuffle || options.orderMode === 'shuffle' ? shuffleCards(pool) : pool;
  const limit =
    options.roundSize <= 0 ? ordered.length : Math.min(ordered.length, options.roundSize);
  return ordered.slice(0, limit);
}

function renderContextSpanish(text: string): React.ReactNode[] {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']')) {
      return (
        <span key={idx} className="kotobako-context-hl">
          {part.slice(1, -1)}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderAnnotatedJa(
  annotated: string,
  mode: ContextFuriganaMode,
): React.ReactNode[] {
  return parseFuriganaTokens(annotated).map((tok, idx) => {
    if (!tok.reading || mode === 'off') {
      return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
    }
    return (
      <ruby
        key={idx}
        className={`kotobako-ja-ruby ${
          mode === 'always' ? 'is-furi-always' : 'is-furi-hover'
        }`}
        tabIndex={mode === 'hover' ? 0 : undefined}
      >
        {tok.text}
        <rt className="kotobako-ja-rt">{tok.reading}</rt>
      </ruby>
    );
  });
}

function renderTokensReveal(
  tokens: FuriganaToken[],
  showFurigana: boolean,
): React.ReactNode[] {
  return tokens.map((tok, idx) => {
    if (!tok.reading || !showFurigana) {
      return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
    }
    return (
      <ruby key={idx} className="sentence-reveal-ruby">
        {tok.text}
        <rt>{tok.reading}</rt>
      </ruby>
    );
  });
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const PROMPT_NOTE_JA_RE = /[\u3040-\u30ff\u4e00-\u9faf々]+/g;

function normalizePromptCompare(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Filtro defensivo anti-spoiler para `nuanceEs` y `grammarNoteEs` mientras el usuario escribe:
 * oculta cualquier lectura en kana/kanji y coincidencias con el romaji de la respuesta
 * (protege también mazos importados de Anki/CSV).
 */
function sanitizePromptNote(text: string | undefined, card: PracticeCard): string {
  if (!text) return '';
  let out = text.replace(PROMPT_NOTE_JA_RE, ' ');
  // Quitar la palabra "lectura" cuando solo precedía al kana eliminado
  out = out.replace(/\blectura\s*(?=$|[(),.;:/\-])/gi, ' ');
  const hints = Array.from(
    new Set(
      (card.romajiHints ?? [])
        .map((r) => normalizePromptCompare(String(r || '').trim()))
        .filter((r) => r.length >= 3),
    ),
  );
  for (const hint of hints) {
    const esc = hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${esc}(?=[^a-z0-9]|$)`, 'gi');
    // Preservar los índices comparando en copia sin diacríticos si hubiera coincidencias
    const plain = normalizePromptCompare(out);
    if (re.test(plain)) {
      re.lastIndex = 0;
      const chars = Array.from(out);
      const plainChars = Array.from(plain);
      if (chars.length === plainChars.length) {
        let m: RegExpExecArray | null;
        while ((m = re.exec(plain)) !== null) {
          const start = m.index + m[1].length;
          for (let i = start; i < start + hint.length; i += 1) {
            chars[i] = '';
          }
        }
        out = chars.join('');
      }
    }
  }
  // Limpiar paréntesis vacíos, comas/barras sueltas y espacios dobles
  let prev = '';
  while (prev !== out) {
    prev = out;
    out = out.replace(/\(\s*[,.;:/\-]*\s*\)/g, ' ');
  }
  out = out
    .replace(/\s*\/\s*(?=[,.)]|$)/g, '')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;:/\-·]+|[\s,;:/\-·]+$/g, '')
    .trim();
  return out;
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
  const isSrsMode = Boolean(srsWordIds && srsWordIds.length > 0);
  const isAdaptiveMode = !isSrsMode && options.orderMode === 'adaptive';
  const isTabletMode = options.inputMode === 'tablet';
  const isListeningMode = options.practiceMode === 'listening';
  const [listeningScope, setListeningScope] = useState<'word' | 'sentence'>('word');
  const [isCardAudioPlaying, setIsCardAudioPlaying] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<{
    kind: 'ok' | 'noise' | 'wrong';
    text: string;
  } | null>(null);
  const cardAudioPlayingCountRef = useRef(0);
  const cardAudioCooldownTimerRef = useRef<number | null>(null);
  const voiceHandlerRef = useRef<((heard: string) => void) | null>(null);
  const isSentenceMode =
    options.practiceMode === 'sentence' || (isListeningMode && listeningScope === 'sentence');
  const isClozeMode = options.practiceMode === 'cloze';
  const isWordMode = options.practiceMode === 'word';

  const sourceCards = useMemo(() => {
    if (isSrsMode) {
      const idSet = new Set(srsWordIds ?? []);
      const allPool = [
        ...builtinCards,
        ...customDecks.flatMap((d) => d.cards),
      ];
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
    buildDeck(sourceCards, options, activeDeckId, false, isSrsMode ? srsWordIds ?? [] : undefined),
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
  const [wordCandidateIdx, setWordCandidateIdx] = useState<number | undefined>(undefined);
  const [singleKanaReady, setSingleKanaReady] = useState(false);
  const [sentenceImeOverrides, setSentenceImeOverrides] = useState<Record<string, number>>({});

  const resetImeState = useCallback(() => {
    setWordCandidateIdx(undefined);
    setSingleKanaReady(false);
    setSentenceImeOverrides({});
  }, []);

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
    `${activeDeckId}|${options.practiceMode}|${options.deckScope}|${options.orderMode}|${options.roundSize}`,
  );

  useEffect(() => {
    liveSrsRef.current = { ...(activeProfile?.srsMap ?? {}) };
    liveStepRef.current = activeProfile?.studyStep ?? 0;
  }, [activeProfile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const eligibleOrderedPool = useMemo(
    () => buildEligiblePool(sourceCards, options, activeDeckId, selectedIds),
    [activeDeckId, options, selectedIds, sourceCards],
  );

  const adaptivePool = isAdaptiveMode ? eligibleOrderedPool : [];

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
  const activeListeningSentence = isListeningMode && listeningScope === 'sentence' && canListenSentence;
  const isFirstEncounter = useMemo(() => {
    if (!currentCard || isSrsMode || isListeningMode) return false;
    return isFirstEncounterInMode(liveSrsRef.current[currentCard.id], isSentenceMode);
  }, [cardTurnSeq, currentCard, isListeningMode, isSentenceMode, isSrsMode]);

  const reverseKanjiMap = useMemo(
    () => buildReverseKanjiReadingMap(builtinCards, customDecks),
    [builtinCards, customDecks],
  );

  const playCardAudioTracked = useCallback(
    (fallbackText: string, customAudioDataUrl?: string, rate = 0.95) => {
      if (cardAudioCooldownTimerRef.current !== null) {
        window.clearTimeout(cardAudioCooldownTimerRef.current);
        cardAudioCooldownTimerRef.current = null;
      }
      cardAudioPlayingCountRef.current += 1;
      setIsCardAudioPlaying(true);
      void soundEngine
        .playWordAudioAsync(fallbackText, customAudioDataUrl, rate)
        .finally(() => {
          cardAudioPlayingCountRef.current = Math.max(0, cardAudioPlayingCountRef.current - 1);
          if (cardAudioPlayingCountRef.current === 0) {
            cardAudioCooldownTimerRef.current = window.setTimeout(() => {
              cardAudioCooldownTimerRef.current = null;
              if (cardAudioPlayingCountRef.current === 0) {
                setIsCardAudioPlaying(false);
              }
            }, 380);
          }
        });
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (cardAudioCooldownTimerRef.current !== null) {
        window.clearTimeout(cardAudioCooldownTimerRef.current);
      }
    };
  }, []);

  const playFirstEncounterAudio = useCallback(
    (rate = 0.95) => {
      if (!currentCard) return;
      const speakTarget =
        isSentenceMode && sentenceTarget
          ? sentenceTarget.kanjiSentence
          : currentCard.kana;
      const customUrl = isSentenceMode
        ? currentCard.customSentenceAudioDataUrl
        : currentCard.customAudioDataUrl;
      playCardAudioTracked(speakTarget, customUrl, rate);
    },
    [currentCard, isSentenceMode, playCardAudioTracked, sentenceTarget],
  );

  useEffect(() => {
    if (
      view !== 'session' ||
      roundDone ||
      phase !== 'typing' ||
      !isFirstEncounter ||
      !options.autoVoice ||
      !currentCard
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      playFirstEncounterAudio(0.95);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [currentCard, isFirstEncounter, options.autoVoice, phase, playFirstEncounterAudio, roundDone, view]);

  const playCurrentListeningAudio = useCallback(
    (rate = 0.95) => {
      if (!currentCard) return;
      const speakTarget =
        activeListeningSentence && sentenceTarget
          ? sentenceTarget.kanjiSentence
          : currentCard.kana;
      const customUrl = activeListeningSentence
        ? currentCard.customSentenceAudioDataUrl
        : currentCard.customAudioDataUrl;
      playCardAudioTracked(speakTarget, customUrl, rate);
    },
    [activeListeningSentence, currentCard, playCardAudioTracked, sentenceTarget],
  );

  // Reproducir automáticamente al entrar en una tarjeta en modo Escucha
  useEffect(() => {
    if (!isListeningMode || view !== 'session' || roundDone || phase !== 'typing' || !currentCard) {
      return;
    }
    const timer = window.setTimeout(() => {
      playCurrentListeningAudio(0.95);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [currentCard, isListeningMode, phase, playCurrentListeningAudio, roundDone, view]);

  // Si la tarjeta actual no tiene oración y estaba seleccionado "Oración", volver a "Palabra"
  useEffect(() => {
    if (isListeningMode && listeningScope === 'sentence' && currentCard && !canListenSentence) {
      setListeningScope('word');
    }
  }, [canListenSentence, currentCard, isListeningMode, listeningScope]);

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

  useEffect(() => {
    if (isSrsMode) return;
    let cancelled = false;
    loadCardSelection(activeProfile?.id, activeDeckId)
      .then((ids) => {
        if (cancelled) return;
        selectedIdsRef.current = ids;
        setSelectedIds(ids);
        if (!options.showWordSelector && ids.length > 0) {
          if (isAdaptiveMode) {
            startAdaptiveRound(options, ids);
          } else {
            resetRoundState(buildDeck(sourceCards, options, activeDeckId, false, ids));
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeDeckId, activeProfile?.id, isSrsMode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const sig = `${activeDeckId}|${options.practiceMode}|${options.deckScope}|${options.orderMode}|${options.roundSize}`;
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
  }, [
    activeDeckId,
    isSrsMode,
    options,
    resetRoundState,
    sourceCards,
    startAdaptiveRound,
  ]);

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
    const nextDeck = buildDeck(
      sourceCards,
      options,
      activeDeckId,
      false,
      selectedIdsRef.current,
    );
    if (nextDeck.length === 0) return;
    resetRoundState(nextDeck);
    setView('session');
  }, [activeDeckId, isSrsMode, options, resetRoundState, sourceCards, startAdaptiveRound]);

  const handleQuickModeChange = (mode: PracticeMode) => {
    if (mode === options.practiceMode) return;
    soundEngine.playHover();
    const nextOpts = { ...options, practiceMode: mode };
    onUpdateOptions(nextOpts);
    if (!isSrsMode) {
      if (nextOpts.orderMode === 'adaptive') {
        startAdaptiveRound(nextOpts, selectedIdsRef.current);
      } else {
        resetRoundState(
          buildDeck(sourceCards, nextOpts, activeDeckId, false, selectedIdsRef.current),
        );
      }
    }
  };

  const kanjiLexicon = useMemo(
    () => buildAnswerBlindKanjiLexicon(builtinCards, customDecks),
    [builtinCards, customDecks],
  );

  const liveConverted = useMemo(() => {
    if (!currentCard) return { kana: '', pendingRomaji: '', display: '' };
    return convertLiveRomaji(
      rawInput,
      isSentenceMode ? 'hiragana' : currentCard.script,
      isSentenceMode,
    );
  }, [currentCard, isSentenceMode, rawInput]);

  useEffect(() => {
    resetImeState();
  }, [currentCard?.id, options.practiceMode, resetImeState]);

  useEffect(() => {
    if (
      isSentenceMode ||
      isTabletMode ||
      phase !== 'typing' ||
      liveConverted.pendingRomaji !== '' ||
      Array.from(liveConverted.kana).length !== 1
    ) {
      setSingleKanaReady(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSingleKanaReady(true);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [
    isSentenceMode,
    isTabletMode,
    liveConverted.kana,
    liveConverted.pendingRomaji,
    phase,
  ]);

  const liveImeResult = useMemo(() => {
    if (!currentCard) return { segments: [], displayText: '', activeIme: null };
    if (isSentenceMode) {
      return convertLiveSentenceKanjiBlind(
        liveConverted,
        kanjiLexicon,
        sentenceImeOverrides,
      );
    }
    return convertLiveWordKanjiBlind(liveConverted, kanjiLexicon, {
      targetScript: currentCard.script,
      selectedIndex: wordCandidateIdx,
      allowSingleKanaAuto: singleKanaReady,
    });
  }, [
    currentCard,
    isSentenceMode,
    kanjiLexicon,
    liveConverted,
    sentenceImeOverrides,
    singleKanaReady,
    wordCandidateIdx,
  ]);

  const selectImeCandidate = useCallback(
    (idx: number) => {
      const active = liveImeResult.activeIme;
      if (!active || active.candidates.length < 2) return;
      const nextIdx = ((idx % active.candidates.length) + active.candidates.length) % active.candidates.length;
      soundEngine.playHover();
      if (isSentenceMode) {
        setSentenceImeOverrides((prev) => ({
          ...prev,
          [active.spanKey]: nextIdx,
        }));
      } else {
        setSingleKanaReady(true);
        setWordCandidateIdx(nextIdx);
      }
    },
    [isSentenceMode, liveImeResult.activeIme],
  );

  const cycleImeCandidate = useCallback(
    (delta: number) => {
      const active = liveImeResult.activeIme;
      if (!active || active.candidates.length < 2) return;
      selectImeCandidate(active.selectedIndex + delta);
    },
    [liveImeResult.activeIme, selectImeCandidate],
  );

  const commitTrailingPendingN = useCallback(() => {
    if (liveConverted.pendingRomaji !== 'n') return false;
    if (!rawInput.toLowerCase().endsWith('n')) return false;
    setRawInput(`${rawInput}n`);
    return true;
  }, [liveConverted.pendingRomaji, rawInput]);

  const handleSentenceRawChange = useCallback(
    (nextValRaw: string) => {
      const nextVal = nextValRaw.replace(/\r?\n/g, '');
      setRawInput(nextVal);
      const nextKana = convertLiveRomaji(nextVal, 'hiragana', true).kana;
      setSentenceImeOverrides((prev) => {
        const keys = Object.keys(prev);
        if (keys.length === 0) return prev;
        let changed = false;
        const next: Record<string, number> = {};
        for (const key of keys) {
          const colonIdx = key.indexOf(':');
          if (colonIdx <= 0) {
            changed = true;
            continue;
          }
          const start = Number(key.slice(0, colonIdx));
          const reading = key.slice(colonIdx + 1);
          const sliceHira = katakanaToHiragana(nextKana.slice(start, start + reading.length));
          if (
            Number.isFinite(start) &&
            start >= 0 &&
            start + reading.length <= nextKana.length &&
            sliceHira === reading
          ) {
            next[key] = prev[key];
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [],
  );

  const handleWordRawChange = useCallback(
    (nextValRaw: string) => {
      const nextVal = nextValRaw.replace(/[\s0-9]+/g, '');
      const script = currentCard?.script ?? 'hiragana';
      const prevConv = convertLiveRomaji(rawInput, script, false);
      const nextConv = convertLiveRomaji(nextVal, script, false);
      setRawInput(nextVal);
      if (
        nextConv.kana !== prevConv.kana ||
        nextConv.pendingRomaji !== prevConv.pendingRomaji
      ) {
        setWordCandidateIdx(undefined);
        setSingleKanaReady(false);
      }
    },
    [currentCard?.script, rawInput],
  );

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

  const triggerWrongShake = () => {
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
  };

  const triggerClickPulse = () => {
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
  };

  useEffect(() => {
    if (view === 'session' && !isTabletMode && !roundDone && phase === 'typing') {
      inputRef.current?.focus();
    }
  }, [index, isTabletMode, phase, roundDone, view]);

  const recordOutcomeSyncAndPersist = useCallback(
    (card: PracticeCard, isCorrect: boolean, attemptsUsed: number) => {
      const responseMs = Math.max(0, Math.round(performance.now() - cardShownAtRef.current));
      const expectedCharCount =
        isSentenceMode && sentenceTarget
          ? sentenceTarget.kanaSentence.length
          : card.kana.length;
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

      const updated = nextSrs[card.id];
      const hasError = !isCorrect || attemptsUsed > 0;
      if (isFirstEncounter && isCorrect && updated) {
        const interval = updated.cardInterval ?? 4;
        const unit = interval === 1 ? 'palabra' : 'palabras';
        setLastIntervalHint(
          isAdaptiveMode
            ? `Primera vez aprendida · En ${interval} ${unit} la recordarás sin ayuda`
            : 'Primera vez registrada · La próxima vez la recordarás sin ayuda',
        );
      } else if (isTimeSrsSession && updated) {
        const stillInTimeSrs = Boolean(updated.wordTimeSrs || updated.sentenceTimeSrs);
        if (!stillInTimeSrs) {
          setLastIntervalHint(
            '3 fallos seguidos → vuelve a bloques cortos (Nivel 4 · 12 palabras)',
          );
        } else if (hasError) {
          const dueMs = Date.parse(updated.timeSrsDueAt || '');
          const waitStr = Number.isFinite(dueMs)
            ? formatShortWaitDuration(dueMs - Date.now())
            : 'pronto';
          setLastIntervalHint(
            `Repaso SRS (${updated.timeSrsFailCount ?? 0}/3 fallos) · vuelve ${waitStr}`,
          );
          // Re-encolar al final de esta sesión para volver a intentar hoy
          setDeck((curr) => [...curr, card]);
        } else {
          const dueMs = Date.parse(updated.timeSrsDueAt || '');
          const waitStr = Number.isFinite(dueMs)
            ? formatShortWaitDuration(dueMs - Date.now())
            : 'más adelante';
          setLastIntervalHint(`¡Aprobada en Repaso SRS! · Próximo repaso ${waitStr}`);
        }
      } else if (isAdaptiveMode && updated?.cardInterval) {
        const interval = updated.cardInterval;
        const unit = interval === 1 ? 'palabra' : 'palabras';
        const bucketLevel = isSentenceMode
          ? (updated.sentenceModeLevel ?? 0)
          : (updated.wordModeLevel ?? 0);
        const bucketMaxClears = isSentenceMode
          ? (updated.sentenceMaxClears ?? 0)
          : (updated.wordMaxClears ?? 0);
        const nowInTimeSrs = Boolean(
          isSentenceMode ? updated.sentenceTimeSrs : updated.wordTimeSrs,
        );

        if (!wasInTimeSrs && nowInTimeSrs) {
          setLastIntervalHint(
            '¡3/3 en Nivel 5! Graduada a REPASO SRS (vuelve en 1 día)',
          );
        } else if (!wasMastered && updated.status === 'mastered' && blockCtx) {
          setLastIntervalHint(
            `¡Bloque ${blockCtx.blockNumber} dominado! · Próximo repaso en ${interval} ${unit}`,
          );
        } else if (wasMastered && hasError && updated.status === 'mastered') {
          setLastIntervalHint(
            `Conserva Dominado (${updated.masteredFailCount ?? 0}/3 fallos) · vuelve en ${interval} ${unit}`,
          );
        } else if (wasMastered && updated.status === 'trouble') {
          setLastIntervalHint(
            `Pierde Dominado → Difícil · vuelve en ${interval} ${unit}`,
          );
        } else if (hasError) {
          setLastIntervalHint(`Prioritaria · vuelve en ${interval} ${unit}`);
        } else if (bucketLevel >= MAX_SRS_LEVEL && !nowInTimeSrs && bucketMaxClears > 0) {
          setLastIntervalHint(
            `Nivel 5 · ${bucketMaxClears}/${MAX_LEVEL_CLEARS_TO_TIME_SRS} para pasar a Repaso SRS · vuelve en ${interval} ${unit}`,
          );
        } else if (isCardMaxReady(updated, hasSentence) && blockCtx) {
          const readyInBlock = blockCtx.blockCardIds.filter((bid) => {
            const e = nextSrs[bid];
            return (
              Boolean(e) &&
              (e.status === 'mastered' ||
                isCardMaxReady(e, blockCtx.blockHasSentenceMap[bid] ?? true))
            );
          }).length;
          setLastIntervalHint(
            `Al máximo (${interval}) · Completa el Bloque ${blockCtx.blockNumber} (${readyInBlock}/${blockCtx.blockCardIds.length}) para dominar`,
          );
        } else if (bucketLevel >= MAX_SRS_LEVEL && hasSentence) {
          setLastIntervalHint(
            isSentenceMode
              ? `Oración al máximo (${interval}) · Falta 1 Palabra para dominar`
              : `Palabra al máximo (${interval}) · Falta Oración completa para dominar`,
          );
        } else {
          setLastIntervalHint(
            `Nivel ${bucketLevel}/5 · Próximo repaso en ${interval} ${unit}`,
          );
        }
      }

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
        isSentenceMode
          ? currentCard.customSentenceAudioDataUrl
          : currentCard.customAudioDataUrl,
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
    recordOutcomeSyncAndPersist,
    sentenceTarget,
    wrongAttempts,
  ]);

  const checkCurrentInput = useCallback(
    (candidateRaw: string): boolean => {
      if (!currentCard) return false;
      if (isSentenceMode && sentenceTarget) {
        const conv = convertLiveRomaji(candidateRaw, 'hiragana', true);
        return checkFullSentenceMatch(conv, sentenceTarget, candidateRaw);
      }
      const conv = convertLiveRomaji(candidateRaw, currentCard.script, false);
      const imeDisplay = convertLiveWordKanjiBlind(conv, kanjiLexicon, {
        targetScript: currentCard.script,
        selectedIndex: wordCandidateIdx,
        allowSingleKanaAuto: true,
      }).displayText;
      return checkLiveWordMatch(conv, currentCard, candidateRaw, imeDisplay);
    },
    [currentCard, isSentenceMode, kanjiLexicon, sentenceTarget, wordCandidateIdx],
  );

  const handleTabletConfirmText = useCallback(
    (text: string) => {
      if (phase !== 'typing' || !currentCard || text === '') return;
      const nextRaw = `${rawInput}${text}`;
      if (checkCurrentInput(nextRaw)) {
        completeSuccess();
        return;
      }
      soundEngine.playHover();
      setRawInput(nextRaw);
    },
    [checkCurrentInput, completeSuccess, currentCard, phase, rawInput],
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
    [advanceToNext, clearAdvanceTimer, currentCard, isSentenceMode, options.maxAttempts, phase, wrongAttempts], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const isVoicePaused =
    view !== 'session' || roundDone || phase !== 'typing' || isCardAudioPlaying;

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
      if (view !== 'session' || roundDone || phase !== 'typing' || !currentCard || isCardAudioPlaying) {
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

    if (checkCurrentInput(rawInput)) {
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
    activeProfile,
    advanceToNext,
    checkCurrentInput,
    clearAdvanceTimer,
    completeSuccess,
    currentCard,
    isSentenceMode,
    isTabletMode,
    onRecordCardOutcome,
    options.maxAttempts,
    phase,
    rawInput,
    wrongAttempts,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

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
    activeProfile,
    advanceToNext,
    clearAdvanceTimer,
    currentCard,
    isSentenceMode,
    onRecordCardOutcome,
    phase,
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

  const shouldShowFurigana = useMemo(() => {
    if (!currentCard) return false;
    if (options.furigana === 'always') return true;
    if (options.furigana === 'never') return false;
    if (options.furigana === 'unmastered') {
      return !activeProfile?.learnedWords.includes(currentCard.id);
    }
    return phase === 'transformed' || phase === 'failed' || phase === 'skipped';
  }, [activeProfile?.learnedWords, currentCard, options.furigana, phase]);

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

  const clozeBlankText = useMemo(() => {
    if (options.hideAnswerCharCount || !currentCard) return '＿＿';
    const len = Math.max(1, Math.min(6, Array.from(currentCard.kana).length));
    return '＿'.repeat(len);
  }, [currentCard, options.hideAnswerCharCount]);

  return (
    <div
      className={`kotobako-screen ${!isPixel ? 'is-pizarron' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Práctica Comenzar"
    >
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        {/* Cabecera en tinta directamente sobre el pergamino */}
        <header className="kotobako-ink-header">
          <button
            type="button"
            className="kotobako-ink-btn is-back"
            onClick={() => {
              clearAdvanceTimer();
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">{isSrsMode ? 'REPASO SRS' : 'COMENZAR'}</h2>
            {view === 'selector' ? (
              <div className="kotobako-ink-meta">
                <span>{activeDeckName} · {sourceCards.length} disponibles</span>
              </div>
            ) : isAdaptiveMode && adaptivePick ? (
              <div className="kotobako-ink-meta">
                {options.roundSize > 0 ? (
                  <>
                    <span>
                      {roundDone ? options.roundSize : Math.min(options.roundSize, sessionStepsDone + 1)} / {options.roundSize}
                    </span>
                    <span>·</span>
                  </>
                ) : null}
                <span>
                  Bloque {adaptivePick.activeBlockNumber} ({adaptivePick.activeBlockRange[0]}–{adaptivePick.activeBlockRange[1]})
                </span>
                <span>·</span>
                <span>Difíciles: {adaptivePick.totalTroubleCount}</span>
                <span>·</span>
                <span className={phase === 'failed' ? 'is-streak-broken' : undefined}>
                  Racha: {streak}
                </span>
              </div>
            ) : (
              <div className="kotobako-ink-meta">
                <span>{roundDone ? deck.length : Math.min(deck.length, index + 1)} / {deck.length}</span>
                <span>·</span>
                <span className={phase === 'failed' ? 'is-streak-broken' : undefined}>
                  Racha: {streak}
                </span>
                <span>·</span>
                <span>Aciertos: {correctCount}</span>
              </div>
            )}
          </div>

          <div className="kotobako-ink-tags">
            {view === 'session' ? (
              <>
                <button
                  type="button"
                  className="kotobako-ink-btn is-header-action"
                  title="Elegir mazo, modo y tarjetas"
                  onClick={() => {
                    clearAdvanceTimer();
                    soundEngine.playHover();
                    setView('selector');
                  }}
                >
                  Lista
                </button>
                {isAdaptiveMode && options.roundSize === 0 && sessionStepsDone > 0 && !roundDone ? (
                  <button
                    type="button"
                    className="kotobako-ink-btn is-header-action"
                    title="Ver resumen de esta sesión"
                    onClick={() => {
                      clearAdvanceTimer();
                      soundEngine.playConfirm();
                      setRoundDone(true);
                    }}
                  >
                    Resumen
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`kotobako-ink-btn is-header-action ${isTabletMode ? 'is-mode-tablet' : ''}`}
                  title={
                    isTabletMode
                      ? 'Entrada: Tableta gráfica (clic para Teclado)'
                      : 'Entrada: Teclado (clic para Tableta gráfica)'
                  }
                  onClick={() => {
                    soundEngine.playHover();
                    onUpdateOptions({
                      ...options,
                      inputMode: isTabletMode ? 'keyboard' : 'tablet',
                    });
                  }}
                >
                  {isTabletMode ? '✎ Tableta' : '⌨ Teclado'}
                </button>
              </>
            ) : null}
            {view === 'session' && !roundDone && currentCard ? (
              isAdaptiveMode && adaptivePick ? (
                <span
                  className={`kotobako-ink-tag ${
                    adaptivePick.reason === 'struggle'
                      ? 'is-struggle-tag'
                      : adaptivePick.reason === 'review' || adaptivePick.reason === 'reinforce'
                        ? 'is-review-tag'
                        : 'is-block-tag'
                  }`}
                >
                  {adaptivePick.reason === 'struggle'
                    ? `Refuerzo · B${adaptivePick.cardBlockNumber}`
                    : adaptivePick.reason === 'review' || adaptivePick.reason === 'reinforce'
                      ? `Repaso · B${adaptivePick.cardBlockNumber}`
                      : `Bloque ${adaptivePick.cardBlockNumber}`}
                </span>
              ) : (
                <span className="kotobako-ink-tag is-category">{currentCard.category}</span>
              )
            ) : null}
            {activeProfile ? (
              <span className="kotobako-ink-tag is-user">{activeProfile.name}</span>
            ) : null}
          </div>
        </header>

        {/* Barra compacta de cambio rápido entre los 3 modos durante la sesión */}
        {view === 'session' && !roundDone ? (
          <div className="practice-mode-strip" role="group" aria-label="Cambiar modo de práctica">
            <button
              type="button"
              className={`mode-pill-btn is-small ${isWordMode ? 'is-active' : ''}`}
              onClick={() => handleQuickModeChange('word')}
            >
              1 Palabra
            </button>
            <button
              type="button"
              className={`mode-pill-btn is-small ${isClozeMode ? 'is-active' : ''}`}
              onClick={() => handleQuickModeChange('cloze')}
            >
              Frase · 1 palabra
            </button>
            <button
              type="button"
              className={`mode-pill-btn is-small ${isSentenceMode && !isListeningMode ? 'is-active' : ''}`}
              onClick={() => handleQuickModeChange('sentence')}
            >
              Oración completa
            </button>
            <button
              type="button"
              className={`mode-pill-btn is-small ${isListeningMode ? 'is-active' : ''}`}
              onClick={() => handleQuickModeChange('listening')}
            >
              Escucha
            </button>
            <button
              type="button"
              className={`mode-pill-btn is-small kotobako-voice-toggle-btn ${voiceActive ? 'is-voice-on' : ''}`}
              aria-pressed={voiceActive}
              title={
                voiceActive
                  ? 'Desactivar respuesta por voz manos libres'
                  : 'Activar respuesta por voz manos libres (Whisper offline)'
              }
              onClick={() => {
                soundEngine.playHover();
                toggleVoiceActive();
              }}
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0" />
                <path d="M12 18v3" />
              </svg>
              <span>{voiceActive ? 'Voz activa' : 'Voz manos libres'}</span>
            </button>
          </div>
        ) : null}

        <div className={`kotobako-scroll-body ${view === 'selector' ? 'is-selector' : ''}`}>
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
            <section className="kotobako-summary">
              <div className="kotobako-summary-head">
                <h3>Sin tarjetas disponibles para este modo</h3>
                <p>
                  {isClozeMode || isSentenceMode
                    ? 'El mazo o selección actual no contiene oraciones completas. Cambia a "1 Palabra" o elige otro mazo.'
                    : 'No hay tarjetas seleccionadas.'}
                </p>
              </div>
              <div className="kotobako-summary-actions">
                <button
                  type="button"
                  className="kotobako-ink-btn is-accent"
                  onClick={() => handleQuickModeChange('word')}
                >
                  Cambiar a 1 Palabra
                </button>
                <button
                  type="button"
                  className="kotobako-ink-btn"
                  onClick={() => setView('selector')}
                >
                  Abrir Lista
                </button>
              </div>
            </section>
          ) : isAdaptiveMode && adaptivePool.length > 0 && !adaptivePick ? (
            <section className="kotobako-summary">
              <div className="kotobako-summary-head">
                <h3>¡Bloques completados!</h3>
                <p>
                  Todas las palabras de esta selección pasaron al apartado de{' '}
                  <strong>REPASO SRS</strong> por tiempo. Agrega más bloques para seguir
                  aprendiendo palabras nuevas.
                </p>
              </div>
              <div className="kotobako-summary-actions">
                <button
                  type="button"
                  className="kotobako-ink-btn is-accent"
                  onClick={() => setView('selector')}
                >
                  Elegir otros bloques
                </button>
                <button
                  type="button"
                  className="kotobako-ink-btn"
                  onClick={() => {
                    onUpdateOptions({ ...options, orderMode: 'sequential' });
                    resetRoundState(buildDeck(sourceCards, { ...options, orderMode: 'sequential' }, activeDeckId, false, selectedIdsRef.current));
                  }}
                >
                  Practicar libremente (sin SRS)
                </button>
              </div>
            </section>
          ) : roundDone ? (
            <section className="kotobako-summary">
              <div className="kotobako-summary-head">
                <h3>¡Sesión completada!</h3>
                <p>Resumen de tu práctica en {activeDeckName}</p>
              </div>

              <div className="kotobako-summary-stats">
                <div className="summary-stat-card">
                  <strong>
                    {correctCount} / {isAdaptiveMode ? Math.max(correctCount + skippedCards.length, sessionStepsDone) : deck.length}
                  </strong>
                  <span>Aciertos</span>
                </div>
                <div className="summary-stat-card">
                  <strong>{bestStreak}</strong>
                  <span>Mejor racha</span>
                </div>
                <div className="summary-stat-card">
                  <strong>{skippedCards.length}</strong>
                  <span>Para repasar</span>
                </div>
              </div>

              {skippedCards.length > 0 ? (
                <div className="kotobako-skipped-list">
                  <h4>Tarjetas para repasar ({skippedCards.length})</h4>
                  <div className="skipped-grid">
                    {skippedCards.slice(0, 12).map((w) => (
                      <div key={w.id} className="skipped-item">
                        <div className="skipped-thumb">
                          {w.customImageDataUrl ? (
                            <img
                              src={w.customImageDataUrl}
                              alt={w.meaningEs}
                              className="skipped-custom-img"
                              draggable={false}
                            />
                          ) : w.sceneMotif ? (
                            isPixel ? (
                              <KotobakoRpgArt word={w as KotobakoWord} compact />
                            ) : (
                              <KotobakoMiniScene word={w as KotobakoWord} compact />
                            )
                          ) : (
                            <span className="skipped-glyph" lang="ja">
                              {Array.from(w.kanji)[0]}
                            </span>
                          )}
                        </div>
                        <div>
                          <strong lang="ja">{w.kanji}</strong>
                          <span>{w.kana} · {w.meaningEs}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="kotobako-perfect-msg">
                  ¡Impecable! Completaste las {deck.length} tarjetas sin fallos ni saltos.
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
                  onClick={() => setView('selector')}
                >
                  Elegir tarjetas
                </button>
                <button
                  type="button"
                  className="kotobako-ink-btn is-accent"
                  onClick={() => {
                    soundEngine.playConfirm();
                    if (isAdaptiveMode) {
                      startAdaptiveRound(options, selectedIds);
                    } else {
                      resetRoundState(
                        buildDeck(sourceCards, options, activeDeckId, true, selectedIds),
                      );
                    }
                  }}
                >
                  Practicar otra vez
                </button>
              </div>
            </section>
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
              {/* Escenario según el modo elegido */}
              <div
                className={`kotobako-stage ${
                  isWordMode
                    ? 'is-scene-only'
                    : isSentenceMode
                      ? 'is-sentence-mode'
                      : 'is-context-only'
                }`}
              >
                {isListeningMode ? (
                  <div className="kotobako-listening-card">
                    <div className="listening-top-row">
                      <span className="sentence-prompt-kicker">
                        {phase === 'typing'
                          ? 'Escucha con atención y escribe en japonés'
                          : 'Audio y transcripción'}
                      </span>
                      {canListenSentence ? (
                        <div className="listening-scope-toggle" role="group" aria-label="Alcance de escucha">
                          <button
                            type="button"
                            className={`listening-scope-btn ${listeningScope === 'word' ? 'is-active' : ''}`}
                            onClick={() => {
                              soundEngine.playHover();
                              setListeningScope('word');
                              setRawInput('');
                              resetImeState();
                            }}
                          >
                            Palabra
                          </button>
                          <button
                            type="button"
                            className={`listening-scope-btn ${listeningScope === 'sentence' ? 'is-active' : ''}`}
                            onClick={() => {
                              soundEngine.playHover();
                              setListeningScope('sentence');
                              setRawInput('');
                              resetImeState();
                            }}
                          >
                            Oración
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <div className="listening-wave-seal" aria-hidden="true">
                      <span lang="ja">聴</span>
                      <i className="listening-bar b1" />
                      <i className="listening-bar b2" />
                      <i className="listening-bar b3" />
                      <i className="listening-bar b4" />
                      <i className="listening-bar b5" />
                    </div>

                    <div className="listening-actions-row">
                      <button
                        type="button"
                        className="kotobako-ink-btn is-mini is-accent has-inline-audio-icon"
                        onClick={() => playCurrentListeningAudio(0.95)}
                      >
                        <AudioSpeakerIcon className="audio-speaker-svg is-inline" />
                        <span>Escuchar</span>
                      </button>
                      <button
                        type="button"
                        className="kotobako-ink-btn is-mini"
                        onClick={() => playCurrentListeningAudio(0.7)}
                      >
                        🐢 Lento (0.7×)
                      </button>
                    </div>

                    {phase !== 'typing' ? (
                      <div className="listening-reveal-box">
                        <strong lang="ja">
                          {activeListeningSentence && sentenceTarget
                            ? renderTokensReveal(sentenceTarget.tokens, shouldShowFurigana)
                            : hasKanji && shouldShowFurigana
                              ? (
                                <ruby>
                                  {currentCard.kanji}
                                  <rt>{currentCard.kana}</rt>
                                </ruby>
                              )
                              : currentCard.kanji}
                        </strong>
                        <span>
                          {activeListeningSentence && sentenceTarget
                            ? sentenceTarget.cleanEs
                            : currentCard.meaningEs}
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : isWordMode ? (
                  <div className="kotobako-scene-pane">
                    <div className="kotobako-scene-frame">
                      <svg
                        className="kotobako-art-frame-svg"
                        viewBox="0 0 180 116"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <polygon
                          points="9,2 171,2 171,9 178,9 178,107 171,107 171,114 9,114 9,107 2,107 2,9 9,9"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          vectorEffect="non-scaling-stroke"
                        />
                        <polygon
                          points="12.5,5.5 167.5,5.5 167.5,12.5 174.5,12.5 174.5,103.5 167.5,103.5 167.5,110.5 12.5,110.5 12.5,103.5 5.5,103.5 5.5,12.5 12.5,12.5"
                          fill="none"
                          stroke="currentColor"
                          strokeOpacity="0.58"
                          strokeWidth="1"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                      {currentCard.customImageDataUrl ? (
                        <img
                          src={currentCard.customImageDataUrl}
                          alt={currentCard.meaningEs}
                          className="custom-word-drawing-img"
                          draggable={false}
                        />
                      ) : currentCard.sceneMotif ? (
                        isPixel ? (
                          <KotobakoRpgArt word={currentCard as KotobakoWord} />
                        ) : (
                          <KotobakoMiniScene word={currentCard as KotobakoWord} />
                        )
                      ) : (
                        <div className="custom-word-emblem">
                          <span className="custom-word-seal" lang="ja">言</span>
                          <span className="custom-word-cat">{currentCard.category}</span>
                        </div>
                      )}
                    </div>
                    <div className="kotobako-scene-caption">
                      <span className="kotobako-scene-meaning">{currentCard.meaningEs}</span>
                      {options.showNuance && visibleNuanceEs ? (
                        <span className="kotobako-scene-nuance">({visibleNuanceEs})</span>
                      ) : null}
                      {options.showNuance &&
                      visibleGrammarNoteEs &&
                      visibleGrammarNoteEs !== visibleNuanceEs ? (
                        <span className="kotobako-grammar-chip">
                          <span lang="ja">文</span> {visibleGrammarNoteEs}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : isClozeMode ? (
                  <div className="kotobako-context-card">
                    <svg
                      className="kotobako-context-frame-svg"
                      viewBox="0 0 360 116"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="1.5"
                        y="1.5"
                        width="357"
                        height="113"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        vectorEffect="non-scaling-stroke"
                      />
                      <path
                        d="M 1.5 9 H 9 V 1.5 M 358.5 9 H 351 V 1.5 M 1.5 107 H 9 V 114.5 M 358.5 107 H 351 V 114.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.25"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>

                    <p className="kotobako-context-ja" lang="ja">
                      <span>
                        {renderAnnotatedJa(
                          currentCard.contextBeforeJa,
                          options.contextFurigana,
                        )}
                      </span>
                      <span
                        className={`kotobako-context-slot ${
                          phase === 'transformed'
                            ? 'is-transformed'
                            : isRevealed
                              ? 'is-reveal'
                              : 'is-typing'
                        }`}
                      >
                        {isRevealed ? (
                          <ruby>
                            {currentCard.kanji}
                            {hasKanji &&
                            (phase !== 'transformed' || shouldShowFurigana) ? (
                              <rt>{currentCard.kana}</rt>
                            ) : null}
                          </ruby>
                        ) : (
                          clozeBlankText
                        )}
                      </span>
                      <span>
                        {renderAnnotatedJa(
                          currentCard.contextAfterJa,
                          options.contextFurigana,
                        )}
                      </span>
                    </p>

                    <p className="kotobako-context-es">
                      {renderContextSpanish(currentCard.contextEs)}
                    </p>
                  </div>
                ) : (
                  <div className="kotobako-context-card is-full-sentence-prompt">
                    <svg
                      className="kotobako-context-frame-svg"
                      viewBox="0 0 360 116"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="1.5"
                        y="1.5"
                        width="357"
                        height="113"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        vectorEffect="non-scaling-stroke"
                      />
                      <path
                        d="M 1.5 9 H 9 V 1.5 M 358.5 9 H 351 V 1.5 M 1.5 107 H 9 V 114.5 M 358.5 107 H 351 V 114.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.25"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>

                    <span className="sentence-prompt-kicker">Traduce la oración completa al japonés</span>
                    <p className="sentence-prompt-es">
                      {sentenceTarget?.cleanEs ?? currentCard.meaningEs}
                    </p>
                  </div>
                )}
              </div>

              {/* Sellos discretos en tinta */}
              {(options.showKanaNote && currentCard.usualKana && !isSentenceMode) ||
              (options.showNuance && visibleNuanceEs && isClozeMode) ? (
                <div className="kotobako-ink-badges">
                  {options.showKanaNote && currentCard.usualKana && !isSentenceMode ? (
                    <span className="kotobako-kana-note">Uso común en kana</span>
                  ) : null}
                  {options.showNuance && visibleNuanceEs && isClozeMode ? (
                    <span className="kotobako-kana-note">Matiz: {visibleNuanceEs}</span>
                  ) : null}
                </div>
              ) : null}

              {/* Primera vez: mostrar cómo se dice antes de exigir recordarla */}
              {isFirstEncounter && phase === 'typing' ? (
                <div
                  className="kotobako-first-seen-card"
                  role="note"
                  aria-label="Primera vez con esta palabra: cómo se dice"
                >
                  <span className="kotobako-first-seen-badge">Primera vez</span>
                  <div className="kotobako-first-seen-main">
                    {isSentenceMode && sentenceTarget ? (
                      <span className="kotobako-first-seen-ja is-sentence" lang="ja">
                        {renderTokensReveal(sentenceTarget.tokens, true)}
                      </span>
                    ) : (
                      <>
                        {hasKanji ? (
                          <ruby className="kotobako-first-seen-ja" lang="ja">
                            {currentCard.kanji}
                            <rt>{currentCard.kana}</rt>
                          </ruby>
                        ) : (
                          <span className="kotobako-first-seen-ja" lang="ja">
                            {currentCard.kana}
                          </span>
                        )}
                        {!options.hideRomaji && currentCard.romajiHints[0] ? (
                          <span className="kotobako-first-seen-romaji">
                            {currentCard.romajiHints[0]}
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    className="kotobako-first-seen-audio-btn"
                    title="Escuchar pronunciación"
                    aria-label="Escuchar pronunciación"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => playFirstEncounterAudio(0.95)}
                  >
                    <AudioSpeakerIcon className="audio-speaker-svg is-inline" />
                  </button>
                </div>
              ) : null}

              {/* Estado / intentos (sin PISTA) */}
              <div className="kotobako-status-stack">
                {lastIntervalHint && phase !== 'typing' ? (
                  <p
                    className={`adaptive-interval-note ${
                      phase === 'transformed' ? 'is-ok' : 'is-reinforce'
                    }`}
                    role="status"
                  >
                    {lastIntervalHint}
                  </p>
                ) : wrongAttempts > 0 && phase === 'typing' ? (
                  <p className="kotobako-ink-prompt is-wrong" role="status">
                    {remainingAttempts !== null
                      ? `Incorrecto · Te ${remainingAttempts === 1 ? 'queda 1 intento' : `quedan ${remainingAttempts} intentos`}`
                      : `Incorrecto · Intenta de nuevo (${wrongAttempts})`}
                  </p>
                ) : isFirstEncounter && phase === 'typing' ? (
                  <p className="kotobako-ink-prompt">
                    {isSentenceMode
                      ? isTabletMode
                        ? 'Primera vez: lee la oración y trázala para practicarla (luego la recordarás sin ayuda)'
                        : 'Primera vez: lee la oración y escríbela para practicarla (luego la recordarás sin ayuda)'
                      : isTabletMode
                        ? 'Primera vez: así se dice · trázala para practicarla (luego la recordarás sin ayuda)'
                        : 'Primera vez: así se dice · escríbela para practicarla (luego la recordarás sin ayuda)'}
                  </p>
                ) : (
                  <p className="kotobako-ink-prompt">
                    {isListeningMode
                      ? activeListeningSentence
                        ? 'Escribe la oración que escuchaste en japonés y pulsa Enter'
                        : 'Escribe la palabra que escuchaste en japonés y pulsa Enter'
                      : isSentenceMode
                        ? isTabletMode
                          ? 'Traza la oración completa en japonés y pulsa OK'
                          : 'Escribe la oración completa en japonés (los kanji se convierten al escribir) y pulsa Enter al terminar'
                        : isTabletMode
                          ? 'Traza la palabra en japonés y pulsa OK'
                          : 'Escribe la palabra en japonés y pulsa Enter'}
                  </p>
                )}
              </div>

              {/* Caja ornamental en tinta transparente (Kana -> Kanji) */}
              <div
                className={`kotobako-magic-box ${isSentenceMode ? 'is-sentence-mode' : ''} ${
                  !isTabletMode && isInputFocused && phase === 'typing' ? 'is-focused' : ''
                } ${isTabletMode ? 'is-tablet-display' : ''} ${
                  clickPulse && phase === 'typing' ? 'is-click-pulse' : ''
                } ${wrongShake ? 'is-wrong-shake' : ''} ${
                  phase === 'transformed' ? 'is-transformed' : ''
                } ${phase === 'skipped' ? 'is-skipped' : ''} ${
                  phase === 'failed' ? 'is-failed' : ''
                }`}
                onClick={() => {
                  if (!isTabletMode) {
                    inputRef.current?.focus();
                  }
                  if (phase === 'typing') {
                    triggerClickPulse();
                  }
                }}
              >
                <svg
                  className="kotobako-input-frame-svg"
                  viewBox="0 0 340 46"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <rect
                    x="1.5"
                    y="1.5"
                    width="337"
                    height="43"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d="M 1.5 8.5 H 8.5 V 1.5 M 338.5 8.5 H 331.5 V 1.5 M 1.5 37.5 H 8.5 V 44.5 M 338.5 37.5 H 331.5 V 44.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {phase === 'transformed' || phase === 'skipped' || phase === 'failed' ? (
                  <div
                    className={`kotobako-reveal ${
                      phase !== 'transformed' ? 'is-skip-reveal' : ''
                    } ${isSentenceMode ? 'is-sentence-reveal' : ''}`}
                    lang="ja"
                  >
                    {isSentenceMode && sentenceTarget ? (
                      <p className="sentence-kanji-big">
                        {renderTokensReveal(
                          sentenceTarget.tokens,
                          phase !== 'transformed' || shouldShowFurigana,
                        )}
                      </p>
                    ) : (
                      <ruby className="kotobako-kanji-big">
                        {currentCard.kanji}
                        {hasKanji && (phase !== 'transformed' || shouldShowFurigana) ? (
                          <rt>{currentCard.kana}</rt>
                        ) : null}
                      </ruby>
                    )}
                  </div>
                ) : (
                  <div
                    className={`kotobako-live-kana ${
                      isSentenceMode ? 'is-sentence-live' : ''
                    }`}
                    lang="ja"
                  >
                    {liveImeResult.segments.length > 0 ? (
                      <>
                        <span>
                          {liveImeResult.segments.map((seg, idx) =>
                            seg.isKanji ? (
                              <span key={`${seg.spanKey ?? idx}-${seg.text}`} className="sentence-live-kanji">
                                {seg.text}
                              </span>
                            ) : (
                              <React.Fragment key={`${seg.spanKey ?? idx}-${seg.text}`}>
                                {seg.text}
                              </React.Fragment>
                            ),
                          )}
                        </span>
                        {!isTabletMode && isInputFocused ? (
                          <span className="kotobako-caret" aria-hidden="true" />
                        ) : null}
                      </>
                    ) : (
                      <span className="kotobako-placeholder-wrap">
                        {!isTabletMode && isInputFocused ? (
                          <span className="kotobako-caret is-idle-caret" aria-hidden="true" />
                        ) : null}
                        <span className="kotobako-placeholder">
                          {isTabletMode ? 'Traza abajo y pulsa OK...' : 'Escribe aquí...'}
                        </span>
                      </span>
                    )}
                  </div>
                )}

                {isTabletMode && phase === 'typing' && rawInput.length > 0 ? (
                  <button
                    type="button"
                    className="kotobako-box-backspace"
                    title="Borrar último carácter"
                    aria-label="Borrar último carácter"
                    onClick={(e) => {
                      e.stopPropagation();
                      soundEngine.playCancel();
                      setRawInput((prev) => {
                        const chars = Array.from(prev);
                        chars.pop();
                        return chars.join('');
                      });
                    }}
                  >
                    ⌫
                  </button>
                ) : null}

                {!isTabletMode && isSentenceMode ? (
                  <textarea
                    ref={inputRef as React.RefObject<HTMLTextAreaElement>}
                    name="sumikoto-sentence-answer"
                    value={rawInput}
                    rows={2}
                    onChange={(e) => {
                      if (phase !== 'typing') return;
                      handleSentenceRawChange(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (phase !== 'typing') return;
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        handleSubmitAnswer();
                        return;
                      }
                      if (e.key === 'Tab') {
                        if (commitTrailingPendingN()) {
                          e.preventDefault();
                          return;
                        }
                        if (liveImeResult.activeIme) {
                          e.preventDefault();
                          cycleImeCandidate(e.shiftKey ? -1 : 1);
                        }
                        return;
                      }
                      if (e.key === 'ArrowDown' && liveImeResult.activeIme) {
                        e.preventDefault();
                        cycleImeCandidate(1);
                        return;
                      }
                      if (e.key === 'ArrowUp' && liveImeResult.activeIme) {
                        e.preventDefault();
                        cycleImeCandidate(-1);
                        return;
                      }
                      if (
                        !e.ctrlKey &&
                        !e.altKey &&
                        !e.metaKey &&
                        /^[1-9]$/.test(e.key) &&
                        liveImeResult.activeIme
                      ) {
                        const idx = Number(e.key) - 1;
                        if (idx < liveImeResult.activeIme.candidates.length) {
                          e.preventDefault();
                          selectImeCandidate(idx);
                        }
                      }
                    }}
                    onFocus={() => setIsInputFocused(true)}
                    onBlur={() => setIsInputFocused(false)}
                    className="kotobako-hidden-input"
                    aria-label="Escribe la oración completa en japonés"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    autoFocus
                  />
                ) : !isTabletMode ? (
                  <input
                    ref={inputRef as React.RefObject<HTMLInputElement>}
                    type="text"
                    name="sumikoto-word-answer"
                    value={rawInput}
                    onChange={(e) => {
                      if (phase !== 'typing') return;
                      handleWordRawChange(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (phase !== 'typing') return;
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        handleSubmitAnswer();
                        return;
                      }
                      if (
                        e.key === ' ' ||
                        e.key === 'Spacebar' ||
                        e.code === 'Space' ||
                        e.key === 'Tab'
                      ) {
                        if (commitTrailingPendingN()) {
                          e.preventDefault();
                          return;
                        }
                        if (
                          !liveImeResult.activeIme &&
                          liveConverted.pendingRomaji === '' &&
                          Array.from(liveConverted.kana).length === 1
                        ) {
                          const entry = kanjiLexicon.entries.get(
                            katakanaToHiragana(liveConverted.kana),
                          );
                          if (entry && !entry.isKanaPreserve && entry.candidates.length >= 2) {
                            e.preventDefault();
                            setSingleKanaReady(true);
                            return;
                          }
                        }
                        if (liveImeResult.activeIme) {
                          e.preventDefault();
                          cycleImeCandidate(e.shiftKey && e.key === 'Tab' ? -1 : 1);
                        }
                        return;
                      }
                      if (
                        (e.key === 'ArrowDown' || e.key === 'ArrowRight') &&
                        liveImeResult.activeIme
                      ) {
                        e.preventDefault();
                        cycleImeCandidate(1);
                        return;
                      }
                      if (
                        (e.key === 'ArrowUp' || e.key === 'ArrowLeft') &&
                        liveImeResult.activeIme
                      ) {
                        e.preventDefault();
                        cycleImeCandidate(-1);
                        return;
                      }
                      if (
                        !e.ctrlKey &&
                        !e.altKey &&
                        !e.metaKey &&
                        /^[1-9]$/.test(e.key) &&
                        liveImeResult.activeIme
                      ) {
                        const idx = Number(e.key) - 1;
                        if (idx < liveImeResult.activeIme.candidates.length) {
                          e.preventDefault();
                          selectImeCandidate(idx);
                        }
                      }
                    }}
                    onFocus={() => setIsInputFocused(true)}
                    onBlur={() => setIsInputFocused(false)}
                    className="kotobako-hidden-input"
                    aria-label="Escribe la palabra en japonés"
                    autoComplete="new-password"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    autoFocus
                  />
                ) : null}
              </div>

              {!isTabletMode ? (
                <div className="ime-candidate-bar-slot" aria-live="polite">
                  {phase === 'typing' && liveImeResult.activeIme ? (
                    <div
                      className="ime-candidate-bar"
                      role="listbox"
                      aria-label="Candidatos de kanji (IME)"
                    >
                      {liveImeResult.activeIme.candidates.map((cand, idx) => {
                        const isAct = idx === liveImeResult.activeIme?.selectedIndex;
                        return (
                          <button
                            key={`${cand}-${idx}`}
                            type="button"
                            role="option"
                            aria-selected={isAct}
                            className={`ime-candidate-pill ${isAct ? 'is-active' : ''}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => selectImeCandidate(idx)}
                          >
                            <span className="ime-candidate-num">{idx + 1}</span>
                            <span className="ime-candidate-text" lang="ja">
                              {cand}
                            </span>
                          </button>
                        );
                      })}
                      <span className="ime-candidate-hint">
                        {isSentenceMode ? 'Tab / 1–9' : 'Espacio / Tab / 1–9'}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {voiceActive || voiceError ? (
                <div
                  className={`kotobako-voice-bar ${
                    voiceFeedback?.kind === 'ok'
                      ? 'is-ok'
                      : voiceFeedback?.kind === 'wrong'
                        ? 'is-wrong'
                        : voiceState === 'hearing'
                          ? 'is-hearing'
                          : ''
                  }`}
                  role="status"
                  aria-live="polite"
                >
                  <span className="kotobako-voice-dot" aria-hidden="true" />
                  <span className="kotobako-voice-text">
                    {voiceError
                      ? voiceError
                      : voiceFeedback
                        ? voiceFeedback.text
                        : voiceMuted
                          ? 'Micrófono en silencio'
                          : isCardAudioPlaying
                            ? 'Pausado mientras suena el audio…'
                            : voicePartialText
                              ? `Oído: 「${voicePartialText}」`
                              : voiceState === 'hearing'
                                ? 'Detectando voz japonesa…'
                                : voiceLastHeardText && phase !== 'typing'
                                  ? `Último: 「${voiceLastHeardText}」`
                                  : 'Escuchando en japonés (manos libres)…'}
                  </span>
                  {voiceActive ? (
                    <button
                      type="button"
                      className={`kotobako-voice-mute-btn ${voiceMuted ? 'is-muted' : ''}`}
                      onClick={() => {
                        soundEngine.playHover();
                        toggleVoiceMute();
                      }}
                    >
                      {voiceMuted ? 'Reanudar mic' : 'Silenciar mic'}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {isTabletMode ? (
                <TabletPad
                  chalkMode={!isPixel}
                  targetScript={isSentenceMode ? 'hiragana' : currentCard.script}
                  existingPrefix={rawInput}
                  expectedAnswers={
                    isSentenceMode && sentenceTarget
                      ? [sentenceTarget.kanjiSentence, sentenceTarget.kanaSentence]
                      : [
                          currentCard.kana,
                          currentCard.kanji,
                          ...(currentCard.acceptedKana ?? []),
                        ]
                  }
                  hasAnswerText={rawInput.trim() !== ''}
                  disabled={phase !== 'typing'}
                  tabletUsePressure={options.tabletUsePressure}
                  tabletPressureSensitivity={options.tabletPressureSensitivity}
                  tabletStrokeWidth={options.tabletStrokeWidth}
                  tabletSmoothing={options.tabletSmoothing}
                  tabletBindings={options.tabletBindings}
                  onConfirmText={handleTabletConfirmText}
                  onSubmitAnswer={handleSubmitAnswer}
                  onBackspaceChar={() => {
                    if (phase !== 'typing') return;
                    setRawInput((prev) => {
                      const chars = Array.from(prev);
                      chars.pop();
                      return chars.join('');
                    });
                  }}
                  onClearAnswer={() => {
                    if (phase !== 'typing') return;
                    setRawInput('');
                  }}
                  onSkip={handleSkip}
                  resetKey={`${currentCard.id}-${index}-${options.practiceMode}`}
                  placeholder={
                    isSentenceMode
                      ? 'Traza la oración en japonés aquí'
                      : 'Traza la palabra completa aquí'
                  }
                />
              ) : (
                <div className="kotobako-action-bar">
                  <button
                    type="button"
                    className="kotobako-ink-btn is-accent"
                    disabled={phase !== 'typing' || rawInput.trim() === ''}
                    onClick={handleSubmitAnswer}
                  >
                    Comprobar ↵
                  </button>

                  <button
                    type="button"
                    className="kotobako-ink-btn is-skip"
                    disabled={phase !== 'typing'}
                    onClick={handleSkip}
                    aria-label="Saltar"
                    title="Saltar y ver respuesta"
                  >
                    →
                  </button>
                </div>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};
