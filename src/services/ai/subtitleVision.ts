import type { AiConfig } from '../../types/app';
import { isAiConfigReady } from './presets';
import { callAiTutorModelStream } from './registry';

const JA_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;
const LATIN_WORD_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{5,}/;

export function stripThinkingAndFences(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/```[\w-]*\s*/g, '')
    .replace(/```/g, '')
    .trim();
}

export function parseSubtitleContextWords(raw: string): string[] {
  const cleaned = stripThinkingAndFences(raw);
  if (!cleaned) return [];
  const ctxMatch = cleaned.match(/(?:^|\n)\s*CTX\s*[:：]\s*([^\n]+)/i);
  const source = ctxMatch ? ctxMatch[1] : cleaned;
  const parts = source
    .replace(/^(?:palabras|contexto|keywords|ctx)\s*[:：]\s*/i, '')
    .split(/[,、/・|;\n]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const token = part
      .replace(
        /^[\s\-*•0-9.()「」『』"'`（）【】]+|[\s\-*•。！？!?.,;:()「」『』"'`（）【】]+$/g,
        '',
      )
      .trim();
    if (!token || token.length > 16 || !JA_CHAR_RE.test(token) || seen.has(token)) {
      continue;
    }
    seen.add(token);
    out.push(token);
    if (out.length >= 8) break;
  }
  return out;
}

function stripRepeatedPreviousPrefix(candidate: string, recentLines: string[]): string {
  let out = candidate.trim();
  for (const rawPrev of recentLines) {
    const prev = rawPrev.trim();
    if (!prev) continue;
    const prevNoEnd = prev.replace(/[。！？!?…\s]+$/g, '').trim();
    for (const prefix of [prev, prevNoEnd]) {
      if (!prefix || prefix.length < 2) continue;
      if (out.startsWith(prefix) && out.length > prefix.length) {
        const rest = out
          .slice(prefix.length)
          .replace(/^[\s。！？!?、,／/・\-—]+/, '')
          .trim();
        if (rest && JA_CHAR_RE.test(rest)) {
          out = rest;
        }
      }
    }
  }
  return out;
}

export function parseSubtitleRefinerOutput(
  rawReply: string,
  rawSubtitleJa: string,
  recentLines: string[] = [],
  useEsSubtitles = false,
): { refinedJa: string; contextWords: string[]; changed: boolean; discard?: boolean } {
  const cleaned = stripThinkingAndFences(rawReply);
  const contextWords = parseSubtitleContextWords(cleaned);
  const rawTrimmed = rawSubtitleJa.trim();
  if (!cleaned) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }

  const jaMatch = cleaned.match(/(?:^|\n)\s*JA\s*[:：]\s*([^\n]+)/i);
  let candidate = (jaMatch ? jaMatch[1] : cleaned.split('\n')[0] || '')
    .replace(/^(?:JA|JAPONÉS|JAPONES|SUBTÍTULO|SUBTITULO)\s*[:：]\s*/i, '')
    .replace(/^[「『"']+|[」』"']+$/g, '')
    .trim();

  if (/^(?:SILENCIO|M[UÚ]SICA|MUSICA|RUIDO|NONE|NULL|NADA|無音|音楽|雑音)$/i.test(candidate)) {
    return { refinedJa: '', contextWords, changed: true, discard: true };
  }

  candidate = stripRepeatedPreviousPrefix(candidate, recentLines);

  if (!candidate || !JA_CHAR_RE.test(candidate)) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }
  if (!LATIN_WORD_RE.test(rawTrimmed) && LATIN_WORD_RE.test(candidate)) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }

  const rawLen = rawTrimmed.length;
  const candLen = candidate.length;
  const minLen = Math.max(1, Math.floor(rawLen * (useEsSubtitles ? 0.3 : 0.4)));
  const maxLen = Math.max(
    rawLen + (useEsSubtitles ? 18 : 14),
    Math.ceil(rawLen * (useEsSubtitles ? 2.6 : 2.1)),
  );
  if (candLen < minLen || candLen > maxLen) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }

  return {
    refinedJa: candidate,
    contextWords,
    changed: candidate !== rawTrimmed,
  };
}

/**
 * Refina una línea recién transcrita por Whisper usando el fotograma actual de la pantalla
 * y las 1–2 líneas previas del diálogo. Diseñada para ejecutarse en segundo plano
 * sin bloquear la visualización del subtítulo y cancelable si habla el usuario.
 */
export async function refineJapaneseSubtitleWithVision(
  config: AiConfig,
  params: {
    rawSubtitleJa: string;
    recentLines?: string[];
    contextWords?: string[];
    imageBase64?: string;
    imageMimeType?: string;
    signal?: AbortSignal;
    useEsSubtitles?: boolean;
    onVisionUnsupported?: () => void;
  },
): Promise<{
  refinedJa: string;
  contextWords: string[];
  changed: boolean;
  discard?: boolean;
} | null> {
  const rawJa = params.rawSubtitleJa.trim();
  if (!rawJa || params.signal?.aborted || !isAiConfigReady(config)) return null;

  const recentLines = (params.recentLines ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(-2);
  const ctxWords = (params.contextWords ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 14);
  const useEsSubtitles = Boolean(params.useEsSubtitles);

  const systemPrompt = [
    'Eres un corrector rápido de subtítulos japoneses de anime/video (ASR) que mira la pantalla junto al usuario.',
    ...(useEsSubtitles
      ? [
          'Si en la parte inferior del video en pantalla ya hay subtítulos en español hechos para ese video, léelos y úsalos como referencia exacta del significado para corregir los errores fonéticos/kanji de WHISPER al japonés real hablado que coincida tanto con el significado en español como con la fonética de WHISPER.',
          'Ignora cualquier subtítulo japonés flotante superpuesto encima; si no hay subtítulos en español visibles, corrige usando la escena y el contexto normal.',
        ]
      : [
          'Corrige ÚNICAMENTE la línea de WHISPER (errores fonéticos, kanji equivocado, homófonos, nombres propios o cortes de palabras) usando la imagen de pantalla y el contexto.',
        ]),
    'EMITE SOLO palabras reales en japonés habladas en el diálogo O expresiones anime naturales en kana (risa: あはは！/ははは！/ふふふ; asombro o grito: ああああ！/えええ！？/おおお！/うわああ！/はっ！; suspiro: はぁ…).',
    'Si WHISPER parece basura fonética por música de fondo, letra cantada, efectos de sonido o palabras inexistentes/sin sentido, responde EXACTAMENTE: JA: SILENCIO',
    'REGLA CRÍTICA: NUNCA repitas ni copies nada de CONTEXTO_PREVIO dentro de JA:.',
    'JA: debe contener SOLO la versión corregida de WHISPER en japonés natural o JA: SILENCIO.',
    'Responde EXACTAMENTE en 2 líneas, sin explicaciones ni markdown:',
    'JA: <solo la línea de WHISPER corregida en japonés, o SILENCIO>',
    'CTX: <3 a 6 palabras o nombres en japonés (kanji/katakana) de la escena/tema separados por comas; ej: CTX: 時間, 繰り返し, アニメ>',
  ].join('\n');

  const userParts: string[] = [];
  if (ctxWords.length > 0) userParts.push(`GLOSARIO: ${ctxWords.join(', ')}`);
  if (recentLines.length > 0) userParts.push(`CONTEXTO_PREVIO: ${recentLines.join(' / ')}`);
  userParts.push(`WHISPER: ${rawJa}`);

  try {
    const rawReply = await callAiTutorModelStream(
      config,
      {
        systemPrompt,
        messages: [{ role: 'user', text: userParts.join('\n') }],
        images: params.imageBase64
          ? [{ base64: params.imageBase64, mimeType: params.imageMimeType || 'image/jpeg' }]
          : undefined,
        onVisionUnsupported: params.onVisionUnsupported,
        interactionKind: 'chat',
        thinkingLevelOverride: 'low',
        maxTokensOverride: 120,
        temperatureOverride: 0.12,
        timeoutMsOverride: 11000,
      },
      {
        signal: params.signal,
        onToken: () => {},
      },
    );
    if (params.signal?.aborted) return null;
    return parseSubtitleRefinerOutput(rawReply, rawJa, recentLines, useEsSubtitles);
  } catch {
    return null;
  }
}

/**
 * Extrae 4–8 palabras clave japonesas visibles o relevantes en el video compartido
 * (título, nombres de personajes, texto en pantalla, tema) para pre-alimentar a Whisper.
 */
export async function extractScreenContextKeywords(
  config: AiConfig,
  params: {
    imageBase64: string;
    imageMimeType?: string;
    signal?: AbortSignal;
    onVisionUnsupported?: () => void;
  },
): Promise<string[]> {
  if (!params.imageBase64 || params.signal?.aborted || !isAiConfigReady(config)) return [];

  const systemPrompt = [
    'Observa esta captura de pantalla de un video.',
    'Devuelve únicamente 4 a 8 palabras o nombres en japonés (kanji o katakana, nunca en inglés ni español; si hay títulos en otro idioma tradúcelos al japonés) relevantes para el tema, título, personajes, lugar o acción visible.',
    'Responde en 1 sola línea exacta, sin explicaciones:',
    'CTX: 時間ループ, 繰り返し, アニメ, 学園',
  ].join('\n');

  try {
    const rawReply = await callAiTutorModelStream(
      config,
      {
        systemPrompt,
        messages: [{ role: 'user', text: 'Extrae las palabras clave japonesas de esta pantalla.' }],
        images: [{ base64: params.imageBase64, mimeType: params.imageMimeType || 'image/jpeg' }],
        onVisionUnsupported: params.onVisionUnsupported,
        interactionKind: 'chat',
        thinkingLevelOverride: 'low',
        maxTokensOverride: 65,
        temperatureOverride: 0.15,
        timeoutMsOverride: 10000,
      },
      {
        signal: params.signal,
        onToken: () => {},
      },
    );
    if (params.signal?.aborted) return [];
    return parseSubtitleContextWords(rawReply);
  } catch {
    return [];
  }
}
