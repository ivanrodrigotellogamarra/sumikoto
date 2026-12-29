import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS, VISUAL_THEME_META } from '../../core/storage';
import {
  TABLET_ACTION_META,
  applyTabletPressure,
  computeTabletLineWidth,
  extractPointerButtonToken,
  formatTabletToken,
  getSmoothingAlpha,
  normalizeKeyboardToken,
} from '../../core/tabletControls';
import type {
  AppOptions,
  ContextFuriganaMode,
  CursorSize,
  DailyReviewCount,
  DeckScope,
  DisplayMode,
  FontSizeOption,
  FuriganaDifficulty,
  KeyBindings,
  MaxAttemptsOption,
  OrderMode,
  PetalsIntensity,
  PracticeInputMode,
  PracticeMode,
  ResolutionOption,
  RoundSize,
  SmallInterfaceBehavior,
  SmallInterfaceMode,
  TabletActionBindings,
  TabletActionId,
  TargetFps,
} from '../../types/app';

interface OptionsModalProps {
  options: AppOptions;
  initialChapter?: ChapterId;
  onChange: (next: AppOptions) => void;
  onClose: () => void;
}

export type ChapterId =
  | 'audio'
  | 'controls'
  | 'difficulty'
  | 'accessibility'
  | 'screen'
  | 'preferences';

interface ChapterMeta {
  id: ChapterId;
  roman: string;
  label: string;
  leftPage: number;
  rightPage: number;
}

const CHAPTERS: ChapterMeta[] = [
  { id: 'audio', roman: 'I', label: 'Audio', leftPage: 1, rightPage: 2 },
  { id: 'controls', roman: 'II', label: 'Controles', leftPage: 3, rightPage: 4 },
  { id: 'difficulty', roman: 'III', label: 'Dificultad', leftPage: 5, rightPage: 6 },
  { id: 'accessibility', roman: 'IV', label: 'Accesibilidad', leftPage: 7, rightPage: 8 },
  { id: 'screen', roman: 'V', label: 'Pantalla', leftPage: 9, rightPage: 10 },
  { id: 'preferences', roman: 'VI', label: 'Preferencias', leftPage: 11, rightPage: 12 },
];

const KEY_LABELS: { key: keyof KeyBindings; label: string }[] = [
  { key: 'up', label: 'Mover arriba' },
  { key: 'down', label: 'Mover abajo' },
  { key: 'left', label: 'Mover izquierda' },
  { key: 'right', label: 'Mover derecha' },
  { key: 'confirm', label: 'Confirmar' },
  { key: 'back', label: 'Atrás / Cerrar' },
];

function formatKeyName(code: string): string {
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

const CURL_SEGMENTS = 6;
const SINGLE_FLIP_MS = 360;
const CASCADE_SHEET_MS = 340;

interface CurlSheetItem {
  sheetIdx: number;
  frontChapterIdx: number;
  backChapterIdx: number;
  delayMs: number;
  durationMs: number;
}

interface PageCascadeState {
  fromIndex: number;
  toIndex: number;
  direction: 'forward' | 'backward';
  sheets: CurlSheetItem[];
  key: number;
}

const TEST_PAD_W = 420;
const TEST_PAD_H = 84;

interface TestStrokePt {
  x: number;
  y: number;
  pressure: number;
}

export const OptionsModal: React.FC<OptionsModalProps> = ({
  options,
  initialChapter,
  onChange,
  onClose,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const bookBg = isPixel
    ? './assets/pixel/bg_options_book.png'
    : './assets/sumie/bg_book_sumie.png';
  const pageLeftImg = isPixel
    ? './assets/pixel/book_page_left.png'
    : './assets/sumie/book_page_left_sumie.png';
  const pageRightImg = isPixel
    ? './assets/pixel/book_page_right.png'
    : './assets/sumie/book_page_right_sumie.png';

  const [chapterIndex, setChapterIndex] = useState(() => {
    if (!initialChapter) return 0;
    const found = CHAPTERS.findIndex((c) => c.id === initialChapter);
    return found >= 0 ? found : 0;
  });
  const [controlsSubTab, setControlsSubTab] = useState<'general' | 'tablet'>('general');
  const [capturingKey, setCapturingKey] = useState<keyof KeyBindings | null>(null);
  const [capturingTabletSlot, setCapturingTabletSlot] = useState<{
    action: TabletActionId;
    slot: 0 | 1;
  } | null>(null);
  const [cascade, setCascade] = useState<PageCascadeState | null>(null);
  const [hasTestInk, setHasTestInk] = useState(false);
  const [lastTestPressure, setLastTestPressure] = useState<number | null>(null);

  const flipTimersRef = useRef<number[]>([]);
  const flipSeqRef = useRef(0);
  const suppressContextUntilRef = useRef(0);
  const suppressKeyupUntilRef = useRef(0);

  const testCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const testStrokesRef = useRef<TestStrokePt[][]>([]);
  const testLiveStrokeRef = useRef<TestStrokePt[] | null>(null);
  const testPointerIdRef = useRef<number | null>(null);

  const clearFlipTimers = () => {
    for (const tid of flipTimersRef.current) {
      window.clearTimeout(tid);
    }
    flipTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearFlipTimers();
    };
  }, []);

  const goToChapter = (idx: number) => {
    const effectiveIndex = cascade ? cascade.toIndex : chapterIndex;
    if (idx === effectiveIndex || idx < 0 || idx >= CHAPTERS.length) return;
    clearFlipTimers();
    if (cascade) {
      setChapterIndex(effectiveIndex);
    }
    setCapturingKey(null);
    setCapturingTabletSlot(null);

    const stepCount = Math.abs(idx - effectiveIndex);
    const direction: 'forward' | 'backward' = idx > effectiveIndex ? 'forward' : 'backward';
    const durationMs = stepCount === 1 ? SINGLE_FLIP_MS : CASCADE_SHEET_MS;
    const staggerMs = stepCount <= 3 ? 135 : 125;

    const sheets: CurlSheetItem[] = [];
    for (let s = 0; s < stepCount; s += 1) {
      const frontChapterIdx = direction === 'forward' ? effectiveIndex + s : effectiveIndex - s;
      const backChapterIdx =
        direction === 'forward' ? effectiveIndex + s + 1 : effectiveIndex - s - 1;
      sheets.push({
        sheetIdx: s,
        frontChapterIdx,
        backChapterIdx,
        delayMs: s * staggerMs,
        durationMs,
      });
    }

    soundEngine.playPageTurn();
    for (let s = 1; s < stepCount; s += 1) {
      const audioTimer = window.setTimeout(() => {
        soundEngine.playPageTurn();
      }, s * staggerMs);
      flipTimersRef.current.push(audioTimer);
    }

    flipSeqRef.current += 1;
    setCascade({
      fromIndex: effectiveIndex,
      toIndex: idx,
      direction,
      sheets,
      key: flipSeqRef.current,
    });

    const totalMs = (stepCount - 1) * staggerMs + durationMs + 16;
    const doneTimer = window.setTimeout(() => {
      setChapterIndex(idx);
      setCascade(null);
      flipTimersRef.current = [];
    }, totalMs);
    flipTimersRef.current.push(doneTimer);
  };

  const assignTabletBinding = useCallback(
    (action: TabletActionId, slot: 0 | 1, token: string) => {
      const next: TabletActionBindings = {
        confirmOk: [...options.tabletBindings.confirmOk],
        undoStroke: [...options.tabletBindings.undoStroke],
        clearCanvas: [...options.tabletBindings.clearCanvas],
        backspaceChar: [...options.tabletBindings.backspaceChar],
        clearAll: [...options.tabletBindings.clearAll],
        skip: [...options.tabletBindings.skip],
      };

      for (const act of Object.keys(next) as TabletActionId[]) {
        if (next[act][0] === token) next[act][0] = '';
        if (next[act][1] === token) next[act][1] = '';
      }
      next[action][slot] = token;
      soundEngine.playConfirm();
      onChange({ ...options, tabletBindings: next });
    },
    [onChange, options],
  );

  const clearTabletBinding = useCallback(
    (action: TabletActionId, slot: 0 | 1) => {
      const pair: [string, string] = [...options.tabletBindings[action]];
      if (!pair[slot]) return;
      pair[slot] = '';
      soundEngine.playCancel();
      onChange({
        ...options,
        tabletBindings: {
          ...options.tabletBindings,
          [action]: pair,
        },
      });
    },
    [onChange, options],
  );

  const redrawTestCanvas = useCallback(
    (allStrokes: TestStrokePt[][], liveStroke: TestStrokePt[] | null) => {
      const canvas = testCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, TEST_PAD_W, TEST_PAD_H);
      ctx.save();
      ctx.strokeStyle = 'rgba(77, 49, 27, 0.2)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(10, TEST_PAD_H / 2);
      ctx.lineTo(TEST_PAD_W - 10, TEST_PAD_H / 2);
      ctx.stroke();
      ctx.restore();

      const drawStroke = (pts: TestStrokePt[]) => {
        if (pts.length === 0) return;
        ctx.fillStyle = '#241308';
        ctx.strokeStyle = '#241308';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (pts.length === 1) {
          const effP = applyTabletPressure(
            pts[0].pressure,
            options.tabletPressureSensitivity,
            options.tabletUsePressure,
          );
          const w = computeTabletLineWidth(effP, options.tabletStrokeWidth, options.tabletUsePressure);
          ctx.beginPath();
          ctx.arc(pts[0].x, pts[0].y, w * 0.5, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        for (let i = 1; i < pts.length; i += 1) {
          const a = pts[i - 1];
          const b = pts[i];
          const effP = applyTabletPressure(
            (a.pressure + b.pressure) * 0.5,
            options.tabletPressureSensitivity,
            options.tabletUsePressure,
          );
          ctx.lineWidth = computeTabletLineWidth(
            effP,
            options.tabletStrokeWidth,
            options.tabletUsePressure,
          );
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      };

      for (const s of allStrokes) drawStroke(s);
      if (liveStroke) drawStroke(liveStroke);
    },
    [options.tabletPressureSensitivity, options.tabletStrokeWidth, options.tabletUsePressure],
  );

  useEffect(() => {
    redrawTestCanvas(testStrokesRef.current, testLiveStrokeRef.current);
  }, [chapterIndex, controlsSubTab, cascade, redrawTestCanvas]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (capturingTabletSlot) {
        e.preventDefault();
        e.stopPropagation();
        suppressKeyupUntilRef.current = performance.now() + 260;
        if (e.key === 'Escape') {
          soundEngine.playCancel();
          setCapturingTabletSlot(null);
          return;
        }
        const token = normalizeKeyboardToken(e);
        if (token) {
          assignTabletBinding(capturingTabletSlot.action, capturingTabletSlot.slot, token);
          setCapturingTabletSlot(null);
        }
        return;
      }

      if (capturingKey) {
        e.preventDefault();
        e.stopPropagation();
        suppressKeyupUntilRef.current = performance.now() + 260;
        if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt') {
          const nextBindings: KeyBindings = {
            ...options.keyBindings,
            [capturingKey]: e.key,
          };
          soundEngine.playConfirm();
          onChange({ ...options, keyBindings: nextBindings });
          setCapturingKey(null);
        }
        return;
      }

      const inRangeInput = e.target instanceof HTMLInputElement && e.target.type === 'range';
      if (e.key === 'Escape' || e.key === options.keyBindings.back) {
        e.stopPropagation();
        soundEngine.playCancel();
        onClose();
      } else if (!inRangeInput && (e.key === 'ArrowRight' || e.key === options.keyBindings.right)) {
        e.preventDefault();
        const effectiveIndex = cascade ? cascade.toIndex : chapterIndex;
        if (effectiveIndex < CHAPTERS.length - 1) {
          goToChapter(effectiveIndex + 1);
        }
      } else if (!inRangeInput && (e.key === 'ArrowLeft' || e.key === options.keyBindings.left)) {
        e.preventDefault();
        const effectiveIndex = cascade ? cascade.toIndex : chapterIndex;
        if (effectiveIndex > 0) {
          goToChapter(effectiveIndex - 1);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (capturingTabletSlot || capturingKey || performance.now() < suppressKeyupUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onPointerDownCapture = (e: PointerEvent) => {
      if (!capturingTabletSlot) return;
      const token = extractPointerButtonToken(e);
      if (!token) return;
      e.preventDefault();
      e.stopPropagation();
      suppressContextUntilRef.current = performance.now() + 300;
      assignTabletBinding(capturingTabletSlot.action, capturingTabletSlot.slot, token);
      setCapturingTabletSlot(null);
    };

    const onContextOrAux = (e: MouseEvent) => {
      if (capturingTabletSlot || performance.now() < suppressContextUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointerDownCapture, true);
    window.addEventListener('contextmenu', onContextOrAux, true);
    window.addEventListener('auxclick', onContextOrAux, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', onPointerDownCapture, true);
      window.removeEventListener('contextmenu', onContextOrAux, true);
      window.removeEventListener('auxclick', onContextOrAux, true);
    };
  }, [
    assignTabletBinding,
    capturingKey,
    capturingTabletSlot,
    cascade,
    chapterIndex,
    onChange,
    onClose,
    options,
  ]);

  const update = <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => {
    onChange({ ...options, [key]: value });
  };

  const renderStatusDot = (isActive: boolean) => (
    <span
      className={`live-dot ${isActive ? 'is-on' : 'is-off'}`}
      aria-hidden="true"
    />
  );

  const renderToggle = (label: string, key: keyof AppOptions, hint?: string) => {
    const value = Boolean(options[key]);
    return (
      <div className="book-toggle-row">
        <div className="book-toggle-text">
          <span className="book-option-label">
            {label}
            {renderStatusDot(value)}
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
            update(key, !value as AppOptions[typeof key]);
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

  const renderSlider = (
    label: string,
    key: 'voiceVolume' | 'sfxVolume' | 'musicVolume',
    disabled = false,
  ) => {
    const pct = Math.round(options[key] * 100);
    return (
      <label className={`book-option-card ${disabled ? 'is-dimmed' : ''}`}>
        <div className="book-option-head">
          <span className="book-option-label">
            {label}
            {renderStatusDot(!disabled && pct > 0)}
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
          onChange={(e) => update(key, Number(e.target.value) / 100)}
        />
      </label>
    );
  };

  const renderSegmented = <T extends string | number>(
    label: string,
    key: keyof AppOptions,
    choices: [T, string][],
    disabled = false,
  ) => {
    const currentVal = options[key] as unknown as T;
    const strVal = String(currentVal);
    const isOffVal = strVal === 'none' || strVal === 'off' || strVal === 'never';
    return (
      <div className={`book-option-card ${disabled ? 'is-dimmed' : ''}`}>
        <span className="book-option-label">
          {label}
          {renderStatusDot(!disabled && !isOffVal)}
        </span>
        <div className="book-segmented">
          {choices.map(([val, text]) => (
            <button
              key={String(val)}
              type="button"
              disabled={disabled}
              className={`book-seg-btn ${currentVal === val ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                update(key, val as unknown as AppOptions[typeof key]);
              }}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderLeftPage = (idx: number, activeTabIdx: number, decorative = false) => {
    const ch = CHAPTERS[idx];
    return (
      <section
        className="book-page book-page-left"
        aria-label={decorative ? undefined : `Página ${ch.leftPage}`}
        aria-hidden={decorative ? true : undefined}
      >
        <div className="book-page-topbar is-left">
          <button
            type="button"
            className="book-ink-btn is-back"
            tabIndex={decorative ? -1 : undefined}
            onClick={() => {
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="book-bookmarks" role="tablist" aria-label="Apartados I a III">
            {CHAPTERS.slice(0, 3).map((tabCh, tabIdx) => (
              <button
                key={tabCh.id}
                type="button"
                role="tab"
                aria-selected={tabIdx === activeTabIdx}
                tabIndex={decorative ? -1 : undefined}
                className={`book-tab ${tabIdx === activeTabIdx ? 'is-active' : ''}`}
                onClick={() => goToChapter(tabIdx)}
              >
                <span className="book-tab-roman">{tabCh.roman}</span>
                <span>{tabCh.label}</span>
              </button>
            ))}
          </div>
        </div>

        <header className="book-chapter-head">
          <span className="book-chapter-kicker">Apartado {ch.roman}</span>
          <h2 className="book-chapter-title">{ch.label.toUpperCase()}</h2>
        </header>

        <div className="book-page-content">
          {ch.id === 'audio' && (
            <div className="book-controls-col">
              {renderToggle(
                'Silenciar todo',
                'muted',
                'Silencia voces, efectos y música al instante.',
              )}
              {renderSlider('Voces (pronunciación)', 'voiceVolume', options.muted)}
              {renderSlider('Sonidos de interfaz', 'sfxVolume', options.muted)}
              {renderSlider('Música ambiental', 'musicVolume', options.muted)}
            </div>
          )}

          {ch.id === 'controls' && (
            <div className="book-controls-col">
              <div className="book-subtabs" role="tablist" aria-label="Subsecciones de controles">
                <button
                  type="button"
                  role="tab"
                  aria-selected={controlsSubTab === 'general'}
                  tabIndex={decorative ? -1 : undefined}
                  className={`book-subtab-btn ${controlsSubTab === 'general' ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.playHover();
                    setCapturingKey(null);
                    setCapturingTabletSlot(null);
                    setControlsSubTab('general');
                  }}
                >
                  Generales
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={controlsSubTab === 'tablet'}
                  tabIndex={decorative ? -1 : undefined}
                  className={`book-subtab-btn ${controlsSubTab === 'tablet' ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.playHover();
                    setCapturingKey(null);
                    setCapturingTabletSlot(null);
                    setControlsSubTab('tablet');
                  }}
                >
                  Tableta y lápiz
                </button>
              </div>

              {controlsSubTab === 'general' ? (
                <>
                  {renderToggle(
                    'Mostrar atajos de teclado',
                    'showKeyboardControls',
                    'Muestra la barra discreta de navegación al pie del menú.',
                  )}
                  {renderSegmented<CursorSize>('Tamaño del cursor', 'cursorSize', [
                    ['small', 'Pequeño'],
                    ['normal', 'Normal'],
                    ['large', 'Grande'],
                  ])}
                  <label className="book-option-card">
                    <div className="book-option-head">
                      <span className="book-option-label">
                        Sensibilidad de desplazamiento
                        {renderStatusDot(options.scrollSensitivity > 0)}
                      </span>
                      <span className="book-slider-val">{options.scrollSensitivity}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={options.scrollSensitivity}
                      className="book-range"
                      onChange={(e) => update('scrollSensitivity', Number(e.target.value))}
                    />
                  </label>
                </>
              ) : (
                <>
                  {renderToggle(
                    'Presión del lápiz',
                    'tabletUsePressure',
                    'Adapta el grosor a la fuerza del trazo.',
                  )}

                  <label className={`book-option-card ${!options.tabletUsePressure ? 'is-dimmed' : ''}`}>
                    <div className="book-option-head">
                      <span className="book-option-label">
                        Sensibilidad de presión
                        {renderStatusDot(options.tabletUsePressure)}
                      </span>
                      <span className="book-slider-val">
                        {options.tabletPressureSensitivity} ·{' '}
                        {options.tabletPressureSensitivity <= 3
                          ? 'Firme'
                          : options.tabletPressureSensitivity <= 6
                            ? 'Normal'
                            : 'Suave'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      disabled={!options.tabletUsePressure}
                      value={options.tabletPressureSensitivity}
                      className="book-range"
                      onChange={(e) =>
                        update('tabletPressureSensitivity', Number(e.target.value))
                      }
                    />
                  </label>

                  <label className="book-option-card">
                    <div className="book-option-head">
                      <span className="book-option-label">
                        Grosor del trazo
                        {renderStatusDot(true)}
                      </span>
                      <span className="book-slider-val">{options.tabletStrokeWidth}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={options.tabletStrokeWidth}
                      className="book-range"
                      onChange={(e) => update('tabletStrokeWidth', Number(e.target.value))}
                    />
                  </label>

                  <label className="book-option-card">
                    <div className="book-option-head">
                      <span className="book-option-label">
                        Suavizado del trazo
                        {renderStatusDot(options.tabletSmoothing > 0)}
                      </span>
                      <span className="book-slider-val">
                        {options.tabletSmoothing === 0 ? '0 (Sin)' : options.tabletSmoothing}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={10}
                      value={options.tabletSmoothing}
                      className="book-range"
                      onChange={(e) => update('tabletSmoothing', Number(e.target.value))}
                    />
                  </label>

                  <div className="book-tablet-test-box">
                    <div className="book-tablet-test-head">
                      <span className="book-option-label">Prueba tu lápiz aquí</span>
                      <div className="book-tablet-test-meta">
                        {lastTestPressure !== null ? (
                          <span className="book-slider-val">
                            Presión: {Math.round(lastTestPressure * 100)}%
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className="book-mini-btn"
                          disabled={!hasTestInk}
                          onClick={() => {
                            testStrokesRef.current = [];
                            testLiveStrokeRef.current = null;
                            testPointerIdRef.current = null;
                            setHasTestInk(false);
                            setLastTestPressure(null);
                            redrawTestCanvas([], null);
                          }}
                        >
                          Limpiar
                        </button>
                      </div>
                    </div>
                    <canvas
                      ref={decorative ? undefined : testCanvasRef}
                      width={TEST_PAD_W}
                      height={TEST_PAD_H}
                      className="book-tablet-test-canvas"
                      aria-label="Lienzo de prueba para sensibilidad del lápiz"
                      onPointerDown={(e) => {
                        if (decorative || e.button !== 0 || extractPointerButtonToken(e) !== null) return;
                        e.preventDefault();
                        const canvas = testCanvasRef.current;
                        if (!canvas) return;
                        try {
                          canvas.setPointerCapture(e.pointerId);
                        } catch {
                          // Ignorar
                        }
                        const rect = canvas.getBoundingClientRect();
                        const x = Math.max(0, Math.min(TEST_PAD_W, ((e.clientX - rect.left) * TEST_PAD_W) / Math.max(1, rect.width)));
                        const y = Math.max(0, Math.min(TEST_PAD_H, ((e.clientY - rect.top) * TEST_PAD_H) / Math.max(1, rect.height)));
                        const pressure =
                          e.pointerType === 'pen' && e.pressure > 0
                            ? Math.max(0.04, Math.min(1, e.pressure))
                            : 0.5;
                        testPointerIdRef.current = e.pointerId;
                        testLiveStrokeRef.current = [{ x, y, pressure }];
                        setLastTestPressure(pressure);
                        setHasTestInk(true);
                        redrawTestCanvas(testStrokesRef.current, testLiveStrokeRef.current);
                      }}
                      onPointerMove={(e) => {
                        if (decorative || testPointerIdRef.current !== e.pointerId || !testLiveStrokeRef.current) return;
                        const canvas = testCanvasRef.current;
                        if (!canvas) return;
                        const rect = canvas.getBoundingClientRect();
                        const stroke = testLiveStrokeRef.current;
                        const prev = stroke[stroke.length - 1];
                        const rawX = Math.max(0, Math.min(TEST_PAD_W, ((e.clientX - rect.left) * TEST_PAD_W) / Math.max(1, rect.width)));
                        const rawY = Math.max(0, Math.min(TEST_PAD_H, ((e.clientY - rect.top) * TEST_PAD_H) / Math.max(1, rect.height)));
                        const alpha = getSmoothingAlpha(options.tabletSmoothing);
                        const x = prev ? prev.x + (rawX - prev.x) * alpha : rawX;
                        const y = prev ? prev.y + (rawY - prev.y) * alpha : rawY;
                        if (prev && Math.hypot(x - prev.x, y - prev.y) < 0.35) return;
                        const pressure =
                          e.pointerType === 'pen' && e.pressure > 0
                            ? Math.max(0.04, Math.min(1, e.pressure))
                            : prev
                              ? Math.max(0.28, Math.min(0.74, 0.72 - Math.hypot(x - prev.x, y - prev.y) * 0.014))
                              : 0.5;
                        stroke.push({ x, y, pressure });
                        setLastTestPressure(pressure);
                        redrawTestCanvas(testStrokesRef.current, stroke);
                      }}
                      onPointerUp={(e) => {
                        if (decorative || testPointerIdRef.current !== e.pointerId || !testLiveStrokeRef.current) return;
                        const finished = testLiveStrokeRef.current;
                        testLiveStrokeRef.current = null;
                        testPointerIdRef.current = null;
                        try {
                          testCanvasRef.current?.releasePointerCapture(e.pointerId);
                        } catch {
                          // Ignorar
                        }
                        testStrokesRef.current = [...testStrokesRef.current, finished];
                        redrawTestCanvas(testStrokesRef.current, null);
                      }}
                      onPointerCancel={(e) => {
                        if (decorative || testPointerIdRef.current !== e.pointerId || !testLiveStrokeRef.current) return;
                        const finished = testLiveStrokeRef.current;
                        testLiveStrokeRef.current = null;
                        testPointerIdRef.current = null;
                        testStrokesRef.current = [...testStrokesRef.current, finished];
                        redrawTestCanvas(testStrokesRef.current, null);
                      }}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {ch.id === 'difficulty' && (
            <div className="book-controls-col">
              {renderSegmented<FuriganaDifficulty>('Furigana al acertar / revelar', 'furigana', [
                ['always', 'Siempre'],
                ['never', 'Nunca'],
                ['unmastered', 'No dominadas'],
                ['custom', 'Solo al revelar'],
              ])}
              {renderSegmented<ContextFuriganaMode>('Furigana en frases (modo Frase)', 'contextFurigana', [
                ['hover', 'Al pasar cursor'],
                ['always', 'Siempre'],
                ['off', 'Nunca'],
              ])}
              {renderSegmented<MaxAttemptsOption>('Intentos antes de revelar', 'maxAttempts', [
                [1, '1'],
                [2, '2'],
                [3, '3'],
                [0, 'Ilimitados'],
              ])}
            </div>
          )}

          {ch.id === 'accessibility' && (
            <div className="book-controls-col">
              {renderToggle('Desactivar vibración de pantalla', 'disableScreenShake')}
              {renderToggle('Desactivar efectos parpadeantes', 'disableFlashingEffects')}
              {renderToggle('Desactivar animaciones de texto', 'disableTextAnimation')}
              {renderSegmented<PetalsIntensity>('Pétalos de sakura', 'petalsIntensity', [
                ['normal', 'Normal'],
                ['soft', 'Suave'],
                ['off', 'Apagado'],
              ])}
            </div>
          )}

          {ch.id === 'screen' && (
            <div className="book-controls-col">
              {renderSegmented<DisplayMode>('Modo de pantalla', 'displayMode', [
                ['fullscreen', 'Pantalla completa'],
                ['borderless', 'Sin bordes'],
                ['windowed', 'Ventana'],
              ])}
              {renderSegmented<ResolutionOption>(
                'Resolución',
                'resolution',
                [
                  ['1280x720', '1280×720'],
                  ['1600x900', '1600×900'],
                  ['1920x1080', '1920×1080'],
                  ['2560x1440', '2560×1440'],
                ],
                !(
                  options.displayMode === 'windowed' ||
                  (options.smallInterface !== 'none' &&
                    options.smallInterfaceBehavior === 'borderless_fit')
                ),
              )}
              {renderSegmented<TargetFps>('Tasa de cuadros (FPS)', 'targetFps', [
                [30, '30'],
                [60, '60'],
                [90, '90'],
              ])}
            </div>
          )}

          {ch.id === 'preferences' && (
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
                          update('visualTheme', theme.id);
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
              {renderSegmented<PracticeMode>('Modo de práctica (Comenzar)', 'practiceMode', [
                ['word', '1 Palabra'],
                ['cloze', 'Frase (1 pal.)'],
                ['sentence', 'Oración'],
                ['listening', 'Escucha'],
              ])}
              {renderSegmented<PracticeInputMode>('Método de escritura', 'inputMode', [
                ['keyboard', 'Teclado'],
                ['tablet', 'Tableta gráfica'],
              ])}
              <div className="book-option-card">
                <button
                  type="button"
                  className="book-shortcut-link-btn"
                  tabIndex={decorative ? -1 : undefined}
                  onClick={() => {
                    setControlsSubTab('tablet');
                    goToChapter(1);
                  }}
                >
                  Configurar sensibilidad y botones de la tableta →
                </button>
              </div>
              {renderSegmented<DeckScope>('Alcance del mazo integrado', 'deckScope', [
                ['all', 'Todas'],
                ['core200', 'Base (200)'],
                ['extras', 'Oraciones'],
                ['concrete', 'Concretas'],
                ['abstract', 'Abstractas'],
                ['homophones', 'Homófonos'],
              ])}
              {renderSegmented<RoundSize>('Tarjetas por ronda', 'roundSize', [
                [20, '20'],
                [50, '50'],
                [100, '100'],
                [200, '200'],
                [0, 'Todas'],
              ])}
            </div>
          )}
        </div>

        <footer className="book-page-footer">
          <button
            type="button"
            className="book-nav-btn"
            tabIndex={decorative ? -1 : undefined}
            disabled={idx === 0}
            onClick={() => goToChapter(idx - 1)}
          >
            ← Anterior
          </button>
          <span className="book-page-num">Pág. {ch.leftPage}</span>
        </footer>
      </section>
    );
  };

  const renderRightPage = (idx: number, activeTabIdx: number, decorative = false) => {
    const ch = CHAPTERS[idx];
    return (
      <section
        className="book-page book-page-right"
        aria-label={decorative ? undefined : `Página ${ch.rightPage}`}
        aria-hidden={decorative ? true : undefined}
      >
        <div className="book-page-topbar is-right">
          <div className="book-bookmarks" role="tablist" aria-label="Apartados IV a VI">
            {CHAPTERS.slice(3).map((tabCh, i) => {
              const tabIdx = i + 3;
              return (
                <button
                  key={tabCh.id}
                  type="button"
                  role="tab"
                  aria-selected={tabIdx === activeTabIdx}
                  tabIndex={decorative ? -1 : undefined}
                  className={`book-tab ${tabIdx === activeTabIdx ? 'is-active' : ''}`}
                  onClick={() => goToChapter(tabIdx)}
                >
                  <span className="book-tab-roman">{tabCh.roman}</span>
                  <span>{tabCh.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="book-page-content book-right-body">
          {ch.id === 'audio' && (
            <>
              <h3 className="book-subhead">Pruebas en vivo</h3>
              <p className="book-muted">
                Prueba los efectos, la campanita de kanji y la pronunciación japonesa con tus niveles actuales.
              </p>
              <div className="book-test-grid">
                <button
                  type="button"
                  className="book-action-btn"
                  onClick={() => soundEngine.playConfirm()}
                >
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
          )}

          {ch.id === 'controls' &&
            (controlsSubTab === 'general' ? (
              <>
                <div className="book-subhead-row">
                  <h3 className="book-subhead">Teclas de navegación</h3>
                  <button
                    type="button"
                    className="book-mini-btn"
                    onClick={() => {
                      soundEngine.playConfirm();
                      setCapturingKey(null);
                      update('keyBindings', { ...DEFAULT_OPTIONS.keyBindings });
                    }}
                  >
                    Restablecer
                  </button>
                </div>
                <div className="book-keybind-list">
                  {KEY_LABELS.map((item) => {
                    const isWaiting = capturingKey === item.key;
                    return (
                      <div key={item.key} className="book-keybind-row">
                        <span>{item.label}</span>
                        <button
                          type="button"
                          className={`book-key-btn ${isWaiting ? 'is-listening' : ''}`}
                          onClick={() => {
                            soundEngine.playHover();
                            setCapturingTabletSlot(null);
                            setCapturingKey(isWaiting ? null : item.key);
                          }}
                        >
                          {isWaiting
                            ? 'Pulsa una tecla...'
                            : formatKeyName(options.keyBindings[item.key])}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="book-subhead-row">
                  <h3 className="book-subhead">Botones de tableta, lápiz y teclado</h3>
                  <button
                    type="button"
                    className="book-mini-btn"
                    onClick={() => {
                      soundEngine.playConfirm();
                      setCapturingTabletSlot(null);
                      onChange({
                        ...options,
                        tabletUsePressure: DEFAULT_OPTIONS.tabletUsePressure,
                        tabletPressureSensitivity: DEFAULT_OPTIONS.tabletPressureSensitivity,
                        tabletStrokeWidth: DEFAULT_OPTIONS.tabletStrokeWidth,
                        tabletSmoothing: DEFAULT_OPTIONS.tabletSmoothing,
                        tabletBindings: {
                          confirmOk: [...DEFAULT_OPTIONS.tabletBindings.confirmOk],
                          undoStroke: [...DEFAULT_OPTIONS.tabletBindings.undoStroke],
                          clearCanvas: [...DEFAULT_OPTIONS.tabletBindings.clearCanvas],
                          backspaceChar: [...DEFAULT_OPTIONS.tabletBindings.backspaceChar],
                          clearAll: [...DEFAULT_OPTIONS.tabletBindings.clearAll],
                          skip: [...DEFAULT_OPTIONS.tabletBindings.skip],
                        },
                      });
                    }}
                  >
                    Restablecer
                  </button>
                </div>

                <p className="book-muted">
                  Pulsa una casilla y aprieta una tecla, combinación (ej. Ctrl+Z) o botón del lápiz/tableta.
                </p>

                <div className="book-tablet-bind-list">
                  {TABLET_ACTION_META.map((meta) => {
                    const pair = options.tabletBindings[meta.id];
                    return (
                      <div key={meta.id} className="book-tablet-bind-row">
                        <div className="book-tablet-bind-info">
                          <span className="book-option-label">{meta.label}</span>
                          <span className="book-option-hint">{meta.hint}</span>
                        </div>
                        <div className="book-tablet-bind-slots">
                          {([0, 1] as const).map((slot) => {
                            const token = pair[slot] ?? '';
                            const isListening =
                              capturingTabletSlot?.action === meta.id &&
                              capturingTabletSlot?.slot === slot;
                            return (
                              <div key={slot} className="book-tablet-slot-wrap">
                                <button
                                  type="button"
                                  className={`book-tablet-bind-btn ${!token ? 'is-empty' : ''} ${isListening ? 'is-listening' : ''}`}
                                  onClick={() => {
                                    soundEngine.playHover();
                                    setCapturingKey(null);
                                    setCapturingTabletSlot(
                                      isListening ? null : { action: meta.id, slot },
                                    );
                                  }}
                                >
                                  {isListening ? 'Pulsa...' : formatTabletToken(token)}
                                </button>
                                {token && !isListening ? (
                                  <button
                                    type="button"
                                    className="book-tablet-clear-btn"
                                    title="Quitar asignación"
                                    onClick={() => clearTabletBinding(meta.id, slot)}
                                  >
                                    ×
                                  </button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ))}

          {ch.id === 'difficulty' && (
            <div className="book-controls-col">
              {renderToggle(
                'Ocultar longitud del hueco en frases',
                'hideAnswerCharCount',
                'Muestra siempre un espacio fijo en lugar del número de sílabas.',
              )}
              {renderToggle(
                'Ocultar romaji en ayudas de Kana',
                'hideRomaji',
                'Oculta el romaji al pasar el cursor sobre la tabla de Kana.',
              )}
              {renderSegmented<DailyReviewCount>('Meta diaria de repaso SRS', 'dailyReviewWords', [
                [10, '10'],
                [20, '20'],
                [30, '30'],
                [40, '40'],
                [50, '50'],
              ])}
              <div className="book-note-box">
                <strong>Sin pistas</strong>
                <p>
                  En esta herramienta el botón de pistas está eliminado para practicar la memoria activa real. Si te trabas, puedes saltar con <strong>→</strong> y ver la respuesta.
                </p>
              </div>
            </div>
          )}

          {ch.id === 'accessibility' && (
            <div className="book-controls-col">
              {renderToggle(
                'Efectos luminosos',
                'lightEffects',
                'Iluminación suave sobre los pétalos y transiciones.',
              )}
              {renderSegmented<FontSizeOption>('Tamaño de la fuente', 'fontSize', [
                ['small', 'Pequeño'],
                ['medium', 'Mediano'],
                ['large', 'Grande'],
              ])}
              {renderToggle(
                'Evitar suspensión del dispositivo',
                'preventSleep',
                'Mantiene la pantalla despierta mientras estudias.',
              )}
            </div>
          )}

          {ch.id === 'screen' && (
            <div className="book-controls-col">
              {renderSegmented<SmallInterfaceMode>('Interfaz pequeña', 'smallInterface', [
                ['none', 'Ninguno'],
                ['16:9', '16:9'],
                ['4:3', '4:3'],
                ['5:4', '5:4'],
                ['16:10', '16:10'],
              ])}
              {renderSegmented<SmallInterfaceBehavior>(
                'Al activar Interfaz pequeña',
                'smallInterfaceBehavior',
                [
                  ['keep_display', 'Mantener pantalla'],
                  ['switch_windowed', 'Pasar a ventana'],
                  ['borderless_fit', 'Sin bordes ajustado'],
                ],
                options.smallInterface === 'none',
              )}
              <label className="book-option-card">
                <div className="book-option-head">
                  <span className="book-option-label">
                    Brillo
                    {renderStatusDot(true)}
                  </span>
                  <span className="book-slider-val">{options.brightness}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={130}
                  value={options.brightness}
                  className="book-range"
                  onChange={(e) => update('brightness', Number(e.target.value))}
                />
              </label>
              <div className="book-note-box">
                <strong>Nota de pantalla</strong>
                <p>
                  <strong>Sin bordes</strong> ocupa tu monitor sin barra de título. <strong>Ventana</strong> permite mover y redimensionar libremente la herramienta mientras estudias.
                </p>
              </div>
            </div>
          )}

          {ch.id === 'preferences' && (
            <div className="book-controls-col">
              <h3 className="book-subhead">Comportamiento de Comenzar</h3>
              {renderToggle(
                'Selector de lista al abrir Comenzar',
                'showWordSelector',
                'Muestra primero la lista de tarjetas y mazos para elegir qué practicar.',
              )}
              {renderSegmented<OrderMode>('Orden del mazo', 'orderMode', [
                ['adaptive', 'Bloques 5 · SRS'],
                ['sequential', 'En orden'],
                ['shuffle', 'Aleatorio'],
              ])}
              {renderToggle(
                'Aviso de "Uso común en kana"',
                'showKanaNote',
                'Indica palabras que suelen escribirse en hiragana.',
              )}
              {renderToggle(
                'Mostrar matiz y homófonos',
                'showNuance',
                'Aclara el sentido exacto de la palabra cuando hay homófonos.',
              )}
              {renderToggle(
                'Pronunciación japonesa al acertar',
                'autoVoice',
                'Lee la palabra u oración en voz alta al validarse.',
              )}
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
          )}
        </div>

        <footer className="book-page-footer book-footer-right">
          <span className="book-page-num">Pág. {ch.rightPage}</span>
          <button
            type="button"
            className="book-nav-btn"
            tabIndex={decorative ? -1 : undefined}
            disabled={idx === CHAPTERS.length - 1}
            onClick={() => goToChapter(idx + 1)}
          >
            Siguiente →
          </button>
        </footer>
      </section>
    );
  };

  const renderFullSheetFace = (
    side: 'left' | 'right',
    chIdx: number,
    activeTabIdx: number,
    decorative: boolean,
  ) => (
    <div className={`book-full-sheet is-${side}`}>
      <img
        src={side === 'left' ? pageLeftImg : pageRightImg}
        alt=""
        className="book-sheet-paper-img"
        draggable={false}
      />
      <div className={`book-sheet-inner is-${side}`}>
        {side === 'left'
          ? renderLeftPage(chIdx, activeTabIdx, decorative)
          : renderRightPage(chIdx, activeTabIdx, decorative)}
      </div>
    </div>
  );

  const renderCurlBone = (
    k: number,
    sheet: CurlSheetItem,
    direction: 'forward' | 'backward',
  ): React.ReactNode => {
    if (k >= CURL_SEGMENTS) return null;
    const frontSide: 'left' | 'right' = direction === 'forward' ? 'right' : 'left';
    const backSide: 'left' | 'right' = direction === 'forward' ? 'left' : 'right';
    const frontSliceIdx = frontSide === 'right' ? k : CURL_SEGMENTS - 1 - k;
    const backSliceIdx = backSide === 'right' ? k : CURL_SEGMENTS - 1 - k;

    return (
      <div
        className={`book-curl-bone is-${direction} is-seg-${k}`}
        style={{
          animationDelay: `${sheet.delayMs}ms`,
          animationDuration: `${sheet.durationMs}ms`,
        }}
      >
        <div className={`book-curl-face is-front is-${frontSide}-side is-seg-${k}`}>
          <div className="book-curl-slice" style={{ left: `${-frontSliceIdx * 100}%` }}>
            {renderFullSheetFace(frontSide, sheet.frontChapterIdx, sheet.frontChapterIdx, true)}
          </div>
          <div
            className={`book-curl-light is-front is-${direction} is-seg-${k}`}
            style={{
              animationDelay: `${sheet.delayMs}ms`,
              animationDuration: `${sheet.durationMs}ms`,
            }}
          />
        </div>

        <div className={`book-curl-face is-back is-${backSide}-side is-seg-${k}`}>
          <div className="book-curl-slice" style={{ left: `${-backSliceIdx * 100}%` }}>
            {renderFullSheetFace(backSide, sheet.backChapterIdx, sheet.backChapterIdx, true)}
          </div>
          <div
            className={`book-curl-light is-back is-${direction} is-seg-${k}`}
            style={{
              animationDelay: `${sheet.delayMs}ms`,
              animationDuration: `${sheet.durationMs}ms`,
            }}
          />
        </div>

        {renderCurlBone(k + 1, sheet, direction)}
      </div>
    );
  };

  const baseLeftIdx = cascade
    ? cascade.direction === 'forward'
      ? cascade.fromIndex
      : cascade.toIndex
    : chapterIndex;
  const baseRightIdx = cascade
    ? cascade.direction === 'forward'
      ? cascade.toIndex
      : cascade.fromIndex
    : chapterIndex;
  const activeTabIdx = cascade ? cascade.toIndex : chapterIndex;

  return (
    <div
      className="book-screen"
      role="dialog"
      aria-modal="true"
      aria-label="Libro de Opciones de SUMIKOTO"
    >
      <img src={bookBg} alt="" className="book-desk-backdrop" draggable={false} />
      <img src={bookBg} alt="" className="book-bg" draggable={false} />

      <div className="book-paper-stage">
        <div className="book-spread-full">
          <div className="book-sheet-inner is-left">
            {renderLeftPage(baseLeftIdx, activeTabIdx, false)}
          </div>
          <div className="book-sheet-inner is-right">
            {renderRightPage(baseRightIdx, activeTabIdx, false)}
          </div>
        </div>

        {cascade ? (
          <div key={cascade.key} className="book-cascade-host" aria-hidden="true">
            {cascade.sheets.map((sheet) => (
              <div
                key={sheet.sheetIdx}
                className={`book-curl-layer is-sheet-${sheet.sheetIdx}`}
                style={{
                  animationDelay: `${sheet.delayMs}ms`,
                  animationDuration: `${sheet.durationMs}ms`,
                }}
              >
                <div
                  className={`book-curl-cast is-${cascade.direction}`}
                  style={{
                    animationDelay: `${sheet.delayMs}ms`,
                    animationDuration: `${sheet.durationMs}ms`,
                  }}
                />
                <div className={`book-curl-anchor is-${cascade.direction}`}>
                  {renderCurlBone(0, sheet, cascade.direction)}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};
