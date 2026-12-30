import type { Plugin } from 'vite';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDir = path.resolve(__dirname, '..', 'electron');

interface SttWorkerManager {
  findSttPythonExe: () => string | null;
  ensureSttWorker: () => Promise<boolean>;
  sendSttWorkerRequest: (reqObj: Record<string, unknown>, timeoutMs?: number) => Promise<unknown>;
  cleanupSttWorker: (reason?: string) => void;
  isWorkerReady: () => boolean;
}

const { createSttWorkerManager, normalizeSttChannel } = require(
  path.join(electronDir, 'main', 'sttWorker.cjs'),
) as {
  createSttWorkerManager: (opts: { electronDir: string; idPrefix?: string }) => SttWorkerManager;
  normalizeSttChannel: (channel: unknown) => string;
};

const { lookupJapaneseWordsBatch } = require(path.join(electronDir, 'main', 'jaDict.cjs')) as {
  lookupJapaneseWordsBatch: (
    rawWords: unknown,
  ) => Promise<Record<string, { reading?: string; meaningEs: string }>>;
};

const { performWebSearch, readReadablePages } = require(
  path.join(electronDir, 'main', 'webSearch.cjs'),
) as {
  performWebSearch: (rawQuery: unknown, maxResults?: number) => Promise<unknown[]>;
  readReadablePages: (rawUrls: unknown, rawQuery?: unknown) => Promise<unknown[]>;
};

const { fetchGoogleTts } = require(path.join(electronDir, 'main', 'net.cjs')) as {
  fetchGoogleTts: (
    rawText: string,
    rawLang: string,
    opts?: { timeoutMs?: number },
  ) => Promise<{ ok: boolean; dataUrl?: string; buf?: Buffer; mime?: string }>;
};

const MAX_DEV_BODY_BYTES = 25 * 1024 * 1024;

function readJsonBody(
  req: NodeJS.ReadableStream & { destroy?: (err?: Error) => void },
  maxBytes = MAX_DEV_BODY_BYTES,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    req.on('data', (c: Buffer) => {
      if (settled) return;
      totalBytes += c.length;
      if (totalBytes > maxBytes) {
        settled = true;
        const err = new Error('Body too large');
        req.destroy?.(err);
        reject(err);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(
          JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>,
        );
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export function sumikotoDevPlugin(): Plugin {
  const sttWorker = createSttWorkerManager({ electronDir, idPrefix: 'dev' });

  return {
    name: 'sumikoto-dev-stt',
    configureServer(server) {
      server.httpServer?.once('close', () => sttWorker.cleanupSttWorker('server_closed'));

      server.middlewares.use('/api/stt-warmup', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const py = sttWorker.findSttPythonExe();
        if (py) void sttWorker.ensureSttWorker();
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: Boolean(py), available: Boolean(py) }));
      });

      server.middlewares.use('/api/stt-reset', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .catch(() => ({}) as Record<string, unknown>)
          .then((body) => {
            res.setHeader('Content-Type', 'application/json');
            if (!sttWorker.isWorkerReady()) {
              res.end(JSON.stringify({ ok: true, state: 'idle', word_detected: false }));
              return;
            }
            const channel = normalizeSttChannel(body.channel);
            void sttWorker
              .sendSttWorkerRequest({ cmd: 'stream_reset', channel }, 3000)
              .then((r) => res.end(JSON.stringify(r)));
          });
      });

      server.middlewares.use('/api/stt-stream', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const pcm16Base64 = String(body.pcm16Base64 || '').trim();
            const finalize = Boolean(body.finalize);
            if (!pcm16Base64 && !finalize) {
              res.end(JSON.stringify({ ok: true, state: 'idle', word_detected: false }));
              return;
            }
            const channel = normalizeSttChannel(body.channel);
            const result = await sttWorker.sendSttWorkerRequest(
              {
                cmd: 'stream_chunk',
                pcm16_b64: pcm16Base64,
                hint_lang: String(body.hintLang || 'mixed'),
                finalize,
                channel,
              },
              channel === 'sys_ref' ? 2500 : 12000,
            );
            res.end(JSON.stringify(result));
          })
          .catch((err) => {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                state: 'idle',
                error: err instanceof Error ? err.message : 'stt_error',
              }),
            );
          });
      });

      server.middlewares.use('/api/local-proxy', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const rawUrl = String(body.url || '').trim();
            let parsed: URL;
            try {
              parsed = new URL(rawUrl);
            } catch {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  ok: false,
                  status: 400,
                  statusText: 'BadURL',
                  error: 'URL inválida',
                }),
              );
              return;
            }
            const host = parsed.hostname.toLowerCase();
            if (
              (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
              (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]')
            ) {
              res.statusCode = 403;
              res.end(
                JSON.stringify({
                  ok: false,
                  status: 403,
                  statusText: 'Forbidden',
                  error: 'Solo URLs locales permitidas',
                }),
              );
              return;
            }
            const method = body.method === 'GET' ? 'GET' : 'POST';
            const headers = (
              body.headers && typeof body.headers === 'object' ? body.headers : {}
            ) as Record<string, string>;
            const timeoutMs =
              typeof body.timeoutMs === 'number' && body.timeoutMs > 0 ? body.timeoutMs : 0;
            try {
              const upstream = await fetch(rawUrl, {
                method,
                headers,
                body: method === 'POST' && typeof body.body === 'string' ? body.body : undefined,
                signal: timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined,
              });
              const text = await upstream.text();
              res.end(
                JSON.stringify({
                  ok: upstream.ok,
                  status: upstream.status,
                  statusText: upstream.statusText,
                  text,
                  contentType: upstream.headers.get('content-type') || '',
                }),
              );
            } catch (err) {
              res.end(
                JSON.stringify({
                  ok: false,
                  status: 0,
                  statusText: 'Offline',
                  error: err instanceof Error ? err.message : 'Servidor local apagado.',
                }),
              );
            }
          })
          .catch((err) => {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                status: 0,
                statusText: 'ProxyError',
                error: err instanceof Error ? err.message : 'local_proxy_error',
              }),
            );
          });
      });

      server.middlewares.use('/api/local-stream', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            const rawUrl = String(body.url || '').trim();
            let parsed: URL;
            try {
              parsed = new URL(rawUrl);
            } catch {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'URL inválida' }));
              return;
            }
            const host = parsed.hostname.toLowerCase();
            if (
              (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
              (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]')
            ) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Solo URLs locales permitidas' }));
              return;
            }
            const headers = (
              body.headers && typeof body.headers === 'object' ? body.headers : {}
            ) as Record<string, string>;
            const timeoutMs =
              typeof body.timeoutMs === 'number' && body.timeoutMs > 0 ? body.timeoutMs : 0;
            const ctrl = new AbortController();
            const timer = timeoutMs > 0 ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
            const onReqClose = () => ctrl.abort();
            req.on('close', onReqClose);
            try {
              const upstream = await fetch(rawUrl, {
                method: 'POST',
                headers,
                body: typeof body.body === 'string' ? body.body : undefined,
                signal: ctrl.signal,
              });
              if (!upstream.ok) {
                const errText = await upstream.text().catch(() => '');
                res.statusCode = upstream.status;
                res.setHeader(
                  'Content-Type',
                  upstream.headers.get('content-type') || 'text/plain; charset=utf-8',
                );
                res.end(errText);
                return;
              }
              res.statusCode = upstream.status;
              res.setHeader(
                'Content-Type',
                upstream.headers.get('content-type') || 'text/event-stream; charset=utf-8',
              );
              res.setHeader('Cache-Control', 'no-cache');
              res.flushHeaders?.();
              if (!upstream.body) {
                const text = await upstream.text();
                res.end(text);
                return;
              }
              const reader = upstream.body.getReader();
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength > 0 && !res.writableEnded) {
                  res.write(value);
                }
              }
              if (!res.writableEnded) res.end();
            } catch (err) {
              if (!res.headersSent) {
                res.statusCode = 502;
                res.setHeader('Content-Type', 'application/json');
                res.end(
                  JSON.stringify({
                    error: err instanceof Error ? err.message : 'Servidor local apagado.',
                  }),
                );
              } else if (!res.writableEnded) {
                res.end();
              }
            } finally {
              if (timer !== null) clearTimeout(timer);
              req.off('close', onReqClose);
            }
          })
          .catch((err) => {
            if (!res.headersSent) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'local_stream_error',
                }),
              );
            }
          });
      });

      server.middlewares.use('/api/stt-config', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const validSttQualities = new Set([
              'auto',
              'cohere_nano',
              'cohere',
              'qwen3_asr',
              'qwen3_asr_large',
              'voxtral',
              'anime_whisper',
              'kotoba',
              'parakeet_es',
              'turbo',
              'medium',
              'fast',
              'deep',
            ]);
            const reqObj: Record<string, unknown> = {
              cmd: 'set_config',
              quality:
                typeof body.quality === 'string' && validSttQualities.has(body.quality)
                  ? body.quality
                  : undefined,
              hint_lang:
                body.hintLang === 'jp_only' ||
                body.hintLang === 'mixed' ||
                body.hintLang === 'es_only'
                  ? body.hintLang
                  : undefined,
              deck_words_ja: Array.isArray(body.deckWordsJa)
                ? body.deckWordsJa.slice(0, 40)
                : undefined,
            };
            if (typeof body.customModelPath === 'string') {
              reqObj.custom_model_path = body.customModelPath.trim().slice(0, 500);
            }
            const result = await sttWorker.sendSttWorkerRequest(reqObj, 180000);
            res.end(JSON.stringify(result));
          })
          .catch((err) => {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'stt_config_error',
              }),
            );
          });
      });

      server.middlewares.use('/api/stt-screen-context', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .catch(() => ({}) as Record<string, unknown>)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            if (!sttWorker.isWorkerReady()) {
              res.end(JSON.stringify({ ok: true }));
              return;
            }
            const reqObj: Record<string, unknown> = { cmd: 'set_screen_context' };
            if (Array.isArray(body.contextWords)) {
              reqObj.context_words = body.contextWords
                .map((w) => String(w || '').trim())
                .filter((w) => w && w.length <= 20)
                .slice(0, 25);
            }
            if (Array.isArray(body.recentLines)) {
              reqObj.recent_lines = body.recentLines
                .map((l) =>
                  String(l || '')
                    .trim()
                    .replace(/\n/g, ' ')
                    .slice(0, 60),
                )
                .filter(Boolean)
                .slice(-3);
            }
            const result = await sttWorker.sendSttWorkerRequest(reqObj, 4000);
            res.end(JSON.stringify(result));
          })
          .catch(() => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false }));
          });
      });

      server.middlewares.use('/api/dict-ja', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const entries = await lookupJapaneseWordsBatch(body.words);
            res.end(JSON.stringify({ ok: true, entries }));
          })
          .catch(() => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, entries: {} }));
          });
      });

      server.middlewares.use('/api/web-search', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const results = await performWebSearch(body.query, Number(body.maxResults) || 5);
            res.end(JSON.stringify({ ok: true, results }));
          })
          .catch((err) => {
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                results: [],
                error: err instanceof Error ? err.message : 'web_search_error',
              }),
            );
          });
      });

      server.middlewares.use('/api/web-read', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const pages = await readReadablePages(body.urls, body.query);
            res.end(JSON.stringify({ ok: true, pages }));
          })
          .catch(() => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, pages: [] }));
          });
      });

      const handleDevTts = (
        req: import('http').IncomingMessage,
        res: import('http').ServerResponse,
        defaultLang: 'ja' | 'es',
      ) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const parsed = new URL(req.url || '/', 'http://localhost');
        const tlParam = (parsed.searchParams.get('tl') || defaultLang).toLowerCase();
        const lang: 'ja' | 'es' = tlParam === 'es' ? 'es' : 'ja';
        const q = (parsed.searchParams.get('q') || '').trim().slice(0, 180);
        if (!q) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'empty_query' }));
          return;
        }
        void fetchGoogleTts(q, lang, { timeoutMs: 8000 }).then((result) => {
          if (result.ok && result.buf) {
            res.statusCode = 200;
            res.setHeader('Content-Type', result.mime || 'audio/mpeg');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.end(result.buf);
            return;
          }
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'tts_unavailable' }));
        });
      };

      server.middlewares.use('/api/tts-ja', (req, res) => handleDevTts(req, res, 'ja'));
      server.middlewares.use('/api/tts', (req, res) => handleDevTts(req, res, 'ja'));

      server.middlewares.use('/api/stt', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const audioBase64 = String(body.audioBase64 || '').trim();
            if (!audioBase64) {
              res.end(JSON.stringify({ ok: true, text: '', ignored: true, reason: 'empty_audio' }));
              return;
            }
            const result = await sttWorker.sendSttWorkerRequest(
              {
                audio_b64: audioBase64,
                mime_type: String(body.mimeType || 'audio/wav'),
                hint_lang: String(body.hintLang || 'mixed'),
                deck_words_ja: Array.isArray(body.deckWordsJa)
                  ? body.deckWordsJa.slice(0, 40)
                  : undefined,
              },
              25000,
            );
            res.end(JSON.stringify(result));
          })
          .catch((err) => {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                text: '',
                error: err instanceof Error ? err.message : 'stt_error',
              }),
            );
          });
      });
    },
  };
}
