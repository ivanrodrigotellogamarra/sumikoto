import React from 'react';
import { soundEngine } from '../../core/audio';
import type { KanjiPracticeMode, PracticeCard } from '../../types/app';

export interface KanjiSummaryViewProps {
  practiceMode?: KanjiPracticeMode;
  activeDeckName: string;
  deck: PracticeCard[];
  wordsCompletedCount: number;
  kanjisDrawnCount: number;
  bestStreak: number;
  missedCards: PracticeCard[];
  onClose: () => void;
  onBackToSetup: () => void;
  onRetry: () => void;
}

export const KanjiSummaryView: React.FC<KanjiSummaryViewProps> = ({
  practiceMode = 'single',
  activeDeckName,
  deck,
  wordsCompletedCount,
  kanjisDrawnCount,
  bestStreak,
  missedCards,
  onClose,
  onBackToSetup,
  onRetry,
}) => (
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
        <span>{practiceMode === 'sentence' ? 'Oraciones' : 'Palabras'}</span>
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
      <button type="button" className="kotobako-ink-btn" onClick={onBackToSetup}>
        Elegir palabras
      </button>
      <button
        type="button"
        className="kotobako-ink-btn is-accent"
        onClick={() => {
          soundEngine.playConfirm();
          onRetry();
        }}
      >
        Practicar otra vez
      </button>
    </div>
  </section>
);
