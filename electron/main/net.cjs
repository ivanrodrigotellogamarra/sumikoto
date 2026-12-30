const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

/**
 * Petición HTTP/HTTPS nativa con Node (evita el límite oculto de 300s de undici/fetch)
 * para que las respuestas largas o audios puedan tardar horas o días sin timeout cuando timeoutMs <= 0.
 */
function nativeUnlimitedRequest(
  rawUrl,
  {
    method = 'GET',
    headers = {},
    body = undefined,
    signal = undefined,
    timeoutMs = 0,
    maxRedirects = 5,
  } = {},
) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (err) {
      reject(err);
      return;
    }
    const isHttps = parsed.protocol === 'https:';
    const mod = isHttps ? https : http;
    const reqHeaders = { ...headers };
    const hasAcceptEnc = Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'accept-encoding');
    if (!hasAcceptEnc) reqHeaders['Accept-Encoding'] = 'identity';
    if (body !== undefined && body !== null) {
      const hasLen = Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length');
      if (!hasLen) {
        reqHeaders['Content-Length'] = Buffer.isBuffer(body)
          ? String(body.length)
          : String(Buffer.byteLength(body, 'utf8'));
      }
    }

    let settled = false;
    let hardTimer = null;
    const cleanup = () => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const req = mod.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers: reqHeaders,
      },
      (res) => {
        const status = res.statusCode || 0;
        const loc = res.headers.location;
        if (loc && [301, 302, 303, 307, 308].includes(status) && maxRedirects > 0) {
          res.resume();
          cleanup();
          const nextUrl = new URL(loc, rawUrl).toString();
          const nextMethod = status === 303 ? 'GET' : method;
          const nextBody = nextMethod === 'GET' ? undefined : body;
          nativeUnlimitedRequest(nextUrl, {
            method: nextMethod,
            headers,
            body: nextBody,
            signal,
            timeoutMs,
            maxRedirects: maxRedirects - 1,
          }).then(resolve, reject);
          return;
        }
        if (res.socket && timeoutMs <= 0) {
          res.socket.setTimeout(0);
        }
        if (settled) return;
        settled = true;
        resolve({
          req,
          res,
          status,
          statusText: res.statusMessage || '',
          headers: res.headers,
          cleanup,
        });
      },
    );

    if (timeoutMs <= 0) {
      req.setTimeout(0);
      req.on('socket', (sock) => {
        sock.setTimeout(0);
        sock.setKeepAlive(true, 60000);
      });
    } else {
      hardTimer = setTimeout(() => {
        const err = new Error('Timeout de solicitud');
        err.name = 'AbortError';
        req.destroy(err);
      }, timeoutMs);
    }

    const onAbort = () => {
      const err = new Error('Solicitud cancelada por el usuario');
      err.name = 'AbortError';
      req.destroy(err);
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    req.on('error', (err) => {
      cleanup();
      if (settled) return;
      settled = true;
      reject(err);
    });

    if (body !== undefined && body !== null) {
      req.write(body);
    }
    req.end();
  });
}

function readNodeResponseBuffer(res) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks)));
    res.on('error', reject);
  });
}

function isPrivateLanHost(hostname) {
  const host = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (host.endsWith('.local')) return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  const c = Number(ipv4[3]);
  const d = Number(ipv4[4]);
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return false;
  // Bloquear link-local cloud metadata 169.254.x.x
  if (a === 169 && b === 254) return false;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isAllowedAiUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') return isPrivateLanHost(parsed.hostname);
    return false;
  } catch {
    return false;
  }
}

function isTrustedLocalUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return (
    url.startsWith('file://') ||
    url.startsWith('http://localhost') ||
    url.startsWith('http://127.0.0.1') ||
    url.startsWith('http://[::1]')
  );
}

function isChatModelId(id) {
  return Boolean(id) && !/(whisper|tts|embedding|embed|dall-e|moderation)/i.test(id);
}

function readLmStudioConfiguredPorts() {
  const ports = new Set();
  const candidates = [
    path.join(os.homedir(), '.lmstudio', '.internal', 'http-server-config.json'),
    path.join(os.homedir(), '.cache', 'lm-studio', '.internal', 'http-server-config.json'),
  ];
  for (const cfgPath of candidates) {
    try {
      if (!fs.existsSync(cfgPath)) continue;
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      const port = Number(parsed?.port);
      if (Number.isInteger(port) && port > 0 && port < 65536) {
        ports.add(port);
      }
    } catch {
      // Ignorar archivo ilegible
    }
  }
  return Array.from(ports);
}

function extractLocalPort(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
      return null;
    }
    const port = Number(parsed.port);
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
  } catch {
    return null;
  }
}

async function discoverLocalProviders(customBaseUrl) {
  const lmPorts = new Set([...readLmStudioConfiguredPorts(), 1234]);
  const ollamaPorts = new Set([11434]);

  const envOllama = String(process.env.OLLAMA_HOST || '').trim();
  if (envOllama) {
    const envUrl = envOllama.includes('://') ? envOllama : `http://${envOllama}`;
    const envPort = extractLocalPort(envUrl);
    if (envPort) ollamaPorts.add(envPort);
  }

  const customPort = extractLocalPort(customBaseUrl);
  if (customPort) {
    lmPorts.add(customPort);
    ollamaPorts.add(customPort);
  }

  const probes = [];
  for (const port of lmPorts) {
    probes.push(
      (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${port}/v1`;
          const res = await fetch(`${baseUrl}/models`, {
            method: 'GET',
            signal: AbortSignal.timeout(2500),
          });
          if (!res.ok) return null;
          const json = await res.json();
          if (!Array.isArray(json?.data)) return null;
          const models = json.data
            .map((m) => (typeof m?.id === 'string' ? m.id.trim() : ''))
            .filter(isChatModelId);
          return { provider: 'lmstudio', baseUrl, models };
        } catch {
          return null;
        }
      })(),
    );
  }

  for (const port of ollamaPorts) {
    probes.push(
      (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${port}`;
          const res = await fetch(`${baseUrl}/api/tags`, {
            method: 'GET',
            signal: AbortSignal.timeout(2500),
          });
          if (!res.ok) return null;
          const json = await res.json();
          if (!Array.isArray(json?.models)) return null;
          const models = json.models
            .map((m) => (typeof m?.name === 'string' ? m.name.trim() : ''))
            .filter(isChatModelId);
          return { provider: 'ollama', baseUrl, models };
        } catch {
          return null;
        }
      })(),
    );
  }

  const results = await Promise.all(probes);
  return results.filter(Boolean);
}

const ttsCache = new Map();

async function fetchGoogleTts(rawText, rawLang, { timeoutMs = 0 } = {}) {
  const lang = rawLang === 'es' ? 'es' : 'ja';
  const text = String(rawText || '').trim().slice(0, 180);
  if (!text) return { ok: false };
  const cacheKey = `${lang}:${text}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    ttsCache.delete(cacheKey);
    ttsCache.set(cacheKey, cached);
    return { ok: true, dataUrl: cached.dataUrl, buf: cached.buf, mime: cached.mime };
  }
  const clients = ['gtx', 'tw-ob'];
  for (const client of clients) {
    try {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=${client}&tl=${lang}&q=${encodeURIComponent(text)}`;
      const { res, status, headers: resHeaders, cleanup } = await nativeUnlimitedRequest(url, {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0' },
        timeoutMs,
      });
      let buf;
      try {
        buf = await readNodeResponseBuffer(res);
      } finally {
        cleanup();
      }
      if (status < 200 || status >= 300) continue;
      const contentType = String(resHeaders['content-type'] || '').toLowerCase();
      if (!contentType.includes('audio')) continue;
      if (!buf || buf.byteLength < 100) continue;
      const mime = contentType.includes('mpeg') ? 'audio/mpeg' : contentType.split(';')[0].trim();
      const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
      if (ttsCache.size >= 160) {
        const oldestKey = ttsCache.keys().next().value;
        if (oldestKey !== undefined) ttsCache.delete(oldestKey);
      }
      ttsCache.set(cacheKey, { dataUrl, buf, mime });
      return { ok: true, dataUrl, buf, mime };
    } catch {
      // Probar siguiente cliente
    }
  }
  return { ok: false };
}

module.exports = {
  nativeUnlimitedRequest,
  readNodeResponseBuffer,
  isAllowedAiUrl,
  isTrustedLocalUrl,
  isChatModelId,
  readLmStudioConfiguredPorts,
  extractLocalPort,
  discoverLocalProviders,
  fetchGoogleTts,
};
