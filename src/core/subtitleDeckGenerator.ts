import { katakanaToHiragana, normalizeAnnotatedJapanese, parseFuriganaTokens } from './japaneseInput';
import type {
  CustomDeck,
  GrammarCategoryId,
  GrammarPoint,
  PracticeCard,
  SrsProgressMap,
  SubtitleHistoryLine,
} from '../types/app';

const VALID_GRAMMAR_CATEGORIES: ReadonlySet<GrammarCategoryId> = new Set([
  'particulas_basicas',
  'particulas_alcance',
  'copula_base',
  'adjetivos',
  'verbos_tiempos',
  'conectores',
  'condicionales_mas',
]);

const SUBTITLE_DECK_INTENT_RE =
  /\b(hazme|haz|crea|crear|armame|arma|armar|genera|generar|saca|sacar)\b.{0,35}\b(mazo|deck|tarjetas?|flashcards?)\b.{0,50}\b(subt[ií]tulos?|video|anime|escuch[eéo]|historial|transcripci[oó]n)\b|\b(mazo|deck)\b.{0,30}\b(de los|del|desde los|con los)\b.{0,20}\b(subt[ií]tulos?|video|anime|historial)\b/i;

const SINGLE_PARTICLE_SKIP = new Set([
  'は', 'が', 'を', 'に', 'で', 'へ', 'と', 'も', 'や', 'の', 'か', 'ね', 'よ', 'わ', 'な', 'さ', 'ぞ', 'ぜ',
]);

function normalizeKey(raw: string): string {
  return katakanaToHiragana(raw.replace(/[\s。、！？!?・「」『』（）()〜~…]/g, '').trim());
}

export function detectSubtitleDeckChatIntent(userText: string): boolean {
  const clean = userText.trim();
  if (!clean) return false;
  return SUBTITLE_DECK_INTENT_RE.test(clean);
}

export function collectKnownVocabularyKeys(
  cards: PracticeCard[],
  srsMap: SrsProgressMap | undefined,
): { masteredKeys: Set<string>; masteredLabels: string[] } {
  const masteredKeys = new Set<string>();
  const masteredLabels: string[] = [];
  const map = srsMap ?? {};

  for (const card of cards) {
    const entry = map[card.id];
    if (!entry || entry.status !== 'mastered') continue;
    const kanjiKey = normalizeKey(card.kanji || '');
    const kanaKey = normalizeKey(card.kana || '');
    if (kanjiKey) masteredKeys.add(kanjiKey);
    if (kanaKey) masteredKeys.add(kanaKey);
    for (const acc of card.acceptedKana ?? []) {
      const ak = normalizeKey(acc);
      if (ak) masteredKeys.add(ak);
    }
    const label = card.kanji && card.kanji !== card.kana ? `${card.kanji}(${card.kana})` : card.kana || card.kanji;
    if (label && !masteredLabels.includes(label)) {
      masteredLabels.push(label);
    }
  }
  return { masteredKeys, masteredLabels };
}

function detectScript(kana: string): PracticeCard['script'] {
  const hasKata = /[\u30a0-\u30ff]/.test(kana);
  const hasHira = /[\u3040-\u309f]/.test(kana);
  if (hasKata && !hasHira) return 'katakana';
  return 'hiragana';
}

function cleanPlainJapanese(raw: string): string {
  return parseFuriganaTokens(normalizeAnnotatedJapanese(raw))
    .map((t) => t.text)
    .join('')
    .trim();
}

export function buildSubtitleDeckPrompt(
  lines: SubtitleHistoryLine[],
  opts: {
    deckNameHint?: string;
    excludeMastered: boolean;
    masteredLabels: string[];
    includeGrammar: boolean;
    maxWords?: number;
  },
): string {
  const maxWords = Math.max(5, Math.min(40, opts.maxWords ?? 20));
  const cleanLines = lines
    .map((l) => l.textJa.trim())
    .filter(Boolean)
    .slice(-120);
  const numberedLines = cleanLines.map((t, i) => `${i + 1}. ${t}`).join('\n');
  const masteredList = opts.excludeMastered && opts.masteredLabels.length > 0
    ? opts.masteredLabels.slice(0, 80).join('、')
    : '';

  const grammarSection = opts.includeGrammar
    ? `  "grammarPoints": [
    {
      "category": "particulas_basicas | particulas_alcance | copula_base | adjetivos | verbos_tiempos | conectores | condicionales_mas",
      "badge": "〜てみる",
      "title": "Nombre breve del patrón",
      "summaryEs": "Resumen de 1 línea en español",
      "explanationEs": "Explicación clara y corta en español",
      "exampleJa": "{漢字|かな} real de los subtítulos",
      "exampleEs": "Traducción al español"
    }
  ]`
    : `  "grammarPoints": []`;

  return [
    'Eres un profesor experto de japonés creando un mazo de estudio de SUMIKOTO a partir de subtítulos reales escuchados en un video.',
    opts.deckNameHint ? `Nombre sugerido base: "${opts.deckNameHint}".` : '',
    `Analiza estas líneas japonesas y extrae hasta ${maxWords} palabras útiles (sustantivos, verbos en forma diccionario, adjetivos o expresiones reales).`,
    'REGLAS ESTRICTAS:',
    '- NO incluyas partículas sueltas (は, が, を, に, で, へ, と, も, や, の, か, ね, よ).',
    '- NO inventes palabras que no aparezcan (o cuya forma base no aparezca) en los subtítulos.',
    '- En "sentenceJa" usa la frase REAL exacta de los subtítulos con furigana usando llaves {漢字|かな}.',
    '- En "kana" escribe únicamente hiragana o katakana (sin kanji ni espacios).',
    opts.excludeMastered
      ? masteredList
        ? `- EXCLUYE cualquier palabra que el estudiante YA DOMINA: ${masteredList}.`
        : '- El estudiante aún no tiene palabras dominadas; incluye vocabulario útil.'
      : '- Puedes incluir todas las palabras útiles aunque el estudiante ya las domine.',
    opts.includeGrammar
      ? '- Incluye entre 0 y 5 "grammarPoints" reales presentes en las líneas.'
      : '- Deja "grammarPoints" como [].',
    '- Responde ÚNICAMENTE con un bloque JSON válido ```json ... ``` sin texto extra antes ni después.',
    '',
    'FORMATO JSON EXACTO:',
    '```json',
    '{',
    '  "deckName": "Nombre corto en español del mazo",',
    '  "cards": [',
    '    {',
    '      "kanji": "食べる",',
    '      "kana": "たべる",',
    '      "meaningEs": "comer",',
    '      "category": "Verbos",',
    '      "sentenceJa": "{今日|きょう}はラーメンを{食|た}べたい。",',
    '      "sentenceEs": "Hoy quiero comer ramen.",',
    '      "grammarNoteEs": "Forma 〜たい expresa deseo."',
    '    }',
    '  ],',
    grammarSection,
    '}',
    '```',
    '',
    'LÍNEAS DE SUBTÍTULOS JAPONESES:',
    numberedLines,
  ]
    .filter(Boolean)
    .join('\n');
}

function tryParseJsonLoose(candidate: string): Record<string, unknown> | null {
  const cleaned = candidate
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function recoverObjectsFromArrayKey(raw: string, key: string): Record<string, unknown>[] {
  const idx = raw.indexOf(`"${key}"`);
  if (idx < 0) return [];
  const startArr = raw.indexOf('[', idx);
  if (startArr < 0) return [];
  const out: Record<string, unknown>[] = [];
  let depth = 0;
  let objStart = -1;
  let inStr = false;
  let escaped = false;
  for (let i = startArr + 1; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart >= 0) {
        const parsed = tryParseJsonLoose(raw.slice(objStart, i + 1));
        if (parsed) out.push(parsed);
        objStart = -1;
      }
    } else if (ch === ']' && depth === 0) {
      break;
    }
  }
  return out;
}

export interface ParsedSubtitleDeckResult {
  deckName: string;
  cards: PracticeCard[];
  grammarPoints: GrammarPoint[];
  excludedMasteredCount: number;
  deckIdSeed: string;
}

export function parseGeneratedDeckFromAiText(
  rawText: string,
  opts: {
    fallbackTitle: string;
    masteredKeys: Set<string>;
    excludeMastered: boolean;
    includeGrammar: boolean;
  },
): ParsedSubtitleDeckResult | null {
  const text = (rawText || '').trim();
  if (!text) return null;

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonSlice = fenced?.[1]?.trim() || (() => {
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    return first >= 0 && last > first ? text.slice(first, last + 1) : text;
  })();

  let root = tryParseJsonLoose(jsonSlice);
  let rawCards: Record<string, unknown>[] = [];
  let rawGrammar: Record<string, unknown>[] = [];

  if (root) {
    if (Array.isArray(root.cards)) {
      rawCards = root.cards.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    }
    if (Array.isArray(root.grammarPoints)) {
      rawGrammar = root.grammarPoints.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    }
  } else {
    rawCards = recoverObjectsFromArrayKey(jsonSlice, 'cards');
    rawGrammar = recoverObjectsFromArrayKey(jsonSlice, 'grammarPoints');
  }

  if (rawCards.length === 0) return null;

  const nameMatch = jsonSlice.match(/"deckName"\s*:\s*"([^"]+)"/);
  const deckName =
    (typeof root?.deckName === 'string' && root.deckName.trim()) ||
    nameMatch?.[1]?.trim() ||
    opts.fallbackTitle.trim() ||
    'Mazo de subtítulos';

  const seed = `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const seenKeys = new Set<string>();
  const cards: PracticeCard[] = [];
  let excludedMasteredCount = 0;

  for (const rc of rawCards) {
    const rawKanji = String(rc.kanji ?? rc.word ?? '').trim();
    const rawKana = String(rc.kana ?? rc.reading ?? '').trim();
    const meaningEs = String(rc.meaningEs ?? rc.meaning ?? '').trim();
    const kanji = rawKanji || rawKana;
    const kana = rawKana || (/^[\u3040-\u30ff]+$/.test(kanji) ? kanji : kanji);
    if (!kanji || !meaningEs) continue;
    if (SINGLE_PARTICLE_SKIP.has(kanji) && kanji.length === 1) continue;

    const kanjiKey = normalizeKey(kanji);
    const kanaKey = normalizeKey(kana);
    const dedupeKey = `${kanjiKey}|${kanaKey}`;
    if (!kanjiKey && !kanaKey) continue;
    if (seenKeys.has(dedupeKey)) continue;

    if (
      opts.excludeMastered &&
      ((kanjiKey && opts.masteredKeys.has(kanjiKey)) ||
        (kanaKey && opts.masteredKeys.has(kanaKey)))
    ) {
      excludedMasteredCount += 1;
      continue;
    }

    seenKeys.add(dedupeKey);
    const sentenceJaRaw = String(rc.sentenceJa ?? rc.exampleJa ?? '').trim();
    const sentenceEs = String(rc.sentenceEs ?? rc.exampleEs ?? '').trim();
    const grammarNoteEs = String(rc.grammarNoteEs ?? rc.noteEs ?? '').trim();
    const normalizedSentence = sentenceJaRaw ? normalizeAnnotatedJapanese(sentenceJaRaw) : '';
    const rank = cards.length + 1;

    cards.push({
      id: `${seed}_c_${rank}`,
      rank,
      sourceGroup: 'custom',
      kanji,
      kana,
      meaningEs,
      category: String(rc.category ?? 'Subtítulos').trim() || 'Subtítulos',
      script: detectScript(kana),
      wordKind: normalizedSentence ? 'abstract' : 'concrete',
      usualKana: kanji === kana,
      commonKanji: kanji !== kana,
      romajiHints: [],
      nuanceEs: grammarNoteEs || undefined,
      contextBeforeJa: '',
      contextAfterJa: '',
      contextEs: sentenceEs,
      fullSentenceJa: normalizedSentence || undefined,
      fullSentenceEs: sentenceEs || undefined,
      grammarNoteEs: grammarNoteEs || undefined,
      acceptedKana: Array.from(new Set([kana, katakanaToHiragana(kana)].filter(Boolean))),
    });
  }

  const grammarPoints: GrammarPoint[] = [];
  if (opts.includeGrammar) {
    rawGrammar.slice(0, 5).forEach((rg, idx) => {
      const title = String(rg.title ?? '').trim();
      const badge = String(rg.badge ?? title.slice(0, 12)).trim();
      const explanationEs = String(rg.explanationEs ?? rg.summaryEs ?? '').trim();
      if (!title || !explanationEs) return;
      const catRaw = String(rg.category ?? 'verbos_tiempos').trim() as GrammarCategoryId;
      const category: GrammarCategoryId = VALID_GRAMMAR_CATEGORIES.has(catRaw)
        ? catRaw
        : 'verbos_tiempos';
      const exJaRaw = String(rg.exampleJa ?? '').trim();
      const exJa = exJaRaw ? normalizeAnnotatedJapanese(exJaRaw) : '';
      const exEs = String(rg.exampleEs ?? '').trim();
      const plainBadge = cleanPlainJapanese(badge).replace(/[〜~]/g, '');

      grammarPoints.push({
        id: `${seed}_g_${idx + 1}`,
        category,
        badge: badge || title.slice(0, 8),
        title,
        summaryEs: String(rg.summaryEs ?? explanationEs.slice(0, 72)).trim(),
        formula: [{ text: badge || title, highlight: true }],
        explanationEs,
        examples: exJa
          ? [
              {
                annotatedJa: exJa,
                highlightTargets: plainBadge ? [plainBadge] : [],
                meaningEs: exEs || '',
                deckWordIds: [],
              },
            ]
          : [],
        deckMatchRegex: plainBadge
          ? plainBadge.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          : '。',
        isCustomDeckPoint: true,
      });
    });
  }

  if (cards.length === 0 && excludedMasteredCount === 0) return null;

  return {
    deckName,
    cards,
    grammarPoints,
    excludedMasteredCount,
    deckIdSeed: seed,
  };
}

export function buildCustomDeckFromParsed(
  parsed: ParsedSubtitleDeckResult,
  selectedCardIds: string[],
  customName: string,
): CustomDeck {
  const chosenSet = new Set(selectedCardIds);
  const filteredCards = parsed.cards
    .filter((c) => chosenSet.has(c.id))
    .map((c, idx) => ({ ...c, rank: idx + 1 }));
  return {
    id: parsed.deckIdSeed,
    name: customName.trim() || parsed.deckName || 'Mazo de subtítulos',
    description: 'Creado con IA desde historial de subtítulos japoneses',
    sourceFormat: 'manual',
    createdAt: new Date().toISOString(),
    cards: filteredCards,
    grammarPoints: parsed.grammarPoints.length > 0 ? parsed.grammarPoints : undefined,
  };
}
