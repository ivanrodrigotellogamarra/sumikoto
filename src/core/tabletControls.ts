import type { TabletActionBindings, TabletActionId } from '../types/app';

export interface TabletActionMeta {
  id: TabletActionId;
  label: string;
  hint: string;
}

export const TABLET_ACTION_META: TabletActionMeta[] = [
  {
    id: 'confirmOk',
    label: 'Confirmar / Enviar (OK)',
    hint: 'Detecta el trazo o envía la respuesta del recuadro',
  },
  {
    id: 'undoStroke',
    label: 'Retroceder trazo (↶)',
    hint: 'Deshace el último trazo en el lienzo',
  },
  {
    id: 'clearCanvas',
    label: 'Borrar dibujo del lienzo (✕)',
    hint: 'Limpia el kana o kanji que estás trazando',
  },
  {
    id: 'backspaceChar',
    label: 'Borrar último carácter (⌫)',
    hint: 'Quita el último kana/kanji del recuadro superior',
  },
  {
    id: 'clearAll',
    label: 'Borrar todo por completo',
    hint: 'Limpia el lienzo y vacía el recuadro superior',
  },
  {
    id: 'skip',
    label: 'Saltar tarjeta (→)',
    hint: 'Pasa a la siguiente palabra u oración del mazo',
  },
];

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function applyTabletPressure(
  rawPressure: number,
  sensitivity: number,
  usePressure: boolean,
): number {
  if (!usePressure) return 0.55;
  const clamped = clamp(rawPressure, 0.04, 1);
  const gamma = Math.pow(2.2, (5 - clamp(sensitivity, 1, 10)) / 4);
  return Math.max(0.05, Math.min(1, Math.pow(clamped, gamma)));
}

export function computeTabletLineWidth(
  effectivePressure: number,
  strokeWidthLevel: number,
  usePressure: boolean,
): number {
  const lvl = clamp(strokeWidthLevel, 1, 10);
  const baseMin = 0.8 + lvl * 0.24;
  const baseMax = 1.6 + lvl * 0.84;
  const p = usePressure ? effectivePressure : 0.55;
  return baseMin + p * (baseMax - baseMin);
}

export function getSmoothingAlpha(smoothingLevel: number): number {
  const s = clamp(smoothingLevel, 0, 10);
  return s <= 0 ? 1 : Math.max(0.24, 1 - s * 0.074);
}

const IGNORED_MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

export function normalizeKeyboardToken(e: KeyboardEvent): string | null {
  if (IGNORED_MODIFIER_KEYS.has(e.key)) return null;
  if (e.key === 'Unidentified' && !e.code) return null;

  let base = '';
  if (e.code === 'NumpadEnter' || e.key === 'Enter') {
    base = 'Enter';
  } else if (e.key === ' ' || e.code === 'Space') {
    base = 'Space';
  } else if (/^Key([A-Z])$/.test(e.code)) {
    base = e.code.slice(3);
  } else if (/^Digit([0-9])$/.test(e.code)) {
    base = e.code.slice(5);
  } else if (e.key === 'Dead' || e.key === 'Unidentified') {
    base = e.code;
  } else {
    base = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  }

  let mods = '';
  if (e.ctrlKey) mods += 'Ctrl+';
  if (e.altKey) mods += 'Alt+';
  if (e.shiftKey) mods += 'Shift+';
  if (e.metaKey) mods += 'Meta+';

  return `Key:${mods}${base}`;
}

export function extractPointerButtonToken(e: {
  button: number;
  buttons?: number;
  pointerType?: string;
}): string | null {
  const pointerType = typeof e.pointerType === 'string' ? e.pointerType : 'mouse';
  const buttons = typeof e.buttons === 'number' ? e.buttons : 0;

  if (e.button === 5 || (pointerType === 'pen' && (buttons & 32) !== 0)) return 'Btn:5';
  if (e.button === 2 || (pointerType === 'pen' && (buttons & 2) !== 0)) return 'Btn:2';
  if (e.button === 1 || (pointerType === 'pen' && (buttons & 4) !== 0)) return 'Btn:1';
  if (e.button === 3 || (buttons & 8) !== 0) return 'Btn:3';
  if (e.button === 4 || (buttons & 16) !== 0) return 'Btn:4';

  return null;
}

const KEY_PART_LABELS: Record<string, string> = {
  Space: 'Espacio',
  Delete: 'Supr',
  Backspace: 'Retroceso',
  Escape: 'Esc',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Enter: 'Enter',
};

export function formatTabletToken(token: string): string {
  if (!token) return '+ Asignar';
  if (token === 'Btn:1') return 'Botón central / Lápiz 2';
  if (token === 'Btn:2') return 'Botón lápiz / Clic der.';
  if (token === 'Btn:3') return 'Botón lateral atrás';
  if (token === 'Btn:4') return 'Botón lateral adelante';
  if (token === 'Btn:5') return 'Borrador lápiz';

  if (token.startsWith('Key:')) {
    const raw = token.slice(4);
    const parts = raw.split('+');
    return parts.map((p) => KEY_PART_LABELS[p] ?? p).join(' + ');
  }

  return token;
}

export function findTabletActionByToken(
  bindings: TabletActionBindings,
  token: string,
): TabletActionId | null {
  if (!token) return null;
  for (const meta of TABLET_ACTION_META) {
    const pair = bindings[meta.id];
    if (pair && (pair[0] === token || pair[1] === token)) {
      return meta.id;
    }
  }
  return null;
}

export function hasPointerButtonBound(
  bindings: TabletActionBindings,
  token: string,
): boolean {
  return findTabletActionByToken(bindings, token) !== null;
}

export function formatActionShortcutHint(
  bindings: TabletActionBindings,
  action: TabletActionId,
): string {
  const pair = bindings[action];
  if (!pair) return '';
  return pair
    .filter((t) => Boolean(t))
    .map((t) => formatTabletToken(t))
    .join(' / ');
}
