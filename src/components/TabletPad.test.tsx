import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import { recognizeAutoWordAsync } from '../core/handwritingRecognizer';
import { DEFAULT_OPTIONS } from '../core/storage';
import { TabletPad } from './TabletPad';

vi.mock('../core/handwritingRecognizer', () => ({
  ensureAutoHandwritingBanks: vi.fn(async () => {}),
  recognizeAutoWordAsync: vi.fn(async () => 'みず'),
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
  vi.mocked(recognizeAutoWordAsync).mockClear();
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
      width: 960,
      height: 320,
      right: 960,
      bottom: 320,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('TabletPad', () => {
  it('disables OK/undo/clear when empty and submits existing answer text when hasAnswerText is true', () => {
    const onSubmitAnswer = vi.fn();
    const { rerender } = render(
      <TabletPad
        targetScript="hiragana"
        hasAnswerText={false}
        disabled={false}
        tabletUsePressure={false}
        tabletPressureSensitivity={5}
        tabletStrokeWidth={5}
        tabletSmoothing={0}
        tabletBindings={DEFAULT_OPTIONS.tabletBindings}
        onConfirmText={vi.fn()}
        onSubmitAnswer={onSubmitAnswer}
        onBackspaceChar={vi.fn()}
        onClearAnswer={vi.fn()}
        onSkip={vi.fn()}
        resetKey="t1"
      />,
    );

    expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Deshacer último trazo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Borrar dibujo del lienzo' })).toBeDisabled();

    rerender(
      <TabletPad
        targetScript="hiragana"
        hasAnswerText={true}
        disabled={false}
        tabletUsePressure={false}
        tabletPressureSensitivity={5}
        tabletStrokeWidth={5}
        tabletSmoothing={0}
        tabletBindings={DEFAULT_OPTIONS.tabletBindings}
        onConfirmText={vi.fn()}
        onSubmitAnswer={onSubmitAnswer}
        onBackspaceChar={vi.fn()}
        onClearAnswer={vi.fn()}
        onSkip={vi.fn()}
        resetKey="t1"
      />,
    );

    const okBtn = screen.getByRole('button', { name: 'OK' });
    expect(okBtn).toBeEnabled();
    fireEvent.click(okBtn);
    expect(onSubmitAnswer).toHaveBeenCalledTimes(1);
    expect(recognizeAutoWordAsync).not.toHaveBeenCalled();
  });

  it('recognizes drawn strokes on OK and clears canvas on reset button', async () => {
    const onConfirmText = vi.fn();
    render(
      <TabletPad
        targetScript="hiragana"
        hasAnswerText={false}
        disabled={false}
        tabletUsePressure={false}
        tabletPressureSensitivity={5}
        tabletStrokeWidth={5}
        tabletSmoothing={0}
        tabletBindings={DEFAULT_OPTIONS.tabletBindings}
        onConfirmText={onConfirmText}
        onSubmitAnswer={vi.fn()}
        onBackspaceChar={vi.fn()}
        onClearAnswer={vi.fn()}
        onSkip={vi.fn()}
        resetKey="t2"
      />,
    );

    const canvas = screen.getByLabelText(
      'Lienzo de tableta gráfica para escribir en japonés',
    ) as HTMLCanvasElement;
    stubCanvasGeometry(canvas);

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(canvas, { pointerId: 1, button: 0, clientX: 220, clientY: 150 });
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 220, clientY: 150 });

    expect(screen.getByRole('button', { name: 'Deshacer último trazo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Borrar dibujo del lienzo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'OK' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(recognizeAutoWordAsync).toHaveBeenCalledTimes(1);
      expect(onConfirmText).toHaveBeenCalledWith('みず');
    });

    // Draw again and clear
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 120, clientY: 90 });
    fireEvent.pointerUp(canvas, { pointerId: 2, button: 0, clientX: 180, clientY: 160 });
    expect(screen.getByRole('button', { name: 'Borrar dibujo del lienzo' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Borrar dibujo del lienzo' }));
    expect(screen.getByRole('button', { name: 'Deshacer último trazo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Borrar dibujo del lienzo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled();
  });
});
