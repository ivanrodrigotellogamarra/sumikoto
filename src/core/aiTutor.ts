import type {
  AiLanguageMode,
  AiScriptDisplay,
  AiThinkingLevel,
  PracticeCard,
  SrsProgressMap,
} from '../types/app';
import { normalizeAnnotatedJapanese } from './japaneseInput';
import { stripAnnotationToKana, stripAnnotationToKanji } from '../shared/japaneseText';

export interface DeckLearningContext {
  mastered: PracticeCard[];
  learning: PracticeCard[];
  trouble: PracticeCard[];
  nextUnknown: PracticeCard[];
  allUnknownCount: number;
  totalDeckSize: number;
}

export interface AiReadingSentence {
  annotatedJa: string;
  translationEs: string;
}

export interface AiTutorStructuredReply {
  replyAnnotatedJa: string;
  translationEs: string;
  feedbackEs?: string;
  heardJa?: string;
  pronunciationScore?: number;
  pronunciationFeedbackEs?: string;
  readingTitleJa?: string;
  readingSentences?: AiReadingSentence[];
  comprehensionQuestionJa?: string;
}

export function buildDeckLearningContext(
  cards: PracticeCard[],
  srsMap: SrsProgressMap,
  focusCount = 25,
): DeckLearningContext {
  const sorted = [...cards].sort((a, b) => a.rank - b.rank);
  const mastered: PracticeCard[] = [];
  const learning: PracticeCard[] = [];
  const trouble: PracticeCard[] = [];
  const unknown: PracticeCard[] = [];

  for (const c of sorted) {
    const entry = srsMap[c.id];
    if (!entry) {
      unknown.push(c);
    } else if (entry.status === 'mastered') {
      mastered.push(c);
    } else if (entry.status === 'trouble') {
      trouble.push(c);
    } else {
      learning.push(c);
    }
  }

  return {
    mastered,
    learning,
    trouble,
    nextUnknown: unknown.slice(0, focusCount),
    allUnknownCount: unknown.length,
    totalDeckSize: sorted.length,
  };
}

function formatCardListForPrompt(
  list: PracticeCard[],
  limit: number,
  srsMap?: SrsProgressMap,
): string {
  if (list.length === 0) return '(ninguna todavía)';
  return list
    .slice(0, limit)
    .map((c) => {
      const entry = srsMap?.[c.id];
      const tag = entry
        ? entry.wordTimeSrs || entry.sentenceTimeSrs
          ? ' [SRS]'
          : ` [N${entry.wordModeLevel ?? 0}/5]`
        : '';
      return `${c.kanji}(${c.kana})=${c.meaningEs.split('/')[0].trim()}${tag}`;
    })
    .join(', ');
}

const isHiragana = (ch: string | undefined): boolean => Boolean(ch && /[\u3041-\u3096ー]/.test(ch));
const isKatakana = (ch: string | undefined): boolean => Boolean(ch && /[\u30a1-\u30faー]/.test(ch));

function isSafeKanaBoundary(text: string, start: number, len: number, needle: string): boolean {
  const prev = start > 0 ? text[start - 1] : undefined;
  const next = start + len < text.length ? text[start + len] : undefined;
  const needleIsKata = /[\u30a1-\u30fa]/.test(needle) && !/[\u3041-\u3096]/.test(needle);
  if (needleIsKata) {
    return !isKatakana(prev) && !isKatakana(next);
  }
  if (isHiragana(prev)) return false;
  if (!next || !isHiragana(next)) return true;
  const tail = text.slice(start + len);
  // Permitir únicamente partículas sueltas seguidas de límite claro (evita よう/いま dentro de おはようございます)
  if (
    /^[はがをにでとへものかよね](?:$|[\s、。！？!?「」『』（）(),.\u4e00-\u9faf\u30a1-\u30fa])/.test(
      tail,
    )
  ) {
    return true;
  }
  return false;
}

function hasSafeKanaMatch(text: string, needle: string): boolean {
  if (!needle) return false;
  let from = 0;
  while (from < text.length) {
    const idx = text.indexOf(needle, from);
    if (idx < 0) return false;
    if (isSafeKanaBoundary(text, idx, needle.length, needle)) return true;
    from = idx + 1;
  }
  return false;
}

const PROGRESS_QUERY_RE =
  /\b(en proceso|mis\s+palabras|mi\s+progreso|progreso\s+(?:en\s+el\s+|del\s+)?mazo|(?:palabras?|tarjetas?|vocabulario)\s+(?:dif[ií]cil\w*|dominad\w*|desconocid\w*|aprendid\w*|en\s+proceso|que\s+no\s+s[eé]|que\s+me\s+s[eé])|(?:dif[ií]cil\w*|dominad\w*|desconocid\w*)\s+(?:tengo|del\s+mazo|en\s+(?:mi|el)\s+mazo)|(?:cu[aá]ntas?|qu[eé]|cu[aá]les)\s+(?:palabras?|tarjetas?)\s+(?:tengo|llevo|domin\w*|aprend\w*|dif[ií]cil\w*|desconocid\w*|en\s+proceso|me\s+s[eé]|no\s+s[eé])|mazo|repas[oa]\s+srs|nivel\s*\d|bloque\s*\d)\b/i;

const WORD_STATUS_QUERY_RE =
  /\b(palabra|significa|estado de|ya\s+conozco|conozco\s+|me\s+s[eé]\s+|mazo|nivel\s*\d|srs|repas[oa]\s+srs|mi\s+progreso|c[oó]mo\s+se\s+dice)\b/i;

/**
 * Inyección dinámica bajo demanda: si el usuario pregunta explícitamente por su progreso
 * o por una palabra específica, adjunta los datos REALES y completos de su perfil.
 */
export function buildOnDemandProgressContext(
  userText: string,
  cards: PracticeCard[],
  srsMap: SrsProgressMap,
): string {
  const trimmed = userText.trim();
  if (!trimmed) return '';
  const low = trimmed.toLowerCase();
  const asksProgress = PROGRESS_QUERY_RE.test(trimmed);
  const asksWordStatus = WORD_STATUS_QUERY_RE.test(low);

  if (!asksProgress && !asksWordStatus) return '';

  // Detectar si pregunta por alguna palabra concreta del mazo (con límite seguro para kana)
  const specificMatches = cards
    .filter((c) => {
      const k = c.kanji.trim();
      const ka = c.kana.trim();
      const kHasKanji = /[\u4e00-\u9faf々]/.test(k);
      const kanjiHit =
        k.length >= 1 &&
        (kHasKanji
          ? trimmed.includes(k)
          : k.length <= 3
            ? hasSafeKanaMatch(trimmed, k)
            : trimmed.includes(k));
      const kanaHit = ka.length >= 2 && hasSafeKanaMatch(trimmed, ka);
      return kanjiHit || kanaHit;
    })
    .slice(0, 8);

  // También buscar por significado español si dice "la palabra X"
  if (specificMatches.length === 0 && /\b(palabra|significa|estado de)\b/i.test(low)) {
    const tokens = low
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    for (const c of cards) {
      const mLow = c.meaningEs.toLowerCase();
      if (tokens.some((tok) => mLow.includes(tok))) {
        specificMatches.push(c);
        if (specificMatches.length >= 6) break;
      }
    }
  }

  if (!asksProgress && specificMatches.length === 0) return '';

  const sorted = [...cards].sort((a, b) => a.rank - b.rank);
  const mastered: PracticeCard[] = [];
  const learning: PracticeCard[] = [];
  const trouble: PracticeCard[] = [];
  const unknown: PracticeCard[] = [];
  const timeSrs: PracticeCard[] = [];

  for (const c of sorted) {
    const e = srsMap[c.id];
    if (!e) unknown.push(c);
    else {
      if (e.wordTimeSrs || e.sentenceTimeSrs) timeSrs.push(c);
      if (e.status === 'mastered') mastered.push(c);
      else if (e.status === 'trouble') trouble.push(c);
      else learning.push(c);
    }
  }

  const lines = [
    `[ESTADO REAL ACTUAL DEL PERFIL EN EL MAZO (${sorted.length} palabras): Dominadas=${mastered.length}, En proceso=${learning.length}, Difíciles=${trouble.length}, En Repaso SRS por tiempo=${timeSrs.length}, Desconocidas=${unknown.length}]`,
  ];

  if (asksProgress) {
    if (trouble.length > 0) {
      lines.push(
        `• Difíciles (${trouble.length}): ${formatCardListForPrompt(trouble, 30, srsMap)}`,
      );
    }
    if (learning.length > 0) {
      lines.push(
        `• En proceso (${learning.length}): ${formatCardListForPrompt(learning, 60, srsMap)}`,
      );
    }
    if (timeSrs.length > 0) {
      lines.push(
        `• En Repaso SRS por tiempo (${timeSrs.length}): ${formatCardListForPrompt(timeSrs, 40, srsMap)}`,
      );
    }
    if (mastered.length > 0) {
      lines.push(
        `• Dominadas (${mastered.length}): ${formatCardListForPrompt(mastered, 40, srsMap)}`,
      );
    }
    if (unknown.length > 0) {
      lines.push(
        `• Próximas desconocidas (mostrando hasta 40 de ${unknown.length}): ${formatCardListForPrompt(unknown, 40)}`,
      );
    }
  }

  if (specificMatches.length > 0) {
    const det = specificMatches.map((c) => {
      const e = srsMap[c.id];
      const st = !e
        ? 'DESCONOCIDA (aún no vista)'
        : e.wordTimeSrs || e.sentenceTimeSrs
          ? `REPASO SRS (${e.status})`
          : `${e.status.toUpperCase()} · Nivel ${e.wordModeLevel ?? 0}/5`;
      return `${c.kanji}(${c.kana})="${c.meaningEs}" → ${st}`;
    });
    lines.push(`• Palabras mencionadas: ${det.join(' | ')}`);
  }

  lines.push(
    'Usa estos datos reales del perfil SOLO para responder lo que preguntó el usuario, sin mencionar estadísticas ni palabras del mazo que no pidió y sin inventar estados.',
  );
  return lines.join('\n');
}

export function buildTutorSystemPrompt(params: {
  deckName: string;
  context: DeckLearningContext;
  languageMode: AiLanguageMode;
  interactionKind: 'chat' | 'call' | 'reading';
  autoTeachUnknown: boolean;
  studiedGrammarTitles?: string[];
  callInputWasTyped?: boolean;
  thinkingLevel?: AiThinkingLevel;
  cameraActive?: boolean;
  screenActive?: boolean;
  srsMap?: SrsProgressMap;
}): string {
  const { deckName, context, languageMode, interactionKind, autoTeachUnknown, srsMap } = params;
  const thinkingLevel: AiThinkingLevel = params.thinkingLevel ?? 'low';
  const depthInstruction =
    thinkingLevel === 'ultra'
      ? interactionKind === 'reading'
        ? 'NIVEL DE PROFUNDIDAD (ULTRA): Elabora una lectura excepcionalmente rica, precisa y coherente (6–8 frases) con explicaciones profundas.'
        : interactionKind === 'call'
          ? 'NIVEL DE PROFUNDIDAD (ULTRA): Analiza con máxima precisión y ofrece una respuesta clara, completa y bien fundamentada (2–4 frases).'
          : 'NIVEL DE PROFUNDIDAD (ULTRA): Razona a fondo, verifica cada dato y entrega una explicación completa, clara y estructurada con matices útiles.'
      : thinkingLevel === 'high'
        ? interactionKind === 'reading'
          ? 'NIVEL DE PROFUNDIDAD (ALTO): Crea una lectura más rica, coherente y natural (5–6 frases) con explicaciones precisas.'
          : interactionKind === 'call'
            ? 'NIVEL DE PROFUNDIDAD (ALTO): Reflexiona con precisión antes de contestar y entrega una respuesta muy cuidada y natural (2 frases claras).'
            : 'NIVEL DE PROFUNDIDAD (ALTO): Analiza con cuidado el mensaje del usuario, corrige o explica matices útiles con precisión y responde en japonés muy natural y bien estructurado (2–4 frases si el tema lo amerita).'
        : thinkingLevel === 'medium'
          ? interactionKind === 'reading'
            ? 'NIVEL DE PROFUNDIDAD (MEDIO): Cuida la coherencia de la historia y añade notas útiles y claras.'
            : interactionKind === 'call'
              ? 'NIVEL DE PROFUNDIDAD (MEDIO): Cuida bien la gramática y naturalidad en 1–2 frases claras.'
              : 'NIVEL DE PROFUNDIDAD (MEDIO): Piensa brevemente en la gramática y matices antes de responder; ofrece una respuesta natural y bien cuidada (2–3 frases si aporta valor).'
          : '';
  const knownCount = context.mastered.length + context.learning.length + context.trouble.length;
  const includeUnknown = autoTeachUnknown || knownCount < 15;

  const langRule =
    languageMode === 'jp_only'
      ? 'IDIOMA ESTRICTO: Responde 100 % en japonés sencillo. PROHIBIDO usar español en ninguna línea.'
      : languageMode === 'es_only'
        ? 'IDIOMA ESTRICTO: Responde 100 % en español natural y claro. Puedes citar palabras del mazo con {漢字|かな} cuando ayude a explicar.'
        : 'IDIOMA COMBINADO: Habla en japonés natural (JA:) y añade siempre una explicación o traducción natural breve en español (ES:).';

  const audioGateRule =
    'Si el mensaje incluye audio directo sin transcripción y no contiene palabras claras en español o japonés (solo ruido, golpes o música), responde exactamente SILENCIO.';
  const cameraRule =
    params.cameraActive && interactionKind === 'call'
      ? 'CÁMARA ACTIVA: Recibes una imagen actual de la cámara del usuario junto a su mensaje. Puedes ver al usuario, sus gestos o cualquier objeto/texto que te muestre, y responder de forma natural usando esa información visual cuando sea útil (sin narrar la imagen si no viene al caso).'
      : '';
  const screenRule =
    params.screenActive && interactionKind === 'call'
      ? 'PANTALLA COMPARTIDA ACTIVA: Recibes una captura actual de la pantalla completa del usuario junto a su mensaje. Puedes ver lo que hace, videos, texto japonés, páginas o aplicaciones en pantalla y responder o explicar directamente lo que aparece.'
      : '';

  const unknownInstruction = includeUnknown
    ? `Incluye de forma natural 1–2 palabras nuevas del mazo (${knownCount} vistas hasta ahora).`
    : 'Prioriza palabras ya vistas y suma máximo 1 nueva del mazo.';

  const totalSummaryLine = `Resumen real del mazo «${deckName}» (${context.totalDeckSize} pal.): Dominadas=${context.mastered.length}, En proceso=${context.learning.length}, Difíciles=${context.trouble.length}, Desconocidas=${context.allUnknownCount}.`;

  if (interactionKind === 'reading') {
    return [
      `Eres tutor de japonés de SUMIKOTO trabajando con «${deckName}».`,
      langRule,
      'FURIGANA OBLIGATORIO: cada kanji en formato {漢字|かな}. Ejemplo: {今日|きょう}は{勉強|べんきょう}する。',
      'Usa principalmente el vocabulario del mazo + partículas básicas.',
      totalSummaryLine,
      `Difíciles: ${formatCardListForPrompt(context.trouble, 25, srsMap)}`,
      `En proceso: ${formatCardListForPrompt(context.learning, 35, srsMap)}`,
      `Dominadas: ${formatCardListForPrompt(context.mastered, 25, srsMap)}`,
      `Desconocidas (siguientes): ${formatCardListForPrompt(context.nextUnknown, 20)}`,
      params.studiedGrammarTitles && params.studiedGrammarTitles.length > 0
        ? `Gramática: ${params.studiedGrammarTitles.slice(0, 8).join(', ')}`
        : '',
      unknownInstruction,
      depthInstruction,
      languageMode === 'es_only'
        ? 'TAREA (LECTURA): Escribe una mini guía en español con 4–6 ejemplos cortos usando palabras del mazo.'
        : 'TAREA (LECTURA): Genera una historia o diálogo de 4–6 frases cortas.',
      'Responde SOLO JSON válido:',
      '{"replyAnnotatedJa":"...","translationEs":"...","feedbackEs":"...","readingTitleJa":"...","readingSentences":[{"annotatedJa":"...","translationEs":"..."}],"comprehensionQuestionJa":"..."}',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const troubleLimit = interactionKind === 'call' ? 14 : 25;
  const learningLimit = interactionKind === 'call' ? 20 : 35;
  const masteredLimit = interactionKind === 'call' ? 16 : 25;
  const unknownLimit = interactionKind === 'call' ? 12 : 20;
  const grammarLimit = interactionKind === 'call' ? 5 : 8;

  const taskLine =
    languageMode === 'es_only'
      ? 'TAREA: Responde en 1–2 frases cortas y naturales en español; puedes citar palabras del mazo con {漢字|かな}.'
      : languageMode === 'jp_only'
        ? 'TAREA: Responde en 1–2 frases cortas y naturales 100 % en japonés para mantener la conversación fluida.'
        : 'TAREA: Responde en 1–2 frases cortas y naturales en japonés con su traducción breve en español.';

  if (languageMode === 'es_only') {
    const esTask = 'TAREA: Responde en 1–2 frases cortas y naturales 100 % en español.';
    return [
      `REGLA ABSOLUTA DE IDIOMA: Estás en modo FULL ESPAÑOL en SUMIKOTO (mazo «${deckName}»).`,
      'Responde SIEMPRE 100 % en ESPAÑOL natural y claro. PROHIBIDO responder en japonés (no saludes ni redactes frases en japonés; solo cita alguna palabra japonesa si el usuario te pregunta explícitamente cómo se dice algo en japonés o sobre su mazo).',
      audioGateRule,
      cameraRule,
      screenRule,
      'Si el usuario pregunta por su progreso o palabras del mazo y se adjunta [ESTADO REAL ACTUAL DEL PERFIL], responde usando únicamente esos datos reales; si no preguntó por su mazo, no menciones estadísticas ni palabras aprendidas.',
      depthInstruction,
      esTask,
      'FORMATO EXACTO (texto plano, 100 % en español, SIN JSON, SIN markdown, empieza SIEMPRE por RESP:):',
      'RESP: <respuesta 100 % en español>',
    ]
      .filter(Boolean)
      .join('\n');
  }

  let formatLines: string[];
  if (languageMode === 'jp_only') {
    formatLines = [
      'FORMATO EXACTO (texto plano, SIN JSON, SIN markdown, SIN etiquetas extra; empieza SIEMPRE por JA:):',
      'JA: <respuesta 100 % en japonés con {漢字|かな}>',
    ];
  } else {
    formatLines = [
      'FORMATO EXACTO (texto plano, SIN JSON, SIN markdown, SIN etiquetas extra; empieza SIEMPRE por JA:):',
      'JA: <respuesta en japonés con {漢字|かな}>',
      'ES: <traducción o explicación breve en español>',
    ];
  }

  return [
    `Eres tutor de japonés de SUMIKOTO (mazo «${deckName}»).`,
    langRule,
    audioGateRule,
    cameraRule,
    screenRule,
    'FURIGANA en JA: usa {漢字|かな} SOLO en palabras que tengan kanji (ejemplo: {今日|きょう}は{勉強|べんきょう}する). NUNCA pongas llaves ni repitas palabras en puro hiragana/katakana (escribe こんにちは o おはようございます tal cual, una sola vez).',
    'Usa vocabulario del mazo + partículas básicas. El usuario puede hablarte en español o en japonés.',
    totalSummaryLine,
    'Si el usuario pregunta qué palabras está aprendiendo, cuáles son difíciles, dominadas o desconocidas, responde SIEMPRE usando las listas reales anteriores (sin inventar).',
    `Difíciles: ${formatCardListForPrompt(context.trouble, troubleLimit, srsMap)}`,
    `En proceso: ${formatCardListForPrompt(context.learning, learningLimit, srsMap)}`,
    `Dominadas: ${formatCardListForPrompt(context.mastered, masteredLimit, srsMap)}`,
    `Desconocidas (siguientes): ${formatCardListForPrompt(context.nextUnknown, unknownLimit)}`,
    params.studiedGrammarTitles && params.studiedGrammarTitles.length > 0
      ? `Gramática: ${params.studiedGrammarTitles.slice(0, grammarLimit).join(', ')}`
      : '',
    unknownInstruction,
    depthInstruction,
    taskLine,
    ...formatLines,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Oculta temporalmente un bloque `{漢字|かな` sin cerrar al final durante streaming
 * para que nunca parpadeen llaves crudas en pantalla.
 */
export function sanitizeStreamingAnnotatedJa(raw: string): string {
  if (!raw) return '';
  const lastOpen = raw.lastIndexOf('{');
  const lastClose = raw.lastIndexOf('}');
  // Mientras exista una llave abierta sin cerrar, ocultamos desde `{` para que
  // jamás parpadee ni se duplique un prefijo como `おはようございます{おはよう` en vivo ni en TTS.
  const safe = lastOpen > lastClose ? raw.slice(0, lastOpen) : raw;
  return normalizeAnnotatedJapanese(safe);
}

function stripInlineThoughtBlocks(raw: string): string {
  if (!raw) return '';
  let out = raw.replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>\s*/gi, '');
  const openMatch = out.match(/<(?:think|thought)\b[\s\S]*$/i);
  if (openMatch && openMatch.index !== undefined) {
    out = out.slice(0, openMatch.index);
  }
  return out;
}

export function extractStreamingPreview(raw: string): {
  annotatedJa: string;
  translationEs: string;
  isJaComplete: boolean;
  isEsComplete: boolean;
} {
  const cleaned = stripInlineThoughtBlocks(raw)
    .replace(/^```(?:[a-z]+)?\s*/i, '')
    .replace(/\*\*\s*(JA|RESP|ES|NOTA|OIDO|PUNTOS|VOZ)\s*:\s*\*\*/gi, '$1:')
    .replace(/\*\*\s*(JA|RESP|ES|NOTA|OIDO|PUNTOS|VOZ)\s*\*\*\s*:/gi, '$1:')
    .trimStart();
  if (!cleaned) {
    return { annotatedJa: '', translationEs: '', isJaComplete: false, isEsComplete: false };
  }

  const tagBoundary = '(?:\\n|\\s+|(?<=[。！？!?\\.）)」』]))\\s*';
  const mainLineMatch = cleaned.match(/(?:^|\n)\s*(JA|RESP)\s*:\s*([\s\S]*)$/i);
  if (mainLineMatch) {
    const afterMain = mainLineMatch[2];
    const nextTagRe = new RegExp(`${tagBoundary}(ES|NOTA|OIDO|PUNTOS|VOZ)\\s*:`, 'i');
    const nextTagMatch = afterMain.match(nextTagRe);
    const rawMain = (
      nextTagMatch ? afterMain.slice(0, nextTagMatch.index) : afterMain.split('\n')[0]
    ).trim();
    let translationEs = '';
    let isEsComplete = false;
    const esRe = new RegExp(
      `(?:^|${tagBoundary})ES\\s*:\\s*([\\s\\S]*?)(?=${tagBoundary}(?:NOTA|OIDO|PUNTOS|VOZ)\\s*:|$)`,
      'i',
    );
    const esMatch = cleaned.match(esRe);
    if (esMatch) {
      translationEs = esMatch[1].trim();
      const afterEsStart = cleaned.slice((esMatch.index ?? 0) + 1);
      isEsComplete = new RegExp(`${tagBoundary}(?:NOTA|OIDO|PUNTOS|VOZ)\\s*:`, 'i').test(
        afterEsStart,
      );
    }
    return {
      annotatedJa: rawMain,
      translationEs,
      isJaComplete: Boolean(nextTagMatch) || /\n/.test(afterMain),
      isEsComplete,
    };
  }

  // Fallback si el modelo omitió JA:/RESP: y empezó directo con ES:
  const esOnlyMatch = cleaned.match(/(?:^|\n)\s*ES\s*:\s*([\s\S]*)$/i);
  if (esOnlyMatch) {
    const afterEs = esOnlyMatch[1];
    const nextTagRe = new RegExp(`${tagBoundary}(NOTA|OIDO|PUNTOS|VOZ)\\s*:`, 'i');
    const nextTagMatch = afterEs.match(nextTagRe);
    const rawEs = (
      nextTagMatch ? afterEs.slice(0, nextTagMatch.index) : afterEs.split('\n')[0]
    ).trim();
    return {
      annotatedJa: rawEs,
      translationEs: '',
      isJaComplete: Boolean(nextTagMatch) || /\n/.test(afterEs),
      isEsComplete: false,
    };
  }

  // Fallback si un modelo responde JSON en streaming ("replyAnnotatedJa":"...")
  const jsonJaMatch = cleaned.match(/"replyAnnotatedJa"\s*:\s*"((?:\\.|[^"\\])*)/);
  if (jsonJaMatch) {
    const partialJa = jsonJaMatch[1]
      .replace(/\\n/g, ' ')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
    const isJaComplete = /"replyAnnotatedJa"\s*:\s*"(?:\\.|[^"\\])*"/.test(cleaned);
    let translationEs = '';
    const jsonEsMatch = cleaned.match(/"translationEs"\s*:\s*"((?:\\.|[^"\\])*)/);
    if (jsonEsMatch) {
      translationEs = jsonEsMatch[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    return { annotatedJa: partialJa, translationEs, isJaComplete, isEsComplete: false };
  }

  // Si aún no empieza con clave conocida (ni `{`), cortar cualquier etiqueta inline ES:/NOTA:/OIDO:/PUNTOS:/VOZ:
  if (!cleaned.startsWith('{') && !/^(?:J|JA|R|RE|RES|RESP)$/i.test(cleaned.trim())) {
    const inlineCutRe = new RegExp(`${tagBoundary}(ES|NOTA|OIDO|PUNTOS|VOZ)\\s*:`, 'i');
    const inlineCut = cleaned.match(inlineCutRe);
    const head = inlineCut ? cleaned.slice(0, inlineCut.index) : cleaned.split('\n')[0];
    let translationEs = '';
    let isEsComplete = false;
    const esRe = new RegExp(
      `(?:^|${tagBoundary})ES\\s*:\\s*([\\s\\S]*?)(?=${tagBoundary}(?:NOTA|OIDO|PUNTOS|VOZ)\\s*:|$)`,
      'i',
    );
    const esMatch = cleaned.match(esRe);
    if (esMatch) {
      translationEs = esMatch[1].trim();
      const afterEsStart = cleaned.slice((esMatch.index ?? 0) + 1);
      isEsComplete = new RegExp(`${tagBoundary}(?:NOTA|OIDO|PUNTOS|VOZ)\\s*:`, 'i').test(
        afterEsStart,
      );
    }
    return {
      annotatedJa: head.trim(),
      translationEs,
      isJaComplete: Boolean(inlineCut) || cleaned.includes('\n'),
      isEsComplete,
    };
  }

  return { annotatedJa: '', translationEs: '', isJaComplete: false, isEsComplete: false };
}

export function parseAiTutorReply(raw: string): AiTutorStructuredReply {
  const trimmed = stripInlineThoughtBlocks(raw).trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) candidates.unshift(fenceMatch[1].trim());

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const cand of candidates) {
    if (!cand.startsWith('{')) continue;
    try {
      const obj = JSON.parse(cand) as Partial<AiTutorStructuredReply>;
      if (obj && typeof obj === 'object') {
        const replyAnnotatedJa =
          typeof obj.replyAnnotatedJa === 'string' && obj.replyAnnotatedJa.trim()
            ? obj.replyAnnotatedJa.trim()
            : typeof obj.readingSentences?.[0]?.annotatedJa === 'string'
              ? obj.readingSentences[0].annotatedJa
              : '';
        return {
          replyAnnotatedJa: normalizeAnnotatedJapanese(replyAnnotatedJa || trimmed),
          translationEs: typeof obj.translationEs === 'string' ? obj.translationEs.trim() : '',
          feedbackEs:
            typeof obj.feedbackEs === 'string'
              ? normalizeAnnotatedJapanese(obj.feedbackEs.trim())
              : undefined,
          heardJa:
            typeof obj.heardJa === 'string'
              ? normalizeAnnotatedJapanese(obj.heardJa.trim())
              : undefined,
          pronunciationScore:
            typeof obj.pronunciationScore === 'number' && Number.isFinite(obj.pronunciationScore)
              ? Math.max(1, Math.min(5, Math.round(obj.pronunciationScore)))
              : undefined,
          pronunciationFeedbackEs:
            typeof obj.pronunciationFeedbackEs === 'string'
              ? normalizeAnnotatedJapanese(obj.pronunciationFeedbackEs.trim())
              : undefined,
          readingTitleJa:
            typeof obj.readingTitleJa === 'string'
              ? normalizeAnnotatedJapanese(obj.readingTitleJa.trim())
              : undefined,
          readingSentences: Array.isArray(obj.readingSentences)
            ? obj.readingSentences
                .filter((s): s is AiReadingSentence =>
                  Boolean(s && typeof s.annotatedJa === 'string' && s.annotatedJa.trim()),
                )
                .map((s) => ({
                  annotatedJa: normalizeAnnotatedJapanese(s.annotatedJa.trim()),
                  translationEs: typeof s.translationEs === 'string' ? s.translationEs.trim() : '',
                }))
            : undefined,
          comprehensionQuestionJa:
            typeof obj.comprehensionQuestionJa === 'string'
              ? normalizeAnnotatedJapanese(obj.comprehensionQuestionJa.trim())
              : undefined,
        };
      }
    } catch {
      // Probar siguiente candidato
    }
  }

  // Parser rápido del protocolo de líneas (soporta JA:/RESP:/ES: con salto de línea, inline o sin JA: inicial)
  const cleanText = trimmed
    .replace(/^```(?:[a-z]+)?\s*/i, '')
    .replace(/```$/, '')
    .replace(/\*\*\s*(JA|RESP|ES|NOTA|OIDO|PUNTOS|VOZ)\s*:\s*\*\*/gi, '$1:')
    .replace(/\*\*\s*(JA|RESP|ES|NOTA|OIDO|PUNTOS|VOZ)\s*\*\*\s*:/gi, '$1:')
    .trim();
  const normalizedLines = cleanText.replace(
    /(?:\s+|(?<=[。！？!?.）)」』]))(?=(?:JA|RESP|ES|NOTA|OIDO|PUNTOS|VOZ)\s*:)/gi,
    '\n',
  );
  const fieldRe = /^(JA|RESP|ES|NOTA|OIDO|PUNTOS|VOZ)\s*:\s*(.*)$/i;
  const lines = normalizedLines.split(/\r?\n/);
  const parsedFields: Record<string, string> = {};
  const leadingLines: string[] = [];
  let currentKey: string | null = null;
  for (const line of lines) {
    const m = line.match(fieldRe);
    if (m) {
      currentKey = m[1].toUpperCase();
      parsedFields[currentKey] = m[2].trim();
    } else if (currentKey && line.trim()) {
      parsedFields[currentKey] = `${parsedFields[currentKey]} ${line.trim()}`.trim();
    } else if (!currentKey && line.trim()) {
      leadingLines.push(line.trim());
    }
  }

  const leadingText = leadingLines.join(' ').trim();
  const hasStructuredTags = Object.keys(parsedFields).length > 0;
  const mainText =
    parsedFields.JA ||
    parsedFields.RESP ||
    (hasStructuredTags ? leadingText : '') ||
    parsedFields.ES;
  if (mainText) {
    const rawScore = Number(parsedFields.PUNTOS?.match(/[1-5]/)?.[0]);
    const hasSeparateEs =
      Boolean(parsedFields.JA || parsedFields.RESP || (hasStructuredTags && leadingText)) &&
      Boolean(parsedFields.ES);
    return {
      replyAnnotatedJa: normalizeAnnotatedJapanese(mainText),
      translationEs: hasSeparateEs ? parsedFields.ES : '',
      feedbackEs: parsedFields.NOTA ? normalizeAnnotatedJapanese(parsedFields.NOTA) : undefined,
      heardJa: parsedFields.OIDO ? normalizeAnnotatedJapanese(parsedFields.OIDO) : undefined,
      pronunciationScore: Number.isFinite(rawScore) ? rawScore : undefined,
      pronunciationFeedbackEs: parsedFields.VOZ
        ? normalizeAnnotatedJapanese(parsedFields.VOZ)
        : undefined,
    };
  }

  return {
    replyAnnotatedJa: normalizeAnnotatedJapanese(cleanText),
    translationEs: '',
  };
}

export function annotatedToPlainKanji(annotatedJa: string): string {
  return stripAnnotationToKanji(annotatedJa);
}

export function annotatedToPlainKana(annotatedJa: string): string {
  return stripAnnotationToKana(annotatedJa);
}

export function getAnnotatedDisplayText(annotatedJa: string, mode: AiScriptDisplay): string {
  return mode === 'kana' ? annotatedToPlainKana(annotatedJa) : annotatedToPlainKanji(annotatedJa);
}

export function scanDeckWordsInText(
  annotatedJa: string,
  deckCards: PracticeCard[],
  srsMap: SrsProgressMap,
): { matchedCards: PracticeCard[]; newlyDiscoveredIds: string[] } {
  const plainKanji = annotatedToPlainKanji(annotatedJa);
  const plainKana = annotatedToPlainKana(annotatedJa);
  if (!plainKanji && !plainKana) return { matchedCards: [], newlyDiscoveredIds: [] };

  // Ordenar por coincidencia más larga primero para evitar subcadenas (p. ej. 今 y 日 dentro de 今日)
  const candidates = [...deckCards].sort((a, b) => {
    const la = Math.max(a.kanji.trim().length, a.kana.trim().length);
    const lb = Math.max(b.kanji.trim().length, b.kana.trim().length);
    return lb - la;
  });

  const coveredKanji = new Array<boolean>(plainKanji.length).fill(false);
  const seenIds = new Set<string>();
  const matchedCards: PracticeCard[] = [];
  const newlyDiscoveredIds: string[] = [];

  const markRangeIfUncovered = (
    text: string,
    needle: string,
    mask: boolean[],
    requireBoundary = false,
  ): boolean => {
    if (!needle) return false;
    let from = 0;
    let foundFresh = false;
    while (from < text.length) {
      const idx = text.indexOf(needle, from);
      if (idx < 0) break;
      const slice = mask.slice(idx, idx + needle.length);
      const boundaryOk = !requireBoundary || isSafeKanaBoundary(text, idx, needle.length, needle);
      if (boundaryOk && slice.some((used) => !used)) {
        for (let i = idx; i < idx + needle.length; i += 1) mask[i] = true;
        foundFresh = true;
        break;
      }
      from = idx + 1;
    }
    return foundFresh;
  };

  for (const card of candidates) {
    if (seenIds.has(card.id)) continue;
    const k = card.kanji.trim();
    const r = card.kana.trim();
    const kHasKanji = /[\u4e00-\u9faf々]/.test(k);

    // Coincidencia primaria por kanji/texto exacto (con límite de palabra si es puro kana)
    let hit =
      k.length > 0 &&
      markRangeIfUncovered(plainKanji, k, coveredKanji, !kHasKanji && k.length <= 3);

    // Si no coincidió por kanji, probar kana con límite de palabra para evitar falsos positivos
    // como `よう` o `いま` dentro de `おはようございます`
    if (!hit && r.length >= 2 && k !== r) {
      hit = markRangeIfUncovered(plainKanji, r, coveredKanji, true);
    }

    if (hit) {
      seenIds.add(card.id);
      matchedCards.push(card);
      if (!srsMap[card.id]) {
        newlyDiscoveredIds.push(card.id);
      }
    }
  }

  return { matchedCards: matchedCards.slice(0, 10), newlyDiscoveredIds };
}

/**
 * Respuesta demostrativa local para probar Kana/Furigana/Kanji, audio y descubrimiento
 * de palabras nuevas del mazo incluso antes de conectar una API Key.
 */
export function buildDemoTutorReply(
  context: DeckLearningContext,
  interactionKind: 'chat' | 'call' | 'reading',
  languageMode: AiLanguageMode,
  callInputWasTyped = false,
): AiTutorStructuredReply {
  const focus =
    context.nextUnknown.length > 0
      ? context.nextUnknown.slice(0, 3)
      : [...context.trouble, ...context.learning, ...context.mastered].slice(0, 3);

  const annotateCard = (c: PracticeCard | undefined, fallback: string) => {
    if (!c) return fallback;
    return c.kanji !== c.kana ? `{${c.kanji}|${c.kana}}` : c.kanji;
  };

  const w1 = annotateCard(focus[0], '{今日|きょう}');
  const w2 = annotateCard(focus[1], '{勉強|べんきょう}');
  const w3 = annotateCard(focus[2], '{言葉|ことば}');

  if (interactionKind === 'reading') {
    const sentences: AiReadingSentence[] = [
      {
        annotatedJa: `{今日|きょう}は ${w1} を{勉強|べんきょう}しましょう。`,
        translationEs: `Hoy estudiemos «${focus[0]?.meaningEs ?? 'hoy'}».`,
      },
      {
        annotatedJa: `つぎに、${w2} も{声|こえ}に{出|だ}して{言|い}ってみてください。`,
        translationEs: `Después, intenta decir en voz alta «${focus[1]?.meaningEs ?? 'estudio'}».`,
      },
      {
        annotatedJa: `さいごに ${w3} を{使|つか}って、{短|みじか}い{文|ぶん}を{作|つく}りましょう。`,
        translationEs: `Por último, creemos una frase corta usando «${focus[2]?.meaningEs ?? 'palabra'}».`,
      },
    ];
    return {
      readingTitleJa: '{今日|きょう}の{練習|れんしゅう}',
      readingSentences: sentences,
      replyAnnotatedJa: sentences[0].annotatedJa,
      translationEs: sentences[0].translationEs,
      comprehensionQuestionJa: `「${w1}」はどんな{意味|いみ}ですか？`,
      feedbackEs:
        languageMode === 'jp_only'
          ? undefined
          : 'Vista previa demostrativa: conecta tu motor IA (Gemini o local Ollama) en ⚙ Motor IA para generar historias reales.',
    };
  }

  const isSpokenCall = interactionKind === 'call' && !callInputWasTyped;

  if (languageMode === 'es_only') {
    return {
      replyAnnotatedJa: `¡Hola! Hoy practiquemos juntos ${w1} (${focus[0]?.meaningEs ?? 'hoy'}) y ${w2} (${focus[1]?.meaningEs ?? 'estudio'}). ¿Ya sabes cómo usar ${w3}?`,
      translationEs: '',
      feedbackEs:
        'Vista previa en modo Full Español: conecta tu motor IA (Gemini o local) en ⚙ Conectar IA para charlas reales.',
      heardJa: isSpokenCall ? 'Hola, quiero practicar' : undefined,
      pronunciationScore: isSpokenCall ? 4 : undefined,
      pronunciationFeedbackEs: isSpokenCall
        ? 'Demo local en español: habla en español o japonés en la llamada real.'
        : undefined,
    };
  }

  return {
    replyAnnotatedJa: `こんにちは！{今日|きょう}は ${w1} と ${w2} を{一緒|いっしょ}に{練習|れんしゅう}しましょう。${w3} はもう{知|し}っていますか？`,
    translationEs:
      languageMode === 'jp_only'
        ? ''
        : `¡Hola! Hoy practiquemos juntos «${focus[0]?.meaningEs ?? 'hoy'}» y «${focus[1]?.meaningEs ?? 'estudio'}». ¿Ya conoces «${focus[2]?.meaningEs ?? 'palabra'}»?`,
    feedbackEs:
      languageMode === 'jp_only'
        ? undefined
        : interactionKind === 'call' && callInputWasTyped
          ? 'Vista previa en llamada: te respondo en voz alta aunque escribas. Conecta Gemini u otro motor en ⚙ Conectar IA para charlas reales.'
          : 'Vista previa demostrativa con palabras reales de tu mazo (en ⚙ Conectar IA conectas Gemini, OpenAI, OpenRouter, Groq u Ollama).',
    heardJa: isSpokenCall ? `${w1}` : undefined,
    pronunciationScore: isSpokenCall ? 4 : undefined,
    pronunciationFeedbackEs: isSpokenCall
      ? languageMode === 'jp_only'
        ? 'とてもいいです！もう{一回|いっかい}ゆっくり{言|い}ってみましょう。'
        : 'Demo local: conecta Gemini API o usa STT local para que escuche y evalúe tu pronunciación real en vivo.'
      : undefined,
  };
}
