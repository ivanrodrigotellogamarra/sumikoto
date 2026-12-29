import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import {
  applyTabletPressure,
  computeTabletLineWidth,
  extractPointerButtonToken,
  getSmoothingAlpha,
  normalizeKeyboardToken,
} from '../../core/tabletControls';
import type {
  AppOptions,
  KeyBindings,
  TabletActionBindings,
  TabletActionId,
} from '../../types/app';
import {
  CASCADE_SHEET_MS,
  CHAPTERS,
  SINGLE_FLIP_MS,
  TEST_PAD_H,
  TEST_PAD_W,
  type ChapterId,
  type CurlSheetItem,
  type PageCascadeState,
  type TestStrokePt,
} from './optionsChapters';

export interface UseOptionsBookParams {
  options: AppOptions;
  initialChapter?: ChapterId;
  onChange: (next: AppOptions) => void;
  onClose: () => void;
}

export function useOptionsBook({
  options,
  initialChapter,
  onChange,
  onClose,
}: UseOptionsBookParams) {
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

  const chapterIndexRef = useRef(chapterIndex);
  const cascadeRef = useRef<PageCascadeState | null>(cascade);
  const flipTimersRef = useRef<number[]>([]);
  const flipSeqRef = useRef(0);
  const suppressContextUntilRef = useRef(0);
  const suppressKeyupUntilRef = useRef(0);

  const testCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const testStrokesRef = useRef<TestStrokePt[][]>([]);
  const testLiveStrokeRef = useRef<TestStrokePt[] | null>(null);
  const testPointerIdRef = useRef<number | null>(null);

  useEffect(() => {
    chapterIndexRef.current = chapterIndex;
  }, [chapterIndex]);

  useEffect(() => {
    cascadeRef.current = cascade;
  }, [cascade]);

  const clearFlipTimers = useCallback(() => {
    for (const tid of flipTimersRef.current) {
      window.clearTimeout(tid);
    }
    flipTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearFlipTimers();
    };
  }, [clearFlipTimers]);

  const goToChapter = useCallback(
    (idx: number) => {
      const activeCascade = cascadeRef.current;
      const effectiveIndex = activeCascade ? activeCascade.toIndex : chapterIndexRef.current;
      if (idx === effectiveIndex || idx < 0 || idx >= CHAPTERS.length) return;
      clearFlipTimers();
      if (activeCascade) {
        chapterIndexRef.current = effectiveIndex;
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
      const nextCascade: PageCascadeState = {
        fromIndex: effectiveIndex,
        toIndex: idx,
        direction,
        sheets,
        key: flipSeqRef.current,
      };
      cascadeRef.current = nextCascade;
      setCascade(nextCascade);

      const totalMs = (stepCount - 1) * staggerMs + durationMs + 16;
      const doneTimer = window.setTimeout(() => {
        chapterIndexRef.current = idx;
        cascadeRef.current = null;
        setChapterIndex(idx);
        setCascade(null);
        flipTimersRef.current = [];
      }, totalMs);
      flipTimersRef.current.push(doneTimer);
    },
    [clearFlipTimers],
  );

  const update = useCallback(
    <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => {
      onChange({ ...options, [key]: value });
    },
    [onChange, options],
  );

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
          const w = computeTabletLineWidth(
            effP,
            options.tabletStrokeWidth,
            options.tabletUsePressure,
          );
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

  const clearTestCanvas = useCallback(() => {
    testStrokesRef.current = [];
    testLiveStrokeRef.current = null;
    testPointerIdRef.current = null;
    setHasTestInk(false);
    setLastTestPressure(null);
    redrawTestCanvas([], null);
  }, [redrawTestCanvas]);

  const handleTestPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, decorative: boolean) => {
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
      const x = Math.max(
        0,
        Math.min(TEST_PAD_W, ((e.clientX - rect.left) * TEST_PAD_W) / Math.max(1, rect.width)),
      );
      const y = Math.max(
        0,
        Math.min(TEST_PAD_H, ((e.clientY - rect.top) * TEST_PAD_H) / Math.max(1, rect.height)),
      );
      const pressure =
        e.pointerType === 'pen' && e.pressure > 0 ? Math.max(0.04, Math.min(1, e.pressure)) : 0.5;
      testPointerIdRef.current = e.pointerId;
      testLiveStrokeRef.current = [{ x, y, pressure }];
      setLastTestPressure(pressure);
      setHasTestInk(true);
      redrawTestCanvas(testStrokesRef.current, testLiveStrokeRef.current);
    },
    [redrawTestCanvas],
  );

  const handleTestPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, decorative: boolean) => {
      if (decorative || testPointerIdRef.current !== e.pointerId || !testLiveStrokeRef.current)
        return;
      const canvas = testCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const stroke = testLiveStrokeRef.current;
      const prev = stroke[stroke.length - 1];
      const rawX = Math.max(
        0,
        Math.min(TEST_PAD_W, ((e.clientX - rect.left) * TEST_PAD_W) / Math.max(1, rect.width)),
      );
      const rawY = Math.max(
        0,
        Math.min(TEST_PAD_H, ((e.clientY - rect.top) * TEST_PAD_H) / Math.max(1, rect.height)),
      );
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
    },
    [options.tabletSmoothing, redrawTestCanvas],
  );

  const handleTestPointerEnd = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, decorative: boolean, releaseCapture: boolean) => {
      if (decorative || testPointerIdRef.current !== e.pointerId || !testLiveStrokeRef.current)
        return;
      const finished = testLiveStrokeRef.current;
      testLiveStrokeRef.current = null;
      testPointerIdRef.current = null;
      if (releaseCapture) {
        try {
          testCanvasRef.current?.releasePointerCapture(e.pointerId);
        } catch {
          // Ignorar
        }
      }
      testStrokesRef.current = [...testStrokesRef.current, finished];
      redrawTestCanvas(testStrokesRef.current, null);
    },
    [redrawTestCanvas],
  );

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
      if (
        capturingTabletSlot ||
        capturingKey ||
        performance.now() < suppressKeyupUntilRef.current
      ) {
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
    goToChapter,
    onChange,
    onClose,
    options,
  ]);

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

  return {
    chapterIndex,
    controlsSubTab,
    setControlsSubTab,
    capturingKey,
    setCapturingKey,
    capturingTabletSlot,
    setCapturingTabletSlot,
    cascade,
    hasTestInk,
    lastTestPressure,
    testCanvasRef,
    baseLeftIdx,
    baseRightIdx,
    activeTabIdx,
    goToChapter,
    update,
    assignTabletBinding,
    clearTabletBinding,
    redrawTestCanvas,
    clearTestCanvas,
    handleTestPointerDown,
    handleTestPointerMove,
    handleTestPointerEnd,
  };
}
