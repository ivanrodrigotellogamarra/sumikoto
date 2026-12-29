import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import { SumiSelect, type SumiSelectOption } from './SumiSelect';

const OPTIONS: SumiSelectOption[] = [
  { value: 'a', label: 'Opción A', badge: 'N5' },
  { value: 'b', label: 'Opción B', disabled: true },
  { value: 'c', label: 'Opción C' },
];

beforeEach(() => {
  vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
});

describe('SumiSelect', () => {
  it('shows placeholder when unmatched and selected label + badge when matched', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SumiSelect
        value=""
        options={OPTIONS}
        onChange={onChange}
        ariaLabel="Selector"
        placeholder="Elegir…"
      />,
    );
    expect(screen.getByRole('button', { name: 'Selector' })).toHaveTextContent('Elegir…');

    rerender(<SumiSelect value="a" options={OPTIONS} onChange={onChange} ariaLabel="Selector" />);
    const trigger = screen.getByRole('button', { name: 'Selector' });
    expect(trigger).toHaveTextContent('Opción A');
    expect(trigger).toHaveTextContent('N5');
  });

  it('opens listbox, skips disabled options with keyboard, selects on Enter, and closes', () => {
    const onChange = vi.fn();
    render(<SumiSelect value="a" options={OPTIONS} onChange={onChange} ariaLabel="Selector" />);
    const trigger = screen.getByRole('button', { name: 'Selector' });

    fireEvent.click(trigger);
    expect(screen.getByRole('listbox', { name: 'Selector' })).toBeInTheDocument();

    // ArrowDown skips disabled option 'b' and lands on 'c'
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Opción C' })).toHaveClass('is-highlighted');

    // Home goes to 'a', End goes to 'c', ArrowUp skips 'b' back to 'a'
    fireEvent.keyDown(window, { key: 'Home' });
    expect(screen.getByRole('option', { name: /Opción A/ })).toHaveClass('is-highlighted');
    fireEvent.keyDown(window, { key: 'End' });
    expect(screen.getByRole('option', { name: 'Opción C' })).toHaveClass('is-highlighted');
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(screen.getByRole('option', { name: /Opción A/ })).toHaveClass('is-highlighted');

    // Select 'c' with ArrowDown + Enter
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes on Escape and outside pointerdown, supports clicking options, and respects disabled', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SumiSelect value="a" options={OPTIONS} onChange={onChange} ariaLabel="Selector" />,
    );
    const trigger = screen.getByRole('button', { name: 'Selector' });

    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: 'Opción C' }));
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    rerender(
      <SumiSelect value="a" options={OPTIONS} onChange={onChange} ariaLabel="Selector" disabled />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Selector' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
