import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../core/audio';
import {
  ensureAutoHandwritingBanks,
  recognizeAutoWordAsync,
  type HandwritingStroke,
  type StrokePoint,
} from '../core/handwritingRecognizer';
import {
  applyTabletPressure,
  computeTabletLineWidth,
  extractPointerButtonToken,
  findTabletActionByToken,
  formatActionShortcutHint,
  getSmoothingAlpha,
  hasPointerButtonBound,
  normalizeKeyboardToken,
} from '../core/tabletControls';
import type { TabletActionBindings, TabletActionId } from '../types/app';

const PAD_W = 960;
const PAD_H = 320;

interface TabletPadProps {
  targetScript: 'hiragana' | 'katakana';
  existingPrefix?: string;
  expectedAnswers?: string[];
  hasAnswerText: boolean;
  disabled: boolean;
  tabletUsePressure: boolean;
  tabletPressureSensitivity: number;
  tabletStrokeWidth: number;
  tabletSmoothing: number;
  tabletBindings: TabletActionBindings;
  onConfirmText: (text: string) => void;
  onSubmitAnswer: () => void;
  onBackspaceChar: () => void;
  onClearAnswer: () => void;
  onSkip: () => void;
  resetKey: string;
  placeholder?: string;
  chalkMode?: boolean;
}

export const TabletPad: React.FC<TabletPadProps> = ({
  targetScript,
  existingPrefix,
  expectedAnswers,
  hasAnswerText,
  disabled,
  tabletUsePressure,
  tabletPressureSensitivity,
  tabletStrokeWidth,
  tabletSmoothing,
  tabletBindings,
  onConfirmText,
  onSubmitAnswer,
  onBackspaceChar,
  onClearAnswer,
  onSkip,
  resetKey,
  placeholder = 'Traza aquí en japonés',
  chalkMode = false,
}) => {
  const [strokes, setStrokes] = useState<HandwritingStroke[]>([]);
  const [bankReady, setBankReady] = useState(false);
  const [isRecognizing, setIsRecognizing] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<HandwritingStroke[]>([]);
  const activeStrokeRef = useRef<HandwritingStroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const drawingStartMsRef = useRef<number | null>(null);
  const resetVersionRef = useRef(0);
  const suppressContextUntilRef = useRef(0);

  const redrawCanvas = useCallback(
    (allStrokes: HandwritingStroke[], liveStroke: HandwritingStroke | null) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, PAD_W, PAD_H);

      ctx.save();
      ctx.strokeStyle = chalkMode
        ? 'rgba(245, 239, 224, 0.24)'
        : 'rgba(77, 49, 27, 0.20)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(16, PAD_H / 2);
      ctx.lineTo(PAD_W - 16, PAD_H / 2);
      ctx.stroke();

      ctx.strokeStyle = chalkMode
        ? 'rgba(245, 239, 224, 0.14)'
        : 'rgba(77, 49, 27, 0.13)';
      ctx.beginPath();
      ctx.moveTo(PAD_W / 3, 14);
      ctx.lineTo(PAD_W / 3, PAD_H - 14);
      ctx.moveTo((2 * PAD_W) / 3, 14);
      ctx.lineTo((2 * PAD_W) / 3, PAD_H - 14);
      ctx.stroke();
      ctx.restore();

      const drawStroke = (pts: HandwritingStroke) => {
        if (pts.length === 0) return;
        const inkColor = chalkMode ? '#f5efe0' : '#241308';
        ctx.fillStyle = inkColor;
        ctx.strokeStyle = inkColor;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (pts.length === 1) {
          const p = pts[0];
          const effP = applyTabletPressure(
            p.pressure ?? 0.5,
            tabletPressureSensitivity,
            tabletUsePressure,
          );
          const lineW = computeTabletLineWidth(effP, tabletStrokeWidth, tabletUsePressure);
          ctx.beginPath();
          ctx.arc(p.x, p.y, lineW * 0.5, 0, Math.PI * 2);
          ctx.fill();
          return;
        }

        for (let i = 1; i < pts.length; i += 1) {
          const a = pts[i - 1];
          const b = pts[i];
          const pAvgRaw = ((a.pressure ?? 0.5) + (b.pressure ?? 0.5)) * 0.5;
          const effP = applyTabletPressure(
            pAvgRaw,
            tabletPressureSensitivity,
            tabletUsePressure,
          );
          ctx.lineWidth = computeTabletLineWidth(effP, tabletStrokeWidth, tabletUsePressure);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      };

      for (const s of allStrokes) {
        drawStroke(s);
      }
      if (liveStroke) {
        drawStroke(liveStroke);
      }
    },
    [chalkMode, tabletPressureSensitivity, tabletStrokeWidth, tabletUsePressure],
  );

  useEffect(() => {
    redrawCanvas(strokesRef.current, activeStrokeRef.current);
  }, [redrawCanvas]);

  const clearCanvas = useCallback(() => {
    resetVersionRef.current += 1;
    drawingStartMsRef.current = null;
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
    strokesRef.current = [];
    setStrokes([]);
    redrawCanvas([], null);
  }, [redrawCanvas]);

  useEffect(() => {
    clearCanvas();
  }, [clearCanvas, resetKey]);

  useEffect(() => {
    let cancelled = false;
    setBankReady(false);
    ensureAutoHandwritingBanks(targetScript)
      .then(() => {
        if (!cancelled) setBankReady(true);
      })
      .catch(() => {
        if (!cancelled) setBankReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [targetScript]);

  const toCanvasPoint = (
    e: React.PointerEvent<HTMLCanvasElement>,
    prev?: StrokePoint,
  ): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = PAD_W / Math.max(1, rect.width);
    const scaleY = PAD_H / Math.max(1, rect.height);
    const x = Math.max(0, Math.min(PAD_W, (e.clientX - rect.left) * scaleX));
    const y = Math.max(0, Math.min(PAD_H, (e.clientY - rect.top) * scaleY));

    let pressure = 0.5;
    if (e.pointerType === 'pen' && typeof e.pressure === 'number' && e.pressure > 0) {
      pressure = Math.max(0.08, Math.min(1, e.pressure));
    } else if (prev) {
      const dist = Math.hypot(x - prev.x, y - prev.y);
      pressure = Math.max(0.28, Math.min(0.74, 0.72 - dist * 0.014));
    }
    const baseMs = drawingStartMsRef.current ?? performance.now();
    const t = Math.max(0, Math.round(performance.now() - baseMs));
    return { x, y, pressure, t };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || isRecognizing) return;
    if (extractPointerButtonToken(e) !== null || e.button !== 0) {
      return;
    }

    e.preventDefault();
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignorar
      }
    }

    if (drawingStartMsRef.current === null || strokesRef.current.length === 0) {
      drawingStartMsRef.current = performance.now();
    }
    activePointerIdRef.current = e.pointerId;
    const pt = toCanvasPoint(e);
    activeStrokeRef.current = [pt];
    redrawCanvas(strokesRef.current, activeStrokeRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || isRecognizing) return;
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;

    const stroke = activeStrokeRef.current;
    const alpha = getSmoothingAlpha(tabletSmoothing);
    const nativeEvt = e.nativeEvent as PointerEvent;
    const coalesced =
      typeof nativeEvt.getCoalescedEvents === 'function'
        ? nativeEvt.getCoalescedEvents()
        : null;

    if (coalesced && coalesced.length > 0) {
      const rect = canvasRef.current!.getBoundingClientRect();
      const scaleX = PAD_W / Math.max(1, rect.width);
      const scaleY = PAD_H / Math.max(1, rect.height);
      const baseMs = drawingStartMsRef.current ?? performance.now();
      for (const ce of coalesced) {
        const prev = stroke[stroke.length - 1];
        const rawX = Math.max(0, Math.min(PAD_W, (ce.clientX - rect.left) * scaleX));
        const rawY = Math.max(0, Math.min(PAD_H, (ce.clientY - rect.top) * scaleY));
        const x = prev ? prev.x + (rawX - prev.x) * alpha : rawX;
        const y = prev ? prev.y + (rawY - prev.y) * alpha : rawY;
        if (prev && Math.hypot(x - prev.x, y - prev.y) < 0.35) continue;
        const pressure =
          ce.pointerType === 'pen' && typeof ce.pressure === 'number' && ce.pressure > 0
            ? Math.max(0.04, Math.min(1, ce.pressure))
            : prev
              ? Math.max(0.28, Math.min(0.74, 0.72 - Math.hypot(x - prev.x, y - prev.y) * 0.014))
              : 0.5;
        const t = Math.max(0, Math.round(performance.now() - baseMs));
        stroke.push({ x, y, pressure, t });
      }
    } else {
      const prev = stroke[stroke.length - 1];
      const rawPt = toCanvasPoint(e, prev);
      const x = prev ? prev.x + (rawPt.x - prev.x) * alpha : rawPt.x;
      const y = prev ? prev.y + (rawPt.y - prev.y) * alpha : rawPt.y;
      if (!prev || Math.hypot(x - prev.x, y - prev.y) >= 0.35) {
        stroke.push({ ...rawPt, x, y });
      }
    }

    redrawCanvas(strokesRef.current, stroke);
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    const prev = finished[finished.length - 1];
    const finalPt = toCanvasPoint(e, prev);
    if (!prev || Math.hypot(finalPt.x - prev.x, finalPt.y - prev.y) >= 0.25) {
      finished.push(finalPt);
    }

    activeStrokeRef.current = null;
    activePointerIdRef.current = null;

    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignorar
    }

    const next = [...strokesRef.current, finished];
    strokesRef.current = next;
    setStrokes(next);
    redrawCanvas(next, null);
  };

  const handleUndoStroke = useCallback(() => {
    if (strokesRef.current.length === 0 || disabled || isRecognizing) return;
    soundEngine.playHover();
    const next = strokesRef.current.slice(0, -1);
    strokesRef.current = next;
    setStrokes(next);
    redrawCanvas(next, null);
  }, [disabled, isRecognizing, redrawCanvas]);

  const handleClearDrawing = useCallback(() => {
    if (strokesRef.current.length === 0 || disabled || isRecognizing) return;
    soundEngine.playCancel();
    clearCanvas();
  }, [clearCanvas, disabled, isRecognizing]);

  const handleConfirmOk = useCallback(async () => {
    if (disabled || isRecognizing) return;
    if (strokesRef.current.length > 0) {
      const capturedStrokes = strokesRef.current.map((s) => [...s]);
      const ver = resetVersionRef.current;
      setIsRecognizing(true);
      try {
        const recognized = await recognizeAutoWordAsync(
          capturedStrokes,
          PAD_W,
          PAD_H,
          targetScript,
          { existingPrefix, expectedAnswers },
        );
        if (resetVersionRef.current === ver && recognized) {
          clearCanvas();
          onConfirmText(recognized);
        }
      } finally {
        setIsRecognizing(false);
      }
      return;
    }
    if (hasAnswerText) {
      onSubmitAnswer();
    }
  }, [
    clearCanvas,
    disabled,
    existingPrefix,
    expectedAnswers,
    hasAnswerText,
    isRecognizing,
    onConfirmText,
    onSubmitAnswer,
    targetScript,
  ]);

  const executeTabletAction = useCallback(
    (action: TabletActionId) => {
      if (disabled || isRecognizing) return;
      switch (action) {
        case 'confirmOk':
          void handleConfirmOk();
          break;
        case 'undoStroke':
          handleUndoStroke();
          break;
        case 'clearCanvas':
          handleClearDrawing();
          break;
        case 'backspaceChar':
          if (hasAnswerText) {
            soundEngine.playCancel();
            onBackspaceChar();
          }
          break;
        case 'clearAll':
          if (strokesRef.current.length > 0 || hasAnswerText) {
            soundEngine.playCancel();
            clearCanvas();
            onClearAnswer();
          }
          break;
        case 'skip':
          onSkip();
          break;
      }
    },
    [
      clearCanvas,
      disabled,
      handleClearDrawing,
      handleConfirmOk,
      handleUndoStroke,
      hasAnswerText,
      isRecognizing,
      onBackspaceChar,
      onClearAnswer,
      onSkip,
    ],
  );

  useEffect(() => {
    if (disabled) return;

    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target) || e.isComposing) return;
      const token = normalizeKeyboardToken(e);
      if (!token) return;
      const action = findTabletActionByToken(tabletBindings, token);
      if (!action) return;

      if (
        e.repeat &&
        (action === 'confirmOk' ||
          action === 'clearCanvas' ||
          action === 'clearAll' ||
          action === 'skip')
      ) {
        e.preventDefault();
        return;
      }

      e.preventDefault();
      e.stopImmediatePropagation();
      executeTabletAction(action);
    };

    const onPointerDownGlobal = (e: PointerEvent) => {
      if (isEditable(e.target)) return;
      const token = extractPointerButtonToken(e);
      if (!token) return;
      const action = findTabletActionByToken(tabletBindings, token);
      if (!action) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      suppressContextUntilRef.current = performance.now() + 300;
      executeTabletAction(action);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (
        performance.now() < suppressContextUntilRef.current ||
        hasPointerButtonBound(tabletBindings, 'Btn:2')
      ) {
        e.preventDefault();
      }
    };

    const onAuxClick = (e: MouseEvent) => {
      if (
        performance.now() < suppressContextUntilRef.current ||
        e.button === 3 ||
        e.button === 4 ||
        (e.button === 1 && hasPointerButtonBound(tabletBindings, 'Btn:1'))
      ) {
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isEditable(e.target) || e.isComposing) return;
      const token = normalizeKeyboardToken(e);
      if (token && findTabletActionByToken(tabletBindings, token)) {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointerDownGlobal, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('auxclick', onAuxClick, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', onPointerDownGlobal, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('auxclick', onAuxClick, true);
    };
  }, [disabled, executeTabletAction, tabletBindings]);

  const skipShortcut = formatActionShortcutHint(tabletBindings, 'skip');
  const okShortcut = formatActionShortcutHint(tabletBindings, 'confirmOk');
  const undoShortcut = formatActionShortcutHint(tabletBindings, 'undoStroke');
  const clearShortcut = formatActionShortcutHint(tabletBindings, 'clearCanvas');

  return (
    <div className="kotobako-tablet-minimal">
      <div className="kotobako-tablet-left-col">
        <button
          type="button"
          className="kotobako-ink-btn is-skip is-compact"
          disabled={disabled}
          onClick={onSkip}
          aria-label="Saltar tarjeta"
          title={skipShortcut ? `Saltar tarjeta (${skipShortcut})` : 'Saltar tarjeta'}
        >
          →
        </button>
      </div>

      <div className="kotobako-pad-column">
        <div className={`kotobako-pad-wrap ${disabled ? 'is-disabled' : ''}`}>
          <svg
            className="kotobako-pad-frame-svg"
            viewBox="0 0 360 120"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <rect
              x="1.5"
              y="1.5"
              width="357"
              height="117"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d="M 1.5 11.5 H 11.5 V 1.5 M 358.5 11.5 H 348.5 V 1.5 M 1.5 108.5 H 11.5 V 118.5 M 358.5 108.5 H 348.5 V 118.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <canvas
            ref={canvasRef}
            width={PAD_W}
            height={PAD_H}
            className="kotobako-pad-canvas"
            aria-label="Lienzo de tableta gráfica para escribir en japonés"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            onContextMenu={(e) => e.preventDefault()}
          />
          {strokes.length === 0 ? (
            <span className="kotobako-pad-hint" aria-hidden="true">
              {bankReady ? placeholder : 'Preparando lienzo...'}
            </span>
          ) : null}
        </div>
      </div>

      <div className="kotobako-tablet-right-col">
        <button
          type="button"
          className="kotobako-ink-btn is-accent is-ok"
          disabled={disabled || isRecognizing || (strokes.length === 0 && !hasAnswerText)}
          title={
            okShortcut
              ? `Detectar trazo y enviar al recuadro (${okShortcut})`
              : 'Detectar trazo y enviar al recuadro'
          }
          onClick={() => {
            void handleConfirmOk();
          }}
        >
          {isRecognizing ? '…' : 'OK'}
        </button>

        <div className="kotobako-tablet-canvas-tools">
          <button
            type="button"
            className="kotobako-ink-btn is-mini"
            disabled={disabled || isRecognizing || strokes.length === 0}
            title={
              undoShortcut
                ? `Deshacer último trazo (${undoShortcut})`
                : 'Deshacer último trazo'
            }
            aria-label="Deshacer último trazo"
            onClick={handleUndoStroke}
          >
            ↶
          </button>
          <button
            type="button"
            className="kotobako-ink-btn is-mini"
            disabled={disabled || isRecognizing || strokes.length === 0}
            title={
              clearShortcut
                ? `Borrar dibujo del lienzo (${clearShortcut})`
                : 'Borrar dibujo del lienzo'
            }
            aria-label="Borrar dibujo del lienzo"
            onClick={handleClearDrawing}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
};
