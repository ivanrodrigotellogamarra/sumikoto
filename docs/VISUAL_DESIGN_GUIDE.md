# SUMIKOTO — Guía de Diseño Visual y Registro de Rechazos (NO REPETIR)

Este documento es la **fuente de verdad visual y de experiencia de usuario** para cualquier asistente de IA o desarrollador que trabaje en SUMIKOTO (en Windows o macOS).

> **Lectura obligatoria** antes de crear o modificar componentes UI, CSS, modales, desplegables o flujos de configuración. Compleméntalo con [`../AGENTS.md`](../AGENTS.md) y [`AI_HANDOFF_ROADMAP.md`](AI_HANDOFF_ROADMAP.md).

---

## 1. Identidad visual de SUMIKOTO
- Estética propia **Sumi-e japonesa**: papel washi cálido, tinta carbón, acento bermellón de sello hanko (`#9e2a20`), matcha (`#2f6c39`), índigo (`#284f5c`) y ocre (`#8c581e`).
- Sellos hanko kanji compactos (`24×24px` / `30×30px`) para dar identidad a secciones y proveedores.
- **Regla de oro**: si el usuario comparte capturas de *otra* app como referencia de **funcionalidad u opciones**, copia únicamente la capacidad lógica/UX — **jamás** el estilo visual (colores, bordes, estética Discord/Material, etc.). Todo debe verse 100 % nativo de SUMIKOTO.

---

## 2. Contrato de los 5 temas oficiales

| Tema | Clase CSS en `.viewport-shell` | Superficies / Texto / Acento clave | Reglas específicas |
|---|---|---|---|
| **Tinta Clara** (`sumie`) | *(base)* | Papel washi claro `#fffdf8` / `#faf2e2`, tinta `#1c2024` / `#2b180c`, bermellón `#9e2a20` | `color-scheme: light`, sombras suaves, bordes finos `rgba(77,49,27,0.22)` |
| **Tinta Negra** (`sumie_dark`) | `.theme-dark` | `--dk-bg: #0c0e12`, `--dk-rail: #12151b`, `--dk-surface: #171b22`, `--dk-surface-2: #1e232c`, texto `--dk-text: #ece8df`, secundario `--dk-muted: #9fa6b0`, acento `--dk-accent: #c93d30` | `color-scheme: dark`, menús flotantes oscuros (`#141922`), contraste alto, **cero** popups blancos del SO |
| **Noche Índigo** (`indigo_night`) | `.theme-dark.theme-indigo-night` | `--dk-bg: #0b111e`, `--dk-rail: #101829`, `--dk-surface: #152035`, texto `--dk-text: #eaf0fa`, acento `--dk-accent: #d44a3a` | Hereda base oscura + matices azul noche y selección `#9cc4ff` |
| **Sakura** (`sakura_warm`) | `.theme-sakura-warm` | Papel rosado `#fff9fa` / `#f9e7ec`, texto `#2f1a23`, acento `#b53855` | `color-scheme: light`, bordes `rgba(132,54,76,0.24)` |
| **Pixel Art** (`pixel`) | `.theme-pixel` | Pergamino `#f3e4c3` / `#fbf2de`, tinta `#2b180c`, bordes `#4d2e17`, acento `#8f261d` | **Obligatorio `border-radius: 0`** en *todos* los controles, botones, pills, selects, menús, interruptores, tarjetas y banners. Tipografías `Jersey15` / `PixelifySans` en títulos. |

---

## 3. Reglas obligatorias de componentes y layout
1. **Cero desplegables nativos del sistema operativo**:
   - **Prohibido** usar `<select>` o `<datalist>` nativos en `src/**/*.tsx`.
   - Para listas cerradas usar **`SumiSelect`** ([`src/components/SumiSelect.tsx`](../src/components/SumiSelect.tsx)).
   - Para campos de texto con sugerencias usar **`SumiCombobox`** ([`src/components/SumiCombobox.tsx`](../src/components/SumiCombobox.tsx)).
   - Ambos renderizan vía `createPortal` dentro de `.viewport-shell`, reutilizando `.sumi-select-menu` / `.sumi-select-option` para heredar automáticamente los 5 temas.
   - Existe un **test guardia automático** en [`src/components/SumiCombobox.test.tsx`](../src/components/SumiCombobox.test.tsx) que falla si alguien reintroduce `<select>` o `<datalist>`.
2. **Consistencia en controles**:
   - Scrollbars delgados estilizados, `focus-visible` limpio sin bordes gruesos por defecto de Chromium, toggles y sliders temados en los 5 estilos.
   - Respetar clases de plataforma: `.has-custom-window-bar` en Windows y `.is-mac-desktop` en macOS (nunca tapar controles ni semáforo).
   - Sin desbordes horizontales ni texto recortado a **`1280×720`**.
3. **Flexibilidad de producto (no encerrar al usuario)**:
   - Nunca limitar proveedores de IA solo a empresas grandes; permitir siempre empresas pequeñas, endpoints OpenAI-compatibles y detección por dominio/URL.
   - Nunca limitar modelos propios de voz solo a Whisper; soportar cualquier modelo de transcripción de voz (Qwen-ASR, Whisper, Cohere, Parakeet, Voxtral, SenseVoice, Moonshine, Wav2Vec2, repos HF, carpetas locales o API HTTP `/audio/transcriptions`) con fallback seguro al predeterminado.
4. **Checklist visual obligatorio antes de entregar cambios UI**:
   - Verificar visualmente en navegador real (`1280×720`) **mínimo** `Tinta Clara`, `Tinta Negra` y `Pixel Art`.
   - Abrir explícitamente los modales, drawers y **desplegables** modificados (no solo la pantalla cerrada).
   - Confirmar **0 errores de consola** y **0 requests de red fallidos**.

---

## 4. Registro vivo de cosas rechazadas por el usuario (NO REPETIR)

> Toda IA debe leer esta tabla **antes** de diseñar o editar UI/UX y **respetarla sin excepciones**.

| ID | Fecha | Qué rechazó / corrigió el usuario | Regla permanente para no repetirlo | Estado |
|---|---|---|---|---|
| **R-01** | 2026-12-30 | Desplegable blanco nativo del SO en `ID de modelo manual` sobre tema oscuro (`<datalist>` nativo). | **Prohibido `<datalist>` y `<select>` nativos** en toda la app. Usar siempre `SumiCombobox` o `SumiSelect` con portal dentro de `.viewport-shell`. Protegido por test guardia en `SumiCombobox.test.tsx`. | Corregido y blindado |
| **R-02** | 2026-12-30 | Mezclar el estilo visual de capturas de referencia de otra app (tema oscuro Discord/Material) con SUMIKOTO. | Las capturas externas solo indican **qué opciones/funciones** quiere el usuario; el diseño visual debe ser **100 % Sumi-e de SUMIKOTO** en los 5 temas. | Aplicado |
| **R-03** | 2026-12-30 | Bordes redondeados residuales (`toggle-pill`, `ai-ribbon-count`, `SumiSelect`, `ai-ns-row`, `ai-conn-banner`, menús desplegables) dentro del tema `Pixel Art`. | En `.viewport-shell.theme-pixel`, **todo** control, contenedor, pill, tarjeta, menú flotante y botón debe tener `border-radius: 0`. | Corregido |
| **R-04** | 2026-12-30 | Restringir el hub de IA solo a empresas grandes, o el selector de modelo de voz propio solo a Whisper. | Diseñar siempre extensibilidad abierta: empresas chicas/custom por URL + detección automática, y cualquier modelo de transcripción de voz (ASR/STT) con clasificación de familia/motor/nivel y fallback seguro al predeterminado. | Corregido |
| **R-05** | 2026-12-29 | Etiquetas ambiguas (`Online/Offline` confundido con modelos locales) y avisos que solo mencionaban un SO o modelo viejo. | Usar etiquetas claras en español orientadas al usuario (`Buscar web` en vez de `Online/Offline`) y redacción multiplataforma (Windows + macOS). | Corregido |
| **R-06** | 2026-12-30 | El ícono de música `♪` (`display: none` ↔ `inline-flex`) desplazaba horizontalmente la oración de los subtítulos cada vez que aparecía o desaparecía. | Los indicadores de estado (`♪`, `●`, insignias vivas) nunca deben usar `display: none` dentro de la fila de texto ni desplazar subtítulos (`0 px` de salto horizontal/vertical garantizado mediante canal lateral de ancho fijo + `opacity: 0; visibility: hidden`, o ubicados al final del encabezado). | Corregido |
| **R-07** | 2026-12-31 | Mostrar la lectura en kana (`いう`, `ともだちに「ありがとう」という。`) en los modos `Palabra completa` y `Oración completa` de `KANJI`. | En `Palabra completa` y `Oración completa` **nunca** mostrar pista de lectura kana (ni exponer el toggle `Con kana / Solo significado` fuera de `1 kanji`), ya que revela el kana y las partículas que el usuario debe trazar. Protegido por test guardia en `KanjiModal.test.tsx`. | Corregido y blindado |
| **R-08** | 2026-12-31 | Encuadre roto en modales (`COMENZAR` saliendo sobre el marco superior y bandeja de tiza inferior del pizarrón; modales `Pixel Art` desbordando el pergamino y los tableros enmarcados). | Ningún `.kotobako-scroll-safe` / `.kana-scroll-safe` puede exceder el área interior pintada de su fondo (`1344×756`): `bg_kotobako.png` `≤ 36 * var(--ku)` / `64cqh`; `bg_pizarron_sumie.png` `≤ 38.2 * var(--ku)` / `68.5cqh`; tableros con marco (`.is-framed-sheet` en Pixel Art y `:not(.is-pizarron)` en Sumi-e) `≤ 39.5 * var(--ku)` / `70.5cqh`. Protegido por test guardia en `themeModules.test.ts`. | Corregido y blindado |
| **R-09** | 2026-12-31 | Texto marrón oscuro casi ilegible sobre pizarrón oscuro en `KanjiSummaryView` y hover negro/transparente en botones secundarios (`← Cambiar kana`) en `Tinta Negra` / `Noche Índigo` porque `.theme-dark` también lleva `.theme-sumie`. | Toda pantalla no-pizarrón y todo `:hover:not(:disabled)` definido bajo `.viewport-shell.theme-sumie` debe tener override explícito de igual o mayor especificidad en `.viewport-shell.theme-dark` (`--dk-text` / `--dk-muted` / `--dk-surface-2`). Protegido por test guardia en `themeModules.test.ts`. | Corregido y blindado |
| **R-10** | 2026-12-31 | El ítem `Conectar IA y voz` quedaba recortado fuera de `.ai-main-stage` dentro del popover de modelos en macOS cuando el compositor hero abría hacia abajo. | `AiModelSelector` debe medir el espacio disponible dentro de `.ai-main-stage` / `.viewport-shell`, voltear dirección (`is-up` / `is-down`) si hace falta y limitar `maxHeight` dejando fija la cabecera y el footer (`Nivel de pensamiento`, `IA en Automático`, `Conectar IA y voz`) mientras solo scrollea `.ai-model-list-scroll`. Protegido por test en `AiPillComposer.test.tsx`. | Corregido y blindado |

---

## 5. Protocolo obligatorio de actualización
Cada vez que el usuario **rechace algo visual, señale un fallo estético/UX o diga "esto no está bien / no me gusta"**:
1. Corrige el problema raíz **y** busca ocurrencias similares en todo el repositorio (no solo el archivo de la captura).
2. Añade una nueva fila **`R-XX`** en la **§4** de este documento en el **mismo turno**, explicando qué no se aprobó y la regla exacta para no volver a repetirlo.
3. Si la regla es verificable automáticamente (como prohibir un tag HTML o exigir un override CSS), añade un test guardia en Vitest.
4. Deja constancia breve en [`AI_HANDOFF_ROADMAP.md`](AI_HANDOFF_ROADMAP.md).
