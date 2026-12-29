import React from 'react';
import { AudioSpeakButton } from '../../components/AudioIcon';
import { soundEngine } from '../../core/audio';
import { parseFuriganaTokens } from '../../core/japaneseInput';
import type { GrammarPoint, PracticeCard } from '../../types/app';
import { renderAnnotatedGrammarJa, renderTextWithHighlights } from './grammarMarkup';
import { tokensToPlainJa, type LiveDeckExample } from './grammarUtils';

export interface GrammarDetailPanelProps {
  activePoint: GrammarPoint;
  activeCategoryLabel: string;
  activeDeckName: string;
  activeIndexInAll: number;
  totalPointsCount: number;
  isStudied: boolean;
  showFurigana: boolean;
  cardById: Map<string, PracticeCard>;
  liveDeckExamples: LiveDeckExample[];
  quizChoice: string | null;
  getWordChipStatus: (wordId: string) => 'mastered' | 'learning' | 'trouble' | 'new';
  onToggleStudied: () => void;
  onSelectQuizChoice: (choice: string | null) => void;
  onPrev: () => void;
  onNext: () => void;
}

export const GrammarDetailPanel: React.FC<GrammarDetailPanelProps> = ({
  activePoint,
  activeCategoryLabel,
  activeDeckName,
  activeIndexInAll,
  totalPointsCount,
  isStudied,
  showFurigana,
  cardById,
  liveDeckExamples,
  quizChoice,
  getWordChipStatus,
  onToggleStudied,
  onSelectQuizChoice,
  onPrev,
  onNext,
}) => (
  <section className="grammar-detail" aria-label={activePoint.title}>
    <div className="grammar-detail-scroll">
      <div className="grammar-detail-head">
        <span className="grammar-hero-badge" lang="ja">
          {activePoint.badge}
        </span>
        <div className="grammar-detail-title-wrap">
          <div className="grammar-detail-kicker-row">
            <span className="grammar-cat-tag">{activeCategoryLabel}</span>
            {activePoint.isCustomDeckPoint ? (
              <span className="grammar-custom-badge is-detail">Del mazo ({activeDeckName})</span>
            ) : null}
          </div>
          <h3 className="grammar-detail-title">{activePoint.title}</h3>
          <p className="grammar-detail-summary">{activePoint.summaryEs}</p>
        </div>
        <button
          type="button"
          className={`kotobako-ink-btn is-mini grammar-study-btn ${isStudied ? 'is-studied' : 'is-primary-ink'}`}
          onClick={onToggleStudied}
        >
          {isStudied ? 'Estudiado ✓' : '✓ Marcar estudiado'}
        </button>
      </div>

      <div className="grammar-formula-bar" aria-label="Estructura gramatical">
        <span className="grammar-formula-label">Estructura</span>
        <div className="grammar-formula-tokens">
          {activePoint.formula.map((part, idx) => (
            <span key={idx} className={`grammar-formula-token ${part.highlight ? 'is-hl' : ''}`}>
              {part.text}
            </span>
          ))}
        </div>
      </div>

      <p className="grammar-explanation">{activePoint.explanationEs}</p>

      {activePoint.tipEs ? (
        <div className="grammar-tip-box">
          <strong>Consejo:</strong> {activePoint.tipEs}
        </div>
      ) : null}

      <div className="grammar-section-block">
        <h4 className="grammar-section-title">Ejemplos con palabras del mazo</h4>
        <div className="grammar-examples-list">
          {activePoint.examples.map((ex, idx) => {
            const plainJa = tokensToPlainJa(parseFuriganaTokens(ex.annotatedJa));
            return (
              <article key={idx} className="grammar-example-card">
                <div className="grammar-example-top">
                  <p className="grammar-example-ja" lang="ja">
                    {renderAnnotatedGrammarJa(ex.annotatedJa, showFurigana, ex.highlightTargets)}
                  </p>
                  <AudioSpeakButton
                    className="srs-audio-btn"
                    title="Escuchar pronunciación"
                    ariaLabel="Escuchar pronunciación"
                    onClick={() => soundEngine.speakKana(plainJa)}
                  />
                </div>
                <p className="grammar-example-es">{ex.meaningEs}</p>
                {ex.deckWordIds.length > 0 ? (
                  <div className="grammar-word-chips">
                    {ex.deckWordIds.map((wid) => {
                      const w = cardById.get(wid);
                      if (!w) return null;
                      const status = getWordChipStatus(wid);
                      return (
                        <span
                          key={wid}
                          className={`grammar-word-chip is-${status}`}
                          title={`#${w.rank} ${w.kanji} (${w.kana}) — ${w.meaningEs}`}
                        >
                          <strong lang="ja">{w.kanji}</strong>
                          <span>{w.meaningEs.split('/')[0].trim()}</span>
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>

      {liveDeckExamples.length > 0 ? (
        <div className="grammar-section-block">
          <h4 className="grammar-section-title">
            Ejemplos encontrados en tu mazo actual ({activeDeckName})
          </h4>
          <div className="grammar-deck-examples">
            {liveDeckExamples.map((ex) => (
              <article key={ex.card.id} className="grammar-example-card is-deck-live">
                <div className="grammar-example-top">
                  <div className="grammar-deck-live-head">
                    <span className="grammar-rank-pill">#{ex.card.rank}</span>
                    <p className="grammar-example-ja is-compact" lang="ja">
                      {renderAnnotatedGrammarJa(
                        ex.annotatedJa,
                        showFurigana,
                        ex.matchedTokens,
                        ex.matchedRanges,
                      )}
                    </p>
                  </div>
                  <AudioSpeakButton
                    className="srs-audio-btn"
                    title="Escuchar pronunciación"
                    ariaLabel="Escuchar pronunciación"
                    onClick={() =>
                      soundEngine.playWordAudio(
                        ex.kanjiPlain,
                        ex.card.customSentenceAudioDataUrl || ex.card.customAudioDataUrl,
                      )
                    }
                  />
                </div>
                <p className="grammar-example-es">{ex.cleanEs}</p>
              </article>
            ))}
          </div>
        </div>
      ) : null}

      {activePoint.quiz ? (
        <div className="grammar-section-block">
          <h4 className="grammar-section-title">Práctica rápida</h4>
          <div className="grammar-quiz-card">
            <p className="grammar-quiz-ja" lang="ja">
              <span>{renderAnnotatedGrammarJa(activePoint.quiz.promptBeforeJa, showFurigana)}</span>
              <span
                className={`grammar-quiz-blank ${
                  quizChoice === null
                    ? ''
                    : quizChoice === activePoint.quiz.answer
                      ? 'is-ok'
                      : 'is-wrong'
                }`}
              >
                {quizChoice ?? '＿＿'}
              </span>
              <span>{renderAnnotatedGrammarJa(activePoint.quiz.promptAfterJa, showFurigana)}</span>
            </p>
            <p className="grammar-quiz-es">{activePoint.quiz.meaningEs}</p>

            <div className="grammar-quiz-options">
              {activePoint.quiz.options.map((opt) => {
                const isPicked = quizChoice === opt;
                const isAnswer = opt === activePoint.quiz?.answer;
                const stateCls =
                  quizChoice === null
                    ? ''
                    : isPicked
                      ? isAnswer
                        ? 'is-ok'
                        : 'is-wrong'
                      : isAnswer
                        ? 'is-hint-ok'
                        : '';
                return (
                  <button
                    key={opt}
                    type="button"
                    className={`grammar-quiz-opt ${stateCls}`}
                    onClick={() => {
                      onSelectQuizChoice(opt);
                      if (opt === activePoint.quiz?.answer) {
                        soundEngine.playConfirm();
                      } else {
                        soundEngine.playWrong(false);
                      }
                    }}
                  >
                    {renderTextWithHighlights(opt, [])}
                  </button>
                );
              })}
            </div>

            {quizChoice !== null ? (
              <div className="grammar-quiz-feedback">
                <p className={quizChoice === activePoint.quiz.answer ? 'is-ok' : 'is-wrong'}>
                  {quizChoice === activePoint.quiz.answer
                    ? '¡Correcto! '
                    : `Respuesta correcta: ${activePoint.quiz.answer}. `}
                  {activePoint.quiz.explanationEs}
                </p>
                <button
                  type="button"
                  className="kotobako-ink-btn is-mini"
                  onClick={() => onSelectQuizChoice(null)}
                >
                  Reintentar
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>

    <footer className="grammar-detail-footer">
      <button
        type="button"
        className="kotobako-ink-btn is-mini"
        disabled={activeIndexInAll <= 0}
        onClick={onPrev}
      >
        ← Anterior
      </button>
      <span className="grammar-footer-index">
        {activeIndexInAll + 1} / {totalPointsCount}
      </span>
      <button
        type="button"
        className="kotobako-ink-btn is-mini"
        disabled={activeIndexInAll >= totalPointsCount - 1}
        onClick={onNext}
      >
        Siguiente →
      </button>
    </footer>
  </section>
);
