const fs = require('fs');
const path = require('path');
const { parseApkgBuffer, MAX_APKG_ARCHIVE_BYTES } = require('./apkgParser.cjs');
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

const MAX_SAVE_WRITE_BYTES = 30 * 1024 * 1024;
const MAX_TEXT_DECK_FILE_BYTES = 25 * 1024 * 1024;
const MAX_STT_AUDIO_B64_CHARS = 25 * 1024 * 1024;
const MAX_STT_STREAM_B64_CHARS = 4 * 1024 * 1024;

const FORBIDDEN_OUTBOUND_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'te',
]);

function sanitizeOutboundHeaders(rawHeaders) {
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) {
    return {};
  }
  const clean = {};
  for (const [rawKey, rawVal] of Object.entries(rawHeaders)) {
    if (typeof rawKey !== 'string' || typeof rawVal !== 'string') continue;
    const key = rawKey.trim();
    if (!key || /[\r\n\0:]/.test(key)) continue;
    if (FORBIDDEN_OUTBOUND_HEADERS.has(key.toLowerCase())) continue;
    if (/[\r\n\0]/.test(rawVal)) continue;
    clean[key] = rawVal;
  }
  return clean;
}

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

const STT_MODEL_MARKER_RE = /(?:^model\.bin$|^config\.json$|\.safetensors$|\.onnx$|\.npz$|\.pt$|\.gguf$)/i;

function readModelArchitectureFromConfig(dirPath) {
  const cfgPath = path.join(dirPath, 'config.json');
  try {
    if (!fs.existsSync(cfgPath)) return undefined;
    const st = fs.statSync(cfgPath);
    if (!st.isFile() || st.size > 65536) return undefined;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return undefined;
    if (typeof parsed.model_type === 'string' && parsed.model_type.trim()) {
      return parsed.model_type.trim();
    }
    if (Array.isArray(parsed.architectures) && typeof parsed.architectures[0] === 'string') {
      return parsed.architectures[0].trim();
    }
  } catch {
    // Ignorar config.json ilegible o inválido
  }
  return undefined;
}

function detectFormatFromFlags(flags) {
  if (flags.hasGgml) return 'ggml';
  if (flags.hasCt2) return 'ct2';
  if (flags.hasOnnx) return 'onnx';
  if (flags.hasMlx || flags.hasSafetensors) return flags.hasMlx ? 'mlx' : 'transformers';
  if (flags.hasPytorch) return 'transformers';
  return 'unknown';
}

function inspectSttModelTarget(rawPath) {
  const clean = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!clean || clean.length > 500) {
    return {
      exists: false,
      isDirectory: false,
      path: clean,
      name: '',
      sizeBytes: 0,
      hasModelFiles: false,
      format: 'unknown',
    };
  }
  const resolved = path.resolve(clean);
  try {
    if (!fs.existsSync(resolved)) {
      return {
        exists: false,
        isDirectory: false,
        path: clean,
        name: path.basename(clean),
        sizeBytes: 0,
        hasModelFiles: false,
        format: 'unknown',
      };
    }
    const st = fs.statSync(resolved);
    const flags = {
      hasCt2: false,
      hasOnnx: false,
      hasMlx: false,
      hasSafetensors: false,
      hasPytorch: false,
      hasGgml: false,
    };
    const markFile = (name) => {
      const low = name.toLowerCase();
      if (low === 'model.bin') flags.hasCt2 = true;
      else if (low.endsWith('.onnx')) flags.hasOnnx = true;
      else if (low.endsWith('.npz')) flags.hasMlx = true;
      else if (low.endsWith('.safetensors')) flags.hasSafetensors = true;
      else if (low === 'pytorch_model.bin' || low.endsWith('.pt')) flags.hasPytorch = true;
      else if (low.endsWith('.gguf') || (low.startsWith('ggml') && low.endsWith('.bin'))) {
        flags.hasGgml = true;
      }
    };
    if (!st.isDirectory()) {
      const base = path.basename(resolved);
      markFile(base);
      const format = detectFormatFromFlags(flags);
      return {
        exists: true,
        isDirectory: false,
        path: resolved,
        name: base,
        sizeBytes: st.size,
        hasModelFiles: STT_MODEL_MARKER_RE.test(base) || format !== 'unknown',
        format,
      };
    }
    let totalBytes = 0;
    let entriesSeen = 0;
    let hasModelFiles = false;
    const maxEntries = 250;
    const walk = (dir, depth) => {
      if (depth > 3 || entriesSeen >= maxEntries) return;
      let items;
      try {
        items = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const item of items) {
        if (entriesSeen >= maxEntries) break;
        entriesSeen += 1;
        const full = path.join(dir, item.name);
        if (item.isDirectory()) {
          walk(full, depth + 1);
        } else if (item.isFile()) {
          if (STT_MODEL_MARKER_RE.test(item.name)) hasModelFiles = true;
          markFile(item.name);
          try {
            totalBytes += fs.statSync(full).size;
          } catch {
            // Ignorar archivos ilegibles
          }
        }
      }
    };
    walk(resolved, 0);
    const architecture = readModelArchitectureFromConfig(resolved);
    if (
      flags.hasSafetensors &&
      !flags.hasPytorch &&
      resolved.toLowerCase().includes('mlx')
    ) {
      flags.hasMlx = true;
    }
    const format = detectFormatFromFlags(flags);
    return {
      exists: true,
      isDirectory: true,
      path: resolved,
      name: path.basename(resolved),
      sizeBytes: totalBytes,
      hasModelFiles: hasModelFiles || format !== 'unknown',
      format,
      ...(architecture ? { architecture } : {}),
    };
  } catch {
    return {
      exists: false,
      isDirectory: false,
      path: clean,
      name: path.basename(clean),
      sizeBytes: 0,
      hasModelFiles: false,
      format: 'unknown',
    };
  }
}

function encryptSensitiveSave(key, data, safeStorage) {
  if (key !== 'ai_config' || !data || typeof data !== 'object') return data;
  const copy = { ...data };
  const canEncrypt = Boolean(
    safeStorage &&
      typeof safeStorage.isEncryptionAvailable === 'function' &&
      safeStorage.isEncryptionAvailable(),
  );

  if (typeof copy.apiKey === 'string' && copy.apiKey.trim()) {
    try {
      if (canEncrypt) {
        copy.apiKeyEncrypted = safeStorage.encryptString(copy.apiKey).toString('base64');
        copy.apiKey = '';
      }
    } catch (err) {
      console.warn('safeStorage encrypt fallback:', err?.message || err);
    }
  } else if (!copy.apiKeyEncrypted) {
    delete copy.apiKeyEncrypted;
  }

  if (copy.apiKeysByProvider && typeof copy.apiKeysByProvider === 'object') {
    const cleanMap = {};
    for (const [providerId, rawVal] of Object.entries(copy.apiKeysByProvider)) {
      if (typeof rawVal === 'string' && rawVal.trim()) {
        cleanMap[providerId] = rawVal.trim();
      }
    }
    if (Object.keys(cleanMap).length > 0) {
      try {
        if (canEncrypt) {
          copy.apiKeysEncrypted = safeStorage
            .encryptString(JSON.stringify(cleanMap))
            .toString('base64');
          copy.apiKeysByProvider = {};
        } else {
          copy.apiKeysByProvider = cleanMap;
        }
      } catch (err) {
        console.warn('safeStorage map encrypt fallback:', err?.message || err);
        copy.apiKeysByProvider = cleanMap;
      }
    } else if (!copy.apiKeysEncrypted) {
      copy.apiKeysByProvider = {};
      delete copy.apiKeysEncrypted;
    }
  }

  if (Array.isArray(copy.customProviders)) {
    const customKeys = {};
    const sanitizedCustom = copy.customProviders.map((entry) => {
      if (!entry || typeof entry !== 'object') return entry;
      const entryCopy = { ...entry };
      if (typeof entryCopy.id === 'string' && entryCopy.id && typeof entryCopy.apiKey === 'string' && entryCopy.apiKey.trim()) {
        if (canEncrypt) {
          customKeys[entryCopy.id] = entryCopy.apiKey.trim();
          entryCopy.apiKey = '';
        }
      }
      return entryCopy;
    });
    copy.customProviders = sanitizedCustom;
    if (Object.keys(customKeys).length > 0 && canEncrypt) {
      try {
        copy.customProviderKeysEncrypted = safeStorage
          .encryptString(JSON.stringify(customKeys))
          .toString('base64');
      } catch (err) {
        console.warn('safeStorage custom encrypt fallback:', err?.message || err);
        copy.customProviders = data.customProviders;
      }
    } else if (Object.keys(customKeys).length === 0 && !copy.customProviderKeysEncrypted) {
      delete copy.customProviderKeysEncrypted;
    }
  }

  return copy;
}

function decryptSensitiveSave(key, data, safeStorage) {
  if (key !== 'ai_config' || !data || typeof data !== 'object') return data;
  const copy = { ...data };
  const canDecrypt = Boolean(
    safeStorage &&
      typeof safeStorage.isEncryptionAvailable === 'function' &&
      safeStorage.isEncryptionAvailable(),
  );

  if (typeof copy.apiKeyEncrypted === 'string' && copy.apiKeyEncrypted) {
    if (canDecrypt) {
      try {
        const buf = Buffer.from(copy.apiKeyEncrypted, 'base64');
        copy.apiKey = safeStorage.decryptString(buf);
        delete copy.apiKeyEncrypted;
      } catch (err) {
        // P0: preservar apiKeyEncrypted ante fallo temporal de Keychain/DPAPI
        console.warn('safeStorage decrypt fallback:', err?.message || err);
      }
    }
  }

  if (typeof copy.apiKeysEncrypted === 'string' && copy.apiKeysEncrypted) {
    if (canDecrypt) {
      try {
        const buf = Buffer.from(copy.apiKeysEncrypted, 'base64');
        const parsed = JSON.parse(safeStorage.decryptString(buf));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          copy.apiKeysByProvider = {
            ...parsed,
            ...(copy.apiKeysByProvider && typeof copy.apiKeysByProvider === 'object'
              ? copy.apiKeysByProvider
              : {}),
          };
          delete copy.apiKeysEncrypted;
        }
      } catch (err) {
        console.warn('safeStorage map decrypt fallback:', err?.message || err);
      }
    }
  }

  if (typeof copy.customProviderKeysEncrypted === 'string' && copy.customProviderKeysEncrypted) {
    if (canDecrypt) {
      try {
        const buf = Buffer.from(copy.customProviderKeysEncrypted, 'base64');
        const parsed = JSON.parse(safeStorage.decryptString(buf));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (Array.isArray(copy.customProviders)) {
            copy.customProviders = copy.customProviders.map((entry) => {
              if (!entry || typeof entry !== 'object') return entry;
              const id = typeof entry.id === 'string' ? entry.id : '';
              const decrypted = id && typeof parsed[id] === 'string' ? parsed[id] : '';
              return decrypted && !(typeof entry.apiKey === 'string' && entry.apiKey.trim())
                ? { ...entry, apiKey: decrypted }
                : entry;
            });
          }
          delete copy.customProviderKeysEncrypted;
        }
      } catch (err) {
        // P0: preservar customProviderKeysEncrypted ante fallo temporal de Keychain/DPAPI
        console.warn('safeStorage custom decrypt fallback:', err?.message || err);
      }
    }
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
      const serialized = JSON.stringify(payload, null, 2);
      if (Buffer.byteLength(serialized, 'utf8') > MAX_SAVE_WRITE_BYTES) {
        console.error('storage:write rejected: payload exceeds 30 MB limit');
        return false;
      }
      fs.writeFileSync(tmpPath, serialized, 'utf8');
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
    const st = fs.statSync(filePath);
    if (!st.isFile()) return null;
    if (ext === 'apkg') {
      if (st.size > MAX_APKG_ARCHIVE_BYTES) return null;
      const buf = fs.readFileSync(filePath);
      return {
        filePath,
        fileName,
        ext,
        base64: buf.toString('base64'),
      };
    }
    if (st.size > MAX_TEXT_DECK_FILE_BYTES) return null;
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
        const cleanPath = String(payload.filePath);
        if (path.extname(cleanPath).toLowerCase() !== '.apkg') {
          return { ok: false, error: 'Solo se permiten archivos con extensión .apkg.' };
        }
        const st = fs.statSync(cleanPath);
        if (!st.isFile() || st.size > MAX_APKG_ARCHIVE_BYTES) {
          return { ok: false, error: 'El archivo .apkg excede el tamaño máximo permitido (100 MB).' };
        }
        buffer = fs.readFileSync(cleanPath);
      } else if (typeof payload?.base64 === 'string' && payload.base64.length > 0) {
        const estBytes = Math.floor((payload.base64.length * 3) / 4);
        if (estBytes > MAX_APKG_ARCHIVE_BYTES) {
          return { ok: false, error: 'El archivo .apkg excede el tamaño máximo permitido (100 MB).' };
        }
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
      const headers = sanitizeOutboundHeaders(payload?.headers);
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
      } = await nativeUnlimitedRequest(rawUrl, {
        method,
        headers,
        body,
        timeoutMs,
        validateRedirectUrl: isAllowedAiUrl,
      });
      let buf;
      try {
        buf = await readNodeResponseBuffer(res, { maxBytes: 25 * 1024 * 1024 });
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
    if (audioBase64.length > MAX_STT_AUDIO_B64_CHARS) {
      return { ok: false, text: '', error: 'audio_too_large' };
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
    const customModelPath =
      typeof payload?.customModelPath === 'string'
        ? payload.customModelPath.trim().slice(0, 500)
        : undefined;
    const reqObj = { cmd: 'set_config', quality, hint_lang: hintLang, deck_words_ja: deckWordsJa };
    if (customModelPath !== undefined) {
      reqObj.custom_model_path = customModelPath;
    }
    const res = await sttWorker.sendSttWorkerRequest(reqObj, 600000);
    if (res && typeof res === 'object') {
      return {
        ...res,
        ...(res.resolved_quality ? { resolvedQuality: res.resolved_quality } : {}),
        ...(res.auto_summary ? { autoSummary: res.auto_summary } : {}),
        ...(res.fallback_note ? { fallbackNote: res.fallback_note } : {}),
        ...(res.custom_model_path !== undefined
          ? { customModelPath: res.custom_model_path }
          : {}),
        ...(res.custom_model_tier ? { customModelTier: res.custom_model_tier } : {}),
        ...(res.custom_model_label ? { customModelLabel: res.custom_model_label } : {}),
        ...(typeof res.custom_model_size_mb === 'number'
          ? { customModelSizeMb: res.custom_model_size_mb }
          : {}),
      };
    }
    return res;
  });

  ipcMain.handle('stt:pickModelDialog', async () => {
    const result = await dialog.showOpenDialog(windowManager.getMainWindow() || undefined, {
      title: 'Seleccionar carpeta de modelo de transcripción de voz (ASR / STT)',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { canceled: true };
    }
    return {
      canceled: false,
      ...inspectSttModelTarget(result.filePaths[0]),
    };
  });

  ipcMain.handle('stt:inspectModelPath', (_event, rawPath) => {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      return { exists: false, isDirectory: false, path: '', name: '', sizeBytes: 0, hasModelFiles: false };
    }
    return inspectSttModelTarget(rawPath);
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
    if (pcm16Base64.length > MAX_STT_STREAM_B64_CHARS) {
      return { ok: false, state: 'idle', word_detected: false, error: 'chunk_too_large' };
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

    const rawClientId =
      typeof payload?.streamId === 'string' ? payload.streamId.trim().slice(0, 64) : '';
    const streamId = rawClientId || `s_${Date.now().toString(36)}_${nextAiStreamSeq++}`;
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
      const headers = sanitizeOutboundHeaders(payload?.headers);
      const body = method === 'POST' && typeof payload?.body === 'string' ? payload.body : undefined;

      const { res, status, statusText, cleanup } = await nativeUnlimitedRequest(rawUrl, {
        method,
        headers,
        body,
        signal: controller.signal,
        timeoutMs,
        validateRedirectUrl: isAllowedAiUrl,
      });

      if (status < 200 || status >= 300) {
        let errBuf = Buffer.alloc(0);
        try {
          errBuf = await readNodeResponseBuffer(res, {
            maxBytes: 1024 * 1024,
            truncateOnLimit: true,
          });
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
      res.pause();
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

      setImmediate(() => {
        if (!controller.signal.aborted) {
          res.resume();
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
  inspectSttModelTarget,
  sanitizeOutboundHeaders,
};
