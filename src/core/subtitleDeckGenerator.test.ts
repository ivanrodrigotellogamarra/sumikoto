import { describe, expect, it } from 'vitest';
import type { PracticeCard, SrsProgressMap, SubtitleHistoryLine, WordSrsEntry } from '../types/app';
import {
  buildCustomDeckFromParsed,
  buildSubtitleDeckPrompt,
  collectKnownVocabularyKeys,
  detectSubtitleDeckChatIntent,
  parseGeneratedDeckFromAiText,
} from './subtitleDeckGenerator';

const BASE_ISO = '2026-01-01T00:00:00.000Z';

function makeCard(rank: number, overrides: Partial<PracticeCard> = {}): PracticeCard {
  return {
    id: `c-${rank}`,
    rank,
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

function makeEntry(overrides: Partial<WordSrsEntry> & { wordId: string }): WordSrsEntry {
  return {
    status: 'mastered',
    box: 6,
    streak: 5,
    correctCount: 5,
    wrongCount: 0,
    discoveredInGame: true,
    lastReviewedAt: BASE_ISO,
    nextReviewAt: BASE_ISO,
    cardInterval: 15,
    dueAtStep: 15,
    difficulty: 0.2,
    lapses: 0,
    cleanStreak: 5,
    srsLevel: 5,
    wordModeLevel: 5,
    sentenceModeLevel: 5,
    wordInterval: 15,
    wordDueAtStep: 15,
    wordZeroFails: 0,
    sentenceZeroFails: 0,
    masteredFailCount: 0,
    wordMaxClears: 3,
    sentenceMaxClears: 3,
    wordTimeSrs: true,
    sentenceTimeSrs: true,
    timeSrsStage: 1,
    timeSrsFailCount: 0,
    wordIntroSeen: true,
    sentenceIntroSeen: true,
    ...overrides,
  };
}

function makeLine(idx: number, textJa: string): SubtitleHistoryLine {
  return { id: `l-${idx}`, textJa, capturedAt: BASE_ISO };
}

describe('detectSubtitleDeckChatIntent', () => {
  it('detects subtitle/video/anime deck requests and ignores unrelated chat', () => {
    expect(detectSubtitleDeckChatIntent('hazme un mazo con los subtítulos del anime')).toBe(true);
    expect(detectSubtitleDeckChatIntent('crea tarjetas desde el historial del video')).toBe(true);
    expect(detectSubtitleDeckChatIntent('mazo de los subtítulos')).toBe(true);
    expect(detectSubtitleDeckChatIntent('')).toBe(false);
    expect(detectSubtitleDeckChatIntent('¿cómo se dice agua en japonés?')).toBe(false);
  });
});

describe('collectKnownVocabularyKeys', () => {
  it('collects normalized keys and deduplicated labels only from mastered entries', () => {
    const cards = [
      makeCard(1, { kanji: '水', kana: 'みず', acceptedKana: ['ミヅ'] }),
      makeCard(2, { kanji: '水', kana: 'みず' }), // duplicate label
      makeCard(3, { kanji: '山', kana: 'やま' }), // learning -> ignored
      makeCard(4, { kanji: '火', kana: 'ひ' }), // trouble -> ignored
      makeCard(5, { kanji: '空', kana: 'そら' }), // unseen -> ignored
    ];
    const srsMap: SrsProgressMap = {
      'c-1': makeEntry({ wordId: 'c-1', status: 'mastered' }),
      'c-2': makeEntry({ wordId: 'c-2', status: 'mastered' }),
      'c-3': makeEntry({ wordId: 'c-3', status: 'learning' }),
      'c-4': makeEntry({ wordId: 'c-4', status: 'trouble' }),
    };

    const { masteredKeys, masteredLabels } = collectKnownVocabularyKeys(cards, srsMap);
    expect(masteredKeys.has('水')).toBe(true);
    expect(masteredKeys.has('みず')).toBe(true);
    expect(masteredKeys.has('みづ')).toBe(true);
    expect(masteredKeys.has('山')).toBe(false);
    expect(masteredKeys.has('火')).toBe(false);
    expect(masteredKeys.has('空')).toBe(false);
    expect(masteredLabels).toEqual(['水(みず)']);
  });
});

describe('buildSubtitleDeckPrompt', () => {
  it('clamps maxWords to 5..40, keeps last 120 lines, and reflects options', () => {
    const lines = Array.from({ length: 130 }, (_, i) => makeLine(i + 1, `行${i + 1}`));
    const promptWith = buildSubtitleDeckPrompt(lines, {
      deckNameHint: 'Anime Ep 1',
      excludeMastered: true,
      masteredLabels: ['水(みず)'],
      includeGrammar: true,
      maxWords: 200,
    });
    expect(promptWith).toContain('Anime Ep 1');
    expect(promptWith).toContain('hasta 40 palabras');
    expect(promptWith).toContain('EXCLUYE cualquier palabra que el estudiante YA DOMINA: 水(みず)');
    expect(promptWith).toContain('1. 行11');
    expect(promptWith).toContain('120. 行130');
    expect(promptWith).not.toContain('行10\n');
    expect(promptWith).toContain('0 y 5 "grammarPoints"');

    const promptWithout = buildSubtitleDeckPrompt([makeLine(1, 'テスト')], {
      excludeMastered: false,
      masteredLabels: ['水(みず)'],
      includeGrammar: false,
      maxWords: 1,
    });
    expect(promptWithout).toContain('hasta 5 palabras');
    expect(promptWithout).toContain('aunque el estudiante ya las domine');
    expect(promptWithout).toContain('Deja "grammarPoints" como []');
  });
});

describe('parseGeneratedDeckFromAiText and buildCustomDeckFromParsed', () => {
  it('returns null for empty, invalid, or empty-cards payloads', () => {
    const opts = {
      fallbackTitle: 'Fallback',
      masteredKeys: new Set<string>(),
      excludeMastered: false,
      includeGrammar: true,
    };
    expect(parseGeneratedDeckFromAiText('', opts)).toBeNull();
    expect(parseGeneratedDeckFromAiText('no json here', opts)).toBeNull();
    expect(parseGeneratedDeckFromAiText('{"deckName":"X","cards":[]}', opts)).toBeNull();
  });

  it('parses fenced JSON with trailing commas, skips particles, deduplicates, excludes mastered, and validates grammar', () => {
    const raw = `\`\`\`json
{
  "deckName": "Episodio 1",
  "cards": [
    { "kanji": "は", "kana": "は", "meaningEs": "partícula" },
    { "kanji": "水", "kana": "みず", "meaningEs": "agua" },
    { "kanji": "コーヒー", "kana": "コーヒー", "meaningEs": "café", "sentenceJa": "お元気{げんき}", "sentenceEs": "Hola", },
    { "kanji": "コーヒー", "kana": "コーヒー", "meaningEs": "café duplicado" },
  ],
  "grammarPoints": [
    { "category": "invalid_cat", "badge": "〜てみる", "title": "Probar", "explanationEs": "Intentar algo", "exampleJa": "{食|た}べてみる", "exampleEs": "Probar a comer" },
    { "category": "conectores", "badge": "から", "title": "G2", "explanationEs": "Porque" },
    { "category": "conectores", "badge": "ので", "title": "G3", "explanationEs": "Ya que" },
    { "category": "conectores", "badge": "けど", "title": "G4", "explanationEs": "Pero" },
    { "category": "conectores", "badge": "のに", "title": "G5", "explanationEs": "Aunque" },
    { "category": "conectores", "badge": "なら", "title": "G6", "explanationEs": "Sobrepasa tope" },
  ],
}
\`\`\``;

    const parsed = parseGeneratedDeckFromAiText(raw, {
      fallbackTitle: 'Fallback',
      masteredKeys: new Set(['水', 'みず']),
      excludeMastered: true,
      includeGrammar: true,
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.deckName).toBe('Episodio 1');
    expect(parsed?.excludedMasteredCount).toBe(1);
    expect(parsed?.cards).toHaveLength(1);
    expect(parsed?.cards[0].kanji).toBe('コーヒー');
    expect(parsed?.cards[0].script).toBe('katakana');
    expect(parsed?.cards[0].fullSentenceJa).toBe('お{元気|げんき}');
    expect(parsed?.cards[0].acceptedKana).toEqual(['コーヒー', 'こーひー']);
    expect(parsed?.grammarPoints).toHaveLength(5);
    expect(parsed?.grammarPoints[0].category).toBe('verbos_tiempos');

    const included = parseGeneratedDeckFromAiText(raw, {
      fallbackTitle: 'Fallback',
      masteredKeys: new Set(['水', 'みず']),
      excludeMastered: false,
      includeGrammar: false,
    });
    expect(included?.excludedMasteredCount).toBe(0);
    expect(included?.cards).toHaveLength(2);
    expect(included?.grammarPoints).toEqual([]);
  });

  it('recovers objects from truncated JSON output', () => {
    const truncated =
      '{"deckName":"Cortado","cards":[{"kanji":"猫","kana":"ねこ","meaningEs":"gato"},{"kanji":"犬","kana":"いぬ","meaningEs":"perro"}';
    const parsed = parseGeneratedDeckFromAiText(truncated, {
      fallbackTitle: 'Fallback',
      masteredKeys: new Set(),
      excludeMastered: false,
      includeGrammar: false,
    });
    expect(parsed?.deckName).toBe('Cortado');
    expect(parsed?.cards.map((c) => c.kanji)).toEqual(['猫', '犬']);
  });

  it('builds a filtered and re-ranked CustomDeck with fallback name and optional grammarPoints', () => {
    const parsed = parseGeneratedDeckFromAiText(
      JSON.stringify({
        deckName: 'Base',
        cards: [
          { kanji: '猫', kana: 'ねこ', meaningEs: 'gato' },
          { kanji: '犬', kana: 'いぬ', meaningEs: 'perro' },
        ],
        grammarPoints: [],
      }),
      {
        fallbackTitle: 'Fallback',
        masteredKeys: new Set(),
        excludeMastered: false,
        includeGrammar: true,
      },
    )!;

    const deck = buildCustomDeckFromParsed(parsed, [parsed.cards[1].id], '   ');
    expect(deck.name).toBe('Base');
    expect(deck.cards).toHaveLength(1);
    expect(deck.cards[0].kanji).toBe('犬');
    expect(deck.cards[0].rank).toBe(1);
    expect(deck.grammarPoints).toBeUndefined();
  });
});
