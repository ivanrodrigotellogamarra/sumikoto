const fs = require('fs');
const os = require('os');
const path = require('path');

async function afterPack(context) {
  if (!context || context.electronPlatformName !== 'win32') return;

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const src = path.join(localAppData, 'sumikoto_build_cache', 'stt_runtime_win');
  const required = [
    path.join(src, 'python', 'python.exe'),
    path.join(src, 'models', 'tiny', 'model.bin'),
    path.join(src, 'models', 'base', 'model.bin'),
  ];
  for (const reqFile of required) {
    if (!fs.existsSync(reqFile)) {
      throw new Error(
        `[afterPack] Falta componente requerido de Whisper offline: ${reqFile}. Ejecuta primero: npm run prepare:whisper:win`,
      );
    }
  }

  const dst = path.join(context.appOutDir, 'resources', 'stt_runtime');
  console.log(`[afterPack] Copiando stt_runtime offline (Whisper tiny + base) -> ${dst}`);
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
  console.log('[afterPack] stt_runtime offline incluido correctamente.');
}

afterPack.default = afterPack;
module.exports = afterPack;
