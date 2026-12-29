import { describe, expect, it } from 'vitest';
import { buildWordGlossDictionary } from '../../core/japaneseWordGloss';
import type { GrammarPoint, PracticeCard } from '../../types/app';
import { findLiveDeckExamples, tokensToPlainJa } from './grammarUtils';

function makeCard(
  id: string,
  rank: number,
  fullSentenceJa: string,
  fullSentenceEs: string,
): PracticeCard {
  return {
    id,
    rank,
    sourceGroup: 'custom',
    kanji: '水',
    kana: 'みず',
    commonKanji: true,
    romajiHints: ['mizu'],
    meaningEs: 'agua',
    category: 'Naturaleza',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: fullSentenceEs,
    fullSentenceJa,
    fullSentenceEs,
  };
}

const SAMPLE_CARDS: PracticeCard[] = [
  makeCard('c1', 1, 'これは{水|みず}です。', 'Esto es agua.'),
  makeCard('c2', 2, 'わたしは{本|ほん}を{読|よ}む。', 'Yo leo un libro.'),
  makeCard('c3', 3, '{彼|かれ}は{学生|がくせい}です。', 'Él es estudiante.'),
  makeCard('c4', 4, '{今日|きょう}は{雨|あめ}です。', 'Hoy llueve.'),
  makeCard('c5', 5, '{空|そら}は{青|あお}いです。', 'El cielo es azul.'),
  makeCard('c6', 6, '{水|みず}を{飲|の}みたい。', 'Quiero beber agua.'),
];

const EMPTY_DICT = buildWordGlossDictionary(SAMPLE_CARDS, []);

describe('grammarUtils', () => {
  it('tokensToPlainJa joins token texts', () => {
    expect(tokensToPlainJa([{ text: '水', reading: 'みず' }, { text: 'を飲む' }])).toBe('水を飲む');
  });

  it('findLiveDeckExamples matches particles via segmentation and caps at 4', () => {
    const waPoint: GrammarPoint = {
      id: 'p_wa',
      category: 'particulas_basicas',
      badge: 'は',
      title: 'Tema (は)',
      summaryEs: 'Marca el tema.',
      formula: [],
      explanationEs: '...',
      examples: [],
      deckMatchRegex: 'は',
    };

    const hits = findLiveDeckExamples(waPoint, SAMPLE_CARDS, EMPTY_DICT);
    expect(hits).toHaveLength(4);
    expect(hits.every((h) => (h.matchedRanges?.length ?? 0) > 0)).toBe(true);
  });

  it('findLiveDeckExamples matches regex patterns and handles invalid regex safely', () => {
    const taiPoint: GrammarPoint = {
      id: 'custom_tai',
      category: 'particulas_basicas',
      badge: 'たい',
      title: 'Querer hacer',
      summaryEs: 'Deseo',
      formula: [],
      explanationEs: '...',
      examples: [],
      deckMatchRegex: 'たい',
    };

    const hits = findLiveDeckExamples(taiPoint, SAMPLE_CARDS, EMPTY_DICT);
    expect(hits.map((h) => h.card.id)).toEqual(['c6']);
    expect(hits[0].matchedTokens).toEqual(['たい']);

    expect(
      findLiveDeckExamples({ ...taiPoint, deckMatchRegex: '[invalid' }, SAMPLE_CARDS, EMPTY_DICT),
    ).toEqual([]);
    expect(findLiveDeckExamples(undefined, SAMPLE_CARDS, EMPTY_DICT)).toEqual([]);
  });
});
