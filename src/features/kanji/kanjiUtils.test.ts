import { describe, expect, it } from 'vitest';
import type { PracticeCard } from '../../types/app';
import { filterKanjiCards, groupKanjiCardsIntoBlocks } from './kanjiUtils';

function makeCard(overrides: Partial<PracticeCard> & { id: string; rank: number }): PracticeCard {
  return {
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
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
    ...overrides,
  };
}

const CARDS: PracticeCard[] = [
  makeCard({
    id: 'c1',
    rank: 1,
    kanji: '水',
    kana: 'みず',
    romajiHints: ['mizu'],
    meaningEs: 'agua',
  }),
  makeCard({ id: 'c2', rank: 2, kanji: '火', kana: 'ひ', romajiHints: ['hi'], meaningEs: 'fuego' }),
  makeCard({
    id: 'c3',
    rank: 3,
    kanji: '電',
    kana: 'でん',
    romajiHints: ['den'],
    meaningEs: 'eléctrico',
  }),
  makeCard({
    id: 'c4',
    rank: 4,
    kanji: '山',
    kana: 'やま',
    romajiHints: ['yama'],
    meaningEs: 'montaña',
  }),
  makeCard({
    id: 'c5',
    rank: 5,
    kanji: '川',
    kana: 'かわ',
    romajiHints: ['kawa'],
    meaningEs: 'río',
  }),
  makeCard({ id: 'c6', rank: 6, kanji: '木', kana: 'き', romajiHints: ['ki'], meaningEs: 'árbol' }),
];

describe('kanjiUtils', () => {
  it('filters by scope, numeric bounds, search range, single rank, folded text, and ja/romaji', () => {
    const base = {
      scope: 'all' as const,
      searchQuery: '',
      rangeFrom: '',
      rangeTo: '',
      selectedSet: new Set(['c2']),
      masteredSet: new Set(['c1', 'c3']),
    };

    expect(filterKanjiCards(CARDS, { ...base, scope: 'selected' }).map((c) => c.id)).toEqual([
      'c2',
    ]);
    expect(filterKanjiCards(CARDS, { ...base, scope: 'learned' }).map((c) => c.id)).toEqual([
      'c1',
      'c3',
    ]);
    expect(filterKanjiCards(CARDS, { ...base, scope: 'unlearned' }).map((c) => c.id)).toEqual([
      'c2',
      'c4',
      'c5',
      'c6',
    ]);
    expect(
      filterKanjiCards(CARDS, { ...base, rangeFrom: '4', rangeTo: '2' }).map((c) => c.id),
    ).toEqual(['c2', 'c3', 'c4']);
    expect(filterKanjiCards(CARDS, { ...base, searchQuery: '1-3' }).map((c) => c.id)).toEqual([
      'c1',
      'c2',
      'c3',
    ]);
    expect(filterKanjiCards(CARDS, { ...base, searchQuery: '#2' }).map((c) => c.id)).toEqual([
      'c2',
    ]);
    expect(filterKanjiCards(CARDS, { ...base, searchQuery: 'electrico' }).map((c) => c.id)).toEqual(
      ['c3'],
    );
    expect(filterKanjiCards(CARDS, { ...base, searchQuery: 'yama' }).map((c) => c.id)).toEqual([
      'c4',
    ]);
    expect(filterKanjiCards(CARDS, { ...base, searchQuery: 'かわ' }).map((c) => c.id)).toEqual([
      'c5',
    ]);
    expect(filterKanjiCards(CARDS, { ...base, searchQuery: '木' }).map((c) => c.id)).toEqual([
      'c6',
    ]);
  });

  it('groups cards sorted by rank into blocks', () => {
    const blocks = groupKanjiCardsIntoBlocks([...CARDS].reverse(), 5);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({
      blockIndex: 0,
      blockNumber: 1,
      rangeStart: 1,
      rangeEnd: 5,
    });
    expect(blocks[0].cards).toHaveLength(5);
    expect(blocks[1]).toMatchObject({
      blockIndex: 1,
      blockNumber: 2,
      rangeStart: 6,
      rangeEnd: 6,
    });
    expect(blocks[1].cards.map((c) => c.id)).toEqual(['c6']);
  });
});
