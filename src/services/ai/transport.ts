import type {
  AiConfig,
  AiDiscoveredModel,
  AiFetchPayload,
  AiFetchResult,
  AiProviderId,
  CustomAiProviderEntry,
} from '../../types/app';
import {
  AI_PROVIDER_PRESETS,
  KNOWN_INDIE_PROVIDERS,
  detectIndieProviderFromApiKey,
  detectProviderFromApiKey,
  findIndieProviderByDomain,
  inferCompanyNameFromUrl,
  isLocalHostUrl,
  normalizeEndpointCandidates,
  sanitizeApiKeyInput,
  type IndieProviderRule,
} from './presets';
import { pickBestDefaultModel } from './modelCatalog';

export interface LocalAiDiscovery {
  provider: 'ollama' | 'lmstudio';
  baseUrl: string;
  models: string[];
}

export const NON_CHAT_MODEL_RE =
  /(whisper|tts|embedding|embed|dall-e|moderation|lyria|imagen|veo|sora|flux|stable-diffusion|rerank|transcribe|nano-banana|-image(?:-|$)|customtools)/i;

export function extractLocalPortFromUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
      return null;
    }
    const port = Number(parsed.port);
    return Number.isInteger(port) && port > 0 && port < 65536 ? String(port) : null;
  } catch {
    return null;
  }
}

export async function aiRequest(payload: AiFetchPayload): Promise<AiFetchResult> {
  if (window.sumikotoAPI?.aiFetch) {
    return window.sumikotoAPI.aiFetch(payload);
  }
  // Fallback para modo navegador (Vite dev): URLs locales pasan por /api/local-proxy para evitar errores CORS en consola
  try {
    const method = payload.method === 'GET' ? 'GET' : 'POST';
    const isLocalUrl = extractLocalPortFromUrl(payload.url) !== null;
    if (isLocalUrl && !payload.bodyBase64 && payload.responseType !== 'base64') {
      const proxyRes = await fetch('/api/local-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: payload.url,
          method,
          headers: payload.headers,
          body: payload.body,
          timeoutMs: payload.timeoutMs,
        }),
        signal:
          typeof payload.timeoutMs === 'number' && payload.timeoutMs > 0
            ? AbortSignal.timeout(payload.timeoutMs + 1000)
            : undefined,
      });
      if (proxyRes.ok) {
        return (await proxyRes.json()) as AiFetchResult;
      }
    }
    const body =
      method === 'POST'
        ? payload.bodyBase64
          ? Uint8Array.from(atob(payload.bodyBase64), (c) => c.charCodeAt(0))
          : payload.body
        : undefined;
    const res = await fetch(payload.url, {
      method,
      headers: payload.headers,
      body,
      signal:
        typeof payload.timeoutMs === 'number' && payload.timeoutMs > 0
          ? AbortSignal.timeout(payload.timeoutMs)
          : undefined,
    });
    const contentType = res.headers.get('content-type') || '';
    if (payload.responseType === 'base64') {
      const buf = await res.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.byteLength; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        base64: btoa(binary),
        contentType,
      };
    }
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      text,
      contentType,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusText: 'NetworkError',
      error: err instanceof Error ? err.message : 'Error de red.',
    };
  }
}

export async function runRawStream(
  req: {
    url: string;
    headers: Record<string, string>;
    body: string;
    timeoutMs: number;
  },
  onChunk: (rawChunk: string) => void,
  signal?: AbortSignal,
): Promise<{ ok: boolean; status: number; text?: string; error?: string }> {
  if (signal?.aborted) {
    return { ok: true, status: 200 };
  }

  // Escritorio Electron: puente IPC en streaming sin CORS (con id cliente + buffer anti-carrera)
  if (window.sumikotoAPI?.aiStreamStart && window.sumikotoAPI?.onAiStreamEvent) {
    const clientStreamId = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    let activeStreamId = '';
    const earlyEvents = new Map<
      string,
      Array<{ streamId: string; type: 'chunk' | 'end' | 'error'; text?: string; error?: string }>
    >();
    let unsubscribe: (() => void) | null = null;
    let onAbort: (() => void) | null = null;

    return new Promise((resolve) => {
      let settled = false;
      const done = (result: { ok: boolean; status: number; text?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        earlyEvents.clear();
        if (unsubscribe) unsubscribe();
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        resolve(result);
      };

      const handleEvent = (evt: {
        streamId: string;
        type: 'chunk' | 'end' | 'error';
        text?: string;
        error?: string;
      }) => {
        if (evt.type === 'chunk' && evt.text) {
          onChunk(evt.text);
        } else if (evt.type === 'end') {
          done({ ok: true, status: 200 });
        } else if (evt.type === 'error') {
          done({ ok: false, status: 0, error: evt.error || 'Error en streaming.' });
        }
      };

      unsubscribe = window.sumikotoAPI!.onAiStreamEvent!((evt) => {
        if (activeStreamId) {
          if (evt.streamId === activeStreamId) handleEvent(evt);
          return;
        }
        if (evt.streamId === clientStreamId) {
          activeStreamId = clientStreamId;
          handleEvent(evt);
          return;
        }
        const buf = earlyEvents.get(evt.streamId);
        if (buf) {
          buf.push(evt);
        } else {
          earlyEvents.set(evt.streamId, [evt]);
        }
      });

      onAbort = () => {
        const idToAbort = activeStreamId || clientStreamId;
        if (idToAbort && window.sumikotoAPI?.aiStreamAbort) {
          void window.sumikotoAPI.aiStreamAbort(idToAbort);
        }
        done({ ok: true, status: 200 });
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      window.sumikotoAPI!.aiStreamStart!({
        streamId: clientStreamId,
        url: req.url,
        method: 'POST',
        headers: req.headers,
        body: req.body,
        timeoutMs: req.timeoutMs,
      })
        .then((res) => {
          if (!res.ok || !res.streamId) {
            done({
              ok: false,
              status: res.status ?? 0,
              text: res.text,
              error: res.error,
            });
            return;
          }
          activeStreamId = res.streamId;
          const queued = earlyEvents.get(activeStreamId);
          earlyEvents.clear();
          if (queued && queued.length > 0) {
            for (const qEvt of queued) {
              handleEvent(qEvt);
            }
          }
          if (!settled && signal?.aborted && window.sumikotoAPI?.aiStreamAbort) {
            void window.sumikotoAPI.aiStreamAbort(activeStreamId);
            done({ ok: true, status: 200 });
          }
        })
        .catch((err) => {
          done({
            ok: false,
            status: 0,
            error: err instanceof Error ? err.message : 'Error de red.',
          });
        });
    });
  }

  // Fallback navegador (Vite dev) — sin timeout cuando req.timeoutMs <= 0
  const localCtrl = new AbortController();
  const timer =
    req.timeoutMs > 0 ? window.setTimeout(() => localCtrl.abort(), req.timeoutMs) : null;
  const forwardAbort = () => localCtrl.abort();
  if (signal) signal.addEventListener('abort', forwardAbort, { once: true });

  try {
    const isLocalUrl = extractLocalPortFromUrl(req.url) !== null;
    const res = isLocalUrl
      ? await fetch('/api/local-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: req.url,
            headers: req.headers,
            body: req.body,
            timeoutMs: req.timeoutMs,
          }),
          signal: localCtrl.signal,
        })
      : await fetch(req.url, {
          method: 'POST',
          headers: req.headers,
          body: req.body,
          signal: localCtrl.signal,
        });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, status: res.status, text };
    }
    if (!res.body) {
      const text = await res.text();
      if (text) onChunk(text);
      return { ok: true, status: res.status };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const chunkText = decoder.decode(value, { stream: true });
        if (chunkText) onChunk(chunkText);
      }
    }
    const tail = decoder.decode();
    if (tail) onChunk(tail);
    return { ok: true, status: res.status };
  } catch (err) {
    if (localCtrl.signal.aborted && signal?.aborted) {
      return { ok: true, status: 200 };
    }
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Error de red.',
    };
  } finally {
    if (timer !== null) window.clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }
}

export async function discoverLocalProviders(customBaseUrl?: string): Promise<LocalAiDiscovery[]> {
  if (window.sumikotoAPI?.discoverLocalAi) {
    try {
      const desktopFound = await window.sumikotoAPI.discoverLocalAi(customBaseUrl);
      if (Array.isArray(desktopFound)) return desktopFound;
    } catch {
      // Fallback al escaneo HTTP directo
    }
  }

  const lmPorts = new Set<string>(['1234']);
  const ollamaPorts = new Set<string>(['11434']);
  const customPort = extractLocalPortFromUrl(customBaseUrl);
  if (customPort) {
    lmPorts.add(customPort);
    ollamaPorts.add(customPort);
  }

  const probes: Promise<LocalAiDiscovery | null>[] = [];

  for (const port of ollamaPorts) {
    const baseUrl = `http://127.0.0.1:${port}`;
    probes.push(
      aiRequest({
        url: `${baseUrl}/api/tags`,
        method: 'GET',
        timeoutMs: 2500,
      }).then((res) => {
        if (!res.ok || !res.text) return null;
        try {
          const json = JSON.parse(res.text) as { models?: { name?: string }[] };
          if (!Array.isArray(json.models)) return null;
          const models = json.models
            .map((m) => (typeof m.name === 'string' ? m.name.trim() : ''))
            .filter((name) => name && !NON_CHAT_MODEL_RE.test(name));
          return { provider: 'ollama', baseUrl, models };
        } catch {
          return null;
        }
      }),
    );
  }

  for (const port of lmPorts) {
    const baseUrl = `http://127.0.0.1:${port}/v1`;
    probes.push(
      aiRequest({
        url: `${baseUrl}/models`,
        method: 'GET',
        timeoutMs: 2500,
      }).then((res) => {
        if (!res.ok || !res.text) return null;
        try {
          const json = JSON.parse(res.text) as { data?: { id?: string }[] };
          if (!Array.isArray(json.data)) return null;
          const models = json.data
            .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
            .filter((id) => id && !NON_CHAT_MODEL_RE.test(id));
          return { provider: 'lmstudio', baseUrl, models };
        } catch {
          return null;
        }
      }),
    );
  }

  const results = await Promise.all(probes);
  return results.filter((item): item is LocalAiDiscovery => Boolean(item));
}

export async function probeLocalAiHealth(config: AiConfig): Promise<boolean> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset?.baseUrl || '').replace(/\/+$/, '');
  if (!base) return false;
  const isOllama = config.provider === 'ollama';
  const isLocal = Boolean(preset?.isLocal) || extractLocalPortFromUrl(base) !== null;
  if (!isLocal) return true;
  const url = isOllama ? `${base}/api/tags` : `${base}/models`;
  const headers: Record<string, string> = {};
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }
  const res = await aiRequest({
    url,
    method: 'GET',
    headers,
    timeoutMs: 2500,
  });
  return Boolean(res.ok);
}

function parseProviderModelsResponse(
  provider: AiProviderId,
  rawText: string,
): AiDiscoveredModel[] {
  const preset = AI_PROVIDER_PRESETS[provider];
  const fallback = (): AiDiscoveredModel[] => preset.suggestedModels.map((id) => ({ id }));
  if (!rawText) return fallback();

  if (provider === 'gemini') {
    try {
      const json = JSON.parse(rawText) as {
        models?: {
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
          inputTokenLimit?: number;
        }[];
      };
      const models = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => {
          const id = (m.name || '').replace(/^models\//, '').trim();
          return {
            id,
            displayName: m.displayName?.trim() || undefined,
            contextWindow:
              typeof m.inputTokenLimit === 'number' && Number.isFinite(m.inputTokenLimit)
                ? m.inputTokenLimit
                : undefined,
          } as AiDiscoveredModel;
        })
        .filter(
          (m) =>
            m.id &&
            !/(embedding|imagen|veo|tts|aqa|lyria|nano-banana|-image(?:-|$)|customtools)/i.test(
              m.id,
            ),
        );
      return models.length > 0 ? models.slice(0, 40) : fallback();
    } catch {
      return fallback();
    }
  }

  if (provider === 'ollama') {
    try {
      const json = JSON.parse(rawText) as { models?: { name?: string }[] };
      const models = (json.models ?? [])
        .map((m) => (m.name || '').trim())
        .filter((id) => id && !NON_CHAT_MODEL_RE.test(id))
        .map((id) => ({ id }));
      return models.length > 0 ? models : fallback();
    } catch {
      return fallback();
    }
  }

  if (provider === 'anthropic') {
    try {
      const json = JSON.parse(rawText) as {
        data?: { id?: string; display_name?: string }[];
      };
      const models = (json.data ?? [])
        .map((m) => ({
          id: (m.id || '').trim(),
          displayName: m.display_name?.trim() || undefined,
        }))
        .filter((m) => m.id && !NON_CHAT_MODEL_RE.test(m.id));
      return models.length > 0 ? models.slice(0, 30) : fallback();
    } catch {
      return fallback();
    }
  }

  try {
    const parsed = JSON.parse(rawText) as
      | {
          data?: {
            id?: string;
            name?: string;
            context_length?: number;
            pricing?: { prompt?: string | number; completion?: string | number };
            architecture?: {
              input_modalities?: string[];
              output_modalities?: string[];
              modality?: string;
            };
          }[];
          models?: {
            id?: string;
            name?: string;
            context_length?: number;
            pricing?: { prompt?: string | number; completion?: string | number };
            architecture?: {
              input_modalities?: string[];
              output_modalities?: string[];
              modality?: string;
            };
          }[];
        }
      | {
          id?: string;
          name?: string;
          context_length?: number;
          pricing?: { prompt?: string | number; completion?: string | number };
          architecture?: {
            input_modalities?: string[];
            output_modalities?: string[];
            modality?: string;
          };
        }[];
    const isOpenRouter = provider === 'openrouter';
    const rawItems = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.data)
        ? parsed.data
        : Array.isArray(parsed?.models)
          ? parsed.models
          : [];
    const rawModels = rawItems
      .map((m): AiDiscoveredModel | null => {
        const id = (m.id || m.name || '').trim();
        if (!id || NON_CHAT_MODEL_RE.test(id)) return null;
        const outMods = m.architecture?.output_modalities;
        if (
          Array.isArray(outMods) &&
          outMods.length > 0 &&
          !outMods.some((x) => String(x).toLowerCase() === 'text')
        ) {
          return null;
        }
        const modalityStr = m.architecture?.modality || '';
        const arrowIdx = modalityStr.indexOf('->');
        if (arrowIdx >= 0) {
          const rightMod = modalityStr.slice(arrowIdx + 2).toLowerCase();
          if (/\b(?:image|audio|video)\b/.test(rightMod) && !/\btext\b/.test(rightMod)) {
            return null;
          }
        }
        let inputPricePer1M: number | undefined;
        let outputPricePer1M: number | undefined;
        let isFreeLive: boolean | undefined;
        if (m.pricing) {
          const pIn = Number(m.pricing.prompt);
          const pOut = Number(m.pricing.completion);
          if (Number.isFinite(pIn) && Number.isFinite(pOut) && pIn >= 0 && pOut >= 0) {
            inputPricePer1M = Number((pIn * 1_000_000).toFixed(4));
            outputPricePer1M = Number((pOut * 1_000_000).toFixed(4));
            isFreeLive = pIn === 0 && pOut === 0;
          }
        }
        const mods = m.architecture?.input_modalities;
        const supportsVision =
          Array.isArray(mods)
            ? mods.includes('image')
            : modalityStr.includes('image')
              ? true
              : undefined;
        return {
          id,
          ...((isOpenRouter || provider === 'custom') && m.name?.trim() && m.name.trim() !== id
            ? { displayName: m.name.trim() }
            : {}),
          ...(inputPricePer1M !== undefined ? { inputPricePer1M } : {}),
          ...(outputPricePer1M !== undefined ? { outputPricePer1M } : {}),
          ...(isFreeLive !== undefined ? { isFreeLive } : {}),
          ...(supportsVision !== undefined ? { supportsVision } : {}),
          ...(typeof m.context_length === 'number' && Number.isFinite(m.context_length)
            ? { contextWindow: m.context_length }
            : {}),
        };
      })
      .filter((m): m is AiDiscoveredModel => Boolean(m));

    if (rawModels.length === 0) return fallback();
    if (isOpenRouter) {
      const priority = rawModels.filter(
        (m) =>
          m.id === 'openrouter/free' ||
          m.isFreeLive ||
          /(gemini-2\.5|gpt-4o|gpt-4\.1|claude-3\.5|claude-3\.7|claude-sonnet-4|gemma-4|gemma-3|nemotron.*vl|deepseek|qwen)/i.test(
            m.id,
          ),
      );
      const rest = rawModels.filter((m) => !priority.some((p) => p.id === m.id));
      return [...priority, ...rest].slice(0, 60);
    }
    return rawModels.slice(0, 40);
  } catch {
    return fallback();
  }
}

export async function fetchProviderModelsDetailed(config: AiConfig): Promise<AiDiscoveredModel[]> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const key = sanitizeApiKeyInput(config.apiKey || config.apiKeysByProvider?.[config.provider]);
  const fallback = (): AiDiscoveredModel[] => preset.suggestedModels.map((id) => ({ id }));

  if (config.provider === 'gemini') {
    if (!key) return fallback();
    const res = await aiRequest({
      url: `${base}/models?key=${encodeURIComponent(key)}`,
      method: 'GET',
      timeoutMs: 8000,
    });
    if (!res.ok || !res.text) return fallback();
    return parseProviderModelsResponse('gemini', res.text);
  }

  if (config.provider === 'ollama') {
    const res = await aiRequest({
      url: `${base}/api/tags`,
      method: 'GET',
      timeoutMs: 4000,
    });
    if (!res.ok || !res.text) return fallback();
    return parseProviderModelsResponse('ollama', res.text);
  }

  if (config.provider === 'anthropic') {
    if (!key) return fallback();
    const res = await aiRequest({
      url: `${base}/models`,
      method: 'GET',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      timeoutMs: 8000,
    });
    if (!res.ok || !res.text) return fallback();
    return parseProviderModelsResponse('anthropic', res.text);
  }

  const headers: Record<string, string> = {};
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await aiRequest({
    url: `${base}/models`,
    method: 'GET',
    headers,
    timeoutMs: 8000,
  });
  if (!res.ok || !res.text) return fallback();
  return parseProviderModelsResponse(config.provider, res.text);
}

export async function fetchProviderModels(config: AiConfig): Promise<string[]> {
  const detailed = await fetchProviderModelsDetailed(config);
  return detailed.map((m) => m.id);
}

export interface SmartApiKeyDetectionResult {
  ok: boolean;
  provider?: AiProviderId;
  customProvider?: CustomAiProviderEntry;
  needsCustomUrl?: boolean;
  models: AiDiscoveredModel[];
  selectedModel?: string;
  message: string;
}

function makeCustomProviderId(baseUrl: string, rule?: IndieProviderRule | null): string {
  if (rule?.id) return rule.id;
  try {
    const parsed = new URL(baseUrl);
    const slug = parsed.host.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return slug ? `custom-${slug}` : `custom-${Date.now()}`;
  } catch {
    return `custom-${Date.now()}`;
  }
}

export async function probeCustomOpenAiEndpoint(
  rawUrlOrDomain: string,
  rawApiKey?: string,
  preferredName?: string,
): Promise<SmartApiKeyDetectionResult> {
  const key = sanitizeApiKeyInput(rawApiKey);
  const candidates = normalizeEndpointCandidates(rawUrlOrDomain);
  if (candidates.length === 0) {
    return {
      ok: false,
      needsCustomUrl: true,
      models: [],
      message: 'Ingresa un dominio o URL válida (ej. cerebras.ai o https://api.empresa.com/v1).',
    };
  }

  const rule = findIndieProviderByDomain(rawUrlOrDomain) ?? detectIndieProviderFromApiKey(key);
  if (rule?.id === 'huggingface' && key) {
    const whoRes = await aiRequest({
      url: 'https://huggingface.co/api/whoami-v2',
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      timeoutMs: 6000,
    });
    if (whoRes.status === 401 || whoRes.status === 403) {
      return {
        ok: false,
        needsCustomUrl: false,
        models: [],
        message: `Hugging Face rechazó el token (HTTP ${whoRes.status}). Revisa tu token hf_…`,
      };
    }
  }
  const headers: Record<string, string> = {};
  if (key) headers.Authorization = `Bearer ${key}`;

  let lastStatus = 0;
  let foundBase = '';
  let foundModels: AiDiscoveredModel[] = [];

  for (const base of candidates) {
    const res = await aiRequest({
      url: `${base}/models`,
      method: 'GET',
      headers,
      timeoutMs: 6500,
    });
    if (res.ok && res.text) {
      const parsed = parseProviderModelsResponse('custom', res.text);
      if (parsed.length > 0) {
        foundBase = base;
        foundModels = parsed;
        break;
      }
      foundBase = base;
      foundModels = rule ? rule.suggestedModels.map((id) => ({ id })) : [];
      break;
    }
    if (res.status > 0) lastStatus = res.status;

    if (isLocalHostUrl(base)) {
      const ollamaRes = await aiRequest({
        url: `${base}/api/tags`,
        method: 'GET',
        timeoutMs: 3000,
      });
      if (ollamaRes.ok && ollamaRes.text) {
        const parsedOllama = parseProviderModelsResponse('ollama', ollamaRes.text);
        if (parsedOllama.length > 0) {
          foundBase = base;
          foundModels = parsedOllama;
          break;
        }
      }
    }
  }

  if (!foundBase && rule && (lastStatus === 404 || lastStatus === 405)) {
    foundBase = rule.baseUrl;
    foundModels = rule.suggestedModels.map((id) => ({ id }));
  }

  if (!foundBase) {
    const nameHint = preferredName?.trim() || rule?.name || inferCompanyNameFromUrl(candidates[0]);
    const statusText = lastStatus === 401 || lastStatus === 403
      ? `Clave rechazada (HTTP ${lastStatus})`
      : lastStatus > 0
        ? `HTTP ${lastStatus}`
        : 'sin respuesta';
    return {
      ok: false,
      needsCustomUrl: true,
      models: [],
      message: `No se pudo conectar con ${nameHint} (${statusText}). Revisa la URL base o tu API Key.`,
    };
  }

  const isLocal = isLocalHostUrl(foundBase);
  const name = preferredName?.trim() || rule?.name || inferCompanyNameFromUrl(foundBase);
  const hasFreeLive = foundModels.some((m) => m.isFreeLive === true || /:free$/i.test(m.id));
  const pricingHint: CustomAiProviderEntry['pricingHint'] = isLocal
    ? 'local'
    : rule?.pricingHint ?? (hasFreeLive ? 'free_tier' : 'paid');
  const customProvider: CustomAiProviderEntry = {
    id: makeCustomProviderId(foundBase, rule),
    name,
    baseUrl: foundBase,
    apiKey: key,
    models: foundModels,
    pricingHint,
    privacyNote: isLocal ? 'No entrena (Local)' : rule?.privacyNote ?? 'No entrena (API)',
    ...(rule?.keyUrl ? { keyUrl: rule.keyUrl } : {}),
  };
  const selectedModel = foundModels.length > 0
    ? pickBestDefaultModel('custom', foundModels)
    : rule?.suggestedModels[0];

  return {
    ok: true,
    provider: 'custom',
    customProvider,
    models: foundModels,
    selectedModel,
    message:
      foundModels.length > 0
        ? `${name} detectado · ${foundModels.length} modelos cargados.`
        : `${name} conectado (${foundBase}).`,
  };
}

async function probeProviderWithKey(
  provider: AiProviderId,
  rawApiKey: string,
): Promise<{ ok: boolean; models: AiDiscoveredModel[]; status: number }> {
  const apiKey = sanitizeApiKeyInput(rawApiKey);
  const preset = AI_PROVIDER_PRESETS[provider];
  const base = preset.baseUrl.replace(/\/+$/, '');
  if (provider === 'openrouter') {
    const authRes = await aiRequest({
      url: `${base}/auth/key`,
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      timeoutMs: 6000,
    });
    if (!authRes.ok) {
      return { ok: false, models: [], status: authRes.status };
    }
    const modelsRes = await aiRequest({
      url: `${base}/models`,
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      timeoutMs: 6000,
    });
    return {
      ok: true,
      models: modelsRes.ok
        ? parseProviderModelsResponse(provider, modelsRes.text || '')
        : preset.suggestedModels.map((id) => ({ id })),
      status: authRes.status,
    };
  }
  const req =
    provider === 'gemini'
      ? aiRequest({
          url: `${base}/models?key=${encodeURIComponent(apiKey)}`,
          method: 'GET',
          timeoutMs: 6000,
        })
      : provider === 'anthropic'
        ? aiRequest({
            url: `${base}/models`,
            method: 'GET',
            headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
            timeoutMs: 6000,
          })
        : aiRequest({
            url: `${base}/models`,
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}` },
            timeoutMs: 6000,
          });
  const res = await req;
  if (!res.ok) return { ok: false, models: [], status: res.status };
  return {
    ok: true,
    models: parseProviderModelsResponse(provider, res.text || ''),
    status: res.status,
  };
}

export async function smartDetectApiKey(
  rawKey: string,
  preferredProvider?: AiProviderId | null,
  customUrlOrDomain?: string,
): Promise<SmartApiKeyDetectionResult> {
  const key = sanitizeApiKeyInput(rawKey);
  const customUrl = (customUrlOrDomain || '').trim();

  if (customUrl) {
    return probeCustomOpenAiEndpoint(customUrl, key);
  }
  if (!key) {
    return { ok: false, models: [], message: 'Pega primero tu API Key.' };
  }

  const prefixMatch = detectProviderFromApiKey(key);
  if (prefixMatch) {
    const probed = await probeProviderWithKey(prefixMatch, key);
    const preset = AI_PROVIDER_PRESETS[prefixMatch];
    if (!probed.ok) {
      return {
        ok: false,
        provider: prefixMatch,
        models: preset.suggestedModels.map((id) => ({ id })),
        message: `${preset.name} detectado por prefijo, pero rechazó la clave (HTTP ${probed.status || 'red'}).`,
      };
    }
    const selectedModel = pickBestDefaultModel(prefixMatch, probed.models);
    return {
      ok: true,
      provider: prefixMatch,
      models: probed.models,
      selectedModel,
      message: `${preset.name} detectado · ${probed.models.length} modelos cargados.`,
    };
  }

  const indiePrefixMatch = detectIndieProviderFromApiKey(key);
  if (indiePrefixMatch) {
    return probeCustomOpenAiEndpoint(indiePrefixMatch.baseUrl, key, indiePrefixMatch.name);
  }

  const bigProbeList: AiProviderId[] = key.startsWith('sk-')
    ? ['openai', 'deepseek']
    : preferredProvider &&
        preferredProvider !== 'custom' &&
        !AI_PROVIDER_PRESETS[preferredProvider].isLocal
      ? [
          preferredProvider,
          ...(['mistral', 'deepseek', 'openai', 'openrouter'] as AiProviderId[]).filter(
            (p) => p !== preferredProvider,
          ),
        ]
      : ['mistral', 'deepseek', 'openai', 'openrouter'];

  const indieProbeList = KNOWN_INDIE_PROVIDERS.filter((r) => r.probeWithoutPrefix);

  const [bigResults, indieResults] = await Promise.all([
    Promise.all(
      bigProbeList.map(async (provider) => ({
        provider,
        ...(await probeProviderWithKey(provider, key)),
      })),
    ),
    Promise.all(
      indieProbeList.map(async (rule) => {
        const res = await aiRequest({
          url: `${rule.baseUrl.replace(/\/+$/, '')}/models`,
          method: 'GET',
          headers: { Authorization: `Bearer ${key}` },
          timeoutMs: 5500,
        });
        if (!res.ok) return null;
        return { rule, models: parseProviderModelsResponse('custom', res.text || '') };
      }),
    ),
  ]);

  const bigHit = bigResults.find((r) => r.ok);
  if (bigHit) {
    const preset = AI_PROVIDER_PRESETS[bigHit.provider];
    const selectedModel = pickBestDefaultModel(bigHit.provider, bigHit.models);
    return {
      ok: true,
      provider: bigHit.provider,
      models: bigHit.models,
      selectedModel,
      message: `${preset.name} detectado · ${bigHit.models.length} modelos cargados.`,
    };
  }

  const indieHit = indieResults.find((r): r is NonNullable<typeof r> => Boolean(r));
  if (indieHit) {
    const customProvider: CustomAiProviderEntry = {
      id: indieHit.rule.id,
      name: indieHit.rule.name,
      baseUrl: indieHit.rule.baseUrl,
      apiKey: key,
      models:
        indieHit.models.length > 0
          ? indieHit.models
          : indieHit.rule.suggestedModels.map((id) => ({ id })),
      pricingHint: indieHit.rule.pricingHint,
      privacyNote: indieHit.rule.privacyNote,
      ...(indieHit.rule.keyUrl ? { keyUrl: indieHit.rule.keyUrl } : {}),
    };
    const selectedModel = pickBestDefaultModel('custom', customProvider.models);
    return {
      ok: true,
      provider: 'custom',
      customProvider,
      models: customProvider.models,
      selectedModel,
      message: `${customProvider.name} detectado · ${customProvider.models.length} modelos cargados.`,
    };
  }

  return {
    ok: false,
    needsCustomUrl: true,
    models: [],
    message:
      'No reconocimos esa clave automáticamente. Pega el dominio o URL de la empresa (ej. api.empresa.com/v1) y detectaremos la empresa y sus modelos.',
  };
}
