import type { CustomDeck, GrammarPoint, PracticeCard } from '../types/app';
import {
  detectScript,
  stripAnnotationToKana,
  stripAnnotationToKanji,
} from '../shared/japaneseText';

export { detectScript };

export type DeckFieldKey =
  | 'kanji'
  | 'kana'
  | 'meaningEs'
  | 'sentenceJa'
  | 'sentenceEs'
  | 'category'
  | 'nuanceEs'
  | 'romaji';

export type ColumnMapping = Record<DeckFieldKey, number>;

export const EMPTY_COLUMN_MAPPING: ColumnMapping = {
  kanji: -1,
  kana: -1,
  meaningEs: -1,
  sentenceJa: -1,
  sentenceEs: -1,
  category: -1,
  nuanceEs: -1,
  romaji: -1,
};

export function stripHtmlAndAnkiNoise(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\[sound:[^\]]*\]/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(div|p|li)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Convierte notación Anki de furigana (ej. ` 毎日[まいにち]`) a `{毎日|まいにち}`.
 */
export function convertAnkiFurigana(raw: string): string {
  const clean = stripHtmlAndAnkiNoise(raw);
  return clean.replace(
    /([\u4e00-\u9faf\u3005\u30f6]+)\[([^\]]+)\]/g,
    (_m, kanji: string, reading: string) => `{${kanji}|${reading.trim()}}`,
  );
}

function detectDelimiter(sampleLines: string[]): '\t' | ';' | ',' {
  const counts = { '\t': 0, ';': 0, ',': 0 };
  for (const line of sampleLines.slice(0, 6)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    counts['\t'] += (line.match(/\t/g) || []).length;
    counts[';'] += (line.match(/;/g) || []).length;
    counts[','] += (line.match(/,/g) || []).length;
  }
  if (counts['\t'] >= counts[';'] && counts['\t'] >= counts[','] && counts['\t'] > 0) return '\t';
  if (counts[';'] >= counts[','] && counts[';'] > 0) return ';';
  return ',';
}

export const MAX_IMPORT_TEXT_CHARS = 20 * 1024 * 1024;
export const MAX_IMPORT_CARDS = 25000;

const NESTED_QUANTIFIER_GROUP_RE =
  /(?:\([^)]*(?:[+*]|\{\d+,?\d*\})[^)]*\)|\[[^\]]+\](?:[+*]|\{\d+,?\d*\})|\([^)]*\|[^)]*\))\s*(?:[+*?]|\{\d+)/;
const STACKED_QUANTIFIER_RE = /(?:[+*?]|\{\d+,?\d*\})\s*(?:[+*]|\{\d+)/;
const BACKREF_RE = /\\[1-9]/;
const LOOKBEHIND_RE = /\(\?</;

export function isSafeRegexPattern(pattern: unknown): pattern is string {
  if (typeof pattern !== 'string') return false;
  const p = pattern.trim();
  if (!p || p.length > 160) return false;
  if (BACKREF_RE.test(p) || LOOKBEHIND_RE.test(p)) return false;
  if (STACKED_QUANTIFIER_RE.test(p)) return false;
  // Allow simple non-quantified alternation groups like (?:ので|から[、,]) without outer repeat
  if (NESTED_QUANTIFIER_GROUP_RE.test(p)) return false;
  try {
    new RegExp(p);
    return true;
  } catch {
    return false;
  }
}

export function parseDelimitedText(
  rawText: string,
  forcedDelimiter?: '\t' | ';' | ',',
): { delimiter: '\t' | ';' | ','; rows: string[][] } {
  if (rawText.length > MAX_IMPORT_TEXT_CHARS) {
    throw new Error('El archivo excede el tamaño máximo permitido (20 MB).');
  }
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
  const delimiter = forcedDelimiter ?? detectDelimiter(rawLines);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const text = rawLines.join('\n');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) {
    rows.push(row);
  }

  return { delimiter, rows };
}

function normHeader(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function autoDetectMapping(headers: string[]): ColumnMapping {
  const map: ColumnMapping = { ...EMPTY_COLUMN_MAPPING };
  const normed = headers.map(normHeader);

  const pick = (patterns: RegExp[], exclude: number[] = []): number => {
    for (const pat of patterns) {
      const idx = normed.findIndex((h, i) => !exclude.includes(i) && pat.test(h));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  map.sentenceJa = pick([
    /sentenceja|contextja|exampleja|oracionja|fraseja|japanese.*sentence|sentence.*jp/,
    /^sentence$|^example$|^context$|^oracion$|^frase$/,
  ]);
  map.sentenceEs = pick(
    [
      /sentencees|contextes|oraciones|frasees|sentencemeaning|sentenceeng|translation.*sentence|traduccionoracion|traduccionfrase/,
      /sentence.*meaning|sentence.*trans|example.*meaning/,
    ],
    [map.sentenceJa],
  );
  map.kana = pick(
    [/^kana$|^hiragana$|^katakana$|^reading$|^lectura$|^furigana$|^yomi$/],
    [map.sentenceJa, map.sentenceEs],
  );
  map.kanji = pick(
    [/^kanji$|^expression$|^word$|^palabra$|^vocab|^japanese$|^japones$|^front$|^frente$|^term$/],
    [map.sentenceJa, map.sentenceEs, map.kana],
  );
  map.meaningEs = pick(
    [/^meaninges$|^espanol$|^spanish$|^significado$|^traduccion$|^translation$|^meaning$|^glossary$|^back$|^reverso$|^def/],
    [map.sentenceJa, map.sentenceEs, map.kana, map.kanji],
  );
  map.category = pick(
    [/^category$|^categoria$|^pos$|^tipo$|^tags?$|^etiqueta/],
    [map.sentenceJa, map.sentenceEs, map.kana, map.kanji, map.meaningEs],
  );
  map.nuanceEs = pick(
    [/^nuance$|^matiz$|^nota$|^note$|^hint$/],
    [map.sentenceJa, map.sentenceEs, map.kana, map.kanji, map.meaningEs, map.category],
  );
  map.romaji = pick(
    [/^romaji$|^romanization$/],
    [map.sentenceJa, map.sentenceEs, map.kana, map.kanji, map.meaningEs, map.category, map.nuanceEs],
  );

  // Respaldo si las columnas tienen nombres genéricos ("Campo 1", "Campo 2")
  if (map.kanji < 0 && headers.length >= 1) map.kanji = 0;
  if (map.meaningEs < 0 && headers.length >= 2) {
    map.meaningEs = map.kana === 1 ? (headers.length >= 3 ? 2 : -1) : 1;
  }

  return map;
}

export function splitSentenceForCloze(
  annotatedSentence: string,
  kanji: string,
  kana: string,
): { before: string; after: string } | null {
  if (!annotatedSentence) return null;

  // Intentar coincidencia directa sobre el texto anotado (kanji o kana)
  const targets = [kanji, kana].filter(Boolean);
  for (const t of targets) {
    const idx = annotatedSentence.indexOf(t);
    if (idx >= 0) {
      // Evitar partir dentro de una etiqueta {kanji|kana}
      const openBefore = annotatedSentence.lastIndexOf('{', idx);
      const closeBefore = annotatedSentence.lastIndexOf('}', idx);
      if (openBefore > closeBefore) {
        const closeAfter = annotatedSentence.indexOf('}', idx);
        if (closeAfter > openBefore) {
          return {
            before: annotatedSentence.slice(0, openBefore),
            after: annotatedSentence.slice(closeAfter + 1),
          };
        }
      }
      return {
        before: annotatedSentence.slice(0, idx),
        after: annotatedSentence.slice(idx + t.length),
      };
    }
  }

  return null;
}

export function buildCardsFromRows(
  rows: string[][],
  mapping: ColumnMapping,
  deckIdPrefix: string,
): PracticeCard[] {
  const cards: PracticeCard[] = [];
  const cap = Math.min(rows.length, MAX_IMPORT_CARDS);

  for (let i = 0; i < cap; i += 1) {
    const row = rows[i];
    const get = (idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');

    const rawKanji = convertAnkiFurigana(get(mapping.kanji));
    const rawKana = stripHtmlAndAnkiNoise(get(mapping.kana));
    const rawMeaning = stripHtmlAndAnkiNoise(get(mapping.meaningEs));
    const rawSentenceJa = convertAnkiFurigana(get(mapping.sentenceJa));
    const rawSentenceEs = stripHtmlAndAnkiNoise(get(mapping.sentenceEs));
    const rawCategory = stripHtmlAndAnkiNoise(get(mapping.category)) || 'Personalizado';
    const rawNuance = stripHtmlAndAnkiNoise(get(mapping.nuanceEs)) || undefined;
    const rawRomaji = stripHtmlAndAnkiNoise(get(mapping.romaji)) || '';

    const derivedKanji = stripAnnotationToKanji(rawKanji);
    const derivedKana = rawKana
      ? stripAnnotationToKana(rawKana)
      : rawKanji.includes('{')
        ? stripAnnotationToKana(rawKanji)
        : derivedKanji;

    // Permitir tarjetas solo-oración cuando no hay palabra aislada
    if (!derivedKanji && !rawSentenceJa) continue;
    if (!rawMeaning && !rawSentenceEs) continue;

    const finalKanji = derivedKanji || stripAnnotationToKanji(rawSentenceJa);
    const finalKana = derivedKana || stripAnnotationToKana(rawSentenceJa);
    const finalMeaning = rawMeaning || rawSentenceEs;
    const cleanSentenceEs = rawSentenceEs || (rawSentenceJa ? finalMeaning : '');

    const clozeSplit = rawSentenceJa
      ? splitSentenceForCloze(rawSentenceJa, finalKanji, finalKana)
      : null;

    cards.push({
      id: `${deckIdPrefix}_${i + 1}`,
      rank: cards.length + 1,
      sourceGroup: 'custom',
      kanji: finalKanji,
      kana: finalKana,
      commonKanji: finalKanji !== finalKana,
      romajiHints: rawRomaji ? [rawRomaji] : [],
      meaningEs: finalMeaning,
      category: rawCategory.split(/\s+/)[0] || 'Personalizado',
      script: detectScript(finalKana),
      wordKind: rawSentenceJa ? 'abstract' : 'concrete',
      usualKana: false,
      nuanceEs: rawNuance,
      contextBeforeJa: clozeSplit?.before ?? '',
      contextAfterJa: clozeSplit?.after ?? '',
      contextEs: clozeSplit ? cleanSentenceEs : rawSentenceEs,
      fullSentenceJa: rawSentenceJa || undefined,
      fullSentenceEs: cleanSentenceEs || undefined,
    });
  }

  return cards;
}

export function parseJsonDeck(
  rawText: string,
  fallbackName: string,
): {
  name: string;
  description?: string;
  cards: PracticeCard[];
  grammarPoints?: GrammarPoint[];
} {
  if (rawText.length > MAX_IMPORT_TEXT_CHARS) {
    throw new Error('El archivo JSON excede el tamaño máximo permitido (20 MB).');
  }
  const parsed = JSON.parse(rawText.replace(/^\uFEFF/, '')) as unknown;
  let name = fallbackName;
  let description: string | undefined;
  let grammarPoints: GrammarPoint[] | undefined;
  let items: Record<string, unknown>[] = [];

  if (Array.isArray(parsed)) {
    items = parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as {
      name?: unknown;
      description?: unknown;
      cards?: unknown;
      words?: unknown;
      grammarPoints?: unknown;
    };
    if (typeof obj.name === 'string' && obj.name.trim()) name = obj.name.trim();
    if (typeof obj.description === 'string' && obj.description.trim()) {
      description = obj.description.trim();
    }
    if (Array.isArray(obj.grammarPoints)) {
      const validPoints = obj.grammarPoints
        .filter((gp): gp is GrammarPoint => {
          if (!gp || typeof gp !== 'object') return false;
          const g = gp as Partial<GrammarPoint>;
          return (
            typeof g.id === 'string' &&
            typeof g.title === 'string' &&
            typeof g.badge === 'string' &&
            typeof g.explanationEs === 'string' &&
            Array.isArray(g.formula) &&
            Array.isArray(g.examples)
          );
        })
        .slice(0, 200)
        .map((gp) => ({
          ...gp,
          deckMatchRegex: isSafeRegexPattern(gp.deckMatchRegex)
            ? gp.deckMatchRegex
            : gp.badge.trim()
              ? gp.badge.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              : '。',
        }));
      if (validPoints.length > 0) grammarPoints = validPoints;
    }
    const list = Array.isArray(obj.cards) ? obj.cards : Array.isArray(obj.words) ? obj.words : [];
    items = list
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .slice(0, MAX_IMPORT_CARDS);
  }

  const deckPrefix = `c_${Date.now().toString(36)}`;
  const cards: PracticeCard[] = [];

  items.forEach((item, idx) => {
    const str = (...keys: string[]) => {
      for (const k of keys) {
        const v = item[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return '';
    };

    const rawKanji = convertAnkiFurigana(str('kanji', 'expression', 'word', 'japanese', 'front'));
    const rawKana = stripHtmlAndAnkiNoise(str('kana', 'reading', 'hiragana', 'furigana'));
    const meaningEs = stripHtmlAndAnkiNoise(str('meaningEs', 'meaning', 'spanish', 'espanol', 'back'));
    const fullSentenceJa = convertAnkiFurigana(
      str('fullSentenceJa', 'sentenceJa', 'sentence', 'example', 'contextJa'),
    );
    const fullSentenceEs = stripHtmlAndAnkiNoise(
      str('fullSentenceEs', 'sentenceEs', 'contextEs', 'exampleEs'),
    );
    const contextBeforeJa = convertAnkiFurigana(str('contextBeforeJa'));
    const contextAfterJa = convertAnkiFurigana(str('contextAfterJa'));
    const category = stripHtmlAndAnkiNoise(str('category', 'tag', 'pos')) || 'Personalizado';
    const nuanceEs = stripHtmlAndAnkiNoise(str('nuanceEs', 'nuance', 'note')) || undefined;
    const grammarNoteEs = stripHtmlAndAnkiNoise(str('grammarNoteEs', 'grammarNote')) || undefined;
    const customImageDataUrl = sanitizeMediaDataUrl(item.customImageDataUrl, 'image');
    const customAudioDataUrl = sanitizeMediaDataUrl(item.customAudioDataUrl, 'audio');
    const customAudioName =
      typeof item.customAudioName === 'string' && item.customAudioName.trim()
        ? item.customAudioName.trim()
        : undefined;
    const customSentenceAudioDataUrl = sanitizeMediaDataUrl(
      item.customSentenceAudioDataUrl,
      'audio',
    );
    const customSentenceAudioName =
      typeof item.customSentenceAudioName === 'string' && item.customSentenceAudioName.trim()
        ? item.customSentenceAudioName.trim()
        : undefined;
    const romaji = stripHtmlAndAnkiNoise(str('romaji'));

    const kanji = stripAnnotationToKanji(rawKanji) || stripAnnotationToKanji(fullSentenceJa);
    const kana = rawKana
      ? stripAnnotationToKana(rawKana)
      : rawKanji.includes('{')
        ? stripAnnotationToKana(rawKanji)
        : kanji || stripAnnotationToKana(fullSentenceJa);

    if (!kanji && !fullSentenceJa) return;
    if (!meaningEs && !fullSentenceEs) return;

    const clozeSplit =
      !contextBeforeJa && !contextAfterJa && fullSentenceJa
        ? splitSentenceForCloze(fullSentenceJa, kanji, kana)
        : null;

    cards.push({
      id: str('id') || `${deckPrefix}_${idx + 1}`,
      rank: cards.length + 1,
      sourceGroup: 'custom',
      kanji,
      kana,
      acceptedKana: Array.isArray(item.acceptedKana)
        ? (item.acceptedKana as unknown[]).filter((a): a is string => typeof a === 'string')
        : undefined,
      commonKanji: kanji !== kana,
      romajiHints: romaji ? [romaji] : [],
      meaningEs: meaningEs || fullSentenceEs,
      category,
      script: detectScript(kana),
      wordKind: fullSentenceJa ? 'abstract' : 'concrete',
      usualKana: Boolean(item.usualKana),
      nuanceEs,
      contextBeforeJa: contextBeforeJa || clozeSplit?.before || '',
      contextAfterJa: contextAfterJa || clozeSplit?.after || '',
      contextEs: fullSentenceEs || (clozeSplit ? meaningEs : ''),
      fullSentenceJa: fullSentenceJa || undefined,
      fullSentenceEs: fullSentenceEs || undefined,
      customImageDataUrl,
      customAudioDataUrl,
      customAudioName,
      customSentenceAudioDataUrl,
      customSentenceAudioName,
      grammarNoteEs,
    });
  });

  return { name, description, cards, grammarPoints };
}

const IMAGE_DATA_URL_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=\s]+$/i;
const AUDIO_DATA_URL_RE =
  /^data:audio\/(?:mpeg|mp3|wav|x-wav|ogg|webm|mp4|aac|flac);base64,[A-Za-z0-9+/=\s]+$/i;
const MAX_IMAGE_DATA_URL_LEN = 8 * 1024 * 1024;
const MAX_AUDIO_DATA_URL_LEN = 12 * 1024 * 1024;

export function sanitizeMediaDataUrl(
  raw: unknown,
  kind: 'image' | 'audio',
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const maxLen = kind === 'image' ? MAX_IMAGE_DATA_URL_LEN : MAX_AUDIO_DATA_URL_LEN;
  if (trimmed.length > maxLen) return undefined;
  const re = kind === 'image' ? IMAGE_DATA_URL_RE : AUDIO_DATA_URL_RE;
  return re.test(trimmed) ? trimmed : undefined;
}

export function createDeckCsvTemplate(): string {
  return [
    'kanji,kana,meaningEs,sentenceJa,sentenceEs,category,nuanceEs',
    '食べる,たべる,Comer,{毎日|まいにち}りんごを{食|た}べる。,Todos los días como una manzana.,Verbos,acción cotidiana',
    '猫,ねこ,Gato,{庭|にわ}に{小|ちい}さい{猫|ねこ}がいる。,Hay un gato pequeño en el jardín.,Animales,',
    '勉強,べんきょう,Estudio,{日本語|にほんご}を{勉強|べんきょう}する。,Estudio japonés.,Sustantivos,',
  ].join('\n');
}

export function createDeckJsonTemplate(): string {
  const sample: Pick<CustomDeck, 'name' | 'description'> & {
    cards: Array<Record<string, string>>;
  } = {
    name: 'Mazo de ejemplo SUMIKOTO',
    description: 'Plantilla con palabras y oraciones completas usando furigana {漢字|かな}.',
    cards: [
      {
        kanji: '食べる',
        kana: 'たべる',
        meaningEs: 'Comer',
        sentenceJa: '{毎日|まいにち}りんごを{食|た}べる。',
        sentenceEs: 'Todos los días como una manzana.',
        category: 'Verbos',
      },
      {
        kanji: '猫',
        kana: 'ねこ',
        meaningEs: 'Gato',
        sentenceJa: '{庭|にわ}に{小|ちい}さい{猫|ねこ}がいる。',
        sentenceEs: 'Hay un gato pequeño en el jardín.',
        category: 'Animales',
      },
    ],
  };
  return JSON.stringify(sample, null, 2);
}

export function exportDeckToJson(deck: CustomDeck): string {
  return JSON.stringify(deck, null, 2);
}
