export type TtsLang = 'ja' | 'es';

const JA_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9faf]/g;
const LATIN_CHAR_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g;

export function detectTtsLang(text: string, fallback: TtsLang = 'ja'): TtsLang {
  const jaCount = (text.match(JA_CHAR_RE) || []).length;
  const latCount = (text.match(LATIN_CHAR_RE) || []).length;
  if (jaCount === 0 && latCount === 0) return fallback;
  if (jaCount > 0 && latCount === 0) return 'ja';
  if (latCount > 0 && jaCount === 0) return 'es';
  return jaCount >= latCount ? 'ja' : 'es';
}

export function splitLongChunk(text: string, maxLen = 160): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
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
  const clean = text.replace(/\s+/g, ' ').trim();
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
