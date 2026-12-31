# AGENTS.md — Guía para asistentes de IA en SUMIKOTO

Lee este archivo **antes** de tocar código.
- Para el historial detallado, benchmarks medidos, pruebas ya realizadas y hoja de ruta viva, consulta [`docs/AI_HANDOFF_ROADMAP.md`](docs/AI_HANDOFF_ROADMAP.md).
- Para las **reglas visuales obligatorias**, los 5 temas y el **registro vivo de cosas rechazadas por el usuario (NO REPETIR)**, consulta [`docs/VISUAL_DESIGN_GUIDE.md`](docs/VISUAL_DESIGN_GUIDE.md) antes de tocar UI o CSS.

## 1. Propósito y alcance
- **SUMIKOTO** es una aplicación de escritorio multiplataforma (**macOS Apple Silicon** y **Windows**) para estudiar japonés con enfoque **español + japonés (ES + JP)**.
- Stack: **Electron 35** + **React 19** + **TypeScript 5.7** + **Vite 6** + **Vitest** + **Storybook 8** + worker persistente local de voz en Python (**Silero VAD ONNX** + `mlx-audio` / `mlx-whisper` / `onnx-asr` / `faster-whisper`).
- Licencia: GNU GPL v3.0 (`LICENSE`, `"license": "GPL-3.0-or-later"` en `package.json`).

## 2. Mapa rápido de arquitectura (SOLID)
- `src/types/` — contratos de dominio (`ai.ts`, `deck.ts`, `options.ts`, `platform.ts`, `profile.ts`, `srs.ts`, etc.).
- `src/platform/` — puertos (`ports.ts`) y adaptadores (`electronAdapter.ts`, `webDevAdapter.ts`).
- `src/storage/` — repositorios desacoplados (`optionsRepository`, `profileRepository`, `deckRepository`, `studyModesRepository`, `aiDataRepository`, `backupService`).
- `src/core/` — lógica pura (SRS en `srs.ts`, `aiTutor.ts`, `japaneseInput.ts`, `japaneseWordGloss.ts`, `deckImporter.ts`, etc.).
- `src/services/ai/` — catálogo y clientes IA/STT (`sttCatalog.ts`, `sttClient.ts`, adaptadores por proveedor, `pricingQuota.ts`, `webSearch.ts`).
- `src/services/audio/` — motor de audio y orquestación TTS.
- `src/features/` — módulos de UI (`ai-practice/`, `practice/`, `kana/`, `kanji/`, `grammar/`, `decks/`, `options/`, `profiles/`, `progress/`).
- `src/styles/modules/` — CSS modularizado (`01-` a `14-`) con soporte para los 5 temas (`sumie`, `dark`, `indigo_night`, `sakura-warm`, `pixel`).
- `electron/main.cjs` y `electron/main/` — `ipcHandlers.cjs`, `windowManager.cjs`, `subtitleOverlay.cjs`, `sttWorker.cjs`, `windowSpec.cjs`, `net.cjs`, `jaDict.cjs`, `webSearch.cjs`, `apkgParser.cjs`.
- `electron/stt_worker.py` — worker STT persistente con protocolo JSON-lines por `stdin`/`stdout`.
- `electron/subtitle_overlay.html` y `electron/subtitle_preload.cjs` — overlay flotante de subtítulos JP.
- `tests/python/test_stt_worker.py` — suite unitaria Python del worker STT.
- `scripts/prepare-whisper-win.cjs` y `scripts/electron-after-pack.cjs` — empaquetado offline de `tiny` + `base` en Windows.
- `.github/workflows/ci.yml` — CI (Node 22: `typecheck`, `lint`, `test`, `build`).

## 3. Reglas obligatorias y guardrails multiplataforma

### Calidad de código
- Mantener siempre **`npm run typecheck` en 0 errores** y **`npm run lint` en 0 errores y 0 warnings**.
- En macOS, trabajar con la capitalización exacta de la carpeta del repositorio (ej. `/Users/.../Works/sumikoto`, `W` mayúscula) para evitar fallos de caché en Vitest.
- No commitear artefactos generados (`dist/`, `release/`, `storybook-static/`, cachés de modelos).

### Worker Python (`electron/stt_worker.py`)
- **Compatibilidad Python 3.9+ obligatoria**: `npm run test:py` corre con el `python3` del sistema (puede ser 3.9). No usar sintaxis 3.10+ (`str | None`) en tiempo de ejecución ni imports obligatorios arriba de librerías opcionales.
- **Imports siempre lazy** para `mlx_whisper`, `mlx_audio`, `onnx_asr` y `ctypes` (Win32).
- **Higiene estricta de `stdout`**: `stdout` es exclusivamente protocolo JSON-lines. Envolver cualquier carga o inferencia de librerías externas en `contextlib.redirect_stdout(sys.stderr)`.
- **Regla de idiomas STT (ES + JP únicamente)**:
  - Modelos `japanese_only` (`kotoba`, `anime_whisper`) **bloquean español totalmente** (sin auxiliar ES, rechazan salida latina pura con `reason="japanese_only_model"`) y deben recibir `initial_prompt=None` y `without_timestamps=True` (si no, omiten el primer tramo).
  - Modelo `spanish_only` (`parakeet_es`) **bloquea japonés en micrófono/directo** y solo usa `jp_helper_wm` cuando `channel` es `screen_sub` o `practice`.
  - `auto` en modo `mixed` (y el arranque inicial) **solo** elige modelos bilingües ES + JP.
  - En `faster-whisper`, mantener `wm.spanish_only = False` porque siempre es multilingüe ES + JP.
- **Memoria en Apple Silicon 8 GB**: antes de cargar un modelo nuevo en `set_config`, ejecutar `del old_wm; gc.collect(); clear_mlx_memory()`. Nunca auto-seleccionar modelos pesados (`voxtral`, `cohere`, `qwen3_asr_large`) cuando `ram_gb <= 12`.
- **Windows offline**: respetar `SUMIKOTO_WHISPER_MODELS_DIR` (modelos `tiny` + `base` integrados por `afterPack`) y mantener la detección real de RAM con `GlobalMemoryStatusEx` (`ctypes`). Cuando un modelo es exclusivo de Mac MLX o requiere `onnx-asr`, reportar el fallback real vía `fallback_note` sin engañar a la UI.

### Ventana, overlay y seguridad
- Mantener separadas las ramas de `process.platform`:
  - **macOS (`darwin`)**: `titleBarStyle: 'hiddenInset'`, salir de fullscreen antes de `minimize()`, respetar `workArea`, click-through dinámico con `setIgnoreMouseEvents`.
  - **Windows (`win32`)**: `frame: false` en fullscreen/borderless, `showCustomWindowBar` en ventana, click-through nativo con `supportsNativeShape` (`win.setShape`).
- **Cifrado de API keys (`electron/main/ipcHandlers.cjs`)**: `ai_config.apiKey` se cifra en reposo con Electron `safeStorage`, manteniendo lectura compatible de claves legacy en texto plano. En macOS con firma ad-hoc, un rebuild puede invalidar el acceso al Keychain; ver el ítem P0 en `docs/AI_HANDOFF_ROADMAP.md`.
- **UI y estética visual**: lee [`docs/VISUAL_DESIGN_GUIDE.md`](docs/VISUAL_DESIGN_GUIDE.md). **Prohibido** usar `<select>` o `<datalist>` nativos del SO en `src/**/*.tsx`: usar siempre `SumiSelect` o `SumiCombobox` con portal dentro de `.viewport-shell`. En `Pixel Art` (`.theme-pixel`), todo control y menú lleva `border-radius: 0`. Reutilizar `STT_MODEL_CATALOG` / `STT_MODEL_FAMILIES` (`src/services/ai/sttCatalog.ts`) como única fuente de verdad para los selectores de voz (2 niveles: `Modelo` + `Rápido/Medio/Alto`).

## 4. Checklist de verificación antes de commitear o entregar
```bash
npm run test:py
# Si existe el venv STT Python 3.12 (macOS):
# "$HOME/Library/Application Support/sumikoto/stt_venv/bin/python3" -m unittest discover -s tests/python -v
node --check electron/main.cjs
node --check electron/preload.cjs
node --check electron/main/ipcHandlers.cjs
node --check electron/main/windowManager.cjs
node --check electron/main/subtitleOverlay.cjs
node --check electron/main/sttWorker.cjs
npm run typecheck
npm run lint
npm test
npm run build
```

### Empaquetado local por plataforma
- **macOS arm64**:
  ```bash
  npx electron-builder --mac dir --arm64
  rm -rf /Applications/SUMIKOTO.app
  cp -R release/mac-arm64/SUMIKOTO.app /Applications/SUMIKOTO.app
  xattr -cr /Applications/SUMIKOTO.app
  codesign --force --deep --sign - /Applications/SUMIKOTO.app
  codesign -dvv /Applications/SUMIKOTO.app
  ```
- **Windows**:
  ```bash
  # Solo si aún no existe el caché offline tiny + base:
  npm run prepare:whisper:win
  # Portable (.exe) o instalador:
  npm run build:exe
  # npm run build:win:setup
  ```
  Los datos del usuario (`saves/`, perfiles, SRS, `ai_config.json`) viven en `%APPDATA%\sumikoto\saves\` (Windows) o `~/Library/Application Support/sumikoto/saves/` (macOS), separados del ejecutable.

## 5. Protocolo de continuidad entre PCs
Al completar un bloque relevante de cambios, tests o decisiones técnicas:
1. Actualiza la sección de **Estado actual verificado** y el **Historial reciente** en [`docs/AI_HANDOFF_ROADMAP.md`](docs/AI_HANDOFF_ROADMAP.md).
2. Marca como hechos los ítems completados de la hoja de ruta y anota nuevos hallazgos o descartes en la sección de **Lecciones aprendidas**.
3. Si el usuario **rechaza algo visual, señala un fallo de UX o corrige una preferencia**, añade en el mismo turno una entrada **`R-XX`** en [`docs/VISUAL_DESIGN_GUIDE.md`](docs/VISUAL_DESIGN_GUIDE.md) §4 (y un test guardia si aplica) para no volver a repetirlo.
4. Ejecuta el checklist completo antes de pushear a `main`.
