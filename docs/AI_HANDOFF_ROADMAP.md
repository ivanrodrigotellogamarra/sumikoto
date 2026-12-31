# SUMIKOTO — Estado, Pruebas y Hoja de Ruta para Continuidad entre PCs

Este documento sirve como **memoria técnica viva** dentro del repositorio para que cualquier asistente de IA o desarrollador que clone/actualice SUMIKOTO en una PC nueva (Windows o macOS) sepa exactamente **qué ya está hecho, qué pruebas pasan, qué se midió, qué NO conviene repetir y cuál es la hoja de ruta**.

> **Instrucciones rápidas**: lee primero [`../AGENTS.md`](../AGENTS.md) para las reglas y comandos obligatorios.

---

## 1. Estado actual verificado

- **Rama principal**: `main` (último commit verificado en remoto: **`afae2f5`**, fix de latencia 44 s en Gemini + `IA en Automático` adaptativo/failover + `"Pensando…"` listo para push).
- **Rama histórica**: `refactor/solid-tests-storybook` se conserva en `5d56bc4` (todo su contenido ya fue fusionado por fast-forward a `main`).
- **Suites de verificación (estado local sobre `afae2f5`)**:
  - `npm run test:py` (Python 3.11 en `%APPDATA%\sumikoto\stt_venv`): **55/55 OK**
  - `node --check` sobre `electron/main.cjs`, `preload.cjs`, `subtitle_preload.cjs`, módulos de `electron/main/` y scripts `.cjs`: **OK** (17 archivos)
  - `npm run typecheck`: **0 errores**
  - `npm run lint`: **0 errores, 0 warnings**
  - `npm test` (Vitest): **63/63 archivos, 347/347 tests OK** *(incluye `thinking.ts`, `inferAutoRouteTask`, failover multi-modelo/proveedor, regex `\bmini\b`, `/auth/key` y `useLiveVoiceCall.test.tsx` 3/3)*
  - `npm run build-storybook`: **OK** (24 stories, incluyendo `AiSetupWizard.stories.tsx` y `SubtitleHistoryModal.stories.tsx`)
  - `npm run build` (Vite 6): **OK**, sin warnings de chunk
    - Bundle inicial `dist/assets/index-*.js`: **373.98 kB** (`116.31 kB` gzip) — muy debajo del límite de 500 kB.
    - Modales pesados cargados bajo demanda: `AiPracticeModal` (~335.5 kB), `kotobakoWords` (~154.8 kB), `PracticeModal` (~151.5 kB), `ImportDeckModal` (~52.7 kB), `OptionsModal` (~33.1 kB), `KanjiModal` (~29.6 kB), `KanaModal` (~28.0 kB), `SumiCombobox` (~4.5 kB).
  - Empaquetado offline Windows (`npm run build:exe`): **OK** (`release/SUMIKOTO 1.0.0.exe` = **358.2 MB**).
  - Runtime real Electron **35.7.5** en Windows (`win32`): **PASS** (`safeStorageAvailable: true`, `dpapiRoundTripOk: true`, `encryptedDiffers: true`, `setShapeAvailable: true`, `setShapeCallsOk: true`, `screenSourceCount: 1`).
  - CI en GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)): ejecuta Node 22 + Python 3.11 (`npm ci`, `typecheck`, `lint`, `test`, `unittest`, `build`).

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
  - **Windows nativo hoy**: `Automático`, `Whisper`, `Cohere 2 Nano (ONNX int8)`, `Qwen3-ASR 0.6B (ONNX int8)`, `Parakeet TDT 0.6B v3 (ONNX int8)`, `Kotoba v2.0` y `Anime-Whisper` (todos disponibles dentro de `SUMIKOTO 1.0.0.exe` vía `onnx-asr` y `faster-whisper` empaquetados; entorno dedicado en `%APPDATA%\sumikoto\stt_venv` con `npm run setup:stt:win`).
  - **Solo Apple Silicon (`mlx-audio`) hoy**: `Cohere 2 (2B)`, `Qwen3-ASR 1.7B` y `Voxtral 4B` (en Windows caen a `faster-whisper` CPU automáticamente; `mlx-audio` mantiene prioridad en macOS para `cohere_nano` y `qwen3_asr`).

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

### Benchmarks reales medidos en Windows CPU (`faster-whisper` int8, `CPU_THREADS=8`, 15.4 GB RAM)
| Modelo | Carga | Audio 2–3 s (JP, `beam=1`) | Relación tiempo real | Decisión |
|---|---|---|---|---|
| `fast` (`base`) | ~0.68–2.88 s | **0.44 s** (caliente, 3 s audio) | **6.8× más rápido** | Óptimo CPU ligero y helper `fast_peek_wm` |
| `medium` (`small`) | ~1.72–2.06 s | **1.37 s** (caliente, 3 s audio) | **2.2× más rápido** | **Fallback y default `auto` en Windows CPU** |
| `turbo` (`large-v3-turbo-ct2`) | ~6.51–10.87 s | **6.32–11.20 s** | Hasta **5.6× más lento** | Excluido de `auto` y del fallback de MLX en CPU |

#### Aceleración universal STT (Ryzen 7 5700G, audio 4.0 s con 1 s silencio + 2 s voz + 1 s silencio)
- Recorte de silencio muerto (`trim_audio_silence`): **4.00 s → 2.24 s** (−44% de audio al encoder).
- Limpieza rápida en peeks (`fast_mode` sin FFT): **1.13–1.66 ms → 0.12 ms** (~9–14× más rápido).
- `accepts_max_new_tokens=True` en `faster-whisper` local; `CT2_DEVICE=('cpu', 'int8')` (auto-CUDA/DML/CoreML/MPS cuando exista GPU).

| Modelo | Baseline (sin recorte + `detect_language`) | Peek optimizado (`locked_lang` + `skip_vad` + `trim` + `max_new_tokens`) | Mejora directa |
|---|---|---|---|
| `tiny` *(helper caché)* | 3,678 ms *(incluyó warm-up en frío de `detect_language`)* | **240 ms** | Vista previa ultrarrápida |
| `base` (`fast`) | 979 ms | **569 ms** | **1.72×** |
| `small` (`medium`) | 3,005 ms | **1,373 ms** | **2.19×** |
| `turbo` (`large-v3-turbo-ct2`) | 12,256 ms | **6,320 ms** | **1.94×** |

*(Además, con `fast_peek_wm` en CPU ≥ 10 GB RAM, las vistas previas de subtítulos en vivo se sirven con `tiny`/`base` caché en **~51–112 ms** tras precarga en segundo plano, mientras el modelo principal elegido genera el `final`.)*

#### Decodificación progresiva frame-corto CTranslate2 + kana → kanji en tiempo real (Ryzen 7 5700G, bloques de 64 ms)
- **Arranque / worker listo**: `3,395 ms` (`small`, con precarga en hilo daemon de `tiny` sin bloquear el arranque).
- **Detección de voz (`in_speech`)**: **128 ms** de audio (**1 ms** de proceso).
- **Primer *peek* fonético en kana (`tiny` frame corto 300 frames, `KANA_LIVE_PROMPT="ひらがなだけ。"`)**: **192 ms** de audio (**80 ms** de decodificación, **sin fugas de prompt**).
- ***Peeks* continuos (cadencia 280 ms)**: **51–112 ms** por pasada (`29–76 ms` en caliente), armando sílaba → palabra → kanji (`buildProgressiveSubtitleSegments` con `kanjiByKana` y sin homófonos ambiguos).
- **Pase `final` en `small` (frame corto CTranslate2)**: **565 ms** *(vs **3,005 ms** sin frame corto — **5.3× más rápido**)*.
- **Sin kanji desconocido ni `"Buscando…"` colgado**: `alignUnknownKanjiToKana` reemplaza kanji desconocido usando el preview kana real (`kana_hint`), y `needsLookup` se limpia offline o si ya falló.
- **Indicador redondo rojo parpadeante siempre visible**: `#audioLamp` (overlay, fuera de `.sub-head` hover) y `.ai-sub-audio-lamp` (barra interna + botón `Subtítulos JP · Activos`) con 3 estados (`is-idle` gris, `is-audio` rojo 0.85 s, `is-running` rojo 0.5 s).

---

- **Prueba E2E real con video anime (`kanawanai` OP, 40 s en bloques de 64 ms, Ryzen 7 5700G)**:
  - **Alucinaciones en intro instrumental (`t=0..17s`)**: **14 → 1 → 0** (`intro_prompt_leaks=0`; eliminados `'エッグ'`, `'3スイッチ'` y `'おー!'` con `PURE_KATAKANA_PEEK_RE`, `MUSIC_VOWEL_STUB_PEEK_RE`, supresión de peeks especulativos a bajo VAD, umbrales `nsp/alp` estrictos solo en peeks y `session_music_active`).
  - **Detección de música (`♪`) con histéresis anti-parpadeo**: activa en **412/625 ticks (65.9%)**, sin apagarse en caídas breves de 64 ms ni con un solo probe `False` (`#musicBadge` / `.ai-sub-music-badge` visible siempre sin hover).
  - **Letra cantada en vivo sin bucles ni cortes (`18–60 ms`/peek, `255–361 ms` final con `beam_size=2`)**:
    - `恋はずつ → これは嘘をつけない` → FINAL **`恋は嘘をつけない`** (313 ms)
    - `このかこー → この心` → FINAL **`この心に`** (255 ms; corregido desde `あの心に` al preservar el audio completo del turno tras confirmar voz con `fw_vad`)
    - `なり → なりも → 何もか → 何もかも → 何もかもか → 何もかも書いて → 何もかも書いてあ → 何もかも書いてある` → FINAL **`何もかも書いてある`** (306 ms)
    - `どんなに引きなふりして` → FINAL **`どんなに平気な振りしても`** (361 ms; corregido desde `どんなに兵器`)
    - FINAL **`君に会いたい人だったをこねてる`** (340 ms; corregido desde `見逢いたい人だったお子`)

### Comparativa real de anime en Windows CPU (`kanawanai` OP, 40 s, bloques 64 ms, Ryzen 7 5700G, `faster-whisper` int8)

Medido en offline estricto (`HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`) sobre `electron/stt_worker.py` **tras el fix BGM-VAD** (`VadOptions(0.54, 240 ms)` cuando hay música + `music_vad_hold_ms = 6,500 ms` en tiempo de audio + `PROLONGED_SOKUON_ONLY_RE`). Resultado en los 3 modelos: `music_pct = 68.2%` (`426/625` ticks idénticos), **`intro_prompt_leaks = 0`** y **`intro_hallucinations = 0`**:

| Modelo (`quality`) | Carga / cambio | `final` medio / máx | `peek` med. / máx | Alucinaciones en intro (`t<17s`, antes → después) | Muestras `final` cantadas (`t=20.7..37.1s`, 5/5 intactas) |
|---|---|---|---|---|---|
| `medium` (`small`) | **1,540 ms** *(auto CPU)* | **297.7 ms** / 343.1 ms | 0.6 ms / 61.3 ms | 1 peek → **0** | `恋は嘘をつけない` / `この心に` / `何もかも書いてある` / `どんなに平気な振りしても` / `君に会いたい人だったをこねてる` |
| `kotoba` (`kotoba-whisper-v2.0-faster`) | 4,151 ms *(cambio)* | 1,306.5 ms / 1,362.2 ms | 0.6 ms / 66.7 ms | 3 falsos `final` → **0** | `恋は嘘つけない` / `この心に` / `何もかも書いてある` / `どんなに平気なふりしても君は` / `君に会いたいとだをこねてる` |
| `anime_whisper` (`anime-whisper-ct2-int8`) | 2,334 ms *(cambio)* | 1,312.0 ms / 1,358.0 ms | 0.7 ms / 63.9 ms | 3 falsos `final`/SFX → **0** | `恋は嘘をつけない` / `この心に…` / `何もかも書いてある…` / `どんなに平気なふりしても、君…` / `君に会いたいとだ、だうっこねてる` |

- **Conclusión técnica**: `music_vad_hold_ms` (sin alterar el badge visual `♪`, y con reset inmediato tras `>= 320 ms` de silencio para no afectar diálogos suaves) eliminó por completo las 3 alucinaciones instrumentales de `Kotoba v2.0` y `Anime-Whisper` (de **3 → 0**) conservando intactas las **5/5 frases cantadas** en los 3 modelos. `Whisper Small` (`medium`) sigue siendo **~4.4× más rápido** en `final` y mantiene el default `auto` en Windows CPU.

### Benchmark real de ONNX ASR nativo en Windows CPU (Ryzen 7 5700G, `onnxruntime 1.32.0`, `onnx-asr 0.13.1.dev38+ga4e7ed887`, `int8`)

Probados en vivo en `%APPDATA%\sumikoto\stt_venv` (entorno aislado) con WAV ES de Windows SAPI (`Microsoft Helena`, `"Hola, estoy practicando japonés con Sumikoto."`), clip JP de 3.5 s (`kanawanai` OP `t=17.5..21.0 s`, `"恋は嘘をつけない。"`) y streaming completo de 40 s (`kanawanai` OP):

| Modelo ONNX (`quality`) | Peso `int8` | Carga (`switch_ms`) | ES (frío / caliente) | JP 3.5 s (frío / caliente) | `kanawanai` OP 40 s (`final` medio / máx) |
|---|---:|---:|---:|---:|---:|
| `parakeet_es` (`istupakov/parakeet-tdt-0.6b-v3-onnx`) | 629.5 MB | `1,134 ms` | `218 ms` / **`134 ms`** ✅ exacto (`Sumikoto` + tilde) | *(solo ES en voz)* | *(aux JP)* |
| `cohere_nano` (`istupakov/cohere-transcribe-2.0-nano-onnx`) | 466.7 MB | `2,717 ms` | `234 ms` / **`208 ms`** ✅ exacto | `181 ms` / **`185 ms`** ✅ `恋は嘘をつけない。` | **`202.0 ms`** / `303.4 ms` *(1 `"うん"` en `t=10.62 s`)* |
| `qwen3_asr` (`istupakov/qwen3-asr-0.6b-onnx`, sin alignment) | 766.8 MB | `2,246 ms` | `669 ms` / **`622 ms`** ✅ exacto | `478 ms` / **`475 ms`** ✅ `恋は嘘を付けない。` | **`451.8 ms`** / `715.8 ms` *(1 `"うん"` en `t=10.62 s`)* |

- **Hallazgo crítico de descarga en Windows (`hf_xet`)**: con `huggingface_hub 2.9.0`, `hf_xet` se quedaba colgado en `0 MB` (`dummy_file_src`) durante `4m30s` al bajar `qwen3-asr-0.6b-onnx`. Con `os.environ.setdefault("HF_HUB_DISABLE_XET", "1")` en `electron/stt_worker.py` (solo `win32`), los 4 archivos (`766.8 MB`) bajaron en **`15 s`**.
- **Fix `detect_cached_qualities()`**: antes marcaba `cohere_nano`/`qwen3_asr`/`parakeet_es` como «en caché» cuando solo existían los fallbacks de `faster-whisper`; ahora excluye entradas `MLX_AUDIO_QUALITY_TO_SPEC`/`ONNX_ASR_QUALITY_TO_SPEC` del bucle de fallbacks y `boot_models()` devuelve el `auto_summary` del modelo realmente cargado.

### Auditoría de `onnx-asr` / Qwen3-ASR ONNX, runtime Electron y `.exe` offline en Windows
- **Build portable offline (con `onnx-asr` empaquetado + fixes de caché/`hf_xet`)**: `release/SUMIKOTO 1.0.0.exe` (**355.8 MB**), `stt_runtime_win` (**520.9 MB**; `tiny` 74.6 MB, `base` 141.0 MB, `onnx-asr` incluido desde `%APPDATA%\sumikoto\stt_venv`), `electron/stt_worker.py` y los 5 módulos de `electron/stt/*.py` desempaquetados en `app.asar.unpacked`. Smoke test aislado (`HF_HOME` vacío + `HF_HUB_OFFLINE=1`): **`ready` en 1,568 ms** (`Auto → Whisper Base (en caché)`, `onnx_asr_available: true`, `onnx_asr_qualities: ["cohere_nano", "parakeet_es", "qwen3_asr"]`, `vad: silero`), chunk de prueba `ok: true`, salida `0` sin stderr.
- **Runtime Electron 35.7.5 en Windows (`win32`)**: verificado con `verify_electron_win_runtime.cjs` → `safeStorageAvailable: true`, `dpapiRoundTripOk: true`, `encryptedDiffers: true`, `setShapeAvailable: true`, `setShapeCallsOk: true`, `screenSourceCount: 1`.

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
- [x] **`decryptSensitiveSave` defensivo en `electron/main/ipcHandlers.cjs`**: ahora preserva `apiKeyEncrypted` y `apiKeysEncrypted` cuando `safeStorage.decryptString()` lanza excepción (evitando perder la clave cifrada en el siguiente guardado) + cifrado de mapa multiproveedor `apiKeysByProvider` + test unitario de fallo de descifrado en `src/test/electronMain.test.ts`.
- [x] **Hub inteligente de conexión IA + `IA en Automático` + empresas pequeñas/custom + STT propio**:
  - Detección automática de las 8 empresas grandes **y** 13 empresas pequeñas/alternativas (`Cerebras`, `Perplexity`, `Fireworks AI`, `NVIDIA NIM`, `Hugging Face`, `Together AI`, `Chutes AI`, `SambaNova`, `Moonshot`, `SiliconFlow`, `Hyperbolic`, `Cohere`, `Novita AI`) por prefijo de API key o dominio/URL.
  - Panel inline para **cualquier IA OpenAI-compatible no reconocida**: normaliza dominio/URL, sondea `/models` (o `/api/tags` en LAN), infiere el nombre de la empresa, clasifica modelos gratis/de pago/visión/privacidad, cifra claves en `safeStorage` (`customProviderKeysEncrypted` con preservación P0) e incluye las empresas custom en `IA en Automático`.
  - **Modelos propios de transcripción de voz (cualquier ASR)**: acepta **Qwen-ASR, Whisper, Cohere, Parakeet/NeMo, Voxtral, SenseVoice, Moonshine, Wav2Vec2** u otro (carpeta local vía IPC con inspección de `config.json` y formato `ct2`/`onnx`/`mlx`/`transformers`/`ggml`, repo de Hugging Face o API HTTP `/audio/transcriptions`), con cargador multi-motor (`CustomOnnxAsrAdapter`, `MlxAudioAsrAdapter`, `MlxWhisperAdapter`, `faster-whisper`, `TransformersAsrAdapter` y HTTP ASR en `sttClient.ts`), detección automática de familia/motor y nivel **`Rápido` / `Medio` / `Alto`**, y fallback seguro al modelo integrado predeterminado si no hay ninguno o falla al cargar.
  - Estética Sumi-e elevada: cinta activa superior, sellos hanko kanji por empresa, conteos en filtros y esquinas `0px` verificadas en `Pixel Art`.
- [x] **Visibilidad del repositorio en GitHub**: cambiado vía `gh api` (plugin GitHub oficial) y verificado en vivo → **`PRIVATE` (`isPrivate: true`, `visibility: PRIVATE`)**.
- [x] **Sesión Red Team adversarial (`RT-01`–`RT-07`)**: copia fallback de `electron/stt/*.py` en `sttWorker.cjs`, parser seguro `parse_worker_request_line` + `try/except` en `stt_worker.py`, anti-prototype-pollution + whitelist `profile` + sanitización media/ReDoS + tope 25 MB en `backupService.ts`, `https:` estricto en `webDevAdapter.openExternal`, guardia anti-ReDoS `isSafeRegexPattern` (validada contra los 38 `GRAMMAR_POINTS` integrados) + límites de importación en `deckImporter.ts`/`grammarUtils.ts`, nombres reservados Windows en `sanitizeSaveKey`, `sanitizeOutboundHeaders` contra CRLF/header-smuggling y topes IPC en `ipcHandlers.cjs`, tope 25 MB en `devMiddlewarePlugin.ts`, más suite `src/test/redTeamSecurity.test.ts` y fuzz tests en `test_stt_worker.py`.
- [x] **Hardening adicional Red Team**: `isPublicWebUrl` (bloquea localhost/LAN/metadata/mapped-IPv6/no-HTTP) + `validateRedirectUrl` + strip de headers sensibles (`Authorization`/`X-Api-Key`/`Cookie`) en redirects cross-origin en `net.cjs`, `isTrustedLocalUrl` con `new URL()`, bloqueo link-local/metadata incluso en HTTPS en `isAllowedAiUrl`, límites `maxBytes`/`truncateOnLimit` en `readNodeResponseBuffer` y `webSearch.cjs`, `sandbox: true` + `will-navigate`/`will-redirect`/`setWindowOpenHandler` en `windowManager.cjs` y `subtitleOverlay.cjs`, `<meta http-equiv="Content-Security-Policy">` en `index.html` y `subtitle_overlay.html`, protección anti-Zip-Bomb (`MAX_APKG_DB_UNCOMPRESSED_BYTES`, `MAX_APKG_ARCHIVE_BYTES`, `MAX_APKG_NOTES`) en `apkgParser.cjs`/`ipcHandlers.cjs`, y whitelist `sanitizeMediaDataUrl` en `deckImporter.ts`.

### P1 — Paridad STT y validación real en Windows
- [x] **Build portable offline y smoke test aislado en Windows**: ejecutado `npm run prepare:whisper:win && npm run build:exe` (`SUMIKOTO 1.0.0.exe` = 354.6 MB, `electron/stt/*.py` desempaquetados en `app.asar.unpacked`) y validado arranque 100% offline con `HF_HOME` vacío (`1,466 ms`, `auto` → `Whisper Base (en caché)`, `vad: silero`, exit `0`).
- [x] **Checks de runtime Electron 35.7.5 en Windows (`win32`)**: verificados DPAPI `safeStorage` (round-trip + cifrado real), API `BrowserWindow.setShape` y `desktopCapturer.getSources(['screen'])` (`screenSourceCount: 1`).
- [ ] **QA visual/interactivo en escritorio Windows**: validar manualmente arrastre multi-monitor del overlay click-through y captura de audio loopback en vivo dentro de la app abierta.
- [x] **Parakeet TDT, Cohere 2 Nano y Qwen3-ASR 0.6B nativos en Windows**: venv dedicado `%APPDATA%\sumikoto\stt_venv` (`npm run setup:stt:win`) con `onnx-asr` fijado a commit `a4e7ed88`, soporte bilingüe en `OnnxAsrAdapter`, enrutamiento seguro en `stt_worker.py` (prioridad MLX en Mac, ONNX `int8` en Windows), benchmarks reales medidos (`134 ms` ES, `185–208 ms` `cohere_nano`, `475–622 ms` `qwen3_asr`) y `onnx-asr` empaquetado en `SUMIKOTO 1.0.0.exe` (**355.8 MB**, `+1.2 MB`).
- [x] **Evaluación y fix de precisión en anime en Windows CPU (`kanawanai` OP 40 s)**: `Whisper Small`, `Kotoba v2.0` y `Anime-Whisper` medidos y corregidos con `music_vad_hold_ms` + `PROLONGED_SOKUON_ONLY_RE` (**0** alucinaciones en intro y **5/5** frases cantadas en los 3 modelos, §3).
- [ ] **Evaluación comparativa en macOS / `Contexto IA` de visión**: comparar en sesiones reales `qwen3_asr` vs `cohere_nano` vs `anime_whisper` (con/sin visión) en Apple Silicon y documentar resultados.

### P2 — CI, cobertura y pulido de UX
- [x] **Tests Python en CI**: job `verify` en `.github/workflows/ci.yml` ahora configura Python 3.11, instala `numpy` y ejecuta `python -m unittest discover -s tests/python -v`.
- [x] **Fallback sutil de `<Suspense>` en `src/App.tsx`**: `<div className="modal-lazy-fallback" aria-busy="true" />` estilizado por tema en `16-pixel-and-responsive-polish.css` (evita parpadeo al abrir modales lazy).
- [x] **Más tests y Storybook**: añadidos `src/features/ai-practice/useLiveSubtitles.test.tsx` (6/6: filtro anti-aliasing 7.2 kHz, cola PCM, silencio 6 s, `stt_timeout`, IPC `lookup:<word>`, toggle historial y CRUD) y `src/components/modals/SubtitleHistoryModal.stories.tsx` (junto a `AiSetupWizard.stories.tsx`; `build-storybook` OK con 24 stories).

---

## 6. Historial reciente resumido (de más nuevo a más antiguo)
- `(local)` — **Fix latencia 44 s en `gemini-flash-latest` + `IA en Automático` inteligente con failover completo + `"Pensando…"` + bug regex `ge-mini`**:
  - **Latencia Gemini (`thinking.ts`, `geminiAdapter.ts`, `transport.ts`)**: `getGeminiThinkingConfig` ahora cubre `gemini-flash-latest`, `gemini-flash-lite-latest`, `gemini-pro-latest` y `gemma-4` (`thinkingBudget: 0` en `low` para Flash/Lite/Gemma-4, `128` en Pro) y `gemini-3` (`minimal`/`low`/`high` con fallback automático `minimal → low → sin thinkingConfig`). Excluidos además `nano-banana`, `-image` y `customtools` del listado y auto-route.
  - **`IA en Automático` real (`modelCatalog.ts`, `registry.ts`, `types.ts`, `AiSetupWizard.tsx`)**: `inferAutoRouteTask` ahora analiza el texto real de la petición (`fast` / `chat` / `code` / `analysis` / `vision`), `resolveAutoRouteCandidates` puntúa por idoneidad de tarea (y **corregido el bug de regex `mini` sin `\b` que hacía que `ge`**`mini`**`-2.5-pro` se clasificara como rápido/ultra-rápido**), y `callAiTutorModel`/`callAiTutorModelStream` hacen failover real hasta 8 intentos ante cualquier error (400/401/403/404/429/500/vacío) saltándose proveedores rotos (`401`/`NetworkError`) y cortando stalls sin primer token (`18 s` en `low`, `30 s` en medio/alto).
  - **UI (`AiPracticeModal.tsx`)**: `"Pensando en japonés…"` → `"Pensando…"`. Tests: Vitest **63/63 (347/347)**, Python **55/55**, `node --check` **17/17**, bundle **373.98 kB**, `SUMIKOTO 1.0.0.exe` (**358.2 MB**).
- `afae2f5` — **Fix detección falsa de OpenRouter/SambaNova/Hugging Face (`401 Missing Authentication header`), sanitización de API keys y filtro de modelos no-chat (`google/lyria-4`)**: auditados 18 endpoints `/models` en vivo (`openrouter`, `sambanova`, `huggingface`, `nvidia`, `novita` respondían `200 OK` incluso con claves inválidas). Ahora `probeProviderWithKey` y `openAiCompatibleAdapter.testConnection` verifican OpenRouter contra `/auth/key` antes de listar `/models`, `probeCustomOpenAiEndpoint` valida Hugging Face contra `/api/whoami-v2`, se quitó `probeWithoutPrefix` de SambaNova (`presets.ts`), se añadió `sanitizeApiKeyInput` (quita `Bearer `, comillas y caracteres invisibles) sincronizado con `apiKeysByProvider` en `aiDataRepository.ts`/`modelCatalog.ts`/`registry.ts`/`adapters/types.ts`/`useAiSetupHandlers.ts`, se amplió `NON_CHAT_MODEL_RE` + filtro `output_modalities`/`modality` (descartando `google/lyria-4` incluso en `autoRoute`), y se tradujo el `401` de OpenRouter a un mensaje accionable en español (`formatOpenAiHttpError`). Tests: Vitest **63/63 (343/343)**, Python **55/55**, `node --check` **17/17**, bundle **373.98 kB**, `SUMIKOTO 1.0.0.exe` (**358 MB**).
- `aea0c40` — **Fixes de QA real Windows (`Qwen3-ASR` deriva JP→ZH→ES + edición/borrado manual durante dictado en chat)**:
  - **Qwen3-ASR (`electron/stt/text_filters.py`, `electron/stt/adapters.py`, `electron/stt_worker.py`)**: añadidas etiquetas `"yue"`/`"mandarin"` en `normalize_model_lang`; `OnnxAsrAdapter` omite `with_timestamps()` innecesario en `cohere_asr_v2`, lee `metadata["language"]` en `TimestampedResult` y `CustomOnnxAsrAdapter` propaga `language`/`raw_language`. En `transcribe_es_ja`, `native_auto_lang` respeta `locked_lang` en peeks (`jp_only`/`es_only`), distingue **kana real (`[\u3040-\u30ff]`)** de Hanzi compartido (`\u4e00-\u9faf`) para **descartar chino sin kana en peeks** y **reintentar 1 vez con `language="ja"` en `final`** (validado en vivo sobre `kanawanai` `[49.0s+2.5s]`: `peek` descartado `no_es_ja_words` y `final` recuperado `'似てあった。'` en `ja`); intervalos CPU más holgados para `qwen3_asr` ONNX (`14400`/`11200/14400`/`9600`).
  - **Dictado en chat (`src/features/ai-practice/useLiveVoiceCall.ts`, `AiPracticeModal.tsx`)**: cableado `handleChatInputChange` en `AiPillComposer` para sincronizar `chatDictateBaseRef`, invalidar respuestas en vuelo (`chatDictateTurnGenRef`), encolar `resetSttStream()` antes del siguiente chunk y evitar `flush` vacío tras borrar texto sin nuevo audio (`chatHadEditWithoutAudioRef`). Tests: `useLiveVoiceCall.test.tsx` (**3/3 OK**), Vitest **63/63 (339/339)**, Python **55/55 OK**, `node --check` **17/17 OK**, bundle **362.99 kB**, `SUMIKOTO 1.0.0.exe` (**358.1 MB**, Test A offline `960 ms`, Test B caché real `3,563 ms`).
- `841cb44` — **Fixes de QA real Windows (`truststore` en `.exe` + popover de modelos scrolleable/buscable con `Nivel de pensamiento` siempre visible)**: resuelto `Error de oído: stt_unavailable` quitando `truststore`/`colorama` de `SKIP_TOP_LEVEL_PKGS` en `scripts/prepare-whisper-win.cjs` (+ paso 4/4 `STT_RUNTIME_VERIFY_OK`), ampliando timeouts y evitando cachear `null` en `electron/main/sttWorker.cjs`, y envolviendo `boot_models()` con `redirect_stdout(sys.stderr)` en `electron/stt_worker.py`. Rediseñado `AiModelSelector` (`AiPillComposer.tsx` + `AiPracticeModal.tsx` `slice(0, 300)` + CSS `10`/`11`/`16`) con lista `.ai-model-list-scroll`, buscador inline, footer fijo (`Nivel de pensamiento` + `Conectar IA y voz`), guarda contra carrera `onMouseEnter → onClick` y esquinas `0px` estrictas en `Pixel Art`. Confirmada persistencia DPAPI de modelos/API key por el usuario. Recompilado `SUMIKOTO 1.0.0.exe` (**358.2 MB**): Test A offline (`859 ms`) y Test B caché real (`cohere_nano`/`qwen3_asr`/`parakeet_es` OK sin `truststore` errors). Vitest **62/62 (336/336)**, Python **54/54**, bundle **362.99 kB**.
- `6312bed` — **Paridad STT nativa en Windows vía ONNX (`Parakeet TDT 0.6B v3`, `Cohere 2 Nano` y `Qwen3-ASR 0.6B`) + fixes `detect_cached_qualities` y `hf_xet`**: creado `scripts/setup-stt-win.cjs` (`%APPDATA%\sumikoto\stt_venv` dedicado con `onnx-asr 0.13.1.dev38+ga4e7ed887` commit `a4e7ed88`, `has_cohere: True`, `has_qwen: True`), `prepare-whisper-win.cjs` prioriza `sumikoto\stt_venv`. Extendido `OnnxAsrAdapter` para bilingüe `with_timestamps().recognize` y enrutamiento `MLX Audio → ONNX ASR → faster-whisper` en `stt_worker.py`. Corregidos falsos positivos en `detect_cached_qualities()`/`boot_models()` y bloqueo de `hf_xet` (`HF_HUB_DISABLE_XET=1` en `win32`: `766.8 MB` en `15 s`). Benchmarks CPU Ryzen 5700G: `parakeet_es` **134 ms** ES, `cohere_nano` **208 ms** ES / **185 ms** JP / **202.0 ms** `kanawanai`, `qwen3_asr` **622 ms** ES / **475 ms** JP / **451.8 ms** `kanawanai`. Recompilado `SUMIKOTO 1.0.0.exe` (**355.8 MB**, `+1.2 MB`) con smoke test 100% offline (`1,568 ms`, `onnx_asr_qualities: ["cohere_nano", "parakeet_es", "qwen3_asr"]`). Python **54/54 OK** en ambos venvs.
- `26bca7b` — **Fix BGM-VAD `Kotoba`/`Anime-Whisper` + validación Windows Electron 35.7.5 + `.exe` offline + tests `useLiveSubtitles` + Storybook**: push previo `516cb6f` (Red Team P0, CI `52842982791` verde). Añadidos `PROLONGED_SOKUON_ONLY_RE` (`electron/stt/text_filters.py`), `VadOptions(0.54, 240 ms)` en música y `music_vad_hold_ms = 6,500 ms` en tiempo de audio (`electron/stt_worker.py`, reset en `>= 320 ms` de silencio, `♪` intacto) → en `kanawanai` OP (40 s), alucinaciones en intro bajaron a **0** en los 3 modelos (`medium` `1→0`, `kotoba` `3→0`, `anime_whisper` `3→0`) conservando las **5/5** frases cantadas (`medium` **297.7 ms**/final). Recompilado `release/SUMIKOTO 1.0.0.exe` (**354.6 MB**, `stt_runtime_win` 514.5 MB) con smoke test 100% offline (`HF_HOME` vacío, **1,466 ms**, `Auto → Whisper Base (en caché)`, exit `0`). Verificados DPAPI `safeStorage`, `win.setShape` y `desktopCapturer` en Electron 35.7.5 (`win32`). Añadidos `useLiveSubtitles.test.tsx` (6/6), `SubtitleHistoryModal.stories.tsx` (24 stories, `build-storybook` OK) y 3 tests Python (**50/50 OK**), CI run `52860760136` **success**.
- `516cb6f` — **Sesión Red Team adversarial (`RT-01`–`RT-07`) + repo GitHub pasado a `PRIVATE`**: verificado y cambiado `sumikoto` a **`PRIVATE` (`isPrivate: true`)** vía plugin oficial de GitHub. Corregidos 7 hallazgos reales (`sttWorker.cjs` copia `electron/stt/*.py` en fallback, `parse_worker_request_line` y `try/except` en `stt_worker.py`, `backupService.ts` contra prototype pollution/SVGs/trackers/ReDoS/25 MB, `webDevAdapter.openExternal` solo `https:`, `isSafeRegexPattern` + topes en `deckImporter.ts`/`grammarUtils.ts`, `sanitizeSaveKey` contra nombres reservados Windows + `sanitizeOutboundHeaders` CRLF + topes IPC en `ipcHandlers.cjs`, y tope 25 MB en `devMiddlewarePlugin.ts`). Tests: Python **47/47**, Vitest **61/61 (329/329)**, bundle inicial **362.99 kB**, CI run `52842982791` **success**.
- `(local)` — **Fix lectura al pasar cursor y fallback a kana en subtítulos JP en vivo**: desacoplada la búsqueda de diccionario/furigana de `webSearchEnabled` del chat (`forceDictionaryLookup`), soporte `lookup:<palabra>` desde `subtitle_overlay.html` vía `subtitle_preload.cjs`, `jaDict.cjs` conserva entradas solo-lectura cuando Jisho/romaji devuelve kana aunque Translate no traduzca el nombre propio, `buildWordGlossDictionary` + `buildProgressiveSubtitleSegments` muestran ese kanji directamente en kana si no hay significado ES, `alignUnknownKanjiToKana` expande kanjis conocidos en `kanaHint` mixto, y `subtitleRollBuffer` preserva `previousKanaHint` al subir la línea anterior.
- `(local)` — **Hardening Red Team P0 + Pulido UI/UX completo + Modularización y bundle −154.5 kB**:
  - Seguridad Electron: `isPublicWebUrl`, `isTrustedLocalUrl` vía `new URL()`, `isAllowedAiUrl` bloqueando metadata/link-local incluso en HTTPS, strip de `Authorization`/`X-Api-Key`/`Cookie` en redirects cross-origin + `validateRedirectUrl`, `maxBytes`/`truncateOnLimit` en `net.cjs`/`webSearch.cjs`, `sandbox: true` + `will-navigate`/`will-redirect`/`setWindowOpenHandler`, CSP en `index.html` y `subtitle_overlay.html`, protección anti-Zip-Bomb en `apkgParser.cjs`/`ipcHandlers.cjs`, whitelist `sanitizeMediaDataUrl` en `deckImporter.ts`.
  - Pulido UI/UX y Pixel Art: mayor altura útil en `.kotobako-scroll-safe` (COMENZAR/KANJI/GRAMÁTICA/PERFILES), `← Selección` en `COMENZAR`, padding de `Furigana: Sí/No`, sliders centrados (`::-webkit-slider-runnable-track` + `::-moz-range-track`), eliminación de doble libro en Pixel Art (`bg_menu_pixel.png`) y banda en `.book-bg`, `Escape` cierra `subHistoryOpen`/acordeones `<details>` antes del modal, sincronización de `localReachable` al escanear en `Conectar IA`, contraste mejorado de `.ai-hero-sub-ja` en `Tinta Negra`, salida de `140 ms` sin bloquear clics, fallback `<Suspense>`, `border-radius: 0` estricto en Pixel Art (`16-pixel-and-responsive-polish.css`, manteniendo `50%` en `#audioLamp`/`.ai-sub-audio-lamp`/`.ai-ready-dot`) y responsive `<= 900px` para `REPASO SRS` / `PRÁCTICA IA` / menú principal.
  - Escalabilidad: lazy-load de `KOTOBAKO_WORDS` (**495.22 → 340.71 kB** inicial), `electron/stt_worker.py` modularizado en `electron/stt/` (`audio_dsp.py`, `text_filters.py`, `adapters.py`, `model_inspect.py`), `12-ai-live-call-and-subtitles.css` dividido (`15-ai-setup-hub.css`), `useAiSetupHandlers.ts` extraído de `AiPracticeModal.tsx` y tests Python añadidos en `.github/workflows/ci.yml`.
- `(local)` — Fix **0 px shift de `♪`** (regla **`R-06`** en [`VISUAL_DESIGN_GUIDE.md`](VISUAL_DESIGN_GUIDE.md)) + fix **carrera IPC en streaming** para **Gemma 4 2B**: canal fijo `.sub-indicators` (`32px`) a la izquierda con `♪` en `opacity/visibility` (nunca `display: none`) y `#prevSlot` en `padding-left: 42px` (`left: 332 === 332` idéntico entre `music=0` y `music=1`); `♪` al final del encabezado interno en `AiLiveCallView.tsx`. En backend/transporte (`ipcHandlers.cjs` + `transport.ts`): `streamId` originado en el cliente, `res.pause()`/`setImmediate(res.resume)` y buffer `earlyEvents` para que respuestas rápidas de 1 token (`OK`) no se pierdan antes de resolver `aiStreamStart`. Se omite `stream_options.include_usage` sin `onUsage`, se limpian delimitadores `<|channel>thought...<channel|>` de Gemma 4 en `subtitleVision.ts` y se muestra estado real (`Contexto IA · ✓ ms` / `✦ ms` / `⚠`). Verificado visualmente a `1280×720` (`ink-dark` `music=0`/`music=1`, `pixel-retro` `0px`, 0 errores). Tests: Vitest **60/60 (320/320)**, bundle **495.22 kB**.
- `(local)` — Verificador rápido **«Contexto IA» (~0.5 s, afinado para Gemma 4 2B)**: prompt estático sin `CTX:` ni descarte de letras cantadas (`FAST_SUBTITLE_VERIFY_SYSTEM_PROMPT`), respuesta ultracorta `OK` o frase JP corregida (`thinkingLevelOverride: 'low'`, `temperature: 0.05`, `maxTokens` proporcional), pre-calentamiento KV-cache en LM Studio/Ollama (`warmSubtitleVerifier`), solo texto por defecto (`callScreenReadEsSubsOn` ahora inicia en `false`; al activar **`Subs ES`** recorta solo el 38% inferior vía `cropBottomFraction`), guardia anti-contaminación del glosario si no hay `CTX:`, y promoción coordinada (`promoteLockedSentence`, tope **500 ms**, `180 ms` mínimo) manteniendo alto estable (`sub-text.is-waiting`) y `Copiar`/`Preguntar` apuntando a `previousLine`. Verificado visualmente a `1280×720` (`promoted=1` en `ink-dark` y `pixel-retro`, 0 errores). Tests: Vitest **60/60 (318/318)**, bundle **495.22 kB**.
- `(local)` — Flujo exacto de 3 zonas en subtítulos JP en vivo (`#audioLamp` + `♪` abajo): arriba atenuada queda la oración anterior terminada (`previousLine`), abajo a la izquierda quedan quietas en blanco las cláusulas cerradas (`lockedPrefix`) **y** los prefijos estabilizados dentro de la misma voz (`liveStablePrefix` en 2 *peeks* con `FREEZE_BOUNDARY_CHAR_RE` y auto-sanación si cambia el inicio), y abajo a la derecha se mueve en crema-amarillo la cola viva (`liveTail`, sin espacio extra en cortes intra-frase). Se propaga `ended_sentence` desde `electron/stt_worker.py` (`final_payload` y `early_payload`) para subir la oración entera al cerrar (`ended_sentence`, `。！？!?`, `>= 18` chars o pausa `>= 2.2 s`). Verificado visualmente a `1280×720` (`ink-dark` y `pixel-retro` `0px`, 0 errores). Tests: Python **45/45**, Vitest **60/60 (316/316)**, bundle **495.22 kB**.
- `(local)` — Promoción limpia por oración en el sistema de 2 líneas de subtítulos JP: cada oración cerrada (`lockedPrefix`) queda fija en blanco abajo y sube al renglón superior atenuado (`previousLine`) apenas empieza a escucharse la siguiente (con guardia anti-eco y anti-duplicado `DUPLICATE_FINAL_GUARD_MS=1500` en `subtitleRollBuffer.ts`), transición suave hacia arriba (`subPromoteUp` / `aiSubPromoteUp`), y reubicación de `#audioLamp` y `#musicBadge` (`♪`) en la línea inferior en tiempo real dentro de `electron/subtitle_overlay.html` (`#prevSlot` arriba con `padding-left: 20px` estable para evitar saltos cuando cambia `♪`). Verificado visualmente a `1280×720` (`ink-dark` live/idle, `pixel-retro` `0px`, estado vacío, 0 errores consola/red). Tests: Vitest **60/60 (315/315)**, bundle **495.22 kB**.
- `(local)` — Afinado general de precisión y anti-alucinación en `electron/stt_worker.py` (sin reglas hardcodeadas): `without_timestamps=True` solo en *peeks* 80-mel (elimina bucles runaway en `tiny` y baja peeks a **18–60 ms**), `beam_size=2` en finales cortos CT2, guardia `PURE_KATAKANA_PEEK_RE` (incluye dígitos) + `MUSIC_VOWEL_STUB_PEEK_RE` + umbrales `nsp/alp` estrictos en *peeks*, supresión de *peeks* especulativos con VAD bajo/disperso, `session_music_active` + guardia anti-eco de `initial_prompt` en finales con `nsp >= 0.35`, histéresis anti-parpadeo de `♪`, preservación de `preroll` (512 ms, cola de 5 bloques tras `is_end`) y conservación de `cleaned_audio` completo tras confirmar voz con `fw_vad` en JP corto. E2E `kanawanai` OP (40 s): **0** alucinaciones en intro `t=0..17s` (**14 → 1 → 0**), `♪` **412/625 (65.9%)**, **`恋は嘘をつけない`**, **`この心に`**, **`何もかも書いてある`**, **`どんなに平気な振りしても`**, **`君に会いたい人だったをこねてる`**. Tests: Python **45/45**.
- `(local)` — Indicador musical **`♪`** siempre visible (`#musicBadge` / `.ai-sub-music-badge` con animación suave y `music_detected` continuo en `StreamSession`) + fixes validados sobre el video anime real **`kanawanai` OP** (40 s): `initial_prompt=None` en *peeks* (eliminó fugas `"ひらがな"`), `allow_vocal_over_music=(vad_prob >= 0.68)`, `preroll=320 ms`, umbral suave `0.38`, `nsp` estricto en *peeks* (`0.35`/`0.40`), `VadOptions(threshold=0.28)` en JP final y sin congelar borradores de `fast_peek_wm`. Intro instrumental: **14 → 1** alucinación (`intro_prompt_leaks=0`), `♪` **59.2%**, progresión en vivo **21–48 ms**/peek (`恋は嘘をつけない`, `何もかも書いてある`, `どんなに平気`). Verificado visualmente en `ink-dark`, `sumie-light` y `pixel-retro` (0 errores). Tests: Python **44/44**, Vitest **60/60 (314/314)**, bundle **495.22 kB**.
- `(local)` — Lectura sin saltos en subtítulos JP en vivo: buffer rodante puro (`subtitleRollBuffer.ts`) con 2 líneas (`previousLine` arriba + `lockedPrefix` congelado en blanco abajo + `liveTail` en crema-amarillo `#ffe3b8` y kana punteado), ancho estable alineado a la izquierda (`text-align: left`) y *Hover-Freeze* en `subtitle_overlay.html` (congela el texto al pasar el cursor manteniendo vivo `#audioLamp`). Verificado visualmente en `ink-dark`, `sumie-light` y `pixel-retro` (`0px` bordes, 0 errores consola/red). Tests: Python **44/44**, Vitest **60/60 (313/313)**, bundle inicial **495.22 kB**.
- `(local)` — Subtítulos JP progresivos en tiempo real (sílaba/kana → palabra → kanji → oración), **frame corto CTranslate2 (~7×–12× más rápido)**, precarga en segundo plano de `tiny`, `KANA_LIVE_PROMPT="ひらがなだけ。"`, bloques de **64 ms** (`ScriptProcessorNode(1024)`) + watchdog 700 ms, fallback de kanji desconocido a kana (`alignUnknownKanjiToKana`, cero `"Buscando…"` colgado), e **indicador redondo rojo parpadeante siempre visible** (`#audioLamp` / `.ai-sub-audio-lamp` en `is-idle` / `is-audio` / `is-running`). E2E Ryzen 7 5700G: `in_speech` **128 ms**, primer peek **192 ms / 80 ms**, peeks **51–112 ms**, `final` `small` **565 ms**. Verificado visualmente en `ink-dark`, `sumie-light` y `pixel-retro` (`0px` bordes, 0 errores consola). Tests: Python **44/44**, Vitest **309/309**, bundle inicial **495.22 kB**.
- `(local)` — Aceleración universal del pipeline de voz/subtítulos (cualquier modelo): auto-detección de GPU (`CUDA`/`DML`/`CoreML`/`MPS` con fallback CPU en `faster-whisper`, `onnx-asr` y `transformers`), recorte de silencio muerto (`trim_audio_silence`), limpieza O(N) `fast_mode` sin FFT en peeks, tope proporcional `compute_max_new_tokens` en todos los motores (con `try/except TypeError`), omisión de Silero VAD y `detect_language()` redundantes en peeks (`locked_lang`/`skip_vad`), vista previa de doble velocidad (`fast_peek_wm` usando `base`/`tiny` en caché sin descargar mientras el modelo principal genera el `final`), pacing adaptativo (`avg_tx_ms`), early-commit seguro (solo desde el modelo principal) y buffer de captura `ScriptProcessorNode(2048)` con guard `audioActiveStateRef` en `useLiveSubtitles.ts`. Benchmark Ryzen 7 5700G: `base` **1.72×**, `small` **2.19×**, `turbo` **1.94×** (tests Python **43/43**, Vitest **305/305**).
- `(local)` — Fix crítico de subtítulos JP en vivo en Windows: fallback/default `auto` en CPU (`has_mlx=False`) ahora usa `medium` (`Whisper Small`, 1.37 s / 3 s audio) en lugar de `large-v3-turbo-ct2` (11.2 s / 2 s audio que saturaba la cola), intervalos CPU holgados (`22400/32000` muestras), `beam_size=1` en JP CPU, filtro BGM menos agresivo en pase final (`nsp < 0.42`, `alp > -0.78`), recuperación automática tras 2 `stt_timeout` consecutivos + buffer `stderr` en `sttWorker.cjs`, sink `<audio muted>` adjunto a `document.body` + downmix estéreo + cola máx. 12 bloques en `useLiveSubtitles.ts`, y estados/avisos visibles + `--card-radius: 0px` Pixel Art en `subtitle_overlay.html`.
- `(local)` — Reemplazo de todos los `<datalist>` nativos por `SumiCombobox` temado en portal (`AiSetupWizard` y `ManualCardEditorItem`), creación de [`VISUAL_DESIGN_GUIDE.md`](VISUAL_DESIGN_GUIDE.md) con el registro vivo de rechazos del usuario (`R-01`–`R-05`) enlazado desde `AGENTS.md`, y test guardia en `SumiCombobox.test.tsx` que prohíbe `<select>` y `<datalist>` nativos.
- `(local)` — Soporte universal para cualquier modelo de transcripción de voz ASR (`Qwen-ASR`, `Whisper`, `Cohere`, `Parakeet`, `Voxtral`, `SenseVoice`, `Moonshine`, `Wav2Vec2`, carpetas locales leyendo `config.json`/formato, repos HF y APIs HTTP `/audio/transcriptions`), adaptadores `TransformersAsrAdapter` + `CustomOnnxAsrAdapter` en `stt_worker.py`, chips de ejemplo en `AiSetupWizard`, y confirmación visual `0px` en `Pixel Art`.
- `(local)` — Limpieza de 3 instaladores/zips viejos del Escritorio (`SUMIKOTO.lnk` intacto), soporte universal para empresas pequeñas/no reconocidas (`KNOWN_INDIE_PROVIDERS`, `probeCustomOpenAiEndpoint`, `customProviders` cifrado con `safeStorage`), modelos Whisper/STT propios con detección automática `Rápido`/`Medio`/`Alto` y fallback seguro al predeterminado (`sttCatalog.ts`, `stt_worker.py`, `ipcHandlers.cjs`), y pulido visual Sumi-e en «Conectar IA» (cinta activa, sellos hanko kanji, conteo en filtros y `Pixel Art` cuadrado).
- `(local)` — Hub inteligente «Conectar IA» (auto-detección de empresa y modelos desde API Key, filtros, precios/privacidad/visión, `IA en Automático` con failover 429, estilo Sumi-e en 5 temas), fix P0 `decryptSensitiveSave` + `apiKeysByProvider` cifrado, validación LAN segura en `net.cjs` (`localhost.evil.com`/`169.254.x.x` bloqueados).
- `6b8fcad` — `AGENTS.md` y `docs/AI_HANDOFF_ROADMAP.md` para continuidad entre PCs.
- `0d92fb2` — QA fixes, `safeStorage` para `ai_config.apiKey`, `React.lazy` modales (−62.6% bundle inicial), fix SRS primera aparición, barra de progreso en práctica, `LICENSE` propietario.
- `5d56bc4` — Barra lateral `AiSidebar` scrolleable con acordeones `Respuesta y voz` y `Ajustes y uso`.
- `10fc393` — Bloqueo estricto de idioma en modelos exclusivos (`Solo JP` / `Solo ES`) y exclusión de `kotoba` en `auto` mixed.
- `3be6737` — Fixes de compatibilidad Windows (`GlobalMemoryStatusEx`, modelos bundled offline en `auto`, `fallback_note` honesto, avisos multiplataforma).
- `f7f57f8` — Selector STT de 2 niveles (`Modelo` + `Rápido/Medio/Alto`).
- `5a7aa64` — Modo `auto` + Cohere 2/Nano, Qwen3-ASR 0.6B/1.7B, Voxtral 4B, Anime-Whisper y Parakeet TDT 0.6B v3.
- `9f15ce0` — MLX GPU (`mlx-whisper`), Kotoba v2.0, `LocalAgreement-2` y filtro anti-aliasing 7.2 kHz.
- `87ab5cd` / `a88c866` / `4538adc` / `bb5b2c6` — Ventana macOS `hiddenInset`, minimizar desde fullscreen, toggle `Historial ON/OFF`, rediseño historial JP, voz larga 45 s, filtro música/alucinaciones y overlay multi-monitor.
