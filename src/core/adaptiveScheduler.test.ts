import { describe, expect, it } from 'vitest';
import type { PracticeCard, SrsProgressMap, WordSrsEntry } from '../types/app';
import {
  ADAPTIVE_BLOCK_SIZE,
  ANTI_STARVATION_REVIEW_LIMIT,
  getBlockContextForCard,
  pickNextAdaptiveCard,
} from './adaptiveScheduler';

const BASE_ISO = '2026-01-01T00:00:00.000Z';

function makeCard(rank: number, overrides: Partial<PracticeCard> = {}): PracticeCard {
  return {
    id: `card-${rank}`,
    rank,
    sourceGroup: 'core200',
    kana: 'みず',
    kanji: '水',
    commonKanji: true,
    romajiHints: ['mizu'],
    meaningEs: `agua ${rank}`,
    category: 'basico',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: 'これは',
    contextAfterJa: 'です。',
    contextEs: 'Esto es agua.',
    fullSentenceJa: 'これは{水|みず}です。',
    fullSentenceEs: 'Esto es agua.',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<WordSrsEntry> & { wordId: string }): WordSrsEntry {
  return {
    status: 'learning',
    box: 1,
    streak: 1,
    correctCount: 1,
    wrongCount: 0,
    discoveredInGame: true,
    lastReviewedAt: BASE_ISO,
    nextReviewAt: BASE_ISO,
    cardInterval: 3,
    dueAtStep: 3,
    difficulty: 0.5,
    lapses: 0,
    cleanStreak: 1,
    srsLevel: 1,
    wordModeLevel: 1,
    sentenceModeLevel: 0,
    wordInterval: 3,
    wordDueAtStep: 3,
    wordZeroFails: 0,
    sentenceZeroFails: 0,
    masteredFailCount: 0,
    wordMaxClears: 0,
    sentenceMaxClears: 0,
    wordTimeSrs: false,
    sentenceTimeSrs: false,
    timeSrsStage: 0,
    timeSrsFailCount: 0,
    wordIntroSeen: true,
    sentenceIntroSeen: false,
    ...overrides,
  };
}

describe('getBlockContextForCard', () => {
  it('returns null for empty pool or unknown card id', () => {
    expect(getBlockContextForCard([], 'card-1')).toBeNull();
    expect(getBlockContextForCard([makeCard(1)], 'missing')).toBeNull();
  });

  it('sorts pool by rank, groups into blocks of 5, and maps sentence availability', () => {
    const cards = [
      makeCard(7),
      makeCard(2, { fullSentenceJa: undefined, contextBeforeJa: '', contextAfterJa: '' }),
      makeCard(1),
      makeCard(6),
      makeCard(3),
      makeCard(5),
      makeCard(4),
    ];

    const b1 = getBlockContextForCard(cards, 'card-2');
    expect(b1).not.toBeNull();
    expect(b1?.blockNumber).toBe(1);
    expect(b1?.poolSize).toBe(7);
    expect(b1?.blockCardIds).toEqual(['card-1', 'card-2', 'card-3', 'card-4', 'card-5']);
    expect(b1?.blockHasSentenceMap['card-1']).toBe(true);
    expect(b1?.blockHasSentenceMap['card-2']).toBe(false);

    const b2 = getBlockContextForCard(cards, 'card-7');
    expect(b2?.blockNumber).toBe(2);
    expect(b2?.blockCardIds).toEqual(['card-6', 'card-7']);
  });
});

describe('pickNextAdaptiveCard', () => {
  it('returns null for empty pool', () => {
    expect(pickNextAdaptiveCard([], {}, 0, null)).toBeNull();
  });

  it('returns null when all cards graduated in current mode, but remains active in sentence mode', () => {
    const pool = [makeCard(1), makeCard(2)];
    const srsMap: SrsProgressMap = {
      'card-1': makeEntry({ wordId: 'card-1', wordTimeSrs: true, sentenceTimeSrs: false }),
      'card-2': makeEntry({ wordId: 'card-2', wordTimeSrs: true, sentenceTimeSrs: false }),
    };

    expect(pickNextAdaptiveCard(pool, srsMap, 10, null, 'word')).toBeNull();

    const sentPick = pickNextAdaptiveCard(pool, srsMap, 10, null, 'sentence');
    expect(sentPick?.card.id).toBe('card-1');
    expect(sentPick?.reason).toBe('block_new');
  });

  it('picks rank 1 in Block 1 from a fresh pool', () => {
    const pool = Array.from({ length: 8 }, (_, idx) => makeCard(8 - idx));
    const pick = pickNextAdaptiveCard(pool, {}, 0, null, 'word');

    expect(pick).not.toBeNull();
    expect(pick?.card.id).toBe('card-1');
    expect(pick?.reason).toBe('block_new');
    expect(pick?.cardBlockNumber).toBe(1);
    expect(pick?.activeBlockNumber).toBe(1);
    expect(pick?.activeBlockRange).toEqual([1, ADAPTIVE_BLOCK_SIZE]);
    expect(pick?.totalBlocks).toBe(2);
  });

  it('advances activeBlockNumber to Block 2 once Block 1 cards are above level 0', () => {
    const pool = Array.from({ length: 7 }, (_, idx) => makeCard(idx + 1));
    const srsMap: SrsProgressMap = {};
    for (let r = 1; r <= ADAPTIVE_BLOCK_SIZE; r += 1) {
      srsMap[`card-${r}`] = makeEntry({
        wordId: `card-${r}`,
        wordModeLevel: 1,
        wordDueAtStep: 20,
      });
    }

    const pick = pickNextAdaptiveCard(pool, srsMap, 5, null, 'word');
    expect(pick?.activeBlockNumber).toBe(2);
    expect(pick?.activeBlockRange).toEqual([6, 7]);
    expect(pick?.card.id).toBe('card-6');
    expect(pick?.reason).toBe('block_new');
  });

  it('prioritizes lower level, then trouble status, overdue steps, lapses, and difficulty', () => {
    const pool = [makeCard(1), makeCard(2), makeCard(3), makeCard(4), makeCard(5)];
    const srsMap: SrsProgressMap = {
      'card-1': makeEntry({
        wordId: 'card-1',
        wordModeLevel: 2,
        wordDueAtStep: 1, // Very overdue, higher level
        status: 'trouble',
      }),
      'card-2': makeEntry({
        wordId: 'card-2',
        wordModeLevel: 1,
        wordDueAtStep: 4, // Less overdue, lower level, normal learning
        status: 'learning',
      }),
      'card-3': makeEntry({
        wordId: 'card-3',
        wordModeLevel: 1,
        wordDueAtStep: 5, // Same level, trouble beats learning
        status: 'trouble',
      }),
      'card-4': makeEntry({
        wordId: 'card-4',
        wordModeLevel: 1,
        wordDueAtStep: 2, // Mastered with recent fail counts as trouble and is more overdue
        status: 'mastered',
        masteredFailCount: 1,
      }),
      'card-5': makeEntry({
        wordId: 'card-5',
        wordModeLevel: 1,
        wordDueAtStep: 20,
      }),
    };

    const pick = pickNextAdaptiveCard(pool, srsMap, 6, null, 'word');
    expect(pick?.card.id).toBe('card-4');
    expect(pick?.reason).toBe('struggle');
    expect(pick?.totalTroubleCount).toBe(3);
  });

  it('triggers anti-starvation valve after 4 consecutive reviews', () => {
    const pool = [makeCard(1), makeCard(2)];
    const srsMap: SrsProgressMap = {
      'card-1': makeEntry({ wordId: 'card-1', status: 'trouble', wordDueAtStep: 1 }),
    };

    const reviewPick = pickNextAdaptiveCard(pool, srsMap, 5, null, 'word', 0);
    expect(reviewPick?.card.id).toBe('card-1');
    expect(reviewPick?.reason).toBe('struggle');

    const antiStarve = pickNextAdaptiveCard(
      pool,
      srsMap,
      5,
      null,
      'word',
      ANTI_STARVATION_REVIEW_LIMIT,
    );
    expect(antiStarve?.card.id).toBe('card-2');
    expect(antiStarve?.reason).toBe('block_new');
  });

  it('avoids lastCardId when multiple active cards exist, but allows it when alone', () => {
    const pair = [makeCard(1), makeCard(2)];
    const pick = pickNextAdaptiveCard(pair, {}, 0, 'card-1', 'word');
    expect(pick?.card.id).toBe('card-2');

    const solo = [makeCard(1)];
    const soloPick = pickNextAdaptiveCard(solo, {}, 0, 'card-1', 'word');
    expect(soloPick?.card.id).toBe('card-1');
  });

  it('falls back to block_drill for future level-0 card and reinforce when all above level 0', () => {
    const pool = [makeCard(1), makeCard(2)];
    const drillMap: SrsProgressMap = {
      'card-1': makeEntry({ wordId: 'card-1', wordModeLevel: 1, wordDueAtStep: 10 }),
      'card-2': makeEntry({ wordId: 'card-2', wordModeLevel: 0, wordDueAtStep: 12 }),
    };
    const drillPick = pickNextAdaptiveCard(pool, drillMap, 5, null, 'word');
    expect(drillPick?.card.id).toBe('card-2');
    expect(drillPick?.reason).toBe('block_drill');

    const reinforceMap: SrsProgressMap = {
      'card-1': makeEntry({ wordId: 'card-1', wordModeLevel: 2, wordDueAtStep: 10 }),
      'card-2': makeEntry({ wordId: 'card-2', wordModeLevel: 1, wordDueAtStep: 15 }),
    };
    const reinforcePick = pickNextAdaptiveCard(pool, reinforceMap, 5, null, 'word');
    expect(reinforcePick?.card.id).toBe('card-2');
    expect(reinforcePick?.reason).toBe('reinforce');
  });

  it('evaluates sentence mode fields independently from word mode', () => {
    const pool = [makeCard(1), makeCard(2)];
    const srsMap: SrsProgressMap = {
      'card-1': makeEntry({
        wordId: 'card-1',
        wordModeLevel: 5,
        wordDueAtStep: 100,
        sentenceModeLevel: 1,
        sentenceDueAtStep: 3,
      }),
      'card-2': makeEntry({
        wordId: 'card-2',
        wordModeLevel: 0,
        wordDueAtStep: 1,
        sentenceModeLevel: 2,
        sentenceDueAtStep: 20,
      }),
    };

    const pick = pickNextAdaptiveCard(pool, srsMap, 5, null, 'sentence');
    expect(pick?.card.id).toBe('card-1');
    expect(pick?.reason).toBe('review');
  });
});
