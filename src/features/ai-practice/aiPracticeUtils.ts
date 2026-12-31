import type React from 'react';
import { normalizeElapsedTimestampsForTts, type TtsLang } from '../../core/audio';
import { uint8ToBase64 } from '../../shared/audioEncoding';
import type { AiProviderId, AiThinkingLevel, AiTurnMetrics } from '../../types/app';

export type AiSubTab = 'chat' | 'call';
export type SetupTrack = 'gemini' | 'local' | 'other';
export type AiConnDotState = 'online' | 'offline' | 'checking';

export interface LiveGenStats {
  msgId: string | null;
  startedAt: number;
  elapsedMs: number;
  estInputTokens: number;
  estOutputTokens: number;
  firstTokenAt: number | null;
  modelId?: string;
}

export interface GenProgressState {
  msgId: string | null;
  pct: number;
  currentWords: number;
  targetWords: number;
  chunkIndex: number;
  elapsedMs: number;
  isLongForm: boolean;
  autoLabel?: string;
}

export interface ReadAloudProgressState {
  msgId: string;
  pct: number;
  chunkIdx: number;
  totalChunks: number;
  spokenWords: number;
  totalWords: number;
  paused: boolean;
  status: 'loading' | 'playing' | 'paused' | 'waiting_ai';
  currentSnippet: string;
  isLiveStream?: boolean;
  remainingSec: number;
}

export interface TtsScrubHoverState {
  msgId: string;
  pct: number;
  idx: number;
  totalChunks: number;
  snippet: string;
  remainingSec: number;
}

export interface MappedTtsSegment {
  idx: number;
  localFrac: number;
  pct: number;
  spokenWords: number;
  snippet: string;
  totalChunks: number;
  remainingSec: number;
}

export interface ContextUsageSummary {
  used: number;
  available: number;
  maxWin: number;
  pct: number;
}

export interface ChatUsageSummary {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  estimatedCount: number;
  lastMetrics: AiTurnMetrics | null;
}

export interface ReadAloudSessionState {
  msgId: string;
  segments: { text: string; lang: TtsLang }[];
  weights: number[];
  prefixChars: number[];
  totalChars: number;
  totalWords: number;
  currentIdx: number;
  measuredSecAt1x: (number | null)[];
  calSecEs: number;
  calCharsEs: number;
  calSecJa: number;
  calCharsJa: number;
  lastSegFrac: number;
  isLiveStream: boolean;
}

export const THINKING_LEVEL_OPTIONS: { id: AiThinkingLevel; label: string; desc: string }[] = [
  { id: 'low', label: 'Bajo', desc: 'Rápido y eficiente' },
  { id: 'medium', label: 'Medio', desc: 'Profundidad equilibrada' },
  { id: 'high', label: 'Alto', desc: 'Muy minucioso' },
  { id: 'ultra', label: 'Ultra', desc: 'Análisis profundo + investigación web (2 rondas)' },
];

export const THINKING_LEVEL_LABELS: Record<AiThinkingLevel, string> = {
  low: 'Bajo',
  medium: 'Medio',
  high: 'Alto',
  ultra: 'Ultra',
};

export const TTS_SPEED_OPTIONS = [1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 0.8] as const;

export const VIRTUAL_LOOPBACK_MIC_RE =
  /(stereo\s*mix|mezcla\s*est[eé]reo|what\s*u\s*hear|loopback|monitor\s*of|cable\s*output|voicemeeter|virtual\s*audio|wave\s*out|blackhole|soundflower|vb-audio|wave\s*link|steelseries\s*sonar|sonar\s*-|broadcast\s*stream|desktop\s*audio|system\s*audio|aux\s*output|mix\s*bus|elgato.*stream|virtual\s*cable|scream)/i;

const VIDEO_ECHO_NORM_KEEP_RE = /[^a-záéíóúüñ0-9\u3040-\u309f\u4e00-\u9faf]+/g;

export function joinDictatedText(base: string, chunk: string): string {
  const b = base.trim();
  const c = chunk.trim();
  if (!b) return c;
  if (!c) return b;
  return /[。！？、]$/.test(b) ? `${b}${c}` : `${b} ${c}`;
}

export function shortModelLabel(modelId: string): string {
  const clean = modelId.trim();
  if (!clean) return 'Modelo';
  const parts = clean.split('/');
  const leaf = parts[parts.length - 1];
  return leaf.length > 20 ? `${leaf.slice(0, 19)}…` : leaf;
}

export function computeCanvasLuma16(
  canvas: HTMLCanvasElement,
  scratchRef: React.MutableRefObject<HTMLCanvasElement | null>,
): Uint8Array | null {
  try {
    let sc = scratchRef.current;
    if (!sc) {
      sc = document.createElement('canvas');
      sc.width = 16;
      sc.height = 16;
      scratchRef.current = sc;
    }
    const sctx = sc.getContext('2d', { willReadFrequently: true });
    if (!sctx) return null;
    sctx.drawImage(canvas, 0, 0, 16, 16);
    const data = sctx.getImageData(0, 0, 16, 16).data;
    const out = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) {
      const o = i * 4;
      out[i] = Math.round(data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114);
    }
    return out;
  } catch {
    return null;
  }
}

export function hasLumaChanged(
  prev: Uint8Array | null,
  next: Uint8Array | null,
  threshold = 11,
): boolean {
  if (!next) return false;
  if (!prev || prev.length !== next.length) return true;
  let totalDiff = 0;
  for (let i = 0; i < next.length; i += 1) {
    totalDiff += Math.abs(next[i] - prev[i]);
  }
  return totalDiff / next.length >= threshold;
}

export async function captureLiveTrackFrame(
  stream: MediaStream | null,
  video: HTMLVideoElement | null,
  canvasRef: React.MutableRefObject<HTMLCanvasElement | null>,
  maxSide: number,
  options?: {
    quality?: number;
    lumaScratchRef?: React.MutableRefObject<HTMLCanvasElement | null>;
    cropBottomFraction?: number;
  },
): Promise<{ base64: string; mimeType: string; luma?: Uint8Array | null } | null> {
  const quality = options?.quality ?? 0.78;
  const drawToJpeg = (
    src: CanvasImageSource,
    srcW: number,
    srcH: number,
  ): { base64: string; mimeType: string; luma?: Uint8Array | null } | null => {
    if (!srcW || !srcH) return null;
    const cropFrac = options?.cropBottomFraction;
    const useCrop = typeof cropFrac === 'number' && cropFrac > 0 && cropFrac < 1;
    const cropH = useCrop ? Math.max(1, Math.round(srcH * cropFrac)) : srcH;
    const cropY = useCrop ? Math.max(0, srcH - cropH) : 0;
    const scale = Math.min(1, maxSide / Math.max(srcW, cropH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(cropH * scale));
    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Dibujar siempre sin espejo para que la IA lea texto y kanji en orientación correcta
    if (useCrop) {
      ctx.drawImage(src, 0, cropY, srcW, cropH, 0, 0, w, h);
    } else {
      ctx.drawImage(src, 0, 0, w, h);
    }
    const luma = options?.lumaScratchRef
      ? computeCanvasLuma16(canvas, options.lumaScratchRef)
      : undefined;
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    return { base64: dataUrl.slice(commaIdx + 1), mimeType: 'image/jpeg', luma };
  };

  // Intenta extraer el fotograma vivo directo del MediaStreamTrack (funciona incluso en segundo plano/oculta)
  const track = stream?.getVideoTracks?.()[0];
  const ImageCaptureCtor = (
    window as unknown as {
      ImageCapture?: new (t: MediaStreamTrack) => { grabFrame: () => Promise<ImageBitmap> };
    }
  ).ImageCapture;
  if (track && track.readyState === 'live' && typeof ImageCaptureCtor === 'function') {
    try {
      const cap = new ImageCaptureCtor(track);
      const bitmap = await Promise.race([
        cap.grabFrame(),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('grabFrame_timeout')), 1200),
        ),
      ]);
      try {
        return drawToJpeg(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback al elemento <video> si ImageCapture falla o no está soportado
    }
  }

  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    return null;
  }
  return drawToJpeg(video, video.videoWidth, video.videoHeight);
}

export function sanitizeTextForSpeech(raw: string): string {
  return normalizeElapsedTimestampsForTts(
    String(raw || '')
      .replace(/^\s*#{1,6}\s+/gm, '')
      .replace(/^\s*(?:[-*_]\s*){3,}$/gm, ' ')
      .replace(/^\s*[*•-]\s+/gm, '')
      .replace(/\*+|_{2,}|`+/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim(),
  );
}

export function formatAudioCountdown(totalSec: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(totalSec) ? totalSec : 0));
  if (s >= 3600) {
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    return `${hh}h ${String(mm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`;
  }
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${mm}:${String(ss).padStart(2, '0')}`;
}

export function getEstimatedChunkSecAt1x(sess: ReadAloudSessionState, idx: number): number {
  const measured = sess.measuredSecAt1x[idx];
  if (typeof measured === 'number' && measured > 0.1) return measured;
  const seg = sess.segments[idx];
  if (!seg) return 0;
  const chars = Math.max(1, seg.text.length);
  if (seg.lang === 'ja') {
    const baseSecPerChar = 1 / 6.2;
    const secPerChar =
      sess.calCharsJa > 0
        ? baseSecPerChar * 0.25 + (sess.calSecJa / sess.calCharsJa) * 0.75
        : baseSecPerChar;
    return Math.max(0.4, chars * secPerChar);
  }
  const baseSecPerChar = 1 / 15.2;
  const secPerChar =
    sess.calCharsEs > 0
      ? baseSecPerChar * 0.25 + (sess.calSecEs / sess.calCharsEs) * 0.75
      : baseSecPerChar;
  return Math.max(0.35, chars * secPerChar);
}

export function recordSessionChunkDuration(
  sess: ReadAloudSessionState,
  idx: number,
  durationSec: number | undefined,
): void {
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0.15) {
    return;
  }
  if (sess.measuredSecAt1x[idx] !== null) return;
  const seg = sess.segments[idx];
  if (!seg) return;
  sess.measuredSecAt1x[idx] = durationSec;
  const chars = Math.max(1, seg.text.length);
  if (seg.lang === 'ja') {
    sess.calSecJa += durationSec;
    sess.calCharsJa += chars;
  } else {
    sess.calSecEs += durationSec;
    sess.calCharsEs += chars;
  }
}

export function estimateSessionRemainingSec(
  sess: ReadAloudSessionState,
  idx: number,
  segFrac: number,
  rate: number,
): number {
  if (sess.segments.length === 0) return 0;
  const safeIdx = Math.max(0, Math.min(sess.segments.length - 1, idx));
  const clampedFrac = Math.max(0, Math.min(1, segFrac));
  let remAt1x = getEstimatedChunkSecAt1x(sess, safeIdx) * (1 - clampedFrac);
  for (let k = safeIdx + 1; k < sess.segments.length; k += 1) {
    remAt1x += getEstimatedChunkSecAt1x(sess, k);
  }
  return Math.max(0, remAt1x / Math.max(0.5, Math.min(2.0, rate || 1.0)));
}

export function trackFromProvider(provider: AiProviderId): SetupTrack {
  if (provider === 'gemini') return 'gemini';
  if (provider === 'ollama' || provider === 'lmstudio') return 'local';
  return 'other';
}

export function extractPortFromUrl(url: string, fallback: string): string {
  try {
    const parsed = new URL(url.trim());
    return parsed.port || fallback;
  } catch {
    return fallback;
  }
}

export function buildLocalBaseUrl(provider: 'ollama' | 'lmstudio', port: string): string {
  const cleanPort = port.replace(/\D/g, '') || (provider === 'lmstudio' ? '1234' : '11434');
  return provider === 'lmstudio'
    ? `http://127.0.0.1:${cleanPort}/v1`
    : `http://127.0.0.1:${cleanPort}`;
}

export function openExternalLink(url: string): void {
  if (window.sumikotoAPI?.openExternal) {
    void window.sumikotoAPI.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function buildProcessedMicStream(
  rawStream: MediaStream,
  enableNoiseSuppression: boolean,
): {
  audioCtx: AudioContext;
  outputNode: AudioNode;
  analyser: AnalyserNode;
  recordStream: MediaStream;
} {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const src = ctx.createMediaStreamSource(rawStream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;

  if (!enableNoiseSuppression) {
    src.connect(analyser);
    return { audioCtx: ctx, outputNode: src, analyser, recordStream: rawStream };
  }

  // Solo pasa-altos suave (85 Hz) para eliminar ruido de ventilador/vibración grave
  // SIN DynamicsCompressor ni lowpass agresivo (el compresor amplificaba el ruido de fondo).
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 85;
  highpass.Q.value = 0.707;

  src.connect(highpass);
  highpass.connect(analyser);

  let recordStream = rawStream;
  if (typeof ctx.createMediaStreamDestination === 'function') {
    const dest = ctx.createMediaStreamDestination();
    highpass.connect(dest);
    recordStream = dest.stream;
  }
  return { audioCtx: ctx, outputNode: highpass, analyser, recordStream };
}

export function downsampleFloat32ToInt16(
  input: Float32Array,
  inRate: number,
  outRate = 16000,
): Int16Array {
  if (inRate === outRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inRate / outRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
      count += 1;
    }
    const sample = count > 0 ? sum / count : input[Math.min(start, input.length - 1)] || 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

export function normalizeVideoEchoText(text: string): string {
  if (!text) return '';
  let out = '';
  const low = text.toLowerCase().trim();
  for (let i = 0; i < low.length; i += 1) {
    const code = low.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += low[i];
    }
  }
  return out.replace(VIDEO_ECHO_NORM_KEEP_RE, '');
}

export function isTextOverlapVideoEcho(
  micText: string,
  recentEntries: Array<{ text: string; at: number }>,
  maxAgeMs = 10000,
): boolean {
  const nm = normalizeVideoEchoText(micText);
  if (nm.length < 2 || recentEntries.length === 0) return false;
  const now = Date.now();
  const activeNorms: string[] = [];
  const checkOverlap = (ns: string) => {
    if (ns.length < 2) return false;
    if (nm.includes(ns) && ns.length >= 3) return true;
    if (ns.includes(nm)) return true;
    if (nm.length < 3 || ns.length < 3) return false;
    const bm = new Set<string>();
    const bs = new Set<string>();
    for (let i = 0; i < nm.length - 1; i += 1) bm.add(nm.slice(i, i + 2));
    for (let i = 0; i < ns.length - 1; i += 1) bs.add(ns.slice(i, i + 2));
    if (bm.size === 0) return false;
    let inter = 0;
    bm.forEach((bg) => {
      if (bs.has(bg)) inter += 1;
    });
    return inter / bm.size >= 0.45;
  };
  for (let i = recentEntries.length - 1; i >= 0; i -= 1) {
    const entry = recentEntries[i];
    if (now - entry.at > maxAgeMs) continue;
    const ns = normalizeVideoEchoText(entry.text);
    if (ns.length < 2) continue;
    activeNorms.unshift(ns);
    if (checkOverlap(ns)) return true;
  }
  if (activeNorms.length >= 2) {
    const joined = activeNorms[activeNorms.length - 2] + activeNorms[activeNorms.length - 1];
    if (checkOverlap(joined)) return true;
  }
  return false;
}

export async function pickPhysicalMicConstraints(useNs: boolean): Promise<MediaTrackConstraints> {
  const base: MediaTrackConstraints = {
    noiseSuppression: useNs,
    echoCancellation: true,
    autoGainControl: !useNs,
    channelCount: 1,
  };
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return base;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId);
    if (audioInputs.length === 0) return base;
    const defaultInput = audioInputs.find((d) => d.deviceId === 'default');
    const physicalInputs = audioInputs.filter(
      (d) =>
        d.deviceId !== 'default' &&
        d.deviceId !== 'communications' &&
        !VIRTUAL_LOOPBACK_MIC_RE.test(d.label || ''),
    );
    if (
      defaultInput &&
      VIRTUAL_LOOPBACK_MIC_RE.test(defaultInput.label || '') &&
      physicalInputs.length > 0
    ) {
      return { ...base, deviceId: { exact: physicalInputs[0].deviceId } };
    }
    if (!defaultInput && physicalInputs.length > 0) {
      return { ...base, deviceId: { ideal: physicalInputs[0].deviceId } };
    }
  } catch {
    // Si no se pueden enumerar dispositivos, usar restricciones por defecto
  }
  return base;
}

export async function encodeBlobToWav16kBase64(
  blob: Blob,
): Promise<{ base64: string; mimeType: string }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    return {
      base64: await blobToBase64(blob),
      mimeType: blob.type || 'audio/webm',
    };
  }
  let decodeCtx: AudioContext | null = null;
  try {
    const arr = await blob.arrayBuffer();
    decodeCtx = new AudioCtx();
    const decoded = await decodeCtx.decodeAudioData(arr.slice(0));
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const pcmF32 = rendered.getChannelData(0);
    const wavBytes = new Uint8Array(44 + pcmF32.length * 2);
    const view = new DataView(wavBytes.buffer);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + pcmF32.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, pcmF32.length * 2, true);
    for (let i = 0; i < pcmF32.length; i += 1) {
      const s = Math.max(-1, Math.min(1, pcmF32[i]));
      view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return { base64: uint8ToBase64(wavBytes), mimeType: 'audio/wav' };
  } catch {
    return {
      base64: await blobToBase64(blob),
      mimeType: blob.type || 'audio/webm',
    };
  } finally {
    if (decodeCtx) {
      decodeCtx.close().catch(() => {});
    }
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('No se pudo leer el audio.'));
        return;
      }
      const comma = reader.result.indexOf(',');
      resolve(comma >= 0 ? reader.result.slice(comma + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Error leyendo audio.'));
    reader.readAsDataURL(blob);
  });
}
