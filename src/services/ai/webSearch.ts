import type { AiWebSource } from '../../types/app';

const WEB_TRIVIAL_RE =
  /^(hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|hey|hi|hello|gracias|muchas gracias|ok|okey|okay|s[ií]|no|bien|muy bien|vale|dale|claro|perfecto|genial|listo|entiendo|entendido|jaja+|haha+|adi[oó]s|chau|chao|bye|こんにちは|こんばんは|おはよう(ございます)?|ありがとう(ございます)?|はい|いいえ|わかりました|わかりません|さようなら|またね)[!?.。！？\s]*$/i;

const WEB_DECK_PROMPT_RE =
  /(ens[eé]ñame.*palabras\s+nuevas\s+de\s+mi\s+mazo|repasemos\s+mis\s+palabras\s+dif[ií]ciles|dime\s+una\s+palabra\s+de\s+mi\s+mazo)/i;

const WEB_SEARCH_LEADIN_RE =
  /^(?:por\s+favor[,\s]+)?(?:puedes|pod[eé]s|me\s+puedes|me\s+pod[eé]s|quiero\s+que\s+)?(?:buscar|busca|b[uú]scame|investigar|investiga|averiguar|averigua|consultar|consulta)\s+(?:en\s+(?:internet|la\s+web|google|el\s+navegador)\s+)?(?:sobre\s+|acerca\s+de\s+|qu[eé]\s+pas[oó]\s+con\s+|informaci[oó]n\s+de\s+)?/i;

const WEB_EXPLICIT_INTENT_RE =
  /\b(busca|b[uú]scame|buscar|internet|en\s+la\s+web|online|google|investiga|actualidad|noticias?|hoy|ahora|reciente|[úu]ltim[oa]s?|parche|patch|precio|d[oó]lar|clima|tiempo|cu[aá]ndo|qu[ií][eé]n\s+es|qu[eé]\s+es|d[oó]nde\s+est[aá]|estreno|resultado|2025|2026|2027)\b|[?？]|最新|今日|ニュース|天気|調べ/i;

export function shouldRunWebSearchForTurn(userText: string): {
  shouldSearch: boolean;
  query: string;
} {
  const raw = userText.replace(/\s+/g, ' ').trim();
  if (!raw || WEB_TRIVIAL_RE.test(raw) || WEB_DECK_PROMPT_RE.test(raw)) {
    return { shouldSearch: false, query: '' };
  }
  const stripped = raw
    .replace(WEB_SEARCH_LEADIN_RE, '')
    .replace(/^[¿¡]+/, '')
    .replace(/[?!.。！？]+$/, '')
    .trim();
  const query = (stripped.length >= 2 ? stripped : raw).slice(0, 140);
  if (!query) return { shouldSearch: false, query: '' };

  if (WEB_EXPLICIT_INTENT_RE.test(raw)) {
    return { shouldSearch: true, query };
  }
  const words = query.split(/\s+/).filter((w) => w.length >= 2);
  const jaChars = (query.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
  if (words.length >= 2 || jaChars >= 5) {
    return { shouldSearch: true, query };
  }
  return { shouldSearch: false, query: '' };
}

export async function searchWebForAi(
  query: string,
  opts?: { maxResults?: number },
): Promise<AiWebSource[]> {
  const clean = query.replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!clean) return [];
  const maxResults = Math.max(1, Math.min(12, Math.round(opts?.maxResults ?? 5)));
  try {
    if (window.sumikotoAPI?.searchWeb) {
      const res = await window.sumikotoAPI.searchWeb(clean, { maxResults });
      return res?.ok && Array.isArray(res.results) ? res.results.slice(0, maxResults) : [];
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/web-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: clean, maxResults }),
        signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) return [];
      const json = (await resp.json()) as { ok?: boolean; results?: AiWebSource[] };
      return json?.ok && Array.isArray(json.results) ? json.results.slice(0, maxResults) : [];
    }
  } catch {
    return [];
  }
  return [];
}

export async function readWebPagesForAi(
  urls: string[],
  query?: string,
): Promise<{ url: string; title: string; domain: string; text: string }[]> {
  const cleanUrls = urls
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 10);
  if (cleanUrls.length === 0) return [];
  try {
    if (window.sumikotoAPI?.readWebPages) {
      const res = await window.sumikotoAPI.readWebPages(cleanUrls, query);
      return res?.ok && Array.isArray(res.pages) ? res.pages : [];
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/web-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: cleanUrls, query }),
        signal: AbortSignal.timeout(18000),
      });
      if (!resp.ok) return [];
      const json = (await resp.json()) as {
        ok?: boolean;
        pages?: { url: string; title: string; domain: string; text: string }[];
      };
      return json?.ok && Array.isArray(json.pages) ? json.pages : [];
    }
  } catch {
    return [];
  }
  return [];
}

export function formatWebSearchContextBlock(query: string, results: AiWebSource[]): string {
  if (!results.length) return '';
  const today = new Date().toISOString().slice(0, 10);
  const lines = results.slice(0, 12).map((r, i) => {
    const meta = [r.domain, r.publishedAt].filter(Boolean).join(', ');
    const snip = r.snippet ? `: ${r.snippet.slice(0, 600)}` : '';
    return `[${i + 1}] ${r.title}${meta ? ` (${meta})` : ''}${snip}`;
  });
  return `[INFORMACIÓN DE INTERNET (fecha actual: ${today}) para «${query}»:\n${lines.join('\n')}\nINSTRUCCIÓN: Usa activamente estos datos reales de internet para aportar información extra, precisa y útil sobre el tema, sin limitarte a 1–2 frases cortas ni inventar hechos ausentes.]`;
}
