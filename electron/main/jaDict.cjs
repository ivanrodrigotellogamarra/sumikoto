const JA_DICT_MAX_CACHE = 4000;
const jaDictCache = new Map();
const JA_KANJI_RE = /[\u4e00-\u9faf々]/;

const JA_ROMAJI_TO_HIRA = {
  kya: 'きゃ',
  kyu: 'きゅ',
  kyo: 'きょ',
  gya: 'ぎゃ',
  gyu: 'ぎゅ',
  gyo: 'ぎょ',
  sha: 'しゃ',
  shu: 'しゅ',
  sho: 'しょ',
  sya: 'しゃ',
  syu: 'しゅ',
  syo: 'しょ',
  ja: 'じゃ',
  ju: 'じゅ',
  jo: 'じょ',
  jya: 'じゃ',
  jyu: 'じゅ',
  jyo: 'じょ',
  cha: 'ちゃ',
  chu: 'ちゅ',
  cho: 'ちょ',
  tya: 'ちゃ',
  tyu: 'ちゅ',
  tyo: 'ちょ',
  nya: 'にゃ',
  nyu: 'にゅ',
  nyo: 'にょ',
  hya: 'ひゃ',
  hyu: 'ひゅ',
  hyo: 'ひょ',
  bya: 'びゃ',
  byu: 'びゅ',
  byo: 'びょ',
  pya: 'ぴゃ',
  pyu: 'ぴゅ',
  pyo: 'ぴょ',
  mya: 'みゃ',
  myu: 'みゅ',
  myo: 'みょ',
  rya: 'りゃ',
  ryu: 'りゅ',
  ryo: 'りょ',
  shi: 'し',
  chi: 'ち',
  tsu: 'つ',
  fu: 'ふ',
  ji: 'じ',
  si: 'し',
  ti: 'ち',
  tu: 'つ',
  hu: 'ふ',
  zi: 'じ',
  ka: 'か',
  ki: 'き',
  ku: 'く',
  ke: 'け',
  ko: 'こ',
  ga: 'が',
  gi: 'ぎ',
  gu: 'ぐ',
  ge: 'げ',
  go: 'ご',
  sa: 'さ',
  su: 'す',
  se: 'せ',
  so: 'そ',
  za: 'ざ',
  zu: 'ず',
  ze: 'ぜ',
  zo: 'ぞ',
  ta: 'た',
  te: 'て',
  to: 'と',
  da: 'だ',
  di: 'ぢ',
  du: 'づ',
  de: 'で',
  do: 'ど',
  na: 'な',
  ni: 'に',
  nu: 'ぬ',
  ne: 'ね',
  no: 'の',
  ha: 'は',
  hi: 'ひ',
  he: 'へ',
  ho: 'ほ',
  ba: 'ば',
  bi: 'び',
  bu: 'ぶ',
  be: 'べ',
  bo: 'ぼ',
  pa: 'ぱ',
  pi: 'ぴ',
  pu: 'ぷ',
  pe: 'ぺ',
  po: 'ぽ',
  ma: 'ま',
  mi: 'み',
  mu: 'む',
  me: 'め',
  mo: 'も',
  ya: 'や',
  yu: 'ゆ',
  yo: 'よ',
  ra: 'ら',
  ri: 'り',
  ru: 'る',
  re: 'れ',
  ro: 'ろ',
  wa: 'わ',
  wi: 'ゐ',
  we: 'ゑ',
  wo: 'を',
  fa: 'ふぁ',
  fi: 'ふぃ',
  fe: 'ふぇ',
  fo: 'ふぉ',
  a: 'あ',
  i: 'い',
  u: 'う',
  e: 'え',
  o: 'お',
};

function hepburnRomajiToHiragana(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const s = raw
    .toLowerCase()
    .replace(/ā|â/g, 'aa')
    .replace(/ī|î/g, 'ii')
    .replace(/ū|û/g, 'uu')
    .replace(/ē|ê/g, 'ei')
    .replace(/ō|ô/g, 'ou')
    .replace(/[\s\-'.·,]/g, '');
  if (!s || !/^[a-z]+$/.test(s)) return '';
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s.startsWith('tch', i)) {
      out += 'っ';
      i += 1;
      continue;
    }
    const ch = s[i];
    const nx = s[i + 1] || '';
    if (ch === 'm' && (nx === 'b' || nx === 'p' || nx === 'm')) {
      out += 'ん';
      i += 1;
      continue;
    }
    if (ch === 'n') {
      if (!nx || nx === 'n' || !'aeiouy'.includes(nx)) {
        out += 'ん';
        i += 1;
        continue;
      }
    }
    if (ch === nx && 'kstpgzdbcfhjmry'.includes(ch) && ch !== 'n') {
      out += 'っ';
      i += 1;
      continue;
    }
    let matched = false;
    for (const len of [3, 2, 1]) {
      const sub = s.slice(i, i + len);
      if (JA_ROMAJI_TO_HIRA[sub]) {
        out += JA_ROMAJI_TO_HIRA[sub];
        i += len;
        matched = true;
        break;
      }
    }
    if (!matched) {
      return '';
    }
  }
  return out;
}

async function lookupSingleJapaneseWord(rawWord) {
  const word = String(rawWord || '').trim().slice(0, 32);
  if (!word) return null;
  if (jaDictCache.has(word)) {
    return jaDictCache.get(word);
  }
  const hasKanji = JA_KANJI_RE.test(word);

  const gtransPromise = (async () => {
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=es&dt=t&dt=rm&q=${encodeURIComponent(word)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const parts = Array.isArray(data?.[0]) ? data[0] : [];
      const meaningEs = parts
        .filter((p) => Array.isArray(p) && typeof p[0] === 'string')
        .map((p) => p[0])
        .join('')
        .trim();
      let rm = '';
      for (const p of parts) {
        if (Array.isArray(p) && typeof p[3] === 'string' && p[3].trim()) {
          rm = p[3].trim();
          break;
        }
      }
      return { meaningEs, rm };
    } catch {
      return null;
    }
  })();

  const jishoPromise = hasKanji
    ? (async () => {
        try {
          const url = `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(word)}`;
          const res = await fetch(url, {
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(1800),
          });
          if (!res.ok) return '';
          const data = await res.json();
          const items = Array.isArray(data?.data) ? data.data : [];
          for (const it of items.slice(0, 4)) {
            const jps = Array.isArray(it?.japanese) ? it.japanese : [];
            for (const jp of jps) {
              if (jp?.word === word && typeof jp?.reading === 'string' && jp.reading.trim()) {
                return jp.reading.trim();
              }
            }
          }
          return '';
        } catch {
          return '';
        }
      })()
    : Promise.resolve('');

  const [gt, jishoReading] = await Promise.all([gtransPromise, jishoPromise]);
  let cleanedEs = gt?.meaningEs ? gt.meaningEs.replace(/\s+/g, ' ').trim() : '';
  if (
    !cleanedEs ||
    cleanedEs === word ||
    /^[\u3040-\u30ff\u4e00-\u9faf\s。、！？]+$/.test(cleanedEs)
  ) {
    cleanedEs = '';
  }

  let reading = '';
  if (hasKanji) {
    reading = jishoReading || hepburnRomajiToHiragana(gt?.rm);
    if (!reading || !/[\u3040-\u30ff]/.test(reading)) {
      reading = '';
    }
  }

  if (!cleanedEs && !reading) {
    return null;
  }

  const entry = reading ? { reading, meaningEs: cleanedEs } : { meaningEs: cleanedEs };
  if (jaDictCache.size >= JA_DICT_MAX_CACHE) {
    const firstKey = jaDictCache.keys().next().value;
    if (firstKey !== undefined) jaDictCache.delete(firstKey);
  }
  jaDictCache.set(word, entry);
  return entry;
}

async function lookupJapaneseWordsBatch(rawWords) {
  if (!Array.isArray(rawWords)) return {};
  const unique = [];
  const seen = new Set();
  for (const raw of rawWords) {
    const w = String(raw || '').trim().slice(0, 32);
    if (!w || seen.has(w)) continue;
    seen.add(w);
    unique.push(w);
    if (unique.length >= 16) break;
  }
  if (unique.length === 0) return {};

  const entries = {};
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, unique.length) }, async () => {
    while (cursor < unique.length) {
      const idx = cursor++;
      const word = unique[idx];
      const res = await lookupSingleJapaneseWord(word);
      if (res) entries[word] = res;
    }
  });
  await Promise.all(workers);
  return entries;
}

module.exports = {
  JA_ROMAJI_TO_HIRA,
  hepburnRomajiToHiragana,
  lookupSingleJapaneseWord,
  lookupJapaneseWordsBatch,
};
