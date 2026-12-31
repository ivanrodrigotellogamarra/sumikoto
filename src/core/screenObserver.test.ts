import { describe, expect, it } from 'vitest';
import {
  formatElapsedBadge,
  formatElapsedClock,
  formatElapsedDurationEs,
  formatElapsedMomentEs,
} from './screenObserver';

describe('screenObserver elapsed time formatters', () => {
  it('keeps formatElapsedClock for live visual counters', () => {
    expect(formatElapsedClock(0)).toBe('0:00');
    expect(formatElapsedClock(12)).toBe('0:12');
    expect(formatElapsedClock(75)).toBe('1:15');
  });

  it('formats storyboard badges unambiguously as seconds/minutes instead of clock times', () => {
    expect(formatElapsedBadge(0)).toBe('0s');
    expect(formatElapsedBadge(12)).toBe('12s');
    expect(formatElapsedBadge(60)).toBe('1m');
    expect(formatElapsedBadge(65)).toBe('1m 05s');
  });

  it('formats natural Spanish moments and durations for prompts and TTS', () => {
    expect(formatElapsedMomentEs(0)).toBe('segundo 0');
    expect(formatElapsedMomentEs(12)).toBe('segundo 12');
    expect(formatElapsedMomentEs(60)).toBe('minuto 1');
    expect(formatElapsedMomentEs(65)).toBe('minuto 1 con 5 segundos');
    expect(formatElapsedMomentEs(61)).toBe('minuto 1 con 1 segundo');

    expect(formatElapsedDurationEs(1)).toBe('1 segundo');
    expect(formatElapsedDurationEs(30)).toBe('30 segundos');
    expect(formatElapsedDurationEs(60)).toBe('1 minuto');
    expect(formatElapsedDurationEs(75)).toBe('1 minuto y 15 segundos');
    expect(formatElapsedDurationEs(120)).toBe('2 minutos');
  });
});
