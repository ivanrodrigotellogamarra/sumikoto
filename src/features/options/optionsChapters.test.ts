import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS } from '../../core/storage';
import type { AppOptions } from '../../types/app';
import { formatKeyName } from './optionsChapters';
import { useOptionsBook } from './useOptionsBook';

describe('formatKeyName', () => {
  it('formats arrows, Enter, Escape, Space, single letters, and passthrough codes', () => {
    expect(formatKeyName('ArrowUp')).toBe('↑ Flecha arriba');
    expect(formatKeyName('ArrowDown')).toBe('↓ Flecha abajo');
    expect(formatKeyName('ArrowLeft')).toBe('← Flecha izq.');
    expect(formatKeyName('ArrowRight')).toBe('→ Flecha der.');
    expect(formatKeyName('Enter')).toBe('Enter');
    expect(formatKeyName('Escape')).toBe('Esc');
    expect(formatKeyName(' ')).toBe('Espacio');
    expect(formatKeyName('a')).toBe('A');
    expect(formatKeyName('PageDown')).toBe('PageDown');
  });
});

describe('useOptionsBook', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(soundEngine, 'playPageTurn').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('initializes from initialChapter and settles goToChapter cascade', () => {
    const { result } = renderHook(() =>
      useOptionsBook({
        options: { ...DEFAULT_OPTIONS },
        initialChapter: 'difficulty',
        onChange: vi.fn(),
        onClose: vi.fn(),
      }),
    );

    expect(result.current.chapterIndex).toBe(2);

    act(() => {
      result.current.goToChapter(4);
    });
    expect(result.current.cascade?.fromIndex).toBe(2);
    expect(result.current.cascade?.toIndex).toBe(4);
    expect(result.current.cascade?.direction).toBe('forward');
    expect(soundEngine.playPageTurn).toHaveBeenCalled();

    act(() => {
      vi.runAllTimers();
    });
    expect(result.current.cascade).toBeNull();
    expect(result.current.chapterIndex).toBe(4);
  });

  it('handles Escape to close and ArrowRight/ArrowLeft to navigate chapters', () => {
    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useOptionsBook({
        options: { ...DEFAULT_OPTIONS },
        initialChapter: 'controls',
        onChange: vi.fn(),
        onClose,
      }),
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });
    expect(result.current.cascade?.toIndex).toBe(2);

    act(() => {
      vi.runAllTimers();
    });
    expect(result.current.chapterIndex).toBe(2);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    });
    expect(result.current.cascade?.toIndex).toBe(1);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('deduplicates tablet tokens across actions and clears individual slots', () => {
    let current: AppOptions = {
      ...DEFAULT_OPTIONS,
      tabletBindings: {
        ...DEFAULT_OPTIONS.tabletBindings,
        confirmOk: ['Enter', ''],
        undoStroke: ['KeyZ', ''],
      },
    };
    const onChange = vi.fn((next: AppOptions) => {
      current = next;
    });

    const { result, rerender } = renderHook(
      ({ options }) =>
        useOptionsBook({
          options,
          onChange,
          onClose: vi.fn(),
        }),
      { initialProps: { options: current } },
    );

    act(() => {
      result.current.assignTabletBinding('undoStroke', 1, 'Enter');
    });
    expect(current.tabletBindings.confirmOk[0]).toBe('');
    expect(current.tabletBindings.undoStroke[1]).toBe('Enter');

    rerender({ options: current });
    act(() => {
      result.current.clearTabletBinding('undoStroke', 1);
    });
    expect(current.tabletBindings.undoStroke[1]).toBe('');
  });
});
