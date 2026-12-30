const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function normalizeSttChannel(channel) {
  if (channel === 'screen_sub') return 'screen_sub';
  if (channel === 'sys_ref') return 'sys_ref';
  if (channel === 'practice') return 'practice';
  return 'mic';
}

function createSttWorkerManager({ electronDir, getUserDataDir = null, idPrefix = 'stt' }) {
  let cachedPython = undefined;
  let workerProc = null;
  let workerReady = false;
  let bootPromise = null;
  let stdoutBuffer = '';
  let stderrBuffer = '';
  let consecutiveTimeouts = 0;
  let reqSeq = 1;
  const pending = new Map();

  function resolveSttWorkerScript() {
    const unpacked = path.join(electronDir, 'stt_worker.py').replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
    if (!getUserDataDir) return null;
    const bundled = path.join(electronDir, 'stt_worker.py');
    try {
      const targetDir = getUserDataDir();
      fs.mkdirSync(targetDir, { recursive: true });
      const content = fs.readFileSync(bundled, 'utf8');
      const outPath = path.join(targetDir, 'stt_worker.py');
      fs.writeFileSync(outPath, content, 'utf8');

      // Copiar también el paquete modular electron/stt/*.py para evitar ModuleNotFoundError en fallback
      const sttSrcDir = path.join(electronDir, 'stt');
      if (fs.existsSync(sttSrcDir)) {
        const sttDstDir = path.join(targetDir, 'stt');
        fs.mkdirSync(sttDstDir, { recursive: true });
        for (const entry of fs.readdirSync(sttSrcDir, { withFileTypes: true })) {
          if (!entry.isFile() || !entry.name.endsWith('.py')) continue;
          const srcFile = path.join(sttSrcDir, entry.name);
          const dstFile = path.join(sttDstDir, entry.name);
          fs.writeFileSync(dstFile, fs.readFileSync(srcFile, 'utf8'), 'utf8');
        }
      }
      return outPath;
    } catch {
      return null;
    }
  }

  function resolveBundledSttPaths() {
    const candidates = [];
    if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
      candidates.push(path.join(process.resourcesPath, 'stt_runtime'));
    }
    candidates.push(path.join(electronDir, '..', 'stt_runtime'));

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

  function findSttPythonExe() {
    if (cachedPython !== undefined) return cachedPython;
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
        cachedPython = candidate;
        return candidate;
      }
    }
    cachedPython = null;
    return null;
  }

  function cleanupSttWorker(reason = 'worker_stopped') {
    workerReady = false;
    bootPromise = null;
    stdoutBuffer = '';
    consecutiveTimeouts = 0;
    if (workerProc) {
      try {
        workerProc.kill();
      } catch {
        // Ignorar
      }
      workerProc = null;
    }
    for (const [id, entry] of pending.entries()) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, text: '', ignored: false, error: reason });
      pending.delete(id);
    }
  }

  function ensureSttWorker() {
    if (workerProc && workerReady) return Promise.resolve(true);
    if (bootPromise) return bootPromise;

    const pythonExe = findSttPythonExe();
    const scriptPath = resolveSttWorkerScript();
    if (!pythonExe || !scriptPath) {
      return Promise.resolve(false);
    }

    bootPromise = new Promise((resolve) => {
      let settled = false;
      const finishBoot = (ok) => {
        if (settled) return;
        settled = true;
        if (!ok) bootPromise = null;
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
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          env: workerEnv,
        });
        workerProc = proc;
        stdoutBuffer = '';
        stderrBuffer = '';

        if (proc.stderr) {
          proc.stderr.setEncoding('utf8');
          proc.stderr.on('data', (chunk) => {
            stderrBuffer = `${stderrBuffer}${chunk}`.slice(-1500);
          });
        }

        proc.stdout.setEncoding('utf8');
        proc.stdout.on('data', (chunk) => {
          stdoutBuffer += chunk;
          const lines = stdoutBuffer.split(/\r?\n/);
          stdoutBuffer = lines.pop() || '';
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
              workerReady = true;
              finishBoot(true);
              continue;
            }
            if (msg.type === 'boot_error') {
              clearTimeout(bootTimer);
              cleanupSttWorker(msg.error || 'stt_boot_error');
              finishBoot(false);
              continue;
            }
            if (msg.id && pending.has(msg.id)) {
              const entry = pending.get(msg.id);
              pending.delete(msg.id);
              clearTimeout(entry.timer);
              consecutiveTimeouts = 0;
              entry.resolve(msg);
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

    return bootPromise;
  }

  async function sendSttWorkerRequest(reqObj, timeoutMs = 25000) {
    const ready = await ensureSttWorker();
    if (!ready || !workerProc || !workerProc.stdin) {
      return { ok: false, text: '', ignored: false, error: 'stt_unavailable' };
    }

    const id = `${idPrefix}_${Date.now().toString(36)}_${reqSeq++}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          if (reqObj?.channel !== 'sys_ref') {
            consecutiveTimeouts += 1;
            if (consecutiveTimeouts >= 2) {
              cleanupSttWorker('stt_timeout_recovery');
            }
          }
          resolve({ ok: false, text: '', ignored: false, error: 'stt_timeout' });
        }
      }, timeoutMs);

      pending.set(id, { resolve, timer });
      try {
        workerProc.stdin.write(`${JSON.stringify({ ...reqObj, id })}\n`, 'utf8');
      } catch (err) {
        pending.delete(id);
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

  function isWorkerReady() {
    return Boolean(workerProc && workerReady && workerProc.stdin);
  }

  function getLastStderr() {
    return stderrBuffer;
  }

  return {
    findSttPythonExe,
    resolveSttWorkerScript,
    ensureSttWorker,
    sendSttWorkerRequest,
    cleanupSttWorker,
    isWorkerReady,
    getLastStderr,
  };
}

module.exports = {
  normalizeSttChannel,
  createSttWorkerManager,
};
