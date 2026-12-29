import { describe, expect, it } from 'vitest';
import { clamp } from './math';

describe('clamp', () => {
  it('returns the value when inside the range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(0, 0, 10)).toBe(0);
    expect(clamp(10, 0, 10)).toBe(10);
  });

  it('clamps values below min and above max', () => {
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(42, 0, 10)).toBe(10);
  });

  it('supports negative ranges', () => {
    expect(clamp(-15, -10, -2)).toBe(-10);
    expect(clamp(-5, -10, -2)).toBe(-5);
    expect(clamp(0, -10, -2)).toBe(-2);
  });
});
