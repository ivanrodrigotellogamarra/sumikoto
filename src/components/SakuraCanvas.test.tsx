import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SakuraCanvas } from './SakuraCanvas';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SakuraCanvas', () => {
  it('renders an aria-hidden canvas, runs animation frames, and cleans up on unmount', () => {
    const ctxMock = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      fill: vi.fn(),
      globalAlpha: 1,
      fillStyle: '',
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctxMock as unknown as CanvasRenderingContext2D,
    );

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
        unobserve = vi.fn();
        disconnect = disconnect;
      },
    );

    const { container, unmount } = render(<SakuraCanvas intensity="soft" targetFps={60} />);
    const canvas = container.querySelector('canvas');
    expect(canvas).toBeInTheDocument();
    expect(canvas).toHaveClass('sakura-canvas');
    expect(canvas).toHaveAttribute('aria-hidden', 'true');
    expect(observe).toHaveBeenCalledWith(canvas);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Execute one animation frame well past the frame interval
    rafSpy.mock.calls[0][0](performance.now() + 100);
    expect(ctxMock.clearRect).toHaveBeenCalled();
    expect(ctxMock.fill).toHaveBeenCalledTimes(12);

    unmount();
    expect(cancelSpy).toHaveBeenCalledWith(42);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
