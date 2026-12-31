export interface CapturedScreenMoment {
  elapsedSec: number;
  dataUrl: string;
  luma: Uint8Array | null;
}

export interface ObservationStartIntent {
  mode: 'timed' | 'manual';
  durationSec: number | null;
  goalText: string;
}

export function formatElapsedClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatElapsedBadge(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  if (safe < 60) return `${safe}s`;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return s === 0 ? `${m}m` : `${m}m ${String(s).padStart(2, '0')}s`;
}

export function formatElapsedMomentEs(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  if (safe < 60) return `segundo ${safe}`;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (s === 0) return `minuto ${m}`;
  return `minuto ${m} con ${s} ${s === 1 ? 'segundo' : 'segundos'}`;
}

export function formatElapsedDurationEs(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  if (safe < 60) return `${safe} ${safe === 1 ? 'segundo' : 'segundos'}`;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  const minPart = `${m} ${m === 1 ? 'minuto' : 'minutos'}`;
  if (s === 0) return minPart;
  return `${minPart} y ${s} ${s === 1 ? 'segundo' : 'segundos'}`;
}

function normalizeForIntent(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const OBS_START_VERB_RE =
  /\b(analiz\w*|analic\w*|observ\w*|mir\w*|veas?|ver|fijate|fijarte|grab\w*|evalu\w*|revis\w*|chec\w*|sigue|sigueme|cheque\w*|monitore\w*|watch|record|analyze)\b/;

const OBS_OPEN_ENDED_RE =
  /\b(cuando te diga para|cuando diga para|hasta que te diga|hasta que diga|hasta que te avise|hasta que avise|cuando termine|cuando acabe|cuando te pregunte|cuando pare|dejes de grabar|deja de grabar.*analiz|a partir de ahora|empieza a grabar|empieza a observar|empieza a mirar|empieza a ver|empieces a grabar|empieces a observar|comienza a grabar|comienza a observar|mientras juego|mientras farmeo|mientras hago|y luego me dices|y despues me dices|cuando yo te diga|mira (?:este|el|mi) video(?: conmigo)?|veamos(?: esto| el video)? juntos|vamos a ver juntos|acompa[nñ]ame a ver|mira conmigo)\b/;

const OBS_SCREEN_SUBJECT_RE =
  /\b(pathing|partida|jugada|farmeo|juego|pantalla|video|clip|lo que hago|lo que voy a hacer|combo|pelea|boss|run|practica|lol|valorant|cs|dota|gameplay)\b/;

function parseSpanishDurationSeconds(norm: string): number | null {
  if (/\bmedio minuto\b/.test(norm)) return 30;
  if (/\b(?:un|1)\s*minuto\s*y\s*medio\b/.test(norm)) return 90;
  if (/\b(?:dos|2)\s*minutos?\s*y\s*medio\b/.test(norm)) return 150;
  if (/\b(?:un|1)\s*minuto\b/.test(norm)) return 60;
  if (/\b(?:dos|2)\s*minutos?\b/.test(norm)) return 120;
  if (/\b(?:tres|3)\s*minutos?\b/.test(norm)) return 180;
  if (/\b(?:cuatro|4)\s*minutos?\b/.test(norm)) return 240;
  if (/\b(?:cinco|5)\s*minutos?\b/.test(norm)) return 300;
  if (/\b(?:diez|10)\s*minutos?\b/.test(norm)) return 600;

  const minSecMatch = norm.match(
    /(?:proximos?|siguientes?|durante|por|en los?|en)\s*(?:los?\s*)?(\d+(?:[.,]\d+)?)\s*(?:m|min|mins|minuto|minutos)\s*(?:y\s*(\d+)\s*(?:s|seg|segs|segundo|segundos))?/,
  );
  if (minSecMatch) {
    const mins = parseFloat(minSecMatch[1].replace(',', '.'));
    const secs = minSecMatch[2] ? parseInt(minSecMatch[2], 10) : 0;
    if (Number.isFinite(mins)) {
      return Math.max(5, Math.min(3600, Math.round(mins * 60 + secs)));
    }
  }

  const secMatch = norm.match(
    /(?:proximos?|siguientes?|durante|por|en los?|en)\s*(?:los?\s*)?(\d+)\s*(?:s|seg|segs|segundo|segundos)\b/,
  );
  if (secMatch) {
    const secs = parseInt(secMatch[1], 10);
    if (Number.isFinite(secs)) {
      return Math.max(5, Math.min(3600, secs));
    }
  }

  const standaloneMatch = norm.match(/\b(\d+)\s*(s|seg|segs|segundos?|min|mins|minutos?)\b/);
  if (standaloneMatch && OBS_START_VERB_RE.test(norm)) {
    const num = parseInt(standaloneMatch[1], 10);
    const unit = standaloneMatch[2];
    if (Number.isFinite(num) && num > 0) {
      const total = unit.startsWith('min') ? num * 60 : num;
      return Math.max(5, Math.min(3600, total));
    }
  }

  return null;
}

export function detectObservationStartIntent(rawText: string): ObservationStartIntent | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length < 6) return null;
  const norm = normalizeForIntent(trimmed);

  // Evitar falsos positivos si el usuario solo hace una pregunta puntual ("¿qué ves?")
  if (/^(que ves|que hay en mi pantalla|que dice|puedes leer|traduce|explica)\b/.test(norm)) {
    return null;
  }

  const durationSec = parseSpanishDurationSeconds(norm);
  const hasStartVerb = OBS_START_VERB_RE.test(norm);
  const hasOpenPhrase = OBS_OPEN_ENDED_RE.test(norm);
  const hasSubject = OBS_SCREEN_SUBJECT_RE.test(norm);

  if (durationSec !== null && hasStartVerb) {
    return {
      mode: 'timed',
      durationSec,
      goalText: trimmed,
    };
  }

  if (hasOpenPhrase && (hasStartVerb || hasSubject)) {
    return {
      mode: 'manual',
      durationSec: null,
      goalText: trimmed,
    };
  }

  // Ejemplo: "quiero que analices mi pathing de lol y me digas donde lo hago bien"
  if (hasStartVerb && hasSubject && /\b(quiero que|necesito que|voy a|puedes)\b/.test(norm)) {
    return {
      mode: 'manual',
      durationSec: null,
      goalText: trimmed,
    };
  }

  return null;
}

export function detectObservationStopIntent(rawText: string): 'analyze' | 'cancel' | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const norm = normalizeForIntent(trimmed);

  if (
    /\b(cancela|cancelar|olvidalo|olvida eso|no analices|descarta|stop sin analizar|deja de grabar sin analizar)\b/.test(
      norm,
    )
  ) {
    return 'cancel';
  }

  // Solo cortar y analizar el bloque completo cuando el usuario lo pide EXPLÍCITAMENTE.
  // Comentarios o preguntas puntuales sobre el video ("mira esto", "¿qué opinas de este punto?") NO cortan la observación.
  if (
    /^(?:ya\s+)?(para|parale|detente|stop|basta|listo|termine|ya termine|acabe|ya acabe|corta)\b/.test(
      norm,
    ) ||
    /\b(deja de grabar|deja de ver|para de grabar|para de observar|para de mirar|corta y analiza|analiza todo|analiza lo que viste|analiza la grabacion|analiza los minutos|ya puedes analizar|ahora si analiza|ahora analizalo|y bien[,\s]+como me salio|como me salio todo|como lo hice en total|evalua todo)\b/.test(
      norm,
    ) ||
    /(止めて|録画終了|全部まとめて)/.test(trimmed)
  ) {
    return 'analyze';
  }

  return null;
}

function lumaDiffScore(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length !== b.length) return 100;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / a.length;
}

/** Reduce una grabación larga a un máximo de `maxKeep` fotogramas distribuidos uniformemente. */
export function thinCapturedMoments(
  frames: CapturedScreenMoment[],
  maxKeep = 320,
): CapturedScreenMoment[] {
  if (frames.length <= maxKeep || maxKeep < 2) return frames;
  const out: CapturedScreenMoment[] = [frames[0]];
  const step = (frames.length - 1) / (maxKeep - 1);
  for (let i = 1; i < maxKeep - 1; i += 1) {
    out.push(frames[Math.round(i * step)]);
  }
  out.push(frames[frames.length - 1]);
  return out;
}

function selectKeyMoments(
  frames: CapturedScreenMoment[],
  maxMoments: number,
): CapturedScreenMoment[] {
  if (frames.length <= maxMoments) return [...frames];
  if (maxMoments <= 1) return [frames[frames.length - 1]];
  if (maxMoments === 2) return [frames[0], frames[frames.length - 1]];

  const picked: CapturedScreenMoment[] = [frames[0]];
  const innerCount = maxMoments - 2;
  const span = (frames.length - 2) / innerCount;
  for (let b = 0; b < innerCount; b += 1) {
    const startIdx = Math.max(1, Math.floor(1 + b * span));
    const endIdx = Math.min(frames.length - 2, Math.max(startIdx, Math.floor(1 + (b + 1) * span) - 1));
    const prevRef = picked[picked.length - 1];
    let best = frames[Math.round((startIdx + endIdx) * 0.5)];
    let bestDiff = -1;
    for (let idx = startIdx; idx <= endIdx; idx += 1) {
      const d = lumaDiffScore(prevRef.luma, frames[idx].luma);
      if (d > bestDiff) {
        bestDiff = d;
        best = frames[idx];
      }
    }
    picked.push(best);
  }
  picked.push(frames[frames.length - 1]);
  return picked;
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function drawCoverCell(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  label: string,
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;

  ctx.save();
  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(dx, dy, dw, dh);

  const scale = Math.min(dw / iw, dh / ih);
  const sw = iw * scale;
  const sh = ih * scale;
  const ox = dx + (dw - sw) * 0.5;
  const oy = dy + (dh - sh) * 0.5;
  ctx.drawImage(img, ox, oy, sw, sh);

  // Marca de tiempo dorada en esquina superior izquierda
  ctx.font = 'bold 17px "Segoe UI", system-ui, sans-serif';
  const tw = Math.ceil(ctx.measureText(label).width);
  const padX = 8;
  const boxH = 26;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
  ctx.fillRect(dx + 8, dy + 8, tw + padX * 2, boxH);
  ctx.fillStyle = '#ffe678';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, dx + 8 + padX, dy + 8 + boxH * 0.5 + 0.5);
  ctx.restore();
}

export async function buildObservationStoryboards(
  frames: CapturedScreenMoment[],
  totalDurationSec: number,
  isLocalProvider: boolean,
): Promise<{
  images: { base64: string; mimeType: string }[];
  selectedTimestamps: string[];
  totalMoments: number;
}> {
  if (frames.length === 0) {
    return { images: [], selectedTimestamps: [], totalMoments: 0 };
  }

  const maxGrids = isLocalProvider
    ? totalDurationSec <= 45
      ? 2
      : totalDurationSec <= 180
        ? 4
        : totalDurationSec <= 420
          ? 6
          : 8
    : totalDurationSec <= 45
      ? 3
      : totalDurationSec <= 180
        ? 5
        : totalDurationSec <= 420
          ? 7
          : 10;
  const maxMoments = maxGrids * 4;
  const selected = selectKeyMoments(frames, maxMoments);
  const selectedTimestamps = selected.map((m) => formatElapsedMomentEs(m.elapsedSec));

  const images: { base64: string; mimeType: string }[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { images: [], selectedTimestamps, totalMoments: frames.length };
  }

  for (let i = 0; i < selected.length; i += 4) {
    const group = selected.slice(i, i + 4);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, 960, 540);

    const loaded = await Promise.all(group.map((m) => loadImageElement(m.dataUrl)));
    if (group.length === 1 && loaded[0]) {
      drawCoverCell(ctx, loaded[0], 0, 0, 960, 540, formatElapsedBadge(group[0].elapsedSec));
    } else {
      const cells: Array<[number, number]> = [
        [0, 0],
        [480, 0],
        [0, 270],
        [480, 270],
      ];
      for (let c = 0; c < group.length; c += 1) {
        const img = loaded[c];
        if (!img) continue;
        const [cx, cy] = cells[c];
        drawCoverCell(
          ctx,
          img,
          cx + 2,
          cy + 2,
          476,
          266,
          formatElapsedBadge(group[c].elapsedSec),
        );
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(480, 0);
      ctx.lineTo(480, 540);
      ctx.moveTo(0, 270);
      ctx.lineTo(960, 270);
      ctx.stroke();
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    const comma = dataUrl.indexOf(',');
    if (comma >= 0) {
      images.push({ base64: dataUrl.slice(comma + 1), mimeType: 'image/jpeg' });
    }
  }

  return {
    images,
    selectedTimestamps,
    totalMoments: frames.length,
  };
}
