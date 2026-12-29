import type { AiConfig, AiResearchTrace, AiThinkingLevel, AiWebSource } from '../types/app';
import {
  callAiTutorModel,
  readWebPagesForAi,
  searchWebForAi,
  shouldRunWebSearchForTurn,
  type AiChatTurn,
} from './aiProviders';

export interface LocalSamplingParams {
  temperature: number;
  top_p: number;
}

/**
 * Ajustes de muestreo optimizados para que modelos locales pequeños (Gemma 2B/4B, Qwen, Llama)
 * piensen con mayor precisión y menos alucinaciones en cada nivel.
 */
export function getLocalSamplingParams(level: AiThinkingLevel): LocalSamplingParams {
  switch (level) {
    case 'low':
      return { temperature: 0.35, top_p: 0.9 };
    case 'medium':
      return { temperature: 0.45, top_p: 0.92 };
    case 'high':
      return { temperature: 0.48, top_p: 0.92 };
    case 'ultra':
      return { temperature: 0.4, top_p: 0.92 };
  }
}

export interface ResearchProgressEvent {
  stageLabel: string;
  round: number;
  totalRounds: number;
  queries: string[];
  pagesRead: number;
}

export interface SmartResearchResult {
  sources: AiWebSource[];
  primaryQuery: string;
  contextBlock: string;
  reasoningOutline: string;
  trace: AiResearchTrace | null;
}

function cleanQueryCandidate(raw: string): string {
  return raw
    .replace(/^[\d\-*•.)\s"]+/, '')
    .replace(/["'«»]+$/g, '')
    .replace(/^(?:SEARCH|QUERY|BUSCAR|Q)\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function parsePlannedQueries(raw: string, maxQueries: number): { noSearch: boolean; queries: string[] } {
  const txt = raw
    .replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '')
    .trim();
  if (!txt) return { noSearch: false, queries: [] };
  if (/^\s*NO_SEARCH\b/i.test(txt)) return { noSearch: true, queries: [] };

  const lines = txt
    .split(/\r?\n/)
    .map((l) => cleanQueryCandidate(l))
    .filter((l) => l.length >= 3 && !/^NO_SEARCH$/i.test(l));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of lines) {
    const k = q.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(q);
    if (out.length >= maxQueries) break;
  }
  return { noSearch: false, queries: out };
}

function extractFallbackKeywords(userText: string, recentTurns: AiChatTurn[]): string {
  const base = shouldRunWebSearchForTurn(userText);
  if (base.query) {
    // Si la pregunta es demasiado corta / pronominal ("y qué cambió?", "qué más?"), anexar tema del turno previo
    const wordCount = base.query.split(/\s+/).filter((w) => w.length >= 3).length;
    if (wordCount <= 2 && recentTurns.length > 0) {
      const prevUser = [...recentTurns].reverse().find((t) => t.role === 'user')?.text ?? '';
      const prevClean = prevUser
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
        .slice(0, 4)
        .join(' ');
      if (prevClean && !base.query.toLowerCase().includes(prevClean.toLowerCase())) {
        return `${prevClean} ${base.query}`.slice(0, 120);
      }
    }
    return base.query;
  }
  return userText.replace(/\s+/g, ' ').trim().slice(0, 100);
}

async function planWebQueriesWithAi(
  cfg: AiConfig,
  userText: string,
  recentTurns: AiChatTurn[],
  isUltra: boolean,
  signal?: AbortSignal,
): Promise<{ noSearch: boolean; queries: string[] }> {
  const maxQ = isUltra ? 5 : 1;
  const fallbackQ = extractFallbackKeywords(userText, recentTurns);
  if (!fallbackQ) return { noSearch: true, queries: [] };

  const histPreview = recentTurns
    .slice(-4)
    .map((t) => `${t.role === 'user' ? 'Usuario' : 'Asistente'}: ${t.text.slice(0, 140)}`)
    .join('\n');

  const plannerSys = isUltra
    ? [
        'Eres un planificador de investigación web. Responde SOLO con líneas de consulta cortas (máx 5 líneas, 3–7 palabras cada una, SIN viñetas ni numeración ni explicaciones).',
        'Combina ángulos distintos (concepto, datos recientes, comparativa, detalles técnicos o término en inglés/japonés si aplica).',
        'Si el mensaje es puramente un saludo o práctica simple de mazo sin necesidad de internet, responde exactamente: NO_SEARCH',
      ].join('\n')
    : [
        'Eres un extractor de consultas de búsqueda web.',
        'Si el mensaje necesita datos reales o extra de internet, responde EXACTAMENTE una sola línea con 2–6 palabras clave limpias (sin comillas ni explicación). Resuelve pronombres usando el contexto.',
        'Si es un saludo simple o solo pide practicar palabras del mazo, responde exactamente: NO_SEARCH',
      ].join('\n');

  const plannerUser = `${histPreview ? `Contexto reciente:\n${histPreview}\n\n` : ''}Mensaje actual del usuario: ${userText}`;

  try {
    if (signal?.aborted) return { noSearch: false, queries: [fallbackQ] };
    const raw = await callAiTutorModel(cfg, {
      systemPrompt: plannerSys,
      messages: [{ role: 'user', text: plannerUser }],
      maxTokensOverride: isUltra ? 180 : 48,
      thinkingLevelOverride: 'low',
      temperatureOverride: 0.15,
      timeoutMsOverride: 0,
      interactionKind: 'chat',
    });
    const parsed = parsePlannedQueries(raw, maxQ);
    if (parsed.noSearch) return { noSearch: true, queries: [] };
    if (parsed.queries.length > 0) return parsed;
  } catch {
    // Fallback determinista instantáneo
  }
  return {
    noSearch: false,
    queries: isUltra
      ? [fallbackQ, `${fallbackQ} guía detalles`, `${fallbackQ} explicación ejemplos`].slice(0, 3)
      : [fallbackQ],
  };
}

function dedupeSources(list: AiWebSource[], maxCount: number): AiWebSource[] {
  const out: AiWebSource[] = [];
  const seenUrl = new Set<string>();
  const seenTitle = new Set<string>();
  for (const s of list) {
    if (!s?.url || !s?.title) continue;
    const nu = s.url.replace(/#.*$/, '').toLowerCase();
    const nt = s.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 48);
    if (seenUrl.has(nu) || (nt && seenTitle.has(nt))) continue;
    seenUrl.add(nu);
    if (nt) seenTitle.add(nt);
    out.push(s);
    if (out.length >= maxCount) break;
  }
  return out;
}

function buildCompactEvidence(
  sources: AiWebSource[],
  pageTexts: Map<string, string>,
  maxTotalChars: number,
): string {
  const parts: string[] = [];
  let used = 0;
  for (let i = 0; i < sources.length; i += 1) {
    const s = sources[i];
    const rich = pageTexts.get(s.url) || s.snippet || '';
    const cleanRich = rich.replace(/\s+/g, ' ').trim().slice(0, maxTotalChars > 3500 ? 1100 : 720);
    const meta = [s.domain, s.publishedAt].filter(Boolean).join(', ');
    const line = `[${i + 1}] ${s.title}${meta ? ` (${meta})` : ''}\n${cleanRich}`;
    if (used + line.length > maxTotalChars && parts.length > 0) break;
    parts.push(line);
    used += line.length;
  }
  return parts.join('\n\n');
}

async function compressEvidenceBatch(
  cfg: AiConfig,
  userText: string,
  evidenceText: string,
  roundLabel: string,
): Promise<string> {
  if (!evidenceText.trim()) return '';
  try {
    const raw = await callAiTutorModel(cfg, {
      systemPrompt:
        'Extrae únicamente los hechos, cifras, fechas, nombres y detalles concretos más útiles para responder la pregunta del usuario. Responde en viñetas concisas en español (máx 12 viñetas). Sin relleno ni introducción.',
      messages: [
        {
          role: 'user',
          text: `Pregunta: ${userText}\n\nFuentes (${roundLabel}):\n${evidenceText.slice(0, 7500)}`,
        },
      ],
      maxTokensOverride: 520,
      thinkingLevelOverride: 'low',
      temperatureOverride: 0.2,
      timeoutMsOverride: 0,
      interactionKind: 'chat',
    });
    return raw.replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '').trim();
  } catch {
    return evidenceText.slice(0, 1800);
  }
}

async function runInternalReasoningOutline(
  cfg: AiConfig,
  userText: string,
  evidenceSummary: string,
  isUltra: boolean,
): Promise<string> {
  try {
    const prompt = [
      isUltra
        ? 'Haz un análisis profundo interno paso a paso antes de redactar la respuesta final.'
        : 'Planifica brevemente los puntos clave.',
      'Revisa posibles errores o matices importantes, identifica qué datos confirmados usar y arma un esquema claro y exacto en máx 8 viñetas concisas.',
    ].join(' ');
    const raw = await callAiTutorModel(cfg, {
      systemPrompt: prompt,
      messages: [
        {
          role: 'user',
          text: `Petición del usuario: ${userText}${
            evidenceSummary ? `\n\nDatos verificados:\n${evidenceSummary.slice(0, 4500)}` : ''
          }`,
        },
      ],
      maxTokensOverride: isUltra ? 520 : 220,
      thinkingLevelOverride: 'low',
      temperatureOverride: 0.25,
      timeoutMsOverride: 0,
      interactionKind: 'chat',
    });
    return raw.replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '').trim();
  } catch {
    return '';
  }
}

/**
 * Orquestador unificado:
 * - Si webSearchEnabled + modo Bajo/Medio/Alto: 1 búsqueda planificada + lectura real de hasta 3 páginas (~2000 chars limpios).
 * - Si webSearchEnabled + modo Ultra: investigación de 2 rondas (4-5 consultas iniciales + 2-3 de seguimiento, lectura real de 10-15 fuentes + compresión por lotes para modelos locales).
 * - Si NO hay web + modo Ultra: ejecuta un paso interno de análisis y autocrítica para potenciar modelos locales pequeños.
 */
export async function runSmartWebResearch(params: {
  cfg: AiConfig;
  userText: string;
  recentTurns: AiChatTurn[];
  webEnabled: boolean;
  isAiReady: boolean;
  abortSignal?: AbortSignal;
  skipToAnswerRef?: { current: boolean };
  onProgress?: (evt: ResearchProgressEvent) => void;
}): Promise<SmartResearchResult> {
  const { cfg, userText, recentTurns, webEnabled, isAiReady, abortSignal, skipToAnswerRef, onProgress } =
    params;
  const isUltra = cfg.thinkingLevel === 'ultra';
  const emptyResult: SmartResearchResult = {
    sources: [],
    primaryQuery: '',
    contextBlock: '',
    reasoningOutline: '',
    trace: null,
  };

  if (!webEnabled) {
    if (isUltra && isAiReady && !abortSignal?.aborted && !skipToAnswerRef?.current) {
      onProgress?.({
        stageLabel: 'Análisis profundo Ultra (pensando paso a paso)…',
        round: 1,
        totalRounds: 1,
        queries: [],
        pagesRead: 0,
      });
      const outline = await runInternalReasoningOutline(cfg, userText, '', true);
      return {
        ...emptyResult,
        reasoningOutline: outline,
      };
    }
    return emptyResult;
  }

  // Filtro rápido para saludos triviales o atajos del mazo
  const quickCheck = shouldRunWebSearchForTurn(userText);
  if (!quickCheck.shouldSearch) return emptyResult;

  const totalRounds = isUltra ? 2 : 1;
  onProgress?.({
    stageLabel: isUltra
      ? 'Ultra · Planificando investigación web…'
      : 'Analizando qué buscar en internet…',
    round: 1,
    totalRounds,
    queries: [],
    pagesRead: 0,
  });

  const planned = isAiReady
    ? await planWebQueriesWithAi(cfg, userText, recentTurns, isUltra, abortSignal)
    : { noSearch: false, queries: [quickCheck.query] };

  if (abortSignal?.aborted || planned.noSearch || planned.queries.length === 0) {
    return emptyResult;
  }

  const allQueries: string[] = [...planned.queries];
  const allSourcesRaw: AiWebSource[] = [];
  const pageTexts = new Map<string, string>();
  const primaryQuery = allQueries[0];
  const perQueryMax = isUltra ? 6 : 5;

  onProgress?.({
    stageLabel: isUltra
      ? `Ultra · Ronda 1/2 · Buscando (${allQueries.length} consultas)…`
      : `Buscando en internet: «${primaryQuery}»…`,
    round: 1,
    totalRounds,
    queries: [...allQueries],
    pagesRead: 0,
  });

  if (!webEnabled) return emptyResult;
  const r1Lists = await Promise.all(
    allQueries.map((q) => searchWebForAi(q, { maxResults: perQueryMax })),
  );
  for (const list of r1Lists) allSourcesRaw.push(...list);

  let deduped = dedupeSources(allSourcesRaw, isUltra ? 12 : 5);
  if (abortSignal?.aborted || deduped.length === 0) {
    return {
      ...emptyResult,
      primaryQuery,
      trace: { rounds: 1, queries: allQueries, pagesRead: 0 },
    };
  }

  // Leer contenido real de las páginas (no solo titulares)
  const shouldReadMore = !skipToAnswerRef?.current;
  if (shouldReadMore) {
    const urlsToRead = deduped
      .filter((s) => !/\.wikipedia\.org$/i.test(s.domain) || (s.snippet?.length ?? 0) < 350)
      .map((s) => s.url)
      .slice(0, isUltra ? 8 : 3);

    if (urlsToRead.length > 0) {
      onProgress?.({
        stageLabel: isUltra
          ? `Ultra · Ronda 1/2 · Leyendo ${urlsToRead.length} páginas…`
          : `Leyendo ${urlsToRead.length} fuente(s) web…`,
        round: 1,
        totalRounds,
        queries: [...allQueries],
        pagesRead: pageTexts.size,
      });
      if (!webEnabled) return emptyResult;
      const readRes = await readWebPagesForAi(urlsToRead, primaryQuery);
      for (const pg of readRes) {
        if (pg.text) pageTexts.set(pg.url, pg.text);
      }
    }
  }

  const countSourcesWithBody = () =>
    deduped.filter((s) => pageTexts.has(s.url) || (s.snippet?.length ?? 0) >= 120).length;

  let compressedDossier = '';
  let completedRounds = 1;

  if (isUltra && isAiReady && !abortSignal?.aborted && !skipToAnswerRef?.current) {
    const rawR1 = buildCompactEvidence(deduped, pageTexts, 6500);
    onProgress?.({
      stageLabel: `Ultra · Ronda 1/2 · Sintetizando ${countSourcesWithBody()} fuentes…`,
      round: 1,
      totalRounds,
      queries: [...allQueries],
      pagesRead: countSourcesWithBody(),
    });
    compressedDossier = await compressEvidenceBatch(cfg, userText, rawR1, 'Ronda 1');

    // Ronda 2 de verificación y huecos si el usuario no pulsó "Responder ya"
    if (!abortSignal?.aborted && !skipToAnswerRef?.current) {
      onProgress?.({
        stageLabel: 'Ultra · Ronda 2/2 · Buscando datos faltantes y verificando…',
        round: 2,
        totalRounds,
        queries: [...allQueries],
        pagesRead: countSourcesWithBody(),
      });
      try {
        const followRaw = await callAiTutorModel(cfg, {
          systemPrompt:
            'Revisa los hallazgos actuales y escribe de 2 a 3 consultas cortas de seguimiento (una por línea, 3–7 palabras) para llenar huecos, confirmar fechas o profundizar. Si ya está todo cubierto responde EXACTAMENTE: NO_SEARCH',
          messages: [
            {
              role: 'user',
              text: `Pregunta: ${userText}\n\nHallazgos Ronda 1:\n${compressedDossier.slice(0, 2600)}`,
            },
          ],
          maxTokensOverride: 110,
          thinkingLevelOverride: 'low',
          temperatureOverride: 0.2,
          timeoutMsOverride: 0,
          interactionKind: 'chat',
        });
        const followParsed = parsePlannedQueries(followRaw, 3);
        const newQueries = followParsed.noSearch
          ? []
          : followParsed.queries.filter(
              (fq) => !allQueries.some((old) => old.toLowerCase() === fq.toLowerCase()),
            );

        if (newQueries.length > 0 && !abortSignal?.aborted && !skipToAnswerRef?.current) {
          allQueries.push(...newQueries);
          completedRounds = 2;
          onProgress?.({
            stageLabel: `Ultra · Ronda 2/2 · Ampliando búsqueda (${newQueries.length} consultas)…`,
            round: 2,
            totalRounds,
            queries: [...allQueries],
            pagesRead: countSourcesWithBody(),
          });
          if (!webEnabled) return emptyResult;
          const r2Lists = await Promise.all(
            newQueries.map((q) => searchWebForAi(q, { maxResults: 5 })),
          );
          const r2OnlyRaw: AiWebSource[] = [];
          for (const list of r2Lists) {
            allSourcesRaw.push(...list);
            r2OnlyRaw.push(...list);
          }
          deduped = dedupeSources(allSourcesRaw, 14);
          const r2Urls = dedupeSources(r2OnlyRaw, 8)
            .filter((s) => !pageTexts.has(s.url))
            .map((s) => s.url)
            .slice(0, 5);

          if (r2Urls.length > 0 && !skipToAnswerRef?.current) {
            onProgress?.({
              stageLabel: `Ultra · Ronda 2/2 · Leyendo ${r2Urls.length} fuentes extra…`,
              round: 2,
              totalRounds,
              queries: [...allQueries],
              pagesRead: countSourcesWithBody(),
            });
            if (!webEnabled) return emptyResult;
            const r2Pages = await readWebPagesForAi(r2Urls, newQueries[0]);
            for (const pg of r2Pages) {
              if (pg.text) pageTexts.set(pg.url, pg.text);
            }
            const rawR2 = buildCompactEvidence(
              deduped.filter((s) => r2Urls.includes(s.url)),
              pageTexts,
              5200,
            );
            const r2Notes = await compressEvidenceBatch(cfg, userText, rawR2, 'Ronda 2');
            if (r2Notes) {
              compressedDossier = `${compressedDossier}\n\nHallazgos Ronda 2:\n${r2Notes}`;
            }
          }
        }
      } catch {
        // Mantener los hallazgos de Ronda 1 sin fallar
      }
    }
  }

  let reasoningOutline = '';
  if (isUltra && isAiReady && !abortSignal?.aborted && !skipToAnswerRef?.current) {
    onProgress?.({
      stageLabel: 'Ultra · Verificando datos y estructurando respuesta…',
      round: completedRounds,
      totalRounds,
      queries: [...allQueries],
      pagesRead: countSourcesWithBody(),
    });
    reasoningOutline = await runInternalReasoningOutline(
      cfg,
      userText,
      compressedDossier || buildCompactEvidence(deduped, pageTexts, 3000),
      true,
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const evidenceBody =
    compressedDossier || buildCompactEvidence(deduped, pageTexts, isUltra ? 4800 : 2400);

  const sourceIndexLines = deduped
    .slice(0, 12)
    .map((s, idx) => `[${idx + 1}] ${s.title} (${s.domain}${s.publishedAt ? `, ${s.publishedAt}` : ''})`)
    .join('\n');

  const contextBlock = [
    `[INFORMACIÓN VERIFICADA DE INTERNET (fecha actual: ${today} · ${countSourcesWithBody()} fuentes leídas · consultas: ${allQueries.join(' | ')})]:`,
    evidenceBody,
    sourceIndexLines ? `\nFuentes consultadas:\n${sourceIndexLines}` : '',
    '\nINSTRUCCIÓN CLAVE: Usa activamente estos datos reales de internet para aportar información extra, precisa y útil sobre el tema que pregunta el usuario. NO te limites a 1–2 frases cortas si la información requiere explicarse bien. Cita solo hechos presentes arriba y no inventes datos faltantes.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    sources: deduped.slice(0, 12),
    primaryQuery,
    contextBlock,
    reasoningOutline,
    trace: {
      rounds: completedRounds,
      queries: allQueries,
      pagesRead: countSourcesWithBody(),
    },
  };
}
