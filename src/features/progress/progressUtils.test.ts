import { describe, expect, it } from 'vitest';
import type { MasteryStats } from '../../core/srs';
import type { SrsProgressMap, WordSrsEntry } from '../../types/app';
import { computeProgressPieSegments, filterAndSortSrsEntries } from './progressUtils';

function makeStats(overrides: Partial<MasteryStats>): MasteryStats {
  return {
    mastered: 0,
    learning: 0,
    trouble: 0,
    unknown: 0,
    learnedTotal: 0,
    totalPoolSize: 100,
    dueNow: 0,
    dueWordIds: [],
    practiceWordIds: [],
    ...overrides,
  };
}

describe('progressUtils', () => {
  it('computes empty, full-circle, and clamped multi-segment pie slices', () => {
    const empty = computeProgressPieSegments(makeStats({ totalPoolSize: 0 }));
    expect(empty.every((s) => s.pctLabel === '0%' && !s.showLabel)).toBe(true);

    const single = computeProgressPieSegments(
      makeStats({ mastered: 50, totalPoolSize: 50, learnedTotal: 50 }),
    );
    const masteredSlice = single.find((s) => s.key === 'mastered')!;
    expect(masteredSlice.isFull).toBe(true);
    expect(masteredSlice.pctLabel).toBe('100%');
    expect(masteredSlice.showLabel).toBe(true);

    const tiny = computeProgressPieSegments(
      makeStats({ mastered: 1, learning: 0, trouble: 0, unknown: 199, totalPoolSize: 200 }),
    );
    expect(tiny.find((s) => s.key === 'mastered')?.pctLabel).toBe('<1%');
    expect(tiny.find((s) => s.key === 'unknown')?.pctLabel).toBe('99%');
  });

  it('filters and sorts SRS entries by status priority then dueAtStep', () => {
    const map: SrsProgressMap = {
      m1: { wordId: 'm1', status: 'mastered', dueAtStep: 10 } as WordSrsEntry,
      l2: { wordId: 'l2', status: 'learning', dueAtStep: 5 } as WordSrsEntry,
      l1: { wordId: 'l1', status: 'learning', dueAtStep: 2 } as WordSrsEntry,
      t1: { wordId: 't1', status: 'trouble', dueAtStep: 9 } as WordSrsEntry,
    };

    expect(filterAndSortSrsEntries(map, 'all_learned').map((e) => e.wordId)).toEqual([
      't1',
      'l1',
      'l2',
      'm1',
    ]);
    expect(filterAndSortSrsEntries(map, 'learning').map((e) => e.wordId)).toEqual(['l1', 'l2']);
    expect(filterAndSortSrsEntries(map, 'trouble').map((e) => e.wordId)).toEqual(['t1']);
  });
});
