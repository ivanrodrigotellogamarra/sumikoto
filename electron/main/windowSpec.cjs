const ASPECT_RATIO_MAP = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '5:4': 5 / 4,
  '16:10': 16 / 10,
};

const WINDOWS_RESERVED_SAVE_NAMES_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function sanitizeSaveKey(key) {
  if (
    typeof key !== 'string' ||
    key.length === 0 ||
    key.length > 100 ||
    !/^[a-zA-Z0-9_-]+$/.test(key) ||
    WINDOWS_RESERVED_SAVE_NAMES_RE.test(key)
  ) {
    throw new Error('Invalid save key');
  }
  return `${key}.json`;
}

function parseResolution(resStr) {
  if (typeof resStr === 'string') {
    const match = resStr.match(/^(\d+)x(\d+)$/);
    if (match) {
      return {
        width: Math.max(960, Number(match[1])),
        height: Math.max(540, Number(match[2])),
      };
    }
  }
  return { width: 1280, height: 720 };
}

function computeAspectSize(baseW, baseH, smallInterface, workArea) {
  const ratio = ASPECT_RATIO_MAP[smallInterface];
  const maxW = Math.max(640, (workArea?.width || 1280) - 32);
  const maxH = Math.max(480, (workArea?.height || 720) - 48);

  if (!ratio) {
    return {
      width: Math.max(640, Math.min(baseW || 1280, maxW)),
      height: Math.max(480, Math.min(baseH || 720, maxH)),
    };
  }

  let h = Math.min(baseH || 720, maxH);
  let w = Math.round(h * ratio);
  if (w > maxW) {
    w = maxW;
    h = Math.round(w / ratio);
  }
  return {
    width: Math.max(640, w),
    height: Math.max(480, h),
  };
}

function resolveWindowSpec(cfg, display) {
  const bounds = display?.bounds || { x: 0, y: 0, width: 1920, height: 1080 };
  const workArea = display?.workArea || bounds;
  const baseW = Math.max(640, Number(cfg?.width) || 1280);
  const baseH = Math.max(480, Number(cfg?.height) || 720);
  const smallInterface = cfg?.smallInterface || 'none';
  const smallBehavior = cfg?.smallInterfaceBehavior || 'keep_display';

  let effectiveMode =
    cfg?.displayMode === 'borderless' ||
    cfg?.displayMode === 'windowed' ||
    cfg?.displayMode === 'fullscreen'
      ? cfg.displayMode
      : 'fullscreen';
  let floating = false;
  let aspectFitted = false;

  if (smallInterface !== 'none') {
    if (smallBehavior === 'borderless_fit') {
      effectiveMode = 'borderless';
      floating = true;
      aspectFitted = true;
    } else if (smallBehavior === 'switch_windowed') {
      effectiveMode = 'windowed';
      floating = false;
      aspectFitted = true;
    }
  }

  // Always frameless so the jarring white OS title bar never appears in any mode.
  const frame = false;

  if (effectiveMode === 'fullscreen') {
    return {
      mode: 'fullscreen',
      frame,
      fullscreen: true,
      bounds: null,
      width: baseW,
      height: baseH,
      floating: false,
    };
  }

  if (effectiveMode === 'borderless') {
    if (!floating) {
      return {
        mode: 'borderless',
        frame,
        fullscreen: false,
        bounds: {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        },
        width: bounds.width,
        height: bounds.height,
        floating: false,
      };
    }

    const sz = computeAspectSize(baseW, baseH, smallInterface, workArea);
    const x = Math.round(workArea.x + (workArea.width - sz.width) * 0.5);
    const y = Math.round(workArea.y + (workArea.height - sz.height) * 0.5);
    return {
      mode: 'borderless',
      frame,
      fullscreen: false,
      bounds: { x, y, width: sz.width, height: sz.height },
      width: sz.width,
      height: sz.height,
      floating: true,
    };
  }

  const sz = aspectFitted
    ? computeAspectSize(baseW, baseH, smallInterface, workArea)
    : {
        width: Math.max(640, Math.min(baseW, workArea.width)),
        height: Math.max(480, Math.min(baseH, workArea.height)),
      };

  return {
    mode: 'windowed',
    frame,
    fullscreen: false,
    bounds: null,
    width: sz.width,
    height: sz.height,
    floating: false,
  };
}

function sanitizeOverlayShapeRects(winW, winH, rawRects) {
  if (!Array.isArray(rawRects)) return null;
  const minY = 48; // Excluye físicamente la franja superior donde DWM puede dibujar una barra fantasma
  const clean = [];
  for (const r of rawRects.slice(0, 4)) {
    if (!r || typeof r !== 'object') continue;
    let x = Math.round(Number(r.x) || 0);
    let y = Math.round(Number(r.y) || 0);
    let w = Math.round(Number(r.width) || 0);
    let h = Math.round(Number(r.height) || 0);
    if (w <= 0 || h <= 0) continue;
    if (x < 0) {
      w += x;
      x = 0;
    }
    if (y < minY) {
      h -= minY - y;
      y = minY;
    }
    if (x + w > winW) w = winW - x;
    if (y + h > winH) h = winH - y;
    if (w > 0 && h > 0) {
      clean.push({ x, y, width: w, height: h });
    }
  }
  return clean.length > 0 ? clean : null;
}

module.exports = {
  ASPECT_RATIO_MAP,
  sanitizeSaveKey,
  parseResolution,
  computeAspectSize,
  resolveWindowSpec,
  sanitizeOverlayShapeRects,
};
