import { describe, expect, it } from 'vitest';
import { shuffleArray } from './array';

describe('shuffleArray', () => {
  it('returns a new array without mutating the original', () => {
    const input = [1, 2, 3, 4, 5];
    const snapshot = [...input];
    const result = shuffleArray(input, () => 0);

    expect(result).not.toBe(input);
    expect(input).toEqual(snapshot);
    expect(result).toHaveLength(input.length);
    expect([...result].sort((a, b) => a - b)).toEqual(snapshot);
  });

  it('produces deterministic order with an injected rng', () => {
    const seq = [0.1, 0.9, 0.2, 0.0];
    let idx = 0;
    const rng = () => seq[idx++ % seq.length];

    expect(shuffleArray(['a', 'b', 'c', 'd', 'e'], rng)).toEqual(['b', 'c', 'e', 'd', 'a']);
  });

  it('handles empty and single-element arrays', () => {
    expect(shuffleArray([])).toEqual([]);
    expect(shuffleArray(['only'])).toEqual(['only']);
  });
});
