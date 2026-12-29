import type { AiLanguageMode, AiThinkingLevel } from '../types/app';

const JA_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;
const LATIN_WORD_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+(?:['’-][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+)*/g;

let cachedJaWordSegmenter: Intl.Segmenter | null | undefined;
function getJaWordSegmenter(): Intl.Segmenter | null {
  if (cachedJaWordSegmenter !== undefined) return cachedJaWordSegmenter;
  try {
    const Seg = (
      Intl as unknown as {
        Segmenter?: new (
          locale: string,
          opts: { granularity: 'word' },
        ) => Intl.Segmenter;
      }
    ).Segmenter;
    cachedJaWordSegmenter = Seg ? new Seg('ja', { granularity: 'word' }) : null;
  } catch {
    cachedJaWordSegmenter = null;
  }
  return cachedJaWordSegmenter;
}

/**
 * Quita furigana `{漢字|かな}` dejando solo la forma visible (`漢字`) para contar o leer.
 */
export function stripFuriganaNotation(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\{([^|{}]+)\|[^|{}]+\}/g, '$1')
    .replace(/\{([^|{}]+)\|/g, '$1')
    .replace(/[{}]/g, '');
}

/**
 * Cuenta palabras de forma realista para texto bilingüe (español + japonés).
 * En japonés usa Intl.Segmenter('ja', { granularity: 'word' }) cuando está disponible.
 */
export function countBilingualWords(rawText: string): number {
  const plain = stripFuriganaNotation(rawText).trim();
  if (!plain) return 0;

  let count = 0;
  // Bloques japoneses (hiragana/katakana/kanji)
  const jaBlocks = plain.match(/[\u3040-\u30ff\u4e00-\u9faf々〆ヶー]+/g);
  if (jaBlocks && jaBlocks.length > 0) {
    const seg = getJaWordSegmenter();
    if (seg) {
      for (const blk of jaBlocks) {
        for (const part of seg.segment(blk)) {
          if ((part as { isWordLike?: boolean }).isWordLike) {
            count += 1;
          }
        }
      }
    } else {
      const totalJaChars = jaBlocks.reduce((acc, b) => acc + b.length, 0);
      count += Math.max(1, Math.ceil(totalJaChars / 2));
    }
  }

  // Bloques latinos / españoles / numéricos
  const withoutJa = plain.replace(/[\u3040-\u30ff\u4e00-\u9faf々〆ヶー]+/g, ' ');
  const latinMatches = withoutJa.match(LATIN_WORD_RE);
  if (latinMatches) {
    count += latinMatches.length;
  }

  return count;
}

function stripThinkBlocks(raw: string): string {
  if (!raw) return '';
  let out = raw.replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>\s*/gi, '');
  const openMatch = out.match(/<(?:think|thought)\b[\s\S]*$/i);
  if (openMatch && openMatch.index !== undefined) {
    out = out.slice(0, openMatch.index);
  }
  return out;
}

/**
 * Limpia un fragmento de respuesta larga sin recortar párrafos ni saltos de línea.
 */
export function cleanLongChunkOutput(raw: string): string {
  if (!raw) return '';
  let out = stripThinkBlocks(raw);
  out = out
    .replace(/^```(?:[a-z]+)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/^\s*(?:---+|===+)\s*\n+/, '')
    .replace(/^\s*(?:JA|RESP|ES|CONTINUACI[OÓ]N|PARTE\s+\d+)\s*:\s*/i, '')
    .replace(
      /^\s*(?:aqu[ií]\s+tienes\s+la\s+continuaci[oó]n|por\s+supuesto[,.]?\s+continuemos|continuando(?:\s+con\s+la\s+historia|\s+desde\s+donde\s+lo\s+dejamos)?|claro[,.]?\s+aqu[ií]\s+sigue)\s*[:.]?\s*\n*/i,
      '',
    );
  return out.trimStart();
}

/**
 * Une dos fragmentos eliminando cualquier pequeño solapamiento repetido al inicio del nuevo fragmento.
 */
export function stitchLongChunk(accumulated: string, nextChunkRaw: string): string {
  const prev = accumulated.trimEnd();
  let next = cleanLongChunkOutput(nextChunkRaw).trimStart();
  if (!prev) return next;
  if (!next) return prev;

  // Buscar solapamiento entre el final de `prev` y el inicio de `next` (desde 6 chars para japonés)
  const maxCheck = Math.min(180, prev.length, next.length);
  let overlapLen = 0;
  for (let len = maxCheck; len >= 6; len -= 1) {
    if (prev.endsWith(next.slice(0, len))) {
      overlapLen = len;
      break;
    }
  }
  if (overlapLen > 0) {
    next = next.slice(overlapLen).trimStart();
  }
  if (!next) return prev;

  const lastChar = prev[prev.length - 1];
  const firstChar = next[0];
  const bothJa = JA_CHAR_RE.test(lastChar) || JA_CHAR_RE.test(firstChar);
  const endsWithBreak = /\n$/.test(prev) || /^[。\n、！？!?」』）.,;:)\]]/.test(next);

  if (endsWithBreak || bothJa) {
    if (
      /[.!?。！？]$/.test(lastChar) &&
      !JA_CHAR_RE.test(firstChar) &&
      /\n/.test(next.slice(0, 40))
    ) {
      return `${prev}\n\n${next}`;
    }
    return `${prev}${bothJa ? '' : ' '}${next}`;
  }
  // Si el tramo anterior terminó en guión/paréntesis abierto o signo colgante, unir limpio
  if (/[-—(«“"']$/.test(lastChar)) {
    return `${prev}${next}`;
  }
  return `${prev} ${next}`;
}

export interface LongFormWordBounds {
  minWords: number;
  maxOverrun: number;
  softMaxWords: number;
}

export function computeLongFormWordBounds(targetWords: number): LongFormWordBounds {
  const minWords = Math.max(120, Math.round(targetWords));
  const maxOverrun = Math.max(45, Math.min(200, Math.round(minWords * 0.085)));
  return {
    minWords,
    maxOverrun,
    softMaxWords: minWords + maxOverrun,
  };
}

export type LongFormPhaseKind =
  | 'single_complete'
  | 'development'
  | 'final_close'
  | 'topup_close';

export interface LongFormChunkPlan {
  phaseKind: LongFormPhaseKind;
  isFinalPhase: boolean;
  chunkTargetWords: number;
  remainingWords: number;
  minWords: number;
  softMaxWords: number;
  maxOverrun: number;
  maxTokens: number;
  liveBoundaryStopWords: number;
  liveHardStopWords: number;
}

export function planNextLongFormChunk(
  currentWords: number,
  targetWords: number,
  _chunkIndex: number,
  languageMode: AiLanguageMode,
  maxChunkTokensCap = 8192,
): LongFormChunkPlan {
  const bounds = computeLongFormWordBounds(targetWords);
  const { minWords, maxOverrun, softMaxWords } = bounds;
  const remainingWords = Math.max(1, minWords - Math.max(0, currentWords));
  const tokensPerWord =
    languageMode === 'jp_only' ? 1.85 : languageMode === 'mixed' ? 1.7 : 1.55;
  const closingThreshold =
    minWords <= 850
      ? minWords
      : Math.min(950, Math.max(450, Math.round(minWords * 0.45)));

  const isFinalPhase = remainingWords <= closingThreshold;
  if (isFinalPhase) {
    const phaseKind: LongFormPhaseKind =
      currentWords <= 0
        ? 'single_complete'
        : remainingWords <= Math.max(160, Math.round(minWords * 0.14))
          ? 'topup_close'
          : 'final_close';
    const budgetWords = remainingWords + maxOverrun;
    const maxTokens = Math.min(
      maxChunkTokensCap,
      Math.max(240, Math.round(budgetWords * tokensPerWord * 1.18) + 120),
    );
    return {
      phaseKind,
      isFinalPhase: true,
      chunkTargetWords: remainingWords,
      remainingWords,
      minWords,
      softMaxWords,
      maxOverrun,
      maxTokens,
      liveBoundaryStopWords: softMaxWords,
      liveHardStopWords: softMaxWords,
    };
  }

  const chunkTargetWords = Math.min(
    1050,
    Math.max(400, remainingWords - Math.round(closingThreshold * 0.72)),
  );
  const maxTokens = Math.min(
    maxChunkTokensCap,
    Math.max(450, Math.round(chunkTargetWords * tokensPerWord * 1.18)),
  );
  return {
    phaseKind: 'development',
    isFinalPhase: false,
    chunkTargetWords,
    remainingWords,
    minWords,
    softMaxWords,
    maxOverrun,
    maxTokens,
    liveBoundaryStopWords: Math.max(0, currentWords) + chunkTargetWords + 120,
    liveHardStopWords: softMaxWords,
  };
}

/**
 * Detecta si una respuesta quedó cortada abruptamente (bloque de código sin cerrar,
 * sin puntuación terminal, o terminando en signo colgante).
 */
export function isAbruptEnding(rawText: string): boolean {
  const text = stripFuriganaNotation(rawText).trim();
  if (!text) return false;

  // Bloque ``` sin cerrar
  const fences = text.match(/```/g);
  if (fences && fences.length % 2 === 1) return true;

  // Signo colgante al final
  if (/[,;:—–\-(\[「『、・]$/.test(text)) return true;

  // Si termina con puntuación terminal válida (opcionalmente seguida de comilla/paréntesis de cierre)
  if (/[.!?。！？…]["'»”)」』）\]\*_]*$/.test(text)) return false;

  // Permitir cierres cortos en etiquetas/viñetas de respuesta breve
  return true;
}

/**
 * Si el streaming se pasó de un límite de palabras, recorta limpiamente en el último cierre
 * de oración/párrafo que respete `minWordCount`, evitando cortar frases a la mitad.
 */
export function findCleanSentenceCutoff(
  rawText: string,
  minWordCount: number,
): string | null {
  const text = rawText.trimEnd();
  if (!text) return null;

  // No cortar dentro de un bloque ``` abierto
  const totalFences = (text.match(/```/g) || []).length;
  if (totalFences % 2 === 1) return null;

  const endRe = /(?:[。！？!?]|\.(?=\s|\n|$))["'»”)」』）\]]*/g;
  const candidates: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = endRe.exec(text)) !== null) {
    candidates.push(m.index + m[0].length);
  }
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const slice = text.slice(0, candidates[i]).trimEnd();
    if (!slice) continue;
    const fCount = (slice.match(/```/g) || []).length;
    if (fCount % 2 === 1) continue;
    if (countBilingualWords(slice) >= minWordCount) {
      return slice;
    }
  }
  return null;
}

/**
 * Extrae el tramo final del texto acumulado (~2800 caracteres) alineado a frontera de párrafo/oración,
 * para encadenar respuestas de 10k+ palabras sin desbordar el contexto del modelo.
 */
export function extractTailForContinuation(accumulated: string, maxChars = 2800): string {
  const text = accumulated.trim();
  if (text.length <= maxChars) return text;
  const rough = text.slice(text.length - maxChars);
  const paraIdx = rough.indexOf('\n\n');
  if (paraIdx >= 0 && paraIdx < 500) {
    return rough.slice(paraIdx + 2).trimStart();
  }
  const sentMatch = rough.match(/[。！？.!?]\s*/);
  if (sentMatch && sentMatch.index !== undefined && sentMatch.index < 400) {
    return rough.slice(sentMatch.index + sentMatch[0].length).trimStart();
  }
  return rough.trimStart();
}

export function buildLongFormSystemPrompt(
  basePrompt: string,
  languageMode: AiLanguageMode,
  targetWords: number,
  isCall = false,
): string {
  const { minWords, softMaxWords } = computeLongFormWordBounds(targetWords);
  const langNote =
    languageMode === 'jp_only'
      ? 'Escribe TODO el contenido 100 % en japonés natural (sin traducir al español).'
      : languageMode === 'es_only'
        ? 'Escribe TODO el contenido en español claro y detallado.'
        : 'Escribe principalmente en japonés natural con explicaciones o secciones breves en español cuando aporten claridad.';

  return [
    basePrompt,
    '',
    '=== MODO DE RESPUESTA LARGA (PRIORIDAD MÁXIMA) ===',
    `El usuario solicitó una respuesta extensa de entre ${minWords.toLocaleString('es-ES')} y ${softMaxWords.toLocaleString('es-ES')} palabras.`,
    'Cumple el mínimo sin quedarte corto y NO te excedas del límite máximo. Jamás dejes escenas ni frases cortadas a la mitad.',
    'IGNORAR la instrucción previa de responder en «1–2 frases cortas» y NO uses etiquetas JA:/ES:/RESP:/NOTA:.',
    langNote,
    'Desarrolla el tema en profundidad, con estructura clara, párrafos fluidos y ejemplos ricos.',
    'Respeta estrictamente la fase indicada en cada turno: en turnos de DESARROLLO no cierres todavía; en turnos de CIERRE concluye de forma natural y redonda.',
    isCall
      ? 'Como estás en modo llamada de voz, mantén un ritmo narrativo natural y fluido para leerse en voz alta (evita listas con viñetas, markdown o tablas).'
      : 'Escribe en prosa continua lista para leer y escuchar en voz alta (evita tablas rotas o etiquetas internas).',
    'Si se te pide continuar una respuesta anterior, retoma EXACTAMENTE desde la última frase sin repetir lo ya escrito ni añadir saludos como «Aquí tienes la continuación».',
  ].join('\n');
}

export function buildLongFormInitialTurn(
  userText: string,
  targetWords: number,
  languageMode: AiLanguageMode,
  plan?: LongFormChunkPlan,
): string {
  const bounds = computeLongFormWordBounds(targetWords);
  const langHint =
    languageMode === 'jp_only'
      ? 'en japonés'
      : languageMode === 'es_only'
        ? 'en español'
        : 'en japonés y español';
  if (plan && !plan.isFinalPhase) {
    return `${userText}\n\n[PARTE 1 (DESARROLLO): Objetivo total ${bounds.minWords.toLocaleString('es-ES')}–${bounds.softMaxWords.toLocaleString('es-ES')} palabras ${langHint}. En esta primera parte escribe aproximadamente ${plan.chunkTargetWords.toLocaleString('es-ES')} palabras. Empieza directamente sin etiquetas JA:/ES:. NO cierres ni concluyas todavía la historia o explicación; continuará en la siguiente parte.]`;
  }
  return `${userText}\n\n[Extensión exacta solicitada: entre ${bounds.minWords.toLocaleString('es-ES')} y ${bounds.softMaxWords.toLocaleString('es-ES')} palabras ${langHint}. Empieza directamente sin etiquetas JA:/ES: y termina con un cierre completo y natural dentro de ese rango.]`;
}

export function buildLongFormContinuationTurn(
  originalUserText: string,
  accumulated: string,
  currentWords: number,
  targetWords: number,
  chunkIndex: number,
  languageMode: AiLanguageMode,
  plan?: LongFormChunkPlan,
): string {
  const bounds = computeLongFormWordBounds(targetWords);
  const remaining = Math.max(40, bounds.minWords - currentWords);
  const maxExtra = remaining + bounds.maxOverrun;
  const tail = extractTailForContinuation(accumulated, 2600);
  const langHint =
    languageMode === 'jp_only'
      ? '100 % en japonés'
      : languageMode === 'es_only'
        ? 'en español'
        : 'en japonés y español';

  if (plan?.phaseKind === 'topup_close') {
    return [
      `CIERRE FINAL BREVE para: «${originalUserText.slice(0, 260)}».`,
      `Progreso actual: ${currentWords.toLocaleString('es-ES')} / ${bounds.minWords.toLocaleString('es-ES')} palabras (faltan solo ${remaining.toLocaleString('es-ES')} palabras; límite máximo ${bounds.softMaxWords.toLocaleString('es-ES')}).`,
      `Final exacto de lo que ya escribiste:\n"""\n${tail}\n"""`,
      `Escribe un último párrafo o epílogo ${langHint} de entre ${remaining.toLocaleString('es-ES')} y ${maxExtra.toLocaleString('es-ES')} palabras que cierre de forma natural y redonda sin abrir tramas nuevas.`,
      'NO repitas frases anteriores ni añadas saludos o encabezados.',
    ].join('\n\n');
  }

  if (plan?.phaseKind === 'final_close') {
    return [
      `PARTE FINAL (parte ${chunkIndex}) para: «${originalUserText.slice(0, 260)}».`,
      `Progreso actual: ${currentWords.toLocaleString('es-ES')} / ${bounds.minWords.toLocaleString('es-ES')} palabras (escribe entre ${remaining.toLocaleString('es-ES')} y ${maxExtra.toLocaleString('es-ES')} palabras más; tope máximo total ${bounds.softMaxWords.toLocaleString('es-ES')}).`,
      `Final exacto de lo que ya escribiste:\n"""\n${tail}\n"""`,
      `Continúa ${langHint} justo después de la última frase y CONCLUYE todas las escenas o ideas con un cierre natural, completo y satisfactorio dentro de ese rango.`,
      'NO repitas frases anteriores, NO te excedas del máximo y NO dejes frases ni escenas cortadas.',
    ].join('\n\n');
  }

  const chunkGoal = plan?.chunkTargetWords ?? remaining;
  return [
    `Continúa exactamente la respuesta a: «${originalUserText.slice(0, 260)}» (DESARROLLO · parte ${chunkIndex}).`,
    `Progreso actual: ${currentWords.toLocaleString('es-ES')} / ${bounds.minWords.toLocaleString('es-ES')} palabras. En esta parte escribe aproximadamente ${chunkGoal.toLocaleString('es-ES')} palabras.`,
    `Final exacto de lo que ya escribiste:\n"""\n${tail}\n"""`,
    `Continúa ${langHint} empezando justo después de la última frase anterior.`,
    'NO repitas frases anteriores, NO hagas introducción ni resumen, y NO concluyas todavía: la siguiente parte se encargará del cierre.',
  ].join('\n\n');
}

export function buildRescueCloseTurn(
  originalUserText: string,
  accumulated: string,
  languageMode: AiLanguageMode,
  maxExtraWords = 110,
): string {
  const tail = extractTailForContinuation(accumulated, 1800);
  const langHint =
    languageMode === 'jp_only'
      ? '100 % en japonés'
      : languageMode === 'es_only'
        ? 'en español'
        : 'en japonés y español';
  return [
    `Tu texto anterior para «${originalUserText.slice(0, 220)}» quedó cortado abruptamente.`,
    `Último fragmento exacto:\n"""\n${tail}\n"""`,
    `Termina únicamente la frase/escena interrumpida y cierra de forma natural en 1 a 4 oraciones definitivas (máximo ~${maxExtraWords} palabras) ${langHint}.`,
    'NO repitas nada anterior, NO uses saludos ni etiquetas JA:/ES:, y termina obligatoriamente con puntuación final completa.',
  ].join('\n\n');
}

/**
 * Normaliza etiquetas y devuelve la vista segura durante streaming largo.
 */
export function sanitizeLongStreamingText(raw: string): string {
  const cleaned = cleanLongChunkOutput(raw);
  const lastOpen = cleaned.lastIndexOf('{');
  const lastClose = cleaned.lastIndexOf('}');
  return lastOpen > lastClose ? cleaned.slice(0, lastOpen) : cleaned;
}

export interface AutoLengthPlan {
  targetWords: number;
  useLongForm: boolean;
  reason: 'manual' | 'explicit_prompt' | 'implicit_long' | 'implicit_medium' | 'normal';
  autoLabel?: string;
  shortHintWords?: number;
}

function parseLocalizedNumericToken(rawNum: string, hasK: boolean): number {
  const cleaned = rawNum.trim();
  if (hasK) {
    const val = Number(cleaned.replace(',', '.'));
    return Number.isFinite(val) ? Math.round(val * 1000) : 0;
  }
  // Separador de miles tipo 3.000 o 3,000
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(cleaned)) {
    const val = Number(cleaned.replace(/[.,]/g, ''));
    return Number.isFinite(val) ? val : 0;
  }
  const val = Number(cleaned.replace(',', '.'));
  return Number.isFinite(val) ? Math.round(val) : 0;
}

function extractExplicitWordTarget(userText: string): number | null {
  const raw = String(userText || '').trim();
  if (!raw) return null;

  // 1. Patrones numéricos: "500 palabras", "2k palabras", "1.5k words", "1000語"
  const wordNumRe = /(\d+(?:[.,]\d+)?)\s*(k)?\s*(?:palabras?|words?|語)\b/i;
  const wordMatch = raw.match(wordNumRe);
  if (wordMatch) {
    const n = parseLocalizedNumericToken(wordMatch[1], Boolean(wordMatch[2]));
    if (n > 0) return n;
  }
  // También sin \b final para japonés (ej: "1000語")
  const jaWordMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*(k)?\s*語/i);
  if (jaWordMatch) {
    const n = parseLocalizedNumericToken(jaWordMatch[1], Boolean(jaWordMatch[2]));
    if (n > 0) return n;
  }

  // 2. Caracteres: "3000 caracteres", "1000文字"
  const charMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*(k)?\s*(?:caracteres|letras|文字)/i);
  if (charMatch) {
    const chars = parseLocalizedNumericToken(charMatch[1], Boolean(charMatch[2]));
    if (chars > 0) {
      const isJaChars = /文字/.test(charMatch[0]);
      return Math.max(10, Math.round(chars / (isJaChars ? 2.2 : 5.5)));
    }
  }

  // 3. Numerales / equivalencias escritas en español
  const low = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const writtenRules: [RegExp, number][] = [
    [/\bdiez\s+mil\s+palabras?\b/, 10000],
    [/\bcinco\s+mil\s+palabras?\b/, 5000],
    [/\btres\s+mil\s+palabras?\b/, 3000],
    [/\bdos\s+mil\s+palabras?\b/, 2000],
    [/\bun\s+mil\s+palabras?\b|\bmil\s+palabras?\b/, 1000],
    [/\bquinientas?\s+palabras?\b/, 500],
    [/\btres\s+paginas?\b/, 1500],
    [/\bdos\s+paginas?\b/, 1000],
    [/\buna\s+pagina\b/, 500],
    [/\bmedia\s+pagina\b/, 250],
  ];
  for (const [re, value] of writtenRules) {
    if (re.test(low)) return value;
  }
  return null;
}

/**
 * Evalúa automáticamente cuántas palabras conviene usar tanto en Chat como en Llamada.
 * Prioridad:
 * 1) Pedido explícito del usuario en el mensaje (gana incluso en Llamada o Auto).
 * 2) Selección manual en la barra lateral (`configuredTargetWords > 0`).
 * 3) Modo Auto: detecta si el usuario pide algo largo/detallado (p.ej. "crea una historia que no sea corta"),
 *    algo de extensión media (explicaciones/comparativas), o conversación normal breve.
 */
export function evaluateAutoResponseLength(
  userText: string,
  configuredTargetWords: number,
  opts: {
    isCall: boolean;
    hasWebResearch: boolean;
    thinkingLevel: AiThinkingLevel;
    isObservation: boolean;
    isWatchTogetherSideComment: boolean;
  },
): AutoLengthPlan {
  if (opts.isObservation) {
    return { targetWords: 0, useLongForm: false, reason: 'normal' };
  }

  // 1) Pedido explícito dentro del mensaje (gana en Chat y en Llamada)
  const explicit = extractExplicitWordTarget(userText);
  if (explicit !== null) {
    if (explicit >= 120) {
      const clamped = Math.max(120, Math.min(50000, explicit));
      return {
        targetWords: clamped,
        useLongForm: true,
        reason: 'explicit_prompt',
        autoLabel: `Pedido · ${formatWordTargetBadge(clamped)}`,
      };
    }
    return {
      targetWords: 0,
      useLongForm: false,
      reason: 'normal',
      shortHintWords: explicit,
    };
  }

  if (opts.isWatchTogetherSideComment) {
    return { targetWords: 0, useLongForm: false, reason: 'normal' };
  }

  // 2) Extensión manual elegida en la barra lateral (Chat y Llamada)
  const manual = Math.max(0, Math.round(configuredTargetWords || 0));
  if (manual > 0) {
    return {
      targetWords: manual,
      useLongForm: true,
      reason: 'manual',
    };
  }

  // 3) Modo Auto inteligente
  const clean = String(userText || '').trim();
  if (!clean) return { targetWords: 0, useLongForm: false, reason: 'normal' };
  const norm = clean.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Negación de brevedad ANTES que brevedad ("que no sea corta", "sin resumir")
  const negatedBrevity =
    /\b(?:que\s+)?no\s+(?:sea\s+|este\s+|me\s+la\s+des\s+|lo\s+hagas\s+)?(?:cort[ao]|breve|resumid[ao])\b|\bno\s+te\s+quedes\s+cort[ao]\b|\bsin\s+resumir\b|\bno\s+resumas\b|\bnada\s+cort[ao]\b/.test(
      norm,
    );
  const asksBrevity =
    !negatedBrevity &&
    /\b(?:breve|brevemente|cort[ao]|resumen\s+corto|en\s+(?:una|1|dos|2)\s+frases?|en\s+pocas\s+palabras|rapid[ao]|conciso|cortito|cortita)\b/.test(
      norm,
    );
  if (asksBrevity) {
    return { targetWords: 0, useLongForm: false, reason: 'normal' };
  }

  const veryLongCue =
    /\b(?:muy\s+larg[ao]|super\s+larg[ao]|extensisim[ao]|capitulo\s+completo|novela|exhaustiv[ao]|todo\s+sobre|a\s+fondo|guia\s+completa|en\s+profundidad|desde\s+cero\s+y\s+en\s+profundidad|ultra\s+detallad[ao]|super\s+detallad[ao])\b/.test(
      norm,
    );
  if (veryLongCue) {
    const target = opts.isCall
      ? opts.thinkingLevel === 'ultra'
        ? 1000
        : 800
      : opts.thinkingLevel === 'ultra'
        ? 1500
        : 1200;
    return {
      targetWords: target,
      useLongForm: true,
      reason: 'implicit_long',
      autoLabel: `Auto · ~${target} pal`,
    };
  }

  const creativeOrLongCue =
    negatedBrevity ||
    /\b(?:crea|escribe|inventa|redacta|cuentame|relatame|hazme|genera)\s+(?:un|una|el|la)\s+(?:historia|cuento|relato|ensayo|articulo|guia|dialogo|escena|leccion|monologo|fabula|cronica|leyenda)\b/.test(
      norm,
    ) ||
    /\b(?:larg[ao]|extens[ao]|detallad[ao]|paso\s+a\s+paso|con\s+mucho\s+detalle|bien\s+detallad[ao]|bien\s+explicad[ao]|completa\s+y\s+detallada)\b/.test(
      norm,
    ) ||
    /(?:長い|詳しく|物語を作って|小説を書いて|ストーリーを作って|エッセイ)/.test(clean);
  if (creativeOrLongCue) {
    const target = opts.isCall
      ? opts.thinkingLevel === 'ultra'
        ? 700
        : 500
      : opts.thinkingLevel === 'ultra'
        ? 1000
        : 750;
    return {
      targetWords: target,
      useLongForm: true,
      reason: 'implicit_long',
      autoLabel: `Auto · ~${target} pal`,
    };
  }

  const questionMarks = (clean.match(/[?？]/g) || []).length;
  const mediumCue =
    /\b(?:por\s+que|diferencia\s+entre|compara|como\s+funciona|como\s+se\s+usa|varios\s+ejemplos|dame\s+ejemplos|explicame|explica)\b/.test(
      norm,
    ) ||
    questionMarks >= 2 ||
    clean.length >= 180 ||
    (opts.thinkingLevel === 'ultra' && clean.length >= 25) ||
    opts.hasWebResearch;
  if (mediumCue) {
    return { targetWords: 0, useLongForm: false, reason: 'implicit_medium' };
  }

  return { targetWords: 0, useLongForm: false, reason: 'normal' };
}

export function formatWordTargetBadge(words: number): string {
  if (!words || words <= 0) return 'Auto';
  if (words >= 1000 && words % 1000 === 0) return `${words / 1000}k`;
  if (words >= 1000) return `${(words / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(words);
}
