import { describe, expect, it } from 'vitest';
import type { KanaQuizItem } from '../../data/kanaData';
import {
  computeKanaSummaryStats,
  formatDuration,
  formatScriptLabel,
  formatSec,
  getGroupTriState,
  type SessionSnapshot,
} from './kanaUtils';

const ITEM_A: KanaQuizItem = {
  itemKey: 'hiragana:a',
  char: 'あ',
  script: 'hiragana',
  def: { id: 'a', hiragana: 'あ', katakana: 'ア', romaji: 'a', accepted: ['a'] },
};

const ITEM_I: KanaQuizItem = {
  itemKey: 'hiragana:i',
  char: 'い',
  script: 'hiragana',
  def: { id: 'i', hiragana: 'い', katakana: 'イ', romaji: 'i', accepted: ['i'] },
};

const ITEM_U: KanaQuizItem = {
  itemKey: 'hiragana:u',
  char: 'う',
  script: 'hiragana',
  def: { id: 'u', hiragana: 'う', katakana: 'ウ', romaji: 'u', accepted: ['u'] },
};

describe('kanaUtils', () => {
  it('getGroupTriState handles empty, unchecked, mixed, and checked groups', () => {
    expect(getGroupTriState([], new Set(['a']))).toBe('unchecked');
    expect(getGroupTriState(['a', 'i'], new Set())).toBe('unchecked');
    expect(getGroupTriState(['a', 'i'], new Set(['a']))).toBe('mixed');
    expect(getGroupTriState(['a', 'i'], new Set(['a', 'i']))).toBe('checked');
  });

  it('formats durations, seconds, and script labels', () => {
    expect(formatDuration(400)).toBe('1s');
    expect(formatDuration(12_000)).toBe('12s');
    expect(formatDuration(75_000)).toBe('1m 15s');
    expect(formatSec(50)).toBe('0.1s');
    expect(formatSec(1450)).toBe('1.4s');
    expect(formatScriptLabel('hiragana')).toBe('Hiragana');
    expect(formatScriptLabel('katakana')).toBe('Katakana');
    expect(formatScriptLabel('both')).toBe('Ambos');
  });

  it('computeKanaSummaryStats calculates completed and unfinished summaries', () => {
    const base: SessionSnapshot = {
      initialItems: [ITEM_A, ITEM_I, ITEM_U],
      queue: [ITEM_A, ITEM_I, ITEM_U],
      cursor: 2,
      trail: [],
      answeredKeys: ['hiragana:a', 'hiragana:i'],
      masteredKeys: ['hiragana:a'],
      wrongKeys: ['hiragana:i'],
      responseTimesMs: { 'hiragana:a': 800, 'hiragana:i': 2100 },
      elapsedMs: 3500,
      script: 'hiragana',
      isRetrySubset: false,
    };

    const completed = computeKanaSummaryStats(base, 'completed');
    expect(completed.correctItems.map((x) => x.char)).toEqual(['あ']);
    expect(completed.wrongItems.map((x) => x.char)).toEqual(['い']);
    expect(completed.unansweredItems.map((x) => x.char)).toEqual(['う']);
    expect(completed.timedItems.map((x) => x.item.char)).toEqual(['い', 'あ']);
    expect(completed.accuracy).toBe(33);

    const unfinished = computeKanaSummaryStats(base, 'unfinished');
    expect(unfinished.accuracy).toBe(50);

    expect(computeKanaSummaryStats(null, 'completed').accuracy).toBe(100);
  });
});
