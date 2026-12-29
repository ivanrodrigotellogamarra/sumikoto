import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HankoSealConfig } from '../types/app';
import { HankoSeal } from './HankoSeal';

const SAMPLE_SEAL: HankoSealConfig = {
  glyph: '墨',
  color: '#c43b2b',
};

describe('HankoSeal', () => {
  it('renders the seal glyph with Japanese lang attribute', () => {
    render(<HankoSeal seal={SAMPLE_SEAL} />);

    const glyph = screen.getByText('墨');
    expect(glyph).toBeInTheDocument();
    expect(glyph).toHaveAttribute('lang', 'ja');
    expect(glyph).toHaveClass('hanko-seal-glyph');
  });

  it('applies default size and seal color styles', () => {
    render(<HankoSeal seal={SAMPLE_SEAL} />);

    const glyph = screen.getByText('墨');
    const sealEl = glyph.parentElement;
    expect(sealEl).toBeInTheDocument();
    expect(sealEl).toHaveAttribute('aria-hidden', 'true');
    expect(sealEl).toHaveClass('hanko-seal');
    expect(sealEl).toHaveStyle({
      width: '42px',
      height: '42px',
      fontSize: '24px',
      color: '#c43b2b',
      borderColor: '#c43b2b',
    });
  });

  it('respects custom size and className props while keeping aria-hidden', () => {
    render(<HankoSeal seal={SAMPLE_SEAL} size={60} className="custom-seal" />);

    const sealEl = screen.getByText('墨').parentElement;
    expect(sealEl).toBeInTheDocument();
    expect(sealEl).toHaveAttribute('aria-hidden', 'true');
    expect(sealEl).toHaveClass('hanko-seal', 'custom-seal');
    expect(sealEl).toHaveStyle({
      width: '60px',
      height: '60px',
      fontSize: '34px',
    });
  });
});
