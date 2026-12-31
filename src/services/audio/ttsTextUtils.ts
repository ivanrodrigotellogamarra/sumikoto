export type TtsLang = 'ja' | 'es';

const JA_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9faf]/g;
const LATIN_CHAR_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g;

function formatSecondOrStart(secNum: number, withAl = false): string {
  if (secNum === 0) return withAl ? 'al inicio' : 'segundo 0';
  return withAl ? `al segundo ${secNum}` : `segundo ${secNum}`;
}

function formatMinSecEs(minNum: number, secNum: number): string {
  if (minNum === 0) return formatSecondOrStart(secNum, false);
  if (secNum === 0) return `minuto ${minNum}`;
  return `minuto ${minNum} con ${secNum} ${secNum === 1 ? 'segundo' : 'segundos'}`;
}

export function normalizeElapsedTimestampsForTts(text: string): string {
  let out = String(text || '');
  if (!out || !out.includes(':')) return out;

  // Rangos "00:05-00:12" o "0:05–0:12" o "[1:05–1:20]"
  out = out.replace(
    /\[\s*0?(\d{1,2}):([0-5]\d)\s*[-–—]\s*0?(\d{1,2}):([0-5]\d)\s*\]/g,
    (_m, m1: string, s1: string, m2: string, s2: string) => {
      const a = formatMinSecEs(Number(m1), Number(s1));
      const b = formatMinSecEs(Number(m2), Number(s2));
      return `del ${a} al ${b}`;
    },
  );
  out = out.replace(
    /(?<!\d)0?0:([0-5]\d)\s*[-–—]\s*0?0:([0-5]\d)(?!\d)/g,
    (_m, s1: string, s2: string) =>
      `del ${formatSecondOrStart(Number(s1), false)} al ${formatSecondOrStart(Number(s2), false)}`,
  );

  // "[1:05]" o "[0:12]"
  out = out.replace(
    /\[\s*0?(\d{1,2}):([0-5]\d)\s*\]/g,
    (_m, minStr: string, secStr: string) => formatMinSecEs(Number(minStr), Number(secStr)),
  );

  // "a las 00:12 de la noche" / "a las 0:12" / "a los 00:12"
  out = out.replace(
    /\ba\s+(?:las|los)\s+0?0:([0-5]\d)(?!\d)(?:\s+de\s+la\s+(?:noche|madrugada))?/gi,
    (_m, secStr: string) => formatSecondOrStart(Number(secStr), true),
  );

  // "en el 00:12" / "en 0:12" / "en 00:12 de la madrugada"
  out = out.replace(
    /\ben\s+(?:el\s+)?0?0:([0-5]\d)(?!\d)(?:\s+de\s+la\s+(?:noche|madrugada))?/gi,
    (_m, secStr: string) => {
      const n = Number(secStr);
      return n === 0 ? 'al inicio' : `en el segundo ${n}`;
    },
  );

  // Cualquier "00:12" o "0:12" suelto (sin tocar horas reales como "8:30" o "14:30")
  out = out.replace(
    /(?<!\d)0?0:([0-5]\d)(?!\d)(?:\s+de\s+la\s+(?:noche|madrugada))?/gi,
    (_m, secStr: string) => formatSecondOrStart(Number(secStr), false),
  );

  return out;
}

export function detectTtsLang(text: string, fallback: TtsLang = 'ja'): TtsLang {
  const jaCount = (text.match(JA_CHAR_RE) || []).length;
  const latCount = (text.match(LATIN_CHAR_RE) || []).length;
  if (jaCount === 0 && latCount === 0) return fallback;
  if (jaCount > 0 && latCount === 0) return 'ja';
  if (latCount > 0 && jaCount === 0) return 'es';
  return jaCount >= latCount ? 'ja' : 'es';
}

export function splitLongChunk(text: string, maxLen = 160): string[] {
  const clean = normalizeElapsedTimestampsForTts(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const parts: string[] = [];
  const sentences = clean.split(/(?<=[。！？!?.\n])/);
  let buf = '';
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    const sep = buf && !/[。！？!?]$/.test(buf) ? ' ' : '';
    if ((buf + sep + piece).length <= maxLen) {
      buf += sep + piece;
    } else {
      if (buf) parts.push(buf);
      if (piece.length <= maxLen) {
        buf = piece;
      } else {
        for (let i = 0; i < piece.length; i += maxLen) {
          parts.push(piece.slice(i, i + maxLen).trim());
        }
        buf = '';
      }
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

export function splitBilingualSegments(
  text: string,
  defaultLang: TtsLang = 'ja',
): { text: string; lang: TtsLang }[] {
  const clean = normalizeElapsedTimestampsForTts(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const jaMatches = (clean.match(JA_CHAR_RE) || []).length;
  const latMatches = (clean.match(LATIN_CHAR_RE) || []).length;

  // Si es monolingüe, solo dividir por longitud
  if (jaMatches === 0 || latMatches === 0) {
    const lang: TtsLang = jaMatches > 0 ? 'ja' : latMatches > 0 ? 'es' : defaultLang;
    return splitLongChunk(clean).map((t) => ({ text: t, lang }));
  }

  // Separar bloques de japonés vs español manteniendo signos ligados
  const tokens = clean.split(/([\u3040-\u30ff\u4e00-\u9faf\u3000-\u303f\uff01-\uff60ー々〆ヶ]+)/);
  const rawSegments: { text: string; lang: TtsLang }[] = [];
  for (const tok of tokens) {
    const t = tok.trim();
    if (!t) continue;
    const hasJa = /[\u3040-\u30ff\u4e00-\u9faf]/.test(t);
    const hasLat = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(t);
    if (!hasJa && !hasLat) {
      if (rawSegments.length > 0) {
        rawSegments[rawSegments.length - 1].text += t;
      }
      continue;
    }
    const segLang: TtsLang = hasJa ? 'ja' : 'es';
    if (rawSegments.length > 0 && rawSegments[rawSegments.length - 1].lang === segLang) {
      rawSegments[rawSegments.length - 1].text += segLang === 'es' ? ` ${t}` : t;
    } else {
      rawSegments.push({ text: t, lang: segLang });
    }
  }

  const out: { text: string; lang: TtsLang }[] = [];
  for (const seg of rawSegments) {
    for (const piece of splitLongChunk(seg.text)) {
      if (piece) out.push({ text: piece, lang: seg.lang });
    }
  }
  return out;
}
