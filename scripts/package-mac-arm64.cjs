const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const JSZip = require('jszip');

const ELECTRON_VERSION = '35.7.5';
const ELECTRON_URL = `https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-darwin-arm64.zip`;
const APP_VERSION = '1.0.0';
const ROOT_FOLDER = 'SUMIKOTO-macOS-AppleSilicon';
const APP_NAME = 'SUMIKOTO.app';
const ZIP_NAME = `SUMIKOTO-${APP_VERSION}-macOS-AppleSilicon.zip`;

const PY_STANDALONE_FILE = 'cpython-3.12.16+20261215-aarch64-apple-darwin-install_only_stripped.tar.gz';
const PY_STANDALONE_URL = `https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz`;

// Versiones compatibles verificadas contra faster-whisper==1.2.1 (tokenizers<1,>=0.13)
const MAC_WHISPER_WHEELS = [
  { name: 'faster-whisper', version: '1.2.1' },
  { name: 'ctranslate2', version: '4.9.5' },
  { name: 'onnxruntime', version: '1.32.0' },
  { name: 'tokenizers', version: '0.23.3' },
  { name: 'av', version: '19.1.0' },
  { name: 'numpy', version: '2.6.0' },
  { name: 'pyyaml', version: '6.0.5' },
  { name: 'huggingface-hub', version: '0.36.2' },
  { name: 'hf-xet', version: '1.8.0' },
  { name: 'flatbuffers', version: null },
  { name: 'protobuf', version: null },
  { name: 'packaging', version: null },
  { name: 'tqdm', version: null },
  { name: 'filelock', version: null },
  { name: 'fsspec', version: null },
  { name: 'typing-extensions', version: null },
  { name: 'requests', version: null },
  { name: 'urllib3', version: null },
  { name: 'idna', version: null },
  { name: 'certifi', version: null },
  { name: 'charset-normalizer', version: null },
  { name: 'coloredlogs', version: null },
  { name: 'humanfriendly', version: null },
  { name: 'sympy', version: null },
  { name: 'mpmath', version: null },
];

const projectRoot = path.resolve(__dirname, '..');
const appAsarPath = path.join(projectRoot, 'release', 'win-unpacked', 'resources', 'app.asar');
const sttWorkerPath = path.join(
  projectRoot,
  'release',
  'win-unpacked',
  'resources',
  'app.asar.unpacked',
  'electron',
  'stt_worker.py',
);
const icnsPath = path.join(projectRoot, 'public', 'assets', 'sumikoto.icns');
const releaseZipPath = path.join(projectRoot, 'release', ZIP_NAME);
const desktopDir = path.join(os.homedir(), 'Desktop');
const desktopZipPath = path.join(desktopDir, ZIP_NAME);

const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const cacheDir = path.join(localAppData, 'sumikoto_build_cache');
const macSttCacheDir = path.join(cacheDir, 'mac_stt_cache');
const macWheelCacheDir = path.join(macSttCacheDir, 'wheels');
const winModelsDir = path.join(cacheDir, 'stt_runtime_win', 'models');
const cachedElectronZip = path.join(cacheDir, `electron-v${ELECTRON_VERSION}-darwin-arm64.zip`);
const cachedPyTarGz = path.join(macSttCacheDir, PY_STANDALONE_FILE);

function downloadWithRedirects(url, destPath, label, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'SUMIKOTO-Builder/1.0' } },
      (res) => {
        const status = res.statusCode || 0;
        const loc = res.headers.location;
        if (loc && [301, 302, 303, 307, 308].includes(status) && redirectsLeft > 0) {
          res.resume();
          const next = new URL(loc, url).toString();
          downloadWithRedirects(next, destPath, label, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        if (status !== 200) {
          res.resume();
          reject(new Error(`HTTP ${status} al descargar ${url}`));
          return;
        }
        const total = Number(res.headers['content-length']) || 0;
        let received = 0;
        let lastPct = -1;
        const tmpPath = `${destPath}.part`;
        const file = fs.createWriteStream(tmpPath);
        res.on('data', (chunk) => {
          received += chunk.length;
          if (total > 0 && label) {
            const pct = Math.floor((received / total) * 100);
            if (pct >= lastPct + 25 || pct === 100) {
              lastPct = pct;
              console.log(`  Descargando ${label}: ${pct}% (${(received / 1048576).toFixed(1)} MB)`);
            }
          }
        });
        res.pipe(file);
        file.on('finish', () => {
          file.close(() => {
            fs.renameSync(tmpPath, destPath);
            resolve(destPath);
          });
        });
        file.on('error', (err) => {
          file.close(() => {
            try { fs.unlinkSync(tmpPath); } catch {}
            reject(err);
          });
        });
      },
    );
    req.on('error', reject);
  });
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'SUMIKOTO-Builder/1.0' } }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} al consultar ${url}`));
          return;
        }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });
}

function selectCompatibleMacWheel(files) {
  const whls = (files || []).filter((f) => typeof f.filename === 'string' && f.filename.endsWith('.whl'));
  // Prioridad: cp312 macosx arm64 -> abi3 macosx arm64 -> py3-none-any -> py2.py3-none-any
  return (
    whls.find((f) => /cp312-cp312-macosx_.*arm64\.whl$/i.test(f.filename)) ||
    whls.find((f) => /cp312-abi3-macosx_.*arm64\.whl$/i.test(f.filename)) ||
    whls.find((f) => /cp3(?:1[012]|[89])-abi3-macosx_.*arm64\.whl$/i.test(f.filename)) ||
    whls.find((f) => /py3-none-any\.whl$/i.test(f.filename)) ||
    whls.find((f) => /py2\.py3-none-any\.whl$/i.test(f.filename)) ||
    null
  );
}

async function ensureMacWheels() {
  fs.mkdirSync(macWheelCacheDir, { recursive: true });
  const resolvedPaths = [];

  for (const spec of MAC_WHISPER_WHEELS) {
    const apiUrl = spec.version
      ? `https://pypi.org/pypi/${spec.name}/${spec.version}/json`
      : `https://pypi.org/pypi/${spec.name}/json`;
    const meta = await fetchJson(apiUrl);
    const chosen = selectCompatibleMacWheel(meta.urls);
    if (!chosen) {
      throw new Error(
        `No hay wheel compatible macOS arm64 (cp312/abi3 o py3-none-any) para ${spec.name}${spec.version ? `==${spec.version}` : ''}`,
      );
    }
    const localPath = path.join(macWheelCacheDir, chosen.filename);
    if (!fs.existsSync(localPath) || fs.statSync(localPath).size < 1024) {
      await downloadWithRedirects(chosen.url, localPath, `${chosen.filename}`);
    }
    resolvedPaths.push({ pkg: spec.name, filename: chosen.filename, localPath });
  }
  return resolvedPaths;
}

function readTarString(buf, start, len) {
  let end = start;
  const max = start + len;
  while (end < max && buf[end] !== 0) end += 1;
  return buf.slice(start, end).toString('utf8');
}

function parsePaxRecords(paxBuf) {
  const out = {};
  const text = paxBuf.toString('utf8');
  let i = 0;
  while (i < text.length) {
    const sp = text.indexOf(' ', i);
    if (sp < 0) break;
    const len = Number(text.slice(i, sp));
    if (!Number.isFinite(len) || len <= 0) break;
    const rec = text.slice(sp + 1, i + len - 1);
    const eq = rec.indexOf('=');
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    i += len;
  }
  return out;
}

function shouldSkipPythonTarPath(relPath) {
  const clean = relPath.replace(/\\/g, '/');
  if (!clean || clean === '.') return true;
  if (/(^|\/)(__pycache__|test|tests|idlelib|tkinter|turtledemo|ensurepip|pip)(\/|$)/.test(clean)) {
    return true;
  }
  if (/\.(pyc|pyo)$/i.test(clean)) return true;
  return false;
}

function addPythonTarGzToZip(tarGzPath, outZip, destPrefix) {
  console.log(`Extrayendo ${path.basename(tarGzPath)} en memoria (preservando enlaces UNIX)...`);
  const tarBuf = zlib.gunzipSync(fs.readFileSync(tarGzPath));
  let offset = 0;
  let paxHeaders = {};
  let gnuLongName = null;
  let gnuLongLink = null;
  let added = 0;
  let symlinks = 0;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    // Fin del archivo tar: bloque vacío
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (header[i] !== 0) { allZero = false; break; }
    }
    if (allZero) break;

    const rawName = readTarString(header, 0, 100);
    const modeRaw = readTarString(header, 100, 8).trim();
    const sizeRaw = readTarString(header, 124, 12).trim();
    const typeFlag = String.fromCharCode(header[156] || 0);
    const rawLink = readTarString(header, 157, 100);
    const magic = readTarString(header, 257, 6);
    const prefix = magic.startsWith('ustar') ? readTarString(header, 345, 155) : '';

    const size = parseInt(sizeRaw || '0', 8) || 0;
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    const nextOffset = dataStart + Math.ceil(size / 512) * 512;

    if (typeFlag === 'x') {
      paxHeaders = { ...paxHeaders, ...parsePaxRecords(tarBuf.subarray(dataStart, dataEnd)) };
      offset = nextOffset;
      continue;
    }
    if (typeFlag === 'g') {
      // Ignorar cabecera global PAX
      offset = nextOffset;
      continue;
    }
    if (typeFlag === 'L') {
      gnuLongName = tarBuf.subarray(dataStart, dataEnd).toString('utf8').replace(/\0+$/, '');
      offset = nextOffset;
      continue;
    }
    if (typeFlag === 'K') {
      gnuLongLink = tarBuf.subarray(dataStart, dataEnd).toString('utf8').replace(/\0+$/, '');
      offset = nextOffset;
      continue;
    }

    let entryName = paxHeaders.path || gnuLongName || (prefix ? `${prefix}/${rawName}` : rawName);
    let linkName = paxHeaders.linkpath || gnuLongLink || rawLink;
    paxHeaders = {};
    gnuLongName = null;
    gnuLongLink = null;

    entryName = entryName.replace(/^\.\//, '').replace(/\\/g, '/');
    // python-build-standalone empaca bajo python/...
    const rel = entryName.startsWith('python/') ? entryName.slice('python/'.length) : entryName;
    const perm = parseInt(modeRaw || '0', 8) & 0o7777;

    if (!rel || shouldSkipPythonTarPath(rel)) {
      offset = nextOffset;
      continue;
    }

    const zipEntryPath = `${destPrefix}/${rel}`.replace(/\/+/g, '/');

    if (typeFlag === '5' || rel.endsWith('/')) {
      outZip.file(zipEntryPath.replace(/\/$/, ''), null, {
        dir: true,
        unixPermissions: 0o40000 | (perm || 0o755),
      });
    } else if (typeFlag === '2') {
      outZip.file(zipEntryPath, Buffer.from(linkName, 'utf8'), {
        unixPermissions: 0o120777,
      });
      symlinks += 1;
      added += 1;
    } else if (typeFlag === '0' || typeFlag === '\0') {
      const fileBuf = Buffer.from(tarBuf.subarray(dataStart, dataEnd));
      const isExec = (perm & 0o111) !== 0 || rel.startsWith('bin/') || /\.(dylib|so)(\.|$)/i.test(rel);
      outZip.file(zipEntryPath, fileBuf, {
        unixPermissions: 0o100000 | (isExec ? 0o755 : perm || 0o644),
      });
      added += 1;
    }

    offset = nextOffset;
  }

  console.log(`  Python 3.12 arm64 agregado: ${added} archivos (${symlinks} enlaces simbólicos).`);
}

function shouldSkipWheelEntry(name) {
  const norm = name.replace(/\\/g, '/');
  if (/(^|\/)(__pycache__|test|tests)(\/|$)/.test(norm)) return true;
  if (/\.(pyc|pyo)$/i.test(norm)) return true;
  // Mantener solo METADATA dentro de .dist-info para que importlib.metadata funcione sin bloat
  const distInfoMatch = norm.match(/^([^/]+\.dist-info)\/(.+)$/);
  if (distInfoMatch && distInfoMatch[2] !== 'METADATA') return true;
  // Omitir .data/scripts innecesarios
  if (/^[^/]+\.data\//.test(norm)) return true;
  return false;
}

async function addWheelsToZip(wheelInfos, outZip, sitePackagesPrefix) {
  console.log(`Insertando ${wheelInfos.length} wheels macOS arm64 en site-packages...`);
  let totalFiles = 0;
  for (const w of wheelInfos) {
    const buf = fs.readFileSync(w.localPath);
    const wz = await JSZip.loadAsync(buf);
    for (const entry of Object.values(wz.files)) {
      if (entry.dir) continue;
      if (shouldSkipWheelEntry(entry.name)) continue;
      const content = await entry.async('nodebuffer');
      const isNative = /\.(so|dylib)(\.|$)/i.test(entry.name);
      const dest = `${sitePackagesPrefix}/${entry.name.replace(/\\/g, '/')}`;
      outZip.file(dest, content, {
        unixPermissions: isNative ? 0o100755 : 0o100644,
      });
      totalFiles += 1;
    }
  }
  console.log(`  site-packages completado: ${totalFiles} archivos.`);
}

function addOfflineModelsToZip(modelsSrcDir, outZip, destPrefix) {
  for (const modelName of ['tiny', 'base']) {
    const srcModel = path.join(modelsSrcDir, modelName);
    if (!fs.existsSync(path.join(srcModel, 'model.bin'))) {
      throw new Error(
        `Falta el modelo offline ${modelName} en ${srcModel}. Ejecuta primero: npm run prepare:whisper:win`,
      );
    }
    let bytes = 0;
    for (const f of fs.readdirSync(srcModel)) {
      const full = path.join(srcModel, f);
      if (!fs.statSync(full).isFile()) continue;
      const data = fs.readFileSync(full);
      bytes += data.length;
      outZip.file(`${destPrefix}/${modelName}/${f}`, data, {
        unixPermissions: 0o100644,
      });
    }
    console.log(`  Modelo offline ${modelName} incluido (${(bytes / 1048576).toFixed(1)} MB).`);
  }
}

function setPlistStringKey(plistXml, key, value) {
  const escaped = value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const keyRe = new RegExp(`(<key>${key}</key>\\s*<string>)([\\s\\S]*?)(</string>)`);
  if (keyRe.test(plistXml)) {
    return plistXml.replace(keyRe, `$1${escaped}$3`);
  }
  const insertAt = plistXml.lastIndexOf('</dict>');
  if (insertAt < 0) {
    throw new Error('Info.plist inválido: falta </dict>.');
  }
  return `${plistXml.slice(0, insertAt)}\t<key>${key}</key>\n\t<string>${escaped}</string>\n${plistXml.slice(insertAt)}`;
}

function patchInfoPlist(rawXml) {
  let xml = rawXml;
  xml = setPlistStringKey(xml, 'CFBundleDisplayName', 'SUMIKOTO');
  xml = setPlistStringKey(xml, 'CFBundleName', 'SUMIKOTO');
  xml = setPlistStringKey(xml, 'CFBundleIdentifier', 'com.sumikoto.tool');
  xml = setPlistStringKey(xml, 'CFBundleShortVersionString', APP_VERSION);
  xml = setPlistStringKey(xml, 'CFBundleVersion', APP_VERSION);
  xml = setPlistStringKey(xml, 'CFBundleIconFile', 'sumikoto.icns');
  xml = setPlistStringKey(
    xml,
    'NSMicrophoneUsageDescription',
    'SUMIKOTO necesita acceso al micrófono para el dictado y las llamadas de práctica en japonés.',
  );
  xml = setPlistStringKey(
    xml,
    'NSCameraUsageDescription',
    'SUMIKOTO necesita acceso a la cámara si eliges compartir tu cámara durante una llamada con la IA.',
  );
  xml = setPlistStringKey(
    xml,
    'NSScreenCaptureUsageDescription',
    'SUMIKOTO necesita permiso para capturar la pantalla y el audio del sistema si compartes pantalla o usas subtítulos en vivo.',
  );
  return xml;
}

const INSTALL_COMMAND = `#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
SRC_APP="$DIR/SUMIKOTO.app"
DEST_APP="/Applications/SUMIKOTO.app"

echo "================================================="
echo "  Instalador de SUMIKOTO (macOS M1–M4 + Whisper)"
echo "================================================="
echo ""

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Este instalador debe ejecutarse en una Mac (macOS)."
  exit 1
fi

if [[ ! -d "$SRC_APP" ]]; then
  echo "Error: no se encontró SUMIKOTO.app junto a este instalador."
  echo "Asegúrate de descomprimir todo el archivo .zip antes de ejecutarlo."
  exit 1
fi

echo "1/5 Quitando cuarentena de macOS..."
xattr -cr "$SRC_APP" 2>/dev/null || true

echo "2/5 Instalando SUMIKOTO en /Applications..."
if [[ -d "$DEST_APP" ]]; then
  rm -rf "$DEST_APP" 2>/dev/null || sudo rm -rf "$DEST_APP"
fi
if ditto "$SRC_APP" "$DEST_APP" 2>/dev/null; then
  :
else
  echo "Se requieren permisos de administrador para copiar a /Applications:"
  sudo ditto "$SRC_APP" "$DEST_APP"
fi

echo "3/5 Ajustando permisos del motor de voz offline (Whisper)..."
PY_BIN="$DEST_APP/Contents/Resources/stt_runtime/python/bin"
if [[ -d "$PY_BIN" ]]; then
  chmod +x "$PY_BIN"/* 2>/dev/null || sudo chmod +x "$PY_BIN"/* 2>/dev/null || true
fi

echo "4/5 Quitando cuarentena y aplicando firma local (ad-hoc) para Apple Silicon..."
echo "    (Firmar el entorno offline de Whisper puede tardar entre 15 y 30 segundos...)"
xattr -cr "$DEST_APP" 2>/dev/null || sudo xattr -cr "$DEST_APP" 2>/dev/null || true
if command -v codesign >/dev/null 2>&1; then
  codesign --force --deep --sign - "$DEST_APP" 2>/dev/null || sudo codesign --force --deep --sign - "$DEST_APP"
fi

echo "5/5 Abriendo SUMIKOTO..."
open "$DEST_APP"
echo ""
echo "¡Listo! SUMIKOTO quedó instalado en tu carpeta Aplicaciones con Whisper offline."
`;

const README_MAC = `SUMIKOTO ${APP_VERSION} — Instalador para macOS (Apple Silicon M1 / M2 / M3 / M4)
====================================================================

INCLUYE WHISPER 100% OFFLINE (modelos tiny y base + Silero VAD).
No necesitas instalar Python, Node.js ni descargar nada adicional.

REQUISITOS:
- Mac con chip Apple Silicon (M1, M2, M3 o M4).
- macOS 13 Ventura o superior para capturar audio del sistema en subtítulos en vivo.

CÓMO INSTALAR:
1. Copia este archivo ZIP a tu Mac y haz doble clic para descomprimirlo.
2. Abre la carpeta "SUMIKOTO-macOS-AppleSilicon" y haz clic derecho en
   "Instalar SUMIKOTO.command" -> "Abrir" -> "Abrir".
   (Si macOS bloquea el script por seguridad la primera vez, ve a
   Ajustes del Sistema -> Privacidad y seguridad -> "Abrir igualmente".)
3. El instalador copiará SUMIKOTO.app a /Applications, ajustará permisos de
   Whisper offline, quitará la cuarentena, aplicará la firma local para Apple
   Silicon (puede tardar 15–30 segundos) y abrirá la app.

PERMISOS PARA SUBTÍTULOS EN VIVO (AUDIO DEL SISTEMA):
- Ve a Ajustes del Sistema -> Privacidad y seguridad -> Grabación de pantalla
  y audio del sistema, y activa el interruptor de SUMIKOTO (y reinicia la app).
`;

async function main() {
  if (!fs.existsSync(appAsarPath)) {
    throw new Error(`Falta ${appAsarPath}. Ejecuta primero: npm run build:win:setup`);
  }
  if (!fs.existsSync(icnsPath)) {
    throw new Error(`Falta ${icnsPath}. Ejecuta primero: node scripts/generate-icns.cjs`);
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(macSttCacheDir, { recursive: true });

  if (!fs.existsSync(cachedElectronZip) || fs.statSync(cachedElectronZip).size < 50 * 1024 * 1024) {
    console.log(`Descargando runtime oficial de Electron v${ELECTRON_VERSION} (macOS arm64)...`);
    await downloadWithRedirects(ELECTRON_URL, cachedElectronZip, 'Electron macOS arm64');
  } else {
    console.log(`Usando Electron en caché: ${cachedElectronZip}`);
  }

  if (!fs.existsSync(cachedPyTarGz) || fs.statSync(cachedPyTarGz).size < 10 * 1024 * 1024) {
    console.log(`Descargando Python 3.12.16 standalone para macOS arm64...`);
    await downloadWithRedirects(PY_STANDALONE_URL, cachedPyTarGz, 'Python 3.12 macOS arm64');
  } else {
    console.log(`Usando Python 3.12 en caché: ${cachedPyTarGz}`);
  }

  console.log('Resolviendo/descargando wheels compatibles macOS arm64 para faster-whisper 1.2.1...');
  const wheelInfos = await ensureMacWheels();

  console.log('Leyendo Electron darwin-arm64 zip...');
  const electronBuf = fs.readFileSync(cachedElectronZip);
  const srcZip = await JSZip.loadAsync(electronBuf);
  const outZip = new JSZip();

  outZip.folder(ROOT_FOLDER);

  const entries = Object.values(srcZip.files);
  let copiedCount = 0;
  let symlinkCount = 0;

  for (const entry of entries) {
    if (!entry.name.startsWith('Electron.app/')) continue;
    if (entry.name === 'Electron.app/Contents/Resources/default_app.asar') continue;
    if (entry.name === 'Electron.app/Contents/Resources/electron.icns') continue;
    if (entry.name.includes('/_CodeSignature/') || entry.name.endsWith('/_CodeSignature')) continue;

    const rel = entry.name.slice('Electron.app/'.length);
    const destName = `${ROOT_FOLDER}/${APP_NAME}/${rel}`;
    const mode = entry.unixPermissions;

    if (entry.dir) {
      outZip.file(destName, null, { dir: true, unixPermissions: mode ?? 0o40755 });
      continue;
    }

    const isSymlink = typeof mode === 'number' && (mode & 0o170000) === 0o120000;
    const rawBuf = await entry.async('nodebuffer');

    if (isSymlink) {
      symlinkCount += 1;
      outZip.file(destName, rawBuf, { unixPermissions: mode });
      copiedCount += 1;
      continue;
    }

    if (rel === 'Contents/Info.plist') {
      const patched = patchInfoPlist(rawBuf.toString('utf8'));
      outZip.file(destName, Buffer.from(patched, 'utf8'), { unixPermissions: mode ?? 0o100644 });
      copiedCount += 1;
      continue;
    }

    outZip.file(destName, rawBuf, { unixPermissions: mode ?? 0o100644 });
    copiedCount += 1;
  }

  // Insertar app.asar, icono sumikoto.icns, y stt_worker.py desempaquetado
  outZip.file(`${ROOT_FOLDER}/${APP_NAME}/Contents/Resources/app.asar`, fs.readFileSync(appAsarPath), {
    unixPermissions: 0o100644,
  });
  outZip.file(`${ROOT_FOLDER}/${APP_NAME}/Contents/Resources/sumikoto.icns`, fs.readFileSync(icnsPath), {
    unixPermissions: 0o100644,
  });
  if (fs.existsSync(sttWorkerPath)) {
    outZip.file(
      `${ROOT_FOLDER}/${APP_NAME}/Contents/Resources/app.asar.unpacked/electron/stt_worker.py`,
      fs.readFileSync(sttWorkerPath),
      { unixPermissions: 0o100644 },
    );
  }

  // Insertar runtime Whisper 100% offline para Apple Silicon
  const sttRuntimePrefix = `${ROOT_FOLDER}/${APP_NAME}/Contents/Resources/stt_runtime`;
  addPythonTarGzToZip(cachedPyTarGz, outZip, `${sttRuntimePrefix}/python`);
  await addWheelsToZip(wheelInfos, outZip, `${sttRuntimePrefix}/python/lib/python3.12/site-packages`);
  addOfflineModelsToZip(winModelsDir, outZip, `${sttRuntimePrefix}/models`);

  // Insertar instalador .command (LF estricto + ejecutable 0o100755) y LEEME
  const cmdLf = INSTALL_COMMAND.replace(/\r\n/g, '\n');
  outZip.file(`${ROOT_FOLDER}/Instalar SUMIKOTO.command`, Buffer.from(cmdLf, 'utf8'), {
    unixPermissions: 0o100755,
  });
  outZip.file(`${ROOT_FOLDER}/LEEME-MAC.txt`, Buffer.from(README_MAC.replace(/\r\n/g, '\n'), 'utf8'), {
    unixPermissions: 0o100644,
  });

  console.log(
    `Empaquetando ${ZIP_NAME} (${copiedCount} entradas de Electron, ${symlinkCount} symlinks Electron + Whisper offline)...`,
  );

  await new Promise((resolve, reject) => {
    const outStream = fs.createWriteStream(releaseZipPath);
    outZip
      .generateNodeStream({
        type: 'nodebuffer',
        platform: 'UNIX',
        streamFiles: true,
        compression: 'DEFLATE',
        compressionOptions: { level: 5 },
      })
      .pipe(outStream);
    outStream.on('finish', resolve);
    outStream.on('error', reject);
  });

  const stat = fs.statSync(releaseZipPath);
  console.log(`ZIP creado en release: ${releaseZipPath} (${(stat.size / 1048576).toFixed(2)} MB)`);

  fs.mkdirSync(desktopDir, { recursive: true });
  fs.copyFileSync(releaseZipPath, desktopZipPath);
  const deskStat = fs.statSync(desktopZipPath);
  console.log(`Copiado al escritorio: ${desktopZipPath} (${(deskStat.size / 1048576).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error('Error empaquetando macOS Apple Silicon:', err);
  process.exit(1);
});
