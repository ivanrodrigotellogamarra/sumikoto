import type { AiConfig } from '../../types/app';
import { isAiConfigReady } from './presets';
import { callAiTutorModelStream } from './registry';
import { stripThinkingAndFences } from './subtitleVision';

const DYNAMIC_GLOSS_STORAGE_KEY = 'sumikoto_dynamic_gloss_v1';
const DYNAMIC_GLOSS_MAX_ENTRIES = 1500;
const inFlightGlossLookups = new Map<
  string,
  Promise<{ reading?: string; meaningEs: string } | null>
>();

export function loadCachedDynamicGlosses(): Record<
  string,
  { reading?: string; meaningEs: string }
> {
  try {
    const raw = window.localStorage.getItem(DYNAMIC_GLOSS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, { reading?: string; meaningEs: string }> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!k || !v || typeof v !== 'object') continue;
      const item = v as { reading?: unknown; meaningEs?: unknown };
      if (typeof item.meaningEs !== 'string' || !item.meaningEs.trim()) continue;
      out[k] =
        typeof item.reading === 'string' && item.reading.trim()
          ? { reading: item.reading.trim(), meaningEs: item.meaningEs.trim() }
          : { meaningEs: item.meaningEs.trim() };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedDynamicGlosses(
  map: Record<string, { reading?: string; meaningEs: string }>,
): void {
  try {
    const entries = Object.entries(map);
    const trimmed =
      entries.length > DYNAMIC_GLOSS_MAX_ENTRIES
        ? Object.fromEntries(entries.slice(entries.length - DYNAMIC_GLOSS_MAX_ENTRIES))
        : map;
    window.localStorage.setItem(DYNAMIC_GLOSS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignorar si localStorage está lleno o bloqueado
  }
}

export async function lookupJapaneseWordsBatch(
  words: string[],
): Promise<Record<string, { reading?: string; meaningEs: string }>> {
  const cleanList = Array.from(
    new Set(words.map((w) => w.trim()).filter((w) => w && w.length <= 32)),
  ).slice(0, 16);
  if (cleanList.length === 0) return {};

  const out: Record<string, { reading?: string; meaningEs: string }> = {};
  const toFetch: string[] = [];
  const waiting: Promise<void>[] = [];

  for (const w of cleanList) {
    const inflight = inFlightGlossLookups.get(w);
    if (inflight) {
      waiting.push(
        inflight.then((res) => {
          if (res) out[w] = res;
        }),
      );
    } else {
      toFetch.push(w);
    }
  }

  if (toFetch.length > 0) {
    const batchPromise = (async () => {
      try {
        if (window.sumikotoAPI?.lookupJaWordsBatch) {
          const res = await window.sumikotoAPI.lookupJaWordsBatch(toFetch);
          return res?.ok && res.entries ? res.entries : {};
        }
        if (typeof fetch !== 'undefined') {
          const resp = await fetch('/api/dict-ja', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ words: toFetch }),
            signal: AbortSignal.timeout(7000),
          });
          if (!resp.ok) return {};
          const json = (await resp.json()) as {
            ok?: boolean;
            entries?: Record<string, { reading?: string; meaningEs: string }>;
          };
          return json?.entries ?? {};
        }
      } catch {
        return {};
      }
      return {};
    })();

    for (const w of toFetch) {
      const wordPromise = batchPromise
        .then((entries) => entries[w] ?? null)
        .finally(() => {
          if (inFlightGlossLookups.get(w) === wordPromise) {
            inFlightGlossLookups.delete(w);
          }
        });
      inFlightGlossLookups.set(w, wordPromise);
      waiting.push(
        wordPromise.then((res) => {
          if (res) out[w] = res;
        }),
      );
    }
  }

  await Promise.all(waiting);
  return out;
}

/** Fallback offline: si no hay internet, consulta brevemente a la IA activa (si es local/está lista). */
export async function lookupSingleJapaneseWordWithAi(
  config: AiConfig,
  word: string,
): Promise<{ reading?: string; meaningEs: string } | null> {
  const cleanWord = word.trim();
  if (!cleanWord || !isAiConfigReady(config)) return null;
  const hasKanji = /[\u4e00-\u9faf々]/.test(cleanWord);
  try {
    const reply = await callAiTutorModelStream(
      config,
      {
        systemPrompt: [
          'Responde ÚNICAMENTE en 2 líneas exactas, sin explicaciones:',
          'FURI: <lectura en hiragana>',
          'ES: <traducción breve en español (1 a 4 palabras)>',
        ].join('\n'),
        messages: [{ role: 'user', text: cleanWord }],
        interactionKind: 'chat',
        thinkingLevelOverride: 'low',
        maxTokensOverride: 36,
        temperatureOverride: 0.1,
        timeoutMsOverride: 7000,
      },
      { onToken: () => {} },
    );
    const cleaned = stripThinkingAndFences(reply);
    const furiMatch = cleaned.match(/(?:^|\n)\s*FURI\s*[:：]\s*([^\n]+)/i);
    const esMatch = cleaned.match(/(?:^|\n)\s*ES\s*[:：]\s*([^\n]+)/i);
    const meaningEs = (esMatch?.[1] || '').trim().slice(0, 80);
    if (!meaningEs || meaningEs === cleanWord) return null;
    const rawFuri = (furiMatch?.[1] || '').trim().replace(/\s+/g, '');
    const reading =
      hasKanji && rawFuri && /^[\u3040-\u30ffー]+$/.test(rawFuri) ? rawFuri : undefined;
    return reading ? { reading, meaningEs } : { meaningEs };
  } catch {
    return null;
  }
}
