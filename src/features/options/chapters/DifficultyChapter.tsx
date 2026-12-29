import React from 'react';
import type {
  AppOptions,
  ContextFuriganaMode,
  DailyReviewCount,
  FuriganaDifficulty,
  MaxAttemptsOption,
} from '../../../types/app';
import { BookSegmented, BookToggle } from '../OptionsBookControls';

export interface DifficultyChapterPageProps {
  options: AppOptions;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
}

export const DifficultyLeftPage: React.FC<DifficultyChapterPageProps> = ({ options, onUpdate }) => (
  <div className="book-controls-col">
    <BookSegmented<FuriganaDifficulty>
      label="Furigana al acertar / revelar"
      options={options}
      optionKey="furigana"
      choices={[
        ['always', 'Siempre'],
        ['never', 'Nunca'],
        ['unmastered', 'No dominadas'],
        ['custom', 'Solo al revelar'],
      ]}
      onUpdate={onUpdate}
    />
    <BookSegmented<ContextFuriganaMode>
      label="Furigana en frases (modo Frase)"
      options={options}
      optionKey="contextFurigana"
      choices={[
        ['hover', 'Al pasar cursor'],
        ['always', 'Siempre'],
        ['off', 'Nunca'],
      ]}
      onUpdate={onUpdate}
    />
    <BookSegmented<MaxAttemptsOption>
      label="Intentos antes de revelar"
      options={options}
      optionKey="maxAttempts"
      choices={[
        [1, '1'],
        [2, '2'],
        [3, '3'],
        [0, 'Ilimitados'],
      ]}
      onUpdate={onUpdate}
    />
  </div>
);

export const DifficultyRightPage: React.FC<DifficultyChapterPageProps> = ({
  options,
  onUpdate,
}) => (
  <div className="book-controls-col">
    <BookToggle
      label="Ocultar longitud del hueco en frases"
      options={options}
      optionKey="hideAnswerCharCount"
      hint="Muestra siempre un espacio fijo en lugar del número de sílabas."
      onUpdate={onUpdate}
    />
    <BookToggle
      label="Ocultar romaji en ayudas de Kana"
      options={options}
      optionKey="hideRomaji"
      hint="Oculta el romaji al pasar el cursor sobre la tabla de Kana."
      onUpdate={onUpdate}
    />
    <BookSegmented<DailyReviewCount>
      label="Meta diaria de repaso SRS"
      options={options}
      optionKey="dailyReviewWords"
      choices={[
        [10, '10'],
        [20, '20'],
        [30, '30'],
        [40, '40'],
        [50, '50'],
      ]}
      onUpdate={onUpdate}
    />
    <div className="book-note-box">
      <strong>Sin pistas</strong>
      <p>
        En esta herramienta el botón de pistas está eliminado para practicar la memoria activa real.
        Si te trabas, puedes saltar con <strong>→</strong> y ver la respuesta.
      </p>
    </div>
  </div>
);
