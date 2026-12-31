const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const home = os.homedir();
const cacheRoot = path.join(localAppData, 'sumikoto_build_cache');
const outDir = path.join(cacheRoot, 'stt_runtime_win');
const outPython = path.join(outDir, 'python');
const outModels = path.join(outDir, 'models');

const SUMIKOTO_VENV_SITE_PKGS = path.join(appData, 'sumikoto', 'stt_venv', 'Lib', 'site-packages');
const HF_CACHE = path.join(home, '.cache', 'huggingface', 'hub');

function resolvePythonBaseDir() {
  if (process.env.SUMIKOTO_PY_BASE && fs.existsSync(process.env.SUMIKOTO_PY_BASE)) {
    return process.env.SUMIKOTO_PY_BASE;
  }
  const venvPy = path.join(appData, 'sumikoto', 'stt_venv', 'Scripts', 'python.exe');
  const candidates = [fs.existsSync(venvPy) ? venvPy : null, process.env.SUMIKOTO_BASE_PYTHON, 'python'].filter(
    Boolean,
  );
  for (const cand of candidates) {
    try {
      const base = execFileSync(cand, ['-c', 'import sys; print(sys.base_prefix)'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (base && fs.existsSync(base)) return base;
    } catch {
      // Probar siguiente candidato
    }
  }
  return '';
}

const SKIP_DIRS = new Set(['__pycache__', 'tests', 'test', 'pip', 'setuptools', 'wheel']);
const SKIP_EXTS = new Set(['.pyc', '.pyo']);
const SKIP_TOP_LEVEL_PKGS = new Set([
  'imageio_ffmpeg',
  'pil',
  'pillow',
  'pydantic',
  'pydantic_core',
  'pydantic_settings',
  'pypdf',
  'fastapi',
  'uvicorn',
  'starlette',
  'websockets',
  'bs4',
  'beautifulsoup4',
  'soupsieve',
  'mss',
  'psutil',
  'dotenv',
  'python_dotenv',
  'multipart',
  'python_multipart',
  'opentelemetry',
  'opentelemetry_api',
  'annotated_doc',
  'annotated_types',
  'pip',
  'setuptools',
  'wheel',
]);

function shouldSkipTopLevel(name) {
  const low = name.toLowerCase();
  if (SKIP_TOP_LEVEL_PKGS.has(low)) return true;
  if (low.endsWith('.dist-info') || low.endsWith('.egg-info')) {
    const pkgPrefix = low.replace(/-[0-9].*$/, '').replace(/-/g, '_');
    if (SKIP_TOP_LEVEL_PKGS.has(pkgPrefix)) return true;
  }
  return false;
}

function copyFilteredDir(src, dst, isSitePkgsRoot = false) {
  fs.mkdirSync(dst, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const ent of entries) {
    if (SKIP_DIRS.has(ent.name)) continue;
    if (isSitePkgsRoot && shouldSkipTopLevel(ent.name)) continue;
    if (ent.name.endsWith('.dist-info') || ent.name.endsWith('.egg-info')) {
      // Conservar solo METADATA si hace falta para importlib.metadata
      if (ent.isDirectory()) {
        const metaSrc = path.join(src, ent.name, 'METADATA');
        if (fs.existsSync(metaSrc)) {
          const metaDstDir = path.join(dst, ent.name);
          fs.mkdirSync(metaDstDir, { recursive: true });
          fs.copyFileSync(metaSrc, path.join(metaDstDir, 'METADATA'));
        }
      }
      continue;
    }
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) {
      copyFilteredDir(s, d, false);
    } else if (ent.isFile()) {
      const ext = path.extname(ent.name).toLowerCase();
      if (SKIP_EXTS.has(ext)) continue;
      fs.copyFileSync(s, d);
    }
  }
}

function findLatestHfSnapshot(repoFolderName) {
  const snapsDir = path.join(HF_CACHE, repoFolderName, 'snapshots');
  if (!fs.existsSync(snapsDir)) return null;
  const snaps = fs
    .readdirSync(snapsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(snapsDir, d.name));
  for (const s of snaps) {
    if (fs.existsSync(path.join(s, 'model.bin'))) return s;
  }
  return null;
}

function dirSizeMb(target) {
  let bytes = 0;
  if (!fs.existsSync(target)) return 0;
  const stack = [target];
  while (stack.length > 0) {
    const cur = stack.pop();
    const stat = fs.lstatSync(cur);
    if (stat.isDirectory()) {
      for (const n of fs.readdirSync(cur)) stack.push(path.join(cur, n));
    } else {
      bytes += stat.size;
    }
  }
  return bytes / 1048576;
}

function main() {
  const pyBaseDir = resolvePythonBaseDir();
  const sitePkgsSrc = process.env.SUMIKOTO_STT_SITE_PACKAGES || SUMIKOTO_VENV_SITE_PKGS;
  if (!pyBaseDir || !fs.existsSync(pyBaseDir) || !fs.existsSync(sitePkgsSrc)) {
    throw new Error(
      `No se encontró el runtime local de Python/faster-whisper. Ejecuta primero "npm run setup:stt:win" o define SUMIKOTO_PY_BASE y SUMIKOTO_STT_SITE_PACKAGES (revisado: ${sitePkgsSrc}).`,
    );
  }

  const hasOnnxAsr = fs.existsSync(path.join(sitePkgsSrc, 'onnx_asr'));
  console.log(
    `Preparando stt_runtime_win (100% offline: Python 3.11 + faster-whisper${hasOnnxAsr ? ' + onnx-asr' : ''} + tiny + base)...`,
  );
  console.log(`Fuente site-packages: ${sitePkgsSrc}`);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outPython, { recursive: true });
  fs.mkdirSync(outModels, { recursive: true });

  console.log('1/3 Copiando Python portable...');
  copyFilteredDir(pyBaseDir, outPython);

  console.log('2/3 Copiando paquetes STT en Lib/site-packages...');
  const dstSite = path.join(outPython, 'Lib', 'site-packages');
  copyFilteredDir(sitePkgsSrc, dstSite, true);

  console.log('3/3 Copiando modelos offline (tiny + base)...');
  for (const [shortName, repo] of [
    ['tiny', 'models--Systran--faster-whisper-tiny'],
    ['base', 'models--Systran--faster-whisper-base'],
  ]) {
    const snap = findLatestHfSnapshot(repo);
    if (!snap) {
      throw new Error(`No se encontró el modelo offline ${repo} en ${HF_CACHE}`);
    }
    const dstModel = path.join(outModels, shortName);
    fs.mkdirSync(dstModel, { recursive: true });
    for (const f of fs.readdirSync(snap)) {
      const s = path.join(snap, f);
      if (fs.statSync(s).isFile()) {
        fs.copyFileSync(s, path.join(dstModel, f));
      }
    }
    console.log(`  Modelo ${shortName}: ${dirSizeMb(dstModel).toFixed(1)} MB`);
  }

  console.log('4/4 Verificando imports críticos del runtime empaquetado...');
  const verifyPy = [
    'import faster_whisper, av, numpy, onnxruntime, truststore, colorama',
    'from huggingface_hub import snapshot_download, try_to_load_from_cache, hf_hub_download',
    hasOnnxAsr
      ? 'import onnx_asr, onnx_asr.models.cohere, onnx_asr.models.qwen'
      : 'pass',
    'print("STT_RUNTIME_VERIFY_OK")',
  ].join('; ');
  execFileSync(path.join(outPython, 'python.exe'), ['-c', verifyPy], { stdio: 'inherit' });

  console.log(`LISTO: ${outDir} (${dirSizeMb(outDir).toFixed(1)} MB total)`);
}

main();
