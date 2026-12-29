import React from 'react';
import { AudioSpeakButton } from '../../components/AudioIcon';
import { TabletPad } from '../../components/TabletPad';
import { soundEngine } from '../../core/audio';
import type { KanaQuizItem } from '../../data/kanaData';
import type { AppOptions, KanaPracticeSettings } from '../../types/app';
import type { SessionSnapshot } from './kanaUtils';

export interface KanaSessionViewProps {
  session: SessionSnapshot;
  currentItem: KanaQuizItem;
  options: AppOptions;
  kanaSettings: KanaPracticeSettings;
  isTabletMode: boolean;
  showSettings: boolean;
  rawInput: string;
  isInputFocused: boolean;
  clickPulse: boolean;
  wrongShake: boolean;
  petalBurstKey: number;
  activeIsSerif: boolean;
  showMismatchIndicator: boolean;
  lastDetectedKana: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSetLastDetectedKana: (val: string) => void;
  onSetInputFocused: (focused: boolean) => void;
  onTriggerClickPulse: () => void;
  onInputChange: (val: string) => void;
  onCommitAnswer: (text: string, forceOutcome?: 'correct' | 'wrong') => void;
  onDisableAutoSubmit: () => void;
  onBackToSetup: () => void;
  onOpenSettings: () => void;
  onRestart: () => void;
  onFinishEarly: () => void;
}

export const KanaSessionView: React.FC<KanaSessionViewProps> = ({
  session,
  currentItem,
  options,
  kanaSettings,
  isTabletMode,
  showSettings,
  rawInput,
  isInputFocused,
  clickPulse,
  wrongShake,
  petalBurstKey,
  activeIsSerif,
  showMismatchIndicator,
  lastDetectedKana,
  inputRef,
  onSetLastDetectedKana,
  onSetInputFocused,
  onTriggerClickPulse,
  onInputChange,
  onCommitAnswer,
  onDisableAutoSubmit,
  onBackToSetup,
  onOpenSettings,
  onRestart,
  onFinishEarly,
}) => (
  <section className={`kana-session-board ${isTabletMode ? 'is-tablet-mode' : ''}`}>
    {isTabletMode ? (
      <>
        <div className="kana-tablet-prompt">
          <span
            className={`kotobako-ink-tag ${
              currentItem.script === 'katakana' ? 'is-katakana-tag' : 'is-category'
            }`}
          >
            {currentItem.script === 'katakana' ? 'Katakana' : 'Hiragana'}
          </span>
          <strong className="kana-tablet-romaji">
            {options.hideRomaji ? '••' : currentItem.def.romaji}
          </strong>
          <AudioSpeakButton
            className="world-audio-btn"
            title="Escuchar pronunciación"
            onClick={() => soundEngine.speakKana(currentItem.char)}
          />
        </div>

        {lastDetectedKana ? (
          <div className="kana-detected-banner" role="status">
            {lastDetectedKana}
          </div>
        ) : null}

        <div className="kana-tablet-pad-host">
          <TabletPad
            targetScript={currentItem.script}
            expectedAnswers={[currentItem.char]}
            hasAnswerText={false}
            disabled={showSettings}
            tabletUsePressure={options.tabletUsePressure}
            tabletPressureSensitivity={options.tabletPressureSensitivity}
            tabletStrokeWidth={options.tabletStrokeWidth}
            tabletSmoothing={options.tabletSmoothing}
            tabletBindings={options.tabletBindings}
            onConfirmText={(recognized) => {
              const clean = recognized.trim();
              if (clean === currentItem.char) {
                onSetLastDetectedKana('');
                onCommitAnswer(clean, 'correct');
              } else {
                onSetLastDetectedKana(
                  `Detectado: ${clean || '—'} · Esperado: ${currentItem.char}${
                    options.hideRomaji ? '' : ` (${currentItem.def.romaji})`
                  }`,
                );
                onCommitAnswer(clean, 'wrong');
              }
            }}
            onSubmitAnswer={() => {}}
            onBackspaceChar={() => {}}
            onClearAnswer={() => {}}
            onSkip={() => {
              onSetLastDetectedKana(
                `Saltado · Era: ${currentItem.char}${
                  options.hideRomaji ? '' : ` (${currentItem.def.romaji})`
                }`,
              );
              onCommitAnswer('', 'wrong');
            }}
            resetKey={`${currentItem.itemKey}-${session.cursor}`}
            placeholder="Traza el carácter kana aquí"
          />
        </div>
      </>
    ) : (
      <>
        <div className="kana-tape-stage" aria-live="polite">
          {petalBurstKey > 0 &&
          kanaSettings.confettiOnCorrect &&
          !options.disableFlashingEffects ? (
            <div key={petalBurstKey} className="kana-petal-burst" aria-hidden="true">
              {Array.from({ length: 10 }).map((_, idx) => (
                <span key={idx} className={`kana-burst-petal is-p-${idx}`} />
              ))}
            </div>
          ) : null}

          <div className="kana-tape-track is-left" aria-hidden="true">
            {session.trail.slice(-6).map((entry) => (
              <div
                key={entry.uid}
                className={`kana-tape-item is-${entry.status} ${entry.isSerif ? 'is-serif' : ''}`}
              >
                {entry.status === 'wrong' ? (
                  <span className="kana-trail-romaji">{entry.item.def.romaji}</span>
                ) : null}
                <span className="kana-tape-char">{entry.item.char}</span>
              </div>
            ))}
          </div>

          <div
            className={`kana-tape-active ${wrongShake ? 'is-wrong-shake' : ''} ${
              activeIsSerif ? 'is-serif' : ''
            }`}
          >
            <span className="kana-active-char">{currentItem.char}</span>
            <div className="kana-active-status">
              {showMismatchIndicator ? (
                <span className="kana-mismatch-x" aria-label="Respuesta no coincide">
                  ×
                </span>
              ) : null}
            </div>
          </div>

          <div className="kana-tape-track is-right" aria-hidden="true">
            {session.queue.slice(session.cursor + 1, session.cursor + 8).map((upcoming, idx) => (
              <div
                key={`${upcoming.itemKey}-${session.cursor + 1 + idx}`}
                className="kana-tape-item is-upcoming"
              >
                <span className="kana-tape-char">{upcoming.char}</span>
              </div>
            ))}
          </div>
        </div>

        <div
          className={`kotobako-magic-box kana-input-box ${isInputFocused ? 'is-focused' : ''} ${
            clickPulse ? 'is-click-pulse' : ''
          } ${wrongShake ? 'is-wrong-shake' : ''}`}
          onClick={() => {
            onTriggerClickPulse();
            inputRef.current?.focus();
          }}
        >
          <svg
            className="kotobako-input-frame-svg"
            viewBox="0 0 340 46"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <rect
              x="1.5"
              y="1.5"
              width="337"
              height="43"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d="M 1.5 8.5 H 8.5 V 1.5 M 338.5 8.5 H 331.5 V 1.5 M 1.5 37.5 H 8.5 V 44.5 M 338.5 37.5 H 331.5 V 44.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d="M 11 4.5 H 329 M 11 41.5 H 329 M 4.5 11 V 35 M 335.5 11 V 35"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.45"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          <div className="kotobako-live-kana kana-live-romaji">
            {rawInput ? (
              <>
                <span>{rawInput}</span>
                <span className="kotobako-caret" aria-hidden="true" />
              </>
            ) : (
              <span className="kotobako-placeholder-wrap">
                <span
                  className={`kotobako-caret is-idle-caret ${isInputFocused ? '' : 'is-dimmed'}`}
                  aria-hidden="true"
                />
                <span className="kotobako-placeholder">Escribe aquí...</span>
              </span>
            )}
          </div>

          <input
            ref={inputRef}
            type="text"
            name="kana-romaji-answer"
            value={rawInput}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                onCommitAnswer(rawInput);
              }
            }}
            onFocus={() => onSetInputFocused(true)}
            onBlur={() => onSetInputFocused(false)}
            className="kotobako-hidden-input"
            aria-label="Escribe la lectura en romaji"
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
          />

          {kanaSettings.autoSubmit === 'never' ? (
            <button
              type="button"
              className="kana-inline-submit-btn"
              title="Enviar respuesta (Enter)"
              aria-label="Enviar respuesta"
              onClick={(e) => {
                e.stopPropagation();
                onCommitAnswer(rawInput);
                inputRef.current?.focus();
              }}
            >
              &gt;
            </button>
          ) : (
            <button
              type="button"
              className="kana-inline-submit-btn is-auto-active"
              title="Auto-envío activo. Haz clic para desactivar"
              aria-label="Auto-envío activo. Desactivar"
              onClick={(e) => {
                e.stopPropagation();
                onDisableAutoSubmit();
                inputRef.current?.focus();
              }}
            >
              ⟳
            </button>
          )}
        </div>
      </>
    )}

    <div className="kana-session-actions" role="toolbar" aria-label="Controles de sesión">
      <button
        type="button"
        className="kana-icon-action"
        title="Volver a selección"
        aria-label="Volver a selección"
        onClick={onBackToSetup}
      >
        ←
      </button>
      <button
        type="button"
        className="kana-icon-action"
        title="Ajustes del modo Kana"
        aria-label="Ajustes del modo Kana"
        onClick={onOpenSettings}
      >
        ⚙
      </button>
      <button
        type="button"
        className="kana-icon-action"
        title="Reiniciar sesión"
        aria-label="Reiniciar sesión"
        onClick={onRestart}
      >
        ↻
      </button>
      <button
        type="button"
        className="kana-icon-action"
        title="Finalizar y ver resumen"
        aria-label="Finalizar y ver resumen"
        onClick={onFinishEarly}
      >
        ✓
      </button>
    </div>
  </section>
);
