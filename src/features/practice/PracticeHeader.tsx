import React from 'react';
import type { AdaptivePickResult } from '../../core/adaptiveScheduler';
import { soundEngine } from '../../core/audio';
import type { AppOptions, PracticeCard, PracticeMode, Profile } from '../../types/app';
import type { CardPhase, PracticeView } from './practiceUtils';

export interface PracticeHeaderProps {
  isSrsMode: boolean;
  view: PracticeView;
  canReturnToSelector?: boolean;
  activeDeckName: string;
  sourceCardsCount: number;
  isAdaptiveMode: boolean;
  adaptivePick: AdaptivePickResult | null;
  options: AppOptions;
  roundDone: boolean;
  sessionStepsDone: number;
  deckLength: number;
  index: number;
  phase: CardPhase;
  streak: number;
  correctCount: number;
  isTabletMode: boolean;
  currentCard: PracticeCard | undefined;
  activeProfile: Profile | null;
  isWordMode: boolean;
  isClozeMode: boolean;
  isSentenceMode: boolean;
  isListeningMode: boolean;
  voiceActive: boolean;
  onBack: () => void;
  onOpenSelector: () => void;
  onShowSummary: () => void;
  onToggleInputMode: () => void;
  onQuickModeChange: (mode: PracticeMode) => void;
  onToggleVoice: () => void;
}

export const PracticeHeader: React.FC<PracticeHeaderProps> = ({
  isSrsMode,
  view,
  canReturnToSelector = false,
  activeDeckName,
  sourceCardsCount,
  isAdaptiveMode,
  adaptivePick,
  options,
  roundDone,
  sessionStepsDone,
  deckLength,
  index,
  phase,
  streak,
  correctCount,
  isTabletMode,
  currentCard,
  activeProfile,
  isWordMode,
  isClozeMode,
  isSentenceMode,
  isListeningMode,
  voiceActive,
  onBack,
  onOpenSelector,
  onShowSummary,
  onToggleInputMode,
  onQuickModeChange,
  onToggleVoice,
}) => {
  return (
    <>
      <header className="kotobako-ink-header">
        <button
          type="button"
          className="kotobako-ink-btn is-back"
          onClick={() => {
            soundEngine.playCancel();
            onBack();
          }}
        >
          {canReturnToSelector ? '← Selección' : '← Atrás'}
        </button>

        <div className="kotobako-ink-title-wrap">
          <h2 className="kotobako-ink-title">{isSrsMode ? 'REPASO SRS' : 'COMENZAR'}</h2>
          {view === 'selector' ? (
            <div className="kotobako-ink-meta">
              <span>
                {activeDeckName} · {sourceCardsCount} disponibles
              </span>
            </div>
          ) : isAdaptiveMode && adaptivePick ? (
            <div className="kotobako-ink-meta">
              {options.roundSize > 0 ? (
                <>
                  <span>
                    {roundDone
                      ? options.roundSize
                      : Math.min(options.roundSize, sessionStepsDone + 1)}{' '}
                    / {options.roundSize}
                  </span>
                  <span>·</span>
                </>
              ) : null}
              <span>
                Bloque {adaptivePick.activeBlockNumber} ({adaptivePick.activeBlockRange[0]}–
                {adaptivePick.activeBlockRange[1]})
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
              <span>
                {roundDone ? deckLength : Math.min(deckLength, index + 1)} / {deckLength}
              </span>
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
                  soundEngine.playHover();
                  onOpenSelector();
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
                    soundEngine.playConfirm();
                    onShowSummary();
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
                  onToggleInputMode();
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

      {/* Barra compacta de cambio rápido entre modos durante la sesión */}
      {view === 'session' && !roundDone ? (
        <div className="practice-mode-strip" role="group" aria-label="Cambiar modo de práctica">
          <button
            type="button"
            className={`mode-pill-btn is-small ${isWordMode ? 'is-active' : ''}`}
            onClick={() => onQuickModeChange('word')}
          >
            1 Palabra
          </button>
          <button
            type="button"
            className={`mode-pill-btn is-small ${isClozeMode ? 'is-active' : ''}`}
            onClick={() => onQuickModeChange('cloze')}
          >
            Frase · 1 palabra
          </button>
          <button
            type="button"
            className={`mode-pill-btn is-small ${isSentenceMode && !isListeningMode ? 'is-active' : ''}`}
            onClick={() => onQuickModeChange('sentence')}
          >
            Oración completa
          </button>
          <button
            type="button"
            className={`mode-pill-btn is-small ${isListeningMode ? 'is-active' : ''}`}
            onClick={() => onQuickModeChange('listening')}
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
              onToggleVoice();
            }}
          >
            <svg
              viewBox="0 0 24 24"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0" />
              <path d="M12 18v3" />
            </svg>
            <span>{voiceActive ? 'Voz activa' : 'Voz manos libres'}</span>
          </button>
        </div>
      ) : null}
    </>
  );
};
