const path = require('path');
const { isTrustedLocalUrl } = require('./net.cjs');
const { sanitizeOverlayShapeRects } = require('./windowSpec.cjs');

function createSubtitleOverlayManager({
  BrowserWindow,
  screen,
  electronDir,
  getMainWindow,
  getPreferredScreenSourceId,
}) {
  let subtitleOverlayWindow = null;
  let lastSubtitleOverlayPayload = null;
  let subtitleOverlayBounds = null;
  let subtitleOverlayShape = null;
  let subtitleOverlayPendingShow = false;

  function getOverlayTargetDisplay() {
    const displays = screen.getAllDisplays();
    const preferredScreenSourceId = getPreferredScreenSourceId();
    if (preferredScreenSourceId && displays.length > 1) {
      const match = preferredScreenSourceId.match(/^screen:(\d+):/);
      if (match) {
        const targetId = match[1];
        const found = displays.find((d) => String(d.id) === targetId);
        if (found) return found;
      }
    }
    const mainWin = getMainWindow();
    return mainWin ? screen.getDisplayMatching(mainWin.getBounds()) : screen.getPrimaryDisplay();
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
    const bottomMargin = process.platform === 'darwin' ? 115 : 48;
    const y =
      subtitleOverlayBounds && Number.isFinite(subtitleOverlayBounds.y)
        ? subtitleOverlayBounds.y
        : Math.max(workArea.y, Math.round(workArea.y + workArea.height - overlayH - bottomMargin));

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
        preload: path.join(electronDir, 'subtitle_preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });

    if (win.webContents) {
      if (typeof win.webContents.setWindowOpenHandler === 'function') {
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      }
      win.webContents.on('will-navigate', (event, navUrl) => {
        if (!isTrustedLocalUrl(navUrl)) event.preventDefault();
      });
      win.webContents.on('will-redirect', (event, navUrl) => {
        if (!isTrustedLocalUrl(navUrl)) event.preventDefault();
      });
    }

    win.removeMenu();
    win.setAlwaysOnTop(true, 'screen-saver');

    if (process.platform === 'win32') {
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

    void win.loadFile(path.join(electronDir, 'subtitle_overlay.html'));
    subtitleOverlayWindow = win;
    return win;
  }

  function setVisible(visible) {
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
  }

  function update(payload) {
    lastSubtitleOverlayPayload = payload;
    if (subtitleOverlayWindow && !subtitleOverlayWindow.isDestroyed()) {
      subtitleOverlayWindow.webContents.send('overlay:data', payload);
    }
  }

  function setShape(rawRects) {
    if (!subtitleOverlayWindow || subtitleOverlayWindow.isDestroyed()) return;
    const [winW, winH] = subtitleOverlayWindow.getSize();
    const clean = sanitizeOverlayShapeRects(winW, winH, rawRects);
    if (!clean) return;
    subtitleOverlayShape = clean;
    applySubtitleOverlayShape(subtitleOverlayWindow, clean);
    if (subtitleOverlayPendingShow && !subtitleOverlayWindow.isDestroyed()) {
      subtitleOverlayPendingShow = false;
      subtitleOverlayWindow.showInactive();
      applySubtitleOverlayShape(subtitleOverlayWindow, clean);
    }
  }

  function setInteractive(interactive) {
    if (!subtitleOverlayWindow || subtitleOverlayWindow.isDestroyed()) return;
    if (process.platform === 'win32') return;
    if (interactive) {
      subtitleOverlayWindow.setIgnoreMouseEvents(false);
    } else {
      subtitleOverlayWindow.setIgnoreMouseEvents(true, { forward: true });
    }
  }

  function moveBy(delta) {
    if (!subtitleOverlayWindow || subtitleOverlayWindow.isDestroyed()) return;
    const dx = Number(delta?.dx) || 0;
    const dy = Number(delta?.dy) || 0;
    if (dx === 0 && dy === 0) return;
    const b = subtitleOverlayWindow.getBounds();
    const displays = typeof screen.getAllDisplays === 'function' ? screen.getAllDisplays() : [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const d of displays) {
      const wa = d?.workArea;
      if (!wa) continue;
      minX = Math.min(minX, wa.x);
      minY = Math.min(minY, wa.y);
      maxX = Math.max(maxX, wa.x + wa.width);
      maxY = Math.max(maxY, wa.y + wa.height);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      const wa = screen.getDisplayMatching(b)?.workArea || {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
      };
      minX = wa.x;
      minY = wa.y;
      maxX = wa.x + wa.width;
      maxY = wa.y + wa.height;
    }
    const minOverlayY = minY - Math.max(160, b.height - 96);
    const maxOverlayY = maxY - 48;
    const nextX = Math.max(minX - b.width + 120, Math.min(maxX - 120, b.x + dx));
    const nextY = Math.max(minOverlayY, Math.min(maxOverlayY, b.y + dy));
    subtitleOverlayBounds = { x: nextX, y: nextY };
    subtitleOverlayWindow.setPosition(nextX, nextY);
  }

  function handleAction(action) {
    if (action === 'close') {
      closeSubtitleOverlay();
    }
    const mainWin = getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('subtitleOverlay:action', action);
    }
  }

  return {
    ensureSubtitleOverlayWindow,
    closeSubtitleOverlay,
    setVisible,
    update,
    setShape,
    setInteractive,
    moveBy,
    handleAction,
  };
}

module.exports = {
  createSubtitleOverlayManager,
};
