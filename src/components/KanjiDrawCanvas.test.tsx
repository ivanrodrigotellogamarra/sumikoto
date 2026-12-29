import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import { DEFAULT_OPTIONS } from '../core/storage';
import {
  recognizeSingleKanjiAsync,
  type SingleKanjiRecognitionResult,
} from '../core/handwritingRecognizer';
import { KanjiDrawCanvas } from './KanjiDrawCanvas';

vi.mock('../core/handwritingRecognizer', () => ({
  ensureKanjiBankWithExtras: vi.fn(async () => {}),
  recognizeSingleKanjiAsync: vi.fn(async () => ({
    detected: '水',
    candidates: ['水'],
    matched: true,
  })),
}));

const MOCK_CTX = {
  clearRect: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  fill: vi.fn(),
  arc: vi.fn(),
  setLineDash: vi.fn(),
  lineCap: 'round',
  lineJoin: 'round',
  lineWidth: 1,
  strokeStyle: '',
  fillStyle: '',
};

beforeEach(() => {
  vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
  vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
  vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    MOCK_CTX as unknown as CanvasRenderingContext2D,
  );
  vi.mocked(recognizeSingleKanjiAsync).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function stubCanvasGeometry(canvas: HTMLCanvasElement) {
  canvas.setPointerCapture = vi.fn();
  canvas.releasePointerCapture = vi.fn();
  canvas.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 480,
      height: 480,
      right: 480,
      bottom: 480,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('KanjiDrawCanvas', () => {
  it('starts with draw actions disabled, shows statusHint, and triggers onSkip', () => {
    const onSkip = vi.fn();
    render(
      <KanjiDrawCanvas
        expectedKanji="水"
        disabled={false}
        resetKey="k1"
        isPixel={false}
        tabletUsePressure={false}
        tabletPressureSensitivity={5}
        tabletStrokeWidth={5}
        tabletSmoothing={0}
        tabletBindings={DEFAULT_OPTIONS.tabletBindings}
        onRecognized={vi.fn()}
        onSkip={onSkip}
        statusHint="4 trazos · agua"
      />,
    );

    expect(screen.getByText('4 trazos · agua')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Borrar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Comprobar (OK)' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Saltar' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('enables controls after drawing, recognizes kanji, and clears strokes', async () => {
    const onRecognized = vi.fn<(res: SingleKanjiRecognitionResult) => void>();
    render(
      <KanjiDrawCanvas
        expectedKanji="水"
        disabled={false}
        resetKey="k2"
        isPixel={false}
        tabletUsePressure={false}
        tabletPressureSensitivity={5}
        tabletStrokeWidth={5}
        tabletSmoothing={0}
        tabletBindings={DEFAULT_OPTIONS.tabletBindings}
        onRecognized={onRecognized}
        onSkip={vi.fn()}
      />,
    );

    const canvas = screen.getByLabelText('Lienzo de trazo de kanji') as HTMLCanvasElement;
    stubCanvasGeometry(canvas);

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 80, clientY: 80 });
    fireEvent.pointerMove(canvas, { pointerId: 1, button: 0, clientX: 200, clientY: 220 });
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 200, clientY: 220 });

    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Borrar' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Comprobar (OK)' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Comprobar (OK)' }));
    await waitFor(() => {
      expect(recognizeSingleKanjiAsync).toHaveBeenCalledTimes(1);
      expect(onRecognized).toHaveBeenCalledWith({
        detected: '水',
        candidates: ['水'],
        matched: true,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Borrar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Comprobar (OK)' })).toBeDisabled();
  });
});
