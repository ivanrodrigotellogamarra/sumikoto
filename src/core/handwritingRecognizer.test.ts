import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HIRAGANA_STROKE_TEMPLATES,
  KATAKANA_STROKE_TEMPLATES,
  getKanaStrokeRange,
  getKanjiStrokeCount,
} from '../data/kanaStrokeTemplates';
import {
  HIRAGANA_CHARS,
  KANJI_CHARS,
  KANJI_CHAR_RE,
  KATAKANA_CHARS,
  cycleKanaModifier,
  extractKanjiChars,
  getNextKanaModifierPreview,
  normalizeJapaneseSequence,
  recognizeAutoCharacter,
  recognizeAutoWord,
  recognizeAutoWordAsync,
  recognizeHandwriting,
  recognizeJapaneseSequenceAsync,
  recognizeSingleKanjiAsync,
  type HandwritingStroke,
} from './handwritingRecognizer';

const SAMPLE_STROKES: HandwritingStroke[] = [
  [
    { x: 10, y: 20 },
    { x: 50, y: 20 },
    { x: 90, y: 25 },
  ],
  [
    { x: 50, y: 5, t: 100 },
    { x: 50, y: 95, t: 180 },
  ],
];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window as unknown as { sumikotoAPI?: unknown }).sumikotoAPI;
});

function setDesktopRecognizeMock(
  impl: (payload: {
    width: number;
    height: number;
    ink: [number[], number[], number[]][];
  }) => Promise<string[]>,
) {
  const recognizeHandwriting = vi.fn(impl);
  (
    window as unknown as { sumikotoAPI: { recognizeHandwriting: typeof recognizeHandwriting } }
  ).sumikotoAPI = {
    recognizeHandwriting,
  };
  return recognizeHandwriting;
}

describe('character banks and kanji extraction', () => {
  it('exposes non-empty deduplicated hiragana, katakana, and kanji banks', () => {
    expect(HIRAGANA_CHARS.length).toBeGreaterThan(50);
    expect(new Set(HIRAGANA_CHARS).size).toBe(HIRAGANA_CHARS.length);
    expect(HIRAGANA_CHARS).toEqual(expect.arrayContaining(['あ', 'ー']));

    expect(KATAKANA_CHARS.length).toBeGreaterThan(50);
    expect(new Set(KATAKANA_CHARS).size).toBe(KATAKANA_CHARS.length);
    expect(KATAKANA_CHARS).toEqual(expect.arrayContaining(['ア', 'ヴ', 'ー']));

    expect(KANJI_CHARS.length).toBeGreaterThan(50);
    expect(new Set(KANJI_CHARS).size).toBe(KANJI_CHARS.length);
    expect(KANJI_CHARS).toEqual(expect.arrayContaining(['水', '山']));
  });

  it('extracts kanji characters in order including iteration mark 々', () => {
    expect(KANJI_CHAR_RE.test('水')).toBe(true);
    expect(KANJI_CHAR_RE.test('々')).toBe(true);
    expect(KANJI_CHAR_RE.test('あ')).toBe(false);

    expect(extractKanjiChars('日々、水と山をABC見る！')).toEqual(['日', '々', '水', '山', '見']);
    expect(extractKanjiChars('ひらがな・カタカナ')).toEqual([]);
    expect(extractKanjiChars('')).toEqual([]);
  });
});

describe('cycleKanaModifier and getNextKanaModifierPreview', () => {
  it('cycles 2-step and 3-step hiragana and katakana modifiers', () => {
    expect(cycleKanaModifier('あ')).toBe('ぁ');
    expect(cycleKanaModifier('ぁ')).toBe('あ');
    expect(cycleKanaModifier('か')).toBe('が');
    expect(cycleKanaModifier('が')).toBe('か');

    expect(cycleKanaModifier('は')).toBe('ば');
    expect(cycleKanaModifier('ば')).toBe('ぱ');
    expect(cycleKanaModifier('ぱ')).toBe('は');

    expect(cycleKanaModifier('つ')).toBe('っ');
    expect(cycleKanaModifier('っ')).toBe('づ');
    expect(cycleKanaModifier('づ')).toBe('つ');

    expect(cycleKanaModifier('ウ')).toBe('ゥ');
    expect(cycleKanaModifier('ゥ')).toBe('ヴ');
    expect(cycleKanaModifier('ヴ')).toBe('ウ');

    expect(cycleKanaModifier('ハ')).toBe('バ');
    expect(cycleKanaModifier('バ')).toBe('パ');
    expect(cycleKanaModifier('パ')).toBe('ハ');

    expect(getNextKanaModifierPreview('か')).toBe('が');
  });

  it('returns null for non-modifiable characters', () => {
    expect(cycleKanaModifier('ん')).toBeNull();
    expect(cycleKanaModifier('水')).toBeNull();
    expect(cycleKanaModifier('A')).toBeNull();
    expect(cycleKanaModifier('')).toBeNull();
    expect(getNextKanaModifierPreview('ん')).toBeNull();
  });
});

describe('kanaStrokeTemplates integrity and stroke counts', () => {
  it('returns valid stroke ranges for kana and exact Joyo counts for kanji', () => {
    for (const ch of ['く', 'あ', 'ア']) {
      const [min, max] = getKanaStrokeRange(ch);
      expect(min).toBeGreaterThanOrEqual(1);
      expect(max).toBeGreaterThanOrEqual(min);
    }
    expect(getKanaStrokeRange('?')).toEqual([1, 4]);

    expect(getKanjiStrokeCount('一')).toBe(1);
    expect(getKanjiStrokeCount('水')).toBe(4);
    expect(getKanjiStrokeCount('猫')).toBe(11);
    expect(getKanjiStrokeCount('橋')).toBe(16);
    expect(getKanjiStrokeCount('鬱')).toBe(6);
  });

  it('contains well-formed normalized strokes in [0, 1] across all templates', () => {
    for (const tpl of [...HIRAGANA_STROKE_TEMPLATES, ...KATAKANA_STROKE_TEMPLATES]) {
      expect(tpl.char.length).toBe(1);
      expect(tpl.strokes.length).toBeGreaterThan(0);
      for (const stroke of tpl.strokes) {
        expect(stroke.length).toBeGreaterThan(0);
        for (const [x, y] of stroke) {
          expect(Number.isFinite(x)).toBe(true);
          expect(Number.isFinite(y)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(1);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('empty stroke handling', () => {
  it('handles empty stroke arrays cleanly in sync and async APIs', async () => {
    expect(recognizeHandwriting([], 200, 'hiragana')).toEqual([]);
    expect(recognizeAutoCharacter([], 200, 200, 'hiragana')).toBeNull();
    expect(recognizeAutoWord([], 200, 200, 'hiragana')).toBe('');
    await expect(recognizeAutoWordAsync([], 200, 200, 'hiragana')).resolves.toBe('');
    await expect(recognizeSingleKanjiAsync([], 200, 200, '水')).resolves.toEqual({
      detected: '',
      candidates: [],
      matched: false,
    });
  });
});

describe('recognizeAutoWordAsync', () => {
  it('normalizes ink payload with monotonic fallback timestamps and flat-stroke scaling', async () => {
    const mock = setDesktopRecognizeMock(async () => ['水。', 'abc']);
    const result = await recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'hiragana');

    expect(result).toBe('水');
    expect(mock).toHaveBeenCalledTimes(1);
    const payload = mock.mock.calls[0][0];
    expect(payload.width).toBeGreaterThanOrEqual(280);
    expect(payload.height).toBeGreaterThanOrEqual(280);
    expect(payload.ink).toHaveLength(2);

    const [, , ts0] = payload.ink[0];
    expect(ts0[0]).toBeLessThan(ts0[1]);
    expect(ts0[1]).toBeLessThan(ts0[2]);
    const [, , ts1] = payload.ink[1];
    expect(ts1).toEqual([100, 180]);

    // Flat horizontal stroke (e.g. ー)
    const flatStroke: HandwritingStroke[] = [
      [
        { x: 10, y: 50 },
        { x: 190, y: 52 },
      ],
    ];
    await recognizeAutoWordAsync(flatStroke, 200, 200, 'katakana');
    const flatPayload = mock.mock.calls[1][0];
    expect(flatPayload.width).toBeGreaterThanOrEqual(280);
    expect(flatPayload.height).toBeGreaterThanOrEqual(280);
  });

  it('applies top-3 expected promotion, mixed-kanji noise tie-breaker, and へ/ヘ preference', async () => {
    // Rule 1: candidate #3 promoted when prefix + cand matches expected answer
    setDesktopRecognizeMock(async () => ['山', '川', 'みず', '氷']);
    await expect(
      recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'hiragana', {
        existingPrefix: 'お',
        expectedAnswers: ['おみず'],
      }),
    ).resolves.toBe('みず');

    // Candidate #4 is NOT promoted
    await expect(
      recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'hiragana', {
        existingPrefix: '',
        expectedAnswers: ['氷'],
      }),
    ).resolves.toBe('山');

    // Rule 2: non-Kotobako mixed kanji+kana loses to same-length pure kana #2
    setDesktopRecognizeMock(async () => ['亜あ', 'ああ']);
    await expect(recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'hiragana')).resolves.toBe(
      'ああ',
    );

    // Identical へ/ヘ pair respects targetScript
    setDesktopRecognizeMock(async () => ['へ', 'ヘ']);
    await expect(recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'hiragana')).resolves.toBe('へ');
    await expect(recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'katakana')).resolves.toBe('ヘ');
  });

  it('uses fetch proxy when desktop API is absent and falls back cleanly on errors', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ['SUCCESS', [['', ['水', '氷']]]],
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'hiragana')).resolves.toBe('水');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/handwriting',
      expect.objectContaining({ method: 'POST' }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const fallback = await recognizeAutoWordAsync(SAMPLE_STROKES, 200, 200, 'hiragana');
    expect(typeof fallback).toBe('string');
  });
});

describe('recognizeSingleKanjiAsync', () => {
  it('filters to unique single kanji and checks top-3 match against expectedKanji', async () => {
    setDesktopRecognizeMock(async () => ['abc', 'みず', '山水', '山。', '川', '水', '火']);

    const matched = await recognizeSingleKanjiAsync(SAMPLE_STROKES, 200, 200, '水');
    expect(matched).toEqual({
      detected: '水',
      candidates: ['山', '川', '水', '火'],
      matched: true,
    });

    const fourthNotMatched = await recognizeSingleKanjiAsync(SAMPLE_STROKES, 200, 200, '火');
    expect(fourthNotMatched).toEqual({
      detected: '山',
      candidates: ['山', '川', '水', '火'],
      matched: false,
    });
  });

  it('uses fetch fallback when desktop API is absent and degrades safely on network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ['SUCCESS', [['', ['水', '氷']]]],
      })),
    );
    const ok = await recognizeSingleKanjiAsync(SAMPLE_STROKES, 200, 200, '氷');
    expect(ok).toEqual({
      detected: '氷',
      candidates: ['水', '氷'],
      matched: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );
    const degraded = await recognizeSingleKanjiAsync(SAMPLE_STROKES, 200, 200, '水');
    expect(degraded.matched).toBe(false);
    expect(Array.isArray(degraded.candidates)).toBe(true);
  });
});

describe('normalizeJapaneseSequence & recognizeJapaneseSequenceAsync', () => {
  it('strips punctuation and whitespace while preserving ー and 々', () => {
    expect(normalizeJapaneseSequence('友達に「ありがとう」と言う。')).toBe('友達にありがとうと言う');
    expect(normalizeJapaneseSequence('日々、コーヒーを 飲む！')).toBe('日々コーヒーを飲む');
  });

  it('matches full words, full sentences without punctuation, and progressive prefixes', async () => {
    setDesktopRecognizeMock(async () => ['日本']);
    await expect(
      recognizeJapaneseSequenceAsync(SAMPLE_STROKES, 960, 280, {
        expectedFull: '日本',
        expectedKana: 'にほん',
      }),
    ).resolves.toMatchObject({
      matchedFull: true,
      matchedPrefix: true,
      matchedText: '日本',
      missingKanjiOnly: false,
    });

    setDesktopRecognizeMock(async () => ['言う']);
    await expect(
      recognizeJapaneseSequenceAsync(SAMPLE_STROKES, 960, 280, {
        expectedFull: '言う',
        expectedKana: 'いう',
      }),
    ).resolves.toMatchObject({
      matchedFull: true,
      matchedText: '言う',
    });

    setDesktopRecognizeMock(async () => ['友達にありがとうと言う']);
    await expect(
      recognizeJapaneseSequenceAsync(SAMPLE_STROKES, 1080, 260, {
        expectedFull: '友達に「ありがとう」と言う。',
        expectedKana: 'ともだちにありがとうという',
      }),
    ).resolves.toMatchObject({
      matchedFull: true,
      matchedText: '友達にありがとうと言う',
    });

    // Progressive prefix: chunk 1
    setDesktopRecognizeMock(async () => ['友達に']);
    await expect(
      recognizeJapaneseSequenceAsync(SAMPLE_STROKES, 1080, 260, {
        expectedFull: '友達に「ありがとう」と言う。',
        committedPrefix: '',
        expectedKana: 'ともだちにありがとうという',
      }),
    ).resolves.toMatchObject({
      matchedFull: false,
      matchedPrefix: true,
      matchedText: '友達に',
      missingKanjiOnly: false,
    });

    // Progressive prefix: chunk 2 finishes the sentence
    setDesktopRecognizeMock(async () => ['ありがとうと言う']);
    await expect(
      recognizeJapaneseSequenceAsync(SAMPLE_STROKES, 1080, 260, {
        expectedFull: '友達に「ありがとう」と言う。',
        committedPrefix: '友達に',
        expectedKana: 'ともだちにありがとうという',
      }),
    ).resolves.toMatchObject({
      matchedFull: true,
      matchedPrefix: true,
      matchedText: 'ありがとうと言う',
      missingKanjiOnly: false,
    });
  });

  it('flags missingKanjiOnly when user writes kana instead of required kanji', async () => {
    setDesktopRecognizeMock(async () => ['いう']);
    await expect(
      recognizeJapaneseSequenceAsync(SAMPLE_STROKES, 960, 280, {
        expectedFull: '言う',
        expectedKana: 'いう',
      }),
    ).resolves.toMatchObject({
      matchedFull: false,
      matchedPrefix: false,
      detected: 'いう',
      missingKanjiOnly: true,
    });

    setDesktopRecognizeMock(async () => ['にほん']);
    await expect(
      recognizeJapaneseSequenceAsync(SAMPLE_STROKES, 960, 280, {
        expectedFull: '日本',
        expectedKana: 'にほん',
      }),
    ).resolves.toMatchObject({
      matchedFull: false,
      matchedPrefix: false,
      detected: 'にほん',
      missingKanjiOnly: true,
    });
  });
});
