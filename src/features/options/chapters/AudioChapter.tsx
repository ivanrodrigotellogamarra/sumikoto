import React from 'react';
import { soundEngine } from '../../../core/audio';
import { DEFAULT_OPTIONS } from '../../../core/storage';
import type { AppOptions } from '../../../types/app';
import { BookSlider, BookToggle } from '../OptionsBookControls';

export interface AudioChapterPageProps {
  options: AppOptions;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
  onChange: (next: AppOptions) => void;
}

export const AudioLeftPage: React.FC<Pick<AudioChapterPageProps, 'options' | 'onUpdate'>> = ({
  options,
  onUpdate,
}) => (
  <div className="book-controls-col">
    <BookToggle
      label="Silenciar todo"
      options={options}
      optionKey="muted"
      hint="Silencia voces, efectos y música al instante."
      onUpdate={onUpdate}
    />
    <BookSlider
      label="Voces (pronunciación)"
      options={options}
      optionKey="voiceVolume"
      disabled={options.muted}
      onUpdate={onUpdate}
    />
    <BookSlider
      label="Sonidos de interfaz"
      options={options}
      optionKey="sfxVolume"
      disabled={options.muted}
      onUpdate={onUpdate}
    />
    <BookSlider
      label="Música ambiental"
      options={options}
      optionKey="musicVolume"
      disabled={options.muted}
      onUpdate={onUpdate}
    />
  </div>
);

export const AudioRightPage: React.FC<Pick<AudioChapterPageProps, 'options' | 'onChange'>> = ({
  options,
  onChange,
}) => (
  <>
    <h3 className="book-subhead">Pruebas en vivo</h3>
    <p className="book-muted">
      Prueba los efectos, la campanita de kanji y la pronunciación japonesa con tus niveles
      actuales.
    </p>
    <div className="book-test-grid">
      <button type="button" className="book-action-btn" onClick={() => soundEngine.playConfirm()}>
        Probar efecto de menú
      </button>
      <button
        type="button"
        className="book-action-btn"
        onClick={() => soundEngine.playKanjiTransform()}
      >
        Probar campanita Kanji
      </button>
      <button
        type="button"
        className="book-action-btn"
        onClick={() => soundEngine.speakKana('こんにちは')}
      >
        Probar voz japonesa (こんにちは)
      </button>
    </div>
    <div className="book-right-actions">
      <button
        type="button"
        className="book-secondary-btn"
        onClick={() => {
          soundEngine.playConfirm();
          onChange({
            ...options,
            muted: DEFAULT_OPTIONS.muted,
            voiceVolume: DEFAULT_OPTIONS.voiceVolume,
            sfxVolume: DEFAULT_OPTIONS.sfxVolume,
            musicVolume: DEFAULT_OPTIONS.musicVolume,
          });
        }}
      >
        Restablecer audio
      </button>
    </div>
  </>
);
