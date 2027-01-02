const fs = require('fs');
const path = require('path');
const { isTrustedLocalUrl } = require('./net.cjs');
const { parseResolution, resolveWindowSpec } = require('./windowSpec.cjs');

function attachWindowSecurityGuards(win) {
  if (!win || !win.webContents) return;
  if (typeof win.webContents.setWindowOpenHandler === 'function') {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  }
  win.webContents.on('will-navigate', (event, navUrl) => {
    if (!isTrustedLocalUrl(navUrl)) {
      event.preventDefault();
    }
  });
  win.webContents.on('will-redirect', (event, navUrl) => {
    if (!isTrustedLocalUrl(navUrl)) {
      event.preventDefault();
    }
  });
}

function createWindowManager({
  BrowserWindow,
  powerSaveBlocker,
  screen,
  electronDir,
  getSavesDir,
  onMainWindowClosed,
}) {
  let mainWindow = null;
  let powerSaveId = null;
  let currentWindowFrame = true;
  let currentDisplayMode = 'fullscreen';
  let isBorderlessFloating = false;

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
      path.join(electronDir, '..', 'dist', 'index.html'),
      hashVal ? { hash: hashVal } : undefined,
    );
  }

  function createBrowserWinFromSpec(spec) {
    const isMac = process.platform === 'darwin';
    const workArea = screen.getPrimaryDisplay().workArea || {
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
    };
    const iconFile = process.platform === 'win32' ? 'sumikoto.ico' : 'sumikoto_icon.png';
    const iconPath = path.join(electronDir, '..', 'dist', 'assets', iconFile);
    const fallbackIconPath = path.join(electronDir, '..', 'public', 'assets', iconFile);
    const resolvedIcon = fs.existsSync(iconPath)
      ? iconPath
      : fs.existsSync(fallbackIconPath)
        ? fallbackIconPath
        : undefined;
    const opts = isMac
      ? {
          width:
            spec.mode === 'windowed'
              ? Math.max(640, Math.min(spec.width, workArea.width - 40))
              : spec.floating && spec.bounds
                ? spec.bounds.width
                : workArea.width,
          height:
            spec.mode === 'windowed'
              ? Math.max(480, Math.min(spec.height, workArea.height - 40))
              : spec.floating && spec.bounds
                ? spec.bounds.height
                : workArea.height,
          minWidth: 640,
          minHeight: 480,
          useContentSize: false,
          frame: true,
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 14, y: 12 },
          fullscreen: false,
          resizable: true,
          movable: true,
          minimizable: true,
          maximizable: true,
          fullscreenable: true,
          show: false,
          backgroundColor: '#23160d',
          autoHideMenuBar: true,
          icon: resolvedIcon,
          title: 'SUMIKOTO',
          webPreferences: {
            preload: path.join(electronDir, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
          },
        }
      : {
          width: spec.width,
          height: spec.height,
          minWidth: 640,
          minHeight: 480,
          useContentSize: spec.frame,
          frame: spec.frame,
          fullscreen: spec.fullscreen,
          fullscreenable: true,
          resizable: spec.mode === 'windowed' || spec.floating,
          movable: spec.mode === 'windowed' || spec.floating,
          show: false,
          backgroundColor: '#23160d',
          autoHideMenuBar: true,
          icon: resolvedIcon,
          title: 'SUMIKOTO',
          webPreferences: {
            preload: path.join(electronDir, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
          },
        };
    if (isMac) {
      if (spec.mode === 'fullscreen' || (spec.mode === 'borderless' && !spec.floating)) {
        opts.x = workArea.x;
        opts.y = workArea.y;
      } else if (spec.floating && spec.bounds) {
        opts.x = spec.bounds.x;
        opts.y = spec.bounds.y;
      } else {
        opts.x = Math.round(workArea.x + (workArea.width - opts.width) * 0.5);
        opts.y = Math.round(workArea.y + (workArea.height - opts.height) * 0.5);
      }
    } else if (spec.bounds) {
      opts.x = spec.bounds.x;
      opts.y = spec.bounds.y;
    }

    const win = new BrowserWindow(opts);
    attachWindowSecurityGuards(win);
    if (!isMac) {
      win.removeMenu();
      win.setMenuBarVisibility(false);
    }
    win.on('enter-full-screen', () => {
      if (mainWindow === win) {
        currentDisplayMode = 'fullscreen';
        isBorderlessFloating = false;
      }
    });
    win.on('leave-full-screen', () => {
      if (mainWindow === win && currentDisplayMode === 'fullscreen') {
        currentDisplayMode = 'windowed';
        win.setResizable(true);
        win.setMovable(true);
      }
    });
    win.on('closed', () => {
      if (mainWindow === win) {
        mainWindow = null;
        if (onMainWindowClosed) onMainWindowClosed();
      }
    });
    return win;
  }

  function createWindow() {
    const cfg = getInitialWindowConfig();
    if (cfg.preventSleep) {
      setPreventSleepState(true);
    }

    const primary = screen.getPrimaryDisplay();
    const spec = resolveWindowSpec(cfg, primary);
    currentWindowFrame = process.platform === 'darwin' ? true : spec.frame;
    currentDisplayMode = spec.mode;
    isBorderlessFloating = spec.floating;

    const win = createBrowserWinFromSpec(spec);
    mainWindow = win;
    loadWindowContent(win);
    win.once('ready-to-show', () => {
      if (!win.isDestroyed() && process.env.SUMIKOTO_E2E_HIDE_WINDOW !== '1') {
        win.show();
        if (process.platform === 'darwin' && spec.mode === 'fullscreen') {
          win.setFullScreen(true);
        }
      }
    });
  }

  function getDisplayState() {
    return {
      displayMode: currentDisplayMode,
      isBorderlessFloating,
      showCustomWindowBar:
        process.platform !== 'darwin' && (currentDisplayMode === 'windowed' || isBorderlessFloating),
    };
  }

  async function applyWindowDisplaySpec(payload) {
    const isMac = process.platform === 'darwin';
    const display = mainWindow
      ? screen.getDisplayMatching(mainWindow.getBounds())
      : screen.getPrimaryDisplay();
    const spec = resolveWindowSpec(payload, display);
    const workArea = display?.workArea || { x: 0, y: 0, width: 1280, height: 720 };

    if (!mainWindow || (!isMac && spec.frame !== currentWindowFrame)) {
      const oldWin = mainWindow;
      const nextWin = createBrowserWinFromSpec(spec);

      currentWindowFrame = isMac ? true : spec.frame;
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
            if (isMac && spec.mode === 'fullscreen') {
              nextWin.setFullScreen(true);
            } else if (spec.bounds) {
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
      const applyNonFsBounds = () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.setResizable(isMac ? true : spec.mode === 'windowed' || spec.floating);
        mainWindow.setMovable(isMac ? true : spec.mode === 'windowed' || spec.floating);
        if (spec.mode === 'borderless') {
          if (isMac && !spec.floating) {
            mainWindow.setBounds(workArea);
          } else if (spec.bounds) {
            mainWindow.setBounds(spec.bounds);
          }
        } else {
          const w = isMac ? Math.max(640, Math.min(spec.width, workArea.width - 40)) : spec.width;
          const h = isMac ? Math.max(480, Math.min(spec.height, workArea.height - 40)) : spec.height;
          mainWindow.setContentSize(w, h);
          mainWindow.center();
        }
      };

      if (spec.mode === 'fullscreen') {
        mainWindow.setResizable(true);
        if (typeof mainWindow.setFullScreenable === 'function') {
          mainWindow.setFullScreenable(true);
        }
        mainWindow.setFullScreen(true);
      } else if (isMac && mainWindow.isFullScreen()) {
        mainWindow.once('leave-full-screen', applyNonFsBounds);
        mainWindow.setFullScreen(false);
      } else {
        if (mainWindow.isFullScreen()) {
          mainWindow.setFullScreen(false);
        }
        applyNonFsBounds();
      }

      currentWindowFrame = isMac ? true : spec.frame;
      currentDisplayMode = spec.mode;
      isBorderlessFloating = spec.floating;
    }

    return getDisplayState();
  }

  function minimize() {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (process.platform === 'darwin' && mainWindow.isFullScreen()) {
      mainWindow.once('leave-full-screen', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.minimize();
        }
      });
      mainWindow.setFullScreen(false);
      return true;
    }
    mainWindow.minimize();
    return true;
  }

  function toggleFullscreen() {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return {
        displayMode: currentDisplayMode,
        isBorderlessFloating,
        showCustomWindowBar: false,
      };
    }
    const isMac = process.platform === 'darwin';
    const nextFs = !mainWindow.isFullScreen();
    if (nextFs) {
      mainWindow.setResizable(true);
      if (typeof mainWindow.setFullScreenable === 'function') {
        mainWindow.setFullScreenable(true);
      }
      mainWindow.setFullScreen(true);
    } else {
      const resizeToWindow = () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.setResizable(true);
        mainWindow.setMovable(true);
        if (isMac) {
          const display = screen.getDisplayMatching(mainWindow.getBounds());
          const wa = display?.workArea || { width: 1280, height: 720 };
          const w = Math.max(640, Math.min(1280, wa.width - 40));
          const h = Math.max(480, Math.min(720, wa.height - 40));
          mainWindow.setContentSize(w, h);
          mainWindow.center();
        }
      };
      if (isMac && mainWindow.isFullScreen()) {
        mainWindow.once('leave-full-screen', resizeToWindow);
        mainWindow.setFullScreen(false);
      } else {
        mainWindow.setFullScreen(false);
        resizeToWindow();
      }
    }
    currentDisplayMode = nextFs ? 'fullscreen' : 'windowed';
    isBorderlessFloating = false;
    return {
      displayMode: currentDisplayMode,
      isBorderlessFloating: false,
      showCustomWindowBar: !isMac && !nextFs,
    };
  }

  function setFullscreen(value) {
    if (mainWindow) {
      mainWindow.setFullScreen(Boolean(value));
      currentDisplayMode = mainWindow.isFullScreen() ? 'fullscreen' : 'windowed';
      return mainWindow.isFullScreen();
    }
    return false;
  }

  function isFullscreen() {
    return mainWindow ? mainWindow.isFullScreen() : false;
  }

  function setResolution(width, height) {
    if (mainWindow && !mainWindow.isFullScreen()) {
      const w = Math.max(640, Number(width) || 1280);
      const h = Math.max(480, Number(height) || 720);
      mainWindow.setContentSize(w, h);
      mainWindow.center();
      return true;
    }
    return false;
  }

  return {
    getInitialWindowConfig,
    setPreventSleepState,
    createWindow,
    applyWindowDisplaySpec,
    getMainWindow: () => mainWindow,
    getDisplayState,
    minimize,
    toggleFullscreen,
    setFullscreen,
    isFullscreen,
    setResolution,
  };
}

module.exports = {
  attachWindowSecurityGuards,
  createWindowManager,
};
