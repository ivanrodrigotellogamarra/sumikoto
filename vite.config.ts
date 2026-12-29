import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

function sumikotoDevSttPlugin(): Plugin {
  let cachedPython: string | null | undefined = undefined;
  let worker: ChildProcessWithoutNullStreams | null = null;
  let workerReady = false;
  let bootPromise: Promise<boolean> | null = null;
  let stdoutBuf = '';
  let reqSeq = 1;
  const pending = new Map<
    string,
    { resolve: (val: unknown) => void; timer: NodeJS.Timeout }
  >();

  const findPython = (): string | null => {
    if (cachedPython !== undefined) return cachedPython;
    const appData = process.env.APPDATA || '';
    const candidates = [
      process.env.SUMIKOTO_STT_PYTHON || '',
      appData ? path.join(appData, 'sumikoto', 'stt_venv', 'Scripts', 'python.exe') : '',
      path.join(
        os.homedir(),
        'AppData',
        'Local',
        'Aura',
        'runtime',
        '.venv',
        'Scripts',
        'python.exe',
      ),
      'python',
      'python3',
    ].filter(Boolean);

    for (const candidate of candidates) {
      try {
        if (path.isAbsolute(candidate) && !fs.existsSync(candidate)) continue;
        execFileSync(candidate, ['-c', 'import faster_whisper, numpy'], {
          stdio: 'ignore',
          timeout: 6000,
          windowsHide: true,
        });
        cachedPython = candidate;
        return candidate;
      } catch {
        // probar siguiente candidato
      }
    }
    cachedPython = null;
    return null;
  };

  const cleanup = (reason = 'stopped') => {
    workerReady = false;
    bootPromise = null;
    stdoutBuf = '';
    if (worker) {
      try {
        worker.kill();
      } catch {
        // ignorar
      }
      worker = null;
    }
    for (const [id, entry] of pending.entries()) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, text: '', ignored: false, error: reason });
      pending.delete(id);
    }
  };

  const ensureWorker = (): Promise<boolean> => {
    if (worker && workerReady) return Promise.resolve(true);
    if (bootPromise) return bootPromise;
    const py = findPython();
    const script = path.resolve(__dirname, 'electron', 'stt_worker.py');
    if (!py || !fs.existsSync(script)) return Promise.resolve(false);

    bootPromise = new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (!ok) bootPromise = null;
        resolve(ok);
      };

      const timer = setTimeout(() => {
        cleanup('stt_boot_timeout');
        done(false);
      }, 25000);

      try {
        const proc = spawn(py, ['-u', script], {
          stdio: ['pipe', 'pipe', 'ignore'],
          windowsHide: true,
          env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
        });
        worker = proc;
        stdoutBuf = '';
        proc.stdout.setEncoding('utf8');
        proc.stdout.on('data', (chunk: string) => {
          stdoutBuf += chunk;
          const lines = stdoutBuf.split(/\r?\n/);
          stdoutBuf = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            let msg: { type?: string; id?: string; error?: string };
            try {
              msg = JSON.parse(line);
            } catch {
              continue;
            }
            if (msg.type === 'ready') {
              clearTimeout(timer);
              workerReady = true;
              done(true);
              continue;
            }
            if (msg.type === 'boot_error') {
              clearTimeout(timer);
              cleanup(msg.error || 'stt_boot_error');
              done(false);
              continue;
            }
            if (msg.id && pending.has(msg.id)) {
              const item = pending.get(msg.id)!;
              pending.delete(msg.id);
              clearTimeout(item.timer);
              item.resolve(msg);
            }
          }
        });
        proc.on('error', () => {
          clearTimeout(timer);
          cleanup('stt_spawn_error');
          done(false);
        });
        proc.on('exit', () => {
          clearTimeout(timer);
          cleanup('stt_exit');
          done(false);
        });
      } catch {
        clearTimeout(timer);
        cleanup('stt_spawn_exception');
        done(false);
      }
    });

    return bootPromise;
  };

  return {
    name: 'sumikoto-dev-stt',
    configureServer(server) {
      server.httpServer?.once('close', () => cleanup('server_closed'));

      server.middlewares.use('/api/stt-warmup', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const py = findPython();
        if (py) void ensureWorker();
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: Boolean(py), available: Boolean(py) }));
      });

      const sendToWorker = async (
        reqObj: Record<string, unknown>,
        timeoutMs: number,
      ): Promise<unknown> => {
        const ready = await ensureWorker();
        if (!ready || !worker) {
          return { ok: false, text: '', state: 'idle', error: 'stt_unavailable' };
        }
        const id = `dev_${Date.now().toString(36)}_${reqSeq++}`;
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            if (pending.has(id)) {
              pending.delete(id);
              resolve({ ok: false, text: '', state: 'idle', error: 'stt_timeout' });
            }
          }, timeoutMs);
          pending.set(id, { resolve, timer });
          worker!.stdin.write(`${JSON.stringify({ ...reqObj, id })}\n`, 'utf8');
        });
      };

      const readJsonBody = (req: NodeJS.ReadableStream): Promise<Record<string, unknown>> =>
        new Promise((resolve, reject) => {
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            try {
              resolve(
                JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<
                  string,
                  unknown
                >,
              );
            } catch (err) {
              reject(err);
            }
          });
          req.on('error', reject);
        });

      server.middlewares.use('/api/stt-reset', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .catch(() => ({}))
          .then((body) => {
            res.setHeader('Content-Type', 'application/json');
            if (!worker || !workerReady) {
              res.end(JSON.stringify({ ok: true, state: 'idle', word_detected: false }));
              return;
            }
            const channel =
              body && body.channel === 'screen_sub'
                ? 'screen_sub'
                : body && body.channel === 'sys_ref'
                  ? 'sys_ref'
                  : body && body.channel === 'practice'
                    ? 'practice'
                    : 'mic';
            void sendToWorker({ cmd: 'stream_reset', channel }, 3000).then((r) =>
              res.end(JSON.stringify(r)),
            );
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
            const channel =
              body.channel === 'screen_sub'
                ? 'screen_sub'
                : body.channel === 'sys_ref'
                  ? 'sys_ref'
                  : body.channel === 'practice'
                    ? 'practice'
                    : 'mic';
            const result = await sendToWorker(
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
              res.end(JSON.stringify({ ok: false, status: 400, statusText: 'BadURL', error: 'URL inválida' }));
              return;
            }
            const host = parsed.hostname.toLowerCase();
            if (
              (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
              (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]')
            ) {
              res.statusCode = 403;
              res.end(JSON.stringify({ ok: false, status: 403, statusText: 'Forbidden', error: 'Solo URLs locales permitidas' }));
              return;
            }
            const method = body.method === 'GET' ? 'GET' : 'POST';
            const headers = (body.headers && typeof body.headers === 'object' ? body.headers : {}) as Record<string, string>;
            const timeoutMs = typeof body.timeoutMs === 'number' && body.timeoutMs > 0 ? body.timeoutMs : 0;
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

      server.middlewares.use('/api/stt-config', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const result = await sendToWorker(
              {
                cmd: 'set_config',
                quality:
                  body.quality === 'fast' || body.quality === 'medium' || body.quality === 'deep'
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
              },
              180000,
            );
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
          .catch(() => ({} as Record<string, unknown>))
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            if (!worker || !workerReady) {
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
                .map((l) => String(l || '').trim().replace(/\n/g, ' ').slice(0, 60))
                .filter(Boolean)
                .slice(-3);
            }
            const result = await sendToWorker(reqObj, 4000);
            res.end(JSON.stringify(result));
          })
          .catch(() => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false }));
          });
      });

      const devJaDictCache = new Map<string, { reading?: string; meaningEs: string }>();
      const DEV_JA_KANJI_RE = /[\u4e00-\u9faf々]/;
      const DEV_ROMAJI_TO_HIRA: Record<string, string> = {
        kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
        gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
        sha: 'しゃ', shu: 'しゅ', sho: 'しょ', sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
        ja: 'じゃ', ju: 'じゅ', jo: 'じょ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
        cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ',
        nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
        hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
        bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
        pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
        mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
        rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
        shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ', ji: 'じ',
        si: 'し', ti: 'ち', tu: 'つ', hu: 'ふ', zi: 'じ',
        ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
        ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
        sa: 'さ', su: 'す', se: 'せ', so: 'そ',
        za: 'ざ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
        ta: 'た', te: 'て', to: 'と',
        da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
        na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
        ha: 'は', hi: 'ひ', he: 'へ', ho: 'ほ',
        ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
        pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
        ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
        ya: 'や', yu: 'ゆ', yo: 'よ',
        ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
        wa: 'わ', wi: 'ゐ', we: 'ゑ', wo: 'を',
        fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
        a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
      };
      const devHepburnToHira = (raw: string): string => {
        const s = raw
          .toLowerCase()
          .replace(/ā|â/g, 'aa')
          .replace(/ī|î/g, 'ii')
          .replace(/ū|û/g, 'uu')
          .replace(/ē|ê/g, 'ei')
          .replace(/ō|ô/g, 'ou')
          .replace(/[\s\-'.·,]/g, '');
        if (!s || !/^[a-z]+$/.test(s)) return '';
        let out = '';
        let i = 0;
        while (i < s.length) {
          if (s.startsWith('tch', i)) {
            out += 'っ';
            i += 1;
            continue;
          }
          const ch = s[i];
          const nx = s[i + 1] || '';
          if (ch === 'm' && (nx === 'b' || nx === 'p' || nx === 'm')) {
            out += 'ん';
            i += 1;
            continue;
          }
          if (ch === 'n' && (!nx || nx === 'n' || !'aeiouy'.includes(nx))) {
            out += 'ん';
            i += 1;
            continue;
          }
          if (ch === nx && 'kstpgzdbcfhjmry'.includes(ch) && ch !== 'n') {
            out += 'っ';
            i += 1;
            continue;
          }
          let ok = false;
          for (const len of [3, 2, 1]) {
            const sub = s.slice(i, i + len);
            if (DEV_ROMAJI_TO_HIRA[sub]) {
              out += DEV_ROMAJI_TO_HIRA[sub];
              i += len;
              ok = true;
              break;
            }
          }
          if (!ok) return '';
        }
        return out;
      };
      const devLookupJaWord = async (
        word: string,
      ): Promise<{ reading?: string; meaningEs: string } | null> => {
        if (devJaDictCache.has(word)) return devJaDictCache.get(word) ?? null;
        const hasKanji = DEV_JA_KANJI_RE.test(word);
        const gtP = (async () => {
          try {
            const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=es&dt=t&dt=rm&q=${encodeURIComponent(word)}`;
            const r = await fetch(u, {
              headers: { 'User-Agent': 'Mozilla/5.0' },
              signal: AbortSignal.timeout(4500),
            });
            if (!r.ok) return null;
            const d = (await r.json()) as unknown[];
            const parts = Array.isArray(d?.[0]) ? (d[0] as unknown[][]) : [];
            const meaningEs = parts
              .filter((p) => Array.isArray(p) && typeof p[0] === 'string')
              .map((p) => String(p[0]))
              .join('')
              .trim();
            let rm = '';
            for (const p of parts) {
              if (Array.isArray(p) && typeof p[3] === 'string' && p[3].trim()) {
                rm = p[3].trim();
                break;
              }
            }
            return { meaningEs, rm };
          } catch {
            return null;
          }
        })();
        const jishoP = hasKanji
          ? (async () => {
              try {
                const u = `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(word)}`;
                const r = await fetch(u, {
                  headers: { 'User-Agent': 'Mozilla/5.0' },
                  signal: AbortSignal.timeout(1800),
                });
                if (!r.ok) return '';
                const d = (await r.json()) as {
                  data?: { japanese?: { word?: string; reading?: string }[] }[];
                };
                for (const it of (d.data ?? []).slice(0, 4)) {
                  for (const jp of it.japanese ?? []) {
                    if (jp.word === word && jp.reading?.trim()) return jp.reading.trim();
                  }
                }
                return '';
              } catch {
                return '';
              }
            })()
          : Promise.resolve('');
        const [gt, jishoR] = await Promise.all([gtP, jishoP]);
        if (!gt?.meaningEs) return null;
        const meaningEs = gt.meaningEs.replace(/\s+/g, ' ').trim();
        if (!meaningEs || meaningEs === word || /^[\u3040-\u30ff\u4e00-\u9faf\s。、！？]+$/.test(meaningEs)) {
          return null;
        }
        const reading = hasKanji ? jishoR || devHepburnToHira(gt.rm) : '';
        const entry =
          reading && /[\u3040-\u30ff]/.test(reading) ? { reading, meaningEs } : { meaningEs };
        if (devJaDictCache.size >= 4000) {
          const fk = devJaDictCache.keys().next().value;
          if (fk !== undefined) devJaDictCache.delete(fk);
        }
        devJaDictCache.set(word, entry);
        return entry;
      };

      server.middlewares.use('/api/dict-ja', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const raw = Array.isArray(body.words) ? body.words : [];
            const unique = Array.from(
              new Set(raw.map((w) => String(w || '').trim().slice(0, 32)).filter(Boolean)),
            ).slice(0, 16);
            const entries: Record<string, { reading?: string; meaningEs: string }> = {};
            let cursor = 0;
            const workers = Array.from({ length: Math.min(4, unique.length) }, async () => {
              while (cursor < unique.length) {
                const idx = cursor++;
                const word = unique[idx];
                const found = await devLookupJaWord(word);
                if (found) entries[word] = found;
              }
            });
            await Promise.all(workers);
            res.end(JSON.stringify({ ok: true, entries }));
          })
          .catch(() => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, entries: {} }));
          });
      });

      interface DevWebSource {
        title: string;
        url: string;
        domain: string;
        snippet?: string;
        publishedAt?: string;
      }
      const devWebSearchCache = new Map<string, { ts: number; results: DevWebSource[] }>();
      const DEV_WEB_JA_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;
      const DEV_WEB_RECENCY_RE = /hoy|actual|[úu]ltim|reciente|parche|patch|noticia|precio|cu[aá]ndo|estreno|gan[oó]|resultado|2025|2026|2027|nuevo|nueva|clima|tiempo|最新|今日|ニュース|天気/i;
      const DEV_WEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
      const devDecodeXml = (raw: string): string =>
        String(raw || '')
          .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;|&apos;/g, "'")
          .replace(/&#(\d+);/g, (_m, n) => {
            const c = Number(n);
            return Number.isFinite(c) ? String.fromCharCode(c) : '';
          })
          .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
            const c = parseInt(h, 16);
            return Number.isFinite(c) ? String.fromCharCode(c) : '';
          })
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      const devSafeDomain = (urlStr: string, fb: string): string => {
        try {
          return new URL(urlStr).hostname.replace(/^www\./i, '');
        } catch {
          return fb || 'web';
        }
      };
      const devShortDate = (raw: string): string => {
        if (!raw) return '';
        const dt = new Date(raw);
        if (Number.isNaN(dt.getTime())) return '';
        const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
        return `${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
      };
      const devFetchGNews = async (q: string, isJa: boolean): Promise<DevWebSource[]> => {
        try {
          const p = isJa ? 'hl=ja&gl=JP&ceid=JP:ja' : 'hl=es-419&gl=US&ceid=US:es-419';
          const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${p}`, {
            headers: { 'User-Agent': DEV_WEB_UA },
            signal: AbortSignal.timeout(6000),
          });
          if (!r.ok) return [];
          const xml = await r.text();
          const out: DevWebSource[] = [];
          const re = /<item>([\s\S]*?)<\/item>/gi;
          let m: RegExpExecArray | null;
          while ((m = re.exec(xml)) !== null && out.length < 6) {
            const blk = m[1];
            let title = devDecodeXml((blk.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
            const link = devDecodeXml((blk.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
            const pubDate = devShortDate(
              devDecodeXml((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || ''),
            );
            const srcM = blk.match(/<source(?:\s+url="([^"]*)")?[^>]*>([\s\S]*?)<\/source>/i);
            const srcUrl = srcM ? devDecodeXml(srcM[1] || '') : '';
            const srcName = srcM ? devDecodeXml(srcM[2] || '') : '';
            if (srcName && title.endsWith(` - ${srcName}`)) {
              title = title.slice(0, -(srcName.length + 3)).trim();
            }
            if (!title || !/^https?:\/\//i.test(link)) continue;
            const domain = srcUrl ? devSafeDomain(srcUrl, srcName) : srcName || devSafeDomain(link, 'news');
            out.push({
              title: title.slice(0, 140),
              url: link,
              domain: domain.slice(0, 40),
              snippet: pubDate ? `Publicación: ${pubDate}${srcName ? ` · ${srcName}` : ''}` : srcName || undefined,
              publishedAt: pubDate || undefined,
            });
          }
          return out;
        } catch {
          return [];
        }
      };
      const devFetchWiki = async (q: string, lang: string): Promise<DevWebSource[]> => {
        try {
          const u = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=4&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=1200&format=json&utf8=1`;
          const r = await fetch(u, {
            headers: { 'User-Agent': 'SUMIKOTO/1.0' },
            signal: AbortSignal.timeout(6000),
          });
          if (!r.ok) return [];
          const d = (await r.json()) as {
            query?: {
              pages?: Record<string, { index?: number; fullurl?: string; title?: string; extract?: string }>;
            };
          };
          const pages = Object.values(d.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
          const out: DevWebSource[] = [];
          for (const pg of pages) {
            if (!pg.title || !pg.fullurl || !/^https?:\/\//i.test(pg.fullurl)) continue;
            out.push({
              title: pg.title.trim().slice(0, 120),
              url: pg.fullurl,
              domain: `${lang}.wikipedia.org`,
              snippet: pg.extract?.replace(/\s+/g, ' ').trim().slice(0, 1400) || undefined,
            });
          }
          return out;
        } catch {
          return [];
        }
      };
      const devFetchDdg = async (q: string): Promise<DevWebSource[]> => {
        try {
          const r = await fetch(
            `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`,
            { headers: { 'User-Agent': 'SUMIKOTO/1.0' }, signal: AbortSignal.timeout(6000) },
          );
          if (!r.ok) return [];
          const d = (await r.json()) as {
            AbstractText?: string;
            AbstractURL?: string;
            AbstractSource?: string;
            Heading?: string;
            Answer?: string;
            RelatedTopics?: { Text?: string; FirstURL?: string }[];
          };
          const out: DevWebSource[] = [];
          if (d.AbstractText?.trim() && d.AbstractURL && /^https?:\/\//i.test(d.AbstractURL)) {
            out.push({
              title: (d.Heading || q).slice(0, 120),
              url: d.AbstractURL,
              domain: devSafeDomain(d.AbstractURL, d.AbstractSource || 'web'),
              snippet: d.AbstractText.trim().slice(0, 260),
            });
          } else if (d.Answer?.trim()) {
            out.push({
              title: (d.Heading || q).slice(0, 120),
              url: `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
              domain: 'duckduckgo.com',
              snippet: d.Answer.trim().slice(0, 260),
            });
          } else if (Array.isArray(d.RelatedTopics)) {
            for (const t of d.RelatedTopics) {
              if (t?.Text && t?.FirstURL && /^https?:\/\//i.test(t.FirstURL)) {
                out.push({
                  title: t.Text.split(' - ')[0].slice(0, 120),
                  url: t.FirstURL,
                  domain: devSafeDomain(t.FirstURL, 'web'),
                  snippet: t.Text.slice(0, 240),
                });
                if (out.length >= 2) break;
              }
            }
          }
          return out;
        } catch {
          return [];
        }
      };

      server.middlewares.use('/api/web-search', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        void readJsonBody(req)
          .then(async (body) => {
            res.setHeader('Content-Type', 'application/json');
            const query = String(body.query || '').replace(/\s+/g, ' ').trim().slice(0, 160);
            if (!query) {
              res.end(JSON.stringify({ ok: true, results: [] }));
              return;
            }
            const maxResults = Math.max(1, Math.min(12, Number(body.maxResults) || 5));
            const cacheKey = `${maxResults}:${query.toLowerCase()}`;
            const cached = devWebSearchCache.get(cacheKey);
            if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
              res.end(JSON.stringify({ ok: true, results: cached.results }));
              return;
            }
            const isJa = DEV_WEB_JA_RE.test(query);
            const isRecency = DEV_WEB_RECENCY_RE.test(query);
            const [newsRes, wikiPrimary, ddgRes] = await Promise.all([
              devFetchGNews(query, isJa),
              devFetchWiki(query, isJa ? 'ja' : 'es'),
              devFetchDdg(query),
            ]);
            let wikiItems = wikiPrimary;
            if (!isJa && wikiItems.length < 2) {
              wikiItems = [...wikiItems, ...(await devFetchWiki(query, 'en'))];
            }
            const infoItems = [...wikiItems, ...ddgRes];
            const combined = isRecency
              ? [...newsRes.slice(0, 4), ...infoItems.slice(0, 3), ...newsRes.slice(4), ...infoItems.slice(3)]
              : [...infoItems.slice(0, 3), ...newsRes.slice(0, 4), ...infoItems.slice(3), ...newsRes.slice(4)];
            const results: DevWebSource[] = [];
            const seenUrls = new Set<string>();
            const seenTitles = new Set<string>();
            for (const it of combined) {
              const nu = it.url.replace(/#.*$/, '').toLowerCase();
              const nt = it.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 48);
              if (seenUrls.has(nu) || (nt && seenTitles.has(nt))) continue;
              seenUrls.add(nu);
              if (nt) seenTitles.add(nt);
              results.push(it);
              if (results.length >= maxResults) break;
            }
            if (devWebSearchCache.size >= 80) {
              const fk = devWebSearchCache.keys().next().value;
              if (fk !== undefined) devWebSearchCache.delete(fk);
            }
            devWebSearchCache.set(cacheKey, { ts: Date.now(), results });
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
            const rawUrls = Array.isArray(body.urls) ? body.urls : [];
            const qWords = String(body.query || '')
              .toLowerCase()
              .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
              .split(/\s+/)
              .filter((w) => w.length >= 3)
              .slice(0, 10);
            const urls = rawUrls
              .map((u) => String(u || '').trim())
              .filter((u) => /^https?:\/\//i.test(u) && !/news\.google\.com\/rss\/articles\//i.test(u))
              .slice(0, 10);
            const pages = await Promise.all(
              urls.map(async (url) => {
                try {
                  const r = await fetch(url, {
                    headers: {
                      'User-Agent': DEV_WEB_UA,
                      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8,ja;q=0.7',
                    },
                    signal: AbortSignal.timeout(6000),
                  });
                  const ct = (r.headers.get('content-type') || '').toLowerCase();
                  if (!r.ok || !ct.includes('html')) return null;
                  const html = (await r.text()).slice(0, 450000);
                  const tMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
                  const title = tMatch ? devDecodeXml(tMatch[1]).slice(0, 120) : devSafeDomain(url, 'web');
                  const stripped = html
                    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
                    .replace(/<!--[\s\S]*?-->/g, ' ');
                  const visPreview = devDecodeXml(stripped).slice(0, 1800);
                  const chalTitle = /^(?:just a moment|attention required|access denied|checking your browser|verify you are human|unusual traffic)/i;
                  const chalBody = /(?:verify you are human|checking your browser before accessing|unusual traffic from your computer|enable javascript and cookies to continue|cf-challenge|ddos protection by cloudflare)/i;
                  if (chalTitle.test(title.trim()) || (visPreview.length < 1200 && chalBody.test(visPreview))) {
                    return null;
                  }
                  const bMatch = stripped.match(/<(?:article|main)[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
                  const target = bMatch ? bMatch[1] : stripped;
                  const paras: string[] = [];
                  const pRe = /<(?:p|li|h2|h3)[^>]*>([\s\S]*?)<\/(?:p|li|h2|h3)>/gi;
                  let m: RegExpExecArray | null;
                  while ((m = pRe.exec(target)) !== null && paras.length < 80) {
                    const txt = devDecodeXml(m[1]);
                    if (txt.length >= 40 && !/cookie|pol[ií]tica de privacidad|suscr[ií]bete|accept all/i.test(txt)) {
                      paras.push(txt);
                    }
                  }
                  const text =
                    paras.length > 0
                      ? paras
                          .map((p, idx) => ({
                            p,
                            idx,
                            score: (idx < 4 ? 1.2 : 0) + qWords.reduce((a, kw) => a + (p.toLowerCase().includes(kw) ? 2 : 0), 0),
                          }))
                          .sort((a, b) => b.score - a.score || a.idx - b.idx)
                          .slice(0, 7)
                          .sort((a, b) => a.idx - b.idx)
                          .map((x) => x.p)
                          .join('\n')
                          .slice(0, 1400)
                      : devDecodeXml(target).slice(0, 1200);
                  if (!text || text.length < 60) return null;
                  return { url, title, domain: devSafeDomain(url, 'web'), text };
                } catch {
                  return null;
                }
              }),
            );
            res.end(JSON.stringify({ ok: true, pages: pages.filter(Boolean) }));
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
        void (async () => {
          const clients = ['gtx', 'tw-ob'];
          for (const client of clients) {
            try {
              const ttsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=${client}&tl=${lang}&q=${encodeURIComponent(q)}`;
              const upstream = await fetch(ttsUrl, {
                headers: {
                  'User-Agent': 'Mozilla/5.0',
                  'Accept-Encoding': 'identity',
                },
                signal: AbortSignal.timeout(8000),
              });
              const ct = (upstream.headers.get('content-type') || '').toLowerCase();
              if (!upstream.ok || !ct.includes('audio')) continue;
              const ab = await upstream.arrayBuffer();
              const buf = Buffer.from(ab);
              if (buf.byteLength < 100) continue;
              res.statusCode = 200;
              res.setHeader('Content-Type', ct.includes('mpeg') ? 'audio/mpeg' : ct);
              res.setHeader('Cache-Control', 'public, max-age=86400');
              res.end(buf);
              return;
            } catch {
              // Probar cliente alternativo
            }
          }
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'tts_unavailable' }));
        })();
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
            const result = await sendToWorker(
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

const devProxies = {
  '/api/handwriting': {
    target: 'https://inputtools.google.com',
    changeOrigin: true,
    rewrite: () => '/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8',
  },
};

export default defineConfig({
  plugins: [react(), sumikotoDevSttPlugin()],
  base: './',
  server: {
    port: 5173,
    strictPort: true,
    proxy: devProxies,
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: devProxies,
  },
});
