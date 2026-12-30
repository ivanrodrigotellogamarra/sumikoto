import React from 'react';
import { soundEngine } from '../../core/audio';
import type { AppOptions } from '../../types/app';

export const StatusDot: React.FC<{ isActive: boolean }> = ({ isActive }) => (
  <span className={`live-dot ${isActive ? 'is-on' : 'is-off'}`} aria-hidden="true" />
);

export interface BookToggleProps {
  label: string;
  options: AppOptions;
  optionKey: keyof AppOptions;
  hint?: string;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
}

export const BookToggle: React.FC<BookToggleProps> = ({
  label,
  options,
  optionKey,
  hint,
  onUpdate,
}) => {
  const value = Boolean(options[optionKey]);
  return (
    <div className="book-toggle-row">
      <div className="book-toggle-text">
        <span className="book-option-label">
          {label}
          <StatusDot isActive={value} />
        </span>
        {hint ? <span className="book-option-hint">{hint}</span> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        className={`book-ink-toggle ${value ? 'is-on' : ''}`}
        onClick={() => {
          soundEngine.playConfirm();
          onUpdate(optionKey, !value as AppOptions[typeof optionKey]);
        }}
      >
        <span className="book-ink-check" aria-hidden="true">
          {value ? '✓' : ''}
        </span>
        <span>{value ? 'Sí' : 'No'}</span>
      </button>
    </div>
  );
};

export interface BookSliderProps {
  label: string;
  options: AppOptions;
  optionKey: 'voiceVolume' | 'sfxVolume' | 'musicVolume';
  disabled?: boolean;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
}

export const BookSlider: React.FC<BookSliderProps> = ({
  label,
  options,
  optionKey,
  disabled = false,
  onUpdate,
}) => {
  const pct = Math.round(options[optionKey] * 100);
  return (
    <label className={`book-option-card ${disabled ? 'is-dimmed' : ''}`}>
      <div className="book-option-head">
        <span className="book-option-label">
          {label}
          <StatusDot isActive={!disabled && pct > 0} />
        </span>
        <span className="book-slider-val">{pct}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={pct}
        disabled={disabled}
        className="book-range"
        onChange={(e) => onUpdate(optionKey, Number(e.target.value) / 100)}
      />
    </label>
  );
};

export interface BookSegmentedProps<T extends string | number> {
  label: string;
  options: AppOptions;
  optionKey: keyof AppOptions;
  choices: [T, string][];
  disabled?: boolean;
  disabledValues?: T[];
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
}

export function BookSegmented<T extends string | number>({
  label,
  options,
  optionKey,
  choices,
  disabled = false,
  disabledValues,
  onUpdate,
}: BookSegmentedProps<T>) {
  const currentVal = options[optionKey] as unknown as T;
  const strVal = String(currentVal);
  const isOffVal = strVal === 'none' || strVal === 'off' || strVal === 'never';
  return (
    <div className={`book-option-card ${disabled ? 'is-dimmed' : ''}`}>
      <span className="book-option-label">
        {label}
        <StatusDot isActive={!disabled && !isOffVal} />
      </span>
      <div className="book-segmented">
        {choices.map(([val, text]) => {
          const itemDisabled = disabled || Boolean(disabledValues?.includes(val));
          return (
            <button
              key={String(val)}
              type="button"
              disabled={itemDisabled}
              title={
                !disabled && itemDisabled
                  ? 'Disponible solo en la aplicación de escritorio (Electron)'
                  : undefined
              }
              className={`book-seg-btn ${currentVal === val ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                onUpdate(optionKey, val as unknown as AppOptions[typeof optionKey]);
              }}
            >
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
