import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../../core/storage';
import type { AppOptions, PracticeCard } from '../../types/app';
import {
  buildDeck,
  buildEligiblePool,
  computeClozeBlankText,
  formatIntervalFeedbackHint,
  isEditableTarget,
  pruneSentenceImeOverrides,
  sanitizePromptNote,
  shouldShowCardFurigana,
} from './practiceUtils';

function makeCard(overrides: Partial<PracticeCard> = {}): PracticeCard {
  return {
    id: 'w1',
    rank: 1,
    sourceGroup: 'core200',
    kana: 'みず',
    kanji: '水',
    commonKanji: true,
    romajiHints: ['mizu'],
    meaningEs: 'agua',
    category: 'Naturaleza',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '{冷|つめ}たい',
    contextAfterJa: 'を{飲|の}む。',
    contextEs: 'Bebo [agua] fría.',
    fullSentenceJa: '{冷|つめ}たい{水|みず}を{飲|の}む。',
    fullSentenceEs: 'Bebo agua fría.',
    ...overrides,
  };
}

function makeOptions(overrides: Partial<AppOptions> = {}): AppOptions {
  return {
    ...DEFAULT_OPTIONS,
    practiceMode: 'word',
    deckScope: 'all',
    orderMode: 'sequential',
    roundSize: 20,
    ...overrides,
  };
}

describe('buildEligiblePool & buildDeck', () => {
  const cards: PracticeCard[] = [
    makeCard({
      id: 'c2',
      rank: 2,
      sourceGroup: 'core200',
      wordKind: 'concrete',
      homophoneGroup: 'g1',
    }),
    makeCard({
      id: 'c1',
      rank: 1,
      sourceGroup: 'context_extra',
      wordKind: 'abstract',
      contextBeforeJa: '',
      contextAfterJa: '',
      fullSentenceJa: '',
    }),
    makeCard({ id: 'c3', rank: 3, sourceGroup: 'core200', wordKind: 'abstract' }),
  ];

  it('filters by sentence requirement, custom IDs, deck scopes, and sorts by rank', () => {
    expect(
      buildEligiblePool(cards, makeOptions({ practiceMode: 'cloze' }), 'builtin').map((c) => c.id),
    ).toEqual(['c2', 'c3']);
    expect(
      buildEligiblePool(cards, makeOptions({ deckScope: 'core200' }), 'builtin').map((c) => c.id),
    ).toEqual(['c2', 'c3']);
    expect(
      buildEligiblePool(cards, makeOptions({ deckScope: 'extras' }), 'builtin').map((c) => c.id),
    ).toEqual(['c1']);
    expect(
      buildEligiblePool(cards, makeOptions({ deckScope: 'concrete' }), 'builtin').map((c) => c.id),
    ).toEqual(['c2']);
    expect(
      buildEligiblePool(cards, makeOptions({ deckScope: 'abstract' }), 'builtin').map((c) => c.id),
    ).toEqual(['c1', 'c3']);
    expect(
      buildEligiblePool(cards, makeOptions({ deckScope: 'homophones' }), 'builtin').map(
        (c) => c.id,
      ),
    ).toEqual(['c2']);
    expect(
      buildEligiblePool(cards, makeOptions(), 'builtin', ['c3', 'c1']).map((c) => c.id),
    ).toEqual(['c1', 'c3']);
  });

  it('respects roundSize limit, unlimited roundSize=0, and forceShuffle', () => {
    expect(buildDeck(cards, makeOptions({ roundSize: 20 }), 'builtin').map((c) => c.id)).toEqual([
      'c1',
      'c2',
      'c3',
    ]);
    expect(buildDeck(cards, makeOptions({ roundSize: 0 }), 'builtin')).toHaveLength(3);
    expect(buildDeck(cards, makeOptions({ roundSize: 20 }), 'builtin', true)).toHaveLength(3);
  });
});

describe('sanitizePromptNote', () => {
  it('strips Japanese text, orphaned "lectura", matching romajiHints, and empty parens', () => {
    const card = makeCard({ romajiHints: ['mizu', 'omizu'] });
    expect(sanitizePromptNote(undefined, card)).toBe('');
    expect(sanitizePromptNote('Se refiere al líquido frío (水 / みず)', card)).toBe(
      'Se refiere al líquido frío',
    );
    expect(sanitizePromptNote('lectura みず, bebida diaria (Mízū)', card)).toBe('bebida diaria');
  });
});

describe('shouldShowCardFurigana & computeClozeBlankText & isEditableTarget', () => {
  const card = makeCard({ id: 'w1', kana: 'たべる' });

  it('evaluates furigana visibility for all difficulty modes', () => {
    expect(shouldShowCardFurigana({ furigana: 'always' }, null, card, 'typing')).toBe(true);
    expect(shouldShowCardFurigana({ furigana: 'never' }, null, card, 'transformed')).toBe(false);
    expect(
      shouldShowCardFurigana({ furigana: 'unmastered' }, { learnedWords: ['w1'] }, card, 'typing'),
    ).toBe(false);
    expect(
      shouldShowCardFurigana({ furigana: 'unmastered' }, { learnedWords: [] }, card, 'typing'),
    ).toBe(true);
    expect(shouldShowCardFurigana({ furigana: 'custom' }, null, card, 'typing')).toBe(false);
    expect(shouldShowCardFurigana({ furigana: 'custom' }, null, card, 'transformed')).toBe(true);
  });

  it('computes cloze blank width and detects editable DOM targets', () => {
    expect(computeClozeBlankText(card, false)).toBe('＿＿＿');
    expect(computeClozeBlankText(card, true)).toBe('＿＿');
    expect(computeClozeBlankText(makeCard({ kana: 'あいうえおかきく' }), false)).toBe(
      '＿＿＿＿＿＿',
    );

    const input = document.createElement('input');
    const div = document.createElement('div');
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(div)).toBeFalsy();
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe('pruneSentenceImeOverrides', () => {
  it('keeps still-matching spans and drops invalidated ones', () => {
    const prev = { '0:みず': 1, '3:のむ': 2, badkey: 0 };
    expect(pruneSentenceImeOverrides(prev, 'みずをたべる')).toEqual({ '0:みず': 1 });
    expect(pruneSentenceImeOverrides({}, 'みず')).toEqual({});
  });
});

describe('formatIntervalFeedbackHint', () => {
  const baseBlockCtx = {
    blockNumber: 1,
    blockCardIds: ['w1', 'w2'],
    blockHasSentenceMap: { w1: true, w2: true },
    poolSize: 10,
  };

  it('formats first encounter, time SRS pass/fail/demotion, and adaptive messages', () => {
    expect(
      formatIntervalFeedbackHint({
        isFirstEncounter: true,
        isTimeSrsSession: false,
        isAdaptiveMode: true,
        isSentenceMode: false,
        isCorrect: true,
        attemptsUsed: 0,
        wasMastered: false,
        wasInTimeSrs: false,
        hasSentence: true,
        updated: { status: 'learning', cardInterval: 4 } as never,
        nextSrs: {},
        blockCtx: baseBlockCtx,
      }),
    ).toEqual({
      hint: 'Primera vez aprendida · En 4 palabras la recordarás sin ayuda',
      shouldRequeueCard: false,
    });

    expect(
      formatIntervalFeedbackHint({
        isFirstEncounter: true,
        isTimeSrsSession: false,
        isAdaptiveMode: true,
        isSentenceMode: false,
        isCorrect: false,
        attemptsUsed: 2,
        wasMastered: false,
        wasInTimeSrs: false,
        hasSentence: true,
        updated: { status: 'trouble', cardInterval: 3 } as never,
        nextSrs: {},
        blockCtx: baseBlockCtx,
      }),
    ).toEqual({
      hint: 'Primera vez marcada como difícil · vuelve en 3 palabras',
      shouldRequeueCard: false,
    });

    const nowMs = Date.parse('2026-01-01T12:00:00.000Z');
    const srsFail = formatIntervalFeedbackHint({
      isFirstEncounter: false,
      isTimeSrsSession: true,
      isAdaptiveMode: false,
      isSentenceMode: false,
      isCorrect: false,
      attemptsUsed: 1,
      wasMastered: true,
      wasInTimeSrs: true,
      hasSentence: true,
      updated: {
        wordTimeSrs: true,
        timeSrsFailCount: 1,
        timeSrsDueAt: '2026-01-01T12:10:00.000Z',
      } as never,
      nextSrs: {},
      blockCtx: null,
      nowMs,
    });
    expect(srsFail.shouldRequeueCard).toBe(true);
    expect(srsFail.hint).toContain('1/3 fallos');

    const srsDemoted = formatIntervalFeedbackHint({
      isFirstEncounter: false,
      isTimeSrsSession: true,
      isAdaptiveMode: false,
      isSentenceMode: false,
      isCorrect: false,
      attemptsUsed: 1,
      wasMastered: true,
      wasInTimeSrs: true,
      hasSentence: true,
      updated: { wordTimeSrs: false, sentenceTimeSrs: false } as never,
      nextSrs: {},
      blockCtx: null,
    });
    expect(srsDemoted.hint).toContain('3 fallos seguidos');

    const graduated = formatIntervalFeedbackHint({
      isFirstEncounter: false,
      isTimeSrsSession: false,
      isAdaptiveMode: true,
      isSentenceMode: false,
      isCorrect: true,
      attemptsUsed: 0,
      wasMastered: true,
      wasInTimeSrs: false,
      hasSentence: true,
      updated: {
        status: 'mastered',
        cardInterval: 15,
        wordModeLevel: 5,
        wordTimeSrs: true,
      } as never,
      nextSrs: {},
      blockCtx: baseBlockCtx,
    });
    expect(graduated.hint).toContain('Graduada a REPASO SRS');

    const blockMastered = formatIntervalFeedbackHint({
      isFirstEncounter: false,
      isTimeSrsSession: false,
      isAdaptiveMode: true,
      isSentenceMode: false,
      isCorrect: true,
      attemptsUsed: 0,
      wasMastered: false,
      wasInTimeSrs: false,
      hasSentence: true,
      updated: { status: 'mastered', cardInterval: 15, wordModeLevel: 5 } as never,
      nextSrs: {},
      blockCtx: baseBlockCtx,
    });
    expect(blockMastered.hint).toContain('¡Bloque 1 dominado!');

    const normalLevel = formatIntervalFeedbackHint({
      isFirstEncounter: false,
      isTimeSrsSession: false,
      isAdaptiveMode: true,
      isSentenceMode: false,
      isCorrect: true,
      attemptsUsed: 0,
      wasMastered: false,
      wasInTimeSrs: false,
      hasSentence: true,
      updated: { status: 'learning', cardInterval: 6, wordModeLevel: 2 } as never,
      nextSrs: {},
      blockCtx: baseBlockCtx,
    });
    expect(normalLevel.hint).toBe('Nivel 2/5 · Próximo repaso en 6 palabras');
  });
});
