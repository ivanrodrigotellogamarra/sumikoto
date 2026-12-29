import { describe, expect, it } from 'vitest';
import type { CustomDeck, PracticeCard } from '../types/app';
import { buildFullSentenceTarget } from './japaneseInput';
import {
  buildReverseKanjiReadingMap,
  matchVoiceAnswer,
  normalizeSpokenJa,
  textToHiraganaReadings,
} from './japaneseVoiceMatch';

function makeCard(overrides: Partial<PracticeCard> = {}): PracticeCard {
  return {
    id: 'w-1',
    rank: 1,
    sourceGroup: 'core200',
    kana: 'みず',
    kanji: '水',
    commonKanji: true,
    romajiHints: ['mizu'],
    meaningEs: 'agua',
    category: 'basico',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: 'わたしは',
    contextAfterJa: 'をのむ',
    contextEs: 'Yo tomo [agua].',
    fullSentenceJa: '{私|わたし}は{水|みず}を{飲|の}む',
    fullSentenceEs: 'Yo bebo agua.',
    ...overrides,
  };
}

describe('normalizeSpokenJa', () => {
  it('converts katakana to hiragana and strips punctuation and whitespace', () => {
    expect(normalizeSpokenJa('ミズ！')).toBe('みず');
    expect(normalizeSpokenJa(' こんにちは、　世界。 ')).toBe('こんにちは世界');
    expect(normalizeSpokenJa('コーヒー〜')).toBe('こひ');
  });
});

describe('buildReverseKanjiReadingMap', () => {
  it('includes built-in homophones, card readings, acceptedKana, and furigana tokens', () => {
    const card = makeCard({
      kanji: '特訓',
      kana: 'とっくん',
      acceptedKana: ['とくくん'],
      fullSentenceJa: '{毎日|まいにち}{特訓|とっくん}する',
    });
    const customDeck: CustomDeck = {
      id: 'd1',
      name: 'Custom',
      sourceFormat: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      cards: [
        makeCard({
          id: 'c-1',
          kanji: '桜餅',
          kana: 'さくらもち',
          fullSentenceJa: undefined,
        }),
      ],
    };

    const reverseMap = buildReverseKanjiReadingMap([card], [customDeck]);
    expect(reverseMap.get('橋')?.has('はし')).toBe(true);
    expect(reverseMap.get('箸')?.has('はし')).toBe(true);
    expect(reverseMap.get('雨')?.has('あめ')).toBe(true);
    expect(reverseMap.get('特訓')?.has('とっくん')).toBe(true);
    expect(reverseMap.get('特訓')?.has('とくくん')).toBe(true);
    expect(reverseMap.get('毎日')?.has('まいにち')).toBe(true);
    expect(reverseMap.get('桜餅')?.has('さくらもち')).toBe(true);
  });
});

describe('textToHiraganaReadings', () => {
  it('maps kanji via reverseMap/extraPairs, normalizes katakana, and collapses echo repeats', () => {
    const reverseMap = buildReverseKanjiReadingMap([makeCard()]);

    expect(textToHiraganaReadings('ミズ', reverseMap)).toContain('みず');
    expect(textToHiraganaReadings('みずみず', reverseMap)).toContain('みず');
    expect(textToHiraganaReadings('水', reverseMap)).toContain('みず');
    expect(textToHiraganaReadings('謎語', reverseMap, [['謎語', 'なぞご']])).toContain('なぞご');
    expect(textToHiraganaReadings('  。。。  ', reverseMap)).toEqual([]);
  });
});

describe('matchVoiceAnswer', () => {
  it('filters empty or single noise kana against multi-char targets, but not 1-char targets', () => {
    const mizu = makeCard();
    const reverseMap = buildReverseKanjiReadingMap([mizu]);

    expect(
      matchVoiceAnswer({
        heardText: '   ',
        card: mizu,
        isSentenceMode: false,
        sentenceTarget: null,
        reverseMap,
      }),
    ).toEqual({ matched: false, isNoise: true, normalizedHeard: '', matchedDisplay: '' });

    expect(
      matchVoiceAnswer({
        heardText: 'あ',
        card: mizu,
        isSentenceMode: false,
        sentenceTarget: null,
        reverseMap,
      }).isNoise,
    ).toBe(true);

    expect(
      matchVoiceAnswer({
        heardText: 'ん',
        card: mizu,
        isSentenceMode: false,
        sentenceTarget: null,
        reverseMap,
      }).isNoise,
    ).toBe(true);

    const eye = makeCard({ kanji: '目', kana: 'め' });
    const eyeRes = matchVoiceAnswer({
      heardText: 'あ',
      card: eye,
      isSentenceMode: false,
      sentenceTarget: null,
      reverseMap,
    });
    expect(eyeRes.isNoise).toBe(false);
    expect(eyeRes.matched).toBe(false);
  });

  it('matches word mode variants including echoes, katakana, homophones, acceptedKana, and phonetic particles', () => {
    const bridge = makeCard({ kanji: '橋', kana: 'はし', acceptedKana: ['はっし'] });
    const water = makeCard({ kanji: '水', kana: 'みず' });
    const particleWord = makeCard({ kanji: '今日は', kana: 'きょうは' });
    const reverseMap = buildReverseKanjiReadingMap([bridge, water, particleWord]);

    expect(
      matchVoiceAnswer({
        heardText: 'みずみず',
        card: water,
        isSentenceMode: false,
        sentenceTarget: null,
        reverseMap,
      }).matched,
    ).toBe(true);

    expect(
      matchVoiceAnswer({
        heardText: 'ミズ',
        card: water,
        isSentenceMode: false,
        sentenceTarget: null,
        reverseMap,
      }).matched,
    ).toBe(true);

    // Homophone kanji from STT: 箸 (chopsticks) matches 橋 (bridge) via はし
    const homo = matchVoiceAnswer({
      heardText: '箸',
      card: bridge,
      isSentenceMode: false,
      sentenceTarget: null,
      reverseMap,
    });
    expect(homo.matched).toBe(true);
    expect(homo.matchedDisplay).toBe('橋');

    expect(
      matchVoiceAnswer({
        heardText: 'はっし',
        card: bridge,
        isSentenceMode: false,
        sentenceTarget: null,
        reverseMap,
      }).matched,
    ).toBe(true);

    expect(
      matchVoiceAnswer({
        heardText: 'きょうわ',
        card: particleWord,
        isSentenceMode: false,
        sentenceTarget: null,
        reverseMap,
      }).matched,
    ).toBe(true);

    const miss = matchVoiceAnswer({
      heardText: 'やま',
      card: water,
      isSentenceMode: false,
      sentenceTarget: null,
      reverseMap,
    });
    expect(miss.matched).toBe(false);
    expect(miss.isNoise).toBe(false);
  });

  it('matches sentence mode with exact text, homophones, phonetic particles, and high-similarity long text', () => {
    const longCard = makeCard({
      fullSentenceJa:
        '{今日|きょう}は{学校|がっこう}で{日本語|にほんご}を{勉強|べんきょう}しました。',
      fullSentenceEs: 'Hoy estudié japonés en la escuela.',
    });
    const waterCard = makeCard({
      fullSentenceJa: '{私|わたし}は{水|みず}を{飲|の}む',
    });
    const waterTarget = buildFullSentenceTarget(waterCard);
    const longTarget = buildFullSentenceTarget(longCard);
    const reverseMap = buildReverseKanjiReadingMap([waterCard, longCard]);

    expect(waterTarget).not.toBeNull();
    expect(longTarget).not.toBeNull();

    // Exact kanji
    expect(
      matchVoiceAnswer({
        heardText: '私は水を飲む',
        card: waterCard,
        isSentenceMode: true,
        sentenceTarget: waterTarget,
        reverseMap,
      }).matched,
    ).toBe(true);

    // Phonetic particles: は -> わ, を -> お
    expect(
      matchVoiceAnswer({
        heardText: 'わたしわみずおのむ',
        card: waterCard,
        isSentenceMode: true,
        sentenceTarget: waterTarget,
        reverseMap,
      }).matched,
    ).toBe(true);

    // High similarity (>= 0.92 Levenshtein) on long sentence (1-char slip out of 18 chars)
    expect(
      matchVoiceAnswer({
        heardText: 'きょうはがっこうでにほんごをべんきょうしましだ',
        card: longCard,
        isSentenceMode: true,
        sentenceTarget: longTarget,
        reverseMap,
      }).matched,
    ).toBe(true);

    // Unrelated sentence rejected
    const wrong = matchVoiceAnswer({
      heardText: 'あしたはあめです',
      card: waterCard,
      isSentenceMode: true,
      sentenceTarget: waterTarget,
      reverseMap,
    });
    expect(wrong.matched).toBe(false);
    expect(wrong.isNoise).toBe(false);
  });
});
