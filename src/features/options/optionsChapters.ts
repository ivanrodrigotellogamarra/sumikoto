import type { KeyBindings } from '../../types/app';

export type ChapterId =
  'audio' | 'controls' | 'difficulty' | 'accessibility' | 'screen' | 'preferences';

export interface ChapterMeta {
  id: ChapterId;
  roman: string;
  label: string;
  leftPage: number;
  rightPage: number;
}

export const CHAPTERS: ChapterMeta[] = [
  { id: 'audio', roman: 'I', label: 'Audio', leftPage: 1, rightPage: 2 },
  { id: 'controls', roman: 'II', label: 'Controles', leftPage: 3, rightPage: 4 },
  { id: 'difficulty', roman: 'III', label: 'Dificultad', leftPage: 5, rightPage: 6 },
  { id: 'accessibility', roman: 'IV', label: 'Accesibilidad', leftPage: 7, rightPage: 8 },
  { id: 'screen', roman: 'V', label: 'Pantalla', leftPage: 9, rightPage: 10 },
  { id: 'preferences', roman: 'VI', label: 'Preferencias', leftPage: 11, rightPage: 12 },
];

export const KEY_LABELS: { key: keyof KeyBindings; label: string }[] = [
  { key: 'up', label: 'Mover arriba' },
  { key: 'down', label: 'Mover abajo' },
  { key: 'left', label: 'Mover izquierda' },
  { key: 'right', label: 'Mover derecha' },
  { key: 'confirm', label: 'Confirmar' },
  { key: 'back', label: 'Atrás / Cerrar' },
];

export function formatKeyName(code: string): string {
  const map: Record<string, string> = {
    ArrowUp: '↑ Flecha arriba',
    ArrowDown: '↓ Flecha abajo',
    ArrowLeft: '← Flecha izq.',
    ArrowRight: '→ Flecha der.',
    Enter: 'Enter',
    Escape: 'Esc',
    ' ': 'Espacio',
  };
  return map[code] ?? (code.length === 1 ? code.toUpperCase() : code);
}

export const CURL_SEGMENTS = 6;
export const SINGLE_FLIP_MS = 360;
export const CASCADE_SHEET_MS = 340;

export interface CurlSheetItem {
  sheetIdx: number;
  frontChapterIdx: number;
  backChapterIdx: number;
  delayMs: number;
  durationMs: number;
}

export interface PageCascadeState {
  fromIndex: number;
  toIndex: number;
  direction: 'forward' | 'backward';
  sheets: CurlSheetItem[];
  key: number;
}

export const TEST_PAD_W = 420;
export const TEST_PAD_H = 84;

export interface TestStrokePt {
  x: number;
  y: number;
  pressure: number;
}
