import {
  HIRAGANA_STROKE_TEMPLATES,
  KATAKANA_STROKE_TEMPLATES,
  getKanaStrokeRange,
  getKanjiStrokeCount,
  type KanaStrokeTemplate,
  type NormalizedPt,
} from '../data/kanaStrokeTemplates';
import { KOTOBAKO_WORDS } from '../data/kotobakoWords';

export interface StrokePoint {
  x: number;
  y: number;
  pressure?: number;
  t?: number;
}

export type HandwritingStroke = StrokePoint[];
export type HandwritingScriptFilter = 'hiragana' | 'katakana' | 'kanji' | 'all';

export interface RecognitionCandidate {
  char: string;
  score: number;
}

const NORM_SIZE = 32;
const CHAMFER_SIZE = 24;
const ORIENT_GRID = 8;
const ORIENT_BINS = 4;
const TEMPLATE_CANVAS_SIZE = 96;

export const HIRAGANA_CHARS: string[] = [
  'あ', 'い', 'う', 'え', 'お',
  'か', 'き', 'く', 'け', 'こ',
  'が', 'ぎ', 'ぐ', 'げ', 'ご',
  'さ', 'し', 'す', 'せ', 'そ',
  'ざ', 'じ', 'ず', 'ぜ', 'ぞ',
  'た', 'ち', 'つ', 'て', 'と',
  'だ', 'ぢ', 'づ', 'で', 'ど',
  'な', 'に', 'ぬ', 'ね', 'の',
  'は', 'ひ', 'ふ', 'へ', 'ほ',
  'ば', 'び', 'ぶ', 'べ', 'ぼ',
  'ぱ', 'ぴ', 'ぷ', 'ぺ', 'ぽ',
  'ま', 'み', 'む', 'め', 'も',
  'や', 'ゆ', 'よ',
  'ら', 'り', 'る', 'れ', 'ろ',
  'わ', 'を', 'ん',
  'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ',
  'っ', 'ゃ', 'ゅ', 'ょ', 'ー',
];

export const KATAKANA_CHARS: string[] = [
  'ア', 'イ', 'ウ', 'エ', 'オ',
  'カ', 'キ', 'ク', 'ケ', 'コ',
  'ガ', 'ギ', 'グ', 'ゲ', 'ゴ',
  'サ', 'シ', 'ス', 'セ', 'ソ',
  'ザ', 'ジ', 'ズ', 'ゼ', 'ゾ',
  'タ', 'チ', 'ツ', 'テ', 'ト',
  'ダ', 'ヂ', 'ヅ', 'デ', 'ド',
  'ナ', 'ニ', 'ヌ', 'ネ', 'ノ',
  'ハ', 'ヒ', 'フ', 'ヘ', 'ホ',
  'バ', 'ビ', 'ブ', 'ベ', 'ボ',
  'パ', 'ピ', 'プ', 'ペ', 'ポ',
  'マ', 'ミ', 'ム', 'メ', 'モ',
  'ヤ', 'ユ', 'ヨ',
  'ラ', 'リ', 'ル', 'レ', 'ロ',
  'ワ', 'ヲ', 'ン',
  'ァ', 'ィ', 'ゥ', 'ェ', 'ォ',
  'ッ', 'ャ', 'ュ', 'ョ', 'ヴ', 'ー',
];

export const KANJI_CHARS: string[] = (() => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of KOTOBAKO_WORDS) {
    for (const ch of w.kanji) {
      if (/[\u4e00-\u9faf\u3005]/.test(ch) && !seen.has(ch)) {
        seen.add(ch);
        out.push(ch);
      }
    }
  }
  return out;
})();

interface ExtractedFeatures {
  orient: Float32Array;
  spatial16: Float32Array;
  dt: Float32Array;
  inkIdx: Uint16Array;
  logAspect: number;
}

const SMALL_KANA_SET = new Set([
  'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'っ', 'ゃ', 'ゅ', 'ょ',
  'ァ', 'ィ', 'ゥ', 'ェ', 'ォ', 'ッ', 'ャ', 'ュ', 'ョ',
]);

interface GlyphTemplate {
  char: string;
  features: ExtractedFeatures;
}

const FONT_SPECS = [
  '500 66px "MPLUS2", sans-serif',
  '700 66px "MPLUSRounded1c", "MPLUS2", sans-serif',
];

const templateBankCache = new Map<'hiragana' | 'katakana' | 'kanji', GlyphTemplate[]>();
let fontsReadyPromise: Promise<void> | null = null;

function waitForFonts(): Promise<void> {
  if (fontsReadyPromise) return fontsReadyPromise;
  if (typeof document === 'undefined' || !document.fonts?.ready) {
    fontsReadyPromise = Promise.resolve();
    return fontsReadyPromise;
  }
  fontsReadyPromise = Promise.race([
    document.fonts.ready.then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
  ]).catch(() => undefined);
  return fontsReadyPromise;
}

function createCanvas(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function computeDistanceTransform24(mask24: Uint8Array): {
  dt: Float32Array;
  inkIdx: Uint16Array;
} {
  const n = CHAMFER_SIZE;
  const total = n * n;
  const dt = new Float32Array(total);
  const inkList: number[] = [];
  const INF = 1e6;

  for (let i = 0; i < total; i += 1) {
    if (mask24[i] > 0) {
      dt[i] = 0;
      inkList.push(i);
    } else {
      dt[i] = INF;
    }
  }

  // Forward pass (3-4 Chamfer metric)
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const idx = y * n + x;
      let d = dt[idx];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dt[idx - 1] + 3);
      if (y > 0) d = Math.min(d, dt[idx - n] + 3);
      if (x > 0 && y > 0) d = Math.min(d, dt[idx - n - 1] + 4);
      if (x < n - 1 && y > 0) d = Math.min(d, dt[idx - n + 1] + 4);
      dt[idx] = d;
    }
  }

  // Backward pass
  for (let y = n - 1; y >= 0; y -= 1) {
    for (let x = n - 1; x >= 0; x -= 1) {
      const idx = y * n + x;
      let d = dt[idx];
      if (d === 0) continue;
      if (x < n - 1) d = Math.min(d, dt[idx + 1] + 3);
      if (y < n - 1) d = Math.min(d, dt[idx + n] + 3);
      if (x < n - 1 && y < n - 1) d = Math.min(d, dt[idx + n + 1] + 4);
      if (x > 0 && y < n - 1) d = Math.min(d, dt[idx + n - 1] + 4);
      dt[idx] = d;
    }
  }

  for (let i = 0; i < total; i += 1) {
    dt[i] /= 3.0;
  }

  return {
    dt,
    inkIdx: new Uint16Array(inkList),
  };
}

function extractFeaturesFrom32(
  gray32: Float32Array,
  logAspect: number,
): ExtractedFeatures {
  // 1. 4-orientation gradient energy map (8x8x4 = 256) with soft spatial & angular binning
  const orient = new Float32Array(ORIENT_GRID * ORIENT_GRID * ORIENT_BINS);
  const cellScale = ORIENT_GRID / NORM_SIZE;

  for (let y = 1; y < NORM_SIZE - 1; y += 1) {
    const gyCoord = y * cellScale - 0.5;
    const gy0 = Math.max(0, Math.min(ORIENT_GRID - 1, Math.floor(gyCoord)));
    const gy1 = Math.max(0, Math.min(ORIENT_GRID - 1, gy0 + 1));
    const wy1 = Math.max(0, Math.min(1, gyCoord - gy0));
    const wy0 = 1 - wy1;

    for (let x = 1; x < NORM_SIZE - 1; x += 1) {
      const tl = gray32[(y - 1) * NORM_SIZE + (x - 1)];
      const tc = gray32[(y - 1) * NORM_SIZE + x];
      const tr = gray32[(y - 1) * NORM_SIZE + (x + 1)];
      const ml = gray32[y * NORM_SIZE + (x - 1)];
      const mr = gray32[y * NORM_SIZE + (x + 1)];
      const bl = gray32[(y + 1) * NORM_SIZE + (x - 1)];
      const bc = gray32[(y + 1) * NORM_SIZE + x];
      const br = gray32[(y + 1) * NORM_SIZE + (x + 1)];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.hypot(gx, gy);
      if (mag < 0.04) continue;

      let theta = Math.atan2(gy, gx);
      if (theta < 0) theta += Math.PI;
      if (theta >= Math.PI) theta -= Math.PI;

      const binF = (theta / Math.PI) * ORIENT_BINS;
      const b0 = Math.floor(binF) % ORIENT_BINS;
      const b1 = (b0 + 1) % ORIENT_BINS;
      const wb1 = binF - Math.floor(binF);
      const wb0 = 1 - wb1;

      const gxCoord = x * cellScale - 0.5;
      const gx0 = Math.max(0, Math.min(ORIENT_GRID - 1, Math.floor(gxCoord)));
      const gx1 = Math.max(0, Math.min(ORIENT_GRID - 1, gx0 + 1));
      const wx1 = Math.max(0, Math.min(1, gxCoord - gx0));
      const wx0 = 1 - wx1;

      const c00 = (gy0 * ORIENT_GRID + gx0) * ORIENT_BINS;
      const c10 = (gy0 * ORIENT_GRID + gx1) * ORIENT_BINS;
      const c01 = (gy1 * ORIENT_GRID + gx0) * ORIENT_BINS;
      const c11 = (gy1 * ORIENT_GRID + gx1) * ORIENT_BINS;

      const w00 = mag * wx0 * wy0;
      const w10 = mag * wx1 * wy0;
      const w01 = mag * wx0 * wy1;
      const w11 = mag * wx1 * wy1;

      orient[c00 + b0] += w00 * wb0;
      orient[c00 + b1] += w00 * wb1;
      orient[c10 + b0] += w10 * wb0;
      orient[c10 + b1] += w10 * wb1;
      orient[c01 + b0] += w01 * wb0;
      orient[c01 + b1] += w01 * wb1;
      orient[c11 + b0] += w11 * wb0;
      orient[c11 + b1] += w11 * wb1;
    }
  }

  let normSq = 0;
  for (let i = 0; i < orient.length; i += 1) {
    normSq += orient[i] * orient[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 1e-6) {
    for (let i = 0; i < orient.length; i += 1) {
      orient[i] /= norm;
    }
  }

  // 2. Binary 24x24 mask for symmetric Chamfer distance
  const mask24 = new Uint8Array(CHAMFER_SIZE * CHAMFER_SIZE);
  for (let y = 0; y < CHAMFER_SIZE; y += 1) {
    const sy = Math.min(NORM_SIZE - 1, Math.floor((y + 0.5) * (NORM_SIZE / CHAMFER_SIZE)));
    for (let x = 0; x < CHAMFER_SIZE; x += 1) {
      const sx = Math.min(NORM_SIZE - 1, Math.floor((x + 0.5) * (NORM_SIZE / CHAMFER_SIZE)));
      if (gray32[sy * NORM_SIZE + sx] > 0.22) {
        mask24[y * CHAMFER_SIZE + x] = 1;
      }
    }
  }

  const { dt, inkIdx } = computeDistanceTransform24(mask24);

  // 3. Blurred 16x16 spatial ink cosine map from 32x32 grayscale
  const spatial16 = new Float32Array(16 * 16);
  for (let sy = 0; sy < 16; sy += 1) {
    const y0 = Math.max(0, sy * 2 - 1);
    const y1 = Math.min(NORM_SIZE - 1, sy * 2 + 2);
    for (let sx = 0; sx < 16; sx += 1) {
      const x0 = Math.max(0, sx * 2 - 1);
      const x1 = Math.min(NORM_SIZE - 1, sx * 2 + 2);
      let sum = 0;
      let cnt = 0;
      for (let yy = y0; yy <= y1; yy += 1) {
        for (let xx = x0; xx <= x1; xx += 1) {
          const w = (xx >= sx * 2 && xx <= sx * 2 + 1 && yy >= sy * 2 && yy <= sy * 2 + 1) ? 2.0 : 0.7;
          sum += gray32[yy * NORM_SIZE + xx] * w;
          cnt += w;
        }
      }
      spatial16[sy * 16 + sx] = cnt > 0 ? sum / cnt : 0;
    }
  }
  let spNormSq = 0;
  for (let i = 0; i < spatial16.length; i += 1) {
    spNormSq += spatial16[i] * spatial16[i];
  }
  const spNorm = Math.sqrt(spNormSq);
  if (spNorm > 1e-6) {
    for (let i = 0; i < spatial16.length; i += 1) {
      spatial16[i] /= spNorm;
    }
  }

  return { orient, spatial16, dt, inkIdx, logAspect };
}

let sharedSrcCanvas: HTMLCanvasElement | null = null;
let sharedNormCanvas: HTMLCanvasElement | null = null;

function getScratchCanvases(): {
  src: HTMLCanvasElement;
  srcCtx: CanvasRenderingContext2D;
  norm: HTMLCanvasElement;
  normCtx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  if (!sharedSrcCanvas) sharedSrcCanvas = createCanvas(TEMPLATE_CANVAS_SIZE);
  if (!sharedNormCanvas) sharedNormCanvas = createCanvas(NORM_SIZE);
  const srcCtx = sharedSrcCanvas.getContext('2d', { willReadFrequently: true });
  const normCtx = sharedNormCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx || !normCtx) return null;
  return { src: sharedSrcCanvas, srcCtx, norm: sharedNormCanvas, normCtx };
}

function buildFontTemplate(char: string, fontSpec: string): GlyphTemplate | null {
  const scratch = getScratchCanvases();
  if (!scratch) return null;
  const { src, srcCtx, normCtx } = scratch;

  srcCtx.clearRect(0, 0, TEMPLATE_CANVAS_SIZE, TEMPLATE_CANVAS_SIZE);
  srcCtx.fillStyle = '#000000';
  srcCtx.textAlign = 'center';
  srcCtx.textBaseline = 'middle';
  srcCtx.font = fontSpec;
  srcCtx.fillText(char, TEMPLATE_CANVAS_SIZE / 2, TEMPLATE_CANVAS_SIZE / 2 + 2);

  const imgData = srcCtx.getImageData(0, 0, TEMPLATE_CANVAS_SIZE, TEMPLATE_CANVAS_SIZE).data;
  let minX = TEMPLATE_CANVAS_SIZE;
  let minY = TEMPLATE_CANVAS_SIZE;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < TEMPLATE_CANVAS_SIZE; y += 1) {
    for (let x = 0; x < TEMPLATE_CANVAS_SIZE; x += 1) {
      if (imgData[(y * TEMPLATE_CANVAS_SIZE + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const logAspect = Math.log((bw + 4) / (bh + 4));
  const minSpan = TEMPLATE_CANVAS_SIZE * 0.25;
  const spanW = Math.max(bw, minSpan);
  const spanH = Math.max(bh, minSpan);
  const usable = NORM_SIZE - 4;
  const scale = usable / Math.max(spanW, spanH);
  const dw = bw * scale;
  const dh = bh * scale;
  const dx = (NORM_SIZE - dw) / 2;
  const dy = (NORM_SIZE - dh) / 2;

  normCtx.clearRect(0, 0, NORM_SIZE, NORM_SIZE);
  normCtx.imageSmoothingEnabled = true;
  normCtx.drawImage(src, minX, minY, bw, bh, dx, dy, dw, dh);

  const normPixels = normCtx.getImageData(0, 0, NORM_SIZE, NORM_SIZE).data;
  const gray32 = new Float32Array(NORM_SIZE * NORM_SIZE);
  for (let i = 0; i < gray32.length; i += 1) {
    gray32[i] = normPixels[i * 4 + 3] / 255;
  }

  return {
    char,
    features: extractFeaturesFrom32(gray32, logAspect),
  };
}

function buildGroupBank(group: 'hiragana' | 'katakana' | 'kanji'): GlyphTemplate[] {
  const existing = templateBankCache.get(group);
  if (existing) return existing;

  const chars =
    group === 'hiragana'
      ? HIRAGANA_CHARS
      : group === 'katakana'
        ? KATAKANA_CHARS
        : KANJI_CHARS;

  const templates: GlyphTemplate[] = [];
  for (const ch of chars) {
    for (const fontSpec of FONT_SPECS) {
      const tpl = buildFontTemplate(ch, fontSpec);
      if (tpl) templates.push(tpl);
    }
  }
  templateBankCache.set(group, templates);
  return templates;
}

function getGroupsForFilter(
  filter: HandwritingScriptFilter,
): ('hiragana' | 'katakana' | 'kanji')[] {
  if (filter === 'hiragana') return ['hiragana'];
  if (filter === 'katakana') return ['katakana'];
  if (filter === 'kanji') return ['kanji'];
  return ['hiragana', 'katakana', 'kanji'];
}

export async function ensureHandwritingBank(
  filter: HandwritingScriptFilter,
): Promise<void> {
  await waitForFonts();
  for (const g of getGroupsForFilter(filter)) {
    buildGroupBank(g);
  }
}

export async function ensureAutoHandwritingBanks(
  _targetScript?: 'hiragana' | 'katakana',
): Promise<void> {
  await waitForFonts();
  buildGroupBank('hiragana');
  buildGroupBank('katakana');
  buildGroupBank('kanji');
}

function extractUserStrokeFeatures(
  strokes: HandwritingStroke[],
  padW: number,
  padH: number,
  refSpan?: number,
): { features: ExtractedFeatures; relSize: number } | null {
  if (strokes.length === 0 || padW <= 0 || padH <= 0) return null;
  const scratch = getScratchCanvases();
  if (!scratch) return null;
  const { normCtx } = scratch;

  let minX = padW;
  let minY = padH;
  let maxX = 0;
  let maxY = 0;
  let hasPts = false;

  for (const stroke of strokes) {
    for (const pt of stroke) {
      hasPts = true;
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  if (!hasPts) return null;

  const refH = Math.max(12, refSpan ?? padH);
  const strokePad = refH * 0.025;
  minX = Math.max(0, minX - strokePad);
  minY = Math.max(0, minY - strokePad);
  maxX = Math.min(padW, maxX + strokePad);
  maxY = Math.min(padH, maxY + strokePad);

  const bwSrc = Math.max(1, maxX - minX);
  const bhSrc = Math.max(1, maxY - minY);
  const relSize = Math.max(bwSrc, bhSrc) / refH;
  const scaleToRef = TEMPLATE_CANVAS_SIZE / refH;
  const logAspect = Math.log((bwSrc * scaleToRef + 4) / (bhSrc * scaleToRef + 4));

  const minSpan = refH * 0.24;
  const spanW = Math.max(bwSrc, minSpan);
  const spanH = Math.max(bhSrc, minSpan);
  const usable = NORM_SIZE - 4;
  const scale = usable / Math.max(spanW, spanH);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = (x: number) => NORM_SIZE / 2 + (x - cx) * scale;
  const ty = (y: number) => NORM_SIZE / 2 + (y - cy) * scale;

  normCtx.clearRect(0, 0, NORM_SIZE, NORM_SIZE);
  normCtx.strokeStyle = '#000000';
  normCtx.fillStyle = '#000000';
  normCtx.lineCap = 'round';
  normCtx.lineJoin = 'round';
  normCtx.lineWidth = 2.4;

  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    if (stroke.length === 1) {
      normCtx.beginPath();
      normCtx.arc(tx(stroke[0].x), ty(stroke[0].y), 1.2, 0, Math.PI * 2);
      normCtx.fill();
      continue;
    }
    normCtx.beginPath();
    normCtx.moveTo(tx(stroke[0].x), ty(stroke[0].y));
    for (let i = 1; i < stroke.length; i += 1) {
      normCtx.lineTo(tx(stroke[i].x), ty(stroke[i].y));
    }
    normCtx.stroke();
  }

  const normPixels = normCtx.getImageData(0, 0, NORM_SIZE, NORM_SIZE).data;
  const gray32 = new Float32Array(NORM_SIZE * NORM_SIZE);
  for (let i = 0; i < gray32.length; i += 1) {
    gray32[i] = normPixels[i * 4 + 3] / 255;
  }

  return {
    features: extractFeaturesFrom32(gray32, logAspect),
    relSize,
  };
}

function scorePair(u: ExtractedFeatures, t: ExtractedFeatures): number {
  let orientCos = 0;
  for (let i = 0; i < u.orient.length; i += 1) {
    orientCos += u.orient[i] * t.orient[i];
  }

  let spatialCos = 0;
  for (let i = 0; i < u.spatial16.length; i += 1) {
    spatialCos += u.spatial16[i] * t.spatial16[i];
  }

  let dUtoT = 0;
  if (u.inkIdx.length > 0) {
    for (let i = 0; i < u.inkIdx.length; i += 1) {
      dUtoT += t.dt[u.inkIdx[i]];
    }
    dUtoT /= u.inkIdx.length;
  }

  let dTtoU = 0;
  if (t.inkIdx.length > 0) {
    for (let i = 0; i < t.inkIdx.length; i += 1) {
      dTtoU += u.dt[t.inkIdx[i]];
    }
    dTtoU /= t.inkIdx.length;
  }

  const chamferSim = 1 / (1 + 0.35 * (dUtoT + dTtoU));
  const aspectPenalty = 0.08 * Math.min(1.5, Math.abs(u.logAspect - t.logAspect));
  return 0.42 * orientCos + 0.34 * chamferSim + 0.24 * spatialCos - aspectPenalty;
}

function applySizeDisambiguation(char: string, relSize: number, baseScore: number): number {
  if (!SMALL_KANA_SET.has(char)) return baseScore;
  if (relSize >= 0.34) return baseScore - 0.08;
  if (relSize < 0.27) return baseScore + 0.04;
  return baseScore;
}

const RESAMPLE_N = 16;

interface ResampledStroke {
  pts: NormalizedPt[];
  dirs: NormalizedPt[];
}

interface ResampledKanaTemplate {
  char: string;
  strokes: ResampledStroke[];
}

const resampledKanaCache = new Map<'hiragana' | 'katakana', ResampledKanaTemplate[]>();

function resamplePolyline(pts: readonly NormalizedPt[]): ResampledStroke {
  if (pts.length === 0) {
    return {
      pts: Array.from({ length: RESAMPLE_N }, () => [0.5, 0.5] as const),
      dirs: Array.from({ length: RESAMPLE_N - 1 }, () => [1, 0] as const),
    };
  }
  if (pts.length === 1) {
    const p = pts[0];
    return {
      pts: Array.from({ length: RESAMPLE_N }, () => p),
      dirs: Array.from({ length: RESAMPLE_N - 1 }, () => [0, 0] as const),
    };
  }

  const cumLen = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i += 1) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cumLen[i] = cumLen[i - 1] + d;
  }
  const totalLen = cumLen[pts.length - 1];
  if (totalLen < 1e-5) {
    const p = pts[0];
    return {
      pts: Array.from({ length: RESAMPLE_N }, () => p),
      dirs: Array.from({ length: RESAMPLE_N - 1 }, () => [0, 0] as const),
    };
  }

  const outPts: NormalizedPt[] = [];
  let seg = 1;
  for (let k = 0; k < RESAMPLE_N; k += 1) {
    const target = (k / (RESAMPLE_N - 1)) * totalLen;
    while (seg < pts.length - 1 && cumLen[seg] < target) {
      seg += 1;
    }
    const prevLen = cumLen[seg - 1];
    const segLen = Math.max(1e-6, cumLen[seg] - prevLen);
    const t = Math.max(0, Math.min(1, (target - prevLen) / segLen));
    const x = pts[seg - 1][0] + (pts[seg][0] - pts[seg - 1][0]) * t;
    const y = pts[seg - 1][1] + (pts[seg][1] - pts[seg - 1][1]) * t;
    outPts.push([x, y]);
  }

  const dirs: NormalizedPt[] = [];
  for (let k = 0; k < RESAMPLE_N - 1; k += 1) {
    const dx = outPts[k + 1][0] - outPts[k][0];
    const dy = outPts[k + 1][1] - outPts[k][1];
    const len = Math.hypot(dx, dy);
    dirs.push(len > 1e-5 ? [dx / len, dy / len] : [0, 0]);
  }

  return { pts: outPts, dirs };
}

function getResampledKanaTemplates(script: 'hiragana' | 'katakana'): ResampledKanaTemplate[] {
  const cached = resampledKanaCache.get(script);
  if (cached) return cached;

  const rawList: KanaStrokeTemplate[] =
    script === 'hiragana' ? HIRAGANA_STROKE_TEMPLATES : KATAKANA_STROKE_TEMPLATES;

  const built: ResampledKanaTemplate[] = rawList.map((tpl) => {
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const st of tpl.strokes) {
      for (const [x, y] of st) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const span = Math.max(0.24, maxX - minX, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const normStrokes = tpl.strokes.map((st) =>
      resamplePolyline(st.map(([x, y]) => [0.5 + (x - cx) / span, 0.5 + (y - cy) / span] as const)),
    );
    return { char: tpl.char, strokes: normStrokes };
  });

  resampledKanaCache.set(script, built);
  return built;
}

function normalizeUserStrokesOnline(
  strokes: HandwritingStroke[],
  refH: number,
): ResampledStroke[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const st of strokes) {
    for (const pt of st) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  if (!Number.isFinite(minX)) return [];
  const span = Math.max(refH * 0.24, maxX - minX, maxY - minY, 1);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return strokes.map((st) =>
    resamplePolyline(st.map((pt) => [0.5 + (pt.x - cx) / span, 0.5 + (pt.y - cy) / span] as const)),
  );
}

function scoreSingleOnlineStrokePair(a: ResampledStroke, b: ResampledStroke): number {
  let sumDist = 0;
  for (let i = 0; i < RESAMPLE_N; i += 1) {
    sumDist += Math.hypot(a.pts[i][0] - b.pts[i][0], a.pts[i][1] - b.pts[i][1]);
  }
  const meanDist = sumDist / RESAMPLE_N;

  let sumCos = 0;
  let dirCnt = 0;
  for (let i = 0; i < RESAMPLE_N - 1; i += 1) {
    const ad = a.dirs[i];
    const bd = b.dirs[i];
    if ((ad[0] !== 0 || ad[1] !== 0) && (bd[0] !== 0 || bd[1] !== 0)) {
      sumCos += ad[0] * bd[0] + ad[1] * bd[1];
      dirCnt += 1;
    }
  }
  const meanCos = dirCnt > 0 ? sumCos / dirCnt : 0;

  const startDist = Math.hypot(a.pts[0][0] - b.pts[0][0], a.pts[0][1] - b.pts[0][1]);
  const endDist = Math.hypot(
    a.pts[RESAMPLE_N - 1][0] - b.pts[RESAMPLE_N - 1][0],
    a.pts[RESAMPLE_N - 1][1] - b.pts[RESAMPLE_N - 1][1],
  );
  const meanStartEndDist = (startDist + endDist) * 0.5;

  const posSim = Math.exp(-2.8 * meanDist);
  const dirSim = 0.5 * (1 + meanCos);
  const endSim = Math.exp(-2.4 * meanStartEndDist);
  return 0.42 * posSim + 0.38 * dirSim + 0.20 * endSim;
}

function matchOnlineKana(
  userOnline: ResampledStroke[],
  targetScript: 'hiragana' | 'katakana',
): Map<string, number> {
  const scores = new Map<string, number>();
  const uCount = userOnline.length;
  if (uCount === 0) return scores;

  const templates = getResampledKanaTemplates(targetScript);
  for (const tpl of templates) {
    if (tpl.strokes.length !== uCount) continue;

    // 1. Orden estándar de trazos
    let stdSum = 0;
    for (let i = 0; i < uCount; i += 1) {
      stdSum += scoreSingleOnlineStrokePair(userOnline[i], tpl.strokes[i]);
    }
    let bestTplScore = stdSum / uCount;

    // 2. Para 2-4 trazos, probar asignación greedy 1-a-1 por si cambió el orden de trazos
    if (uCount >= 2 && uCount <= 4) {
      const used = new Array<boolean>(uCount).fill(false);
      let greedySum = 0;
      for (let i = 0; i < uCount; i += 1) {
        let bestJ = -1;
        let bestPair = -1;
        for (let j = 0; j < uCount; j += 1) {
          if (used[j]) continue;
          const sc = scoreSingleOnlineStrokePair(userOnline[i], tpl.strokes[j]);
          if (sc > bestPair) {
            bestPair = sc;
            bestJ = j;
          }
        }
        if (bestJ >= 0) {
          used[bestJ] = true;
          greedySum += bestPair;
        }
      }
      bestTplScore = Math.max(bestTplScore, greedySum / uCount - 0.025);
    }

    const prev = scores.get(tpl.char);
    if (prev === undefined || bestTplScore > prev) {
      scores.set(tpl.char, bestTplScore);
    }
  }

  return scores;
}

function getKanaStrokePenalty(ch: string, userStrokes: number): number {
  const [minS, maxS] = getKanaStrokeRange(ch);
  const diff = userStrokes < minS ? minS - userStrokes : userStrokes > maxS ? userStrokes - maxS : 0;
  if (diff === 0) return 0;
  if (diff === 1) return 0.18;
  return 0.42 + 0.12 * (diff - 2);
}

function getKanjiStrokePenalty(ch: string, userStrokes: number): number {
  const expected = getKanjiStrokeCount(ch);
  if (userStrokes <= 2 && expected >= 4) return 0.65;
  const diff = Math.abs(userStrokes - expected);
  if (diff === 0) return 0;
  if (diff === 1) return expected >= 6 ? 0.05 : 0.14;
  return 0.26 + 0.09 * (diff - 2);
}

export function recognizeHandwriting(
  strokes: HandwritingStroke[],
  canvasSize: number,
  filter: HandwritingScriptFilter,
  topK = 8,
): RecognitionCandidate[] {
  const userExtracted = extractUserStrokeFeatures(strokes, canvasSize, canvasSize);
  if (!userExtracted) return [];
  const { features: uFeat, relSize } = userExtracted;

  const bestByChar = new Map<string, number>();
  for (const g of getGroupsForFilter(filter)) {
    const bank = buildGroupBank(g);
    for (const tpl of bank) {
      const s = applySizeDisambiguation(tpl.char, relSize, scorePair(uFeat, tpl.features));
      const prev = bestByChar.get(tpl.char);
      if (prev === undefined || s > prev) {
        bestByChar.set(tpl.char, s);
      }
    }
  }

  const ranked: RecognitionCandidate[] = [];
  for (const [char, score] of bestByChar.entries()) {
    ranked.push({ char, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, topK);
}

export function recognizeAutoCharacter(
  strokes: HandwritingStroke[],
  padW: number,
  padH: number,
  targetScript: 'hiragana' | 'katakana',
  refSpan?: number,
): RecognitionCandidate | null {
  const refH = refSpan ?? padH;
  const userExtracted = extractUserStrokeFeatures(strokes, padW, padH, refH);
  if (!userExtracted) return null;
  const { features: uFeat, relSize } = userExtracted;
  const userStrokeCount = strokes.length;

  const userOnline = normalizeUserStrokesOnline(strokes, refH);

  let bestChar = '';
  let bestScore = -Infinity;

  // 1. Evaluar tanto Hiragana como Katakana para no bloquear katakana en palabras hiragana
  for (const script of ['hiragana', 'katakana'] as const) {
    const onlineKanaScores = matchOnlineKana(userOnline, script);
    const kanaRasterBest = new Map<string, number>();
    const kanaBank = buildGroupBank(script);
    for (const tpl of kanaBank) {
      const rs = scorePair(uFeat, tpl.features);
      const prev = kanaRasterBest.get(tpl.char);
      if (prev === undefined || rs > prev) {
        kanaRasterBest.set(tpl.char, rs);
      }
    }

    const scriptTieBreak = script === targetScript ? 0.025 : 0;
    for (const [ch, rasterScore] of kanaRasterBest.entries()) {
      const onlineScore = onlineKanaScores.get(ch);
      const strokePenalty = getKanaStrokePenalty(ch, userStrokeCount);
      const combined =
        onlineScore !== undefined
          ? 0.50 * onlineScore + 0.50 * rasterScore
          : rasterScore - strokePenalty;
      const total = applySizeDisambiguation(ch, relSize, combined + 0.06 + scriptTieBreak);
      if (total > bestScore) {
        bestScore = total;
        bestChar = ch;
      }
    }
  }

  // 2. Evaluación de Kanji con conteo estricto de trazos
  const kanjiRasterBest = new Map<string, number>();
  const kanjiBank = buildGroupBank('kanji');
  for (const tpl of kanjiBank) {
    const rs = scorePair(uFeat, tpl.features);
    const prev = kanjiRasterBest.get(tpl.char);
    if (prev === undefined || rs > prev) {
      kanjiRasterBest.set(tpl.char, rs);
    }
  }

  for (const [ch, rasterScore] of kanjiRasterBest.entries()) {
    const total = rasterScore - getKanjiStrokePenalty(ch, userStrokeCount);
    if (total > bestScore) {
      bestScore = total;
      bestChar = ch;
    }
  }

  return bestChar ? { char: bestChar, score: bestScore } : null;
}

interface StrokeBox {
  stroke: HandwritingStroke;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  centerX: number;
}

interface AtomicCluster {
  strokes: HandwritingStroke[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  centerX: number;
}

function measureBox(strokes: HandwritingStroke[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const st of strokes) {
    for (const pt of st) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    w: Math.max(1, maxX - minX),
    h: Math.max(1, maxY - minY),
  };
}

/**
 * Segmenta y reconoce una palabra completa escrita en el lienzo panorámico
 * mediante agrupamiento atómico de trazos superpuestos + programación dinámica (Viterbi).
 */
export function recognizeAutoWord(
  strokes: HandwritingStroke[],
  padW: number,
  padH: number,
  targetScript: 'hiragana' | 'katakana',
): string {
  const nonEmpty = strokes.filter((s) => s.length > 0);
  if (nonEmpty.length === 0) return '';

  const boxes: StrokeBox[] = nonEmpty.map((st) => {
    const b = measureBox([st]);
    return {
      stroke: st,
      ...b,
      centerX: (b.minX + b.maxX) * 0.5,
    };
  });

  let totalMinX = Infinity;
  let totalMaxX = -Infinity;
  let totalMinY = Infinity;
  let totalMaxY = -Infinity;
  for (const b of boxes) {
    if (b.minX < totalMinX) totalMinX = b.minX;
    if (b.maxX > totalMaxX) totalMaxX = b.maxX;
    if (b.minY < totalMinY) totalMinY = b.minY;
    if (b.maxY > totalMaxY) totalMaxY = b.maxY;
  }
  const spanX = Math.max(1, totalMaxX - totalMinX);
  const spanY = Math.max(1, totalMaxY - totalMinY);
  const baseSpan =
    nonEmpty.length === 1 && spanY < spanX * 0.42
      ? Math.max(spanY, spanX * 0.65)
      : spanY;
  const refH = Math.max(14, Math.min(padH * 0.92, baseSpan));

  // Paso A: Union-Find para fusionar trazos solapados horizontalmente y diacríticos cercanos
  const n = boxes.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const overlap = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
      const minW = Math.max(1, Math.min(a.w, b.w));
      const mergedW = Math.max(a.maxX, b.maxX) - Math.min(a.minX, b.minX);
      if (overlap >= 0.22 * minW && mergedW <= 1.35 * refH) {
        union(i, j);
      }
    }
  }

  // Adjuntar puntos pequeños / dakuten al trazo cercano
  for (let i = 0; i < n; i += 1) {
    const b = boxes[i];
    if (Math.max(b.w, b.h) >= 0.28 * refH) continue;
    let bestNeighbor = -1;
    let bestGap = Infinity;
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const o = boxes[j];
      if (Math.max(o.w, o.h) < 0.28 * refH) continue;
      const gap = Math.max(0, Math.max(b.minX - o.maxX, o.minX - b.maxX));
      if (gap <= 0.28 * refH && gap < bestGap) {
        bestGap = gap;
        bestNeighbor = j;
      }
    }
    if (bestNeighbor >= 0) {
      union(i, bestNeighbor);
    }
  }

  const grouped = new Map<number, HandwritingStroke[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const list = grouped.get(root) ?? [];
    list.push(boxes[i].stroke);
    grouped.set(root, list);
  }

  const clusters: AtomicCluster[] = Array.from(grouped.values()).map((cStrokes) => {
    const b = measureBox(cStrokes);
    return {
      strokes: cStrokes,
      ...b,
      centerX: (b.minX + b.maxX) * 0.5,
    };
  });
  clusters.sort((a, b) => (a.minX !== b.minX ? a.minX - b.minX : a.centerX - b.centerX));

  const m = clusters.length;
  if (m === 1) {
    return recognizeAutoCharacter(clusters[0].strokes, padW, padH, targetScript, refH)?.char ?? '';
  }

  // Paso B: Programación dinámica ponderada por número de trazos sobre segmentos [start .. end)
  const dp = new Array<number>(m + 1).fill(-Infinity);
  const backStart = new Array<number>(m + 1).fill(0);
  const backChar = new Array<string>(m + 1).fill('');
  dp[0] = 0;

  for (let end = 1; end <= m; end += 1) {
    const minStart = Math.max(0, end - 5);
    for (let start = minStart; start < end; start += 1) {
      if (!Number.isFinite(dp[start])) continue;

      const spanStrokes: HandwritingStroke[] = [];
      let spanMinX = Infinity;
      let spanMaxX = -Infinity;
      let spanMinY = Infinity;
      let spanMaxY = -Infinity;
      let maxInternalGap = 0;

      for (let k = start; k < end; k += 1) {
        const cl = clusters[k];
        for (const st of cl.strokes) spanStrokes.push(st);
        if (cl.minX < spanMinX) spanMinX = cl.minX;
        if (cl.maxX > spanMaxX) spanMaxX = cl.maxX;
        if (cl.minY < spanMinY) spanMinY = cl.minY;
        if (cl.maxY > spanMaxY) spanMaxY = cl.maxY;
        if (k > start) {
          const gap = cl.minX - clusters[k - 1].maxX;
          if (gap > maxInternalGap) maxInternalGap = gap;
        }
      }

      const spanW = Math.max(1, spanMaxX - spanMinX);
      const spanH = Math.max(1, spanMaxY - spanMinY);
      const clusterCount = end - start;
      if (clusterCount > 1 && spanW > Math.max(1.58 * refH, 1.85 * spanH)) {
        continue;
      }

      const cand = recognizeAutoCharacter(spanStrokes, padW, padH, targetScript, refH);
      if (!cand) continue;

      let adjScore = cand.score;
      const effH = Math.max(spanH, refH * 0.65);
      if (spanW > 1.35 * effH) {
        adjScore -= 0.35 * (spanW / effH - 1.35);
      }
      if (clusterCount > 1 && maxInternalGap > 0.26 * refH) {
        adjScore -= 0.45 * (maxInternalGap / refH - 0.26);
      }

      let splitPenalty = 0;
      if (start > 0) {
        const boundaryGap = clusters[start].minX - clusters[start - 1].maxX;
        if (boundaryGap < 0.06 * refH) {
          splitPenalty = -0.14 * ((0.06 - Math.max(-0.2, boundaryGap / refH)) / 0.06);
        }
      }

      const candidateTotal = dp[start] + spanStrokes.length * adjScore + splitPenalty;
      if (candidateTotal > dp[end]) {
        dp[end] = candidateTotal;
        backStart[end] = start;
        backChar[end] = cand.char;
      }
    }
  }

  const chars: string[] = [];
  let cursor = m;
  while (cursor > 0) {
    chars.push(backChar[cursor]);
    cursor = backStart[cursor];
  }
  chars.reverse();
  return chars.join('');
}

const MODIFIER_CYCLES: string[][] = [
  // Hiragana vocales / pequeñas / dakuten / handakuten
  ['あ', 'ぁ'],
  ['い', 'ぃ'],
  ['う', 'ぅ', 'ゔ'],
  ['え', 'ぇ'],
  ['お', 'ぉ'],
  ['か', 'が'],
  ['き', 'ぎ'],
  ['く', 'ぐ'],
  ['け', 'げ'],
  ['こ', 'ご'],
  ['さ', 'ざ'],
  ['し', 'じ'],
  ['す', 'ず'],
  ['せ', 'ぜ'],
  ['そ', 'ぞ'],
  ['た', 'だ'],
  ['ち', 'ぢ'],
  ['つ', 'っ', 'づ'],
  ['て', 'で'],
  ['と', 'ど'],
  ['は', 'ば', 'ぱ'],
  ['ひ', 'び', 'ぴ'],
  ['ふ', 'ぶ', 'ぷ'],
  ['へ', 'べ', 'ぺ'],
  ['ほ', 'ぼ', 'ぽ'],
  ['や', 'ゃ'],
  ['ゆ', 'ゅ'],
  ['よ', 'ょ'],
  ['わ', 'ゎ'],
  // Katakana vocales / pequeñas / dakuten / handakuten
  ['ア', 'ァ'],
  ['イ', 'ィ'],
  ['ウ', 'ゥ', 'ヴ'],
  ['エ', 'ェ'],
  ['オ', 'ォ'],
  ['カ', 'ガ'],
  ['キ', 'ギ'],
  ['ク', 'グ'],
  ['ケ', 'ゲ'],
  ['コ', 'ゴ'],
  ['サ', 'ザ'],
  ['シ', 'ジ'],
  ['ス', 'ズ'],
  ['セ', 'ゼ'],
  ['ソ', 'ゾ'],
  ['タ', 'ダ'],
  ['チ', 'ヂ'],
  ['ツ', 'ッ', 'ヅ'],
  ['テ', 'デ'],
  ['ト', 'ド'],
  ['ハ', 'バ', 'パ'],
  ['ヒ', 'ビ', 'ピ'],
  ['フ', 'ブ', 'プ'],
  ['ヘ', 'ベ', 'ペ'],
  ['ホ', 'ボ', 'ポ'],
  ['ヤ', 'ャ'],
  ['ユ', 'ュ'],
  ['ヨ', 'ョ'],
  ['ワ', 'ヮ'],
];

const NEXT_MODIFIER_MAP = new Map<string, string>();
for (const cycle of MODIFIER_CYCLES) {
  for (let i = 0; i < cycle.length; i += 1) {
    NEXT_MODIFIER_MAP.set(cycle[i], cycle[(i + 1) % cycle.length]);
  }
}

export function cycleKanaModifier(ch: string): string | null {
  return NEXT_MODIFIER_MAP.get(ch) ?? null;
}

export function getNextKanaModifierPreview(ch: string): string | null {
  return NEXT_MODIFIER_MAP.get(ch) ?? null;
}

export interface HandwritingContext {
  existingPrefix?: string;
  expectedAnswers?: string[];
}

const KOTOBAKO_VALID_WORDS_SET: Set<string> = (() => {
  const set = new Set<string>();
  for (const w of KOTOBAKO_WORDS) {
    if (w.kanji) set.add(w.kanji);
    if (w.kana) set.add(w.kana);
    if (w.acceptedKana) {
      for (const a of w.acceptedKana) {
        if (a) set.add(a);
      }
    }
  }
  return set;
})();

const IDENTICAL_HE_PAIRS: Record<string, { hiragana: string; katakana: string }> = {
  へ: { hiragana: 'へ', katakana: 'ヘ' },
  ヘ: { hiragana: 'へ', katakana: 'ヘ' },
  べ: { hiragana: 'べ', katakana: 'ベ' },
  ベ: { hiragana: 'べ', katakana: 'ベ' },
  ぺ: { hiragana: 'ぺ', katakana: 'ペ' },
  ペ: { hiragana: 'ぺ', katakana: 'ペ' },
};

function isPureHiragana(s: string): boolean {
  return /^[\u3040-\u309f\u30fc]+$/.test(s);
}

function isPureKatakana(s: string): boolean {
  return /^[\u30a0-\u30ff\u30fc]+$/.test(s);
}

function hasMixedKanjiAndKana(s: string): boolean {
  const hasKanji = /[\u4e00-\u9faf\u3005]/.test(s);
  const hasKana = /[\u3040-\u30ff]/.test(s);
  return hasKanji && hasKana;
}

function pickBestJapaneseCandidate(
  rawCandidates: string[],
  targetScript: 'hiragana' | 'katakana',
  context?: HandwritingContext,
): string | null {
  const jpCandidates: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawCandidates) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.replace(/[、。.,・\s!?！？]/g, '');
    if (!cleaned) continue;
    if (!/^[\u3040-\u30ff\u30fc\u4e00-\u9faf\u3005]+$/.test(cleaned)) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      jpCandidates.push(cleaned);
    }
  }

  if (jpCandidates.length === 0) return null;

  // Rule 1: Top-3 exact target disambiguation (only promotes if the candidate + existingPrefix completes an expected answer)
  const existingPrefix = (context?.existingPrefix ?? '').trim();
  const expected = (context?.expectedAnswers ?? []).filter(Boolean);
  if (expected.length > 0) {
    const top3 = jpCandidates.slice(0, 3);
    for (const cand of top3) {
      const combined = existingPrefix + cand;
      if (expected.includes(combined)) {
        return cand;
      }
    }
  }

  // Rule 2: Mixed-kanji noise tie-breaker (#1 mixes kanji+kana & is not a Kotobako word, #2 is same-length pure kana)
  const top = jpCandidates[0];
  if (jpCandidates.length >= 2) {
    const second = jpCandidates[1];
    if (
      !KOTOBAKO_VALID_WORDS_SET.has(top) &&
      hasMixedKanjiAndKana(top) &&
      Array.from(top).length === Array.from(second).length &&
      (isPureHiragana(second) || isPureKatakana(second))
    ) {
      return second;
    }
  }

  const pair = IDENTICAL_HE_PAIRS[top];
  if (pair) {
    const preferred = pair[targetScript];
    if (jpCandidates.slice(0, 3).includes(preferred)) {
      return preferred;
    }
  }

  return top;
}

function buildNormalizedInkPayload(
  strokes: HandwritingStroke[],
  maxScaledWidth = 1500,
): {
  width: number;
  height: number;
  ink: [number[], number[], number[]][];
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let validStrokes = 0;

  for (const st of strokes) {
    if (st.length === 0) continue;
    validStrokes += 1;
    for (const pt of st) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  if (validStrokes === 0 || !Number.isFinite(minX)) {
    return { width: 280, height: 280, ink: [] };
  }

  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  let refH = bh;
  if (validStrokes === 1 && bh < bw * 0.42) {
    refH = Math.max(bh, bw * 0.65);
  } else if (bh < 6 && bw < 6) {
    refH = 20;
  } else {
    refH = Math.max(bh, 8);
  }

  let scale = Math.min(12, Math.max(0.5, 200 / refH));
  if (bw * scale > maxScaledWidth) {
    scale = maxScaledWidth / bw;
  }

  const scaledW = bw * scale;
  const scaledH = bh * scale;
  const padX = 60;
  const padY = 50;
  const guideH = Math.max(280, Math.round(scaledH + padY * 2));
  const guideW = Math.max(guideH, Math.round(scaledW + padX * 2));
  const offX = (guideW - scaledW) / 2;
  const offY = (guideH - scaledH) / 2;

  const ink: [number[], number[], number[]][] = [];
  let fallbackT = 0;

  for (const st of strokes) {
    if (st.length === 0) continue;
    const xs: number[] = [];
    const ys: number[] = [];
    const ts: number[] = [];
    for (const pt of st) {
      xs.push(Math.round(offX + (pt.x - minX) * scale));
      ys.push(Math.round(offY + (pt.y - minY) * scale));
      const tVal = typeof pt.t === 'number' && Number.isFinite(pt.t) ? Math.round(pt.t) : fallbackT;
      ts.push(tVal);
      fallbackT = Math.max(fallbackT + 25, tVal + 25);
    }
    ink.push([xs, ys, ts]);
    fallbackT += 120;
  }
  return { width: guideW, height: guideH, ink };
}

/**
 * Reconocedor híbrido: usa motor neuronal japonés vía Electron IPC o proxy Vite cuando
 * hay conexión y cae instantáneamente al motor local offline si no hay red.
 */
export async function recognizeAutoWordAsync(
  strokes: HandwritingStroke[],
  padW: number,
  padH: number,
  targetScript: 'hiragana' | 'katakana',
  context?: HandwritingContext,
): Promise<string> {
  const normalized = buildNormalizedInkPayload(strokes);
  if (normalized.ink.length === 0) return '';

  try {
    let rawCandidates: string[] | null = null;
    if (typeof window !== 'undefined' && window.sumikotoAPI?.recognizeHandwriting) {
      rawCandidates = await window.sumikotoAPI.recognizeHandwriting({
        width: normalized.width,
        height: normalized.height,
        ink: normalized.ink,
      });
    } else if (typeof fetch === 'function') {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 1800);
      try {
        const res = await fetch('/api/handwriting', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            options: 'enable_pre_space',
            requests: [
              {
                writing_guide: {
                  writing_area_width: normalized.width,
                  writing_area_height: normalized.height,
                },
                ink: normalized.ink,
                language: 'ja',
                itc: 'ja-t-i0-handwrit',
              },
            ],
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.[1]?.[0]?.[1])) {
            rawCandidates = json[1][0][1];
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    if (rawCandidates && rawCandidates.length > 0) {
      const picked = pickBestJapaneseCandidate(rawCandidates, targetScript, context);
      if (picked) return picked;
    }
  } catch {
    // Caer al motor offline local si no hay conexión o expiró el tiempo
  }

  return recognizeAutoWord(strokes, padW, padH, targetScript);
}

export const KANJI_CHAR_RE = /[\u4e00-\u9faf\u3005]/;
const SINGLE_KANJI_ONLY_RE = /^[\u4e00-\u9faf\u3005]$/;

/** Extrae en orden todos los caracteres kanji de una palabra japonesa. */
export function extractKanjiChars(text: string): string[] {
  const out: string[] = [];
  for (const ch of Array.from(text)) {
    if (KANJI_CHAR_RE.test(ch)) out.push(ch);
  }
  return out;
}

const extraKanjiSet = new Set<string>();

/**
 * Asegura que el banco local de kanji incluya además cualquier kanji proveniente
 * de mazos personalizados importados (para reconocimiento offline completo).
 */
export async function ensureKanjiBankWithExtras(extraChars: string[] = []): Promise<void> {
  await waitForFonts();
  const bank = buildGroupBank('kanji');
  const existing = new Set<string>(bank.map((t) => t.char));
  for (const raw of extraChars) {
    if (!SINGLE_KANJI_ONLY_RE.test(raw)) continue;
    if (existing.has(raw) || extraKanjiSet.has(raw)) continue;
    for (const fontSpec of FONT_SPECS) {
      const tpl = buildFontTemplate(raw, fontSpec);
      if (tpl) bank.push(tpl);
    }
    existing.add(raw);
    extraKanjiSet.add(raw);
  }
}

export interface SingleKanjiRecognitionResult {
  detected: string;
  candidates: string[];
  matched: boolean;
}

/**
 * Reconoce un único carácter kanji dibujado en el lienzo cuadrado de la tableta.
 * Usa el motor neuronal japonés vía Electron IPC o proxy Vite y cae al motor
 * local offline (con soporte para kanjis de mazos importados) si no hay red.
 */
export async function recognizeSingleKanjiAsync(
  strokes: HandwritingStroke[],
  padW: number,
  padH: number,
  expectedKanji?: string,
  extraKanjiChars?: string[],
): Promise<SingleKanjiRecognitionResult> {
  const normalized = buildNormalizedInkPayload(strokes);
  if (normalized.ink.length === 0) {
    return { detected: '', candidates: [], matched: false };
  }

  const kanjiCandidates: string[] = [];
  const pushUniqueKanji = (raw: string) => {
    const cleaned = raw.replace(/[、。.,・\s!?！？]/g, '');
    if (!SINGLE_KANJI_ONLY_RE.test(cleaned)) return;
    if (!kanjiCandidates.includes(cleaned)) kanjiCandidates.push(cleaned);
  };

  try {
    let rawCandidates: string[] | null = null;
    if (typeof window !== 'undefined' && window.sumikotoAPI?.recognizeHandwriting) {
      rawCandidates = await window.sumikotoAPI.recognizeHandwriting({
        width: normalized.width,
        height: normalized.height,
        ink: normalized.ink,
      });
    } else if (typeof fetch === 'function') {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 1800);
      try {
        const res = await fetch('/api/handwriting', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            options: 'enable_pre_space',
            requests: [
              {
                writing_guide: {
                  writing_area_width: normalized.width,
                  writing_area_height: normalized.height,
                },
                ink: normalized.ink,
                language: 'ja',
                itc: 'ja-t-i0-handwrit',
              },
            ],
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.[1]?.[0]?.[1])) {
            rawCandidates = json[1][0][1];
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    if (rawCandidates && rawCandidates.length > 0) {
      for (const raw of rawCandidates) {
        if (typeof raw === 'string') pushUniqueKanji(raw);
      }
    }
  } catch {
    // Caer al motor offline local si no hay conexión o expiró el tiempo
  }

  if (kanjiCandidates.length === 0) {
    await ensureKanjiBankWithExtras(extraKanjiChars);
    const localCands = recognizeHandwriting(strokes, Math.max(padW, padH), 'kanji', 8);
    for (const c of localCands) {
      pushUniqueKanji(c.char);
    }
  }

  const matched = Boolean(
    expectedKanji && kanjiCandidates.slice(0, 3).includes(expectedKanji),
  );
  const detected = matched ? expectedKanji! : (kanjiCandidates[0] ?? '');

  return {
    detected,
    candidates: kanjiCandidates,
    matched,
  };
}

const SEQUENCE_PUNCT_RE = /[\s\u3000、。,.!?！？「」『』（）()・…〜~"'’“”：:;；－—-]/g;
const SEQUENCE_JP_VALID_RE = /^[\u3040-\u30ff\u30fc\u4e00-\u9faf\u3005]+$/;

/** Normaliza una secuencia japonesa quitando espacios y puntuación, manteniendo `ー` y `々`. */
export function normalizeJapaneseSequence(raw: string): string {
  return String(raw || '')
    .replace(SEQUENCE_PUNCT_RE, '')
    .trim();
}

function toHiraganaLocal(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += ch;
    }
  }
  return out;
}

export interface SequenceRecognitionResult {
  detected: string;
  candidates: string[];
  matchedFull: boolean;
  matchedPrefix: boolean;
  matchedText: string;
  missingKanjiOnly: boolean;
}

/**
 * Reconoce una palabra completa (kanji + kana) o una oración completa / tramo progresivo
 * dibujado en el lienzo panorámico. Usa motor neuronal japonés vía Electron IPC o proxy
 * Vite y cae al motor local offline si no hay red.
 */
export async function recognizeJapaneseSequenceAsync(
  strokes: HandwritingStroke[],
  padW: number,
  padH: number,
  opts: {
    expectedFull: string;
    committedPrefix?: string;
    expectedKana?: string;
    targetScript?: 'hiragana' | 'katakana';
    extraKanjiChars?: string[];
  },
): Promise<SequenceRecognitionResult> {
  const normalized = buildNormalizedInkPayload(strokes, 2400);
  if (normalized.ink.length === 0) {
    return {
      detected: '',
      candidates: [],
      matchedFull: false,
      matchedPrefix: false,
      matchedText: '',
      missingKanjiOnly: false,
    };
  }

  const targetScript = opts.targetScript ?? 'hiragana';
  const candidates: string[] = [];
  const pushUnique = (raw: string) => {
    const cleaned = normalizeJapaneseSequence(raw);
    if (!cleaned || !SEQUENCE_JP_VALID_RE.test(cleaned)) return;
    if (!candidates.includes(cleaned)) candidates.push(cleaned);
  };

  try {
    let rawCandidates: string[] | null = null;
    if (typeof window !== 'undefined' && window.sumikotoAPI?.recognizeHandwriting) {
      rawCandidates = await window.sumikotoAPI.recognizeHandwriting({
        width: normalized.width,
        height: normalized.height,
        ink: normalized.ink,
      });
    } else if (typeof fetch === 'function') {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 2600);
      try {
        const res = await fetch('/api/handwriting', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            options: 'enable_pre_space',
            requests: [
              {
                writing_guide: {
                  writing_area_width: normalized.width,
                  writing_area_height: normalized.height,
                },
                ink: normalized.ink,
                language: 'ja',
                itc: 'ja-t-i0-handwrit',
              },
            ],
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.[1]?.[0]?.[1])) {
            rawCandidates = json[1][0][1];
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    if (rawCandidates && rawCandidates.length > 0) {
      for (const raw of rawCandidates) {
        if (typeof raw === 'string') pushUnique(raw);
      }
    }
  } catch {
    // Caer al motor offline local si no hay conexión o expiró el tiempo
  }

  if (candidates.length === 0) {
    await ensureAutoHandwritingBanks(targetScript);
    await ensureKanjiBankWithExtras(opts.extraKanjiChars ?? []);
    const offline = recognizeAutoWord(strokes, padW, padH, targetScript);
    pushUnique(offline);
  }

  const expectedNorm = normalizeJapaneseSequence(opts.expectedFull);
  const prefixNorm = normalizeJapaneseSequence(opts.committedPrefix ?? '');

  // 1. Coincidencia completa (top 5 candidatos)
  for (const cand of candidates.slice(0, 5)) {
    if (expectedNorm && prefixNorm + cand === expectedNorm) {
      return {
        detected: cand,
        candidates,
        matchedFull: true,
        matchedPrefix: true,
        matchedText: cand,
        missingKanjiOnly: false,
      };
    }
  }

  // 2. Coincidencia progresiva de prefijo (top 3 candidatos, el más largo)
  let bestPrefix = '';
  if (expectedNorm) {
    for (const cand of candidates.slice(0, 3)) {
      if (cand.length > bestPrefix.length && expectedNorm.startsWith(prefixNorm + cand)) {
        bestPrefix = cand;
      }
    }
  }
  if (bestPrefix) {
    return {
      detected: bestPrefix,
      candidates,
      matchedFull: false,
      matchedPrefix: true,
      matchedText: bestPrefix,
      missingKanjiOnly: false,
    };
  }

  // 3. Sin coincidencia: detectar si escribió solo en kana faltando los kanji
  const detected = candidates[0] ?? '';
  let missingKanjiOnly = false;
  if (detected && opts.expectedKana && expectedNorm) {
    const remainingExpected = expectedNorm.slice(prefixNorm.length);
    if (
      KANJI_CHAR_RE.test(remainingExpected) &&
      extractKanjiChars(detected).length < extractKanjiChars(remainingExpected).length
    ) {
      const detHira = toHiraganaLocal(detected);
      const expKanaHira = toHiraganaLocal(normalizeJapaneseSequence(opts.expectedKana));
      if (
        detHira === expKanaHira ||
        (prefixNorm === '' && detHira.length >= 2 && expKanaHira.startsWith(detHira))
      ) {
        missingKanjiOnly = true;
      }
    }
  }

  return {
    detected,
    candidates,
    matchedFull: false,
    matchedPrefix: false,
    matchedText: '',
    missingKanjiOnly,
  };
}
