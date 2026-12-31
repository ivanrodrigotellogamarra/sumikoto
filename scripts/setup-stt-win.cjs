const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const venvDir = path.join(appData, 'sumikoto', 'stt_venv');
const venvPython = path.join(venvDir, 'Scripts', 'python.exe');

const ONNX_ASR_PIN = 'onnx-asr @ git+https://github.com/istupakov/onnx-asr.git@a4e7ed88';

function resolveBasePython() {
  const candidates = [
    path.join(
      localAppData,
      'Aura',
      'runtime',
      'python',
      'cpython-3.11-windows-x86_64-none',
      'python.exe',
    ),
    process.env.SUMIKOTO_BASE_PYTHON || '',
    'python',
  ].filter(Boolean);

  for (const cand of candidates) {
    if (path.isAbsolute(cand) && !fs.existsSync(cand)) continue;
    try {
      execFileSync(cand, ['-c', 'import sys, venv; assert sys.version_info >= (3, 11)'], {
        stdio: 'ignore',
      });
      return cand;
    } catch {
      // Probar siguiente candidato
    }
  }
  throw new Error(
    'No se encontró Python 3.11+ para crear el entorno dedicado de SUMIKOTO en %APPDATA%\\sumikoto\\stt_venv.',
  );
}

function buildChildEnv() {
  const env = { ...process.env };
  const gitCmdDir = 'C:\\Program Files\\Git\\cmd';
  if (fs.existsSync(path.join(gitCmdDir, 'git.exe'))) {
    const curPath = env.PATH || env.Path || '';
    env.PATH = `${gitCmdDir};${curPath}`;
  }
  env.PIP_DISABLE_PIP_VERSION_CHECK = '1';
  env.PYTHONUTF8 = '1';
  env.PYTHONIOENCODING = 'utf-8';
  return env;
}

function main() {
  const env = buildChildEnv();
  const basePy = resolveBasePython();
  console.log(`[setup:stt:win] Python base: ${basePy}`);
  console.log(`[setup:stt:win] Entorno destino: ${venvDir}`);

  if (!fs.existsSync(venvPython)) {
    fs.mkdirSync(path.dirname(venvDir), { recursive: true });
    console.log('[setup:stt:win] Creando venv dedicado de SUMIKOTO...');
    execFileSync(basePy, ['-m', 'venv', venvDir], { stdio: 'inherit', env });
  } else {
    console.log('[setup:stt:win] Venv existente detectado; actualizando paquetes necesarios...');
  }

  try {
    execFileSync(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip'], {
      stdio: 'inherit',
      env,
    });
  } catch {
    console.warn('[setup:stt:win] Aviso: no se pudo actualizar pip; continuando con la versión actual.');
  }

  console.log('[setup:stt:win] Instalando faster-whisper, av, huggingface-hub y onnxruntime...');
  execFileSync(
    venvPython,
    ['-m', 'pip', 'install', 'faster-whisper', 'av', 'huggingface-hub', 'onnxruntime'],
    { stdio: 'inherit', env },
  );

  console.log(`[setup:stt:win] Instalando ${ONNX_ASR_PIN}...`);
  try {
    execFileSync(venvPython, ['-m', 'pip', 'install', ONNX_ASR_PIN], {
      stdio: 'inherit',
      env,
    });
  } catch (err) {
    console.warn(
      `[setup:stt:win] Falló instalación desde git (${err && err.message ? err.message : err}); usando onnx-asr>=0.13.0 de PyPI.`,
    );
    execFileSync(venvPython, ['-m', 'pip', 'install', 'onnx-asr>=0.13.0'], {
      stdio: 'inherit',
      env,
    });
  }

  console.log('[setup:stt:win] Verificando módulos instalados...');
  execFileSync(
    venvPython,
    [
      '-c',
      [
        'import importlib.util, faster_whisper, onnxruntime, onnx_asr',
        'has_cohere = importlib.util.find_spec("onnx_asr.models.cohere") is not None',
        'has_qwen = importlib.util.find_spec("onnx_asr.models.qwen") is not None',
        'print("faster_whisper:", getattr(faster_whisper, "__version__", "ok"))',
        'print("onnxruntime:", onnxruntime.__version__)',
        'print("onnx_asr:", getattr(onnx_asr, "__version__", "ok"))',
        'print("has_cohere:", has_cohere)',
        'print("has_qwen:", has_qwen)',
      ].join('; '),
    ],
    { stdio: 'inherit', env },
  );
  console.log('[setup:stt:win] LISTO.');
}

main();
