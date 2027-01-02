const {
  app,
  BrowserWindow,
  Menu,
  desktopCapturer,
  dialog,
  ipcMain,
  powerSaveBlocker,
  safeStorage,
  screen,
  session,
  shell,
  systemPreferences,
} = require('electron');
const fs = require('fs');
const path = require('path');
const { registerIpcHandlers } = require('./main/ipcHandlers.cjs');
const { isTrustedLocalUrl } = require('./main/net.cjs');
const { createSttWorkerManager } = require('./main/sttWorker.cjs');
const { createSubtitleOverlayManager } = require('./main/subtitleOverlay.cjs');
const { createWindowManager } = require('./main/windowManager.cjs');

if (process.env.SUMIKOTO_USER_DATA_DIR) {
  app.setPath('userData', process.env.SUMIKOTO_USER_DATA_DIR);
}

let preferredScreenSourceId = null;

function getSavesDir() {
  const savesDir = path.join(app.getPath('userData'), 'saves');
  if (!fs.existsSync(savesDir)) {
    fs.mkdirSync(savesDir, { recursive: true });
  }
  return savesDir;
}

const sttWorker = createSttWorkerManager({
  electronDir: __dirname,
  getUserDataDir: () => app.getPath('userData'),
  idPrefix: 'stt',
});

let subtitleOverlay = null;
const windowManager = createWindowManager({
  BrowserWindow,
  powerSaveBlocker,
  screen,
  electronDir: __dirname,
  getSavesDir,
  onMainWindowClosed: () => {
    if (subtitleOverlay) subtitleOverlay.closeSubtitleOverlay();
  },
});

subtitleOverlay = createSubtitleOverlayManager({
  BrowserWindow,
  screen,
  electronDir: __dirname,
  getMainWindow: windowManager.getMainWindow,
  getPreferredScreenSourceId: () => preferredScreenSourceId,
});

registerIpcHandlers({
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
  setPreferredScreenSourceId: (id) => {
    preferredScreenSourceId = id;
  },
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const ses = session.defaultSession;
  if (ses) {
    ses.setPermissionRequestHandler((webContents, permission, callback) => {
      const url = webContents?.getURL?.() || '';
      const isMedia =
        permission === 'media' ||
        permission === 'audioCapture' ||
        permission === 'videoCapture' ||
        permission === 'display-capture';
      const allowed = isMedia && isTrustedLocalUrl(url);
      if (
        allowed &&
        process.platform === 'darwin' &&
        (permission === 'media' || permission === 'videoCapture') &&
        typeof systemPreferences?.getMediaAccessStatus === 'function' &&
        typeof systemPreferences?.askForMediaAccess === 'function'
      ) {
        try {
          if (systemPreferences.getMediaAccessStatus('camera') === 'not-determined') {
            systemPreferences
              .askForMediaAccess('camera')
              .catch(() => false)
              .finally(() => callback(true));
            return;
          }
        } catch {
          // Continuar con callback(true) si TCC no responde
        }
      }
      callback(allowed);
    });
    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
      const trusted =
        isTrustedLocalUrl(requestingOrigin) || isTrustedLocalUrl(webContents?.getURL?.() || '');
      return (permission === 'media' || permission === 'display-capture') && trusted;
    });
    if (typeof ses.setDisplayMediaRequestHandler === 'function') {
      ses.setDisplayMediaRequestHandler(
        async (request, callback) => {
          const frameUrl = request.frame?.url || '';
          const secOrigin = request.securityOrigin || '';
          if (!isTrustedLocalUrl(frameUrl) && !isTrustedLocalUrl(secOrigin)) {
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
              (preferredScreenSourceId && sources.find((s) => s.id === preferredScreenSourceId)) ||
              sources[0];
            const grant = { video: chosen };
            if (
              request.audioRequested &&
              (process.platform === 'win32' || process.platform === 'darwin')
            ) {
              grant.audio = 'loopback';
            }
            callback(grant);
          } catch {
            callback({});
          }
        },
        { useSystemPicker: false },
      );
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
      {
        label: 'Ventana',
        submenu: [
          {
            label: 'Minimizar',
            accelerator: 'CmdOrCtrl+M',
            click: () => windowManager.minimize(),
          },
          { role: 'togglefullscreen', label: 'Pantalla completa' },
          { type: 'separator' },
          { role: 'close', label: 'Cerrar ventana' },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(macTemplate));
  }
  windowManager.createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      windowManager.createWindow();
    }
  });
});

app.on('will-quit', () => {
  subtitleOverlay.closeSubtitleOverlay();
  sttWorker.cleanupSttWorker('app_quit');
  windowManager.setPreventSleepState(false);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
