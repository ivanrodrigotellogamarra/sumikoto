/**
 * Motor ligero de pixel art en búfer entero con sombreado cálido y contorno tipo RPG.
 * Usado tanto para los avatares del jugador como para las ilustraciones RPG de KOTOBAKO.
 */

export interface RgbTone {
  hi: string;
  base: string;
  sh: string;
  deep: string;
}

export const RPG_OUTLINE = '#2b180c';

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [180, 140, 100];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

/** Desplaza un color hacia iluminación cálida (factor > 1) o sombra sepia (factor < 1) */
export function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  if (factor >= 1) {
    const t = Math.min(0.7, factor - 1);
    return rgbToHex(
      r + (255 - r) * t,
      g + (248 - g) * t,
      b + (230 - b) * (t * 0.85),
    );
  }
  const k = Math.max(0.15, factor);
  return rgbToHex(r * k * 1.03, g * k * 0.96, b * k * 0.88);
}

export function makeTone(hex: string): RgbTone {
  return {
    hi: shadeHex(hex, 1.32),
    base: hex,
    sh: shadeHex(hex, 0.78),
    deep: shadeHex(hex, 0.56),
  };
}

export class PixelBuffer {
  readonly width: number;
  readonly height: number;
  readonly grid: (string | null)[];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.grid = new Array(width * height).fill(null);
  }

  clear(): void {
    this.grid.fill(null);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(x: number, y: number): string | null {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!this.inBounds(ix, iy)) return null;
    return this.grid[iy * this.width + ix];
  }

  px(x: number, y: number, color: string | null): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!this.inBounds(ix, iy)) return;
    this.grid[iy * this.width + ix] = color;
  }

  rect(x: number, y: number, w: number, h: number, color: string | null): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = x0 + Math.round(w);
    const y1 = y0 + Math.round(h);
    for (let yy = y0; yy < y1; yy += 1) {
      for (let xx = x0; xx < x1; xx += 1) {
        this.px(xx, yy, color);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, color: string): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = x0 + Math.round(w) - 1;
    const y1 = y0 + Math.round(h) - 1;
    for (let xx = x0; xx <= x1; xx += 1) {
      this.px(xx, y0, color);
      this.px(xx, y1, color);
    }
    for (let yy = y0; yy <= y1; yy += 1) {
      this.px(x0, yy, color);
      this.px(x1, yy, color);
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string, thickness = 1): void {
    let ax = Math.round(x0);
    let ay = Math.round(y0);
    const bx = Math.round(x1);
    const by = Math.round(y1);
    const dx = Math.abs(bx - ax);
    const dy = Math.abs(by - ay);
    const sx = ax < bx ? 1 : -1;
    const sy = ay < by ? 1 : -1;
    let err = dx - dy;

    while (true) {
      if (thickness <= 1) {
        this.px(ax, ay, color);
      } else {
        const r = Math.floor(thickness / 2);
        this.rect(ax - r, ay - r, thickness, thickness, color);
      }
      if (ax === bx && ay === by) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        ax += sx;
      }
      if (e2 < dx) {
        err += dx;
        ay += sy;
      }
    }
  }

  ellipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    color: string | null,
    shaded?: RgbTone,
  ): void {
    if (rx <= 0 || ry <= 0) return;
    const minX = Math.floor(cx - rx - 1);
    const maxX = Math.ceil(cx + rx + 1);
    const minY = Math.floor(cy - ry - 1);
    const maxY = Math.ceil(cy + ry + 1);
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) {
          if (shaded) {
            const light = nx * -0.45 + ny * -0.65;
            if (light > 0.36) this.px(x, y, shaded.hi);
            else if (light < -0.32) this.px(x, y, shaded.sh);
            else this.px(x, y, shaded.base);
          } else {
            this.px(x, y, color);
          }
        }
      }
    }
  }

  circle(cx: number, cy: number, r: number, color: string | null, shaded?: RgbTone): void {
    this.ellipse(cx, cy, r, r, color, shaded);
  }

  /** Traza un arco cuadrático discreto */
  quadCurve(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    color: string,
    thickness = 1,
    steps = 16,
  ): void {
    let prevX = x0;
    let prevY = y0;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const mt = 1 - t;
      const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
      const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
      this.line(prevX, prevY, px, py, color, thickness);
      prevX = px;
      prevY = py;
    }
  }

  /** Añade contorno de 1px alrededor de los píxeles sólidos que aún no tienen borde */
  applyOutline(outlineColor = RPG_OUTLINE): void {
    const toOutline: number[] = [];
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        const idx = y * this.width + x;
        if (this.grid[idx] !== null) continue;
        const hasNeighbor =
          (x > 0 && this.grid[idx - 1] !== null) ||
          (x < this.width - 1 && this.grid[idx + 1] !== null) ||
          (y > 0 && this.grid[idx - this.width] !== null) ||
          (y < this.height - 1 && this.grid[idx + this.width] !== null);
        if (hasNeighbor) {
          toOutline.push(idx);
        }
      }
    }
    for (const idx of toOutline) {
      this.grid[idx] = outlineColor;
    }
  }

  /** Contorno Sel-Out 16-bit: cada píxel de borde oscurece el matiz del material vecino en lugar de usar negro plano */
  applyTintedOutline(darkness = 0.28): void {
    const outCols: Array<[number, string]> = [];
    const dirs = [
      [0, -1],
      [-1, 0],
      [1, 0],
      [0, 1],
    ];
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        const idx = y * this.width + x;
        if (this.grid[idx] !== null) continue;

        let neighborHex: string | null = null;
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (!this.inBounds(nx, ny)) continue;
          const val = this.grid[ny * this.width + nx];
          if (val !== null) {
            neighborHex = val;
            break;
          }
        }
        if (!neighborHex) continue;

        const [nr, ng, nb] = hexToRgb(neighborHex);
        // Mezcla con sepia oscuro cálido para lograr líneas definidas pero suaves (estilo SNES / Stardew)
        const r = clampByte(nr * darkness * 0.92 + 26 * (1 - darkness));
        const g = clampByte(ng * darkness * 0.78 + 12 * (1 - darkness));
        const b = clampByte(nb * darkness * 0.88 + 10 * (1 - darkness));
        outCols.push([idx, rgbToHex(r, g, b)]);
      }
    }
    for (const [idx, col] of outCols) {
      this.grid[idx] = col;
    }
  }

  /** Vuelca un Layer encima de este búfer */
  composite(src: PixelBuffer, offsetX = 0, offsetY = 0): void {
    for (let y = 0; y < src.height; y += 1) {
      for (let x = 0; x < src.width; x += 1) {
        const col = src.grid[y * src.width + x];
        if (col !== null) {
          this.px(x + offsetX, y + offsetY, col);
        }
      }
    }
  }

  /** Vuelca el búfer entero al contexto 2D del tamaño lógico del canvas */
  flushToCanvas(ctx: CanvasRenderingContext2D, clearFirst = true): void {
    ctx.imageSmoothingEnabled = false;
    if (clearFirst) {
      ctx.clearRect(0, 0, this.width, this.height);
    }
    for (let y = 0; y < this.height; y += 1) {
      let runStart = -1;
      let runColor: string | null = null;
      for (let x = 0; x <= this.width; x += 1) {
        const col = x < this.width ? this.grid[y * this.width + x] : null;
        if (col !== runColor) {
          if (runColor !== null && runStart >= 0) {
            ctx.fillStyle = runColor;
            ctx.fillRect(runStart, y, x - runStart, 1);
          }
          runColor = col;
          runStart = x;
        }
      }
    }
  }
}
