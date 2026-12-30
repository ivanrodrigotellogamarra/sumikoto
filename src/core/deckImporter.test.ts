import { describe, expect, it } from 'vitest';
import type { CustomDeck } from '../types/app';
import {
  EMPTY_COLUMN_MAPPING,
  autoDetectMapping,
  buildCardsFromRows,
  convertAnkiFurigana,
  createDeckCsvTemplate,
  createDeckJsonTemplate,
  exportDeckToJson,
  parseDelimitedText,
  parseJsonDeck,
  splitSentenceForCloze,
  stripHtmlAndAnkiNoise,
} from './deckImporter';

describe('stripHtmlAndAnkiNoise and convertAnkiFurigana', () => {
  it('strips sound tags, HTML tags, decodes entities, and normalizes whitespace', () => {
    expect(stripHtmlAndAnkiNoise('')).toBe('');
    expect(
      stripHtmlAndAnkiNoise(
        '<div>[sound:abc.mp3]Hola&nbsp;&amp;&nbsp;&lt;mundo&gt; &quot;OK&quot; &#39;1&#39;<br/>fin</div>',
      ),
    ).toBe('Hola & <mundo> "OK" \'1\' fin');
  });

  it('converts Anki furigana notation to Sumikoto braces while removing HTML/sound noise', () => {
    expect(convertAnkiFurigana('<span>毎日[まいにち]りんごを食[た]べる[sound:x.mp3]</span>')).toBe(
      '{毎日|まいにち}りんごを{食|た}べる',
    );
  });
});

describe('parseDelimitedText', () => {
  it('auto-detects tab, semicolon, and comma delimiters, strips BOM, and skips comments/empty lines', () => {
    const tsv = parseDelimitedText('\uFEFF# comment\r\nkanji\tkana\tmeaning\r\n\r\n水\tみず\tagua');
    expect(tsv.delimiter).toBe('\t');
    expect(tsv.rows).toEqual([
      ['kanji', 'kana', 'meaning'],
      ['水', 'みず', 'agua'],
    ]);

    const semi = parseDelimitedText('a;b;c\n1;2;3');
    expect(semi.delimiter).toBe(';');
    expect(semi.rows).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);

    const csv = parseDelimitedText('a,b,c\n"uno, dos","dijo ""hola""",3');
    expect(csv.delimiter).toBe(',');
    expect(csv.rows).toEqual([
      ['a', 'b', 'c'],
      ['uno, dos', 'dijo "hola"', '3'],
    ]);

    const forced = parseDelimitedText('a,b;c', ';');
    expect(forced.delimiter).toBe(';');
    expect(forced.rows).toEqual([['a,b', 'c']]);
  });
});

describe('autoDetectMapping', () => {
  it('recognizes Spanish and English column headers', () => {
    const mapping = autoDetectMapping([
      'Kanji',
      'Lectura',
      'Significado',
      'Oración JA',
      'Traducción oración',
      'Categoría',
      'Matiz',
      'Romaji',
    ]);
    expect(mapping).toEqual({
      kanji: 0,
      kana: 1,
      meaningEs: 2,
      sentenceJa: 3,
      sentenceEs: 4,
      category: 5,
      nuanceEs: 6,
      romaji: 7,
    });
  });

  it('falls back cleanly for generic headers', () => {
    expect(autoDetectMapping(['Campo 1', 'Campo 2'])).toMatchObject({ kanji: 0, meaningEs: 1 });
    expect(autoDetectMapping(['Campo 1', 'kana', 'Campo 3'])).toMatchObject({
      kanji: 0,
      kana: 1,
      meaningEs: 2,
    });
  });
});

describe('splitSentenceForCloze', () => {
  it('splits plain matches and avoids splitting inside furigana braces', () => {
    expect(splitSentenceForCloze('', '水', 'みず')).toBeNull();
    expect(splitSentenceForCloze('これは山です', '水', 'みず')).toBeNull();
    expect(splitSentenceForCloze('これは水です', '水', 'みず')).toEqual({
      before: 'これは',
      after: 'です',
    });
    expect(splitSentenceForCloze('{今日|きょう}は{水|みず}を飲む', '水', 'みず')).toEqual({
      before: '{今日|きょう}は',
      after: 'を飲む',
    });
  });
});

describe('buildCardsFromRows', () => {
  it('builds cards with furigana, script detection, cloze split, sentence-only support, and skips invalid rows', () => {
    const mapping = {
      ...EMPTY_COLUMN_MAPPING,
      kanji: 0,
      kana: 1,
      meaningEs: 2,
      sentenceJa: 3,
      sentenceEs: 4,
      category: 5,
      nuanceEs: 6,
      romaji: 7,
    };

    const rows = [
      ['コーヒー', 'コーヒー', 'café', 'コーヒーを飲む', 'Bebo café', 'Bebidas', 'nota', 'koohii'],
      ['', '', '', 'お{水|みず}をください', 'Agua por favor', '', '', ''],
      ['山', 'やま', '', '', '', '', '', ''], // Invalid: no meaning
      ['', '', 'vacío', '', '', '', '', ''], // Invalid: no Japanese
    ];

    const cards = buildCardsFromRows(rows, mapping, 'deck');
    expect(cards).toHaveLength(2);

    expect(cards[0]).toMatchObject({
      id: 'deck_1',
      rank: 1,
      kanji: 'コーヒー',
      kana: 'コーヒー',
      script: 'katakana',
      meaningEs: 'café',
      category: 'Bebidas',
      nuanceEs: 'nota',
      romajiHints: ['koohii'],
      contextBeforeJa: '',
      contextAfterJa: 'を飲む',
    });

    expect(cards[1]).toMatchObject({
      id: 'deck_2',
      rank: 2,
      kanji: 'お水をください',
      kana: 'おみずをください',
      meaningEs: 'Agua por favor',
      category: 'Personalizado',
    });
  });
});

describe('parseJsonDeck and templates', () => {
  it('parses root arrays, word aliases, BOM, media URLs, acceptedKana, and filters malformed grammarPoints', () => {
    const fromArray = parseJsonDeck(
      '\uFEFF[{"expression":"食べる","reading":"たべる","spanish":"comer","example":"毎日[まいにち]食べる"}]',
      'Fallback',
    );
    expect(fromArray.name).toBe('Fallback');
    expect(fromArray.cards).toHaveLength(1);
    expect(fromArray.cards[0].fullSentenceJa).toBe('{毎日|まいにち}食べる');

    const objJson = JSON.stringify({
      name: 'Mi Mazo',
      description: 'Desc',
      words: [
        {
          id: 'custom-1',
          kanji: '水',
          kana: 'みず',
          acceptedKana: ['みづ', 123],
          meaningEs: 'agua',
          customImageDataUrl: 'data:image/png;base64,abc',
          customAudioDataUrl: 'data:audio/mp3;base64,def',
          customAudioName: 'mizu.mp3',
        },
      ],
      grammarPoints: [
        { id: 'bad' },
        {
          id: 'g-1',
          category: 'particulas_basicas',
          badge: 'は',
          title: 'Tema',
          summaryEs: 'Marca tema',
          formula: [{ text: 'は', highlight: true }],
          explanationEs: 'Explicación',
          examples: [],
          deckMatchRegex: 'は',
        },
      ],
    });
    const parsed = parseJsonDeck(objJson, 'Fallback');
    expect(parsed.name).toBe('Mi Mazo');
    expect(parsed.description).toBe('Desc');
    expect(parsed.cards[0].acceptedKana).toEqual(['みづ']);
    expect(parsed.cards[0].customImageDataUrl).toBe('data:image/png;base64,abc');
    expect(parsed.cards[0].customAudioName).toBe('mizu.mp3');
    expect(parsed.grammarPoints).toHaveLength(1);
    expect(parsed.grammarPoints?.[0].id).toBe('g-1');

    const unsafeJson = JSON.stringify({
      name: 'Unsafe',
      words: [
        {
          id: 'u-1',
          kanji: '火',
          kana: 'ひ',
          meaningEs: 'fuego',
          customImageDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
          customAudioDataUrl: 'javascript:alert(1)',
          customSentenceAudioDataUrl: 'https://evil.example/a.mp3',
        },
        {
          id: 'u-2',
          kanji: '風',
          kana: 'かぜ',
          meaningEs: 'viento',
          customImageDataUrl: 'data:text/html;base64,PGh0bWw+',
          customAudioDataUrl: 'data:audio/mp3;base64,QUJD',
          customSentenceAudioDataUrl: 'data:audio/wav;base64,REVF',
        },
      ],
    });
    const sanitized = parseJsonDeck(unsafeJson, 'Fallback');
    expect(sanitized.cards[0].customImageDataUrl).toBeUndefined();
    expect(sanitized.cards[0].customAudioDataUrl).toBeUndefined();
    expect(sanitized.cards[0].customSentenceAudioDataUrl).toBeUndefined();
    expect(sanitized.cards[1].customImageDataUrl).toBeUndefined();
    expect(sanitized.cards[1].customAudioDataUrl).toBe('data:audio/mp3;base64,QUJD');
    expect(sanitized.cards[1].customSentenceAudioDataUrl).toBe('data:audio/wav;base64,REVF');
  });

  it('round-trips CSV template, JSON template, and exportDeckToJson', () => {
    const csv = createDeckCsvTemplate();
    const { rows } = parseDelimitedText(csv);
    const mapping = autoDetectMapping(rows[0]);
    const csvCards = buildCardsFromRows(rows.slice(1), mapping, 'tpl');
    expect(csvCards).toHaveLength(3);

    const jsonParsed = parseJsonDeck(createDeckJsonTemplate(), 'Fallback');
    expect(jsonParsed.cards).toHaveLength(2);

    const deck: CustomDeck = {
      id: 'd-exp',
      name: 'Exportado',
      sourceFormat: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      cards: jsonParsed.cards,
    };
    const exported = JSON.parse(exportDeckToJson(deck)) as CustomDeck;
    expect(exported).toEqual(deck);
  });
});
