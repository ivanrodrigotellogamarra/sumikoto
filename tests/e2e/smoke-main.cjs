const { app } = require('electron');
const fs = require('fs');
const path = require('path');

if (process.env.SUMIKOTO_USER_DATA_DIR) {
  app.setPath('userData', process.env.SUMIKOTO_USER_DATA_DIR);
}

const consoleErrors = [];
const pageErrors = [];
let mainWinHooked = false;
let e2eStarted = false;

function isIgnorableNoise(message) {
  const msg = String(message || '');
  return (
    msg.includes('Autofill.') ||
    msg.includes('Download the React DevTools') ||
    msg.includes('AudioContext was not allowed to start')
  );
}

function finish(code, detail) {
  if (detail) {
    if (code === 0) {
      console.log(detail);
    } else {
      console.error(detail);
    }
  }
  if (consoleErrors.length > 0 && code === 0) {
    console.error('[E2E] FAIL: renderer console errors detected:', consoleErrors);
    app.exit(1);
    return;
  }
  app.exit(code);
}

const RENDERER_E2E_SCRIPT = `
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(predicate, label, timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const res = predicate();
        if (res) return res;
      } catch {}
      await sleep(50);
    }
    throw new Error('Timeout waiting for: ' + label);
  }
  function clickByText(selector, text) {
    const nodes = Array.from(document.querySelectorAll(selector));
    const el = nodes.find((n) => (n.textContent || '').trim().includes(text));
    if (!el) throw new Error('Element not found for ' + selector + ' containing "' + text + '"');
    el.click();
    return el;
  }
  function setInputValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const results = [];

  // 1. Electron bridge & initial mandatory onboarding
  if (!window.sumikotoAPI || !window.sumikotoAPI.isDesktop) {
    throw new Error('window.sumikotoAPI desktop bridge is missing');
  }
  const nameInput = await waitFor(
    () => document.querySelector('input[placeholder*="Iván"], input[placeholder*="Nombre"], input[type="text"]'),
    'mandatory profile input',
  );
  setInputValue(nameInput, 'E2E Tester');
  const createBtn = await waitFor(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    return btns.find((b) => (b.textContent || '').includes('Crear perfil') && !b.disabled);
  }, 'enabled Crear perfil button');
  createBtn.click();

  await waitFor(() => document.querySelector('.sumikoto-logo-word'), 'main menu logo');
  await waitFor(
    () => (document.querySelector('.profile-corner-name')?.textContent || '').trim() === 'E2E Tester',
    'active profile corner name',
  );
  results.push('PASS: Electron bridge & onboarding profile creation');

  // 2. Switch through all 5 visual themes & ensure zero native <select>/<datalist>
  const themeChecks = [
    { label: 'Tinta Negra', mustHave: ['theme-sumie-dark', 'theme-dark'], mustNot: [] },
    { label: 'Noche Índigo', mustHave: ['theme-indigo-night', 'theme-dark'], mustNot: [] },
    { label: 'Sakura', mustHave: ['theme-sakura-warm'], mustNot: ['theme-dark'] },
    { label: 'Pixel Art', mustHave: ['theme-pixel'], mustNot: ['theme-dark'] },
    { label: 'Tinta Clara', mustHave: ['theme-sumie'], mustNot: ['theme-dark', 'theme-pixel'] },
  ];
  for (const tc of themeChecks) {
    const trigger = await waitFor(
      () => document.querySelector('button[aria-label="Estilo visual"], .footer-theme-select'),
      'theme selector trigger',
    );
    trigger.click();
    const opt = await waitFor(() => {
      const items = Array.from(document.querySelectorAll('.footer-theme-menu [role="option"], [role="option"]'));
      return items.find((el) => (el.textContent || '').trim().includes(tc.label));
    }, 'theme option ' + tc.label);
    opt.click();
    await waitFor(() => {
      const shell = document.querySelector('.viewport-shell');
      if (!shell) return false;
      return (
        tc.mustHave.every((c) => shell.classList.contains(c)) &&
        tc.mustNot.every((c) => !shell.classList.contains(c))
      );
    }, 'theme classes for ' + tc.label);
  }
  const nativeControls = document.querySelectorAll('select, datalist').length;
  if (nativeControls !== 0) {
    throw new Error('Found ' + nativeControls + ' forbidden native <select>/<datalist> elements');
  }
  results.push('PASS: all 5 visual themes switch cleanly & 0 native <select>/<datalist>');

  // 3. Open & close lazy modals (OPCIONES, IMPORTAR MAZO, KANJI, PRÁCTICA IA + AiSetupWizard)
  clickByText('.menu-stack button', 'OPCIONES');
  await waitFor(() => document.querySelector('.book-page-left'), 'OptionsModal');
  clickByText('.book-ink-btn.is-back', 'Atrás');
  await waitFor(() => !document.querySelector('.book-page-left'), 'OptionsModal closed');

  clickByText('.menu-stack button', 'IMPORTAR MAZO');
  const dropzone = await waitFor(() => document.querySelector('.import-dropzone-panel'), 'ImportDeckModal dropzone');
  const dzWidth = dropzone.getBoundingClientRect().width;
  if (!(dzWidth > 200)) {
    throw new Error('ImportDeckModal dropzone width unexpectedly small: ' + dzWidth);
  }
  clickByText('.kotobako-ink-btn.is-back', 'Atrás');
  await waitFor(() => !document.querySelector('[aria-label="Importar mazo"]'), 'ImportDeckModal closed');

  clickByText('.menu-stack button', 'KANJI');
  await waitFor(() => document.querySelector('.is-kanji-screen'), 'KanjiModal');
  clickByText('.kotobako-ink-btn.is-back', 'Atrás');
  await waitFor(() => !document.querySelector('.is-kanji-screen'), 'KanjiModal closed');

  clickByText('.menu-stack button', 'PRÁCTICA IA');
  await waitFor(() => document.querySelector('.ai-main-stage'), 'AiPracticeModal');
  const connectBtn = await waitFor(() => {
    const btns = Array.from(document.querySelectorAll('.ai-main-stage button, .ai-sidebar button'));
    return btns.find((b) => (b.textContent || '').includes('Conectar IA'));
  }, 'Conectar IA button');
  connectBtn.click();
  await waitFor(() => document.querySelector('.ai-hub-dialog'), 'lazy AiSetupWizard dialog');
  const wizardClose = await waitFor(
    () => document.querySelector('.ai-hub-dialog button[aria-label="Cerrar"]'),
    'AiSetupWizard close button',
  );
  wizardClose.click();
  await waitFor(() => !document.querySelector('.ai-hub-dialog'), 'AiSetupWizard closed');
  clickByText('.ai-main-stage button', 'Atrás');
  await waitFor(() => !document.querySelector('.ai-main-stage'), 'AiPracticeModal closed');
  results.push('PASS: lazy modals open & close (OPCIONES, IMPORTAR MAZO, KANJI, PRÁCTICA IA + AiSetupWizard)');

  // 4. Basic practice flow (COMENZAR -> lazy selector -> stage -> lazy summary -> menu)
  clickByText('.menu-stack button', 'COMENZAR');
  const startPracticeBtn = await waitFor(() => {
    const btn = document.querySelector('.kotobako-selector-footer button.is-accent');
    if (btn && !btn.disabled) return btn;
    const btns = Array.from(document.querySelectorAll('button'));
    return btns.find((b) => {
      const t = b.textContent || '';
      return (t.includes('Comenzar') || t.includes('Iniciar Bloques')) && !b.disabled;
    });
  }, 'lazy PracticeCardSelector start button');
  startPracticeBtn.click();
  await waitFor(() => document.querySelector('.kotobako-board .kotobako-stage'), 'PracticeStageCard');
  await waitFor(
    () => document.querySelector('.kotobako-scene-frame svg, .kotobako-scene-frame canvas, .kotobako-context-card'),
    'lazy PracticeStageCard artwork or context card',
  );
  const skipBtn = await waitFor(
    () => document.querySelector('.kotobako-action-bar .is-skip'),
    'practice skip button',
  );
  skipBtn.click();
  const summaryBtn = await waitFor(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    return btns.find((b) => (b.textContent || '').trim() === 'Resumen');
  }, 'Resumen button after advancing one card');
  summaryBtn.click();
  await waitFor(() => (document.body.textContent || '').includes('¡Sesión completada!'), 'lazy PracticeSummaryView');
  clickByText('button', 'Volver al Menú');
  await waitFor(() => !document.querySelector('.kotobako-board') && document.querySelector('.sumikoto-logo-word'), 'return to main menu');
  results.push('PASS: practice flow (selector -> stage -> summary -> menu)');

  return results;
})()
`;

app.on('browser-window-created', (_event, win) => {
  if (mainWinHooked) return;
  mainWinHooked = true;

  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !isIgnorableNoise(message)) {
      consoleErrors.push(String(message));
    }
  });
  win.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL) => {
    pageErrors.push(`did-fail-load (${errorCode}): ${errorDescription} [${validatedURL}]`);
    finish(1, `[E2E] FAIL: ${pageErrors.join(' | ')}`);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    finish(1, `[E2E] FAIL: render-process-gone: ${JSON.stringify(details)}`);
  });

  win.webContents.once('did-finish-load', async () => {
    if (e2eStarted) return;
    e2eStarted = true;
    try {
      const results = await win.webContents.executeJavaScript(RENDERER_E2E_SCRIPT, true);
      for (const line of results) {
        console.log(`[E2E] ${line}`);
      }

      const profilesPath = path.join(
        process.env.SUMIKOTO_USER_DATA_DIR || app.getPath('userData'),
        'saves',
        'profiles.json',
      );
      if (!fs.existsSync(profilesPath)) {
        finish(1, `[E2E] FAIL: expected profiles file at ${profilesPath}`);
        return;
      }
      const profilesRaw = fs.readFileSync(profilesPath, 'utf8');
      if (!profilesRaw.includes('E2E Tester')) {
        finish(1, `[E2E] FAIL: profiles.json did not persist "E2E Tester"`);
        return;
      }
      console.log('[E2E] PASS: profiles.json persisted on disk');

      if (consoleErrors.length > 0) {
        finish(1, `[E2E] FAIL: console errors:\n${consoleErrors.join('\n')}`);
        return;
      }
      finish(0, '[E2E] ALL CHECKS PASSED');
    } catch (err) {
      finish(
        1,
        `[E2E] FAIL: ${err && err.stack ? err.stack : String(err)}\nConsole errors: ${JSON.stringify(consoleErrors)}`,
      );
    }
  });
});

require('../../electron/main.cjs');
