import { describe, expect, it } from 'vitest';
import type { PracticeCard, SrsProgressMap, WordSrsEntry } from '../types/app';
import {
  annotatedToPlainKana,
  annotatedToPlainKanji,
  buildDeckLearningContext,
  buildDemoTutorReply,
  buildOnDemandProgressContext,
  buildTutorSystemPrompt,
  extractStreamingPreview,
  getAnnotatedDisplayText,
  parseAiTutorReply,
  sanitizeStreamingAnnotatedJa,
  scanDeckWordsInText,
} from './aiTutor';

const BASE_ISO = '2026-01-01T00:00:00.000Z';

function makeCard(rank: number, overrides: Partial<PracticeCard> = {}): PracticeCard {
  return {
    id: `w-${rank}`,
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
    status: 'learning',
    box: 1,
    streak: 1,
    correctCount: 1,
    wrongCount: 0,
    discoveredInGame: true,
    lastReviewedAt: BASE_ISO,
    nextReviewAt: BASE_ISO,
    cardInterval: 3,
    dueAtStep: 3,
    difficulty: 0.5,
    lapses: 0,
    cleanStreak: 1,
    srsLevel: 1,
    wordModeLevel: 1,
    sentenceModeLevel: 0,
    wordInterval: 3,
    wordDueAtStep: 3,
    wordZeroFails: 0,
    sentenceZeroFails: 0,
    masteredFailCount: 0,
    wordMaxClears: 0,
    sentenceMaxClears: 0,
    wordTimeSrs: false,
    sentenceTimeSrs: false,
    timeSrsStage: 0,
    timeSrsFailCount: 0,
    wordIntroSeen: true,
    sentenceIntroSeen: false,
    ...overrides,
  };
}

describe('buildDeckLearningContext', () => {
  it('sorts cards by rank and classifies mastered, learning, trouble, and unknown', () => {
    const cards = [
      makeCard(4, { kanji: '山', kana: 'やま', meaningEs: 'montaña' }),
      makeCard(1, { kanji: '水', kana: 'みず', meaningEs: 'agua' }),
      makeCard(3, { kanji: '火', kana: 'ひ', meaningEs: 'fuego' }),
      makeCard(2, { kanji: '木', kana: 'き', meaningEs: 'árbol' }),
      makeCard(5, { kanji: '空', kana: 'そら', meaningEs: 'cielo' }),
    ];
    const srsMap: SrsProgressMap = {
      'w-1': makeEntry({ wordId: 'w-1', status: 'mastered' }),
      'w-2': makeEntry({ wordId: 'w-2', status: 'trouble' }),
      'w-3': makeEntry({ wordId: 'w-3', status: 'learning' }),
    };

    const ctx = buildDeckLearningContext(cards, srsMap, 1);
    expect(ctx.totalDeckSize).toBe(5);
    expect(ctx.mastered.map((c) => c.id)).toEqual(['w-1']);
    expect(ctx.trouble.map((c) => c.id)).toEqual(['w-2']);
    expect(ctx.learning.map((c) => c.id)).toEqual(['w-3']);
    expect(ctx.allUnknownCount).toBe(2);
    expect(ctx.nextUnknown.map((c) => c.id)).toEqual(['w-4']);
  });
});

describe('buildOnDemandProgressContext', () => {
  const cards = [
    makeCard(1, { kanji: '水', kana: 'みず', meaningEs: 'agua' }),
    makeCard(2, { kanji: '火', kana: 'ひ', meaningEs: 'fuego' }),
    makeCard(3, { kanji: '山', kana: 'やま', meaningEs: 'montaña' }),
  ];
  const srsMap: SrsProgressMap = {
    'w-1': makeEntry({ wordId: 'w-1', status: 'trouble', wordModeLevel: 1 }),
    'w-2': makeEntry({ wordId: 'w-2', status: 'mastered', wordTimeSrs: true }),
  };

  it('returns empty string for empty or unrelated casual prompts', () => {
    expect(buildOnDemandProgressContext('   ', cards, srsMap)).toBe('');
    expect(buildOnDemandProgressContext('hola, cómo estás hoy?', cards, srsMap)).toBe('');
    expect(buildOnDemandProgressContext('¿Qué tan difícil es el japonés?', cards, srsMap)).toBe('');
  });

  it('includes real profile counts and word lists when asked about progress', () => {
    const out = buildOnDemandProgressContext('¿qué palabras difíciles tengo?', cards, srsMap);
    expect(out).toContain('Dominadas=1');
    expect(out).toContain('Difíciles=1');
    expect(out).toContain('En Repaso SRS por tiempo=1');
    expect(out).toContain('Desconocidas=1');
    expect(out).toContain('水(みず)=agua [N1/5]');
  });

  it('detects specific cards by kanji, kana, or Spanish meaning', () => {
    const byEs = buildOnDemandProgressContext('estado de la palabra agua', cards, srsMap);
    expect(byEs).toContain('水(みず)="agua" → TROUBLE · Nivel 1/5');

    const byJa = buildOnDemandProgressContext('¿ya conozco 火 y 山?', cards, srsMap);
    expect(byJa).toContain('火(ひ)="fuego" → REPASO SRS (mastered)');
    expect(byJa).toContain('山(やま)="montaña" → DESCONOCIDA (aún no vista)');
  });

  it('ignores kana substring false positives inside casual Japanese greetings', () => {
    const cardsWithSubstrings = [
      ...cards,
      makeCard(4, { kanji: '様', kana: 'よう', meaningEs: 'manera/modo/aspecto' }),
      makeCard(5, { kanji: '今', kana: 'いま', meaningEs: 'ahora' }),
      makeCard(6, { kanji: 'るん', kana: 'るん', meaningEs: 'falso' }),
    ];
    expect(buildOnDemandProgressContext('おはようございます。', cardsWithSubstrings, srsMap)).toBe(
      '',
    );
    expect(buildOnDemandProgressContext('分かれるんだね。', cardsWithSubstrings, srsMap)).toBe('');

    const progressWithGreeting = buildOnDemandProgressContext(
      '¿cómo va mi progreso? おはようございます。',
      cardsWithSubstrings,
      srsMap,
    );
    expect(progressWithGreeting).toContain('ESTADO REAL ACTUAL DEL PERFIL');
    expect(progressWithGreeting).not.toContain('Palabras mencionadas:');
    expect(progressWithGreeting).not.toContain('様(よう)="manera/modo/aspecto"');
    expect(progressWithGreeting).not.toContain('今(いま)="ahora"');
  });
});

describe('buildTutorSystemPrompt', () => {
  const ctx = buildDeckLearningContext([makeCard(1)], {});

  it('builds reading, es_only, jp_only, and mixed prompts with call-only vision rules', () => {
    const reading = buildTutorSystemPrompt({
      deckName: 'Básico',
      context: ctx,
      languageMode: 'mixed',
      interactionKind: 'reading',
      autoTeachUnknown: true,
    });
    expect(reading).toContain('Responde SOLO JSON válido:');
    expect(reading).toContain('Básico');

    const esOnly = buildTutorSystemPrompt({
      deckName: 'Básico',
      context: ctx,
      languageMode: 'es_only',
      interactionKind: 'chat',
      autoTeachUnknown: false,
    });
    expect(esOnly).toContain('FULL ESPAÑOL');
    expect(esOnly).toContain('RESP:');
    expect(esOnly).not.toContain('En proceso=');
    expect(esOnly).not.toContain('Dominadas=');

    const jpOnly = buildTutorSystemPrompt({
      deckName: 'Básico',
      context: ctx,
      languageMode: 'jp_only',
      interactionKind: 'call',
      autoTeachUnknown: false,
      thinkingLevel: 'ultra',
      cameraActive: true,
      screenActive: true,
    });
    expect(jpOnly).toContain('JA:');
    expect(jpOnly).not.toContain('ES: <traducción');
    expect(jpOnly).toContain('ULTRA');
    expect(jpOnly).toContain('CÁMARA ACTIVA');
    expect(jpOnly).toContain('PANTALLA COMPARTIDA ACTIVA');

    const mixedChat = buildTutorSystemPrompt({
      deckName: 'Básico',
      context: ctx,
      languageMode: 'mixed',
      interactionKind: 'chat',
      autoTeachUnknown: true,
      studiedGrammarTitles: ['Partícula は'],
      thinkingLevel: 'high',
      cameraActive: true,
      screenActive: true,
    });
    expect(mixedChat).toContain('JA:');
    expect(mixedChat).toContain('ES:');
    expect(mixedChat).toContain('Gramática: Partícula は');
    expect(mixedChat).toContain('ALTO');
    expect(mixedChat).not.toContain('CÁMARA ACTIVA');
    expect(mixedChat).not.toContain('PANTALLA COMPARTIDA ACTIVA');
  });
});

describe('sanitizeStreamingAnnotatedJa and extractStreamingPreview', () => {
  it('hides unclosed trailing furigana braces and normalizes closed ones', () => {
    expect(sanitizeStreamingAnnotatedJa('{今日|きょう}は{元気|げ')).toBe('{今日|きょう}は');
    expect(sanitizeStreamingAnnotatedJa('お元気{げんき}')).toBe('お{元気|げんき}');
  });

  it('extracts JA/ES preview while stripping think blocks, fences, and bold tags', () => {
    const res = extractStreamingPreview(
      '<think>pensando...</think>```text\n**JA:** {今日|きょう}はいい{天気|てんき}です。 ES: Hoy hace buen tiempo. NOTA: Bien',
    );
    expect(res.annotatedJa).toBe('{今日|きょう}はいい{天気|てんき}です。');
    expect(res.translationEs).toBe('Hoy hace buen tiempo.');
    expect(res.isJaComplete).toBe(true);
    expect(res.isEsComplete).toBe(true);
  });

  it('handles unclosed thought block, ES-only fallback, JSON streaming fallback, untagged text, and incomplete prefixes', () => {
    expect(extractStreamingPreview('<thought>still thinking...').annotatedJa).toBe('');
    expect(extractStreamingPreview('JA').annotatedJa).toBe('');
    expect(extractStreamingPreview('{').annotatedJa).toBe('');

    const esOnly = extractStreamingPreview('ES: Hola mundo. NOTA: tip');
    expect(esOnly.annotatedJa).toBe('Hola mundo.');
    expect(esOnly.isJaComplete).toBe(true);

    const jsonStream = extractStreamingPreview(
      '{"replyAnnotatedJa":"{水|みず}です","translationEs":"Es',
    );
    expect(jsonStream.annotatedJa).toBe('{水|みず}です');
    expect(jsonStream.translationEs).toBe('Es');
    expect(jsonStream.isJaComplete).toBe(true);

    const untagged = extractStreamingPreview('こんにちは！ ES: ¡Hola!');
    expect(untagged.annotatedJa).toBe('こんにちは！');
    expect(untagged.translationEs).toBe('¡Hola!');
    expect(untagged.isJaComplete).toBe(true);
  });
});

describe('parseAiTutorReply', () => {
  it('parses raw, fenced, and embedded JSON and clamps pronunciationScore to 1..5', () => {
    const fenced = parseAiTutorReply(
      '<think>ok</think>\n```json\n{"replyAnnotatedJa":"{水|みず}","translationEs":"Agua","pronunciationScore":9,"readingSentences":[{"annotatedJa":"{山|やま}","translationEs":"Montaña"}]}\n```',
    );
    expect(fenced.replyAnnotatedJa).toBe('{水|みず}');
    expect(fenced.translationEs).toBe('Agua');
    expect(fenced.pronunciationScore).toBe(5);
    expect(fenced.readingSentences).toEqual([
      { annotatedJa: '{山|やま}', translationEs: 'Montaña' },
    ]);

    const embedded = parseAiTutorReply(
      'Aquí tienes: {"replyAnnotatedJa":"お元気{げんき}","translationEs":"¿Bien?","pronunciationScore":0}',
    );
    expect(embedded.replyAnnotatedJa).toBe('お{元気|げんき}');
    expect(embedded.pronunciationScore).toBe(1);
  });

  it('parses line and inline tag protocols and falls back to plain text', () => {
    const tagged = parseAiTutorReply(
      '**JA:** {今日|きょう}は。 ES: Es hoy. NOTA: Muy bien. OIDO: きょう PUNTOS: 4/5 VOZ: Claro.',
    );
    expect(tagged.replyAnnotatedJa).toBe('{今日|きょう}は。');
    expect(tagged.translationEs).toBe('Es hoy.');
    expect(tagged.feedbackEs).toBe('Muy bien.');
    expect(tagged.heardJa).toBe('きょう');
    expect(tagged.pronunciationScore).toBe(4);
    expect(tagged.pronunciationFeedbackEs).toBe('Claro.');

    const resp = parseAiTutorReply('RESP: Todo perfecto en español.');
    expect(resp.replyAnnotatedJa).toBe('Todo perfecto en español.');
    expect(resp.translationEs).toBe('');

    const plain = parseAiTutorReply('Solo texto {だれ}');
    expect(plain).toEqual({ replyAnnotatedJa: 'Solo texto だれ', translationEs: '' });
  });
});

describe('annotation plain helpers and scanDeckWordsInText', () => {
  it('converts annotated text according to script display mode', () => {
    const s = '{日本語|にほんご}を{勉強|べんきょう}する';
    expect(annotatedToPlainKanji(s)).toBe('日本語を勉強する');
    expect(annotatedToPlainKana(s)).toBe('にほんごをべんきょうする');
    expect(getAnnotatedDisplayText(s, 'kana')).toBe('にほんごをべんきょうする');
    expect(getAnnotatedDisplayText(s, 'kanji')).toBe('日本語を勉強する');
    expect(getAnnotatedDisplayText(s, 'furigana')).toBe('日本語を勉強する');
  });

  it('prefers longest match, guards kana boundaries, tracks newly discovered ids, and caps at 10', () => {
    const cards: PracticeCard[] = [
      makeCard(1, { kanji: '今', kana: 'いま', meaningEs: 'ahora' }),
      makeCard(2, { kanji: '日', kana: 'ひ', meaningEs: 'día' }),
      makeCard(3, { kanji: '今日', kana: 'きょう', meaningEs: 'hoy' }),
      makeCard(4, { kanji: 'よう', kana: 'よう', meaningEs: 'uso' }),
      makeCard(5, { kanji: 'みず', kana: 'みず', meaningEs: 'agua' }),
    ];
    const srsMap: SrsProgressMap = {
      'w-3': makeEntry({ wordId: 'w-3' }),
    };

    const scan = scanDeckWordsInText(
      'おはようございます。{今日|きょう}、みずを飲む。',
      cards,
      srsMap,
    );
    expect(scan.matchedCards.map((c) => c.kanji)).toEqual(['今日', 'みず']);
    expect(scan.newlyDiscoveredIds).toEqual(['w-5']);

    // Cap at 10 matched cards
    const many = Array.from({ length: 14 }, (_, i) =>
      makeCard(10 + i, { kanji: `語${String.fromCharCode(0x4e00 + i)}`, kana: `ご${i}` }),
    );
    const text = many.map((c) => c.kanji).join(' ');
    const capped = scanDeckWordsInText(text, many, {});
    expect(capped.matchedCards).toHaveLength(10);
  });
});

describe('buildDemoTutorReply', () => {
  const ctx = buildDeckLearningContext(
    [
      makeCard(1, { kanji: '水', kana: 'みず', meaningEs: 'agua' }),
      makeCard(2, { kanji: '山', kana: 'やま', meaningEs: 'montaña' }),
    ],
    {},
  );

  it('builds reading, es_only, jp_only, spoken call, and typed call demo replies', () => {
    const reading = buildDemoTutorReply(ctx, 'reading', 'mixed');
    expect(reading.readingSentences).toHaveLength(3);
    expect(reading.comprehensionQuestionJa).toContain('{水|みず}');

    const esOnly = buildDemoTutorReply(ctx, 'chat', 'es_only');
    expect(esOnly.replyAnnotatedJa).toContain('¡Hola!');
    expect(esOnly.translationEs).toBe('');

    const jpOnly = buildDemoTutorReply(ctx, 'chat', 'jp_only');
    expect(jpOnly.translationEs).toBe('');
    expect(jpOnly.feedbackEs).toBeUndefined();

    const spokenCall = buildDemoTutorReply(ctx, 'call', 'mixed', false);
    expect(spokenCall.pronunciationScore).toBe(4);
    expect(spokenCall.heardJa).toBeDefined();

    const typedCall = buildDemoTutorReply(ctx, 'call', 'mixed', true);
    expect(typedCall.pronunciationScore).toBeUndefined();
    expect(typedCall.heardJa).toBeUndefined();
  });
});
