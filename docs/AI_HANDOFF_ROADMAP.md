# SUMIKOTO — Estado, Pruebas y Hoja de Ruta para Continuidad entre PCs

Este documento sirve como **memoria técnica viva** dentro del repositorio para que cualquier asistente de IA o desarrollador que clone/actualice SUMIKOTO en una PC nueva (Windows o macOS) sepa exactamente **qué ya está hecho, qué pruebas pasan, qué se midió, qué NO conviene repetir y cuál es la hoja de ruta**.

> **Instrucciones rápidas**: lee primero [`../AGENTS.md`](../AGENTS.md) para las reglas y comandos obligatorios.

---

## 1. Estado actual verificado

- **Rama principal**: `main` (último commit de código verificado: **`0d92fb2`**).
- **Rama histórica**: `refactor/solid-tests-storybook` se conserva en `5d56bc4` (todo su contenido ya fue fusionado por fast-forward a `main`).
- **Suites de verificación (baseline `0d92fb2`)**:
  - `npm run test:py` (Python 3.9 sistema): **38/38 OK**
  - `tests/python/test_stt_worker.py` (`stt_venv` Python 3.12 en macOS): **38/38 OK** *(última corrida completa de venv en `10fc393`; `0d92fb2` no modificó `electron/stt_worker.py`)*
  - `node --check` sobre `electron/*.cjs` y `electron/main/*.cjs`: **OK**
  - `npm run typecheck`: **0 errores**
  - `npm run lint`: **0 errores, 0 warnings**
  - `npm test` (Vitest): **57/57 archivos, 292/292 tests OK**
  - `npm run build` (Vite 6): **OK**, sin warnings de chunk
    - Bundle inicial `dist/assets/index-*.js`: **487.81 kB** (`141.55 kB` gzip) — bajó **−62.6%** respecto a los **1,305.97 kB** (`389.68 kB` gzip) previos gracias a `React.lazy`.
    - Modales pesados cargados bajo demanda: `AiPracticeModal` (~295.7 kB), `PracticeModal` (~151.4 kB), `ImportDeckModal` (~60.6 kB), `OptionsModal` (~33.1 kB), `KanjiModal` (~29.6 kB), `KanaModal` (~27.9 kB).
  - CI en GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)): ejecuta Node 22 (`npm ci`, `typecheck`, `lint`, `test`, `build`).

---

## 2. Qué ya está implementado y validado

### Arquitectura, calidad y seguridad
- Refactorización SOLID completa (repositorios en `src/storage/`, puertos/adaptadores en `src/platform/`, servicios en `src/services/ai/` y `src/services/audio/`, módulos de `electron/main/`).
- Pruebas unitarias en Vitest + pruebas unitarias Python + stories base de Storybook.
- Cifrado en reposo de `ai_config.apiKey` con Electron `safeStorage` (`apiKeyEncrypted`) manteniendo compatibilidad con claves legacy en texto plano (`electron/main/ipcHandlers.cjs`, `src/test/electronMain.test.ts`).
- Licencia propietaria bilingüe (`LICENSE`) y `"license": "UNLICENSED"` en `package.json`.
- Code-splitting real con `React.lazy` + `<Suspense>` para los 10 modales en `src/App.tsx`.

### Experiencia de escritorio (macOS + Windows)
- **macOS (`darwin`)**: ventana nativa con `titleBarStyle: 'hiddenInset'` (semáforo nativo), salida automática de fullscreen antes de `minimize()`, respeto de `workArea` (barra de menús y Dock), `.mac-titlebar-drag-strip`, overlay posicionado sobre el Dock (`bottomMargin = 115`) y arrastre multi-monitor.
- **Windows (`win32`)**: preservación completa de `frame: false` / barra custom (`showCustomWindowBar`), overlay con región click-through nativa (`supportsNativeShape` / `win.setShape`) y soporte para runtime empaquetado offline (`tiny` + `base` vía `SUMIKOTO_WHISPER_MODELS_DIR`).
- **Modo navegador / web**: opciones solo-Electron (`Ventana`, `Sin bordes`, `Resolución`) deshabilitadas explícitamente en `ScreenChapter.tsx`.

### Subtítulos en vivo y audio
- Confirmación de prefijo estable **`LocalAgreement-2`** (`LocalAgreementBuffer`).
- Filtro pasa-bajos anti-aliasing **7.2 kHz** (`BiquadFilterNode`) + `audioCtx.resume()` + `<audio muted>` sink en `useLiveSubtitles.ts`.
- Detección y filtrado de música/BGM y fugas de `initial_prompt` (listas de palabras separadas por comas).
- Toggle persistente **`Historial ON/OFF`** (`callSubHistoryRecordOn`) y rediseño visual de `SubtitleHistoryModal` y `GeneratedDeckCard` en los 5 temas.
- Voz larga en llamada (`max_samples = 45s`, ventana peek deslizante de 6 s).
- Avisos multiplataforma (sin referencias fijas a macOS ni nombres viejos de modelo).

### Pipeline STT local (ES + JP únicamente)
- **Catálogo unificado de 13 modos agrupados en 8 familias** (`src/services/ai/sttCatalog.ts`) con selector visual de **2 niveles** (`Modelo` + botones `Rápido | Medio | Alto`) en `AiSidebar`, `AiSetupWizard` y `AiPillComposer`:
  - `Automático` (`auto`, valor por defecto — seguro en ≤ 12 GB RAM, solo bilingües en modo `mixed`)
  - `Whisper` (`Rápido`: `base`, `Medio`: `small`, `Alto`: `large-v3-turbo`; legacy `deep`: `medium`)
  - `Cohere Transcribe 2` (`Rápido`: Nano ~540 MB, `Alto`: 2B ~2.45 GB) — MLX Audio en Mac
  - `Qwen3-ASR` (`Rápido`: 0.6B ~960 MB, `Alto`: 1.7B 4-bit ~1.53 GB) — MLX Audio en Mac
  - `Anime-Whisper` (solo JP anime/juegos, bloquea ES) — MLX Whisper o CT2 int8 CPU
  - `Kotoba v2.0` (solo JP hablado real, bloquea ES) — MLX Whisper o CT2 faster CPU
  - `Parakeet TDT 0.6B v3` (solo ES en voz CPU ONNX ~630 MB; subtítulos JP vía auxiliar)
  - `Voxtral 4B Realtime` (~3.0 GB RAM 4-bit, excluido de `auto` en ≤ 12 GB) — MLX Audio en Mac
- **Bloqueo estricto de idioma**:
  - En modelos solo JP (`kotoba`, `anime_whisper`), se bloquea el español completamente (evita que decir `おはよう` se transcriba como `"ojayou"`).
  - En `parakeet_es`, el micrófono queda bloqueado a español.
- **Compatibilidad Windows verificada por código y tests simulados**:
  - Detección real de RAM con `GlobalMemoryStatusEx` (`ctypes`).
  - Detección de modelos offline empaquetados (`SUMIKOTO_WHISPER_MODELS_DIR` → `fast`/`base` en `auto` sin intentar descargar).
  - Fallback honesto cuando falta MLX Audio / `onnx-asr` (`fallback_note`: `Solo Mac MLX → ...` / `Requiere onnx-asr → ...`).
- **Nota de estado real por plataforma**:
  - **Windows nativo hoy**: `Automático`, `Whisper`, `Kotoba v2.0`, `Anime-Whisper` (CPU int8) y `Parakeet TDT` (si `onnx-asr` está instalado).
  - **Solo Apple Silicon (`mlx-audio`) hoy**: `Qwen3-ASR`, `Cohere 2`, `Voxtral 4B` (en Windows caen a `faster-whisper` CPU automáticamente).

### UI de Práctica IA, Práctica y SRS
- Barra lateral (`AiSidebar.tsx`) con encabezado y `Nuevo chat` fijos, cuerpo scrolleable (`.ai-sidebar-scroll`) y 2 acordeones plegados por defecto (`Respuesta y voz` y `Ajustes y uso`).
- Etiqueta `Buscar web` (antes `Online/Offline`) para no confundir con modelos locales.
- Sincronización de `draftConfig.sttQuality` y selección inmediata del perfil recién creado (`ProfilesModal.tsx`).
- Fix SRS de primera aparición (`src/core/srs.ts`, `src/features/practice/practiceUtils.ts`): fallar una intro marca `trouble`, incrementa `wrongCount` / `lapses` y ajusta `difficulty`.
- Cambio de modo en mitad de una sesión de práctica sin perder progreso, racha ni tarjeta actual, más barra de progreso superior (`PracticeModal.tsx`).
- Cursores SVG reales para tamaños pequeño/grande (`01-fonts-and-base.css`), input oculto IME-safe (`03-kotobako-practice.css`) y polyfill de `localStorage` en `src/test/setup.ts`.

---

## 3. Benchmarks reales medidos (Apple M1, 8 GB RAM)

Probados en vivo sobre `electron/stt_worker.py` (protocolo JSON-lines limpio, `stt_venv` Python 3.12 con `mlx-audio 0.6.13`, `mlx-whisper 0.4.3`, `onnx-asr 0.13.0`, `faster-whisper 1.2.1`) usando audio real `say` (`Kyoko` ja_JP + `Isabela (Enhanced)` es_AR, WAV 16 kHz mono):

| Modelo | Motor | Salida JP (`おはようございます。今日はいい天気ですね。`) | Latencia JP | Salida ES (`Hola, estoy practicando japonés con Sumikoto.`) | Latencia ES |
|---|---|---|---|---|---|
| `cohere_nano` | `mlx-audio:cohere_asr_v2` | Exacta | **223 ms** (caliente) / 1.97 s (1.ª) | Exacta (incluye tilde y `Sumikoto`) | **154 ms** |
| `qwen3_asr` (0.6B) | `mlx-audio:qwen3_asr` | Exacta *(reportado ~80% real por usuario en uso diario)* | **1.47 s** (1.ª) | Exacta | **409 ms** |
| `parakeet_es` | `onnx-asr` CPU int8 (+ aux JP) | Exacta (auxiliar `faster-whisper`) | 2.66 s | Exacta | **1.23 s** (1.ª) |
| `anime_whisper` | `mlx-whisper` | Exacta (`おはようございます、今日はいい天気ですね`) | **2.18 s** | Bloqueado (solo JP) | — |

*(Modelos pesados bajo demanda — `voxtral`, `cohere` 2B y `qwen3_asr_large` — no se pre-descargan para cuidar disco y RAM en 8 GB.)*

---

## 4. Lecciones aprendidas y descartes (NO repetir)
- **`ctranslate2` con `device="mps"` en M1**: resultó más lento (3.1–9.6 s) que CPU `int8` (`CPU_THREADS=4`, ~1.9 s) y compite con Metal de LM Studio. Mantener MLX para GPU Apple Silicon y CPU `int8` para `faster-whisper`.
- **`Kotoba v2.0` y `Anime-Whisper` con `initial_prompt`**: al ser modelos destilados de 2 capas en el decoder, omiten el primer tramo si reciben `initial_prompt`. Mantener `initial_prompt=None` y `without_timestamps=True`.
- **`mlx_whisper` `pad_or_trim` / `detect_language`**: aplicar `pad_or_trim` al audio 1D antes de `log_mel_spectrogram`; `detect_language` devuelve `dict` directo en entrada no batched.
- **Repo 404**: `mobiuslabsgmbh/faster-whisper-large-v3-turbo` devolvió vacío/404; usar `deepdml/faster-whisper-large-v3-turbo-ct2`.
- **Tutor IA**: no filtrar estadísticas del mazo (`42 palabras en proceso`, etc.) ante preguntas generales (`aiTutor.ts`).
- **Trazas de `stdout` en Python**: librerías como `mlx_audio` imprimen avisos (`[WARNING] Generating with a model...`) y barras `tqdm` a `stdout`. Nunca quitar `contextlib.redirect_stdout(sys.stderr)`.
- **Vitest en macOS**: usar siempre la ruta con capitalización real (`Works/sumikoto`), nunca minúsculas (`works/sumikoto`).

---

## 5. Hoja de ruta priorizada

### P0 — Seguridad y robustez rápida
- [ ] **`decryptSensitiveSave` defensivo en `electron/main/ipcHandlers.cjs`**: hoy ejecuta `delete copy.apiKeyEncrypted;` incluso cuando `safeStorage.decryptString()` lanza excepción. Si en macOS (firma ad-hoc) falla temporalmente el Keychain, el siguiente guardado podría pisar el blob cifrado. Cambiar para borrar `apiKeyEncrypted` **solo** si el descifrado tuvo éxito + agregar test unitario de fallo de descifrado en `src/test/electronMain.test.ts`.
- [ ] **Visibilidad del repositorio en GitHub**: confirmar que el repo esté en **Private** si se desea restringir lectura/clonado del código fuente (la licencia `LICENSE` protege legalmente, pero no oculta código en un repo público).

### P1 — Paridad STT y validación real en Windows
- [ ] **Prueba end-to-end en PC Windows real**: ejecutar `npm run prepare:whisper:win && npm run build:exe`, validar arranque 100% offline (`auto` → `Whisper Base`), overlay `setShape` click-through, arrastre, permisos de loopback y cifrado `safeStorage` con DPAPI.
- [ ] **Qwen3-ASR y Parakeet nativos en Windows**: evaluar soporte de `onnx-asr` para **Qwen3-ASR ONNX** (ej. `andrewleech/qwen3-asr-1.7b-onnx`) y evaluar empaquetar/instalar `onnx-asr` en el runtime Python de Windows para no depender de Mac MLX.
- [ ] **Evaluación real de precisión en subtítulos de anime**: comparar en sesiones reales `qwen3_asr` vs `cohere_nano` vs `anime_whisper` (con/sin `Contexto IA` de visión) y documentar los resultados en la tabla de benchmarks.

### P2 — CI, cobertura y pulido de UX
- [ ] **Tests Python en CI**: agregar job o step en `.github/workflows/ci.yml` que instale `numpy` y corra `npm run test:py`.
- [ ] **Fallback sutil de `<Suspense>` en `src/App.tsx`**: útil para modo navegador con red lenta al abrir modales pesados como `AiPracticeModal` (en Electron local es instantáneo).
- [ ] **Más tests y Storybook**: tests unitarios para `useLiveSubtitles` (filtro anti-aliasing, colas PCM, warnings de silencio) y stories aisladas de `AiSetupWizard` y `SubtitleHistoryModal`.

---

## 6. Historial reciente resumido (de más nuevo a más antiguo)
- `0d92fb2` — QA fixes, `safeStorage` para `ai_config.apiKey`, `React.lazy` modales (−62.6% bundle inicial), fix SRS primera aparición, barra de progreso en práctica, `LICENSE` propietario.
- `5d56bc4` — Barra lateral `AiSidebar` scrolleable con acordeones `Respuesta y voz` y `Ajustes y uso`.
- `10fc393` — Bloqueo estricto de idioma en modelos exclusivos (`Solo JP` / `Solo ES`) y exclusión de `kotoba` en `auto` mixed.
- `3be6737` — Fixes de compatibilidad Windows (`GlobalMemoryStatusEx`, modelos bundled offline en `auto`, `fallback_note` honesto, avisos multiplataforma).
- `f7f57f8` — Selector STT de 2 niveles (`Modelo` + `Rápido/Medio/Alto`).
- `5a7aa64` — Modo `auto` + Cohere 2/Nano, Qwen3-ASR 0.6B/1.7B, Voxtral 4B, Anime-Whisper y Parakeet TDT 0.6B v3.
- `9f15ce0` — MLX GPU (`mlx-whisper`), Kotoba v2.0, `LocalAgreement-2` y filtro anti-aliasing 7.2 kHz.
- `87ab5cd` / `a88c866` / `4538adc` / `bb5b2c6` — Ventana macOS `hiddenInset`, minimizar desde fullscreen, toggle `Historial ON/OFF`, rediseño historial JP, voz larga 45 s, filtro música/alucinaciones y overlay multi-monitor.
