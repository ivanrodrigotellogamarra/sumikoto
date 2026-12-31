import React from 'react';
import { KanjiDrawCanvas } from '../../components/KanjiDrawCanvas';
import {
  KANJI_CHAR_RE,
  type SequenceRecognitionResult,
  type SingleKanjiRecognitionResult,
} from '../../core/handwritingRecognizer';
import type {
  AppOptions,
  KanjiPracticeMode,
  KanjiPracticeSettings,
  PracticeCard,
} from '../../types/app';
import type { KanjiExerciseTarget, WordPhase } from './kanjiUtils';

export interface KanjiSessionViewProps {
  practiceMode?: KanjiPracticeMode;
  currentCard: PracticeCard;
  exerciseTarget?: KanjiExerciseTarget | null;
  index: number;
  wordChars: string[];
  kanjiIndices: number[];
  activeKanjiPos: number;
  completedPositions: number[];
  committedText?: string;
  committedCharCount?: number;
  canUndoCommitted?: boolean;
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
  onSequenceRecognized?: (res: SequenceRecognitionResult) => void;
  onUndoCommitted?: () => void;
  onClearCommitted?: () => void;
  onSkip: () => void;
  onAdvance: () => void;
}

export const KanjiSessionView: React.FC<KanjiSessionViewProps> = ({
  practiceMode = 'single',
  currentCard,
  exerciseTarget,
  index,
  wordChars,
  kanjiIndices,
  activeKanjiPos,
  completedPositions,
  committedText = '',
  committedCharCount = 0,
  canUndoCommitted = false,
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
  onSequenceRecognized,
  onUndoCommitted,
  onClearCommitted,
  onSkip,
  onAdvance,
}) => {
  if (practiceMode !== 'single' && exerciseTarget) {
    const isSentence = practiceMode === 'sentence';
    const totalDrawable = Array.from(exerciseTarget.drawableTarget).length;
    const defaultPrompt = isSentence
      ? `Traza la oración completa (${totalDrawable} caracteres: kanji, partículas y kana) de golpe o por tramos y pulsa OK`
      : `Traza la palabra completa (${totalDrawable} caracteres: kanji y kana) y pulsa OK`;
    const statusHint = isSentence
      ? `${exerciseTarget.kanjiChars.length} ${exerciseTarget.kanjiChars.length === 1 ? 'kanji' : 'kanjis'} · ${totalDrawable} car. · Todo junto o por tramos`
      : `Palabra completa · ${exerciseTarget.kanjiChars.length} ${exerciseTarget.kanjiChars.length === 1 ? 'kanji' : 'kanjis'} + kana`;

    return (
      <section
        className="kanji-studio-layout is-wide-mode"
        aria-label={
          isSentence ? 'Práctica de oración completa con tableta' : 'Práctica de palabra completa con tableta'
        }
      >
        <div className={`kanji-word-panel is-wide ${wrongShake ? 'is-wrong-shake' : ''}`}>
          <span className="kanji-word-kicker">
            {currentCard.category} · #{currentCard.rank} ·{' '}
            {isSentence ? 'Oración completa' : 'Palabra completa'}
          </span>

          <h3 className={`kanji-word-meaning ${isSentence ? 'is-sentence' : ''}`}>
            {exerciseTarget.promptEs}
          </h3>

          {settings.showKanaReading ? (
            <p className={`kanji-word-kana ${isSentence ? 'is-sentence' : ''}`} lang="ja">
              {exerciseTarget.readingKana}
            </p>
          ) : null}

          {!isSentence && options.showNuance && currentCard.nuanceEs ? (
            <p className="kanji-word-nuance">({currentCard.nuanceEs})</p>
          ) : null}

          <div
            className={`kanji-word-slots ${isSentence ? 'is-sentence-slots' : 'is-word-slots'}`}
            lang="ja"
            aria-label={isSentence ? 'Progreso de la oración' : 'Progreso de la palabra completa'}
          >
            {exerciseTarget.slots.map((slot, slotIdx) => {
              if (slot.kind === 'punct') {
                return (
                  <span key={`${slotIdx}-${slot.char}`} className="kanji-slot-punct">
                    {slot.char}
                  </span>
                );
              }
              const isDone = wordPhase === 'completed' || slot.drawIndex < committedCharCount;
              const isNext = wordPhase === 'drawing' && slot.drawIndex === committedCharCount && !isDone;
              const showChar = isDone || isRevealed;

              return (
                <div
                  key={`${slotIdx}-${slot.char}`}
                  className={`kanji-slot-box ${slot.kind === 'kana' ? 'is-kana-slot' : 'is-kanji-slot'} ${isDone ? 'is-done' : ''} ${isNext ? 'is-active' : ''} ${isRevealed && !isDone ? 'is-revealed' : ''} ${slot.isTargetWord ? 'is-target-slot' : ''}`}
                >
                  {showChar ? (
                    <span className="kanji-slot-char">{slot.char}</span>
                  ) : (
                    <span className="kanji-slot-index" aria-hidden="true">
                      {slot.kind === 'kanji' ? slot.drawIndex + 1 : '·'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <p className={`kanji-feedback-line is-${feedbackTone}`} role="status" aria-live="polite">
            {feedbackMsg ?? defaultPrompt}
          </p>

          {wordPhase !== 'drawing' ? (
            <button type="button" className="kotobako-ink-btn is-mini" onClick={onAdvance}>
              Siguiente →
            </button>
          ) : null}
        </div>

        <div className="kanji-draw-panel is-wide">
          <KanjiDrawCanvas
            mode={practiceMode}
            expectedKanji=""
            expectedSequence={exerciseTarget.drawableTarget}
            committedPrefix={committedText}
            expectedKana={exerciseTarget.drawableKana}
            targetScript={currentCard.script}
            extraKanjiChars={extraKanjiChars}
            disabled={wordPhase !== 'drawing'}
            resetKey={`${currentCard.id}-${index}-${practiceMode}-${committedCharCount}`}
            isPixel={isPixel}
            tabletUsePressure={options.tabletUsePressure}
            tabletPressureSensitivity={options.tabletPressureSensitivity}
            tabletStrokeWidth={options.tabletStrokeWidth}
            tabletSmoothing={options.tabletSmoothing}
            tabletBindings={options.tabletBindings}
            onRecognized={onRecognized}
            onSequenceRecognized={onSequenceRecognized}
            canUndoCommitted={canUndoCommitted}
            onUndoCommitted={onUndoCommitted}
            onClearCommitted={onClearCommitted}
            onSkip={onSkip}
            statusHint={statusHint}
          />
        </div>
      </section>
    );
  }

  return (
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
};
