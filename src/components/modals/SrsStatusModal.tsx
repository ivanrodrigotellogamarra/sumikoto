import React, { useEffect, useMemo } from 'react';
import { soundEngine } from '../../core/audio';
import { computeTimeSrsSummary } from '../../core/srs';
import type { AppOptions, Profile } from '../../types/app';

interface SrsStatusModalProps {
  activeProfile: Profile | null;
  allProfileCardIds: Set<string>;
  nowTick: number;
  options: AppOptions;
  onGoPractice: () => void;
  onGoProgress: () => void;
  onClose: () => void;
}

function formatNextReviewDate(ms: number): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export const SrsStatusModal: React.FC<SrsStatusModalProps> = ({
  activeProfile,
  allProfileCardIds,
  nowTick,
  options,
  onGoPractice,
  onGoProgress,
  onClose,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel
    ? './assets/pixel/bg_progress_pixel.png'
    : './assets/sumie/bg_progress_sumie.png';

  const summary = useMemo(
    () => computeTimeSrsSummary(activeProfile?.srsMap, allProfileCardIds, nowTick),
    [activeProfile?.srsMap, allProfileCardIds, nowTick],
  );

  const inBlocksCount = useMemo(() => {
    const map = activeProfile?.srsMap ?? {};
    let count = 0;
    for (const entry of Object.values(map)) {
      if (!allProfileCardIds.has(entry.wordId)) continue;
      if (entry.status === 'learning' || entry.status === 'trouble') {
        count += 1;
      }
    }
    return count;
  }, [activeProfile?.srsMap, allProfileCardIds]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === options.keyBindings.back) {
        e.stopPropagation();
        soundEngine.playCancel();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, options.keyBindings.back]);

  const hasGraduated = summary.totalInTimeSrs > 0;

  return (
    <div
      className="kotobako-screen is-srs-status-screen is-framed-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Estado de Repaso SRS"
    >
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        <header className="kotobako-ink-header">
          <button
            type="button"
            className="kotobako-ink-btn is-back"
            onClick={() => {
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">REPASO SRS</h2>
            <div className="kotobako-ink-meta">
              <span>{summary.totalInTimeSrs} graduadas en SRS</span>
              <span>·</span>
              <span>{inBlocksCount} en bloques</span>
            </div>
          </div>

          <div className="kotobako-ink-tags">
            {activeProfile ? (
              <span className="kotobako-ink-tag is-user">{activeProfile.name}</span>
            ) : null}
          </div>
        </header>

        <div className="srs-status-body">
          <div className="srs-status-card">
            <div className="srs-status-seal" lang="ja" aria-hidden="true">
              復
            </div>

            {hasGraduated ? (
              <>
                <h3 className="srs-status-heading">¡Al día con tu Repaso SRS!</h3>
                <p className="srs-status-desc">
                  No tienes repasos vencidos en este momento. Tus{' '}
                  <strong>{summary.totalInTimeSrs}</strong>{' '}
                  {summary.totalInTimeSrs === 1 ? 'tarjeta graduada está' : 'tarjetas graduadas están'}{' '}
                  programada{summary.totalInTimeSrs === 1 ? '' : 's'} por tiempo.
                </p>

                <div className="srs-status-countdown-box">
                  <span className="srs-status-countdown-label">Próximo repaso</span>
                  <strong className="srs-status-countdown-value">{summary.countdownLabel}</strong>
                  {summary.nextDueAtMs !== null ? (
                    <small className="srs-status-countdown-date">
                      {formatNextReviewDate(summary.nextDueAtMs)}
                    </small>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <h3 className="srs-status-heading">Aún no hay tarjetas en Repaso SRS</h3>
                <p className="srs-status-desc">
                  Completa tus bloques en <strong>COMENZAR</strong> hasta nivel 5 (15 pasos) y
                  aciértalas <strong>3 veces seguidas (3/3)</strong> para graduarlas al Repaso SRS
                  por tiempo.
                </p>
                {inBlocksCount > 0 ? (
                  <p className="srs-status-subnote">
                    Actualmente tienes <strong>{inBlocksCount}</strong>{' '}
                    {inBlocksCount === 1 ? 'tarjeta avanzando' : 'tarjetas avanzando'} en tus
                    bloques a corto plazo.
                  </p>
                ) : null}
              </>
            )}

            <div className="srs-status-actions">
              <button
                type="button"
                className="kotobako-ink-btn is-primary-ink"
                onClick={() => {
                  soundEngine.playConfirm();
                  onGoPractice();
                }}
              >
                Ir a COMENZAR
              </button>
              <button
                type="button"
                className="kotobako-ink-btn"
                onClick={() => {
                  soundEngine.playHover();
                  onGoProgress();
                }}
              >
                Ver progreso
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
