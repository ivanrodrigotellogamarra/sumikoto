import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import type { FullSentenceTarget } from '../../core/japaneseInput';
import type { PracticeCard } from '../../types/app';
import type { CardPhase, PracticeView } from './practiceUtils';

export interface UsePracticeAudioParams {
  view: PracticeView;
  roundDone: boolean;
  phase: CardPhase;
  currentCard: PracticeCard | undefined;
  isFirstEncounter: boolean;
  isListeningMode: boolean;
  isSentenceMode: boolean;
  activeListeningSentence: boolean;
  sentenceTarget: FullSentenceTarget | null;
  autoVoice: boolean;
}

export function usePracticeAudio({
  view,
  roundDone,
  phase,
  currentCard,
  isFirstEncounter,
  isListeningMode,
  isSentenceMode,
  activeListeningSentence,
  sentenceTarget,
  autoVoice,
}: UsePracticeAudioParams) {
  const [isCardAudioPlaying, setIsCardAudioPlaying] = useState(false);
  const cardAudioPlayingCountRef = useRef(0);
  const cardAudioCooldownTimerRef = useRef<number | null>(null);

  const playCardAudioTracked = useCallback(
    (fallbackText: string, customAudioDataUrl?: string, rate = 0.95) => {
      if (cardAudioCooldownTimerRef.current !== null) {
        window.clearTimeout(cardAudioCooldownTimerRef.current);
        cardAudioCooldownTimerRef.current = null;
      }
      cardAudioPlayingCountRef.current += 1;
      setIsCardAudioPlaying(true);
      void soundEngine.playWordAudioAsync(fallbackText, customAudioDataUrl, rate).finally(() => {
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
        isSentenceMode && sentenceTarget ? sentenceTarget.kanjiSentence : currentCard.kana;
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
      !autoVoice ||
      !currentCard
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      playFirstEncounterAudio(0.95);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [autoVoice, currentCard, isFirstEncounter, phase, playFirstEncounterAudio, roundDone, view]);

  const playCurrentListeningAudio = useCallback(
    (rate = 0.95) => {
      if (!currentCard) return;
      const speakTarget =
        activeListeningSentence && sentenceTarget ? sentenceTarget.kanjiSentence : currentCard.kana;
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

  return {
    isCardAudioPlaying,
    playCardAudioTracked,
    playFirstEncounterAudio,
    playCurrentListeningAudio,
  };
}
