import React from 'react';
import { soundEngine } from '../../core/audio';
import type { KanaQuizItem } from '../../data/kanaData';
import type { KanaScriptMode } from '../../types/app';
import {
  formatDuration,
  formatSec,
  type KanaSummaryStats,
  type SessionSnapshot,
  type SummaryMode,
} from './kanaUtils';

export interface KanaSummaryViewProps {
  session: SessionSnapshot;
  summaryMode: SummaryMode;
  summaryStats: KanaSummaryStats;
  showAllTimes: boolean;
  onToggleShowAllTimes: () => void;
  onRestart: () => void;
  onRetryWrong: (items: KanaQuizItem[], script: KanaScriptMode) => void;
  onKeepGoing: () => void;
  onBackToSetup: () => void;
}

export const KanaSummaryView: React.FC<KanaSummaryViewProps> = ({
  session,
  summaryMode,
  summaryStats,
  showAllTimes,
  onToggleShowAllTimes,
  onRestart,
  onRetryWrong,
  onKeepGoing,
  onBackToSetup,
}) => (
  <section className="kana-summary-wrap">
    <div className="kana-summary-head">
      <h3>{summaryMode === 'completed' ? '¡Sesión completada!' : 'Práctica en pausa'}</h3>
      <p>
        {summaryMode === 'completed'
          ? `${summaryStats.accuracy}% de precisión · ${session.initialItems.length} respondidos · ${formatDuration(session.elapsedMs)}`
          : `${session.answeredKeys.length} / ${session.initialItems.length} respondidos · ${formatDuration(session.elapsedMs)}`}
      </p>
    </div>

    {summaryMode === 'completed' ? (
      <div className="kana-summary-sections">
        <div className="kana-summary-block">
          <h4>
            Respuestas correctas{' '}
            <span className="kana-count-badge">{summaryStats.correctItems.length}</span>
          </h4>
          {summaryStats.correctItems.length > 0 ? (
            <div className="kana-pill-grid">
              {summaryStats.correctItems.map((it) => (
                <button
                  key={it.itemKey}
                  type="button"
                  className={`kana-result-pill is-solid is-${it.script}`}
                  title={`${it.char} (${it.def.accepted.join(' / ')}) · Clic para escuchar`}
                  onClick={() => {
                    soundEngine.playHover();
                    soundEngine.speakKana(it.char);
                  }}
                >
                  {it.char}
                </button>
              ))}
            </div>
          ) : (
            <p className="kana-empty-note">Ningún acierto directo en esta ronda.</p>
          )}
        </div>

        <div className="kana-summary-block">
          <h4>
            Respuestas incorrectas{' '}
            <span className="kana-count-badge is-wrong">{summaryStats.wrongItems.length}</span>
          </h4>
          {summaryStats.wrongItems.length > 0 ? (
            <div className="kana-pill-grid">
              {summaryStats.wrongItems.map((it) => (
                <button
                  key={it.itemKey}
                  type="button"
                  className="kana-result-pill is-outlined"
                  title={`${it.char} (${it.def.accepted.join(' / ')}) · Clic para escuchar`}
                  onClick={() => {
                    soundEngine.playHover();
                    soundEngine.speakKana(it.char);
                  }}
                >
                  <span>{it.char}</span>
                  <small>{it.def.romaji}</small>
                </button>
              ))}
            </div>
          ) : (
            <p className="kana-empty-note">¡Sin errores en esta sesión!</p>
          )}
        </div>

        <div className="kana-summary-block">
          <div className="kana-block-head-row">
            <h4>Tiempo de respuesta</h4>
            {summaryStats.timedItems.length > 10 ? (
              <button type="button" className="kana-mini-ink-btn" onClick={onToggleShowAllTimes}>
                {showAllTimes
                  ? 'Mostrar menos'
                  : `Mostrar ${summaryStats.timedItems.length - 10} más`}
              </button>
            ) : null}
          </div>
          <div className="kana-time-grid">
            {(showAllTimes ? summaryStats.timedItems : summaryStats.timedItems.slice(0, 10)).map(
              ({ item, ms }) => (
                <button
                  key={item.itemKey}
                  type="button"
                  className="kana-time-chip"
                  title={`${item.char} (${item.def.romaji})`}
                  onClick={() => {
                    soundEngine.playHover();
                    soundEngine.speakKana(item.char);
                  }}
                >
                  <span className={`kana-result-pill is-solid is-${item.script}`}>{item.char}</span>
                  <span className="kana-time-val">{formatSec(ms)}</span>
                </button>
              ),
            )}
          </div>
        </div>
      </div>
    ) : (
      <div className="kana-summary-sections">
        <div className="kana-summary-block">
          <h4>
            Sin responder{' '}
            <span className="kana-count-badge">{summaryStats.unansweredItems.length}</span>
          </h4>
          <div className="kana-pill-grid">
            {summaryStats.unansweredItems.map((it) => (
              <button
                key={it.itemKey}
                type="button"
                className="kana-result-pill is-outlined"
                title={`${it.char} (${it.def.romaji})`}
                onClick={() => {
                  soundEngine.playHover();
                  soundEngine.speakKana(it.char);
                }}
              >
                <span>{it.char}</span>
              </button>
            ))}
          </div>
          <p className="kana-unfinished-ask">
            Quedan {summaryStats.unansweredItems.length} kana por practicar. ¿Continuar?
          </p>
        </div>
      </div>
    )}

    <footer className="kana-summary-actions">
      {summaryMode === 'completed' ? (
        <>
          <button type="button" className="kotobako-ink-btn is-primary-ink" onClick={onRestart}>
            ↻ Practicar de nuevo
          </button>
          {summaryStats.wrongItems.length > 0 ? (
            <button
              type="button"
              className="kotobako-ink-btn"
              onClick={() => onRetryWrong(summaryStats.wrongItems, session.script)}
            >
              Repasar errores ({summaryStats.wrongItems.length})
            </button>
          ) : null}
        </>
      ) : (
        <button type="button" className="kotobako-ink-btn is-primary-ink" onClick={onKeepGoing}>
          Seguir practicando →
        </button>
      )}

      <button type="button" className="kotobako-ink-btn" onClick={onBackToSetup}>
        ← Cambiar kana
      </button>
    </footer>
  </section>
);
