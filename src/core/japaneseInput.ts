import type { PracticeCard } from '../types/app';
import type { KanjiLexicon } from './kanaKanjiDict';

const HIRAGANA_MAP: Record<string, string> = {
  // Vocales
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  // K
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  // S
  sa: 'さ', shi: 'し', si: 'し', su: 'す', se: 'せ', so: 'そ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ',
  sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
  // T
  ta: 'た', chi: 'ち', ti: 'ち', tsu: 'つ', tu: 'つ', te: 'て', to: 'と',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ',
  tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ',
  // N
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  // H
  ha: 'は', hi: 'ひ', fu: 'ふ', hu: 'ふ', he: 'へ', ho: 'ほ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  // M
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  // Y
  ya: 'や', yu: 'ゆ', yo: 'よ',
  // R
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  // W
  wa: 'わ', wi: 'ゐ', we: 'ゑ', wo: 'を',
  // N silábica explícita
  nn: 'ん', "n'": 'ん', xn: 'ん',
  // G
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  // Z
  za: 'ざ', ji: 'じ', zi: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ',
  jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  // D
  da: 'だ', di: 'ぢ', du: 'づ', dzu: 'づ', de: 'で', do: 'ど',
  dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ',
  // B
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  // P
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  // Pequeñas y extras
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ',
  la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
  xtsu: 'っ', ltu: 'っ', xtu: 'っ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ',
  lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
  '-': 'ー',
};

const VOWELS_OR_Y = new Set(['a', 'i', 'u', 'e', 'o', 'y', 'n', "'"]);
const DOUBLE_CONSONANTS = new Set([
  'k', 's', 't', 'c', 'h', 'f', 'm', 'y', 'r', 'w', 'g', 'z', 'j', 'd', 'b', 'p',
]);

const SENTENCE_PUNCT_MAP: Record<string, string> = {
  ',': '、',
  '.': '。',
  '?': '？',
  '!': '！',
};

export function hiraganaToKatakana(text: string): string {
  return text.replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60),
  );
}

export function katakanaToHiragana(text: string): string {
  return text.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60),
  );
}

/**
 * Convierte romaji escrito en vivo a Hiragana o Katakana manteniendo cualquier
 * prefijo incompleto al final (ej: "nek" -> "ねk").
 * Cuando preserveSpaces = true (modo Oración completa), conserva espacios y
 * puntuación japonesa (、。！？「」『』・), y convierte "n " en "ん ".
 */
export function convertLiveRomaji(
  rawInput: string,
  targetScript: 'hiragana' | 'katakana' = 'hiragana',
  preserveSpaces = false,
): { kana: string; pendingRomaji: string; display: string } {
  const input = rawInput.toLowerCase();
  let out = '';
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Preservar si ya escribió kana, kanji o puntuación japonesa
    if (/[\u3040-\u30ff\u30fc\u4e00-\u9faf\u3005\u3001\u3002\uff01\uff1f\u300c\u300d\u300e\u300f\u30fb\u3000\uff08\uff09\u301c\u2026]/.test(ch)) {
      out += ch;
      i += 1;
      continue;
    }

    // En modo oración, preservar espacios y convertir puntuación ASCII común
    if (preserveSpaces) {
      if (ch === ' ') {
        out += ' ';
        i += 1;
        continue;
      }
      if (SENTENCE_PUNCT_MAP[ch]) {
        out += SENTENCE_PUNCT_MAP[ch];
        i += 1;
        continue;
      }
      if (ch === '「' || ch === '」' || ch === '(' || ch === ')' || ch === '〜' || ch === '~') {
        out += ch;
        i += 1;
        continue;
      }
    }

    // Doble consonante -> sokuon (っ) antes de la siguiente sílaba
    if (
      i + 1 < input.length &&
      ch === input[i + 1] &&
      DOUBLE_CONSONANTS.has(ch)
    ) {
      out += 'っ';
      i += 1;
      continue;
    }

    // Caso especial "tch" (ej. match -> まっch)
    if (input.slice(i, i + 3) === 'tch') {
      out += 'っ';
      i += 1;
      continue;
    }

    // Coincidencia de 4, 3, 2 o 1 caracteres
    let matched = false;
    for (let len = 4; len >= 1; len -= 1) {
      if (i + len > input.length) continue;
      const slice = input.slice(i, i + len);
      if (HIRAGANA_MAP[slice]) {
        out += HIRAGANA_MAP[slice];
        i += len;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    // 'n' seguida de consonante que no sea vocal ni 'y' ni 'n' (o espacio/puntuación en modo oración) -> ん
    if (ch === 'n' && i + 1 < input.length) {
      const next = input[i + 1];
      if (!VOWELS_OR_Y.has(next)) {
        out += 'ん';
        i += 1;
        continue;
      }
    }

    // Si es un carácter suelto (buffer pendiente al final o no válido)
    const rest = input.slice(i);
    const isPrefix = Object.keys(HIRAGANA_MAP).some((k) => k.startsWith(rest));
    if (isPrefix) {
      const finalKana = targetScript === 'katakana' ? hiraganaToKatakana(out) : out;
      return {
        kana: finalKana,
        pendingRomaji: rest,
        display: `${finalKana}${rest}`,
      };
    }

    // Carácter no mapeado: avanzar sin bloquear
    if (/[a-z]/.test(ch)) {
      out += ch;
    }
    i += 1;
  }

  const finalKana = targetScript === 'katakana' ? hiraganaToKatakana(out) : out;
  return {
    kana: finalKana,
    pendingRomaji: '',
    display: finalKana,
  };
}

export function checkWordMatch(
  kanaValue: string,
  word: Pick<PracticeCard, 'kana' | 'acceptedKana'>,
): boolean {
  const normalized = katakanaToHiragana(kanaValue.trim());
  if (normalized === katakanaToHiragana(word.kana)) return true;
  return Boolean(
    word.acceptedKana?.some((ak) => katakanaToHiragana(ak) === normalized),
  );
}

export function checkLiveWordMatch(
  converted: { kana: string; pendingRomaji: string },
  word: Pick<PracticeCard, 'kana' | 'acceptedKana' | 'kanji' | 'script'>,
  rawInput = '',
  imeDisplayText = '',
): boolean {
  const validTargets = [word.kana, ...(word.acceptedKana ?? [])];
  const validHira = validTargets.map((t) => katakanaToHiragana(t));
  const convHira = katakanaToHiragana(converted.kana);

  if (converted.pendingRomaji === '' && validHira.includes(convHira)) {
    return true;
  }
  if (converted.pendingRomaji === 'n') {
    if (validHira.includes(`${convHira}ん`)) {
      return true;
    }
  }
  if (rawInput.trim() === word.kanji) {
    return true;
  }
  if (imeDisplayText && imeDisplayText.trim() === word.kanji) {
    return true;
  }
  return false;
}

export interface FuriganaToken {
  text: string;
  reading?: string;
  isTargetWord?: boolean;
  extraAccepted?: string[];
}

const HAS_KANJI_RE = /[\u4e00-\u9faf々]/;
const ONLY_KANA_RE = /^[\u3040-\u30ffー]+$/;
const ONLY_ASCII_ROMAJI_RE = /^[a-zA-Z'\-\s]+$/;

/**
 * Limpia y normaliza texto japonés con furigana `{漢字|かな}` generado por IA:
 * - Colapsa duplicados prefijados: `おはようございます{おはようございます|おはようございます}` -> `おはようございます`
 *   y `お元気{元気|げんき}` -> `お{元気|げんき}`.
 * - Colapsa duplicados sin barra: `こんにちは{こんにちは}` -> `こんにちは`.
 * - Repara kanji seguido de `{kana}` sin barra: `お元気{げんき}` -> `お{元気|げんき}`.
 * - Quita llaves sueltas `{だれ}` -> `だれ` y pares redundantes/sin kanji `{こんにちは|こんにちは}` -> `こんにちは`.
 * - Convierte lecturas en romaji sobre kanji `{元気|genki}` -> `{元気|げんき}`.
 */
export function normalizeAnnotatedJapanese(raw: string): string {
  if (!raw || !raw.includes('{')) return raw;
  let out = raw;

  // A) Colapsar repetición prefijada X{X|Y} -> {X|Y} (en bucle por si hay varias seguidas)
  for (let pass = 0; pass < 6; pass += 1) {
    const next = out.replace(/([^\s{}]{1,24})\{([^|{}]+)\|([^|{}]+)\}/g, (match, prefix: string, base: string, reading: string) => {
      if (prefix.endsWith(base)) {
        return `${prefix.slice(0, prefix.length - base.length)}{${base}|${reading}}`;
      }
      return match;
    });
    if (next === out) break;
    out = next;
  }

  // B) Colapsar duplicado prefijado sin barra X{X} -> X
  for (let pass = 0; pass < 6; pass += 1) {
    const next = out.replace(/([^\s{}]{1,24})\{([^{}|]+)\}/g, (match, prefix: string, inner: string) => {
      if (prefix.endsWith(inner)) {
        return prefix;
      }
      return match;
    });
    if (next === out) break;
    out = next;
  }

  // C) Reparar kanji seguido de {kana} sin barra: お元気{げんき} -> お{元気|げんき}
  out = out.replace(/([\u4e00-\u9faf々]+)\{([\u3040-\u30ffー]+)\}/g, '{$1|$2}');

  // D) Quitar llaves sueltas restantes sin separador |: {だれ} -> だれ
  out = out.replace(/\{([^|{}]+)\}/g, '$1');

  // E) Validar pares {X|Y}: quitar si no hay kanji o si X === Y; convertir romaji a hiragana
  out = out.replace(/\{([^|{}]+)\|([^|{}]+)\}/g, (_match, base: string, reading: string) => {
    const b = base.trim();
    const r = reading.trim();
    if (!b) return '';
    if (!r || b === r || !HAS_KANJI_RE.test(b)) {
      return b;
    }
    if (ONLY_ASCII_ROMAJI_RE.test(r)) {
      const converted = convertLiveRomaji(r, 'hiragana');
      if (converted.kana && ONLY_KANA_RE.test(converted.kana) && !converted.pendingRomaji) {
        return `{${b}|${converted.kana}}`;
      }
      return b;
    }
    return `{${b}|${r}}`;
  });

  return out;
}

/** Parsea texto japonés con anotaciones `{漢字|かな}` en segmentos de texto plano y ruby. */
export function parseFuriganaTokens(annotated: string): FuriganaToken[] {
  const normalized = normalizeAnnotatedJapanese(annotated);
  const tokens: FuriganaToken[] = [];
  const regex = /\{([^|{}]+)\|([^|{}]+)\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: normalized.slice(lastIndex, match.index) });
    }
    tokens.push({ text: match[1], reading: match[2] });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < normalized.length) {
    tokens.push({ text: normalized.slice(lastIndex) });
  }
  return tokens;
}

/** Quita espacios y puntuación japonesa/latina para validar oraciones con flexibilidad. */
export function stripSentencePunctuation(str: string): string {
  return str
    .replace(/[\s\u3000、。,.!?！？「」『』（）()・…〜~"'’“”：:;；ー－—-]/g, '')
    .trim();
}

export function stripSentencePunctuationKeepLongVowel(str: string): string {
  // Mantiene ー (prolongación katakana U+30FC) porque es fonético (ej. コーヒー)
  return str
    .replace(/[\s\u3000、。,.!?！？「」『』（）()・…〜~"'’“”：:;；－—-]/g, '')
    .trim();
}

export interface FullSentenceTarget {
  annotatedJa: string;
  tokens: FuriganaToken[];
  kanjiSentence: string;
  kanaSentence: string;
  cleanEs: string;
  acceptedTargetVariants: string[];
}

export function hasSentenceContext(card: PracticeCard): boolean {
  if (card.fullSentenceJa && card.fullSentenceJa.trim().length > 0) return true;
  if (card.contextEs && (card.contextBeforeJa || card.contextAfterJa)) return true;
  return false;
}

export function buildFullSentenceTarget(card: PracticeCard): FullSentenceTarget | null {
  if (card.fullSentenceJa && card.fullSentenceJa.trim().length > 0) {
    const annotated = card.fullSentenceJa.trim();
    const tokens = parseFuriganaTokens(annotated);
    const kanjiSentence = tokens.map((t) => t.text).join('');
    const kanaSentence = tokens.map((t) => t.reading ?? t.text).join('');
    const cleanEs = (card.fullSentenceEs || card.contextEs || card.meaningEs).replace(
      /\[([^\]]+)\]/g,
      '$1',
    );
    return {
      annotatedJa: annotated,
      tokens,
      kanjiSentence,
      kanaSentence,
      cleanEs,
      acceptedTargetVariants: [card.kana, card.kanji, ...(card.acceptedKana ?? [])],
    };
  }

  if (!card.contextEs || (!card.contextBeforeJa && !card.contextAfterJa)) {
    return null;
  }

  const beforeTokens = parseFuriganaTokens(card.contextBeforeJa || '');
  const afterTokens = parseFuriganaTokens(card.contextAfterJa || '');
  const hasKanji = card.kanji !== card.kana;
  const targetAnnotated = hasKanji ? `{${card.kanji}|${card.kana}}` : card.kana;
  const targetToken: FuriganaToken = {
    text: card.kanji,
    reading: hasKanji ? card.kana : undefined,
    isTargetWord: true,
    extraAccepted: card.acceptedKana ?? [],
  };

  const tokens = [...beforeTokens, targetToken, ...afterTokens];
  const annotatedJa = `${card.contextBeforeJa || ''}${targetAnnotated}${card.contextAfterJa || ''}`;
  const kanjiSentence = tokens.map((t) => t.text).join('');
  const kanaSentence = tokens.map((t) => t.reading ?? t.text).join('');
  const cleanEs = card.contextEs.replace(/\[([^\]]+)\]/g, '$1');

  return {
    annotatedJa,
    tokens,
    kanjiSentence,
    kanaSentence,
    cleanEs,
    acceptedTargetVariants: [card.kana, card.kanji, ...(card.acceptedKana ?? [])],
  };
}

function normToken(str: string): string {
  return katakanaToHiragana(stripSentencePunctuationKeepLongVowel(str));
}

function matchesTokensDP(candidate: string, tokens: FuriganaToken[]): boolean {
  const optionsPerToken: string[][] = tokens
    .map((tok) => {
      const variants = new Set<string>();
      const base = normToken(tok.text);
      if (base) variants.add(base);
      if (tok.reading) {
        const rd = normToken(tok.reading);
        if (rd) variants.add(rd);
      }
      if (tok.extraAccepted) {
        for (const ext of tok.extraAccepted) {
          const ex = normToken(ext);
          if (ex) variants.add(ex);
        }
      }
      return Array.from(variants);
    })
    .filter((arr) => arr.length > 0);

  if (optionsPerToken.length === 0) return false;

  const n = candidate.length;
  const m = optionsPerToken.length;
  const memo = new Map<string, boolean>();

  function dfs(pos: number, tIdx: number): boolean {
    if (tIdx === m) return pos === n;
    const key = `${pos}:${tIdx}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    for (const opt of optionsPerToken[tIdx]) {
      if (candidate.startsWith(opt, pos)) {
        if (dfs(pos + opt.length, tIdx + 1)) {
          memo.set(key, true);
          return true;
        }
      }
    }
    memo.set(key, false);
    return false;
  }

  return dfs(0, 0);
}

/**
 * Valida una oración completa en japonés aceptando:
 * - Romaji convertido completamente a kana
 * - Kanji directo (IME o tableta gráfica)
 * - Mezcla natural de kanji + kana
 * - Hiragana o Katakana indistintamente
 * - Espacios y puntuación opcionales
 */
export function checkFullSentenceMatch(
  converted: { kana: string; pendingRomaji: string },
  target: FullSentenceTarget,
  rawInput = '',
): boolean {
  const candidates: string[] = [];

  if (converted.pendingRomaji === '') {
    candidates.push(normToken(converted.kana));
  } else if (converted.pendingRomaji === 'n') {
    candidates.push(normToken(`${converted.kana}ん`));
  }

  const rawNorm = normToken(rawInput);
  if (rawNorm) {
    candidates.push(rawNorm);
  }

  const fullKanjiNorm = normToken(target.kanjiSentence);
  const fullKanaNorm = normToken(target.kanaSentence);

  for (const cand of candidates) {
    if (!cand) continue;
    if (cand === fullKanjiNorm || cand === fullKanaNorm) return true;
    if (matchesTokensDP(cand, target.tokens)) return true;
  }

  return false;
}

export interface LiveSentenceSegment {
  text: string;
  isKanji: boolean;
  spanKey?: string;
  readingKey?: string;
  candidates?: string[];
  selectedIndex?: number;
  start?: number;
  end?: number;
}

export interface ActiveImeState {
  spanKey: string;
  readingKey: string;
  candidates: string[];
  selectedIndex: number;
  start: number;
  end: number;
}

export interface LiveImeResult {
  segments: LiveSentenceSegment[];
  displayText: string;
  activeIme: ActiveImeState | null;
}

const LIVE_PUNCT_CHAR_RE = /^[\s\u3000、。,.!?！？「」『』（）()・…〜~]$/;
const HAS_CJK_LIVE_RE = /[\u4e00-\u9faf]/;

function clampCandidateIndex(idx: number, len: number): number {
  if (len <= 0) return 0;
  return ((idx % len) + len) % len;
}

/**
 * Conversión IME en vivo para modos de 1 palabra (`1 Palabra` y `Frase · 1 palabra`).
 * Solo convierte en coincidencia exacta de toda la lectura para evitar cortes parciales
 * irreales a mitad de palabra. En lecturas de 1 solo carácter espera `allowSingleKanaAuto`
 * (ej. pausa de 260ms o Espacio/Tab) o una selección manual del usuario.
 */
export function convertLiveWordKanjiBlind(
  converted: { kana: string; pendingRomaji: string; display?: string },
  lexicon: KanjiLexicon,
  opts: {
    targetScript?: 'hiragana' | 'katakana';
    selectedIndex?: number;
    allowSingleKanaAuto?: boolean;
  } = {},
): LiveImeResult {
  const raw = converted.kana ?? '';
  const pending = converted.pendingRomaji ?? '';
  const fallbackDisplay = converted.display ?? `${raw}${pending}`;

  if (opts.targetScript === 'katakana') {
    return {
      segments: fallbackDisplay ? [{ text: fallbackDisplay, isKanji: false }] : [],
      displayText: fallbackDisplay,
      activeIme: null,
    };
  }

  if (!raw || pending !== '') {
    return {
      segments: fallbackDisplay ? [{ text: fallbackDisplay, isKanji: false }] : [],
      displayText: fallbackDisplay,
      activeIme: null,
    };
  }

  const fullKey = katakanaToHiragana(raw);
  const entry = lexicon.entries.get(fullKey);
  if (!entry || entry.isKanaPreserve || entry.candidates.length < 2) {
    return {
      segments: [{ text: raw, isKanji: false }],
      displayText: raw,
      activeIme: null,
    };
  }

  if (entry.isSingleKana && !opts.allowSingleKanaAuto && opts.selectedIndex === undefined) {
    return {
      segments: [{ text: raw, isKanji: false }],
      displayText: raw,
      activeIme: null,
    };
  }

  const kanaIdx = entry.candidates.indexOf(fullKey);
  const defaultIdx = entry.autoWord ? 0 : kanaIdx >= 0 ? kanaIdx : 0;
  const selectedIndex = clampCandidateIndex(
    opts.selectedIndex !== undefined ? opts.selectedIndex : defaultIdx,
    entry.candidates.length,
  );
  const chosenText = entry.candidates[selectedIndex] ?? raw;
  const spanKey = `0:${fullKey}`;
  const isKanji = HAS_CJK_LIVE_RE.test(chosenText);
  const activeIme: ActiveImeState = {
    spanKey,
    readingKey: fullKey,
    candidates: entry.candidates,
    selectedIndex,
    start: 0,
    end: raw.length,
  };

  return {
    segments: [
      {
        text: chosenText,
        isKanji,
        spanKey,
        readingKey: fullKey,
        candidates: entry.candidates,
        selectedIndex,
        start: 0,
        end: raw.length,
      },
    ],
    displayText: chosenText,
    activeIme,
  };
}

const SINGLE_PARTICLES = new Set([
  'は', 'が', 'を', 'に', 'で', 'と', 'も', 'の', 'へ', 'か', 'や', 'よ', 'ね', 'な', 'だ',
]);
const COMPOUND_PARTICLES = new Set([
  'には', 'では', 'とは', 'にも', 'でも', 'とも', 'へは',
  'から', 'まで', 'だけ', 'ほど', 'より', 'ので', 'のに',
  'からは', 'までは', 'ては',
  'です', 'ます', 'ました', 'ません', 'でした', 'でしょう', 'ください',
]);
const CORE_LEADING_PARTICLES = new Set([
  'は', 'が', 'を', 'に', 'で', 'と', 'も', 'の', 'へ',
]);

/**
 * Convierte cualquier palabra conocida del japonés de kana a kanji en tiempo real
 * usando segmentación Viterbi DP consciente de partículas sobre un léxico global
 * 100% ciego a la respuesta. Evita que una partícula se fusione con la palabra
 * siguiente (ej. `うえ` + `は` + `な` no se convierte en `上花`).
 * Permite sobrescribir homófonos concretos mediante `overrides[spanKey]`.
 */
export function convertLiveSentenceKanjiBlind(
  converted: { kana: string; pendingRomaji: string; display?: string },
  lexicon: KanjiLexicon,
  overrides: Record<string, number> = {},
): LiveImeResult {
  const raw = converted.kana ?? '';
  const pending = converted.pendingRomaji ?? '';
  if (!raw) {
    const fallback = converted.display ?? pending;
    return {
      segments: fallback ? [{ text: fallback, isKanji: false }] : [],
      displayText: fallback,
      activeIme: null,
    };
  }

  const segments: LiveSentenceSegment[] = [];
  let rawPos = 0;

  while (rawPos < raw.length) {
    const ch = raw[rawPos];
    if (LIVE_PUNCT_CHAR_RE.test(ch)) {
      segments.push({ text: ch, isKanji: false, start: rawPos, end: rawPos + 1 });
      rawPos += 1;
      continue;
    }

    const chunkStart = rawPos;
    while (rawPos < raw.length && !LIVE_PUNCT_CHAR_RE.test(raw[rawPos])) {
      rawPos += 1;
    }
    const chunk = raw.slice(chunkStart, rawPos);
    const L = chunk.length;

    // Chunk aislado de 1 carácter (ej. `手` o `気` delimitado por espacios)
    if (L === 1) {
      const rightBounded = chunkStart + 1 === raw.length ? pending === '' : true;
      const key = katakanaToHiragana(chunk);
      const entry = rightBounded ? lexicon.entries.get(key) : undefined;
      if (!entry || entry.isKanaPreserve) {
        segments.push({ text: chunk, isKanji: false, start: chunkStart, end: chunkStart + 1 });
        continue;
      }
      const spanKey = `${chunkStart}:${key}`;
      const kanaIdx = entry.candidates.indexOf(key);
      const defaultIdx = entry.autoSentence ? 0 : kanaIdx >= 0 ? kanaIdx : 0;
      const overrideIdx = overrides[spanKey];
      const selectedIndex = clampCandidateIndex(
        overrideIdx !== undefined ? overrideIdx : defaultIdx,
        entry.candidates.length,
      );
      const chosenText = entry.candidates[selectedIndex] ?? chunk;
      segments.push({
        text: chosenText,
        isKanji: HAS_CJK_LIVE_RE.test(chosenText),
        spanKey,
        readingKey: key,
        candidates: entry.candidates,
        selectedIndex,
        start: chunkStart,
        end: chunkStart + 1,
      });
      continue;
    }

    // Viterbi DP de 3 estados sobre el chunk continuo:
    // 0 = inicio, 1 = palabra de contenido (espera partícula), 2 = partícula o modificador
    const NEG = -1e9;
    const dp: number[][] = Array.from({ length: L + 1 }, () => [NEG, NEG, NEG]);
    interface BackPtr {
      prevPos: number;
      prevState: number;
      seg: LiveSentenceSegment;
    }
    const back: (BackPtr | null)[][] = Array.from({ length: L + 1 }, () => [null, null, null]);
    dp[0][0] = 0;

    for (let pos = 0; pos < L; pos += 1) {
      for (let st = 0; st < 3; st += 1) {
        const curScore = dp[pos][st];
        if (curScore <= NEG / 2) continue;

        const absStart = chunkStart + pos;
        const c = chunk[pos];

        // Opción 1: carácter individual (partícula o kana sin coincidencia)
        {
          const isPart = SINGLE_PARTICLES.has(c);
          const gain = isPart
            ? st === 1
              ? 22
              : st === 2
                ? 4
                : 2
            : absStart === raw.length - 1
              ? -2
              : -14;
          const nextSt = isPart ? 2 : 1;
          const candScore = curScore + gain;
          if (candScore > dp[pos + 1][nextSt]) {
            dp[pos + 1][nextSt] = candScore;
            back[pos + 1][nextSt] = {
              prevPos: pos,
              prevState: st,
              seg: { text: c, isKanji: false, start: absStart, end: absStart + 1 },
            };
          }
        }

        // Opción 2: entrada de diccionario de longitud >= 2
        const maxLen = Math.min(lexicon.maxKeyLen, L - pos);
        for (let len = 2; len <= maxLen; len += 1) {
          const rawSlice = chunk.slice(pos, pos + len);
          const key = katakanaToHiragana(rawSlice);
          const entry = lexicon.entries.get(key);
          if (!entry) continue;

          // Evitar parpadeo en palabras cortas mientras se escribe una sílaba pendiente
          if (absStart + len === raw.length && pending !== '' && len <= 3 && !entry.isKanaPreserve) {
            continue;
          }

          const isCompPart = COMPOUND_PARTICLES.has(key);
          let seg: LiveSentenceSegment;
          let gain: number;
          let nextSt: number;

          if (entry.isKanaPreserve) {
            const startsCore = CORE_LEADING_PARTICLES.has(key[0]);
            gain = isCompPart
              ? len * len * 5 + len * 10 + (st === 1 ? 28 : 6)
              : len * len * 5 + len * 10 + (st === 1 && startsCore ? -14 : 0);
            nextSt = isCompPart
              ? 2
              : key.endsWith('な') || key.endsWith('の') || key.endsWith('い')
                ? 2
                : 1;
            seg = {
              text: rawSlice,
              isKanji: false,
              start: absStart,
              end: absStart + len,
            };
          } else {
            const spanKey = `${absStart}:${key}`;
            const kanaIdx = entry.candidates.indexOf(key);
            const defaultIdx = entry.autoSentence ? 0 : kanaIdx >= 0 ? kanaIdx : 0;
            const overrideIdx = overrides[spanKey];
            const selectedIndex = clampCandidateIndex(
              overrideIdx !== undefined ? overrideIdx : defaultIdx,
              entry.candidates.length,
            );
            const chosenText = entry.candidates[selectedIndex] ?? rawSlice;

            const base = len * len * 5 + len * 10;
            const startsCore = CORE_LEADING_PARTICLES.has(key[0]);
            const transPenalty =
              st === 1
                ? len === 2 && startsCore
                  ? -24
                  : len === 3 && startsCore
                    ? -18
                    : -8
                : 0;
            gain = isCompPart ? base + (st === 1 ? 28 : 6) : base + transPenalty;
            const endsMod =
              (chosenText.endsWith('い') && len >= 3) || chosenText.endsWith('な');
            nextSt = isCompPart || endsMod ? 2 : 1;

            seg = {
              text: chosenText,
              isKanji: HAS_CJK_LIVE_RE.test(chosenText),
              spanKey,
              readingKey: key,
              candidates: entry.candidates,
              selectedIndex,
              start: absStart,
              end: absStart + len,
            };
          }

          const candScore = curScore + gain;
          if (candScore > dp[pos + len][nextSt]) {
            dp[pos + len][nextSt] = candScore;
            back[pos + len][nextSt] = { prevPos: pos, prevState: st, seg };
          }
        }
      }
    }

    let bestSt = 0;
    for (let st = 1; st < 3; st += 1) {
      if (dp[L][st] > dp[L][bestSt]) bestSt = st;
    }

    const chunkSegs: LiveSentenceSegment[] = [];
    let p = L;
    let s = bestSt;
    while (p > 0) {
      const ptr = back[p][s];
      if (!ptr) break;
      chunkSegs.push(ptr.seg);
      p = ptr.prevPos;
      s = ptr.prevState;
    }
    chunkSegs.reverse();
    segments.push(...chunkSegs);
  }

  let activeIme: ActiveImeState | null = null;
  const lastSeg = segments[segments.length - 1];
  if (
    pending === '' &&
    lastSeg &&
    lastSeg.end === raw.length &&
    lastSeg.spanKey &&
    lastSeg.readingKey &&
    lastSeg.candidates &&
    lastSeg.candidates.length >= 2 &&
    lastSeg.selectedIndex !== undefined &&
    lastSeg.start !== undefined
  ) {
    activeIme = {
      spanKey: lastSeg.spanKey,
      readingKey: lastSeg.readingKey,
      candidates: lastSeg.candidates,
      selectedIndex: lastSeg.selectedIndex,
      start: lastSeg.start,
      end: lastSeg.end,
    };
  }

  if (pending) {
    segments.push({ text: pending, isKanji: false });
  }

  return {
    segments,
    displayText: segments.map((s) => s.text).join(''),
    activeIme,
  };
}
