const { app, BrowserWindow, Menu, desktopCapturer, dialog, ipcMain, powerSaveBlocker, screen, session, shell, systemPreferences } = require('electron');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');

/**
 * Petición HTTP/HTTPS nativa con Node (evita el límite oculto de 300s de undici/fetch)
 * para que las respuestas largas o audios puedan tardar horas o días sin timeout cuando timeoutMs <= 0.
 */
function nativeUnlimitedRequest(
  rawUrl,
  { method = 'GET', headers = {}, body = undefined, signal = undefined, timeoutMs = 0, maxRedirects = 5 } = {},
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
        // Desactivar timeout en el socket entrante también
        if (res.socket && timeoutMs <= 0) {
          res.socket.setTimeout(0);
        }
        if (settled) return;
        settled = true;
        resolve({ req, res, status, statusText: res.statusMessage || '', headers: res.headers, cleanup });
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

let mainWindow = null;
let powerSaveId = null;
let currentWindowFrame = true;
let currentDisplayMode = 'fullscreen';
let isBorderlessFloating = false;
let preferredScreenSourceId = null;
let subtitleOverlayWindow = null;
let lastSubtitleOverlayPayload = null;
let subtitleOverlayBounds = null;
let subtitleOverlayShape = null;
let subtitleOverlayPendingShow = false;
let sqlJsModulePromise = null;

function getSavesDir() {
  const savesDir = path.join(app.getPath('userData'), 'saves');
  if (!fs.existsSync(savesDir)) {
    fs.mkdirSync(savesDir, { recursive: true });
  }
  return savesDir;
}

function sanitizeSaveKey(key) {
  if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
    throw new Error('Invalid save key');
  }
  return `${key}.json`;
}

function parseResolution(resStr) {
  if (typeof resStr === 'string') {
    const match = resStr.match(/^(\d+)x(\d+)$/);
    if (match) {
      return {
        width: Math.max(960, Number(match[1])),
        height: Math.max(540, Number(match[2])),
      };
    }
  }
  return { width: 1280, height: 720 };
}

const ASPECT_RATIO_MAP = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '5:4': 5 / 4,
  '16:10': 16 / 10,
};

function computeAspectSize(baseW, baseH, smallInterface, workArea) {
  const ratio = ASPECT_RATIO_MAP[smallInterface];
  const maxW = Math.max(640, (workArea?.width || 1280) - 32);
  const maxH = Math.max(480, (workArea?.height || 720) - 48);

  if (!ratio) {
    return {
      width: Math.max(640, Math.min(baseW || 1280, maxW)),
      height: Math.max(480, Math.min(baseH || 720, maxH)),
    };
  }

  let h = Math.min(baseH || 720, maxH);
  let w = Math.round(h * ratio);
  if (w > maxW) {
    w = maxW;
    h = Math.round(w / ratio);
  }
  return {
    width: Math.max(640, w),
    height: Math.max(480, h),
  };
}

function resolveWindowSpec(cfg, display) {
  const bounds = display?.bounds || { x: 0, y: 0, width: 1920, height: 1080 };
  const workArea = display?.workArea || bounds;
  const baseW = Math.max(640, Number(cfg?.width) || 1280);
  const baseH = Math.max(480, Number(cfg?.height) || 720);
  const smallInterface = cfg?.smallInterface || 'none';
  const smallBehavior = cfg?.smallInterfaceBehavior || 'keep_display';

  let effectiveMode =
    cfg?.displayMode === 'borderless' || cfg?.displayMode === 'windowed' || cfg?.displayMode === 'fullscreen'
      ? cfg.displayMode
      : 'fullscreen';
  let floating = false;
  let aspectFitted = false;

  if (smallInterface !== 'none') {
    if (smallBehavior === 'borderless_fit') {
      effectiveMode = 'borderless';
      floating = true;
      aspectFitted = true;
    } else if (smallBehavior === 'switch_windowed') {
      effectiveMode = 'windowed';
      floating = false;
      aspectFitted = true;
    }
  }

  // Always frameless so the jarring white OS title bar never appears in any mode.
  const frame = false;

  if (effectiveMode === 'fullscreen') {
    return {
      mode: 'fullscreen',
      frame,
      fullscreen: true,
      bounds: null,
      width: baseW,
      height: baseH,
      floating: false,
    };
  }

  if (effectiveMode === 'borderless') {
    if (!floating) {
      return {
        mode: 'borderless',
        frame,
        fullscreen: false,
        bounds: {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        },
        width: bounds.width,
        height: bounds.height,
        floating: false,
      };
    }

    const sz = computeAspectSize(baseW, baseH, smallInterface, workArea);
    const x = Math.round(workArea.x + (workArea.width - sz.width) * 0.5);
    const y = Math.round(workArea.y + (workArea.height - sz.height) * 0.5);
    return {
      mode: 'borderless',
      frame,
      fullscreen: false,
      bounds: { x, y, width: sz.width, height: sz.height },
      width: sz.width,
      height: sz.height,
      floating: true,
    };
  }

  const sz = aspectFitted
    ? computeAspectSize(baseW, baseH, smallInterface, workArea)
    : {
        width: Math.max(640, Math.min(baseW, workArea.width)),
        height: Math.max(480, Math.min(baseH, workArea.height)),
      };

  return {
    mode: 'windowed',
    frame,
    fullscreen: false,
    bounds: null,
    width: sz.width,
    height: sz.height,
    floating: false,
  };
}

function getInitialWindowConfig() {
  try {
    const filePath = path.join(getSavesDir(), 'options.json');
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const res = parseResolution(parsed?.resolution);
      let displayMode = 'fullscreen';
      if (
        parsed?.displayMode === 'fullscreen' ||
        parsed?.displayMode === 'borderless' ||
        parsed?.displayMode === 'windowed'
      ) {
        displayMode = parsed.displayMode;
      } else if (parsed && typeof parsed.windowedMode === 'boolean') {
        displayMode = parsed.windowedMode ? 'windowed' : 'fullscreen';
      }
      return {
        displayMode,
        width: res.width,
        height: res.height,
        smallInterface: parsed?.smallInterface || 'none',
        smallInterfaceBehavior: parsed?.smallInterfaceBehavior || 'keep_display',
        preventSleep: Boolean(parsed?.preventSleep),
      };
    }
  } catch (err) {
    console.error('getInitialWindowConfig error:', err);
  }
  return {
    displayMode: 'fullscreen',
    width: 1280,
    height: 720,
    smallInterface: 'none',
    smallInterfaceBehavior: 'keep_display',
    preventSleep: false,
  };
}

function setPreventSleepState(enabled) {
  if (enabled) {
    if (powerSaveId === null || !powerSaveBlocker.isStarted(powerSaveId)) {
      powerSaveId = powerSaveBlocker.start('prevent-display-sleep');
    }
    return true;
  }
  if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
    powerSaveBlocker.stop(powerSaveId);
  }
  powerSaveId = null;
  return false;
}

function loadWindowContent(win, reopenAnchor) {
  const hashVal = reopenAnchor ? `reopen=${encodeURIComponent(reopenAnchor)}` : '';
  if (process.env.SUMIKOTO_DEV === '1') {
    const devUrl = hashVal ? `http://localhost:5173/#${hashVal}` : 'http://localhost:5173';
    return win.loadURL(devUrl);
  }
  return win.loadFile(
    path.join(__dirname, '..', 'dist', 'index.html'),
    hashVal ? { hash: hashVal } : undefined,
  );
}

function createBrowserWinFromSpec(spec) {
  const iconFile = process.platform === 'win32' ? 'sumikoto.ico' : 'sumikoto_icon.png';
  const iconPath = path.join(__dirname, '..', 'dist', 'assets', iconFile);
  const fallbackIconPath = path.join(__dirname, '..', 'public', 'assets', iconFile);
  const resolvedIcon = fs.existsSync(iconPath)
    ? iconPath
    : fs.existsSync(fallbackIconPath)
      ? fallbackIconPath
      : undefined;
  const opts = {
    width: spec.width,
    height: spec.height,
    minWidth: 640,
    minHeight: 480,
    useContentSize: spec.frame,
    frame: spec.frame,
    fullscreen: spec.fullscreen,
    resizable: spec.mode === 'windowed' || spec.floating,
    movable: spec.mode === 'windowed' || spec.floating,
    show: false,
    backgroundColor: '#23160d',
    autoHideMenuBar: true,
    icon: resolvedIcon,
    title: 'SUMIKOTO',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  };
  if (spec.bounds) {
    opts.x = spec.bounds.x;
    opts.y = spec.bounds.y;
  }

  const win = new BrowserWindow(opts);
  if (process.platform !== 'darwin') {
    win.removeMenu();
    win.setMenuBarVisibility(false);
  }
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
      closeSubtitleOverlay();
    }
  });
  return win;
}

function getOverlayTargetDisplay() {
  const displays = screen.getAllDisplays();
  if (preferredScreenSourceId && displays.length > 1) {
    const match = preferredScreenSourceId.match(/^screen:(\d+):/);
    if (match) {
      const targetId = match[1];
      const found = displays.find((d) => String(d.id) === targetId);
      if (found) return found;
    }
  }
  return mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
}

function sanitizeOverlayShapeRects(win, rawRects) {
  if (!win || win.isDestroyed() || !Array.isArray(rawRects)) return null;
  const [winW, winH] = win.getSize();
  const minY = 48; // Excluye físicamente la franja superior donde DWM puede dibujar una barra fantasma
  const clean = [];
  for (const r of rawRects.slice(0, 4)) {
    if (!r || typeof r !== 'object') continue;
    let x = Math.round(Number(r.x) || 0);
    let y = Math.round(Number(r.y) || 0);
    let w = Math.round(Number(r.width) || 0);
    let h = Math.round(Number(r.height) || 0);
    if (w <= 0 || h <= 0) continue;
    if (x < 0) {
      w += x;
      x = 0;
    }
    if (y < minY) {
      h -= minY - y;
      y = minY;
    }
    if (x + w > winW) w = winW - x;
    if (y + h > winH) h = winH - y;
    if (w > 0 && h > 0) {
      clean.push({ x, y, width: w, height: h });
    }
  }
  return clean.length > 0 ? clean : null;
}

function applySubtitleOverlayShape(win, rects) {
  if (!win || win.isDestroyed()) return;
  if (process.platform !== 'win32' && process.platform !== 'linux') return;
  if (!rects || rects.length === 0 || typeof win.setShape !== 'function') return;
  try {
    win.setShape(rects);
  } catch {
    // Ignorar si la plataforma rechaza temporalmente la región
  }
}

function closeSubtitleOverlay() {
  if (subtitleOverlayWindow && !subtitleOverlayWindow.isDestroyed()) {
    try {
      subtitleOverlayWindow.close();
    } catch {
      // Ignorar
    }
  }
  subtitleOverlayWindow = null;
  subtitleOverlayShape = null;
  subtitleOverlayPendingShow = false;
}

function ensureSubtitleOverlayWindow() {
  if (subtitleOverlayWindow && !subtitleOverlayWindow.isDestroyed()) {
    return subtitleOverlayWindow;
  }
  const display = getOverlayTargetDisplay();
  const workArea = display?.workArea || { x: 0, y: 0, width: 1280, height: 720 };
  const overlayW = Math.min(1360, Math.max(640, workArea.width - 24));
  const overlayH = Math.min(380, Math.max(260, Math.round(workArea.height * 0.52)));
  const x =
    subtitleOverlayBounds && Number.isFinite(subtitleOverlayBounds.x)
      ? subtitleOverlayBounds.x
      : Math.round(workArea.x + (workArea.width - overlayW) * 0.5);
  const y =
    subtitleOverlayBounds && Number.isFinite(subtitleOverlayBounds.y)
      ? subtitleOverlayBounds.y
      : Math.round(workArea.y + workArea.height - overlayH - 40);

  const win = new BrowserWindow({
    x,
    y,
    width: overlayW,
    height: overlayH,
    title: '',
    transparent: true,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    hasShadow: false,
    backgroundMaterial: 'none',
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'subtitle_preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  win.removeMenu();
  win.setAlwaysOnTop(true, 'screen-saver');

  if (process.platform === 'win32') {
    // En Windows recortamos físicamente la ventana (HRGN) excluyendo y=0..47 para que DWM
    // no pueda pintar jamás la barra fantasma y además tenga click-through nativo sin mutar WS_EX_LAYERED.
    subtitleOverlayShape = [
      {
        x: Math.max(0, Math.round((overlayW - 460) * 0.5)),
        y: Math.max(48, overlayH - 118),
        width: Math.min(460, overlayW),
        height: 110,
      },
    ];
    applySubtitleOverlayShape(win, subtitleOverlayShape);
  } else {
    if (process.platform === 'linux') {
      subtitleOverlayShape = [
        {
          x: Math.max(0, Math.round((overlayW - 460) * 0.5)),
          y: Math.max(48, overlayH - 118),
          width: Math.min(460, overlayW),
          height: 110,
        },
      ];
      applySubtitleOverlayShape(win, subtitleOverlayShape);
    } else {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    win.setIgnoreMouseEvents(true, { forward: true });
  }

  win.on('show', () => {
    applySubtitleOverlayShape(win, subtitleOverlayShape);
  });
  win.on('restore', () => {
    applySubtitleOverlayShape(win, subtitleOverlayShape);
  });

  win.webContents.on('did-finish-load', () => {
    if (lastSubtitleOverlayPayload && !win.isDestroyed()) {
      win.webContents.send('overlay:data', lastSubtitleOverlayPayload);
    }
    if (subtitleOverlayPendingShow && !win.isDestroyed()) {
      setTimeout(() => {
        if (subtitleOverlayPendingShow && !win.isDestroyed()) {
          subtitleOverlayPendingShow = false;
          applySubtitleOverlayShape(win, subtitleOverlayShape);
          win.showInactive();
          applySubtitleOverlayShape(win, subtitleOverlayShape);
        }
      }, 120);
    }
  });

  win.on('closed', () => {
    if (subtitleOverlayWindow === win) {
      subtitleOverlayWindow = null;
      subtitleOverlayShape = null;
      subtitleOverlayPendingShow = false;
    }
  });

  void win.loadFile(path.join(__dirname, 'subtitle_overlay.html'));
  subtitleOverlayWindow = win;
  return win;
}

function createWindow() {
  const cfg = getInitialWindowConfig();
  if (cfg.preventSleep) {
    setPreventSleepState(true);
  }

  const primary = screen.getPrimaryDisplay();
  const spec = resolveWindowSpec(cfg, primary);
  currentWindowFrame = spec.frame;
  currentDisplayMode = spec.mode;
  isBorderlessFloating = spec.floating;

  const win = createBrowserWinFromSpec(spec);
  mainWindow = win;
  loadWindowContent(win);
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
    }
  });
}

async function applyWindowDisplaySpec(payload) {
  const display = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  const spec = resolveWindowSpec(payload, display);

  if (!mainWindow || spec.frame !== currentWindowFrame) {
    const oldWin = mainWindow;
    const nextWin = createBrowserWinFromSpec(spec);

    currentWindowFrame = spec.frame;
    currentDisplayMode = spec.mode;
    isBorderlessFloating = spec.floating;

    await new Promise((resolve) => {
      let settled = false;
      const finishSwap = () => {
        if (settled) return;
        settled = true;
        mainWindow = nextWin;
        if (!nextWin.isDestroyed()) {
          nextWin.show();
          if (spec.bounds) {
            nextWin.setBounds(spec.bounds);
          }
        }
        if (oldWin && !oldWin.isDestroyed()) {
          oldWin.close();
        }
        resolve();
      };

      const fallbackTimer = setTimeout(finishSwap, 1500);
      nextWin.once('ready-to-show', () => {
        clearTimeout(fallbackTimer);
        finishSwap();
      });
      loadWindowContent(nextWin, payload?.reopenAnchor).catch(() => {
        clearTimeout(fallbackTimer);
        finishSwap();
      });
    });
  } else {
    if (spec.mode === 'fullscreen') {
      mainWindow.setFullScreen(true);
    } else if (spec.mode === 'borderless') {
      if (mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(false);
      }
      mainWindow.setResizable(spec.floating);
      mainWindow.setMovable(spec.floating);
      if (spec.bounds) {
        mainWindow.setBounds(spec.bounds);
      }
    } else {
      if (mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(false);
      }
      mainWindow.setResizable(true);
      mainWindow.setMovable(true);
      mainWindow.setContentSize(spec.width, spec.height);
      mainWindow.center();
    }

    currentWindowFrame = spec.frame;
    currentDisplayMode = spec.mode;
    isBorderlessFloating = spec.floating;
  }

  return {
    displayMode: currentDisplayMode,
    isBorderlessFloating,
    showCustomWindowBar: currentDisplayMode === 'windowed' || isBorderlessFloating,
  };
}

async function getSqlJs() {
  if (!sqlJsModulePromise) {
    const initSqlJs = require('sql.js');
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    sqlJsModulePromise = initSqlJs({
      locateFile: () => wasmPath,
    });
  }
  return sqlJsModulePromise;
}

async function parseApkgBuffer(buffer, fallbackName = 'Mazo importado') {
  const zip = await JSZip.loadAsync(buffer);
  const anki21Entry = zip.file('collection.anki21');
  const anki2Entry = zip.file('collection.anki2');
  const anki21bEntry = zip.file('collection.anki21b');

  if (!anki21Entry && !anki2Entry) {
    if (anki21bEntry) {
      throw new Error(
        'Este archivo .apkg usa el formato comprimido moderno de Anki (collection.anki21b). En Anki, vuelve a exportarlo activando "Compatibilidad con versiones anteriores" o expórtalo como texto (.txt / CSV).',
      );
    }
    throw new Error('El archivo .apkg no contiene una base de datos de Anki válida.');
  }

  const entry = anki21Entry || anki2Entry;
  const dbBytes = await entry.async('uint8array');
  const SQL = await getSqlJs();
  const db = new SQL.Database(dbBytes);

  try {
    const colRes = db.exec('SELECT models, decks FROM col LIMIT 1');
    if (!colRes || colRes.length === 0 || colRes[0].values.length === 0) {
      throw new Error('No se encontraron metadatos de modelos en la colección de Anki.');
    }

    const modelsRaw = JSON.parse(String(colRes[0].values[0][0] || '{}'));
    const decksRaw = JSON.parse(String(colRes[0].values[0][1] || '{}'));

    const deckNames = Object.values(decksRaw)
      .map((d) => (d && typeof d.name === 'string' ? d.name : ''))
      .filter((n) => n && n.toLowerCase() !== 'default');
    const deckName = deckNames[0] || fallbackName;

    const modelMetaMap = new Map();
    for (const [mid, m] of Object.entries(modelsRaw)) {
      if (!m || typeof m !== 'object') continue;
      const fields = Array.isArray(m.flds)
        ? m.flds.map((f, idx) => (f && typeof f.name === 'string' ? f.name : `Campo ${idx + 1}`))
        : [];
      modelMetaMap.set(String(mid), {
        id: String(mid),
        name: typeof m.name === 'string' ? m.name : `Modelo ${mid}`,
        fields,
        rows: [],
      });
    }

    const notesRes = db.exec('SELECT mid, flds, tags FROM notes');
    if (notesRes && notesRes.length > 0) {
      for (const row of notesRes[0].values) {
        const mid = String(row[0]);
        const fldsStr = String(row[1] ?? '');
        const tagsStr = String(row[2] ?? '').trim();
        const cols = fldsStr.split('\x1f');

        let modelObj = modelMetaMap.get(mid);
        if (!modelObj) {
          modelObj = {
            id: mid,
            name: `Modelo ${mid}`,
            fields: cols.map((_, idx) => `Campo ${idx + 1}`),
            rows: [],
          };
          modelMetaMap.set(mid, modelObj);
        }
        while (modelObj.fields.length < cols.length) {
          modelObj.fields.push(`Campo ${modelObj.fields.length + 1}`);
        }
        modelObj.rows.push(tagsStr ? [...cols, tagsStr] : cols);
      }
      for (const modelObj of modelMetaMap.values()) {
        if (modelObj.rows.some((r) => r.length > modelObj.fields.length)) {
          modelObj.fields.push('Etiquetas');
        }
      }
    }

    const models = Array.from(modelMetaMap.values()).filter((m) => m.rows.length > 0);
    if (models.length === 0) {
      if (anki21bEntry) {
        throw new Error(
          'Este archivo .apkg almacena sus notas en collection.anki21b (formato zstd de Anki moderno). En Anki, expórtalo con "Compatibilidad con versiones anteriores" o como .txt / CSV.',
        );
      }
      throw new Error('El archivo .apkg no contiene notas para importar.');
    }

    return { deckName, models };
  } finally {
    db.close();
  }
}

ipcMain.handle('storage:read', (_event, key) => {
  try {
    const filePath = path.join(getSavesDir(), sanitizeSaveKey(key));
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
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
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    console.error('storage:write error:', err);
    return false;
  }
});

ipcMain.handle('deck:openFileDialog', async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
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
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: 'Guardar archivo de mazo',
    defaultPath: defaultName,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (result.canceled || !result.filePath) return false;
  fs.writeFileSync(result.filePath, String(payload?.content || ''), 'utf8');
  return true;
});

ipcMain.handle('window:applyDisplay', (_event, payload) => {
  return applyWindowDisplaySpec(payload || {});
});

ipcMain.handle('window:getDisplay', () => {
  return {
    displayMode: currentDisplayMode,
    isBorderlessFloating,
    showCustomWindowBar: currentDisplayMode === 'windowed' || isBorderlessFloating,
  };
});

ipcMain.handle('window:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
    return true;
  }
  return false;
});

ipcMain.handle('window:toggleFullscreen', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { displayMode: currentDisplayMode, isBorderlessFloating, showCustomWindowBar: false };
  }
  const nextFs = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(nextFs);
  currentDisplayMode = nextFs ? 'fullscreen' : 'windowed';
  isBorderlessFloating = false;
  if (!nextFs) {
    mainWindow.setResizable(true);
    mainWindow.setMovable(true);
  }
  return {
    displayMode: currentDisplayMode,
    isBorderlessFloating,
    showCustomWindowBar: currentDisplayMode === 'windowed' || isBorderlessFloating,
  };
});

ipcMain.handle('window:setFullscreen', (_event, value) => {
  if (mainWindow) {
    mainWindow.setFullScreen(Boolean(value));
    currentDisplayMode = mainWindow.isFullScreen() ? 'fullscreen' : 'windowed';
    return mainWindow.isFullScreen();
  }
  return false;
});

ipcMain.handle('window:isFullscreen', () => {
  return mainWindow ? mainWindow.isFullScreen() : false;
});

ipcMain.handle('window:setResolution', (_event, width, height) => {
  if (mainWindow && !mainWindow.isFullScreen()) {
    const w = Math.max(640, Number(width) || 1280);
    const h = Math.max(480, Number(height) || 720);
    mainWindow.setContentSize(w, h);
    mainWindow.center();
    return true;
  }
  return false;
});

ipcMain.handle('power:setPreventSleep', (_event, enabled) => {
  return setPreventSleepState(Boolean(enabled));
});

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
    const isAllowed =
      rawUrl.startsWith('https://') ||
      rawUrl.startsWith('http://127.0.0.1') ||
      rawUrl.startsWith('http://localhost') ||
      rawUrl.startsWith('http://[::1]');
    if (!isAllowed) {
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
    const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.max(1500, rawTimeout) : 0;
    let body = undefined;
    if (method === 'POST') {
      if (typeof payload?.bodyBase64 === 'string' && payload.bodyBase64.length > 0) {
        body = Buffer.from(payload.bodyBase64, 'base64');
      } else if (typeof payload?.body === 'string') {
        body = payload.body;
      }
    }

    const { res, status, statusText, headers: resHeaders, cleanup } = await nativeUnlimitedRequest(
      rawUrl,
      { method, headers, body, timeoutMs },
    );
    let buf;
    try {
      buf = await readNodeResponseBuffer(res);
    } finally {
      cleanup();
    }

    const contentType = String(resHeaders['content-type'] || '');
    const ok = status >= 200 && status < 300;
    if (payload?.responseType === 'base64') {
      return {
        ok,
        status,
        statusText,
        base64: buf.toString('base64'),
        contentType,
      };
    }

    return {
      ok,
      status,
      statusText,
      text: buf.toString('utf8'),
      contentType,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusText: 'NetworkError',
      error: err instanceof Error ? err.message : 'Error de red al contactar la IA.',
    };
  }
});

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

ipcMain.handle('ai:discoverLocal', async (_event, customBaseUrl) => {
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
});

const activeAiStreams = new Map();
let nextAiStreamSeq = 1;
const ttsCache = new Map();

// ---- Worker local persistente de STT solo-palabras (faster-whisper tiny) ----
let sttPythonPathCache = undefined;
let sttWorkerProc = null;
let sttWorkerReady = false;
let sttWorkerBootPromise = null;
let sttStdoutBuffer = '';
let nextSttReqSeq = 1;
const sttPending = new Map();

function resolveSttWorkerScript() {
  const unpacked = path.join(__dirname, 'stt_worker.py').replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) {
    return unpacked;
  }
  const bundled = path.join(__dirname, 'stt_worker.py');
  try {
    const content = fs.readFileSync(bundled, 'utf8');
    const outPath = path.join(app.getPath('userData'), 'stt_worker.py');
    fs.writeFileSync(outPath, content, 'utf8');
    return outPath;
  } catch {
    return null;
  }
}

function testPythonHasFasterWhisper(exePath) {
  if (!exePath) return false;
  try {
    if (path.isAbsolute(exePath) && !fs.existsSync(exePath)) return false;
    execFileSync(exePath, ['-c', 'import faster_whisper, numpy'], {
      stdio: 'ignore',
      timeout: 6000,
      windowsHide: true,
    });
    return true;
  } catch {
    return false;
  }
}

function resolveBundledSttPaths() {
  const candidates = [];
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'stt_runtime'));
  }
  candidates.push(path.join(__dirname, '..', 'stt_runtime'));

  for (const base of candidates) {
    const pyExe =
      process.platform === 'win32'
        ? path.join(base, 'python', 'python.exe')
        : path.join(base, 'python', 'bin', 'python3');
    const modelsDir = path.join(base, 'models');
    if (fs.existsSync(pyExe)) {
      return {
        pythonExe: pyExe,
        modelsDir: fs.existsSync(modelsDir) ? modelsDir : null,
      };
    }
  }
  return { pythonExe: null, modelsDir: null };
}

function findSttPythonExe() {
  if (sttPythonPathCache !== undefined) return sttPythonPathCache;
  const appData = process.env.APPDATA || '';
  const home = os.homedir();
  const bundled = resolveBundledSttPaths();
  const candidates = [
    bundled.pythonExe || '',
    process.env.SUMIKOTO_STT_PYTHON || '',
    appData ? path.join(appData, 'sumikoto', 'stt_venv', 'Scripts', 'python.exe') : '',
    path.join(home, 'AppData', 'Local', 'Aura', 'runtime', '.venv', 'Scripts', 'python.exe'),
    path.join(home, 'Library', 'Application Support', 'sumikoto', 'stt_venv', 'bin', 'python3'),
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    'python',
    'python3',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (testPythonHasFasterWhisper(candidate)) {
      sttPythonPathCache = candidate;
      return candidate;
    }
  }
  sttPythonPathCache = null;
  return null;
}

function cleanupSttWorker(reason = 'worker_stopped') {
  sttWorkerReady = false;
  sttWorkerBootPromise = null;
  sttStdoutBuffer = '';
  if (sttWorkerProc) {
    try {
      sttWorkerProc.kill();
    } catch {
      // Ignorar
    }
    sttWorkerProc = null;
  }
  for (const [id, entry] of sttPending.entries()) {
    clearTimeout(entry.timer);
    entry.resolve({ ok: false, text: '', ignored: false, error: reason });
    sttPending.delete(id);
  }
}

function ensureSttWorker() {
  if (sttWorkerProc && sttWorkerReady) return Promise.resolve(true);
  if (sttWorkerBootPromise) return sttWorkerBootPromise;

  const pythonExe = findSttPythonExe();
  const scriptPath = resolveSttWorkerScript();
  if (!pythonExe || !scriptPath) {
    return Promise.resolve(false);
  }

  sttWorkerBootPromise = new Promise((resolve) => {
    let settled = false;
    const finishBoot = (ok) => {
      if (settled) return;
      settled = true;
      if (!ok) sttWorkerBootPromise = null;
      resolve(ok);
    };

    const bootTimer = setTimeout(() => {
      cleanupSttWorker('stt_boot_timeout');
      finishBoot(false);
    }, 25000);

    try {
      const bundled = resolveBundledSttPaths();
      const workerEnv = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
      if (bundled.modelsDir) {
        workerEnv.SUMIKOTO_WHISPER_MODELS_DIR = bundled.modelsDir;
      }
      const proc = spawn(pythonExe, ['-u', scriptPath], {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        env: workerEnv,
      });
      sttWorkerProc = proc;
      sttStdoutBuffer = '';

      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (chunk) => {
        sttStdoutBuffer += chunk;
        const lines = sttStdoutBuffer.split(/\r?\n/);
        sttStdoutBuffer = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.type === 'ready') {
            clearTimeout(bootTimer);
            sttWorkerReady = true;
            finishBoot(true);
            continue;
          }
          if (msg.type === 'boot_error') {
            clearTimeout(bootTimer);
            cleanupSttWorker(msg.error || 'stt_boot_error');
            finishBoot(false);
            continue;
          }
          if (msg.id && sttPending.has(msg.id)) {
            const pending = sttPending.get(msg.id);
            sttPending.delete(msg.id);
            clearTimeout(pending.timer);
            pending.resolve(msg);
          }
        }
      });

      proc.on('error', () => {
        clearTimeout(bootTimer);
        cleanupSttWorker('stt_spawn_error');
        finishBoot(false);
      });

      proc.on('exit', () => {
        clearTimeout(bootTimer);
        cleanupSttWorker('stt_worker_exited');
        finishBoot(false);
      });
    } catch {
      clearTimeout(bootTimer);
      cleanupSttWorker('stt_spawn_exception');
      finishBoot(false);
    }
  });

  return sttWorkerBootPromise;
}

ipcMain.handle('stt:warmup', async () => {
  const pythonExe = findSttPythonExe();
  if (!pythonExe) return { ok: false, available: false };
  // Arrancar en segundo plano sin bloquear el IPC
  void ensureSttWorker();
  return { ok: true, available: true };
});

async function sendSttWorkerRequest(reqObj, timeoutMs = 25000) {
  const ready = await ensureSttWorker();
  if (!ready || !sttWorkerProc || !sttWorkerProc.stdin) {
    return { ok: false, text: '', ignored: false, error: 'stt_unavailable' };
  }

  const id = `stt_${Date.now().toString(36)}_${nextSttReqSeq++}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (sttPending.has(id)) {
        sttPending.delete(id);
        resolve({ ok: false, text: '', ignored: false, error: 'stt_timeout' });
      }
    }, timeoutMs);

    sttPending.set(id, { resolve, timer });
    try {
      sttWorkerProc.stdin.write(
        `${JSON.stringify({ ...reqObj, id })}\n`,
        'utf8',
      );
    } catch (err) {
      sttPending.delete(id);
      clearTimeout(timer);
      resolve({
        ok: false,
        text: '',
        ignored: false,
        error: err instanceof Error ? err.message : 'stt_write_error',
      });
    }
  });
}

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
  return sendSttWorkerRequest(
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
    payload?.quality === 'fast' || payload?.quality === 'medium' || payload?.quality === 'deep'
      ? payload.quality
      : undefined;
  const hintLang =
    payload?.hintLang === 'jp_only' ||
    payload?.hintLang === 'mixed' ||
    payload?.hintLang === 'es_only'
      ? payload.hintLang
      : undefined;
  const deckWordsJa = Array.isArray(payload?.deckWordsJa)
    ? payload.deckWordsJa.map((w) => String(w || '').trim()).filter(Boolean).slice(0, 40)
    : undefined;
  return sendSttWorkerRequest(
    {
      cmd: 'set_config',
      quality,
      hint_lang: hintLang,
      deck_words_ja: deckWordsJa,
    },
    180000,
  );
});

ipcMain.handle('stt:setScreenContext', async (_event, payload) => {
  if (!sttWorkerProc || !sttWorkerReady || !sttWorkerProc.stdin) {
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
      .map((l) => String(l || '').trim().replace(/\n/g, ' ').slice(0, 60))
      .filter(Boolean)
      .slice(-3);
  }
  return sendSttWorkerRequest(reqObj, 4000);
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
  preferredScreenSourceId =
    typeof sourceId === 'string' && sourceId.trim() ? sourceId.trim() : null;
  return true;
});

ipcMain.handle('subtitleOverlay:setVisible', (_event, visible) => {
  if (visible) {
    const win = ensureSubtitleOverlayWindow();
    if (!win.isDestroyed()) {
      win.setAlwaysOnTop(true, 'screen-saver');
      if (process.platform === 'win32') {
        if (win.webContents.isLoadingMainFrame()) {
          subtitleOverlayPendingShow = true;
        } else {
          applySubtitleOverlayShape(win, subtitleOverlayShape);
          win.showInactive();
          applySubtitleOverlayShape(win, subtitleOverlayShape);
        }
      } else {
        win.setIgnoreMouseEvents(true, { forward: true });
        win.showInactive();
      }
      if (lastSubtitleOverlayPayload) {
        win.webContents.send('overlay:data', lastSubtitleOverlayPayload);
      }
    }
    return true;
  }
  closeSubtitleOverlay();
  return false;
});

ipcMain.on('subtitleOverlay:update', (_event, payload) => {
  lastSubtitleOverlayPayload = payload;
  if (subtitleOverlayWindow && !subtitleOverlayWindow.isDestroyed()) {
    subtitleOverlayWindow.webContents.send('overlay:data', payload);
  }
});

ipcMain.on('overlay:setShape', (_event, rawRects) => {
  if (!subtitleOverlayWindow || subtitleOverlayWindow.isDestroyed()) return;
  const clean = sanitizeOverlayShapeRects(subtitleOverlayWindow, rawRects);
  if (!clean) return;
  subtitleOverlayShape = clean;
  applySubtitleOverlayShape(subtitleOverlayWindow, clean);
  if (subtitleOverlayPendingShow && !subtitleOverlayWindow.isDestroyed()) {
    subtitleOverlayPendingShow = false;
    subtitleOverlayWindow.showInactive();
    applySubtitleOverlayShape(subtitleOverlayWindow, clean);
  }
});

ipcMain.on('overlay:setInteractive', (_event, interactive) => {
  if (!subtitleOverlayWindow || subtitleOverlayWindow.isDestroyed()) return;
  // En Windows el click-through nativo lo gestiona SetWindowRgn (overlay:setShape) sin tocar WS_EX_LAYERED.
  if (process.platform === 'win32') return;
  if (interactive) {
    subtitleOverlayWindow.setIgnoreMouseEvents(false);
  } else {
    subtitleOverlayWindow.setIgnoreMouseEvents(true, { forward: true });
  }
});

ipcMain.on('overlay:moveBy', (_event, delta) => {
  if (!subtitleOverlayWindow || subtitleOverlayWindow.isDestroyed()) return;
  const dx = Number(delta?.dx) || 0;
  const dy = Number(delta?.dy) || 0;
  if (dx === 0 && dy === 0) return;
  const b = subtitleOverlayWindow.getBounds();
  const display = screen.getDisplayMatching(b);
  const wa = display?.workArea || { x: 0, y: 0, width: 1920, height: 1080 };
  const nextX = Math.max(wa.x - b.width + 120, Math.min(wa.x + wa.width - 120, b.x + dx));
  const nextY = Math.max(wa.y - 160, Math.min(wa.y + wa.height - 64, b.y + dy));
  subtitleOverlayBounds = { x: nextX, y: nextY };
  subtitleOverlayWindow.setPosition(nextX, nextY);
});

ipcMain.on('overlay:action', (_event, action) => {
  if (action === 'close') {
    closeSubtitleOverlay();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('subtitleOverlay:action', action);
  }
});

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
  const channel =
    payload?.channel === 'screen_sub'
      ? 'screen_sub'
      : payload?.channel === 'sys_ref'
        ? 'sys_ref'
        : payload?.channel === 'practice'
          ? 'practice'
          : 'mic';
  if (!pcm16Base64 && !finalize) {
    return { ok: true, state: 'idle', word_detected: false };
  }
  if (channel === 'sys_ref' && (!sttWorkerProc || !sttWorkerReady || !sttWorkerProc.stdin)) {
    return { ok: true, state: 'idle', word_detected: false };
  }
  return sendSttWorkerRequest(
    { cmd: 'stream_chunk', pcm16_b64: pcm16Base64, hint_lang: hintLang, finalize, channel },
    channel === 'sys_ref' ? 2500 : 12000,
  );
});

ipcMain.handle('stt:streamReset', async (_event, payload) => {
  const channel =
    payload?.channel === 'screen_sub'
      ? 'screen_sub'
      : payload?.channel === 'sys_ref'
        ? 'sys_ref'
        : payload?.channel === 'practice'
          ? 'practice'
          : 'mic';
  if (!sttWorkerProc || !sttWorkerReady || !sttWorkerProc.stdin) {
    return { ok: true, state: 'idle', word_detected: false };
  }
  return sendSttWorkerRequest({ cmd: 'stream_reset', channel }, 3000);
});

const JA_DICT_MAX_CACHE = 4000;
const jaDictCache = new Map();
const JA_KANJI_RE = /[\u4e00-\u9faf々]/;
const JA_ROMAJI_TO_HIRA = {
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

function hepburnRomajiToHiragana(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw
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
    if (ch === 'n') {
      if (!nx) {
        out += 'ん';
        i += 1;
        continue;
      }
      if (nx === 'n') {
        out += 'ん';
        i += 1;
        continue;
      }
      if (!'aeiouy'.includes(nx)) {
        out += 'ん';
        i += 1;
        continue;
      }
    }
    if (ch === nx && 'kstpgzdbcfhjmry'.includes(ch) && ch !== 'n') {
      out += 'っ';
      i += 1;
      continue;
    }
    let matched = false;
    for (const len of [3, 2, 1]) {
      const sub = s.slice(i, i + len);
      if (JA_ROMAJI_TO_HIRA[sub]) {
        out += JA_ROMAJI_TO_HIRA[sub];
        i += len;
        matched = true;
        break;
      }
    }
    if (!matched) {
      return '';
    }
  }
  return out;
}

async function lookupSingleJapaneseWord(rawWord) {
  const word = String(rawWord || '').trim().slice(0, 32);
  if (!word) return null;
  if (jaDictCache.has(word)) {
    return jaDictCache.get(word);
  }
  const hasKanji = JA_KANJI_RE.test(word);

  const gtransPromise = (async () => {
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=es&dt=t&dt=rm&q=${encodeURIComponent(word)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const parts = Array.isArray(data?.[0]) ? data[0] : [];
      const meaningEs = parts
        .filter((p) => Array.isArray(p) && typeof p[0] === 'string')
        .map((p) => p[0])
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

  const jishoPromise = hasKanji
    ? (async () => {
        try {
          const url = `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(word)}`;
          const res = await fetch(url, {
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(1800),
          });
          if (!res.ok) return '';
          const data = await res.json();
          const items = Array.isArray(data?.data) ? data.data : [];
          for (const it of items.slice(0, 4)) {
            const jps = Array.isArray(it?.japanese) ? it.japanese : [];
            for (const jp of jps) {
              if (jp?.word === word && typeof jp?.reading === 'string' && jp.reading.trim()) {
                return jp.reading.trim();
              }
            }
          }
          return '';
        } catch {
          return '';
        }
      })()
    : Promise.resolve('');

  const [gt, jishoReading] = await Promise.all([gtransPromise, jishoPromise]);
  if (!gt || !gt.meaningEs) return null;
  const cleanedEs = gt.meaningEs.replace(/\s+/g, ' ').trim();
  if (!cleanedEs || cleanedEs === word || /^[\u3040-\u30ff\u4e00-\u9faf\s。、！？]+$/.test(cleanedEs)) {
    return null;
  }

  let reading = '';
  if (hasKanji) {
    reading = jishoReading || hepburnRomajiToHiragana(gt.rm);
    if (!reading || !/[\u3040-\u30ff]/.test(reading)) {
      reading = '';
    }
  }

  const entry = reading ? { reading, meaningEs: cleanedEs } : { meaningEs: cleanedEs };
  if (jaDictCache.size >= JA_DICT_MAX_CACHE) {
    const firstKey = jaDictCache.keys().next().value;
    if (firstKey !== undefined) jaDictCache.delete(firstKey);
  }
  jaDictCache.set(word, entry);
  return entry;
}

ipcMain.handle('dict:lookupJaBatch', async (_event, rawWords) => {
  if (!Array.isArray(rawWords)) return { ok: true, entries: {} };
  const unique = [];
  const seen = new Set();
  for (const raw of rawWords) {
    const w = String(raw || '').trim().slice(0, 32);
    if (!w || seen.has(w)) continue;
    seen.add(w);
    unique.push(w);
    if (unique.length >= 16) break;
  }
  if (unique.length === 0) return { ok: true, entries: {} };

  const entries = {};
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, unique.length) }, async () => {
    while (cursor < unique.length) {
      const idx = cursor++;
      const word = unique[idx];
      const res = await lookupSingleJapaneseWord(word);
      if (res) entries[word] = res;
    }
  });
  await Promise.all(workers);
  return { ok: true, entries };
});

// ============================================================
// Búsqueda en internet (Google News RSS + Wikipedia API + DDG Instant Answer)
// ============================================================
const webSearchCache = new Map();
const WEB_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const WEB_SEARCH_CACHE_MAX = 80;
const WEB_SEARCH_JA_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;
const WEB_SEARCH_RECENCY_RE = /hoy|actual|[úu]ltim|reciente|parche|patch|noticia|precio|cu[aá]ndo|estreno|gan[oó]|resultado|2025|2026|2027|nuevo|nueva|clima|tiempo|最新|今日|ニュース|天気/i;
const WEB_SEARCH_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeWebEntities(raw) {
  return String(raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeWebDomain(urlStr, fallback) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./i, '');
  } catch {
    return fallback || 'web';
  }
}

function formatShortPubDate(raw) {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
}

async function fetchGoogleNewsRss(query, isJa) {
  try {
    const params = isJa ? 'hl=ja&gl=JP&ceid=JP:ja' : 'hl=es-419&gl=US&ceid=US:es-419';
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': WEB_SEARCH_UA },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const out = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let m;
    while ((m = itemRe.exec(xml)) !== null && out.length < 6) {
      const blk = m[1];
      let title = decodeWebEntities((blk.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
      const link = decodeWebEntities((blk.match(/<link>([\s\S]*?)<\/link>/i) || [])[1]);
      const pubDate = formatShortPubDate(
        decodeWebEntities((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1]),
      );
      const srcMatch = blk.match(/<source(?:\s+url="([^"]*)")?[^>]*>([\s\S]*?)<\/source>/i);
      const srcUrl = srcMatch ? decodeWebEntities(srcMatch[1]) : '';
      const srcName = srcMatch ? decodeWebEntities(srcMatch[2]) : '';
      if (srcName && title.endsWith(` - ${srcName}`)) {
        title = title.slice(0, -(srcName.length + 3)).trim();
      }
      if (!title || !/^https?:\/\//i.test(link)) continue;
      const domain = srcUrl ? safeWebDomain(srcUrl, srcName) : srcName || safeWebDomain(link, 'news');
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
}

async function fetchWikipediaApi(query, lang) {
  try {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=4&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=1200&format=json&utf8=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SUMIKOTO/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {}).sort(
      (a, b) => (a.index || 0) - (b.index || 0),
    );
    const out = [];
    for (const p of pages) {
      const fullurl = typeof p?.fullurl === 'string' ? p.fullurl : '';
      const title = typeof p?.title === 'string' ? p.title.trim() : '';
      const extract = typeof p?.extract === 'string' ? p.extract.replace(/\s+/g, ' ').trim() : '';
      if (!title || !/^https?:\/\//i.test(fullurl)) continue;
      out.push({
        title: title.slice(0, 120),
        url: fullurl,
        domain: `${lang}.wikipedia.org`,
        snippet: extract.slice(0, 1400) || undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchDdgInstantAnswer(query) {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SUMIKOTO/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const out = [];
    const abstractText = typeof data?.AbstractText === 'string' ? data.AbstractText.trim() : '';
    const abstractUrl = typeof data?.AbstractURL === 'string' ? data.AbstractURL.trim() : '';
    const heading = typeof data?.Heading === 'string' ? data.Heading.trim() : '';
    if (abstractText && /^https?:\/\//i.test(abstractUrl)) {
      out.push({
        title: (heading || query).slice(0, 120),
        url: abstractUrl,
        domain: safeWebDomain(abstractUrl, data?.AbstractSource || 'web'),
        snippet: abstractText.slice(0, 260),
      });
    } else if (typeof data?.Answer === 'string' && data.Answer.trim()) {
      out.push({
        title: (heading || query).slice(0, 120),
        url: `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
        domain: 'duckduckgo.com',
        snippet: data.Answer.trim().slice(0, 260),
      });
    } else if (Array.isArray(data?.RelatedTopics)) {
      for (const topic of data.RelatedTopics) {
        if (topic?.Text && topic?.FirstURL && /^https?:\/\//i.test(topic.FirstURL)) {
          out.push({
            title: String(topic.Text).split(' - ')[0].slice(0, 120),
            url: topic.FirstURL,
            domain: safeWebDomain(topic.FirstURL, 'web'),
            snippet: String(topic.Text).slice(0, 240),
          });
          if (out.length >= 2) break;
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function performWebSearch(rawQuery, maxResults = 5) {
  const query = String(rawQuery || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!query) return [];
  const cap = Math.max(1, Math.min(12, Number(maxResults) || 5));
  const cacheKey = `${cap}:${query.toLowerCase()}`;
  const cached = webSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < WEB_SEARCH_CACHE_TTL_MS) {
    return cached.results;
  }

  const isJa = WEB_SEARCH_JA_RE.test(query);
  const isRecency = WEB_SEARCH_RECENCY_RE.test(query);

  const [newsRes, wikiPrimary, ddgRes] = await Promise.all([
    fetchGoogleNewsRss(query, isJa),
    fetchWikipediaApi(query, isJa ? 'ja' : 'es'),
    fetchDdgInstantAnswer(query),
  ]);

  let wikiItems = wikiPrimary;
  if (!isJa && wikiItems.length < 2) {
    const wikiEn = await fetchWikipediaApi(query, 'en');
    wikiItems = [...wikiItems, ...wikiEn];
  }

  const infoItems = [...wikiItems, ...ddgRes];
  const combined = isRecency
    ? [...newsRes.slice(0, 4), ...infoItems.slice(0, 3), ...newsRes.slice(4), ...infoItems.slice(3)]
    : [...infoItems.slice(0, 3), ...newsRes.slice(0, 4), ...infoItems.slice(3), ...newsRes.slice(4)];

  const results = [];
  const seenUrls = new Set();
  const seenTitles = new Set();
  for (const item of combined) {
    if (!item || !item.title || !item.url) continue;
    const normUrl = item.url.replace(/#.*$/, '').toLowerCase();
    const normTitle = item.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 48);
    if (seenUrls.has(normUrl) || (normTitle && seenTitles.has(normTitle))) continue;
    seenUrls.add(normUrl);
    if (normTitle) seenTitles.add(normTitle);
    results.push(item);
    if (results.length >= cap) break;
  }

  if (webSearchCache.size >= WEB_SEARCH_CACHE_MAX) {
    const fk = webSearchCache.keys().next().value;
    if (fk !== undefined) webSearchCache.delete(fk);
  }
  webSearchCache.set(cacheKey, { ts: Date.now(), results });
  return results;
}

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

function extractReadableTextFromHtml(html, queryWords) {
  const clean = String(html || '');
  const titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeWebEntities(titleMatch[1]).slice(0, 120) : '';
  const stripped = clean
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const visiblePreview = decodeWebEntities(stripped).slice(0, 1800);
  // Ignorar páginas con CAPTCHA / verificación antibot reales (nunca intentar saltarlas)
  const challengeTitleRe = /^(?:just a moment|attention required|access denied|checking your browser|verify you are human|unusual traffic)/i;
  const challengeBodyRe = /(?:verify you are human|checking your browser before accessing|unusual traffic from your computer|enable javascript and cookies to continue|cf-challenge|ddos protection by cloudflare)/i;
  if (
    challengeTitleRe.test(title.trim()) ||
    (visiblePreview.length < 1200 && challengeBodyRe.test(visiblePreview))
  ) {
    return null;
  }
  const bodyMatch = stripped.match(/<(?:article|main)[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
  const target = bodyMatch ? bodyMatch[1] : stripped;

  const rawParagraphs = [];
  const pRe = /<(?:p|li|h2|h3)[^>]*>([\s\S]*?)<\/(?:p|li|h2|h3)>/gi;
  let m;
  while ((m = pRe.exec(target)) !== null && rawParagraphs.length < 80) {
    const txt = decodeWebEntities(m[1]);
    if (txt.length >= 40 && !/cookie|pol[ií]tica de privacidad|suscr[ií]bete|accept all/i.test(txt)) {
      rawParagraphs.push(txt);
    }
  }
  if (rawParagraphs.length === 0) {
    const fallbackTxt = decodeWebEntities(target);
    return { title, text: fallbackTxt.slice(0, 1200) };
  }

  // Puntuar párrafos por coincidencia con palabras clave de la consulta
  const qTokens = Array.isArray(queryWords) ? queryWords : [];
  const scored = rawParagraphs.map((p, idx) => {
    const low = p.toLowerCase();
    let score = idx < 4 ? 1.2 : 0;
    for (const kw of qTokens) {
      if (kw && low.includes(kw)) score += 2;
    }
    return { p, idx, score };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const picked = scored.slice(0, 7).sort((a, b) => a.idx - b.idx);
  const merged = picked.map((x) => x.p).join('\n').slice(0, 1400);
  return { title, text: merged };
}

async function fetchSingleReadablePage(rawUrl, queryWords) {
  const url = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  if (/news\.google\.com\/rss\/articles\//i.test(url)) return null;
  try {
    const { res, status, headers, cleanup } = await nativeUnlimitedRequest(url, {
      method: 'GET',
      headers: {
        'User-Agent': WEB_SEARCH_UA,
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8,ja;q=0.7',
        'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
      },
      timeoutMs: 6000,
    });
    let buf;
    try {
      const ct = String(headers['content-type'] || '').toLowerCase();
      if (status < 200 || status >= 300 || !ct.includes('html')) {
        res.resume();
        return null;
      }
      buf = await readNodeResponseBuffer(res);
    } finally {
      cleanup();
    }
    const html = buf.toString('utf8').slice(0, 450000);
    const extracted = extractReadableTextFromHtml(html, queryWords);
    if (!extracted || !extracted.text || extracted.text.length < 60) return null;
    return {
      url,
      title: extracted.title || safeWebDomain(url, 'web'),
      domain: safeWebDomain(url, 'web'),
      text: extracted.text,
    };
  } catch {
    return null;
  }
}

ipcMain.handle('web:readPages', async (_event, rawUrls, rawQuery) => {
  if (!Array.isArray(rawUrls)) return { ok: true, pages: [] };
  const queryWords = String(rawQuery || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 10);
  const urls = rawUrls.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u)).slice(0, 10);
  const results = await Promise.all(urls.map((u) => fetchSingleReadablePage(u, queryWords)));
  return { ok: true, pages: results.filter(Boolean) };
});

async function fetchGoogleTts(rawText, rawLang) {
  const lang = rawLang === 'es' ? 'es' : 'ja';
  const text = String(rawText || '').trim().slice(0, 180);
  if (!text) return { ok: false };
  const cacheKey = `${lang}:${text}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order
    ttsCache.delete(cacheKey);
    ttsCache.set(cacheKey, cached);
    return { ok: true, dataUrl: cached };
  }
  const clients = ['gtx', 'tw-ob'];
  for (const client of clients) {
    try {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=${client}&tl=${lang}&q=${encodeURIComponent(text)}`;
      const { res, status, headers: resHeaders, cleanup } = await nativeUnlimitedRequest(url, {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0' },
        timeoutMs: 0,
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
      ttsCache.set(cacheKey, dataUrl);
      return { ok: true, dataUrl };
    } catch {
      // Probar siguiente cliente
    }
  }
  return { ok: false };
}

function isAllowedAiUrl(rawUrl) {
  return (
    rawUrl.startsWith('https://') ||
    rawUrl.startsWith('http://127.0.0.1') ||
    rawUrl.startsWith('http://localhost') ||
    rawUrl.startsWith('http://[::1]')
  );
}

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
      return {
        ok: false,
        status,
        statusText,
        text: errBuf.toString('utf8'),
      };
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
  return fetchGoogleTts(payload?.text, payload?.lang);
});

ipcMain.handle('tts:ja', async (_event, rawText) => {
  return fetchGoogleTts(rawText, 'ja');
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

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');
if (process.platform === 'darwin') {
  app.commandLine.appendSwitch(
    'enable-features',
    'MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride',
  );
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const ses = session.defaultSession;
  if (ses) {
    ses.setPermissionRequestHandler((webContents, permission, callback) => {
      const url = webContents?.getURL?.() || '';
      const isMedia =
        permission === 'media' ||
        permission === 'audioCapture' ||
        permission === 'videoCapture';
      callback(isMedia && isTrustedLocalUrl(url));
    });
    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
      const origin = requestingOrigin || webContents?.getURL?.() || '';
      return permission === 'media' && isTrustedLocalUrl(origin);
    });
    if (typeof ses.setDisplayMediaRequestHandler === 'function') {
      ses.setDisplayMediaRequestHandler(async (request, callback) => {
        const origin = request.securityOrigin || request.frame?.url || '';
        if (!isTrustedLocalUrl(origin)) {
          callback({});
          return;
        }
        try {
          const sources = await desktopCapturer.getSources({ types: ['screen'] });
          if (!sources || sources.length === 0) {
            callback({});
            return;
          }
          const chosen =
            (preferredScreenSourceId &&
              sources.find((s) => s.id === preferredScreenSourceId)) ||
            sources[0];
          const grant = { video: chosen };
          if (request.audioRequested && (process.platform === 'win32' || process.platform === 'darwin')) {
            grant.audio = 'loopback';
          }
          callback(grant);
        } catch {
          callback({});
        }
      }, { useSystemPicker: false });
    }
  }
  if (process.platform === 'darwin') {
    try {
      const macIconDist = path.join(__dirname, '..', 'dist', 'assets', 'sumikoto_icon.png');
      const macIconPub = path.join(__dirname, '..', 'public', 'assets', 'sumikoto_icon.png');
      const macIcon = fs.existsSync(macIconDist)
        ? macIconDist
        : fs.existsSync(macIconPub)
          ? macIconPub
          : null;
      if (macIcon && app.dock) app.dock.setIcon(macIcon);
    } catch {
      // Ignorar si no está disponible
    }
    const macTemplate = [
      {
        label: 'SUMIKOTO',
        submenu: [
          { role: 'about', label: 'Acerca de SUMIKOTO' },
          { type: 'separator' },
          { role: 'hide', label: 'Ocultar SUMIKOTO' },
          { role: 'hideOthers', label: 'Ocultar otros' },
          { role: 'unhide', label: 'Mostrar todo' },
          { type: 'separator' },
          { role: 'quit', label: 'Salir de SUMIKOTO' },
        ],
      },
      {
        label: 'Edición',
        submenu: [
          { role: 'undo', label: 'Deshacer' },
          { role: 'redo', label: 'Rehacer' },
          { type: 'separator' },
          { role: 'cut', label: 'Cortar' },
          { role: 'copy', label: 'Copiar' },
          { role: 'paste', label: 'Pegar' },
          { role: 'selectAll', label: 'Seleccionar todo' },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(macTemplate));
  }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', () => {
  closeSubtitleOverlay();
  cleanupSttWorker('app_quit');
  setPreventSleepState(false);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
