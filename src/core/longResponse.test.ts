import { describe, expect, it } from 'vitest';
import {
  buildLongFormContinuationTurn,
  buildLongFormInitialTurn,
  buildLongFormSystemPrompt,
  buildRescueCloseTurn,
  cleanLongChunkOutput,
  computeLongFormWordBounds,
  countBilingualWords,
  evaluateAutoResponseLength,
  extractTailForContinuation,
  findCleanSentenceCutoff,
  formatWordTargetBadge,
  isAbruptEnding,
  planNextLongFormChunk,
  sanitizeLongStreamingText,
  stitchLongChunk,
  stripFuriganaNotation,
} from './longResponse';

describe('furigana stripping and bilingual word counting', () => {
  it('strips closed and trailing-pipe furigana annotations', () => {
    expect(stripFuriganaNotation('{日本語|にほんご}と{水|')).toBe('日本語と水');
    expect(stripFuriganaNotation('')).toBe('');
  });

  it('counts Japanese, Spanish/Latin, and numeric words', () => {
    expect(countBilingualWords('')).toBe(0);
    expect(countBilingualWords('Hola mundo 2026')).toBe(3);
    expect(countBilingualWords('{私|わたし}は{水|みず}を飲む')).toBeGreaterThanOrEqual(4);
    expect(countBilingualWords('Ejemplo: {今日|きょう}は晴れ')).toBeGreaterThanOrEqual(3);
  });
});

describe('chunk cleaning and stitching', () => {
  it('cleans think blocks, fences, tags, continuation preambles, and hides unclosed braces', () => {
    const raw = '<think>internal</think>```md\nJA: Aquí tienes la continuación:\nHola mundo {水|み';
    expect(cleanLongChunkOutput(raw)).toContain('Hola mundo');
    expect(cleanLongChunkOutput(raw)).not.toContain('internal');
    expect(cleanLongChunkOutput(raw)).not.toContain('JA:');
    expect(cleanLongChunkOutput(raw)).not.toContain('Aquí tienes la continuación');
    expect(sanitizeLongStreamingText(raw)).toBe('Hola mundo ');
  });

  it('stitches chunks removing overlap and respecting Japanese vs Latin spacing', () => {
    expect(stitchLongChunk('', 'Hola')).toBe('Hola');
    expect(stitchLongChunk('Hola', '')).toBe('Hola');
    expect(stitchLongChunk('El cielo azul brilla', 'azul brilla sobre el mar.')).toBe(
      'El cielo azul brilla sobre el mar.',
    );
    expect(stitchLongChunk('今日はとても', 'いい天気です。')).toBe('今日はとてもいい天気です。');
    expect(stitchLongChunk('Hola', 'mundo')).toBe('Hola mundo');
    expect(stitchLongChunk('Palabra-', 'compuesta')).toBe('Palabra-compuesta');
    expect(stitchLongChunk('Mira (', 'esto)')).toBe('Mira (esto)');
  });
});

describe('bounds and chunk planning', () => {
  it('clamps minWords and maxOverrun within expected bounds', () => {
    expect(computeLongFormWordBounds(50)).toEqual({
      minWords: 120,
      maxOverrun: 45,
      softMaxWords: 165,
    });
    expect(computeLongFormWordBounds(1000)).toEqual({
      minWords: 1000,
      maxOverrun: 85,
      softMaxWords: 1085,
    });
    expect(computeLongFormWordBounds(10000)).toEqual({
      minWords: 10000,
      maxOverrun: 200,
      softMaxWords: 10200,
    });
  });

  it('plans single_complete, development, final_close, and topup_close phases', () => {
    const single = planNextLongFormChunk(0, 500, 1, 'es_only');
    expect(single.phaseKind).toBe('single_complete');
    expect(single.isFinalPhase).toBe(true);

    const dev = planNextLongFormChunk(0, 2000, 1, 'jp_only');
    expect(dev.phaseKind).toBe('development');
    expect(dev.isFinalPhase).toBe(false);

    const finalClose = planNextLongFormChunk(1400, 2000, 3, 'mixed');
    expect(finalClose.phaseKind).toBe('final_close');
    expect(finalClose.isFinalPhase).toBe(true);

    const topup = planNextLongFormChunk(1900, 2000, 4, 'es_only');
    expect(topup.phaseKind).toBe('topup_close');
    expect(topup.isFinalPhase).toBe(true);

    const capped = planNextLongFormChunk(0, 5000, 1, 'jp_only', 600);
    expect(capped.maxTokens).toBeLessThanOrEqual(600);
  });
});

describe('ending detection, cutoff, and tail extraction', () => {
  it('detects abrupt endings accurately', () => {
    expect(isAbruptEnding('')).toBe(false);
    expect(isAbruptEnding('```js\nconst x = 1;')).toBe(true);
    expect(isAbruptEnding('Esto termina con coma,')).toBe(true);
    expect(isAbruptEnding('Falta puntuación final')).toBe(true);
    expect(isAbruptEnding('Oración completa.')).toBe(false);
    expect(isAbruptEnding('「大丈夫だよ！」')).toBe(false);
  });

  it('trims cleanly at sentence boundaries and refuses unclosed fences', () => {
    expect(findCleanSentenceCutoff('```ts\nconst a = 1. Hello world.', 1)).toBeNull();
    expect(findCleanSentenceCutoff('Uno dos. Tres cuatro cinco.', 4)).toBe(
      'Uno dos. Tres cuatro cinco.',
    );
    expect(findCleanSentenceCutoff('Uno dos. Tres cuatro cinco', 2)).toBe('Uno dos.');
    expect(findCleanSentenceCutoff('Uno dos.', 10)).toBeNull();
  });

  it('extracts tail aligned to paragraph or sentence boundary', () => {
    expect(extractTailForContinuation('Corto.', 100)).toBe('Corto.');

    const longPara = `${'A'.repeat(120)}\n\nSegundo párrafo completo. Tercera oración final.`;
    const tail = extractTailForContinuation(longPara, 80);
    expect(tail.startsWith('Segundo párrafo')).toBe(true);

    const longSent = `${'A'.repeat(90)}. Segunda frase. Tercera frase final.`;
    const sentTail = extractTailForContinuation(longSent, 60);
    expect(sentTail.startsWith('Segunda frase')).toBe(true);
  });
});

describe('prompt builders', () => {
  it('builds system, initial, continuation, and rescue prompts with phase markers', () => {
    const sys = buildLongFormSystemPrompt('BASE', 'jp_only', 1000, true);
    expect(sys).toContain('BASE');
    expect(sys).toContain('100 % en japonés');
    expect(sys).toContain('llamada de voz');

    const devPlan = planNextLongFormChunk(0, 2000, 1, 'mixed');
    expect(buildLongFormInitialTurn('Escribe', 2000, 'mixed', devPlan)).toContain('DESARROLLO');

    const finalPlan = planNextLongFormChunk(1400, 2000, 3, 'mixed');
    expect(
      buildLongFormContinuationTurn('Escribe', 'Texto previo.', 1400, 2000, 3, 'mixed', finalPlan),
    ).toContain('PARTE FINAL');

    const topupPlan = planNextLongFormChunk(1900, 2000, 4, 'es_only');
    expect(
      buildLongFormContinuationTurn(
        'Escribe',
        'Texto previo.',
        1900,
        2000,
        4,
        'es_only',
        topupPlan,
      ),
    ).toContain('CIERRE FINAL BREVE');

    const rescue = buildRescueCloseTurn('Historia', 'Un texto cortado', 'es_only', 90);
    expect(rescue).toContain('cortado abruptamente');
    expect(rescue).toContain('90');
  });
});

describe('evaluateAutoResponseLength and formatWordTargetBadge', () => {
  const baseOpts = {
    isCall: false,
    hasWebResearch: false,
    thinkingLevel: 'low' as const,
    isObservation: false,
    isWatchTogetherSideComment: false,
  };

  it('respects observation and side-comment modes', () => {
    expect(
      evaluateAutoResponseLength('500 palabras', 1000, { ...baseOpts, isObservation: true }),
    ).toEqual({
      targetWords: 0,
      useLongForm: false,
      reason: 'normal',
    });
    expect(
      evaluateAutoResponseLength('hola', 1000, { ...baseOpts, isWatchTogetherSideComment: true }),
    ).toEqual({
      targetWords: 0,
      useLongForm: false,
      reason: 'normal',
    });
  });

  it('prioritizes explicit word/char counts over manual settings and call mode', () => {
    expect(
      evaluateAutoResponseLength('escribe 500 palabras', 0, { ...baseOpts, isCall: true }),
    ).toMatchObject({ targetWords: 500, useLongForm: true, reason: 'explicit_prompt' });
    expect(evaluateAutoResponseLength('2k words please', 0, baseOpts)).toMatchObject({
      targetWords: 2000,
      useLongForm: true,
    });
    expect(evaluateAutoResponseLength('3.000 palabras', 0, baseOpts)).toMatchObject({
      targetWords: 3000,
      useLongForm: true,
    });
    expect(evaluateAutoResponseLength('1000語お願いします', 0, baseOpts)).toMatchObject({
      targetWords: 1000,
      useLongForm: true,
    });
    expect(evaluateAutoResponseLength('2200文字で', 0, baseOpts)).toMatchObject({
      targetWords: 1000,
      useLongForm: true,
    });
    expect(evaluateAutoResponseLength('escribe dos páginas', 0, baseOpts)).toMatchObject({
      targetWords: 1000,
      useLongForm: true,
    });
    expect(evaluateAutoResponseLength('solo 50 palabras', 1000, baseOpts)).toMatchObject({
      targetWords: 0,
      useLongForm: false,
      reason: 'normal',
      shortHintWords: 50,
    });
  });

  it('applies manual setting and smart auto cues including negated brevity', () => {
    expect(evaluateAutoResponseLength('hola', 600, baseOpts)).toEqual({
      targetWords: 600,
      useLongForm: true,
      reason: 'manual',
    });

    expect(evaluateAutoResponseLength('dímelo breve', 0, baseOpts).reason).toBe('normal');
    expect(
      evaluateAutoResponseLength('crea una historia que no sea corta', 0, baseOpts),
    ).toMatchObject({ useLongForm: true, reason: 'implicit_long', targetWords: 750 });

    expect(
      evaluateAutoResponseLength('escribe una novela', 0, {
        ...baseOpts,
        thinkingLevel: 'ultra',
      }),
    ).toMatchObject({ useLongForm: true, reason: 'implicit_long', targetWords: 1500 });

    expect(
      evaluateAutoResponseLength('詳しく教えて', 0, {
        ...baseOpts,
        isCall: true,
        thinkingLevel: 'ultra',
      }),
    ).toMatchObject({ useLongForm: true, reason: 'implicit_long', targetWords: 700 });

    expect(evaluateAutoResponseLength('¿por qué cambia? ¿cómo se usa?', 0, baseOpts).reason).toBe(
      'implicit_medium',
    );
    expect(
      evaluateAutoResponseLength('hola', 0, { ...baseOpts, hasWebResearch: true }).reason,
    ).toBe('implicit_medium');
    expect(evaluateAutoResponseLength('hola', 0, baseOpts).reason).toBe('normal');
  });

  it('formats word target badges concisely', () => {
    expect(formatWordTargetBadge(0)).toBe('Auto');
    expect(formatWordTargetBadge(750)).toBe('750');
    expect(formatWordTargetBadge(2000)).toBe('2k');
    expect(formatWordTargetBadge(1500)).toBe('1.5k');
  });
});
