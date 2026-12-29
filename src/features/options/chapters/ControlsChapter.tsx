import React from 'react';
import { soundEngine } from '../../../core/audio';
import { DEFAULT_OPTIONS } from '../../../core/storage';
import { TABLET_ACTION_META, formatTabletToken } from '../../../core/tabletControls';
import type { AppOptions, CursorSize, KeyBindings, TabletActionId } from '../../../types/app';
import { BookSegmented, BookToggle, StatusDot } from '../OptionsBookControls';
import { KEY_LABELS, TEST_PAD_H, TEST_PAD_W, formatKeyName } from '../optionsChapters';

export interface ControlsLeftPageProps {
  options: AppOptions;
  decorative: boolean;
  controlsSubTab: 'general' | 'tablet';
  hasTestInk: boolean;
  lastTestPressure: number | null;
  testCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
  onSelectSubTab: (tab: 'general' | 'tablet') => void;
  onClearTestCanvas: () => void;
  onTestPointerDown: (e: React.PointerEvent<HTMLCanvasElement>, decorative: boolean) => void;
  onTestPointerMove: (e: React.PointerEvent<HTMLCanvasElement>, decorative: boolean) => void;
  onTestPointerEnd: (
    e: React.PointerEvent<HTMLCanvasElement>,
    decorative: boolean,
    releaseCapture: boolean,
  ) => void;
}

export const ControlsLeftPage: React.FC<ControlsLeftPageProps> = ({
  options,
  decorative,
  controlsSubTab,
  hasTestInk,
  lastTestPressure,
  testCanvasRef,
  onUpdate,
  onSelectSubTab,
  onClearTestCanvas,
  onTestPointerDown,
  onTestPointerMove,
  onTestPointerEnd,
}) => (
  <div className="book-controls-col">
    <div className="book-subtabs" role="tablist" aria-label="Subsecciones de controles">
      <button
        type="button"
        role="tab"
        aria-selected={controlsSubTab === 'general'}
        tabIndex={decorative ? -1 : undefined}
        className={`book-subtab-btn ${controlsSubTab === 'general' ? 'is-active' : ''}`}
        onClick={() => onSelectSubTab('general')}
      >
        Generales
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={controlsSubTab === 'tablet'}
        tabIndex={decorative ? -1 : undefined}
        className={`book-subtab-btn ${controlsSubTab === 'tablet' ? 'is-active' : ''}`}
        onClick={() => onSelectSubTab('tablet')}
      >
        Tableta y lápiz
      </button>
    </div>

    {controlsSubTab === 'general' ? (
      <>
        <BookToggle
          label="Mostrar atajos de teclado"
          options={options}
          optionKey="showKeyboardControls"
          hint="Muestra la barra discreta de navegación al pie del menú."
          onUpdate={onUpdate}
        />
        <BookSegmented<CursorSize>
          label="Tamaño del cursor"
          options={options}
          optionKey="cursorSize"
          choices={[
            ['small', 'Pequeño'],
            ['normal', 'Normal'],
            ['large', 'Grande'],
          ]}
          onUpdate={onUpdate}
        />
        <label className="book-option-card">
          <div className="book-option-head">
            <span className="book-option-label">
              Sensibilidad de desplazamiento
              <StatusDot isActive={options.scrollSensitivity > 0} />
            </span>
            <span className="book-slider-val">{options.scrollSensitivity}</span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            value={options.scrollSensitivity}
            className="book-range"
            onChange={(e) => onUpdate('scrollSensitivity', Number(e.target.value))}
          />
        </label>
      </>
    ) : (
      <>
        <BookToggle
          label="Presión del lápiz"
          options={options}
          optionKey="tabletUsePressure"
          hint="Adapta el grosor a la fuerza del trazo."
          onUpdate={onUpdate}
        />

        <label className={`book-option-card ${!options.tabletUsePressure ? 'is-dimmed' : ''}`}>
          <div className="book-option-head">
            <span className="book-option-label">
              Sensibilidad de presión
              <StatusDot isActive={options.tabletUsePressure} />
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
            onChange={(e) => onUpdate('tabletPressureSensitivity', Number(e.target.value))}
          />
        </label>

        <label className="book-option-card">
          <div className="book-option-head">
            <span className="book-option-label">
              Grosor del trazo
              <StatusDot isActive />
            </span>
            <span className="book-slider-val">{options.tabletStrokeWidth}</span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            value={options.tabletStrokeWidth}
            className="book-range"
            onChange={(e) => onUpdate('tabletStrokeWidth', Number(e.target.value))}
          />
        </label>

        <label className="book-option-card">
          <div className="book-option-head">
            <span className="book-option-label">
              Suavizado del trazo
              <StatusDot isActive={options.tabletSmoothing > 0} />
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
            onChange={(e) => onUpdate('tabletSmoothing', Number(e.target.value))}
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
                onClick={onClearTestCanvas}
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
            onPointerDown={(e) => onTestPointerDown(e, decorative)}
            onPointerMove={(e) => onTestPointerMove(e, decorative)}
            onPointerUp={(e) => onTestPointerEnd(e, decorative, true)}
            onPointerCancel={(e) => onTestPointerEnd(e, decorative, false)}
          />
        </div>
      </>
    )}
  </div>
);

export interface ControlsRightPageProps {
  options: AppOptions;
  controlsSubTab: 'general' | 'tablet';
  capturingKey: keyof KeyBindings | null;
  capturingTabletSlot: { action: TabletActionId; slot: 0 | 1 } | null;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
  onChange: (next: AppOptions) => void;
  onSetCapturingKey: (key: keyof KeyBindings | null) => void;
  onSetCapturingTabletSlot: (slot: { action: TabletActionId; slot: 0 | 1 } | null) => void;
  onClearTabletBinding: (action: TabletActionId, slot: 0 | 1) => void;
}

export const ControlsRightPage: React.FC<ControlsRightPageProps> = ({
  options,
  controlsSubTab,
  capturingKey,
  capturingTabletSlot,
  onUpdate,
  onChange,
  onSetCapturingKey,
  onSetCapturingTabletSlot,
  onClearTabletBinding,
}) =>
  controlsSubTab === 'general' ? (
    <>
      <div className="book-subhead-row">
        <h3 className="book-subhead">Teclas de navegación</h3>
        <button
          type="button"
          className="book-mini-btn"
          onClick={() => {
            soundEngine.playConfirm();
            onSetCapturingKey(null);
            onUpdate('keyBindings', { ...DEFAULT_OPTIONS.keyBindings });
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
                  onSetCapturingTabletSlot(null);
                  onSetCapturingKey(isWaiting ? null : item.key);
                }}
              >
                {isWaiting ? 'Pulsa una tecla...' : formatKeyName(options.keyBindings[item.key])}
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
            onSetCapturingTabletSlot(null);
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
                    capturingTabletSlot?.action === meta.id && capturingTabletSlot?.slot === slot;
                  return (
                    <div key={slot} className="book-tablet-slot-wrap">
                      <button
                        type="button"
                        className={`book-tablet-bind-btn ${!token ? 'is-empty' : ''} ${isListening ? 'is-listening' : ''}`}
                        onClick={() => {
                          soundEngine.playHover();
                          onSetCapturingKey(null);
                          onSetCapturingTabletSlot(isListening ? null : { action: meta.id, slot });
                        }}
                      >
                        {isListening ? 'Pulsa...' : formatTabletToken(token)}
                      </button>
                      {token && !isListening ? (
                        <button
                          type="button"
                          className="book-tablet-clear-btn"
                          title="Quitar asignación"
                          onClick={() => onClearTabletBinding(meta.id, slot)}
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
  );
