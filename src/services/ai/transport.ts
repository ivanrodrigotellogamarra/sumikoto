import type { AiConfig, AiFetchPayload, AiFetchResult } from '../../types/app';
import { AI_PROVIDER_PRESETS } from './presets';

export interface LocalAiDiscovery {
  provider: 'ollama' | 'lmstudio';
  baseUrl: string;
  models: string[];
}

export const NON_CHAT_MODEL_RE = /(whisper|tts|embedding|embed|dall-e|moderation)/i;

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

  // Escritorio Electron: puente IPC en streaming sin CORS
  if (window.sumikotoAPI?.aiStreamStart && window.sumikotoAPI?.onAiStreamEvent) {
    let activeStreamId = '';
    let unsubscribe: (() => void) | null = null;
    let onAbort: (() => void) | null = null;

    return new Promise((resolve) => {
      let settled = false;
      const done = (result: { ok: boolean; status: number; text?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        if (unsubscribe) unsubscribe();
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        resolve(result);
      };

      unsubscribe = window.sumikotoAPI!.onAiStreamEvent!((evt) => {
        if (!activeStreamId || evt.streamId !== activeStreamId) return;
        if (evt.type === 'chunk' && evt.text) {
          onChunk(evt.text);
        } else if (evt.type === 'end') {
          done({ ok: true, status: 200 });
        } else if (evt.type === 'error') {
          done({ ok: false, status: 0, error: evt.error || 'Error en streaming.' });
        }
      });

      onAbort = () => {
        if (activeStreamId && window.sumikotoAPI?.aiStreamAbort) {
          void window.sumikotoAPI.aiStreamAbort(activeStreamId);
        }
        done({ ok: true, status: 200 });
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      window.sumikotoAPI!.aiStreamStart!({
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
          if (signal?.aborted && window.sumikotoAPI?.aiStreamAbort) {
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

export async function fetchProviderModels(config: AiConfig): Promise<string[]> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const key = config.apiKey.trim();

  if (config.provider === 'gemini') {
    if (!key) return preset.suggestedModels;
    const res = await aiRequest({
      url: `${base}/models?key=${encodeURIComponent(key)}`,
      method: 'GET',
      timeoutMs: 10000,
    });
    if (!res.ok || !res.text) return preset.suggestedModels;
    try {
      const json = JSON.parse(res.text) as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[];
      };
      const models = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter((name) => name && !/(embedding|imagen|veo|tts|aqa|lyria)/i.test(name));
      return models.length > 0 ? models.slice(0, 30) : preset.suggestedModels;
    } catch {
      return preset.suggestedModels;
    }
  }

  if (config.provider === 'ollama') {
    const res = await aiRequest({
      url: `${base}/api/tags`,
      method: 'GET',
      timeoutMs: 4000,
    });
    if (!res.ok || !res.text) return preset.suggestedModels;
    try {
      const json = JSON.parse(res.text) as { models?: { name?: string }[] };
      const models = (json.models ?? []).map((m) => m.name || '').filter(Boolean);
      return models.length > 0 ? models : preset.suggestedModels;
    } catch {
      return preset.suggestedModels;
    }
  }

  if (config.provider === 'anthropic') {
    return preset.suggestedModels;
  }

  const headers: Record<string, string> = {};
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await aiRequest({
    url: `${base}/models`,
    method: 'GET',
    headers,
    timeoutMs: 10000,
  });
  if (!res.ok || !res.text) return preset.suggestedModels;
  try {
    const json = JSON.parse(res.text) as { data?: { id?: string }[] };
    const models = (json.data ?? [])
      .map((m) => m.id || '')
      .filter((id) => id && !NON_CHAT_MODEL_RE.test(id));
    return models.length > 0 ? models.slice(0, 40) : preset.suggestedModels;
  } catch {
    return preset.suggestedModels;
  }
}
