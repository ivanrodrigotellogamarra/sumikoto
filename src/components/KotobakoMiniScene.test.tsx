import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KOTOBAKO_WORDS } from '../data/kotobakoWords';
import { KotobakoMiniScene } from './KotobakoMiniScene';

describe('KotobakoMiniScene', () => {
  it('renders an accessible SVG with default and compact classes', () => {
    const word = KOTOBAKO_WORDS[0];
    const { rerender } = render(<KotobakoMiniScene word={word} />);

    const svg = screen.getByRole('img', { name: `Escena tradicional de ${word.meaningEs}` });
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveClass('kotobako-scene-svg');
    expect(svg).not.toHaveClass('is-compact');

    rerender(<KotobakoMiniScene word={word} compact />);
    expect(svg).toHaveClass('kotobako-scene-svg', 'is-compact');
  });

  it('renders multiple distinct Kotobako words without error', () => {
    for (const word of KOTOBAKO_WORDS.slice(0, 6)) {
      const { unmount } = render(<KotobakoMiniScene word={word} />);
      expect(
        screen.getByRole('img', { name: `Escena tradicional de ${word.meaningEs}` }),
      ).toBeInTheDocument();
      unmount();
    }
  });
});
