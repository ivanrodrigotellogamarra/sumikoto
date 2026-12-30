const { isPublicWebUrl, nativeUnlimitedRequest, readNodeResponseBuffer } = require('./net.cjs');

const webSearchCache = new Map();
const WEB_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const WEB_SEARCH_CACHE_MAX = 80;
const WEB_SEARCH_JA_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;
const WEB_SEARCH_RECENCY_RE =
  /hoy|actual|[úu]ltim|reciente|parche|patch|noticia|precio|cu[aá]ndo|estreno|gan[oó]|resultado|2025|2026|2027|nuevo|nueva|clima|tiempo|最新|今日|ニュース|天気/i;
const WEB_SEARCH_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeWebEntities(raw) {
  return String(raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeWebDomain(urlStr, fallback) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./i, '');
  } catch {
    return fallback || 'web';
  }
}

function formatShortPubDate(raw) {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  const months = [
    'ene',
    'feb',
    'mar',
    'abr',
    'may',
    'jun',
    'jul',
    'ago',
    'sep',
    'oct',
    'nov',
    'dic',
  ];
  return `${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
}

async function fetchGoogleNewsRss(query, isJa) {
  try {
    const params = isJa ? 'hl=ja&gl=JP&ceid=JP:ja' : 'hl=es-419&gl=US&ceid=US:es-419';
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WEB_SEARCH_UA },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const out = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let m;
    while ((m = itemRe.exec(xml)) !== null && out.length < 6) {
      const blk = m[1];
      let title = decodeWebEntities((blk.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
      const link = decodeWebEntities((blk.match(/<link>([\s\S]*?)<\/link>/i) || [])[1]);
      const pubDate = formatShortPubDate(
        decodeWebEntities((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1]),
      );
      const srcMatch = blk.match(/<source(?:\s+url="([^"]*)")?[^>]*>([\s\S]*?)<\/source>/i);
      const srcUrl = srcMatch ? decodeWebEntities(srcMatch[1]) : '';
      const srcName = srcMatch ? decodeWebEntities(srcMatch[2]) : '';
      if (srcName && title.endsWith(` - ${srcName}`)) {
        title = title.slice(0, -(srcName.length + 3)).trim();
      }
      if (!title || !/^https?:\/\//i.test(link)) continue;
      const domain = srcUrl
        ? safeWebDomain(srcUrl, srcName)
        : srcName || safeWebDomain(link, 'news');
      out.push({
        title: title.slice(0, 140),
        url: link,
        domain: domain.slice(0, 40),
        snippet: pubDate
          ? `Publicación: ${pubDate}${srcName ? ` · ${srcName}` : ''}`
          : srcName || undefined,
        publishedAt: pubDate || undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchWikipediaApi(query, lang) {
  try {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=4&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=1200&format=json&utf8=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SUMIKOTO/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {}).sort(
      (a, b) => (a.index || 0) - (b.index || 0),
    );
    const out = [];
    for (const p of pages) {
      const fullurl = typeof p?.fullurl === 'string' ? p.fullurl : '';
      const title = typeof p?.title === 'string' ? p.title.trim() : '';
      const extract = typeof p?.extract === 'string' ? p.extract.replace(/\s+/g, ' ').trim() : '';
      if (!title || !/^https?:\/\//i.test(fullurl)) continue;
      out.push({
        title: title.slice(0, 120),
        url: fullurl,
        domain: `${lang}.wikipedia.org`,
        snippet: extract.slice(0, 1400) || undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchDdgInstantAnswer(query) {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SUMIKOTO/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const out = [];
    const abstractText = typeof data?.AbstractText === 'string' ? data.AbstractText.trim() : '';
    const abstractUrl = typeof data?.AbstractURL === 'string' ? data.AbstractURL.trim() : '';
    const heading = typeof data?.Heading === 'string' ? data.Heading.trim() : '';
    if (abstractText && /^https?:\/\//i.test(abstractUrl)) {
      out.push({
        title: (heading || query).slice(0, 120),
        url: abstractUrl,
        domain: safeWebDomain(abstractUrl, data?.AbstractSource || 'web'),
        snippet: abstractText.slice(0, 260),
      });
    } else if (typeof data?.Answer === 'string' && data.Answer.trim()) {
      out.push({
        title: (heading || query).slice(0, 120),
        url: `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
        domain: 'duckduckgo.com',
        snippet: data.Answer.trim().slice(0, 260),
      });
    } else if (Array.isArray(data?.RelatedTopics)) {
      for (const topic of data.RelatedTopics) {
        if (topic?.Text && topic?.FirstURL && /^https?:\/\//i.test(topic.FirstURL)) {
          out.push({
            title: String(topic.Text).split(' - ')[0].slice(0, 120),
            url: topic.FirstURL,
            domain: safeWebDomain(topic.FirstURL, 'web'),
            snippet: String(topic.Text).slice(0, 240),
          });
          if (out.length >= 2) break;
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function performWebSearch(rawQuery, maxResults = 5) {
  const query = String(rawQuery || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  if (!query) return [];
  const cap = Math.max(1, Math.min(12, Number(maxResults) || 5));
  const cacheKey = `${cap}:${query.toLowerCase()}`;
  const cached = webSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < WEB_SEARCH_CACHE_TTL_MS) {
    return cached.results;
  }

  const isJa = WEB_SEARCH_JA_RE.test(query);
  const isRecency = WEB_SEARCH_RECENCY_RE.test(query);

  const [newsRes, wikiPrimary, ddgRes] = await Promise.all([
    fetchGoogleNewsRss(query, isJa),
    fetchWikipediaApi(query, isJa ? 'ja' : 'es'),
    fetchDdgInstantAnswer(query),
  ]);

  let wikiItems = wikiPrimary;
  if (!isJa && wikiItems.length < 2) {
    const wikiEn = await fetchWikipediaApi(query, 'en');
    wikiItems = [...wikiItems, ...wikiEn];
  }

  const infoItems = [...wikiItems, ...ddgRes];
  const combined = isRecency
    ? [
        ...newsRes.slice(0, 4),
        ...infoItems.slice(0, 3),
        ...newsRes.slice(4),
        ...infoItems.slice(3),
      ]
    : [
        ...infoItems.slice(0, 3),
        ...newsRes.slice(0, 4),
        ...infoItems.slice(3),
        ...newsRes.slice(4),
      ];

  const results = [];
  const seenUrls = new Set();
  const seenTitles = new Set();
  for (const item of combined) {
    if (!item || !item.title || !item.url) continue;
    const normUrl = item.url.replace(/#.*$/, '').toLowerCase();
    const normTitle = item.title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '')
      .slice(0, 48);
    if (seenUrls.has(normUrl) || (normTitle && seenTitles.has(normTitle))) continue;
    seenUrls.add(normUrl);
    if (normTitle) seenTitles.add(normTitle);
    results.push(item);
    if (results.length >= cap) break;
  }

  if (webSearchCache.size >= WEB_SEARCH_CACHE_MAX) {
    const fk = webSearchCache.keys().next().value;
    if (fk !== undefined) webSearchCache.delete(fk);
  }
  webSearchCache.set(cacheKey, { ts: Date.now(), results });
  return results;
}

function extractReadableTextFromHtml(html, queryWords) {
  const clean = String(html || '');
  const titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeWebEntities(titleMatch[1]).slice(0, 120) : '';
  const stripped = clean
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const visiblePreview = decodeWebEntities(stripped).slice(0, 1800);
  // Ignorar páginas con CAPTCHA / verificación antibot reales (nunca intentar saltarlas)
  const challengeTitleRe =
    /^(?:just a moment|attention required|access denied|checking your browser|verify you are human|unusual traffic)/i;
  const challengeBodyRe =
    /(?:verify you are human|checking your browser before accessing|unusual traffic from your computer|enable javascript and cookies to continue|cf-challenge|ddos protection by cloudflare)/i;
  if (
    challengeTitleRe.test(title.trim()) ||
    (visiblePreview.length < 1200 && challengeBodyRe.test(visiblePreview))
  ) {
    return null;
  }
  const bodyMatch = stripped.match(/<(?:article|main)[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
  const target = bodyMatch ? bodyMatch[1] : stripped;

  const rawParagraphs = [];
  const pRe = /<(?:p|li|h2|h3)[^>]*>([\s\S]*?)<\/(?:p|li|h2|h3)>/gi;
  let m;
  while ((m = pRe.exec(target)) !== null && rawParagraphs.length < 80) {
    const txt = decodeWebEntities(m[1]);
    if (
      txt.length >= 40 &&
      !/cookie|pol[ií]tica de privacidad|suscr[ií]bete|accept all/i.test(txt)
    ) {
      rawParagraphs.push(txt);
    }
  }
  if (rawParagraphs.length === 0) {
    const fallbackTxt = decodeWebEntities(target);
    return { title, text: fallbackTxt.slice(0, 1200) };
  }

  const qTokens = Array.isArray(queryWords) ? queryWords : [];
  const scored = rawParagraphs.map((p, idx) => {
    const low = p.toLowerCase();
    let score = idx < 4 ? 1.2 : 0;
    for (const kw of qTokens) {
      if (kw && low.includes(kw)) score += 2;
    }
    return { p, idx, score };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const picked = scored.slice(0, 7).sort((a, b) => a.idx - b.idx);
  const merged = picked
    .map((x) => x.p)
    .join('\n')
    .slice(0, 1400);
  return { title, text: merged };
}

async function fetchSingleReadablePage(rawUrl, queryWords) {
  const url = String(rawUrl || '').trim();
  if (!isPublicWebUrl(url)) return null;
  if (/news\.google\.com\/rss\/articles\//i.test(url)) return null;
  try {
    const { res, status, headers, cleanup } = await nativeUnlimitedRequest(url, {
      method: 'GET',
      headers: {
        'User-Agent': WEB_SEARCH_UA,
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8,ja;q=0.7',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
      },
      timeoutMs: 6000,
      validateRedirectUrl: isPublicWebUrl,
    });
    let buf;
    try {
      const ct = String(headers['content-type'] || '').toLowerCase();
      if (status < 200 || status >= 300 || !ct.includes('html')) {
        res.resume();
        return null;
      }
      buf = await readNodeResponseBuffer(res, {
        maxBytes: 512 * 1024,
        truncateOnLimit: true,
      });
    } finally {
      cleanup();
    }
    const html = buf.toString('utf8').slice(0, 450000);
    const extracted = extractReadableTextFromHtml(html, queryWords);
    if (!extracted || !extracted.text || extracted.text.length < 60) return null;
    return {
      url,
      title: extracted.title || safeWebDomain(url, 'web'),
      domain: safeWebDomain(url, 'web'),
      text: extracted.text,
    };
  } catch {
    return null;
  }
}

async function readReadablePages(rawUrls, rawQuery) {
  if (!Array.isArray(rawUrls)) return [];
  const queryWords = String(rawQuery || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 10);
  const urls = rawUrls
    .map((u) => String(u || '').trim())
    .filter((u) => isPublicWebUrl(u))
    .slice(0, 10);
  const results = await Promise.all(urls.map((u) => fetchSingleReadablePage(u, queryWords)));
  return results.filter(Boolean);
}

module.exports = {
  decodeWebEntities,
  safeWebDomain,
  formatShortPubDate,
  fetchGoogleNewsRss,
  fetchWikipediaApi,
  fetchDdgInstantAnswer,
  performWebSearch,
  extractReadableTextFromHtml,
  fetchSingleReadablePage,
  readReadablePages,
};
