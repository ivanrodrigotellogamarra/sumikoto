import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../core/audio';
import {
  ensureAutoHandwritingBanks,
  ensureKanjiBankWithExtras,
  recognizeJapaneseSequenceAsync,
  recognizeSingleKanjiAsync,
  type HandwritingStroke,
  type SequenceRecognitionResult,
  type SingleKanjiRecognitionResult,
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
import type { KanjiPracticeMode, TabletActionBindings, TabletActionId } from '../types/app';

const SINGLE_SIZE = 480;
const WORD_PAD_W = 960;
const WORD_PAD_H = 280;
const SENTENCE_PAD_W = 1080;
const SENTENCE_PAD_H = 260;

interface KanjiDrawCanvasProps {
  mode?: KanjiPracticeMode;
  expectedKanji: string;
  expectedSequence?: string;
  committedPrefix?: string;
  expectedKana?: string;
  targetScript?: 'hiragana' | 'katakana';
  extraKanjiChars?: string[];
  disabled: boolean;
  resetKey: string;
  isPixel: boolean;
  tabletUsePressure: boolean;
  tabletPressureSensitivity: number;
  tabletStrokeWidth: number;
  tabletSmoothing: number;
  tabletBindings: TabletActionBindings;
  onRecognized: (res: SingleKanjiRecognitionResult) => void;
  onSequenceRecognized?: (res: SequenceRecognitionResult) => void;
  canUndoCommitted?: boolean;
  onUndoCommitted?: () => void;
  onClearCommitted?: () => void;
  onSkip: () => void;
  statusHint?: string;
}

export const KanjiDrawCanvas: React.FC<KanjiDrawCanvasProps> = ({
  mode = 'single',
  expectedKanji,
  expectedSequence,
  committedPrefix,
  expectedKana,
  targetScript = 'hiragana',
  extraKanjiChars,
  disabled,
  resetKey,
  isPixel,
  tabletUsePressure,
  tabletPressureSensitivity,
  tabletStrokeWidth,
  tabletSmoothing,
  tabletBindings,
  onRecognized,
  onSequenceRecognized,
  canUndoCommitted = false,
  onUndoCommitted,
  onClearCommitted,
  onSkip,
  statusHint,
}) => {
  const isWide = mode !== 'single';
  const canvasW = mode === 'sentence' ? SENTENCE_PAD_W : mode === 'word' ? WORD_PAD_W : SINGLE_SIZE;
  const canvasH = mode === 'sentence' ? SENTENCE_PAD_H : mode === 'word' ? WORD_PAD_H : SINGLE_SIZE;

  const [strokeCount, setStrokeCount] = useState(0);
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

      ctx.clearRect(0, 0, canvasW, canvasH);

      // Guías de práctica: cuadrícula clásica 漢字マス o lienzo panorámico
      ctx.save();
      const guideMain = isPixel ? 'rgba(77, 49, 27, 0.28)' : 'rgba(28, 32, 36, 0.22)';
      const guideSub = isPixel ? 'rgba(77, 49, 27, 0.14)' : 'rgba(28, 32, 36, 0.10)';

      if (isWide) {
        ctx.strokeStyle = guideMain;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(18, canvasH / 2);
        ctx.lineTo(canvasW - 18, canvasH / 2);
        ctx.stroke();

        ctx.strokeStyle = guideSub;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([5, 9]);
        const cols = mode === 'sentence' ? 6 : 4;
        ctx.beginPath();
        for (let c = 1; c < cols; c += 1) {
          const x = (canvasW * c) / cols;
          ctx.moveTo(x, 16);
          ctx.lineTo(x, canvasH - 16);
        }
        ctx.stroke();
      } else {
        ctx.strokeStyle = guideMain;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(canvasW / 2, 18);
        ctx.lineTo(canvasW / 2, canvasH - 18);
        ctx.moveTo(18, canvasH / 2);
        ctx.lineTo(canvasW - 18, canvasH / 2);
        ctx.stroke();

        ctx.strokeStyle = guideSub;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 10]);
        ctx.beginPath();
        ctx.moveTo(18, 18);
        ctx.lineTo(canvasW - 18, canvasH - 18);
        ctx.moveTo(canvasW - 18, 18);
        ctx.lineTo(18, canvasH - 18);
        ctx.stroke();
      }
      ctx.restore();

      const inkColor = isPixel ? '#241308' : '#171b20';
      const widthMult = isWide ? 1.12 : 1.45;
      const drawStroke = (pts: HandwritingStroke) => {
        if (pts.length === 0) return;
        ctx.fillStyle = inkColor;
        ctx.strokeStyle = inkColor;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const baseWidth = Math.max(1.2, tabletStrokeWidth * widthMult);
        if (pts.length === 1) {
          const p = pts[0];
          const effP = applyTabletPressure(
            p.pressure ?? 0.5,
            tabletPressureSensitivity,
            tabletUsePressure,
          );
          const lineW = computeTabletLineWidth(effP, baseWidth, tabletUsePressure);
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
          ctx.lineWidth = computeTabletLineWidth(effP, baseWidth, tabletUsePressure);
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
    [canvasH, canvasW, isPixel, isWide, mode, tabletPressureSensitivity, tabletStrokeWidth, tabletUsePressure],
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
    setStrokeCount(0);
    redrawCanvas([], null);
  }, [redrawCanvas]);

  useEffect(() => {
    clearCanvas();
  }, [clearCanvas, resetKey]);

  useEffect(() => {
    let cancelled = false;
    setBankReady(false);
    const prepare = isWide
      ? Promise.all([
          ensureAutoHandwritingBanks(targetScript),
          ensureKanjiBankWithExtras(extraKanjiChars ?? []),
        ])
      : ensureKanjiBankWithExtras(extraKanjiChars ?? []);
    prepare
      .then(() => {
        if (!cancelled) setBankReady(true);
      })
      .catch(() => {
        if (!cancelled) setBankReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [extraKanjiChars, isWide, targetScript]);

  const toCanvasPoint = (
    e: React.PointerEvent<HTMLCanvasElement>,
    prev?: StrokePoint,
  ): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvasW / Math.max(1, rect.width);
    const scaleY = canvasH / Math.max(1, rect.height);
    const x = Math.max(0, Math.min(canvasW, (e.clientX - rect.left) * scaleX));
    const y = Math.max(0, Math.min(canvasH, (e.clientY - rect.top) * scaleY));

    let pressure = 0.5;
    if (e.pointerType === 'pen' && typeof e.pressure === 'number' && e.pressure > 0) {
      pressure = Math.max(0.08, Math.min(1, e.pressure));
    } else if (prev) {
      const dist = Math.hypot(x - prev.x, y - prev.y);
      pressure = Math.max(0.28, Math.min(0.76, 0.74 - dist * 0.012));
    }
    const baseMs = drawingStartMsRef.current ?? performance.now();
    const t = Math.max(0, Math.round(performance.now() - baseMs));
    return { x, y, pressure, t };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || isRecognizing) return;
    if (extractPointerButtonToken(e) !== null || e.button !== 0) return;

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
      const scaleX = canvasW / Math.max(1, rect.width);
      const scaleY = canvasH / Math.max(1, rect.height);
      const baseMs = drawingStartMsRef.current ?? performance.now();
      for (const ce of coalesced) {
        const prev = stroke[stroke.length - 1];
        const rawX = Math.max(0, Math.min(canvasW, (ce.clientX - rect.left) * scaleX));
        const rawY = Math.max(0, Math.min(canvasH, (ce.clientY - rect.top) * scaleY));
        const x = prev ? prev.x + (rawX - prev.x) * alpha : rawX;
        const y = prev ? prev.y + (rawY - prev.y) * alpha : rawY;
        if (prev && Math.hypot(x - prev.x, y - prev.y) < 0.4) continue;
        const pressure =
          ce.pointerType === 'pen' && typeof ce.pressure === 'number' && ce.pressure > 0
            ? Math.max(0.05, Math.min(1, ce.pressure))
            : prev
              ? Math.max(0.28, Math.min(0.76, 0.74 - Math.hypot(x - prev.x, y - prev.y) * 0.012))
              : 0.5;
        const t = Math.max(0, Math.round(performance.now() - baseMs));
        stroke.push({ x, y, pressure, t });
      }
    } else {
      const prev = stroke[stroke.length - 1];
      const rawPt = toCanvasPoint(e, prev);
      const x = prev ? prev.x + (rawPt.x - prev.x) * alpha : rawPt.x;
      const y = prev ? prev.y + (rawPt.y - prev.y) * alpha : rawPt.y;
      if (!prev || Math.hypot(x - prev.x, y - prev.y) >= 0.4) {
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
    if (!prev || Math.hypot(finalPt.x - prev.x, finalPt.y - prev.y) >= 0.3) {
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
    setStrokeCount(next.length);
    redrawCanvas(next, null);
  };

  const handleUndoStroke = useCallback(() => {
    if (strokesRef.current.length === 0 || disabled || isRecognizing) return;
    soundEngine.playHover();
    const next = strokesRef.current.slice(0, -1);
    strokesRef.current = next;
    setStrokeCount(next.length);
    redrawCanvas(next, null);
  }, [disabled, isRecognizing, redrawCanvas]);

  const handleClearDrawing = useCallback(() => {
    if (strokesRef.current.length === 0 || disabled || isRecognizing) return;
    soundEngine.playCancel();
    clearCanvas();
  }, [clearCanvas, disabled, isRecognizing]);

  const handleCheckDrawing = useCallback(async () => {
    if (disabled || isRecognizing || strokesRef.current.length === 0) return;
    const captured = strokesRef.current.map((s) => [...s]);
    const ver = resetVersionRef.current;
    setIsRecognizing(true);
    try {
      if (isWide) {
        const result = await recognizeJapaneseSequenceAsync(captured, canvasW, canvasH, {
          expectedFull: expectedSequence ?? '',
          committedPrefix,
          expectedKana,
          targetScript,
          extraKanjiChars,
        });
        if (resetVersionRef.current === ver) {
          clearCanvas();
          onSequenceRecognized?.(result);
        }
      } else {
        const result = await recognizeSingleKanjiAsync(
          captured,
          canvasW,
          canvasH,
          expectedKanji,
          extraKanjiChars,
        );
        if (resetVersionRef.current === ver) {
          clearCanvas();
          onRecognized(result);
        }
      }
    } finally {
      setIsRecognizing(false);
    }
  }, [
    canvasH,
    canvasW,
    clearCanvas,
    committedPrefix,
    disabled,
    expectedKana,
    expectedKanji,
    expectedSequence,
    extraKanjiChars,
    isRecognizing,
    isWide,
    onRecognized,
    onSequenceRecognized,
    targetScript,
  ]);

  const executeTabletAction = useCallback(
    (action: TabletActionId) => {
      if (disabled || isRecognizing) return;
      switch (action) {
        case 'confirmOk':
          void handleCheckDrawing();
          break;
        case 'undoStroke':
          handleUndoStroke();
          break;
        case 'clearCanvas':
          handleClearDrawing();
          break;
        case 'backspaceChar':
          if (isWide && canUndoCommitted) {
            onUndoCommitted?.();
          }
          break;
        case 'clearAll':
          if (strokesRef.current.length > 0) {
            handleClearDrawing();
          }
          if (isWide && canUndoCommitted) {
            onClearCommitted?.();
          }
          break;
        case 'skip':
          onSkip();
          break;
        default:
          break;
      }
    },
    [
      canUndoCommitted,
      disabled,
      handleCheckDrawing,
      handleClearDrawing,
      handleUndoStroke,
      isRecognizing,
      isWide,
      onClearCommitted,
      onSkip,
      onUndoCommitted,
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
      if (action === 'backspaceChar' && !isWide) return;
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
      if (!action || (action === 'backspaceChar' && !isWide)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      suppressContextUntilRef.current = performance.now() + 300;
      executeTabletAction(action);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (
        performance.now() < suppressContextUntilRef.current ||
        hasPointerButtonBound(tabletBindings, 'MouseRight')
      ) {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDownGlobal, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDownGlobal, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, [disabled, executeTabletAction, isWide, tabletBindings]);

  const okHint = formatActionShortcutHint(tabletBindings, 'confirmOk');
  const undoHint = formatActionShortcutHint(tabletBindings, 'undoStroke');
  const clearHint = formatActionShortcutHint(tabletBindings, 'clearCanvas');
  const placeholderText =
    mode === 'sentence'
      ? 'Traza la oración completa o un tramo aquí'
      : mode === 'word'
        ? 'Traza la palabra completa aquí (kanji + kana)'
        : 'Traza el kanji aquí';
  const frameModeClass =
    mode === 'word' ? 'is-wide-word' : mode === 'sentence' ? 'is-wide-sentence' : '';

  return (
    <div className={`kanji-draw-pad ${isWide ? 'is-wide' : ''}`}>
      <div className={`kanji-canvas-frame ${frameModeClass} ${disabled ? 'is-disabled' : ''}`}>
        <canvas
          ref={canvasRef}
          width={canvasW}
          height={canvasH}
          className="kanji-canvas"
          aria-label={
            mode === 'sentence'
              ? 'Lienzo de trazo de oración completa'
              : mode === 'word'
                ? 'Lienzo de trazo de palabra completa'
                : 'Lienzo de trazo de kanji'
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onContextMenu={(e) => e.preventDefault()}
        />
        {strokeCount === 0 && !isRecognizing ? (
          <div className="kanji-canvas-placeholder" aria-hidden="true">
            <span>{bankReady ? placeholderText : 'Preparando trazos...'}</span>
          </div>
        ) : null}
        {isRecognizing ? (
          <div className="kanji-canvas-overlay" aria-live="polite">
            <span>Reconociendo...</span>
          </div>
        ) : null}
      </div>

      <div className="kanji-canvas-actions">
        <button
          type="button"
          className="kotobako-ink-btn is-mini"
          disabled={disabled || isRecognizing || strokeCount === 0}
          title={undoHint ? `Deshacer último trazo (${undoHint})` : 'Deshacer último trazo'}
          onClick={handleUndoStroke}
        >
          Deshacer
        </button>
        <button
          type="button"
          className="kotobako-ink-btn is-mini"
          disabled={disabled || isRecognizing || strokeCount === 0}
          title={clearHint ? `Borrar lienzo (${clearHint})` : 'Borrar lienzo'}
          onClick={handleClearDrawing}
        >
          Borrar
        </button>
        {isWide && canUndoCommitted ? (
          <button
            type="button"
            className="kotobako-ink-btn is-mini"
            disabled={disabled || isRecognizing}
            title="Deshacer último tramo confirmado"
            onClick={onUndoCommitted}
          >
            ↶ Tramo
          </button>
        ) : null}
        <button
          type="button"
          className="kotobako-ink-btn is-primary-ink"
          disabled={disabled || isRecognizing || strokeCount === 0}
          title={okHint ? `Comprobar trazo (${okHint})` : 'Comprobar trazo'}
          onClick={() => void handleCheckDrawing()}
        >
          {isRecognizing ? 'Leyendo...' : 'Comprobar (OK)'}
        </button>
        <button
          type="button"
          className="kotobako-ink-btn is-skip"
          disabled={disabled || isRecognizing}
          title={
            mode === 'sentence' ? 'Saltar y ver oración' : 'Saltar palabra y ver kanjis'
          }
          aria-label="Saltar"
          onClick={onSkip}
        >
          →
        </button>
      </div>

      {statusHint ? <span className="kanji-pad-hint">{statusHint}</span> : null}
    </div>
  );
};
