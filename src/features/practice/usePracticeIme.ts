import { useCallback, useEffect, useMemo, useState } from 'react';
import { soundEngine } from '../../core/audio';
import {
  checkFullSentenceMatch,
  checkLiveWordMatch,
  convertLiveRomaji,
  convertLiveSentenceKanjiBlind,
  convertLiveWordKanjiBlind,
  type FullSentenceTarget,
} from '../../core/japaneseInput';
import type { KanjiLexicon } from '../../core/kanaKanjiDict';
import type { PracticeCard, PracticeMode } from '../../types/app';
import { pruneSentenceImeOverrides, type CardPhase } from './practiceUtils';

export interface UsePracticeImeParams {
  currentCard: PracticeCard | undefined;
  practiceMode: PracticeMode;
  rawInput: string;
  setRawInput: (next: string) => void;
  isSentenceMode: boolean;
  isTabletMode: boolean;
  phase: CardPhase;
  kanjiLexicon: KanjiLexicon;
}

export function usePracticeIme({
  currentCard,
  practiceMode,
  rawInput,
  setRawInput,
  isSentenceMode,
  isTabletMode,
  phase,
  kanjiLexicon,
}: UsePracticeImeParams) {
  const [wordCandidateIdx, setWordCandidateIdx] = useState<number | undefined>(undefined);
  const [singleKanaReady, setSingleKanaReady] = useState(false);
  const [sentenceImeOverrides, setSentenceImeOverrides] = useState<Record<string, number>>({});

  const resetImeState = useCallback(() => {
    setWordCandidateIdx(undefined);
    setSingleKanaReady(false);
    setSentenceImeOverrides({});
  }, []);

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
  }, [currentCard?.id, practiceMode, resetImeState]);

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
  }, [isSentenceMode, isTabletMode, liveConverted.kana, liveConverted.pendingRomaji, phase]);

  const liveImeResult = useMemo(() => {
    if (!currentCard) return { segments: [], displayText: '', activeIme: null };
    if (isSentenceMode) {
      return convertLiveSentenceKanjiBlind(liveConverted, kanjiLexicon, sentenceImeOverrides);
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
      const nextIdx =
        ((idx % active.candidates.length) + active.candidates.length) % active.candidates.length;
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
  }, [liveConverted.pendingRomaji, rawInput, setRawInput]);

  const handleSentenceRawChange = useCallback(
    (nextValRaw: string) => {
      const nextVal = nextValRaw.replace(/\r?\n/g, '');
      setRawInput(nextVal);
      const nextKana = convertLiveRomaji(nextVal, 'hiragana', true).kana;
      setSentenceImeOverrides((prev) => pruneSentenceImeOverrides(prev, nextKana));
    },
    [setRawInput],
  );

  const handleWordRawChange = useCallback(
    (nextValRaw: string) => {
      const nextVal = nextValRaw.replace(/[\s0-9]+/g, '');
      const script = currentCard?.script ?? 'hiragana';
      const prevConv = convertLiveRomaji(rawInput, script, false);
      const nextConv = convertLiveRomaji(nextVal, script, false);
      setRawInput(nextVal);
      if (nextConv.kana !== prevConv.kana || nextConv.pendingRomaji !== prevConv.pendingRomaji) {
        setWordCandidateIdx(undefined);
        setSingleKanaReady(false);
      }
    },
    [currentCard?.script, rawInput, setRawInput],
  );

  const checkCurrentInput = useCallback(
    (candidateRaw: string, sentenceTarget: FullSentenceTarget | null): boolean => {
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
    [currentCard, isSentenceMode, kanjiLexicon, wordCandidateIdx],
  );

  return {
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
  };
}
