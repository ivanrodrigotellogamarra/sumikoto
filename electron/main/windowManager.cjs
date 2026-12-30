const fs = require('fs');
const path = require('path');
const { parseResolution, resolveWindowSpec } = require('./windowSpec.cjs');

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
    const iconFile = process.platform === 'win32' ? 'sumikoto.ico' : 'sumikoto_icon.png';
    const iconPath = path.join(electronDir, '..', 'dist', 'assets', iconFile);
    const fallbackIconPath = path.join(electronDir, '..', 'public', 'assets', iconFile);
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
      fullscreenable: true,
      resizable: process.platform === 'darwin' ? true : spec.mode === 'windowed' || spec.floating,
      movable: process.platform === 'darwin' ? true : spec.mode === 'windowed' || spec.floating,
      show: false,
      backgroundColor: '#23160d',
      autoHideMenuBar: true,
      icon: resolvedIcon,
      title: 'SUMIKOTO',
      webPreferences: {
        preload: path.join(electronDir, 'preload.cjs'),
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

  function getDisplayState() {
    return {
      displayMode: currentDisplayMode,
      isBorderlessFloating,
      showCustomWindowBar:
        process.platform === 'darwin' || currentDisplayMode === 'windowed' || isBorderlessFloating,
    };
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
        mainWindow.setResizable(true);
        if (typeof mainWindow.setFullScreenable === 'function') {
          mainWindow.setFullScreenable(true);
        }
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

    return getDisplayState();
  }

  function minimize() {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
      return true;
    }
    return false;
  }

  function toggleFullscreen() {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return {
        displayMode: currentDisplayMode,
        isBorderlessFloating,
        showCustomWindowBar: process.platform === 'darwin',
      };
    }
    const nextFs = !mainWindow.isFullScreen();
    if (nextFs) {
      mainWindow.setResizable(true);
      if (typeof mainWindow.setFullScreenable === 'function') {
        mainWindow.setFullScreenable(true);
      }
      mainWindow.setFullScreen(true);
    } else {
      mainWindow.setFullScreen(false);
      mainWindow.setResizable(true);
      mainWindow.setMovable(true);
      if (process.platform === 'darwin') {
        const display = screen.getDisplayMatching(mainWindow.getBounds());
        const wa = display?.workArea || { width: 1280, height: 720 };
        const w = Math.max(640, Math.min(1280, wa.width - 40));
        const h = Math.max(480, Math.min(720, wa.height - 40));
        mainWindow.setContentSize(w, h);
        mainWindow.center();
      }
    }
    currentDisplayMode = nextFs ? 'fullscreen' : 'windowed';
    isBorderlessFloating = false;
    return {
      displayMode: currentDisplayMode,
      isBorderlessFloating: false,
      showCustomWindowBar: process.platform === 'darwin' || !nextFs,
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
  createWindowManager,
};
