import { describe, expect, it } from 'vitest';
import type { PracticeCard } from '../types/app';
import type { KanjiLexicon } from './kanaKanjiDict';
import {
  buildFullSentenceTarget,
  checkFullSentenceMatch,
  checkLiveWordMatch,
  checkWordMatch,
  convertLiveRomaji,
  convertLiveSentenceKanjiBlind,
  convertLiveWordKanjiBlind,
  hasSentenceContext,
  hiraganaToKatakana,
  katakanaToHiragana,
  normalizeAnnotatedJapanese,
  parseFuriganaTokens,
  stripSentencePunctuation,
  stripSentencePunctuationKeepLongVowel,
} from './japaneseInput';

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
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
    ...overrides,
  };
}

function makeTestLexicon(): KanjiLexicon {
  return {
    maxKeyLen: 3,
    entries: new Map([
      [
        'はし',
        {
          candidates: ['橋', '箸', 'はし'],
          autoWord: true,
          autoSentence: true,
          isSingleKana: false,
          isParticleHomophone: false,
          isKanaPreserve: false,
        },
      ],
      [
        'みず',
        {
          candidates: ['水', 'みず'],
          autoWord: true,
          autoSentence: true,
          isSingleKana: false,
          isParticleHomophone: false,
          isKanaPreserve: false,
        },
      ],
      [
        'て',
        {
          candidates: ['手', 'て'],
          autoWord: true,
          autoSentence: true,
          isSingleKana: true,
          isParticleHomophone: false,
          isKanaPreserve: false,
        },
      ],
      [
        'わたし',
        {
          candidates: ['私', 'わたし'],
          autoWord: true,
          autoSentence: true,
          isSingleKana: false,
          isParticleHomophone: false,
          isKanaPreserve: false,
        },
      ],
      [
        'はな',
        {
          candidates: ['花', '鼻', 'はな'],
          autoWord: true,
          autoSentence: true,
          isSingleKana: false,
          isParticleHomophone: false,
          isKanaPreserve: false,
        },
      ],
    ]),
  };
}

describe('kana conversions', () => {
  it('round-trips hiragana and katakana while preserving kanji, ASCII, and long vowel mark', () => {
    expect(hiraganaToKatakana('みずとコーヒー 水ABC')).toBe('ミズトコーヒー 水ABC');
    expect(katakanaToHiragana('ミズトコーヒー 水ABC')).toBe('みずとこーひー 水ABC');
  });
});

describe('convertLiveRomaji', () => {
  it('converts basic syllables, digraphs, sokuon, and n rules', () => {
    expect(convertLiveRomaji('sha')).toEqual({ kana: 'しゃ', pendingRomaji: '', display: 'しゃ' });
    expect(convertLiveRomaji('chitsu')).toEqual({
      kana: 'ちつ',
      pendingRomaji: '',
      display: 'ちつ',
    });
    expect(convertLiveRomaji('kya')).toEqual({ kana: 'きゃ', pendingRomaji: '', display: 'きゃ' });
    expect(convertLiveRomaji('kitte')).toEqual({
      kana: 'きって',
      pendingRomaji: '',
      display: 'きって',
    });
    expect(convertLiveRomaji('matcha')).toEqual({
      kana: 'まっちゃ',
      pendingRomaji: '',
      display: 'まっちゃ',
    });
    expect(convertLiveRomaji('kantan')).toEqual({
      kana: 'かんた',
      pendingRomaji: 'n',
      display: 'かんたn',
    });
    expect(convertLiveRomaji('nn')).toEqual({ kana: 'ん', pendingRomaji: '', display: 'ん' });
  });

  it('keeps incomplete romaji as pendingRomaji and supports katakana target script', () => {
    expect(convertLiveRomaji('nek')).toEqual({ kana: 'ね', pendingRomaji: 'k', display: 'ねk' });
    expect(convertLiveRomaji('ko-hi-', 'katakana')).toEqual({
      kana: 'コーヒー',
      pendingRomaji: '',
      display: 'コーヒー',
    });
  });

  it('preserves spaces, maps ASCII punctuation, and turns "n " into "ん " in sentence mode', () => {
    const res = convertLiveRomaji('san, mizu. ok?!', 'hiragana', true);
    expect(res.kana).toBe('さん、 みず。 おk？！');
    expect(res.pendingRomaji).toBe('');
  });

  it('preserves already-typed kanji and kana mixed with romaji', () => {
    expect(convertLiveRomaji('水wono', 'hiragana')).toEqual({
      kana: '水をの',
      pendingRomaji: '',
      display: '水をの',
    });
  });
});

describe('checkWordMatch and checkLiveWordMatch', () => {
  it('matches hiragana, katakana, acceptedKana, pending n, and direct kanji', () => {
    const card = makeCard({ kanji: '水', kana: 'みず', acceptedKana: ['みづ'] });
    expect(checkWordMatch('みず', card)).toBe(true);
    expect(checkWordMatch('ミズ', card)).toBe(true);
    expect(checkWordMatch('みづ', card)).toBe(true);
    expect(checkWordMatch('やま', card)).toBe(false);

    const hon = makeCard({ kanji: '本', kana: 'ほん' });
    expect(checkLiveWordMatch({ kana: 'ほ', pendingRomaji: 'n' }, hon)).toBe(true);
    expect(checkLiveWordMatch({ kana: 'ほ', pendingRomaji: 'k' }, hon)).toBe(false);
    expect(checkLiveWordMatch({ kana: 'ほん', pendingRomaji: '' }, hon)).toBe(true);
    expect(checkLiveWordMatch({ kana: '水', pendingRomaji: '' }, card, '水')).toBe(true);
    expect(checkLiveWordMatch({ kana: 'みず', pendingRomaji: '' }, card, 'mizu', '水')).toBe(true);
  });
});

describe('normalizeAnnotatedJapanese and parseFuriganaTokens', () => {
  it('cleans malformed AI furigana annotations', () => {
    expect(
      normalizeAnnotatedJapanese('おはようございます{おはようございます|おはようございます}'),
    ).toBe('おはようございます');
    expect(normalizeAnnotatedJapanese('お元気{元気|げんき}')).toBe('お{元気|げんき}');
    expect(normalizeAnnotatedJapanese('こんにちは{こんにちは}')).toBe('こんにちは');
    expect(normalizeAnnotatedJapanese('お元気{げんき}')).toBe('お{元気|げんき}');
    expect(normalizeAnnotatedJapanese('{だれ}')).toBe('だれ');
    expect(normalizeAnnotatedJapanese('{こんにちは|こんにちは}')).toBe('こんにちは');
    expect(normalizeAnnotatedJapanese('{元気|genki}')).toBe('{元気|げんき}');
  });

  it('parses normalized text into plain and furigana tokens', () => {
    expect(parseFuriganaTokens('私は{水|みず}を{飲|の}む')).toEqual([
      { text: '私は' },
      { text: '水', reading: 'みず' },
      { text: 'を' },
      { text: '飲', reading: 'の' },
      { text: 'む' },
    ]);
  });
});

describe('sentence punctuation stripping', () => {
  it('strips or preserves long vowel mark ー accordingly', () => {
    expect(stripSentencePunctuation('「コーヒー」を飲む。')).toBe('コヒを飲む');
    expect(stripSentencePunctuationKeepLongVowel('「コーヒー」を飲む。')).toBe('コーヒーを飲む');
  });
});

describe('full sentence targets and matching', () => {
  it('returns null when card lacks sentence context', () => {
    const bare = makeCard();
    expect(hasSentenceContext(bare)).toBe(false);
    expect(buildFullSentenceTarget(bare)).toBeNull();
  });

  it('builds targets from fullSentenceJa or contextBefore/After and strips highlight brackets', () => {
    const fromFull = makeCard({
      fullSentenceJa: '{私|わたし}は{水|みず}を{飲|の}む。',
      fullSentenceEs: 'Yo bebo [agua].',
    });
    expect(hasSentenceContext(fromFull)).toBe(true);
    const fullTarget = buildFullSentenceTarget(fromFull);
    expect(fullTarget).not.toBeNull();
    expect(fullTarget?.kanjiSentence).toBe('私は水を飲む。');
    expect(fullTarget?.kanaSentence).toBe('わたしはみずをのむ。');
    expect(fullTarget?.cleanEs).toBe('Yo bebo agua.');

    const fromCtx = makeCard({
      kanji: '水',
      kana: 'みず',
      acceptedKana: ['みづ'],
      contextBeforeJa: 'これは',
      contextAfterJa: 'です',
      contextEs: 'Esto es [agua].',
    });
    const ctxTarget = buildFullSentenceTarget(fromCtx);
    expect(ctxTarget).not.toBeNull();
    expect(ctxTarget?.annotatedJa).toBe('これは{水|みず}です');
    expect(ctxTarget?.tokens[1]).toMatchObject({
      text: '水',
      reading: 'みず',
      isTargetWord: true,
      extraAccepted: ['みづ'],
    });
  });

  it('matches pure kana, pure kanji, mixed kanji+kana, katakana, pending n, and acceptedKana', () => {
    const card = makeCard({
      kanji: '水',
      kana: 'みず',
      acceptedKana: ['みづ'],
      contextBeforeJa: 'これは',
      contextAfterJa: 'です',
      contextEs: 'Esto es [agua].',
    });
    const target = buildFullSentenceTarget(card);
    expect(target).not.toBeNull();

    expect(checkFullSentenceMatch({ kana: 'これはみずです', pendingRomaji: '' }, target!)).toBe(
      true,
    );
    expect(checkFullSentenceMatch({ kana: 'これは水です', pendingRomaji: '' }, target!)).toBe(true);
    expect(checkFullSentenceMatch({ kana: 'コレハ水デス！', pendingRomaji: '' }, target!)).toBe(
      true,
    );
    expect(checkFullSentenceMatch({ kana: 'これはみづです', pendingRomaji: '' }, target!)).toBe(
      true,
    );
    expect(checkFullSentenceMatch({ kana: '', pendingRomaji: '' }, target!, 'これは 水 です')).toBe(
      true,
    );
    expect(checkFullSentenceMatch({ kana: 'これはやまです', pendingRomaji: '' }, target!)).toBe(
      false,
    );

    const endWithN = makeCard({
      fullSentenceJa: 'これは{本|ほん}',
      fullSentenceEs: 'Este libro',
    });
    const nTarget = buildFullSentenceTarget(endWithN)!;
    expect(checkFullSentenceMatch({ kana: 'これはほ', pendingRomaji: 'n' }, nTarget)).toBe(true);
  });
});

describe('live kanji blind IME', () => {
  it('converts words in word mode respecting katakana, pendingRomaji, single-kana gating, and wrap-around selection', () => {
    const lexicon = makeTestLexicon();

    expect(
      convertLiveWordKanjiBlind({ kana: 'みず', pendingRomaji: '' }, lexicon, {
        targetScript: 'katakana',
      }).activeIme,
    ).toBeNull();

    expect(
      convertLiveWordKanjiBlind({ kana: 'み', pendingRomaji: 'z' }, lexicon).activeIme,
    ).toBeNull();

    // Single kana gated unless allowSingleKanaAuto or explicit selectedIndex
    expect(
      convertLiveWordKanjiBlind({ kana: 'て', pendingRomaji: '' }, lexicon).activeIme,
    ).toBeNull();
    expect(
      convertLiveWordKanjiBlind({ kana: 'て', pendingRomaji: '' }, lexicon, {
        allowSingleKanaAuto: true,
      }).displayText,
    ).toBe('手');

    // Wrap-around including negative index
    const wrapped = convertLiveWordKanjiBlind({ kana: 'はし', pendingRomaji: '' }, lexicon, {
      selectedIndex: -1,
    });
    expect(wrapped.displayText).toBe('はし');
    expect(wrapped.activeIme?.selectedIndex).toBe(2);
  });

  it('converts sentences keeping particle boundaries and applying homophone overrides', () => {
    const lexicon = makeTestLexicon();

    const sentence = convertLiveSentenceKanjiBlind(
      { kana: 'わたしはみず', pendingRomaji: '' },
      lexicon,
    );
    expect(sentence.displayText).toBe('私は水');

    const particleBoundary = convertLiveSentenceKanjiBlind(
      { kana: 'みずはな', pendingRomaji: '' },
      lexicon,
    );
    expect(particleBoundary.displayText).toContain('水');

    const overridden = convertLiveSentenceKanjiBlind({ kana: 'はし', pendingRomaji: '' }, lexicon, {
      '0:はし': 1,
    });
    expect(overridden.displayText).toBe('箸');
  });
});
