import React from 'react';
import { soundEngine } from '../../core/audio';
import { HANKO_COLORS, HANKO_GLYPHS } from '../../core/storage';
import type { HankoSealConfig } from '../../types/app';

export interface HankoSealPickerProps {
  seal: HankoSealConfig;
  compact?: boolean;
  onChange: (next: HankoSealConfig) => void;
}

export const HankoSealPicker: React.FC<HankoSealPickerProps> = ({
  seal,
  compact = false,
  onChange,
}) => (
  <div className={`profiles-seal-pickers ${compact ? 'is-compact' : ''}`}>
    <div className="profiles-glyph-grid">
      {HANKO_GLYPHS.map((g) => (
        <button
          key={g}
          type="button"
          className={`seal-glyph-btn ${seal.glyph === g ? 'is-active' : ''}`}
          onClick={() => {
            soundEngine.playHover();
            onChange({ ...seal, glyph: g });
          }}
        >
          {g}
        </button>
      ))}
    </div>
    <div className="profiles-color-row">
      {HANKO_COLORS.map((c) => (
        <button
          key={c.hex}
          type="button"
          title={c.label}
          className={`seal-color-btn ${seal.color === c.hex ? 'is-active' : ''}`}
          style={{ backgroundColor: c.hex }}
          onClick={() => {
            soundEngine.playHover();
            onChange({ ...seal, color: c.hex });
          }}
        />
      ))}
    </div>
  </div>
);
