import { describe, expect, it } from 'vitest';
import type { SrsProgressMap, WordSrsEntry } from '../types/game';
import {
  MAX_INTERVAL_CAP,
  MAX_LEVEL_CLEARS_TO_TIME_SRS,
  MAX_SRS_LEVEL,
  MASTERED_MAX_FORGIVEN_FAILS,
  TIME_SRS_INTERVALS_MS,
  TIME_SRS_MAX_CONSECUTIVE_FAILS,
  TIME_SRS_RETRY_FAIL_MS,
  classifyRecallGrade,
  computeIntervalForLevel,
  computeMasteryStats,
  computeMaxInterval,
  computeTimeSrsSummary,
  discoverWordInSrs,
  formatReviewDueLabel,
  formatShortWaitDuration,
  isCardInAnyTimeSrs,
  isCardInTimeSrsForMode,
  isCardMaxReady,
  isFirstEncounterInMode,
  normalizeSrsMap,
  recordSrsOutcome,
} from './srs';

const BASE_ISO = '2026-01-01T00:00:00.000Z';
const BASE_MS = Date.parse(BASE_ISO);

function makeEntry(overrides: Partial<WordSrsEntry> & { wordId: string }): WordSrsEntry {
  return {
    status: 'learning',
    box: 1,
    streak: 0,
    correctCount: 0,
    wrongCount: 0,
    discoveredInGame: false,
    lastReviewedAt: BASE_ISO,
    nextReviewAt: BASE_ISO,
    cardInterval: 3,
    dueAtStep: 3,
    difficulty: 0.5,
    lapses: 0,
    cleanStreak: 0,
    srsLevel: 0,
    wordModeLevel: 0,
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

describe('srs interval and readiness helpers', () => {
  it('computes dynamic max interval with cap', () => {
    expect(computeMaxInterval()).toBe(MAX_INTERVAL_CAP);
    expect(computeMaxInterval(0)).toBe(MAX_INTERVAL_CAP);
    expect(computeMaxInterval(Number.NaN)).toBe(MAX_INTERVAL_CAP);
    expect(computeMaxInterval(1)).toBe(1);
    expect(computeMaxInterval(6)).toBe(5);
    expect(computeMaxInterval(16)).toBe(15);
    expect(computeMaxInterval(100)).toBe(15);
  });

  it('computes interval ladder for standard and small pools', () => {
    expect(computeIntervalForLevel(0, 20, 0)).toBe(2);
    expect(computeIntervalForLevel(0, 20, 1)).toBe(2);
    expect(computeIntervalForLevel(0, 20, 2)).toBe(1);
    expect([1, 2, 3, 4, 5].map((l) => computeIntervalForLevel(l, 20))).toEqual([3, 6, 9, 12, 15]);

    // Small pool: poolSize 6 -> maxInt 5
    expect(computeIntervalForLevel(0, 6, 0)).toBe(2);
    expect(computeIntervalForLevel(0, 6, 2)).toBe(1);
    expect(computeIntervalForLevel(1, 6)).toBe(3);
    expect(computeIntervalForLevel(4, 6)).toBe(4);
    expect(computeIntervalForLevel(5, 6)).toBe(5);

    // Tiny pool: poolSize 3 -> maxInt 2
    expect(computeIntervalForLevel(0, 3)).toBe(1);
    expect(computeIntervalForLevel(3, 3)).toBe(2);
    expect(computeIntervalForLevel(5, 3)).toBe(2);
  });

  it('checks Time-SRS membership per mode and globally', () => {
    expect(isCardInTimeSrsForMode(undefined, 'word')).toBe(false);
    expect(isCardInAnyTimeSrs(undefined)).toBe(false);

    const wordOnly = makeEntry({ wordId: 'w1', wordTimeSrs: true, sentenceTimeSrs: false });
    expect(isCardInTimeSrsForMode(wordOnly, 'word')).toBe(true);
    expect(isCardInTimeSrsForMode(wordOnly, 'cloze')).toBe(true);
    expect(isCardInTimeSrsForMode(wordOnly, 'listening')).toBe(true);
    expect(isCardInTimeSrsForMode(wordOnly, 'sentence')).toBe(false);
    expect(isCardInAnyTimeSrs(wordOnly)).toBe(true);

    const sentOnly = makeEntry({ wordId: 'w2', wordTimeSrs: false, sentenceTimeSrs: true });
    expect(isCardInTimeSrsForMode(sentOnly, 'word')).toBe(false);
    expect(isCardInTimeSrsForMode(sentOnly, 'sentence')).toBe(true);
    expect(isCardInAnyTimeSrs(sentOnly)).toBe(true);
  });

  it('formats short wait durations accurately', () => {
    expect(formatShortWaitDuration(0)).toBe('Ahora');
    expect(formatShortWaitDuration(-5000)).toBe('Ahora');
    expect(formatShortWaitDuration(Number.NaN)).toBe('Ahora');
    expect(formatShortWaitDuration(15_000)).toBe('En 15 s');
    expect(formatShortWaitDuration(5 * 60_000)).toBe('En 5 min');
    expect(formatShortWaitDuration(3 * 3_600_000)).toBe('En 3 h');
    expect(formatShortWaitDuration(24 * 3_600_000)).toBe('En 1 día');
    expect(formatShortWaitDuration(4 * 24 * 3_600_000)).toBe('En 4 días');
  });

  it('computes Time-SRS summary with filtering and sorting', () => {
    const empty = computeTimeSrsSummary({}, undefined, BASE_MS);
    expect(empty).toEqual({
      totalInTimeSrs: 0,
      dueIds: [],
      dueCount: 0,
      nextDueAtMs: null,
      countdownLabel: '0 en SRS',
    });

    const map: SrsProgressMap = {
      nonTime: makeEntry({ wordId: 'nonTime', wordTimeSrs: false }),
      dueLater: makeEntry({
        wordId: 'dueLater',
        wordTimeSrs: true,
        timeSrsDueAt: new Date(BASE_MS - 10_000).toISOString(),
      }),
      dueEarlier: makeEntry({
        wordId: 'dueEarlier',
        wordTimeSrs: true,
        timeSrsDueAt: new Date(BASE_MS - 60_000).toISOString(),
      }),
      ignored: makeEntry({
        wordId: 'ignored',
        wordTimeSrs: true,
        timeSrsDueAt: new Date(BASE_MS - 120_000).toISOString(),
      }),
      future: makeEntry({
        wordId: 'future',
        wordTimeSrs: true,
        timeSrsDueAt: new Date(BASE_MS + 2 * 3_600_000).toISOString(),
      }),
    };

    const withDue = computeTimeSrsSummary(
      map,
      new Set(['nonTime', 'dueLater', 'dueEarlier', 'future']),
      BASE_MS,
    );
    expect(withDue.totalInTimeSrs).toBe(3);
    expect(withDue.dueCount).toBe(2);
    expect(withDue.dueIds).toEqual(['dueEarlier', 'dueLater']);
    expect(withDue.nextDueAtMs).toBe(BASE_MS + 2 * 3_600_000);
    expect(withDue.countdownLabel).toBe('2 pendientes');

    const onlyFuture = computeTimeSrsSummary(map, new Set(['future']), BASE_MS);
    expect(onlyFuture.totalInTimeSrs).toBe(1);
    expect(onlyFuture.dueCount).toBe(0);
    expect(onlyFuture.countdownLabel).toBe('En 2 h');
  });

  it('evaluates isCardMaxReady with and without sentence requirement', () => {
    expect(isCardMaxReady(undefined)).toBe(false);
    const wordMax = makeEntry({ wordId: 'w1', wordModeLevel: MAX_SRS_LEVEL, sentenceModeLevel: 0 });
    expect(isCardMaxReady(wordMax, false)).toBe(true);
    expect(isCardMaxReady(wordMax, true)).toBe(false);

    const bothMax = makeEntry({
      wordId: 'w2',
      wordModeLevel: MAX_SRS_LEVEL,
      sentenceTimeSrs: true,
    });
    expect(isCardMaxReady(bothMax, true)).toBe(true);
  });
});

describe('normalizeSrsMap', () => {
  it('returns empty map for invalid inputs', () => {
    expect(normalizeSrsMap(null)).toEqual({});
    expect(normalizeSrsMap(undefined)).toEqual({});
    expect(normalizeSrsMap([])).toEqual({});
    expect(normalizeSrsMap('invalid')).toEqual({});
  });

  it('normalizes legacy entries and clamps out-of-range fields', () => {
    const raw = {
      legacyTrouble: { status: 'trouble', wrongCount: 3 },
      legacyMastered: { status: 'mastered' },
      clamped: {
        status: 'learning',
        cardInterval: 999,
        dueAtStep: 500,
        difficulty: 2.5,
        wordModeLevel: 99,
        sentenceModeLevel: -5,
        timeSrsStage: 42,
        timeSrsFailCount: 10,
        correctCount: 2,
      },
      skipMe: null,
    };

    const out = normalizeSrsMap(raw, 10);
    expect(Object.keys(out)).toEqual(['legacyTrouble', 'legacyMastered', 'clamped']);

    expect(out.legacyTrouble.cardInterval).toBe(2);
    expect(out.legacyTrouble.dueAtStep).toBe(10);
    expect(out.legacyTrouble.difficulty).toBe(0.78);
    expect(out.legacyTrouble.lapses).toBe(3);
    expect(out.legacyTrouble.wordIntroSeen).toBe(true);

    expect(out.legacyMastered.wordModeLevel).toBe(MAX_SRS_LEVEL);
    expect(out.legacyMastered.sentenceModeLevel).toBe(MAX_SRS_LEVEL);
    expect(out.legacyMastered.box).toBe(6);
    expect(out.legacyMastered.sentenceIntroSeen).toBe(true);

    expect(out.clamped.cardInterval).toBe(MAX_INTERVAL_CAP);
    expect(out.clamped.dueAtStep).toBe(10 + MAX_INTERVAL_CAP);
    expect(out.clamped.difficulty).toBe(1);
    expect(out.clamped.wordModeLevel).toBe(MAX_SRS_LEVEL);
    expect(out.clamped.sentenceModeLevel).toBe(0);
    expect(out.clamped.timeSrsStage).toBe(TIME_SRS_INTERVALS_MS.length - 1);
    expect(out.clamped.timeSrsFailCount).toBe(TIME_SRS_MAX_CONSECUTIVE_FAILS);
    expect(out.clamped.wordIntroSeen).toBe(true);
    expect(out.clamped.sentenceIntroSeen).toBe(false);
  });
});

describe('first encounter, discoverWordInSrs, and classifyRecallGrade', () => {
  it('detects first encounter per mode', () => {
    expect(isFirstEncounterInMode(undefined, false)).toBe(true);
    expect(isFirstEncounterInMode(undefined, true)).toBe(true);

    const seenWord = makeEntry({ wordId: 'w1', wordIntroSeen: true, sentenceIntroSeen: false });
    expect(isFirstEncounterInMode(seenWord, false)).toBe(false);
    expect(isFirstEncounterInMode(seenWord, true)).toBe(true);

    const withSentLevel = makeEntry({ wordId: 'w2', sentenceModeLevel: 1 });
    expect(isFirstEncounterInMode(withSentLevel, true)).toBe(false);
  });

  it('discovers words idempotently without marking intro as seen', () => {
    const first = discoverWordInSrs({}, 'w1', BASE_ISO, 4);
    expect(first.w1.discoveredInGame).toBe(true);
    expect(first.w1.status).toBe('learning');
    expect(first.w1.dueAtStep).toBe(4);
    expect(first.w1.wordIntroSeen).toBe(false);
    expect(isFirstEncounterInMode(first.w1, false)).toBe(true);

    const again = discoverWordInSrs(first, 'w1', BASE_ISO, 10);
    expect(again).toBe(first);
  });

  it('classifies recall grades', () => {
    expect(classifyRecallGrade(false)).toBe('again');
    expect(classifyRecallGrade(true, { wrongAttempts: 1 })).toBe('hard');
    expect(classifyRecallGrade(true, { wrongAttempts: 0 })).toBe('good');
    expect(classifyRecallGrade(true)).toBe('good');
  });
});

describe('recordSrsOutcome', () => {
  it('handles first-encounter intro cleanly on pass and marks trouble on fail', () => {
    const okMap = recordSrsOutcome({}, 'w1', true, true, BASE_ISO, 0, {
      isFirstEncounterIntro: true,
      practiceMode: 'word',
      poolSize: 20,
    });
    expect(okMap.w1.status).toBe('learning');
    expect(okMap.w1.wordModeLevel).toBe(0);
    expect(okMap.w1.wordIntroSeen).toBe(true);
    expect(okMap.w1.wrongCount).toBe(0);
    expect(okMap.w1.lapses).toBe(0);
    expect(okMap.w1.wordInterval).toBe(4);
    expect(okMap.w1.wordDueAtStep).toBe(5);

    const badMap = recordSrsOutcome({}, 'w2', false, false, BASE_ISO, 0, {
      isFirstEncounterIntro: true,
      practiceMode: 'word',
      poolSize: 20,
    });
    expect(badMap.w2.status).toBe('trouble');
    expect(badMap.w2.wordModeLevel).toBe(0);
    expect(badMap.w2.wordIntroSeen).toBe(false);
    expect(badMap.w2.wrongCount).toBe(1);
    expect(badMap.w2.lapses).toBe(1);
    expect(badMap.w2.wordInterval).toBe(3);
  });

  it('climbs the 0..5 ladder and graduates to Time-SRS after 3 max clears', () => {
    let map: SrsProgressMap = {};
    const expectedIntervals = [3, 6, 9, 12, 15];

    for (let i = 0; i < MAX_SRS_LEVEL; i += 1) {
      map = recordSrsOutcome(map, 'w1', true, false, BASE_ISO, i, {
        practiceMode: 'word',
        poolSize: 20,
        hasSentence: false,
      });
      expect(map.w1.wordModeLevel).toBe(i + 1);
      expect(map.w1.wordInterval).toBe(expectedIntervals[i]);
      expect(map.w1.wordTimeSrs).toBe(false);
    }

    for (let c = 1; c < MAX_LEVEL_CLEARS_TO_TIME_SRS; c += 1) {
      map = recordSrsOutcome(map, 'w1', true, false, BASE_ISO, 10 + c, {
        practiceMode: 'word',
        poolSize: 20,
        hasSentence: false,
      });
      expect(map.w1.wordMaxClears).toBe(c);
      expect(map.w1.wordTimeSrs).toBe(false);
    }

    map = recordSrsOutcome(map, 'w1', true, false, BASE_ISO, 20, {
      practiceMode: 'word',
      poolSize: 20,
      hasSentence: false,
    });
    expect(map.w1.wordMaxClears).toBe(MAX_LEVEL_CLEARS_TO_TIME_SRS);
    expect(map.w1.wordTimeSrs).toBe(true);
    expect(map.w1.timeSrsStage).toBe(0);
    expect(map.w1.timeSrsDueAt).toBe(new Date(BASE_MS + TIME_SRS_INTERVALS_MS[0]).toISOString());
  });

  it('drops level on errors, tightens zero-level interval, and recovers trouble status', () => {
    let map: SrsProgressMap = {
      w1: makeEntry({
        wordId: 'w1',
        wordModeLevel: 1,
        wordMaxClears: 2,
        cleanStreak: 3,
        difficulty: 0.5,
      }),
    };

    map = recordSrsOutcome(map, 'w1', false, false, BASE_ISO, 1, {
      practiceMode: 'word',
      poolSize: 20,
    });
    expect(map.w1.status).toBe('trouble');
    expect(map.w1.wordModeLevel).toBe(0);
    expect(map.w1.wordMaxClears).toBe(0);
    expect(map.w1.cleanStreak).toBe(0);
    expect(map.w1.lapses).toBe(1);
    expect(map.w1.wordZeroFails).toBe(1);
    expect(map.w1.wordInterval).toBe(2);
    expect(map.w1.difficulty).toBe(0.66);

    // Second fail at level 0 tightens interval 2 -> 1
    map = recordSrsOutcome(map, 'w1', true, false, BASE_ISO, 2, {
      practiceMode: 'word',
      poolSize: 20,
      wrongAttempts: 1,
    });
    expect(map.w1.wordZeroFails).toBe(2);
    expect(map.w1.wordInterval).toBe(1);
    expect(map.w1.difficulty).toBe(0.76);

    // Two clean answers recover from trouble back to learning
    map = recordSrsOutcome(map, 'w1', true, false, BASE_ISO, 3, {
      practiceMode: 'word',
      poolSize: 20,
    });
    expect(map.w1.status).toBe('trouble');
    map = recordSrsOutcome(map, 'w1', true, false, BASE_ISO, 4, {
      practiceMode: 'word',
      poolSize: 20,
    });
    expect(map.w1.status).toBe('learning');
    expect(map.w1.cleanStreak).toBe(2);
  });

  it('promotes a block to mastered only when every card in the block is max-ready', () => {
    const baseMap: SrsProgressMap = {
      a: makeEntry({ wordId: 'a', wordModeLevel: MAX_SRS_LEVEL, sentenceModeLevel: MAX_SRS_LEVEL }),
      b: makeEntry({ wordId: 'b', wordModeLevel: MAX_SRS_LEVEL - 1, sentenceModeLevel: 0 }),
    };

    const notYet = recordSrsOutcome(baseMap, 'b', true, false, BASE_ISO, 5, {
      practiceMode: 'word',
      poolSize: 20,
      blockCardIds: ['a', 'b'],
      blockHasSentenceMap: { a: true, b: true },
    });
    expect(notYet.a.status).toBe('learning');
    expect(notYet.b.status).toBe('learning');

    const promoted = recordSrsOutcome(notYet, 'b', true, false, BASE_ISO, 6, {
      practiceMode: 'word',
      poolSize: 20,
      blockCardIds: ['a', 'b'],
      blockHasSentenceMap: { a: true, b: false },
    });
    expect(promoted.a.status).toBe('mastered');
    expect(promoted.b.status).toBe('mastered');
    expect(promoted.a.box).toBe(6);
    expect(promoted.b.box).toBe(6);
  });

  it('forgives up to 3 consecutive fails while mastered and demotes on the 4th', () => {
    let map: SrsProgressMap = {
      m1: makeEntry({
        wordId: 'm1',
        status: 'mastered',
        box: 6,
        wordModeLevel: MAX_SRS_LEVEL,
        masteredFailCount: 0,
      }),
    };

    for (let f = 1; f <= MASTERED_MAX_FORGIVEN_FAILS; f += 1) {
      map = recordSrsOutcome(map, 'm1', false, false, BASE_ISO, f, {
        practiceMode: 'word',
        poolSize: 20,
      });
      expect(map.m1.status).toBe('mastered');
      expect(map.m1.masteredFailCount).toBe(f);
    }

    // A clean pass resets consecutive fail counter
    map = recordSrsOutcome(map, 'm1', true, false, BASE_ISO, 10, {
      practiceMode: 'word',
      poolSize: 20,
    });
    expect(map.m1.status).toBe('mastered');
    expect(map.m1.masteredFailCount).toBe(0);

    // 4 consecutive fails demote to trouble
    for (let f = 1; f <= MASTERED_MAX_FORGIVEN_FAILS + 1; f += 1) {
      map = recordSrsOutcome(map, 'm1', false, false, BASE_ISO, 20 + f, {
        practiceMode: 'word',
        poolSize: 20,
      });
    }
    expect(map.m1.status).toBe('trouble');
    expect(map.m1.masteredFailCount).toBe(0);
  });

  it('handles Time-SRS reviews, retries, and demotion on 3rd consecutive fail', () => {
    let map: SrsProgressMap = {
      t1: makeEntry({
        wordId: 't1',
        status: 'mastered',
        box: 6,
        wordModeLevel: MAX_SRS_LEVEL,
        wordTimeSrs: true,
        timeSrsStage: 1,
        timeSrsDueAt: BASE_ISO,
        timeSrsFailCount: 0,
      }),
    };

    // Clean pass advances stage 1 -> 2
    map = recordSrsOutcome(map, 't1', true, false, BASE_ISO, 5, {
      isTimeSrsReview: true,
      poolSize: 20,
    });
    expect(map.t1.timeSrsStage).toBe(2);
    expect(map.t1.timeSrsFailCount).toBe(0);
    expect(map.t1.timeSrsDueAt).toBe(new Date(BASE_MS + TIME_SRS_INTERVALS_MS[2]).toISOString());

    // Fail 1: retry in 10 min, stage drops 2 -> 1
    map = recordSrsOutcome(map, 't1', false, false, BASE_ISO, 6, {
      isTimeSrsReview: true,
      poolSize: 20,
    });
    expect(map.t1.wordTimeSrs).toBe(true);
    expect(map.t1.timeSrsStage).toBe(1);
    expect(map.t1.timeSrsFailCount).toBe(1);
    expect(map.t1.timeSrsDueAt).toBe(new Date(BASE_MS + TIME_SRS_RETRY_FAIL_MS[0]).toISOString());

    // Fail 2: retry in 4 h, stage drops 1 -> 0
    map = recordSrsOutcome(map, 't1', false, false, BASE_ISO, 7, {
      isTimeSrsReview: true,
      poolSize: 20,
    });
    expect(map.t1.wordTimeSrs).toBe(true);
    expect(map.t1.timeSrsStage).toBe(0);
    expect(map.t1.timeSrsFailCount).toBe(2);
    expect(map.t1.timeSrsDueAt).toBe(new Date(BASE_MS + TIME_SRS_RETRY_FAIL_MS[1]).toISOString());

    // Fail 3: demotes back to short queue at level 4
    map = recordSrsOutcome(map, 't1', false, false, BASE_ISO, 8, {
      isTimeSrsReview: true,
      poolSize: 20,
    });
    expect(map.t1.status).toBe('trouble');
    expect(map.t1.wordModeLevel).toBe(4);
    expect(map.t1.wordTimeSrs).toBe(false);
    expect(map.t1.sentenceTimeSrs).toBe(false);
    expect(map.t1.timeSrsDueAt).toBeUndefined();
    expect(map.t1.timeSrsFailCount).toBe(0);
  });

  it('tracks avgResponseMs using exponential moving average', () => {
    let map = recordSrsOutcome({}, 'w1', true, false, BASE_ISO, 0, {
      practiceMode: 'word',
      responseMs: 1000,
    });
    expect(map.w1.avgResponseMs).toBe(1000);

    map = recordSrsOutcome(map, 'w1', true, false, BASE_ISO, 1, {
      practiceMode: 'word',
      responseMs: 2000,
    });
    expect(map.w1.avgResponseMs).toBe(1350);
  });
});

describe('computeMasteryStats and formatReviewDueLabel', () => {
  it('computes stats and priority due order in step mode with fallback practice pool', () => {
    const map: SrsProgressMap = {
      m: makeEntry({
        wordId: 'm',
        status: 'mastered',
        dueAtStep: 2,
        difficulty: 0.2,
      }),
      lDue: makeEntry({
        wordId: 'lDue',
        status: 'learning',
        dueAtStep: 3,
        difficulty: 0.5,
      }),
      lFuture: makeEntry({
        wordId: 'lFuture',
        status: 'learning',
        dueAtStep: 20,
        difficulty: 0.4,
      }),
      t: makeEntry({
        wordId: 't',
        status: 'trouble',
        dueAtStep: 10,
        difficulty: 0.8,
      }),
    };

    const stats = computeMasteryStats(map, 10, 2, BASE_MS, 5);
    expect(stats.mastered).toBe(1);
    expect(stats.learning).toBe(2);
    expect(stats.trouble).toBe(1);
    expect(stats.learnedTotal).toBe(4);
    expect(stats.unknown).toBe(6);
    expect(stats.dueNow).toBe(3);
    expect(stats.dueWordIds).toEqual(['t', 'lDue']);
    expect(stats.practiceWordIds).toEqual(['t', 'lDue']);

    const noDueMap: SrsProgressMap = {
      f1: makeEntry({
        wordId: 'f1',
        status: 'learning',
        dueAtStep: 15,
        difficulty: 0.5,
      }),
    };
    const fallback = computeMasteryStats(noDueMap, 5, 10, BASE_MS, 1);
    expect(fallback.dueNow).toBe(0);
    expect(fallback.dueWordIds).toEqual([]);
    expect(fallback.practiceWordIds).toEqual(['f1']);
  });

  it('computes stats in timestamp mode', () => {
    const map: SrsProgressMap = {
      due: makeEntry({
        wordId: 'due',
        status: 'learning',
        nextReviewAt: new Date(BASE_MS - 1000).toISOString(),
      }),
      later: makeEntry({
        wordId: 'later',
        status: 'mastered',
        nextReviewAt: new Date(BASE_MS + 3_600_000).toISOString(),
      }),
    };
    const stats = computeMasteryStats(map, 4, 5, BASE_MS);
    expect(stats.dueNow).toBe(1);
    expect(stats.dueWordIds).toEqual(['due']);
  });

  it('formats review due labels in step and timestamp modes', () => {
    const entry = makeEntry({
      wordId: 'w1',
      dueAtStep: 10,
      nextReviewAt: new Date(BASE_MS + 30 * 60_000).toISOString(),
    });

    expect(formatReviewDueLabel(entry, 10, true)).toBe('Pendiente ahora');
    expect(formatReviewDueLabel(entry, 12, true)).toBe('Pendiente ahora');
    expect(formatReviewDueLabel(entry, 9, true)).toBe('En 1 palabra');
    expect(formatReviewDueLabel(entry, 6, true)).toBe('En 4 palabras');

    expect(formatReviewDueLabel(entry, BASE_MS + 60 * 60_000, false)).toBe('Pendiente ahora');
    expect(formatReviewDueLabel(entry, BASE_MS, false)).toBe('En 30 min');

    const hoursEntry = makeEntry({
      wordId: 'w2',
      nextReviewAt: new Date(BASE_MS + 5 * 3_600_000).toISOString(),
    });
    expect(formatReviewDueLabel(hoursEntry, BASE_MS, false)).toBe('En 5 h');

    const oneDayEntry = makeEntry({
      wordId: 'w3',
      nextReviewAt: new Date(BASE_MS + 24 * 3_600_000).toISOString(),
    });
    expect(formatReviewDueLabel(oneDayEntry, BASE_MS, false)).toBe('En 1 día');

    const multiDayEntry = makeEntry({
      wordId: 'w4',
      nextReviewAt: new Date(BASE_MS + 3 * 24 * 3_600_000).toISOString(),
    });
    expect(formatReviewDueLabel(multiDayEntry, BASE_MS, false)).toBe('En 3 días');
  });
});
