import React from 'react';
import { KanjiDrawCanvas } from '../../components/KanjiDrawCanvas';
import { KANJI_CHAR_RE, type SingleKanjiRecognitionResult } from '../../core/handwritingRecognizer';
import type { AppOptions, KanjiPracticeSettings, PracticeCard } from '../../types/app';
import type { WordPhase } from './kanjiUtils';

export interface KanjiSessionViewProps {
  currentCard: PracticeCard;
  index: number;
  wordChars: string[];
  kanjiIndices: number[];
  activeKanjiPos: number;
  completedPositions: number[];
  expectedKanji: string;
  extraKanjiChars: string[];
  wordPhase: WordPhase;
  isRevealed: boolean;
  feedbackMsg: string | null;
  feedbackTone: 'neutral' | 'ok' | 'wrong';
  wrongShake: boolean;
  isPixel: boolean;
  settings: KanjiPracticeSettings;
  options: AppOptions;
  onRecognized: (res: SingleKanjiRecognitionResult) => void;
  onSkip: () => void;
  onAdvance: () => void;
}

export const KanjiSessionView: React.FC<KanjiSessionViewProps> = ({
  currentCard,
  index,
  wordChars,
  kanjiIndices,
  activeKanjiPos,
  completedPositions,
  expectedKanji,
  extraKanjiChars,
  wordPhase,
  isRevealed,
  feedbackMsg,
  feedbackTone,
  wrongShake,
  isPixel,
  settings,
  options,
  onRecognized,
  onSkip,
  onAdvance,
}) => (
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
          const isDone = wordPhase === 'completed' || completedPositions.includes(kanjiPos);
          const isActive = wordPhase === 'drawing' && kanjiPos === activeKanjiPos && !isDone;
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

      <p className={`kanji-feedback-line is-${feedbackTone}`} role="status" aria-live="polite">
        {feedbackMsg ??
          `Kanji ${activeKanjiPos + 1} de ${kanjiIndices.length} · Traza el kanji en el lienzo y pulsa OK`}
      </p>

      {wordPhase !== 'drawing' ? (
        <button type="button" className="kotobako-ink-btn is-mini" onClick={onAdvance}>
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
        onRecognized={onRecognized}
        onSkip={onSkip}
        statusHint={`Palabra con ${kanjiIndices.length} ${kanjiIndices.length === 1 ? 'kanji' : 'kanjis'} · Solo tableta gráfica`}
      />
    </div>
  </section>
);
