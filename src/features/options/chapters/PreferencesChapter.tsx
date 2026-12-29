import React from 'react';
import { soundEngine } from '../../../core/audio';
import { DEFAULT_OPTIONS, VISUAL_THEME_META } from '../../../core/storage';
import type {
  AppOptions,
  DeckScope,
  OrderMode,
  PracticeInputMode,
  PracticeMode,
  RoundSize,
} from '../../../types/app';
import { BookSegmented, BookToggle } from '../OptionsBookControls';

export interface PreferencesLeftPageProps {
  options: AppOptions;
  decorative: boolean;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
  onJumpToTabletControls: () => void;
}

export const PreferencesLeftPage: React.FC<PreferencesLeftPageProps> = ({
  options,
  decorative,
  onUpdate,
  onJumpToTabletControls,
}) => (
  <div className="book-controls-col">
    <div className="book-option-card">
      <span className="book-option-label">Estilo visual</span>
      <div className="book-theme-grid" role="group" aria-label="Estilo visual">
        {VISUAL_THEME_META.map((theme) => {
          const isActive = options.visualTheme === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              className={`book-theme-pill ${isActive ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                onUpdate('visualTheme', theme.id);
              }}
            >
              <span
                className="book-theme-swatch"
                style={{ backgroundColor: theme.swatch }}
                aria-hidden="true"
              />
              <span>{theme.label}</span>
            </button>
          );
        })}
      </div>
    </div>
    <BookSegmented<PracticeMode>
      label="Modo de práctica (Comenzar)"
      options={options}
      optionKey="practiceMode"
      choices={[
        ['word', '1 Palabra'],
        ['cloze', 'Frase (1 pal.)'],
        ['sentence', 'Oración'],
        ['listening', 'Escucha'],
      ]}
      onUpdate={onUpdate}
    />
    <BookSegmented<PracticeInputMode>
      label="Método de escritura"
      options={options}
      optionKey="inputMode"
      choices={[
        ['keyboard', 'Teclado'],
        ['tablet', 'Tableta gráfica'],
      ]}
      onUpdate={onUpdate}
    />
    <div className="book-option-card">
      <button
        type="button"
        className="book-shortcut-link-btn"
        tabIndex={decorative ? -1 : undefined}
        onClick={onJumpToTabletControls}
      >
        Configurar sensibilidad y botones de la tableta →
      </button>
    </div>
    <BookSegmented<DeckScope>
      label="Alcance del mazo integrado"
      options={options}
      optionKey="deckScope"
      choices={[
        ['all', 'Todas'],
        ['core200', 'Base (200)'],
        ['extras', 'Oraciones'],
        ['concrete', 'Concretas'],
        ['abstract', 'Abstractas'],
        ['homophones', 'Homófonos'],
      ]}
      onUpdate={onUpdate}
    />
    <BookSegmented<RoundSize>
      label="Tarjetas por ronda"
      options={options}
      optionKey="roundSize"
      choices={[
        [20, '20'],
        [50, '50'],
        [100, '100'],
        [200, '200'],
        [0, 'Todas'],
      ]}
      onUpdate={onUpdate}
    />
  </div>
);

export interface PreferencesRightPageProps {
  options: AppOptions;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
  onChange: (next: AppOptions) => void;
}

export const PreferencesRightPage: React.FC<PreferencesRightPageProps> = ({
  options,
  onUpdate,
  onChange,
}) => (
  <div className="book-controls-col">
    <h3 className="book-subhead">Comportamiento de Comenzar</h3>
    <BookToggle
      label="Selector de lista al abrir Comenzar"
      options={options}
      optionKey="showWordSelector"
      hint="Muestra primero la lista de tarjetas y mazos para elegir qué practicar."
      onUpdate={onUpdate}
    />
    <BookSegmented<OrderMode>
      label="Orden del mazo"
      options={options}
      optionKey="orderMode"
      choices={[
        ['adaptive', 'Bloques 5 · SRS'],
        ['sequential', 'En orden'],
        ['shuffle', 'Aleatorio'],
      ]}
      onUpdate={onUpdate}
    />
    <BookToggle
      label='Aviso de "Uso común en kana"'
      options={options}
      optionKey="showKanaNote"
      hint="Indica palabras que suelen escribirse en hiragana."
      onUpdate={onUpdate}
    />
    <BookToggle
      label="Mostrar matiz y homófonos"
      options={options}
      optionKey="showNuance"
      hint="Aclara el sentido exacto de la palabra cuando hay homófonos."
      onUpdate={onUpdate}
    />
    <BookToggle
      label="Pronunciación japonesa al acertar"
      options={options}
      optionKey="autoVoice"
      hint="Lee la palabra u oración en voz alta al validarse."
      onUpdate={onUpdate}
    />
    <div className="book-right-actions">
      <button
        type="button"
        className="book-secondary-btn"
        onClick={() => {
          soundEngine.playConfirm();
          onChange({
            ...options,
            visualTheme: DEFAULT_OPTIONS.visualTheme,
            practiceMode: DEFAULT_OPTIONS.practiceMode,
            inputMode: DEFAULT_OPTIONS.inputMode,
            deckScope: DEFAULT_OPTIONS.deckScope,
            orderMode: DEFAULT_OPTIONS.orderMode,
            roundSize: DEFAULT_OPTIONS.roundSize,
            showWordSelector: DEFAULT_OPTIONS.showWordSelector,
            showKanaNote: DEFAULT_OPTIONS.showKanaNote,
            showNuance: DEFAULT_OPTIONS.showNuance,
            autoVoice: DEFAULT_OPTIONS.autoVoice,
          });
        }}
      >
        Restablecer preferencias
      </button>
    </div>
  </div>
);
