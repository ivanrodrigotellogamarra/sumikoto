import { buildAnswerBlindKanjiLexicon } from './kanaKanjiDict';
import {
  checkFullSentenceMatch,
  checkWordMatch,
  katakanaToHiragana,
  parseFuriganaTokens,
  type FullSentenceTarget,
} from './japaneseInput';
import type { CustomDeck, PracticeCard } from '../types/app';

const JA_PUNCT_CLEAN_RE = /[\s\u3000。、！？!?…・「」『』（）()【】《》〜~ー—\-,.:"'`]+/g;
const JA_NOISE_SINGLE_CHARS = new Set(['ん', 'あ', 'え', 'う', 'お', 'い', 'っ']);

const COMMON_HOMOPHONE_READINGS: ReadonlyArray<[string, string]> = [
  ['橋', 'はし'],
  ['箸', 'はし'],
  ['端', 'はし'],
  ['紙', 'かみ'],
  ['神', 'かみ'],
  ['髪', 'かみ'],
  ['雨', 'あめ'],
  ['飴', 'あめ'],
  ['花', 'はな'],
  ['鼻', 'はな'],
  ['川', 'かわ'],
  ['河', 'かわ'],
  ['皮', 'かわ'],
  ['雲', 'くも'],
  ['蜘蛛', 'くも'],
  ['木', 'き'],
  ['気', 'き'],
  ['目', 'め'],
  ['芽', 'め'],
  ['歯', 'は'],
  ['葉', 'は'],
  ['日', 'ひ'],
  ['火', 'ひ'],
  ['耳', 'みみ'],
  ['家', 'いえ'],
  ['買う', 'かう'],
  ['飼う', 'かう'],
  ['聞く', 'きく'],
  ['効く', 'きく'],
  ['書く', 'かく'],
  ['描く', 'かく'],
  ['見る', 'みる'],
  ['観る', 'みる'],
  ['会う', 'あう'],
  ['合う', 'あう'],
  ['逢う', 'あう'],
  ['知る', 'しる'],
  ['汁', 'しる'],
  ['取る', 'とる'],
  ['撮る', 'とる'],
  ['鳴く', 'なく'],
  ['泣く', 'なく'],
  ['無く', 'なく'],
  ['降る', 'ふる'],
  ['振る', 'ふる'],
  ['切る', 'きる'],
  ['着る', 'きる'],
  ['居る', 'いる'],
  ['要る', 'いる'],
  ['成る', 'なる'],
  ['鳴る', 'なる'],
  ['行く', 'いく'],
  ['今日', 'きょう'],
  ['明日', 'あした'],
  ['昨日', 'きのう'],
  ['今', 'いま'],
  ['私', 'わたし'],
  ['僕', 'ぼく'],
  ['俺', 'おれ'],
  ['何', 'なに'],
  ['誰', 'だれ'],
  ['人', 'ひと'],
  ['水', 'みず'],
  ['山', 'やま'],
  ['空', 'そら'],
  ['海', 'うみ'],
  ['風', 'かぜ'],
  ['星', 'ほし'],
  ['月', 'つき'],
  ['犬', 'いぬ'],
  ['猫', 'ねこ'],
  ['鳥', 'とり'],
  ['魚', 'さかな'],
  ['本', 'ほん'],
  ['車', 'くるま'],
  ['駅', 'えき'],
  ['町', 'まち'],
  ['店', 'みせ'],
  ['道', 'みち'],
  ['部屋', 'へや'],
  ['学校', 'がっこう'],
  ['先生', 'せんせい'],
  ['友達', 'ともだち'],
  ['時間', 'じかん'],
  ['名前', 'なまえ'],
  ['言葉', 'ことば'],
  ['音楽', 'おんがく'],
  ['映画', 'えいが'],
  ['天気', 'てんき'],
  ['朝', 'あさ'],
  ['昼', 'ひる'],
  ['夜', 'よる'],
  ['手', 'て'],
  ['足', 'あし'],
  ['顔', 'かお'],
  ['口', 'くち'],
  ['心', 'こころ'],
  ['声', 'こえ'],
  ['力', 'ちから'],
  ['光', 'ひかり'],
  ['音', 'おと'],
  ['色', 'いろ'],
  ['味', 'あじ'],
  ['飯', 'はん'],
  ['ご飯', 'ごはん'],
  ['お茶', 'おちゃ'],
  ['林檎', 'りんご'],
  ['リンゴ', 'りんご'],
  ['りんご', 'りんご'],
  ['桜', 'さくら'],
];

export type ReverseKanjiReadingMap = Map<string, Set<string>>;

function addReading(map: ReverseKanjiReadingMap, surface: string, reading: string) {
  const s = surface.trim();
  const r = katakanaToHiragana(reading.trim().replace(JA_PUNCT_CLEAN_RE, ''));
  if (!s || !r || s === r) return;
  if (!/[\u4e00-\u9faf々]/.test(s)) return;
  let set = map.get(s);
  if (!set) {
    set = new Set<string>();
    map.set(s, set);
  }
  set.add(r);
}

export function buildReverseKanjiReadingMap(
  builtinCards: PracticeCard[],
  customDecks: CustomDeck[] = [],
): ReverseKanjiReadingMap {
  const map: ReverseKanjiReadingMap = new Map();

  for (const [kanji, kana] of COMMON_HOMOPHONE_READINGS) {
    addReading(map, kanji, kana);
  }

  // Invertir el lexicón completo usado por el IME
  const lexicon = buildAnswerBlindKanjiLexicon(builtinCards, customDecks);
  for (const [kana, entry] of lexicon.entries.entries()) {
    for (const cand of entry.candidates) {
      addReading(map, cand, kana);
    }
  }

  // Añadir todas las tarjetas y sus pares {漢字|かな}
  const allCards: PracticeCard[] = [...builtinCards];
  for (const deck of customDecks) allCards.push(...deck.cards);

  for (const card of allCards) {
    if (card.kanji && card.kana) {
      addReading(map, card.kanji, card.kana);
    }
    for (const acc of card.acceptedKana ?? []) {
      if (card.kanji) addReading(map, card.kanji, acc);
    }
    if (card.fullSentenceJa) {
      for (const tok of parseFuriganaTokens(card.fullSentenceJa)) {
        if (tok.reading && tok.text) {
          addReading(map, tok.text, tok.reading);
        }
      }
    }
  }

  return map;
}

export function normalizeSpokenJa(raw: string): string {
  return katakanaToHiragana((raw || '').replace(JA_PUNCT_CLEAN_RE, '').trim());
}

function collapseImmediateRepeat(str: string): string {
  if (str.length < 4 || str.length % 2 !== 0) return str;
  const half = str.length / 2;
  const a = str.slice(0, half);
  const b = str.slice(half);
  return a === b ? a : str;
}

function normalizePhoneticParticles(hira: string): string {
  return hira
    .replace(/は/g, 'わ')
    .replace(/を/g, 'お')
    .replace(/へ/g, 'え');
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

export function textToHiraganaReadings(
  text: string,
  reverseMap: ReverseKanjiReadingMap,
  extraPairs: Array<[string, string]> = [],
): string[] {
  const cleaned = (text || '').replace(JA_PUNCT_CLEAN_RE, '').trim();
  if (!cleaned) return [];

  const localMap = new Map<string, string[]>();
  for (const [k, r] of extraPairs) {
    const ck = k.trim();
    const cr = katakanaToHiragana(r.trim());
    if (!ck || !cr) continue;
    const prev = localMap.get(ck) ?? [];
    if (!prev.includes(cr)) prev.push(cr);
    localMap.set(ck, prev);
  }

  let maxLen = 1;
  for (const k of localMap.keys()) if (k.length > maxLen) maxLen = k.length;
  for (const k of reverseMap.keys()) if (k.length > maxLen) maxLen = Math.min(8, k.length);

  const candidatesAt = (pos: number): Array<{ len: number; readings: string[] }> => {
    const limit = Math.min(maxLen, cleaned.length - pos);
    for (let len = limit; len >= 1; len -= 1) {
      const sub = cleaned.slice(pos, pos + len);
      const local = localMap.get(sub);
      if (local && local.length > 0) {
        return [{ len, readings: local }];
      }
      const global = reverseMap.get(sub);
      if (global && global.size > 0) {
        return [{ len, readings: Array.from(global).slice(0, 4) }];
      }
    }
    const ch = katakanaToHiragana(cleaned[pos]);
    return [{ len: 1, readings: [ch] }];
  };

  let paths = [''];
  let idx = 0;
  while (idx < cleaned.length) {
    const match = candidatesAt(idx)[0];
    const nextPaths: string[] = [];
    for (const p of paths) {
      for (const r of match.readings) {
        nextPaths.push(p + r);
        if (nextPaths.length >= 24) break;
      }
      if (nextPaths.length >= 24) break;
    }
    paths = nextPaths;
    idx += match.len;
  }

  const out = new Set<string>();
  for (const p of paths) {
    const norm = katakanaToHiragana(p);
    if (norm) {
      out.add(norm);
      const collapsed = collapseImmediateRepeat(norm);
      if (collapsed !== norm) out.add(collapsed);
    }
  }
  return Array.from(out);
}

export interface VoiceMatchResult {
  matched: boolean;
  isNoise: boolean;
  normalizedHeard: string;
  matchedDisplay: string;
}

export function matchVoiceAnswer(params: {
  heardText: string;
  card: PracticeCard;
  isSentenceMode: boolean;
  sentenceTarget: FullSentenceTarget | null;
  reverseMap: ReverseKanjiReadingMap;
}): VoiceMatchResult {
  const { heardText, card, isSentenceMode, sentenceTarget, reverseMap } = params;
  const normalizedHeard = normalizeSpokenJa(heardText);
  const targetRefKana = isSentenceMode && sentenceTarget
    ? normalizeSpokenJa(sentenceTarget.kanaSentence)
    : normalizeSpokenJa(card.kana);

  // Filtro anti-ruido: vacío o 1 sola vocal/nasal suelta cuando el objetivo tiene >= 2 caracteres
  if (
    !normalizedHeard ||
    (targetRefKana.length >= 2 &&
      normalizedHeard.length === 1 &&
      JA_NOISE_SINGLE_CHARS.has(normalizedHeard))
  ) {
    return {
      matched: false,
      isNoise: true,
      normalizedHeard,
      matchedDisplay: '',
    };
  }

  if (isSentenceMode && sentenceTarget) {
    const cleanedRaw = heardText.replace(JA_PUNCT_CLEAN_RE, '').trim();
    if (checkFullSentenceMatch({ kana: cleanedRaw, pendingRomaji: '' }, sentenceTarget)) {
      return {
        matched: true,
        isNoise: false,
        normalizedHeard,
        matchedDisplay: sentenceTarget.kanjiSentence,
      };
    }

    const extraPairs: Array<[string, string]> = [];
    for (const tok of parseFuriganaTokens(sentenceTarget.annotatedJa)) {
      if (tok.reading && tok.text) {
        extraPairs.push([tok.text, tok.reading]);
      }
    }
    const heardReadings = textToHiraganaReadings(heardText, reverseMap, extraPairs);
    const targetReadings = Array.from(
      new Set([
        normalizeSpokenJa(sentenceTarget.kanaSentence),
        ...textToHiraganaReadings(sentenceTarget.kanjiSentence, reverseMap, extraPairs),
      ].filter(Boolean)),
    );

    const targetPhonetic = targetReadings.map(normalizePhoneticParticles);
    for (const hr of heardReadings) {
      const hPhon = normalizePhoneticParticles(hr);
      for (const tp of targetPhonetic) {
        if (hPhon === tp) {
          return {
            matched: true,
            isNoise: false,
            normalizedHeard: hr,
            matchedDisplay: sentenceTarget.kanjiSentence,
          };
        }
        if (tp.length >= 6) {
          const dist = levenshteinDistance(hPhon, tp);
          const sim = 1 - dist / Math.max(hPhon.length, tp.length);
          if (sim >= 0.92) {
            return {
              matched: true,
              isNoise: false,
              normalizedHeard: hr,
              matchedDisplay: sentenceTarget.kanjiSentence,
            };
          }
        }
      }
    }

    return {
      matched: false,
      isNoise: false,
      normalizedHeard: heardReadings[0] ?? normalizedHeard,
      matchedDisplay: '',
    };
  }

  // Modo palabra (1 Palabra / Frase · 1 palabra / Escucha palabra)
  const rawCleaned = heardText.replace(JA_PUNCT_CLEAN_RE, '').trim();
  const rawCollapsed = collapseImmediateRepeat(rawCleaned);
  if (checkWordMatch(rawCleaned, card) || checkWordMatch(rawCollapsed, card)) {
    return {
      matched: true,
      isNoise: false,
      normalizedHeard,
      matchedDisplay: card.kanji || card.kana,
    };
  }

  const targetKanaSet = new Set<string>();
  targetKanaSet.add(normalizeSpokenJa(card.kana));
  for (const acc of card.acceptedKana ?? []) {
    targetKanaSet.add(normalizeSpokenJa(acc));
  }
  const targetPhoneticSet = new Set(Array.from(targetKanaSet).map(normalizePhoneticParticles));

  const heardReadings = textToHiraganaReadings(rawCleaned, reverseMap, [
    [card.kanji, card.kana],
  ]);
  for (const hr of heardReadings) {
    if (targetKanaSet.has(hr) || targetPhoneticSet.has(normalizePhoneticParticles(hr))) {
      return {
        matched: true,
        isNoise: false,
        normalizedHeard: hr,
        matchedDisplay: card.kanji || card.kana,
      };
    }
  }

  return {
    matched: false,
    isNoise: false,
    normalizedHeard: heardReadings[0] ?? normalizedHeard,
    matchedDisplay: '',
  };
}
