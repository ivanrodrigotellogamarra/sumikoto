import React from 'react';
import { KotobakoMiniScene } from '../../components/KotobakoMiniScene';
import { KotobakoRpgArt } from '../../components/KotobakoRpgArt';
import { soundEngine } from '../../core/audio';
import type { KotobakoWord } from '../../data/kotobakoWords';
import type { PracticeCard } from '../../types/app';

export interface PracticeSummaryViewProps {
  variant: 'empty' | 'adaptive_complete' | 'round_done';
  isClozeMode: boolean;
  isSentenceMode: boolean;
  isPixel: boolean;
  activeDeckName: string;
  isAdaptiveMode: boolean;
  correctCount: number;
  sessionStepsDone: number;
  deckLength: number;
  bestStreak: number;
  skippedCards: PracticeCard[];
  onSwitchToWordMode: () => void;
  onOpenSelector: () => void;
  onPracticeSequential: () => void;
  onClose: () => void;
  onPracticeAgain: () => void;
}

export const PracticeSummaryView: React.FC<PracticeSummaryViewProps> = ({
  variant,
  isClozeMode,
  isSentenceMode,
  isPixel,
  activeDeckName,
  isAdaptiveMode,
  correctCount,
  sessionStepsDone,
  deckLength,
  bestStreak,
  skippedCards,
  onSwitchToWordMode,
  onOpenSelector,
  onPracticeSequential,
  onClose,
  onPracticeAgain,
}) => {
  if (variant === 'empty') {
    return (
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
          <button type="button" className="kotobako-ink-btn is-accent" onClick={onSwitchToWordMode}>
            Cambiar a 1 Palabra
          </button>
          <button type="button" className="kotobako-ink-btn" onClick={onOpenSelector}>
            Abrir Lista
          </button>
        </div>
      </section>
    );
  }

  if (variant === 'adaptive_complete') {
    return (
      <section className="kotobako-summary">
        <div className="kotobako-summary-head">
          <h3>¡Bloques completados!</h3>
          <p>
            Todas las palabras de esta selección pasaron al apartado de <strong>REPASO SRS</strong>{' '}
            por tiempo. Agrega más bloques para seguir aprendiendo palabras nuevas.
          </p>
        </div>
        <div className="kotobako-summary-actions">
          <button type="button" className="kotobako-ink-btn is-accent" onClick={onOpenSelector}>
            Elegir otros bloques
          </button>
          <button type="button" className="kotobako-ink-btn" onClick={onPracticeSequential}>
            Practicar libremente (sin SRS)
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="kotobako-summary">
      <div className="kotobako-summary-head">
        <h3>¡Sesión completada!</h3>
        <p>Resumen de tu práctica en {activeDeckName}</p>
      </div>

      <div className="kotobako-summary-stats">
        <div className="summary-stat-card">
          <strong>
            {correctCount} /{' '}
            {isAdaptiveMode
              ? Math.max(correctCount + skippedCards.length, sessionStepsDone)
              : deckLength}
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
          ¡Impecable! Completaste las {deckLength} tarjetas sin fallos ni saltos.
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
        <button type="button" className="kotobako-ink-btn" onClick={onOpenSelector}>
          Elegir tarjetas
        </button>
        <button
          type="button"
          className="kotobako-ink-btn is-accent"
          onClick={() => {
            soundEngine.playConfirm();
            onPracticeAgain();
          }}
        >
          Practicar otra vez
        </button>
      </div>
    </section>
  );
};
