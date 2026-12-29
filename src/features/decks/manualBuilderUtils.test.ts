import { describe, expect, it } from 'vitest';
import {
  buildFinalizedCustomDeck,
  buildSafeMatchRegex,
  emptyCardDraft,
  emptyGrammarDraft,
  formulaPartsToText,
  isCardDraftValid,
  isGrammarDraftValid,
  parseFormulaText,
} from './manualBuilderUtils';

describe('manualBuilderUtils', () => {
  it('round-trips formula text with highlighted bracket tokens', () => {
    const parts = parseFormulaText('Raíz + [たい] です');
    expect(parts).toEqual([
      { text: 'Raíz +' },
      { text: 'たい', highlight: true },
      { text: 'です' },
    ]);
    expect(formulaPartsToText(parts)).toBe('Raíz + [たい] です');
    expect(parseFormulaText('   ')).toEqual([]);
  });

  it('validates card and grammar drafts and builds safe regexes', () => {
    const card = emptyCardDraft();
    expect(isCardDraftValid(card)).toBe(false);
    expect(isCardDraftValid({ ...card, kanji: '水', meaningEs: 'agua' })).toBe(true);

    const gram = emptyGrammarDraft();
    expect(isGrammarDraftValid(gram)).toBe(false);
    expect(isGrammarDraftValid({ ...gram, badge: '〜たい', explanationEs: 'Deseo' })).toBe(true);

    expect(buildSafeMatchRegex('〜たい')).toBe('たい');
    expect(buildSafeMatchRegex('  〜  ')).toBe('(?!x)x');
    expect(buildSafeMatchRegex('a+b?')).toBe('a\\+b\\?');
  });

  it('buildFinalizedCustomDeck converts furigana, splits cloze sentences, and injects quiz answer', () => {
    const card = {
      ...emptyCardDraft(),
      kanji: '食[た]べる',
      meaningEs: 'comer',
      sentenceJa: '{毎日|まいにち}りんごを食べる。',
      sentenceEs: 'Todos los días como una manzana.',
    };
    const invalidCard = emptyCardDraft();
    const gram = {
      ...emptyGrammarDraft(),
      badge: '〜たい',
      title: 'Querer hacer',
      formulaText: 'V + [たい]',
      explanationEs: 'Expresa deseo personal.',
      exampleJa: '水[みず]を飲みたい。',
      exampleEs: 'Quiero beber agua.',
      quizBeforeJa: 'りんごを食べ',
      quizAfterJa: 'です。',
      quizOptionsText: 'て, ない',
      quizAnswer: 'たい',
    };

    const deck = buildFinalizedCustomDeck({
      deckName: 'Viaje',
      deckDescription: 'Frases útiles',
      cardDrafts: [card, invalidCard],
      grammarDrafts: [gram],
    });

    expect(deck.name).toBe('Viaje');
    expect(deck.sourceFormat).toBe('manual');
    expect(deck.cards).toHaveLength(1);
    expect(deck.cards[0].kanji).toBe('食べる');
    expect(deck.cards[0].kana).toBe('たべる');
    expect(deck.cards[0].fullSentenceJa).toContain('{毎日|まいにち}');

    expect(deck.grammarPoints).toHaveLength(1);
    const gp = deck.grammarPoints![0];
    expect(gp.deckMatchRegex).toBe('たい');
    expect(gp.examples[0].annotatedJa).toBe('{水|みず}を飲みたい。');
    expect(gp.quiz?.options).toEqual(['たい', 'て', 'ない']);
    expect(gp.quiz?.answer).toBe('たい');
  });
});
