const fs = require('fs');
const path = require('path');
const { parseApkgBuffer } = require('./apkgParser.cjs');
const { lookupJapaneseWordsBatch } = require('./jaDict.cjs');
const {
  discoverLocalProviders,
  fetchGoogleTts,
  isAllowedAiUrl,
  nativeUnlimitedRequest,
  readNodeResponseBuffer,
} = require('./net.cjs');
const { normalizeSttChannel } = require('./sttWorker.cjs');
const { performWebSearch, readReadablePages } = require('./webSearch.cjs');
const { sanitizeSaveKey } = require('./windowSpec.cjs');

const VALID_STT_QUALITIES = new Set([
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

function encryptSensitiveSave(key, data, safeStorage) {
  if (key !== 'ai_config' || !data || typeof data !== 'object') return data;
  const copy = { ...data };
  if (typeof copy.apiKey === 'string' && copy.apiKey.trim()) {
    try {
      if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()) {
        copy.apiKeyEncrypted = safeStorage.encryptString(copy.apiKey).toString('base64');
        copy.apiKey = '';
      }
    } catch (err) {
      console.warn('safeStorage encrypt fallback:', err?.message || err);
    }
  } else {
    delete copy.apiKeyEncrypted;
  }
  return copy;
}

function decryptSensitiveSave(key, data, safeStorage) {
  if (key !== 'ai_config' || !data || typeof data !== 'object') return data;
  const copy = { ...data };
  if (typeof copy.apiKeyEncrypted === 'string' && copy.apiKeyEncrypted) {
    try {
      if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()) {
        const buf = Buffer.from(copy.apiKeyEncrypted, 'base64');
        copy.apiKey = safeStorage.decryptString(buf);
      }
    } catch (err) {
      console.warn('safeStorage decrypt fallback:', err?.message || err);
    }
    delete copy.apiKeyEncrypted;
  }
  return copy;
}

function registerIpcHandlers({
  ipcMain,
  app,
  dialog,
  desktopCapturer,
  shell,
  systemPreferences,
  safeStorage,
  getSavesDir,
  windowManager,
  subtitleOverlay,
  sttWorker,
  setPreferredScreenSourceId,
}) {
  const activeAiStreams = new Map();
  let nextAiStreamSeq = 1;

  ipcMain.handle('storage:read', (_event, key) => {
    try {
      const filePath = path.join(getSavesDir(), sanitizeSaveKey(key));
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf8');
      return decryptSensitiveSave(key, JSON.parse(raw), safeStorage);
    } catch (err) {
      console.error('storage:read error:', err);
      return null;
    }
  });

  ipcMain.handle('storage:write', (_event, key, data) => {
    try {
      const savesDir = getSavesDir();
      const filePath = path.join(savesDir, sanitizeSaveKey(key));
      const tmpPath = `${filePath}.tmp`;
      const payload = encryptSensitiveSave(key, data, safeStorage);
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpPath, filePath);
      return true;
    } catch (err) {
      console.error('storage:write error:', err);
      return false;
    }
  });

  ipcMain.handle('deck:openFileDialog', async () => {
    const result = await dialog.showOpenDialog(windowManager.getMainWindow() || undefined, {
      title: 'Importar mazo de estudio',
      properties: ['openFile'],
      filters: [
        { name: 'Mazos compatibles', extensions: ['apkg', 'csv', 'tsv', 'txt', 'json'] },
        { name: 'Anki (.apkg)', extensions: ['apkg'] },
        { name: 'Tablas (.csv, .tsv, .txt)', extensions: ['csv', 'tsv', 'txt'] },
        { name: 'JSON (.json)', extensions: ['json'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    const fileName = path.basename(filePath);
    const ext = path.extname(fileName).toLowerCase().replace(/^\./, '');
    if (ext === 'apkg') {
      const buf = fs.readFileSync(filePath);
      return {
        filePath,
        fileName,
        ext,
        base64: buf.toString('base64'),
      };
    }
    const text = fs.readFileSync(filePath, 'utf8');
    return {
      filePath,
      fileName,
      ext,
      text,
    };
  });

  ipcMain.handle('deck:parseApkg', async (_event, payload) => {
    try {
      let buffer = null;
      if (payload?.filePath && fs.existsSync(payload.filePath)) {
        buffer = fs.readFileSync(payload.filePath);
      } else if (payload?.base64) {
        buffer = Buffer.from(payload.base64, 'base64');
      } else {
        return { ok: false, error: 'No se recibió ningún archivo .apkg.' };
      }
      const baseName = payload?.fileName
        ? path.basename(String(payload.fileName), path.extname(String(payload.fileName)))
        : 'Mazo Anki';
      const parsed = await parseApkgBuffer(buffer, baseName);
      return { ok: true, data: parsed };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Error desconocido al leer el archivo .apkg.',
      };
    }
  });

  ipcMain.handle('deck:saveExportFile', async (_event, payload) => {
    const defaultName = String(payload?.defaultName || 'mazo_sumikoto.json');
    const ext = path.extname(defaultName).toLowerCase().replace(/^\./, '') || 'json';
    const result = await dialog.showSaveDialog(windowManager.getMainWindow() || undefined, {
      title: 'Guardar archivo de mazo',
      defaultPath: defaultName,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (result.canceled || !result.filePath) return false;
    fs.writeFileSync(result.filePath, String(payload?.content || ''), 'utf8');
    return true;
  });

  ipcMain.handle('window:applyDisplay', (_event, payload) => {
    return windowManager.applyWindowDisplaySpec(payload || {});
  });

  ipcMain.handle('window:getDisplay', () => windowManager.getDisplayState());
  ipcMain.handle('window:minimize', () => windowManager.minimize());
  ipcMain.handle('window:toggleFullscreen', () => windowManager.toggleFullscreen());
  ipcMain.handle('window:setFullscreen', (_event, value) => windowManager.setFullscreen(value));
  ipcMain.handle('window:isFullscreen', () => windowManager.isFullscreen());
  ipcMain.handle('window:setResolution', (_event, width, height) =>
    windowManager.setResolution(width, height),
  );
  ipcMain.handle('power:setPreventSleep', (_event, enabled) =>
    windowManager.setPreventSleepState(Boolean(enabled)),
  );

  ipcMain.handle('handwriting:recognize', async (_event, payload) => {
    try {
      if (!payload || !Array.isArray(payload.ink) || payload.ink.length === 0) {
        return null;
      }
      const res = await fetch(
        'https://inputtools.google.com/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            options: 'enable_pre_space',
            requests: [
              {
                writing_guide: {
                  writing_area_width: Math.max(100, Math.round(Number(payload.width) || 960)),
                  writing_area_height: Math.max(100, Math.round(Number(payload.height) || 320)),
                },
                ink: payload.ink,
                language: 'ja',
                itc: 'ja-t-i0-handwrit',
              },
            ],
          }),
          signal: AbortSignal.timeout(1800),
        },
      );
      if (!res.ok) return null;
      const json = await res.json();
      return Array.isArray(json?.[1]?.[0]?.[1]) ? json[1][0][1] : null;
    } catch {
      return null;
    }
  });

  ipcMain.handle('ai:fetch', async (_event, payload) => {
    try {
      const rawUrl = String(payload?.url || '').trim();
      if (!isAllowedAiUrl(rawUrl)) {
        return {
          ok: false,
          status: 0,
          statusText: 'Blocked',
          error: 'URL no permitida. Usa HTTPS o un servidor local (127.0.0.1 / localhost).',
        };
      }

      const method = payload?.method === 'GET' ? 'GET' : 'POST';
      const headers =
        payload?.headers && typeof payload.headers === 'object' ? { ...payload.headers } : {};
      const rawTimeout = Number(payload?.timeoutMs);
      const timeoutMs =
        Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.max(1500, rawTimeout) : 0;
      let body = undefined;
      if (method === 'POST') {
        if (typeof payload?.bodyBase64 === 'string' && payload.bodyBase64.length > 0) {
          body = Buffer.from(payload.bodyBase64, 'base64');
        } else if (typeof payload?.body === 'string') {
          body = payload.body;
        }
      }

      const {
        res,
        status,
        statusText,
        headers: resHeaders,
        cleanup,
      } = await nativeUnlimitedRequest(rawUrl, { method, headers, body, timeoutMs });
      let buf;
      try {
        buf = await readNodeResponseBuffer(res);
      } finally {
        cleanup();
      }

      const contentType = String(resHeaders['content-type'] || '');
      const ok = status >= 200 && status < 300;
      if (payload?.responseType === 'base64') {
        return { ok, status, statusText, base64: buf.toString('base64'), contentType };
      }

      return { ok, status, statusText, text: buf.toString('utf8'), contentType };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        statusText: 'NetworkError',
        error: err instanceof Error ? err.message : 'Error de red al contactar la IA.',
      };
    }
  });

  ipcMain.handle('ai:discoverLocal', (_event, customBaseUrl) =>
    discoverLocalProviders(customBaseUrl),
  );

  ipcMain.handle('stt:warmup', async () => {
    const pythonExe = sttWorker.findSttPythonExe();
    if (!pythonExe) return { ok: false, available: false };
    void sttWorker.ensureSttWorker();
    return { ok: true, available: true };
  });

  ipcMain.handle('stt:transcribe', async (_event, payload) => {
    const audioBase64 = typeof payload?.audioBase64 === 'string' ? payload.audioBase64.trim() : '';
    const mimeType = typeof payload?.mimeType === 'string' ? payload.mimeType : 'audio/wav';
    const hintLang = typeof payload?.hintLang === 'string' ? payload.hintLang : 'mixed';
    const deckWordsJa = Array.isArray(payload?.deckWordsJa)
      ? payload.deckWordsJa.slice(0, 40)
      : undefined;
    if (!audioBase64) {
      return { ok: true, text: '', ignored: true, reason: 'empty_audio' };
    }
    return sttWorker.sendSttWorkerRequest(
      {
        audio_b64: audioBase64,
        mime_type: mimeType,
        hint_lang: hintLang,
        deck_words_ja: deckWordsJa,
      },
      25000,
    );
  });

  ipcMain.handle('stt:setConfig', async (_event, payload) => {
    const quality =
      typeof payload?.quality === 'string' && VALID_STT_QUALITIES.has(payload.quality)
        ? payload.quality
        : undefined;
    const hintLang =
      payload?.hintLang === 'jp_only' ||
      payload?.hintLang === 'mixed' ||
      payload?.hintLang === 'es_only'
        ? payload.hintLang
        : undefined;
    const deckWordsJa = Array.isArray(payload?.deckWordsJa)
      ? payload.deckWordsJa
          .map((w) => String(w || '').trim())
          .filter(Boolean)
          .slice(0, 40)
      : undefined;
    const res = await sttWorker.sendSttWorkerRequest(
      { cmd: 'set_config', quality, hint_lang: hintLang, deck_words_ja: deckWordsJa },
      600000,
    );
    if (res && typeof res === 'object') {
      return {
        ...res,
        ...(res.resolved_quality ? { resolvedQuality: res.resolved_quality } : {}),
        ...(res.auto_summary ? { autoSummary: res.auto_summary } : {}),
        ...(res.fallback_note ? { fallbackNote: res.fallback_note } : {}),
      };
    }
    return res;
  });

  ipcMain.handle('stt:setScreenContext', async (_event, payload) => {
    if (!sttWorker.isWorkerReady()) {
      return { ok: true };
    }
    const reqObj = { cmd: 'set_screen_context' };
    if (Array.isArray(payload?.contextWords)) {
      reqObj.context_words = payload.contextWords
        .map((w) => String(w || '').trim())
        .filter((w) => w && w.length <= 20)
        .slice(0, 25);
    }
    if (Array.isArray(payload?.recentLines)) {
      reqObj.recent_lines = payload.recentLines
        .map((l) =>
          String(l || '')
            .trim()
            .replace(/\n/g, ' ')
            .slice(0, 60),
        )
        .filter(Boolean)
        .slice(-3);
    }
    return sttWorker.sendSttWorkerRequest(reqObj, 4000);
  });

  ipcMain.handle('screen:listSources', async () => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      return sources.map((s) => ({ id: s.id, name: s.name || 'Pantalla' }));
    } catch {
      return [];
    }
  });

  ipcMain.handle('screen:selectSource', (_event, sourceId) => {
    setPreferredScreenSourceId(
      typeof sourceId === 'string' && sourceId.trim() ? sourceId.trim() : null,
    );
    return true;
  });

  ipcMain.handle('subtitleOverlay:setVisible', (_event, visible) =>
    subtitleOverlay.setVisible(visible),
  );
  ipcMain.on('subtitleOverlay:update', (_event, payload) => subtitleOverlay.update(payload));
  ipcMain.on('overlay:setShape', (_event, rawRects) => subtitleOverlay.setShape(rawRects));
  ipcMain.on('overlay:setInteractive', (_event, interactive) =>
    subtitleOverlay.setInteractive(interactive),
  );
  ipcMain.on('overlay:moveBy', (_event, delta) => subtitleOverlay.moveBy(delta));
  ipcMain.on('overlay:action', (_event, action) => subtitleOverlay.handleAction(action));

  ipcMain.handle('stt:canSilentLoopback', () => {
    if (process.platform === 'win32') return true;
    if (process.platform === 'darwin') {
      try {
        return systemPreferences.getMediaAccessStatus('screen') === 'granted';
      } catch {
        return false;
      }
    }
    return false;
  });

  ipcMain.handle('stt:streamChunk', async (_event, payload) => {
    const pcm16Base64 = typeof payload?.pcm16Base64 === 'string' ? payload.pcm16Base64.trim() : '';
    const hintLang = typeof payload?.hintLang === 'string' ? payload.hintLang : 'mixed';
    const finalize = Boolean(payload?.finalize);
    const channel = normalizeSttChannel(payload?.channel);
    if (!pcm16Base64 && !finalize) {
      return { ok: true, state: 'idle', word_detected: false };
    }
    if (channel === 'sys_ref' && !sttWorker.isWorkerReady()) {
      return { ok: true, state: 'idle', word_detected: false };
    }
    return sttWorker.sendSttWorkerRequest(
      { cmd: 'stream_chunk', pcm16_b64: pcm16Base64, hint_lang: hintLang, finalize, channel },
      channel === 'sys_ref' ? 2500 : 25000,
    );
  });

  ipcMain.handle('stt:streamReset', async (_event, payload) => {
    const channel = normalizeSttChannel(payload?.channel);
    if (!sttWorker.isWorkerReady()) {
      return { ok: true, state: 'idle', word_detected: false };
    }
    return sttWorker.sendSttWorkerRequest({ cmd: 'stream_reset', channel }, 3000);
  });

  ipcMain.handle('dict:lookupJaBatch', async (_event, rawWords) => {
    const entries = await lookupJapaneseWordsBatch(rawWords);
    return { ok: true, entries };
  });

  ipcMain.handle('web:search', async (_event, rawQuery, opts) => {
    try {
      const results = await performWebSearch(rawQuery, opts?.maxResults);
      return { ok: true, results };
    } catch (err) {
      return {
        ok: false,
        results: [],
        error: err instanceof Error ? err.message : 'web_search_error',
      };
    }
  });

  ipcMain.handle('web:readPages', async (_event, rawUrls, rawQuery) => {
    const pages = await readReadablePages(rawUrls, rawQuery);
    return { ok: true, pages };
  });

  ipcMain.handle('ai:streamStart', async (event, payload) => {
    const rawUrl = String(payload?.url || '').trim();
    if (!isAllowedAiUrl(rawUrl)) {
      return {
        ok: false,
        status: 0,
        error: 'URL no permitida. Usa HTTPS o un servidor local (127.0.0.1 / localhost).',
      };
    }

    const streamId = `s_${Date.now().toString(36)}_${nextAiStreamSeq++}`;
    const controller = new AbortController();
    const rawTimeout = Number(payload?.timeoutMs);
    const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.max(5000, rawTimeout) : 0;
    const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
    activeAiStreams.set(streamId, { controller, timer });

    const sender = event.sender;
    const sendEvt = (evt) => {
      try {
        if (!sender.isDestroyed()) {
          sender.send('ai:streamEvent', { streamId, ...evt });
        }
      } catch {
        // Renderer cerrado
      }
    };

    try {
      const method = payload?.method === 'GET' ? 'GET' : 'POST';
      const headers =
        payload?.headers && typeof payload.headers === 'object' ? { ...payload.headers } : {};
      const body = method === 'POST' && typeof payload?.body === 'string' ? payload.body : undefined;

      const { res, status, statusText, cleanup } = await nativeUnlimitedRequest(rawUrl, {
        method,
        headers,
        body,
        signal: controller.signal,
        timeoutMs,
      });

      if (status < 200 || status >= 300) {
        let errBuf = Buffer.alloc(0);
        try {
          errBuf = await readNodeResponseBuffer(res);
        } catch {
          // Ignorar
        } finally {
          cleanup();
        }
        if (timer) clearTimeout(timer);
        activeAiStreams.delete(streamId);
        return { ok: false, status, statusText, text: errBuf.toString('utf8') };
      }

      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (chunk) sendEvt({ type: 'chunk', text: chunk });
      });
      res.on('end', () => {
        cleanup();
        if (timer) clearTimeout(timer);
        activeAiStreams.delete(streamId);
        sendEvt({ type: 'end' });
      });
      res.on('error', (err) => {
        cleanup();
        if (timer) clearTimeout(timer);
        activeAiStreams.delete(streamId);
        if (controller.signal.aborted || (err && err.name === 'AbortError')) {
          sendEvt({ type: 'end' });
        } else {
          sendEvt({
            type: 'error',
            error: err instanceof Error ? err.message : 'Error leyendo respuesta en streaming.',
          });
        }
      });

      return { ok: true, streamId, status };
    } catch (err) {
      if (timer) clearTimeout(timer);
      activeAiStreams.delete(streamId);
      return {
        ok: false,
        status: 0,
        statusText: 'NetworkError',
        error: err instanceof Error ? err.message : 'Error de red al iniciar streaming.',
      };
    }
  });

  ipcMain.handle('ai:streamAbort', (_event, streamId) => {
    const entry = activeAiStreams.get(String(streamId || ''));
    if (!entry) return false;
    if (entry.timer) clearTimeout(entry.timer);
    activeAiStreams.delete(String(streamId || ''));
    try {
      entry.controller.abort();
    } catch {
      // Ignorar
    }
    return true;
  });

  ipcMain.handle('tts:speak', async (_event, payload) => {
    const res = await fetchGoogleTts(payload?.text, payload?.lang);
    return res.ok ? { ok: true, dataUrl: res.dataUrl } : { ok: false };
  });

  ipcMain.handle('tts:ja', async (_event, rawText) => {
    const res = await fetchGoogleTts(rawText, 'ja');
    return res.ok ? { ok: true, dataUrl: res.dataUrl } : { ok: false };
  });

  ipcMain.handle('app:openExternal', async (_event, rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl || ''));
      if (parsed.protocol !== 'https:') return false;
      await shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:quit', () => {
    app.quit();
  });
}

module.exports = {
  registerIpcHandlers,
  encryptSensitiveSave,
  decryptSensitiveSave,
};
