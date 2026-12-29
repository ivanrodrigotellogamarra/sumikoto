import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioSpeakButton, AudioSpeakerIcon } from './AudioIcon';

afterEach(() => {
  vi.useRealTimers();
});

describe('AudioSpeakerIcon', () => {
  it('renders an aria-hidden SVG icon with optional className', () => {
    const { container } = render(<AudioSpeakerIcon className="custom-icon" />);
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveClass('custom-icon');
  });
});

describe('AudioSpeakButton', () => {
  it('uses default/custom title and ariaLabel and respects disabled', () => {
    const onClick = vi.fn();
    const { rerender } = render(<AudioSpeakButton onClick={onClick} />);
    const btn = screen.getByRole('button', { name: 'Escuchar pronunciación' });
    expect(btn).toHaveAttribute('title', 'Escuchar pronunciación');

    rerender(
      <AudioSpeakButton onClick={onClick} title="Oír" ariaLabel="Oír ejemplo" disabled>
        <span>Play</span>
      </AudioSpeakButton>,
    );
    const disabledBtn = screen.getByRole('button', { name: 'Oír ejemplo' });
    expect(disabledBtn).toBeDisabled();
    expect(disabledBtn).toHaveTextContent('Play');
    fireEvent.click(disabledBtn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('calls onClick, toggles is-speaking for 850ms, and cleans up timer on unmount', () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const onClick = vi.fn();
    const { unmount } = render(<AudioSpeakButton onClick={onClick} />);
    const btn = screen.getByRole('button', { name: 'Escuchar pronunciación' });

    expect(btn).not.toHaveClass('is-speaking');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(btn).toHaveClass('is-speaking');

    act(() => {
      vi.advanceTimersByTime(850);
    });
    expect(btn).not.toHaveClass('is-speaking');

    // Trigger again and unmount before timer elapses
    fireEvent.click(btn);
    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });
});
