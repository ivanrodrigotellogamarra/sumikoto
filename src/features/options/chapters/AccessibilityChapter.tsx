import React from 'react';
import type { AppOptions, FontSizeOption, PetalsIntensity } from '../../../types/app';
import { BookSegmented, BookToggle } from '../OptionsBookControls';

export interface AccessibilityChapterPageProps {
  options: AppOptions;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
}

export const AccessibilityLeftPage: React.FC<AccessibilityChapterPageProps> = ({
  options,
  onUpdate,
}) => (
  <div className="book-controls-col">
    <BookToggle
      label="Desactivar vibración de pantalla"
      options={options}
      optionKey="disableScreenShake"
      onUpdate={onUpdate}
    />
    <BookToggle
      label="Desactivar efectos parpadeantes"
      options={options}
      optionKey="disableFlashingEffects"
      onUpdate={onUpdate}
    />
    <BookToggle
      label="Desactivar animaciones de texto"
      options={options}
      optionKey="disableTextAnimation"
      onUpdate={onUpdate}
    />
    <BookSegmented<PetalsIntensity>
      label="Pétalos de sakura"
      options={options}
      optionKey="petalsIntensity"
      choices={[
        ['normal', 'Normal'],
        ['soft', 'Suave'],
        ['off', 'Apagado'],
      ]}
      onUpdate={onUpdate}
    />
  </div>
);

export const AccessibilityRightPage: React.FC<AccessibilityChapterPageProps> = ({
  options,
  onUpdate,
}) => (
  <div className="book-controls-col">
    <BookToggle
      label="Efectos luminosos"
      options={options}
      optionKey="lightEffects"
      hint="Iluminación suave sobre los pétalos y transiciones."
      onUpdate={onUpdate}
    />
    <BookSegmented<FontSizeOption>
      label="Tamaño de la fuente"
      options={options}
      optionKey="fontSize"
      choices={[
        ['small', 'Pequeño'],
        ['medium', 'Mediano'],
        ['large', 'Grande'],
      ]}
      onUpdate={onUpdate}
    />
    <BookToggle
      label="Evitar suspensión del dispositivo"
      options={options}
      optionKey="preventSleep"
      hint="Mantiene la pantalla despierta mientras estudias."
      onUpdate={onUpdate}
    />
  </div>
);
