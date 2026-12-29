import React from 'react';
import { soundEngine } from '../../core/audio';
import type {
  KanaAutoSubmitMode,
  KanaFontStyle,
  KanaPracticeSettings,
  PracticeInputMode,
} from '../../types/app';

export interface KanaSettingsDialogProps {
  kanaSettings: KanaPracticeSettings;
  onUpdateSettings: (patch: Partial<KanaPracticeSettings>) => void;
  onClearLastDetected: () => void;
  onClose: () => void;
}

export const KanaSettingsDialog: React.FC<KanaSettingsDialogProps> = ({
  kanaSettings,
  onUpdateSettings,
  onClearLastDetected,
  onClose,
}) => (
  <div
    className="kana-settings-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Ajustes de práctica KANA"
    onClick={onClose}
  >
    <div className="kana-settings-card" onClick={(e) => e.stopPropagation()}>
      <header className="kana-settings-head">
        <h3>Ajustes de práctica</h3>
        <button
          type="button"
          className="kana-mini-ink-btn"
          onClick={() => {
            soundEngine.playConfirm();
            onClose();
          }}
        >
          Listo
        </button>
      </header>

      <div className="kana-settings-body">
        <div className="kana-setting-group">
          <span className="kana-setting-title">Método de entrada</span>
          <div className="kana-seg-row">
            {(
              [
                ['keyboard', 'Teclado (Romaji)'],
                ['tablet', 'Tableta gráfica'],
              ] as [PracticeInputMode, string][]
            ).map(([val, text]) => (
              <button
                key={val}
                type="button"
                className={`kana-mini-ink-btn ${kanaSettings.inputMode === val ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playHover();
                  onClearLastDetected();
                  onUpdateSettings({ inputMode: val });
                }}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        <div className="kana-setting-group">
          <span className="kana-setting-title">Auto-envío</span>
          <div className="kana-seg-row">
            {(
              [
                ['never', 'Nunca'],
                ['correct', 'Si es correcta'],
                ['always', 'Siempre'],
              ] as [KanaAutoSubmitMode, string][]
            ).map(([val, text]) => (
              <button
                key={val}
                type="button"
                className={`kana-mini-ink-btn ${
                  kanaSettings.autoSubmit === val ? 'is-active' : ''
                }`}
                onClick={() => {
                  soundEngine.playHover();
                  onUpdateSettings({ autoSubmit: val });
                }}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        <div className="kana-setting-group">
          <span className="kana-setting-title">Opciones del cuestionario</span>
          {(
            [
              ['requeueWrong', 'Reencolar respuestas incorrectas'],
              ['showMismatchX', 'Mostrar "×" si no coincide con la respuesta'],
              ['showProgressBar', 'Mostrar barra de progreso superior'],
              ['confettiOnCorrect', 'Destello de pétalos al acertar'],
              ['voicePronunciation', 'Pronunciación japonesa al acertar'],
            ] as [keyof KanaPracticeSettings, string][]
          ).map(([key, label]) => {
            const checked = Boolean(kanaSettings[key]);
            return (
              <label key={String(key)} className="kana-check-row">
                <input
                  type="checkbox"
                  className="kana-tri-check"
                  checked={checked}
                  onChange={() => {
                    soundEngine.playConfirm();
                    onUpdateSettings({ [key]: !checked });
                  }}
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>

        <div className="kana-setting-group">
          <span className="kana-setting-title">Estilo tipográfico</span>
          <div className="kana-seg-row">
            {(
              [
                ['sans', 'Sans'],
                ['serif', 'Mincho'],
                ['random', 'Aleatorio'],
              ] as [KanaFontStyle, string][]
            ).map(([val, text]) => (
              <button
                key={val}
                type="button"
                className={`kana-mini-ink-btn ${kanaSettings.fontStyle === val ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playHover();
                  onUpdateSettings({ fontStyle: val });
                }}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        <div className="kana-setting-footer-row">
          <button
            type="button"
            className="kotobako-ink-btn is-primary-ink"
            onClick={() => {
              soundEngine.playConfirm();
              onClose();
            }}
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  </div>
);
