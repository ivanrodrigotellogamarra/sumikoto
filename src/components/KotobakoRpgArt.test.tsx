import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KOTOBAKO_WORDS } from '../data/kotobakoWords';
import { KotobakoRpgArt } from './KotobakoRpgArt';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('KotobakoRpgArt', () => {
  it('renders a static PNG image for mapped word ids', () => {
    const mizuWord = { ...KOTOBAKO_WORDS[0], id: 'ex_mizu', meaningEs: 'agua' };
    const { rerender } = render(<KotobakoRpgArt word={mizuWord} />);

    const img = screen.getByRole('img', { name: 'Ilustración RPG de agua' });
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveClass('kotobako-rpg-png');
    expect(img).toHaveAttribute('src', './assets/words/mizu.png');

    rerender(<KotobakoRpgArt word={mizuWord} compact />);
    expect(img).toHaveClass('kotobako-rpg-png', 'is-compact');
  });

  it('renders procedural pixel art onto a 72x48 canvas for unmapped words', () => {
    const ctxMock = {
      imageSmoothingEnabled: true,
      fillStyle: '',
      clearRect: vi.fn(),
      fillRect: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctxMock as unknown as CanvasRenderingContext2D,
    );

    const word = KOTOBAKO_WORDS[0];
    render(<KotobakoRpgArt word={word} />);

    const canvas = screen.getByRole('img', { name: `Ilustración RPG de ${word.meaningEs}` });
    expect(canvas.tagName).toBe('CANVAS');
    expect(canvas).toHaveAttribute('width', '72');
    expect(canvas).toHaveAttribute('height', '48');
    expect(canvas).toHaveClass('kotobako-rpg-canvas');
    expect(ctxMock.clearRect).toHaveBeenCalledWith(0, 0, 72, 48);
    expect(ctxMock.fillRect).toHaveBeenCalled();
  });
});
