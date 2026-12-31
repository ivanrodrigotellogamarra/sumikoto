# SUMIKOTO

Aplicación de escritorio para estudiar japonés pensada para hispanohablantes, con estética **Sumi-e japonesa**, almacenamiento local-first, reconocimiento de escritura con tableta gráfica, subtítulos en vivo y tutor de IA con voz y visión.

> Licencia: **GNU GPL v3.0 (`GPL-3.0-or-later`)** — consulta [`LICENSE`](LICENSE).

---

## Descargas

Descarga la última versión compilada desde **[GitHub Releases](https://github.com/ivanrodrigotellogamarra/sumikoto/releases/latest)**:

- **Windows (portable)**: `SUMIKOTO.1.0.0.exe` (incluye runtime STT offline con Whisper `tiny` + `base` y soporte `onnx-asr`).
- **macOS (Apple Silicon)**: `SUMIKOTO-1.0.0-arm64.dmg`.

---

## Funciones principales

- **`COMENZAR` (práctica adaptativa con SRS)**: bloques de 5 tarjetas, repaso espaciado por tiempo, modos `1 Palabra`, `Frase · 1 palabra` y `Oración completa` con teclado o tableta gráfica.
- **`KANJI` (solo tableta)**: 3 modos de trazo secuencial — `1 kanji`, `Palabra completa` y `Oración completa` (sin pista de kana en palabra/oración para evitar ayudas indebidas).
- **`KANA`**: práctica interactiva de Hiragana, Katakana o ambos con matriz configurable e historial de errores.
- **`GRAMÁTICA`**: 38 puntos gramaticales integrados vinculados al mazo activo con fórmulas, ejemplos, furigana opcional y quiz.
- **`PRÁCTICA IA`**:
  - Conecta proveedores en la nube (grandes, alternativos o cualquier endpoint OpenAI-compatible) o locales (LM Studio, Ollama, etc.).
  - **`IA en Automático`**: selecciona el mejor modelo según la tarea y hace failover ante errores o congestión.
  - Llamadas de voz en tiempo real, lectura en voz alta y observación opcional de pantalla o cámara.
  - **Subtítulos JP en vivo** con overlay flotante click-through, detección musical (`♪`), diccionario/furigana al pasar el cursor y motores locales (`Whisper`, `Anime-Whisper`, `Kotoba v2.0`, `Cohere 2 Nano`, `Qwen3-ASR`, `Parakeet TDT`, `Voxtral` en macOS MLX y modelos ASR personalizados).
- **`PERFILES` y `Sincronizar PC`**: progreso independiente por perfil, exportación/importación JSON (sin claves de IA) y fusión segura entre Windows y macOS sin duplicar perfiles.
- **`IMPORTAR MAZO`**: soporte para `.apkg`, `.csv`, `.tsv`, `.txt`, `.json` y creador manual de mazos.
- **5 estilos visuales**: `Tinta Clara`, `Tinta Negra`, `Noche Índigo`, `Sakura` y `Pixel Art`.

---

## Seguridad y privacidad

- Almacenamiento local-first; los respaldos JSON **nunca** exportan API keys.
- Las claves de IA se cifran en reposo mediante Electron `safeStorage` (DPAPI en Windows / Keychain en macOS).
- Ventanas Electron con `sandbox: true`, CSP estricta, bloqueo de URLs internas/metadata y límites anti-Zip-Bomb / anti-ReDoS en importadores y respaldos.

---

## Desarrollo y compilación

Requisitos: **Node.js 22+**, **npm** y **Python 3.11+** (opcional para tests y runtime STT).

```bash
# Instalar dependencias
npm ci

# Desarrollo en navegador (Vite)
npm run dev

# Desarrollo en escritorio (Electron)
npm run desktop

# Verificación completa
npm run typecheck
npm run lint
npm test
npm run test:py
npm run build
```

### Empaquetar instaladores

```bash
# Windows portable (.exe con runtime STT offline)
npm run setup:stt:win
npm run prepare:whisper:win
npm run build:exe

# macOS Apple Silicon (.dmg)
npm run build:mac:arm64
```

Para documentación técnica, arquitectura y guía visual, revisa [`AGENTS.md`](AGENTS.md), [`docs/VISUAL_DESIGN_GUIDE.md`](docs/VISUAL_DESIGN_GUIDE.md) y [`docs/AI_HANDOFF_ROADMAP.md`](docs/AI_HANDOFF_ROADMAP.md).
