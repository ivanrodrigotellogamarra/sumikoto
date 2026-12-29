import React, { useEffect, useRef } from 'react';
import {
  PixelBuffer,
  RPG_OUTLINE,
  makeTone,
  type RgbTone,
} from '../core/pixelEngine';
import type { KotobakoWord, SceneMotif } from '../data/kotobakoWords';

interface KotobakoRpgArtProps {
  word: KotobakoWord;
  compact?: boolean;
}

const W = 72;
const H = 48;

// Paleta cálida RPG a juego con public/assets/words/mizu.png y neko.png
const T_WOOD = makeTone('#a86e3b');
const T_LEAF = makeTone('#568d3c');
const T_SAKURA = makeTone('#ec8da1');
const T_WATER = makeTone('#59a6d8');
const T_RED = makeTone('#cf4738');
const T_INDIGO = makeTone('#3d6d96');
const T_GOLD = makeTone('#e2a63b');
const T_STONE = makeTone('#8c8882');
const T_CREAM = makeTone('#f6ead0');
const T_SKIN = makeTone('#f4cfb0');
const T_POT = makeTone('#7c5234');
const T_MATCHA = makeTone('#629143');
const T_PURPLE = makeTone('#7b5891');

const RPG_PNG_BY_ID: Record<string, string> = {
  ex_mizu: './assets/words/mizu.png',
  ex_neko: './assets/words/neko.png',
  ex_hana: './assets/words/hana.png',
  ex_densha: './assets/words/densha.png',
  ex_hon: './assets/words/hon.png',
  ex_ocha: './assets/words/ocha.png',
  ex_cha: './assets/words/ocha.png',
  ex_gohan: './assets/words/gohan.png',
  ex_kasa: './assets/words/kasa.png',
  ex_kagi: './assets/words/kagi.png',
  jikan: './assets/words/tokei.png',
};

const RPG_PNG_BY_KANA: Record<string, string> = {
  みず: './assets/words/mizu.png',
  ねこ: './assets/words/neko.png',
  はな: './assets/words/hana.png',
  でんしゃ: './assets/words/densha.png',
  ほん: './assets/words/hon.png',
  おちゃ: './assets/words/ocha.png',
  ごはん: './assets/words/gohan.png',
  かさ: './assets/words/kasa.png',
  かぎ: './assets/words/kagi.png',
  いぬ: './assets/words/inu.png',
  りんご: './assets/words/ringo.png',
  とけい: './assets/words/tokei.png',
};

function drawSparkle(buf: PixelBuffer, x: number, y: number, color = '#fffdf7'): void {
  buf.px(x, y, color);
  buf.px(x - 1, y, '#fef5d4');
  buf.px(x + 1, y, '#fef5d4');
  buf.px(x, y - 1, '#fef5d4');
  buf.px(x, y + 1, '#fef5d4');
}

function drawRpgArrow(
  buf: PixelBuffer,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color = T_RED.base,
): void {
  buf.line(x1, y1, x2, y2, color, 2);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  buf.line(x2, y2, x2 - ux * 4 + px * 3, y2 - uy * 4 + py * 3, color, 1);
  buf.line(x2, y2, x2 - ux * 4 - px * 3, y2 - uy * 4 - py * 3, color, 1);
}

/** Dibuja un mini personaje RPG chibi sentado o de pie sobre lienzo de escena o subpanel */
function drawRpgChibi(
  buf: PixelBuffer,
  cx: number,
  cy: number,
  cloak: RgbTone = T_INDIGO,
  opts?: { short?: boolean; hat?: boolean; bun?: boolean; halo?: boolean },
): void {
  const s = opts?.short ? 0.8 : 1;
  if (opts?.halo) {
    buf.circle(cx, cy - 2, 13, '#f9e3ab');
    buf.circle(cx, cy - 2, 11, '#f4e6ca');
  }
  const bodyH = Math.round(9 * s);
  // Túnica / kimono RPG sombreado
  buf.ellipse(cx, cy + 3, 6, bodyH, cloak.base, cloak);
  buf.rect(cx - 5, cy + 1, 10, bodyH - 1, cloak.base);
  buf.rect(cx - 5, cy + 4, 10, 2, T_RED.base);
  // Cuello blanco tradicional
  buf.line(cx - 2, cy - 2, cx, cy + 1, '#fff8ea');
  buf.line(cx + 2, cy - 2, cx, cy + 1, '#fff8ea');
  // Cabeza
  buf.circle(cx, cy - 7, 5, T_SKIN.base, T_SKIN);
  // Cabello
  buf.ellipse(cx, cy - 10, 5, 3, '#4c2c18');
  buf.px(cx - 4, cy - 8, '#4c2c18');
  buf.px(cx + 4, cy - 8, '#4c2c18');
  if (opts?.bun) {
    buf.circle(cx + 3, cy - 13, 2, '#4c2c18');
  }
  if (opts?.hat) {
    buf.ellipse(cx, cy - 11, 8, 2, '#e2c179');
    buf.ellipse(cx, cy - 13, 5, 2, '#efd18d');
    buf.rect(cx - 5, cy - 12, 10, 1, T_RED.base);
  }
  // Ojos RPG con reflejo
  buf.px(cx - 2, cy - 6, '#2b180c');
  buf.px(cx + 2, cy - 6, '#2b180c');
}

function drawRpgHouse(
  buf: PixelBuffer,
  cx: number,
  cy: number,
  scale = 1,
  lit = true,
): void {
  const w = Math.round(24 * scale);
  const h = Math.round(16 * scale);
  const x0 = cx - Math.floor(w / 2);
  const y0 = cy - 2;
  // Paredes de madera y yeso
  buf.rect(x0, y0, w, h, T_CREAM.base);
  buf.rect(x0, y0, Math.max(2, Math.round(3 * scale)), h, T_WOOD.sh);
  buf.rect(x0 + w - Math.max(2, Math.round(3 * scale)), y0, Math.max(2, Math.round(3 * scale)), h, T_WOOD.sh);
  // Tejado curvo azul-pizarra RPG
  const rw = Math.round(w * 1.28);
  const rx = cx - Math.floor(rw / 2);
  buf.rect(rx, y0 - 4, rw, 5, T_INDIGO.base);
  buf.rect(rx + 2, y0 - 7, rw - 4, 4, T_INDIGO.hi);
  buf.rect(rx + 5, y0 - 9, rw - 10, 2, T_INDIGO.sh);
  // Puerta shoji cálida
  const dw = Math.max(5, Math.round(7 * scale));
  const dh = Math.max(7, Math.round(10 * scale));
  buf.rect(cx - Math.floor(dw / 2) - 2, y0 + h - dh, dw, dh, lit ? T_GOLD.hi : T_WOOD.hi);
  buf.rect(cx + 4, y0 + 3, Math.max(3, Math.round(5 * scale)), Math.max(3, Math.round(5 * scale)), lit ? '#ffe694' : '#b7d4e6');
}

/** Prepara un lienzo base cálido para escenas RPG simples o dípticos */
function makeBackdrop(isDiptych: boolean): PixelBuffer {
  const bg = new PixelBuffer(W, H);
  // Fondo suave tipo pergamino RPG cálido sin bordes duros
  if (isDiptych) {
    bg.rect(3, 4, 29, 40, '#efe1bf');
    bg.strokeRect(3, 4, 29, 40, '#b99b6b');
    bg.rect(40, 4, 29, 40, '#fbf1d8');
    bg.strokeRect(40, 4, 29, 40, '#734a28');
    // Sombra suave bajo cajas
    bg.rect(4, 44, 28, 1, 'rgba(62, 34, 14, 0.25)');
    bg.rect(41, 44, 28, 1, 'rgba(62, 34, 14, 0.28)');
  } else {
    bg.ellipse(36, 40, 26, 4, '#d9c297');
    bg.ellipse(36, 23, 28, 16, '#f6ebd0');
  }
  return bg;
}

/** Dípticos RPG Antes -> Después de 72x48 */
function renderRpgDiptych(
  word: KotobakoWord,
  bg: PixelBuffer,
  fg: PixelBuffer,
): boolean {
  const L = new PixelBuffer(29, 40);
  const R = new PixelBuffer(29, 40);
  const v = word.sceneVariant ?? '';
  let matched = true;

  switch (word.sceneMotif) {
    case 'transform_bloom': {
      // Capullo -> Flor Sakura completa
      L.line(14, 34, 14, 20, T_LEAF.base, 2);
      L.ellipse(10, 27, 4, 2, T_LEAF.hi);
      L.ellipse(14, 17, 3, 5, T_SAKURA.base, T_SAKURA);

      R.line(14, 34, 14, 22, T_LEAF.base, 2);
      R.ellipse(9, 28, 4, 2, T_LEAF.hi);
      R.circle(14, 12, 4, T_SAKURA.base, T_SAKURA);
      R.circle(19, 16, 4, T_SAKURA.base, T_SAKURA);
      R.circle(17, 21, 4, T_SAKURA.base, T_SAKURA);
      R.circle(11, 21, 4, T_SAKURA.base, T_SAKURA);
      R.circle(9, 16, 4, T_SAKURA.base, T_SAKURA);
      R.circle(14, 16, 3, T_GOLD.hi, T_GOLD);
      drawSparkle(R, 23, 9);
      break;
    }

    case 'transform_leaf': {
      L.line(7, 31, 21, 11, T_WOOD.sh, 2);
      L.ellipse(14, 18, 6, 9, T_LEAF.base, T_LEAF);
      R.line(7, 31, 21, 11, T_WOOD.sh, 2);
      R.ellipse(14, 18, 6, 9, T_RED.base, T_RED);
      R.px(8, 12, T_GOLD.hi);
      R.px(22, 24, T_GOLD.hi);
      break;
    }

    case 'transform_swap': {
      L.rect(7, 13, 15, 15, T_INDIGO.base);
      L.rect(8, 14, 13, 4, T_INDIGO.hi);
      L.rect(8, 25, 13, 3, T_INDIGO.sh);
      R.circle(14, 20, 8, T_RED.base, T_RED);
      R.circle(14, 20, 3, T_GOLD.hi, T_GOLD);
      drawSparkle(R, 22, 10);
      break;
    }

    case 'door_enter': {
      L.rect(15, 8, 10, 26, T_CREAM.base);
      L.line(20, 8, 20, 34, T_WOOD.sh);
      drawRpgChibi(L, 9, 25, T_INDIGO, { short: true });
      drawRpgArrow(L, 7, 36, 21, 36);
      R.rect(5, 8, 19, 26, '#f9e3ab');
      drawRpgChibi(R, 14, 25, T_RED, { short: true });
      break;
    }

    case 'door_exit': {
      L.rect(5, 8, 19, 26, T_POT.hi);
      drawRpgChibi(L, 14, 25, T_INDIGO, { short: true });
      R.rect(4, 8, 9, 26, T_WOOD.base);
      drawRpgChibi(R, 21, 25, T_RED, { short: true });
      drawRpgArrow(R, 10, 36, 24, 36);
      break;
    }

    case 'box_put_in': {
      L.rect(7, 22, 15, 11, T_WOOD.base);
      L.rect(7, 22, 15, 3, T_WOOD.hi);
      L.circle(14, 10, 4, T_RED.base, T_RED);
      drawRpgArrow(L, 14, 15, 14, 21);
      R.rect(7, 20, 15, 12, T_WOOD.base);
      R.rect(10, 17, 9, 5, T_GOLD.hi);
      R.rect(7, 21, 15, 2, T_WOOD.deep);
      break;
    }

    case 'box_take_out': {
      L.rect(7, 20, 15, 12, T_WOOD.base);
      L.rect(10, 17, 9, 4, T_CREAM.base);
      R.rect(7, 22, 15, 11, T_WOOD.base);
      R.rect(9, 7, 11, 8, T_RED.base);
      R.rect(10, 8, 9, 2, T_RED.hi);
      drawRpgArrow(R, 14, 22, 14, 15);
      break;
    }

    case 'lantern_light_on': {
      L.line(14, 4, 14, 10, T_WOOD.deep);
      L.ellipse(14, 20, 6, 9, '#d6c8a8');
      L.rect(11, 10, 6, 2, T_WOOD.deep);
      L.rect(11, 29, 6, 2, T_WOOD.deep);
      if (v === 'transitive') drawRpgArrow(L, 3, 20, 8, 20);

      R.circle(14, 20, 11, '#f8dc94');
      R.line(14, 4, 14, 10, T_WOOD.deep);
      R.ellipse(14, 20, 6, 9, T_GOLD.base, T_GOLD);
      R.rect(11, 10, 6, 2, T_WOOD.deep);
      R.rect(11, 29, 6, 2, T_WOOD.deep);
      drawSparkle(R, 5, 13);
      drawSparkle(R, 23, 14);
      break;
    }

    case 'seal_attach': {
      L.rect(5, 10, 13, 20, T_CREAM.base);
      L.line(8, 16, 15, 16, T_WOOD.sh);
      L.line(8, 20, 14, 20, T_WOOD.sh);
      L.circle(23, 22, 4, T_SAKURA.base, T_SAKURA);
      R.rect(7, 10, 15, 20, T_CREAM.base);
      L.line(10, 16, 19, 16, T_WOOD.sh);
      R.circle(18, 24, 4, T_RED.base, T_RED);
      R.px(18, 24, '#fff8ea');
      break;
    }

    case 'journey_home': {
      L.circle(22, 10, 4, T_GOLD.base, T_GOLD);
      drawRpgChibi(L, 10, 23, T_INDIGO, { short: true });
      drawRpgHouse(R, 17, 19, 0.72, true);
      drawRpgChibi(R, 7, 26, T_RED, { short: true });
      break;
    }

    case 'journey_return': {
      L.circle(8, 20, 4, T_WOOD.base, T_WOOD);
      L.quadCurve(12, 17, 18, 9, 22, 19, T_INDIGO.base);
      L.circle(22, 22, 3, T_INDIGO.base, T_INDIGO);
      R.circle(8, 20, 4, T_RED.base, T_RED);
      R.quadCurve(22, 21, 16, 30, 11, 22, T_RED.base);
      drawRpgArrow(R, 15, 26, 10, 23);
      break;
    }

    case 'brush_start': {
      L.rect(7, 8, 15, 24, T_CREAM.base);
      R.rect(7, 8, 15, 24, T_CREAM.base);
      R.line(10, 18, 18, 16, T_RED.base, 2);
      R.line(18, 16, 25, 7, T_WOOD.deep, 2);
      drawSparkle(R, 11, 12);
      break;
    }

    case 'brush_continue': {
      L.rect(6, 9, 17, 22, T_CREAM.base);
      L.line(9, 15, 16, 15, T_WOOD.deep, 2);
      L.line(9, 20, 15, 20, T_WOOD.deep, 2);
      R.rect(6, 9, 17, 22, T_CREAM.base);
      R.line(9, 15, 20, 15, T_WOOD.deep, 2);
      R.line(9, 20, 20, 20, T_WOOD.deep, 2);
      R.line(9, 25, 21, 25, T_RED.base, 2);
      break;
    }

    case 'brush_finish': {
      L.rect(7, 9, 15, 22, T_CREAM.base);
      L.line(10, 15, 19, 15, T_WOOD.sh, 2);
      L.line(10, 20, 19, 20, T_WOOD.sh, 2);
      L.circle(17, 26, 3, T_RED.base, T_RED);
      R.rect(10, 8, 9, 24, T_GOLD.hi);
      R.rect(9, 18, 11, 4, T_RED.base);
      R.rect(12, 6, 5, 2, T_WOOD.deep);
      R.rect(12, 32, 5, 2, T_WOOD.deep);
      drawSparkle(R, 21, 11);
      break;
    }

    case 'raise_up': {
      L.line(6, 31, 23, 31, T_WOOD.sh);
      L.circle(14, 25, 5, T_GOLD.base, T_GOLD);
      R.line(6, 31, 23, 31, T_WOOD.sh);
      R.circle(14, 12, 5, T_RED.base, T_RED);
      drawRpgArrow(R, 14, 28, 14, 18);
      break;
    }

    case 'cut_ribbon': {
      L.quadCurve(5, 20, 14, 14, 24, 20, T_RED.base, 2);
      R.line(4, 20, 10, 18, T_RED.base, 2);
      R.line(19, 22, 25, 20, T_RED.base, 2);
      R.line(11, 12, 18, 28, T_STONE.base);
      R.line(18, 12, 11, 28, T_STONE.base);
      break;
    }

    case 'craft_bowl': {
      L.ellipse(14, 24, 6, 7, T_POT.base, T_POT);
      L.ellipse(14, 30, 8, 2, T_POT.hi);
      R.ellipse(14, 21, 8, 6, T_INDIGO.base, T_INDIGO);
      R.rect(6, 14, 16, 7, T_INDIGO.base);
      R.ellipse(14, 14, 8, 2, T_CREAM.base);
      R.rect(10, 27, 8, 3, T_WOOD.deep);
      drawSparkle(R, 22, 11);
      break;
    }

    case 'overflow_cup': {
      L.rect(8, 15, 13, 14, T_CREAM.base);
      L.rect(9, 19, 11, 9, T_WATER.base);
      R.rect(8, 16, 13, 14, T_CREAM.base);
      R.rect(9, 17, 11, 12, T_WATER.base);
      R.line(6, 17, 5, 28, T_WATER.hi);
      R.line(22, 17, 23, 28, T_WATER.hi);
      R.px(4, 31, T_WATER.base);
      R.px(24, 32, T_WATER.base);
      break;
    }

    case 'build_house': {
      L.line(6, 32, 23, 32, T_WOOD.deep);
      L.rect(8, 16, 3, 16, T_WOOD.base);
      L.rect(18, 16, 3, 16, T_WOOD.base);
      L.line(6, 16, 23, 16, T_WOOD.deep, 2);
      L.line(8, 16, 14, 9, T_WOOD.sh);
      L.line(14, 9, 21, 16, T_WOOD.sh);
      drawRpgHouse(R, 14, 21, 0.72, false);
      break;
    }

    case 'stand_up': {
      L.line(5, 32, 24, 32, T_WOOD.sh);
      drawRpgChibi(L, 14, 25, T_INDIGO, { short: true });
      R.line(5, 32, 24, 32, T_WOOD.sh);
      drawRpgChibi(R, 12, 21, T_RED);
      drawRpgArrow(R, 23, 29, 23, 13);
      break;
    }

    default:
      matched = false;
  }

  if (!matched) return false;

  L.applyOutline(RPG_OUTLINE);
  R.applyOutline(RPG_OUTLINE);
  fg.composite(L, 3, 4);
  fg.composite(R, 40, 4);
  drawRpgArrow(bg, 32, 24, 38, 24, T_RED.base);
  return true;
}

/** Sprites RPG dedicados para palabras extra concretas muy visuales */
function renderRpgExtraConcrete(word: KotobakoWord, fg: PixelBuffer): boolean {
  const s = word.id;
  if (s === 'ex_ame') {
    // Nube de lluvia azul RPG con gotas brillantes
    fg.ellipse(36, 17, 13, 6, T_STONE.hi);
    fg.ellipse(30, 15, 7, 5, '#b6cad8');
    fg.ellipse(42, 16, 7, 5, '#a2bacb');
    for (const [rx, ry] of [[26, 26], [33, 29], [40, 25], [46, 29], [30, 35], [38, 36], [44, 34]]) {
      fg.line(rx, ry, rx - 2, ry + 4, T_WATER.hi);
      fg.px(rx - 2, ry + 4, T_WATER.base);
    }
    return true;
  }
  if (s === 'ex_sora') {
    // Cielo azul vibrante con nubes esponjosas y sol dorado
    fg.circle(50, 13, 6, T_GOLD.base, T_GOLD);
    fg.ellipse(27, 25, 11, 5, '#ffffff');
    fg.ellipse(24, 21, 6, 4, '#ffffff');
    fg.ellipse(33, 22, 6, 4, '#f2f7fa');
    fg.ellipse(48, 32, 9, 4, '#ffffff');
    drawSparkle(fg, 16, 13);
    return true;
  }
  if (s === 'ex_yama') {
    // Monte Fuji estilo RPG con cima nevada
    fg.quadCurve(14, 38, 30, 12, 33, 12, T_INDIGO.base, 3);
    for (let y = 12; y <= 38; y += 1) {
      const half = Math.round(4 + ((y - 12) / 26) * 20);
      const isSnow = y < 21;
      for (let x = 36 - half; x <= 36 + half; x += 1) {
        if (isSnow && Math.abs(x - 36) <= half - (y % 2)) {
          fg.px(x, y, x > 38 ? '#dce6ef' : '#ffffff');
        } else {
          fg.px(x, y, x > 40 ? T_INDIGO.sh : T_INDIGO.base);
        }
      }
    }
    return true;
  }
  if (s === 'ex_ki') {
    // Árbol frondoso estilo RPG
    fg.rect(33, 26, 6, 13, T_WOOD.base);
    fg.rect(36, 26, 3, 13, T_WOOD.sh);
    fg.circle(36, 18, 11, T_LEAF.base, T_LEAF);
    fg.circle(27, 21, 7, T_LEAF.sh, T_LEAF);
    fg.circle(45, 21, 7, T_LEAF.base, T_LEAF);
    fg.circle(34, 13, 6, T_LEAF.hi);
    return true;
  }
  if (s === 'ex_umi') {
    // Mar azul en olas RPG
    fg.ellipse(36, 18, 14, 10, '#dcecf7');
    fg.circle(47, 13, 4, T_GOLD.hi);
    fg.rect(14, 24, 44, 14, T_WATER.base);
    fg.rect(14, 28, 44, 10, T_WATER.sh);
    for (let x = 16; x < 54; x += 9) {
      fg.line(x, 24, x + 5, 22, '#ffffff', 2);
      fg.line(x + 2, 31, x + 7, 31, T_WATER.hi);
    }
    return true;
  }
  if (s === 'ex_tsuki') {
    // Luna creciente dorada entre estrellas
    fg.circle(36, 24, 11, T_GOLD.hi, T_GOLD);
    fg.circle(41, 22, 8, null);
    drawSparkle(fg, 20, 14);
    drawSparkle(fg, 52, 17);
    drawSparkle(fg, 23, 34);
    return true;
  }
  if (s === 'ex_tegami') {
    // Carta con sello lacre bermellón
    fg.rect(18, 13, 36, 22, T_CREAM.base);
    fg.rect(18, 13, 36, 3, T_CREAM.hi);
    fg.line(18, 14, 36, 26, T_WOOD.sh);
    fg.line(53, 14, 36, 26, T_WOOD.sh);
    fg.circle(36, 25, 4, T_RED.base, T_RED);
    drawSparkle(fg, 52, 10);
    return true;
  }
  if (s === 'ex_okane') {
    // Monedas doradas / koban RPG
    fg.ellipse(29, 28, 8, 5, T_GOLD.sh, T_GOLD);
    fg.ellipse(29, 25, 8, 5, T_GOLD.base, T_GOLD);
    fg.circle(43, 21, 9, T_GOLD.base, T_GOLD);
    fg.strokeRect(41, 19, 4, 4, T_GOLD.deep);
    drawSparkle(fg, 50, 12);
    return true;
  }
  if (s === 'ex_kusuri') {
    // Poción / frasco de remedio RPG verde matcha
    fg.rect(33, 10, 6, 4, T_WOOD.base);
    fg.rect(32, 14, 8, 4, '#d9ebf5');
    fg.circle(36, 28, 11, T_MATCHA.base, T_MATCHA);
    fg.ellipse(33, 24, 3, 2, '#fffdf7');
    drawSparkle(fg, 47, 17);
    return true;
  }
  if (s === 'ex_kaban') {
    // Mochila o cartera de viaje RPG
    fg.rect(24, 15, 24, 21, T_WOOD.base);
    fg.rect(23, 14, 26, 9, T_WOOD.hi);
    fg.rect(32, 10, 8, 4, T_WOOD.sh);
    fg.rect(28, 22, 3, 7, T_GOLD.base);
    fg.rect(41, 22, 3, 7, T_GOLD.base);
    fg.rect(27, 29, 18, 5, T_WOOD.sh);
    return true;
  }
  if (s === 'ex_sakana') {
    // Pez azul-turquesa RPG
    fg.ellipse(34, 24, 12, 7, T_WATER.base, T_WATER);
    fg.rect(45, 19, 8, 10, T_WATER.hi);
    fg.line(52, 18, 49, 24, T_WATER.sh, 2);
    fg.px(26, 22, '#2b180c');
    fg.line(33, 18, 37, 24, '#bfe7fb');
    return true;
  }
  if (s === 'ex_yuki') {
    // Muérdago / cristal de nieve brillante
    fg.line(36, 10, 36, 38, '#ffffff', 2);
    fg.line(23, 17, 49, 31, '#dff2fb', 2);
    fg.line(49, 17, 23, 31, '#dff2fb', 2);
    fg.circle(36, 24, 4, T_WATER.hi);
    drawSparkle(fg, 24, 12);
    drawSparkle(fg, 49, 35);
    return true;
  }
  if (s === 'ex_hi_fire') {
    // Hoguera / llama cálida RPG
    fg.rect(25, 34, 22, 4, T_WOOD.sh);
    fg.ellipse(36, 26, 9, 10, T_RED.base, T_RED);
    fg.ellipse(36, 23, 6, 8, T_GOLD.base, T_GOLD);
    fg.ellipse(36, 27, 3, 5, '#fff6c2');
    drawSparkle(fg, 27, 13);
    drawSparkle(fg, 45, 15);
    return true;
  }
  if (s === 'ex_tori') {
    // Pajarito azul-blanco RPG
    fg.ellipse(35, 25, 9, 7, T_WATER.base, T_WATER);
    fg.circle(42, 19, 5, T_WATER.hi, T_WATER);
    fg.rect(47, 18, 4, 2, T_GOLD.base);
    fg.ellipse(31, 25, 5, 3, T_CREAM.base);
    fg.px(43, 18, '#2b180c');
    return true;
  }
  return false;
}

/** Escenas RPG de cuadro único (cubre los 29 motivos restantes + variantes) */
function renderRpgSingle(word: KotobakoWord, fg: PixelBuffer): void {
  if (renderRpgExtraConcrete(word, fg)) {
    return;
  }

  const v = word.sceneVariant ?? '';
  const motif: SceneMotif = word.sceneMotif;

  switch (motif) {
    case 'body_part':
      if (v === 'hand') {
        fg.rect(30, 21, 13, 13, T_SKIN.base);
        fg.rect(27, 19, 3, 9, T_SKIN.sh);
        fg.rect(30, 11, 3, 11, T_SKIN.base);
        fg.rect(34, 9, 3, 13, T_SKIN.hi);
        fg.rect(38, 10, 3, 12, T_SKIN.base);
        fg.rect(42, 13, 3, 10, T_SKIN.sh);
      } else if (v === 'eye') {
        fg.ellipse(36, 24, 17, 9, '#fffdf7');
        fg.circle(36, 24, 7, T_INDIGO.base, T_INDIGO);
        fg.circle(36, 24, 3, '#2b180c');
        fg.px(33, 21, '#ffffff');
      } else if (v === 'face') {
        fg.ellipse(36, 24, 11, 13, T_SKIN.base, T_SKIN);
        fg.ellipse(36, 14, 11, 4, '#4c2c18');
        fg.rect(31, 22, 2, 3, '#2b180c');
        fg.rect(40, 22, 2, 3, '#2b180c');
        fg.line(33, 30, 39, 30, T_RED.base);
      } else if (v === 'head') {
        fg.circle(36, 24, 12, T_SKIN.base, T_SKIN);
        fg.ellipse(36, 17, 12, 6, '#4c2c18');
        drawSparkle(fg, 49, 13);
      } else if (v === 'mouth') {
        fg.ellipse(36, 24, 13, 7, T_RED.base, T_RED);
        fg.rect(26, 23, 20, 2, '#fffdf7');
      } else if (v === 'body') {
        drawRpgChibi(fg, 36, 27, T_INDIGO, { halo: true });
      } else if (v === 'heart') {
        fg.circle(30, 19, 7, T_RED.base, T_RED);
        fg.circle(42, 19, 7, T_RED.base, T_RED);
        fg.ellipse(36, 25, 11, 8, T_RED.base, T_RED);
        fg.ellipse(36, 31, 6, 4, T_RED.sh);
        fg.px(28, 16, '#ffd2ca');
      } else if (v === 'spirit') {
        fg.quadCurve(18, 28, 30, 14, 54, 24, T_INDIGO.hi, 3);
        fg.quadCurve(20, 20, 36, 12, 52, 16, T_RED.base, 2);
        fg.circle(36, 12, 4, T_GOLD.hi, T_GOLD);
      } else {
        fg.rect(20, 16, 8, 16, T_STONE.base);
        fg.rect(44, 16, 8, 16, T_STONE.base);
        fg.rect(28, 22, 16, 4, T_RED.base);
      }
      break;

    case 'person_role':
      if (v === 'you_anata' || v === 'you_omae' || v === 'opponent') {
        drawRpgChibi(fg, 24, 28, T_POT, { short: true });
        drawRpgChibi(fg, 48, 27, T_INDIGO);
        drawRpgArrow(fg, 32, 23, 41, 23);
      } else if (v === 'two' || v === 'together') {
        drawRpgChibi(fg, 28, 27, T_INDIGO);
        drawRpgChibi(fg, 44, 27, T_RED, { bun: true });
      } else if (v === 'children') {
        drawRpgChibi(fg, 28, 29, T_MATCHA, { short: true });
        drawRpgChibi(fg, 44, 29, T_SAKURA, { short: true, bun: true });
      } else if (v === 'all') {
        drawRpgChibi(fg, 20, 28, T_INDIGO, { short: true });
        drawRpgChibi(fg, 36, 26, T_RED, { bun: true });
        drawRpgChibi(fg, 52, 28, T_MATCHA, { short: true });
      } else if (v === 'who') {
        fg.circle(36, 24, 13, T_CREAM.base);
        fg.quadCurve(31, 18, 36, 12, 41, 20, T_RED.base, 3);
        fg.line(41, 20, 36, 27, T_RED.base, 3);
        fg.rect(35, 31, 3, 3, T_RED.base);
      } else if (v === 'she' || v === 'neutral_watashi') {
        drawRpgChibi(fg, 36, 27, v === 'she' ? T_SAKURA : T_RED, { bun: true });
        if (v === 'neutral_watashi') drawRpgArrow(fg, 17, 25, 26, 25);
      } else if (v === 'traveler') {
        drawRpgChibi(fg, 36, 27, T_INDIGO, { hat: true });
      } else if (v === 'self') {
        drawRpgChibi(fg, 36, 27, T_RED, { halo: true });
      } else {
        drawRpgChibi(fg, 36, 27, v === 'child' ? T_MATCHA : T_INDIGO, {
          short: v === 'child' || v === 'male_boku',
        });
        if (v === 'male_ore' || v === 'male_boku') drawRpgArrow(fg, 17, 25, 26, 25);
      }
      break;

    case 'house_trad':
      drawRpgHouse(fg, 36, 24, 1.15, true);
      break;

    case 'room_tatami':
      fg.rect(14, 10, 44, 28, T_CREAM.base);
      fg.rect(18, 13, 16, 14, T_WOOD.hi);
      fg.line(26, 13, 26, 27, T_WOOD.sh);
      fg.line(18, 20, 34, 20, T_WOOD.sh);
      fg.rect(40, 13, 11, 13, T_POT.hi);
      fg.circle(45, 19, 3, T_RED.base);
      fg.rect(14, 29, 44, 9, T_MATCHA.base);
      break;

    case 'street_lanterns':
      fg.line(12, 39, 30, 14, T_WOOD.sh, 3);
      fg.line(60, 39, 42, 14, T_WOOD.sh, 3);
      fg.rect(24, 34, 24, 5, T_STONE.base);
      fg.circle(21, 18, 4, T_GOLD.base, T_GOLD);
      fg.circle(51, 18, 4, T_GOLD.base, T_GOLD);
      drawSparkle(fg, 21, 12);
      drawSparkle(fg, 51, 12);
      break;

    case 'world_horizon':
      fg.circle(36, 24, 15, T_WATER.hi, T_WATER);
      fg.ellipse(36, 30, 12, 5, T_MATCHA.base);
      fg.ellipse(36, 25, 8, 5, T_INDIGO.base);
      fg.rect(33, 20, 6, 3, '#ffffff');
      break;

    case 'spatial_box':
      if (v === 'between') {
        fg.rect(14, 15, 12, 18, T_WOOD.base);
        fg.rect(46, 15, 12, 18, T_WOOD.base);
        fg.circle(36, 24, 5, T_RED.base, T_RED);
      } else if (v === 'next') {
        fg.rect(13, 15, 13, 18, T_WOOD.base);
        fg.rect(45, 15, 14, 18, T_CREAM.base);
        drawRpgArrow(fg, 29, 24, 41, 24);
      } else {
        fg.rect(25, 18, 22, 16, T_WOOD.base);
        if (v === 'up') {
          fg.circle(36, 11, 5, T_RED.base, T_RED);
          drawRpgArrow(fg, 53, 28, 53, 13);
        } else if (v === 'front') {
          fg.circle(16, 27, 5, T_RED.base, T_RED);
          drawRpgArrow(fg, 16, 18, 24, 18);
        } else {
          fg.circle(36, 26, 5, T_RED.base, T_RED);
        }
      }
      break;

    case 'point_distance':
      if (v === 'pin' || v === 'where') {
        fg.rect(16, 11, 40, 26, T_CREAM.base);
        fg.quadCurve(19, 30, 34, 17, 52, 18, T_WOOD.sh);
        fg.circle(41, 21, 5, v === 'where' ? T_GOLD.base : T_RED.base);
        fg.px(41, 21, '#ffffff');
      } else {
        drawRpgChibi(fg, 18, 27, T_INDIGO);
        fg.circle(29, 27, 4, v === 'kore' || v === 'here_koko' ? T_RED.base : T_CREAM.base);
        fg.circle(43, 27, 4, v === 'sore' || v === 'soko' ? T_RED.base : T_CREAM.base);
        fg.circle(57, 27, 4, v !== 'kore' && v !== 'here_koko' && v !== 'sore' && v !== 'soko' ? T_RED.base : T_CREAM.base);
      }
      break;

    case 'count_stones': {
      const n = Number(v);
      const count = Number.isFinite(n) && n >= 1 && n <= 5 ? n : v === 'many' ? 6 : v === 'few' ? 1 : 3;
      const pts: [number, number][] =
        count === 1
          ? [[36, 24]]
          : count === 2
            ? [[26, 24], [46, 24]]
            : count === 3
              ? [[22, 27], [36, 18], [50, 27]]
              : count === 4
                ? [[26, 18], [46, 18], [26, 31], [46, 31]]
                : count === 5
                  ? [[20, 17], [36, 17], [52, 17], [28, 31], [44, 31]]
                  : [[20, 17], [36, 16], [52, 18], [22, 31], [36, 30], [50, 31]];
      pts.forEach(([px, py], i) => {
        const t = i % 2 === 0 ? T_RED : T_GOLD;
        fg.circle(px, py, count >= 5 ? 4 : 5, t.base, t);
      });
      if (v === 'more') drawRpgArrow(fg, 50, 20, 58, 12);
      break;
    }

    case 'eat_bowl':
      fg.ellipse(36, 26, 14, 9, T_INDIGO.base, T_INDIGO);
      fg.ellipse(36, 21, 13, 5, '#ffffff');
      fg.rect(31, 34, 10, 3, T_INDIGO.deep);
      fg.line(32, 14, 54, 8, T_WOOD.base, 2);
      fg.line(34, 17, 56, 13, T_WOOD.base, 2);
      break;

    case 'smile_sakura':
      fg.circle(36, 24, 13, T_GOLD.hi, T_GOLD);
      if (v === 'bad') {
        fg.line(29, 19, 33, 21, '#2b180c');
        fg.line(43, 19, 39, 21, '#2b180c');
        fg.quadCurve(31, 29, 36, 25, 41, 29, T_RED.base);
      } else {
        fg.rect(30, 19, 2, 3, '#2b180c');
        fg.rect(40, 19, 2, 3, '#2b180c');
        fg.quadCurve(30, 27, 36, 31, 42, 27, T_RED.base, 2);
        if (v === 'happy' || v === 'great' || v === 'love') {
          fg.circle(18, 15, 3, T_SAKURA.base, T_SAKURA);
          fg.circle(54, 15, 3, T_SAKURA.base, T_SAKURA);
        }
      }
      break;

    case 'speech_scroll':
      fg.rect(18, 12, 36, 20, T_CREAM.base);
      fg.rect(26, 32, 6, 4, T_CREAM.base);
      if (v === 'sound' || v === 'voice' || v === 'call') {
        fg.circle(27, 22, 3, T_RED.base);
        fg.quadCurve(34, 16, 38, 22, 34, 28, T_INDIGO.base);
        fg.quadCurve(40, 14, 46, 22, 40, 30, T_INDIGO.base);
      } else if (v === 'question' || v === 'what_nan' || v === 'why' || v === 'how') {
        fg.quadCurve(31, 18, 36, 13, 41, 19, T_RED.base, 2);
        fg.line(41, 19, 36, 24, T_RED.base, 2);
        fg.px(36, 28, T_RED.base);
      } else {
        fg.line(23, 19, 46, 19, T_WOOD.deep, 2);
        fg.line(23, 25, 42, 25, T_RED.base, 2);
      }
      break;

    case 'ear_listen':
      fg.ellipse(30, 24, 6, 10, T_SKIN.base, T_SKIN);
      fg.ellipse(30, 24, 3, 5, T_SKIN.sh);
      fg.quadCurve(41, 17, 46, 24, 41, 31, T_RED.base, 2);
      fg.quadCurve(46, 13, 53, 24, 46, 35, T_GOLD.base, 2);
      break;

    case 'tea_remedy':
      fg.ellipse(36, 27, 13, 8, T_POT.base, T_POT);
      fg.ellipse(36, 22, 12, 4, T_MATCHA.base);
      fg.line(30, 14, 32, 9, '#ffffff');
      fg.line(40, 14, 38, 8, '#ffffff');
      break;

    case 'hand_take':
      fg.rect(18, 28, 28, 6, T_SKIN.base);
      fg.circle(40, 19, 6, v === 'use' ? T_INDIGO.base : T_RED.base);
      if (v === 'bring') drawRpgArrow(fg, 55, 19, 47, 19);
      if (v === 'take_away') drawRpgArrow(fg, 47, 19, 57, 19);
      if (v === 'put' || v === 'receive') drawRpgArrow(fg, 40, 8, 40, 13);
      break;

    case 'camera_frame':
      fg.rect(19, 16, 34, 20, T_STONE.base);
      fg.rect(29, 12, 10, 4, T_WOOD.deep);
      fg.circle(36, 26, 7, T_INDIGO.base, T_INDIGO);
      fg.circle(36, 26, 3, '#bfe7fb');
      fg.px(48, 19, T_RED.base);
      break;

    case 'basket_harvest':
      fg.rect(22, 23, 28, 13, T_WOOD.base);
      fg.rect(22, 26, 28, 2, T_WOOD.sh);
      fg.circle(28, 19, 4, T_SAKURA.base, T_SAKURA);
      fg.circle(36, 17, 5, T_MATCHA.base, T_MATCHA);
      fg.circle(44, 20, 4, T_RED.base, T_RED);
      break;

    case 'coat_hook':
      fg.line(18, 11, 54, 11, T_WOOD.deep, 2);
      fg.rect(35, 11, 2, 4, T_STONE.base);
      fg.rect(24, 16, 24, 21, T_INDIGO.base);
      fg.rect(29, 14, 14, 5, T_INDIGO.hi);
      break;

    case 'wooden_dice':
      fg.rect(18, 17, 15, 15, T_CREAM.base);
      fg.circle(25, 24, 2, T_RED.base);
      fg.rect(39, 15, 15, 15, T_GOLD.hi);
      fg.px(43, 19, '#2b180c');
      fg.px(50, 19, '#2b180c');
      fg.px(43, 26, '#2b180c');
      fg.px(50, 26, '#2b180c');
      break;

    case 'gift_exchange':
      drawRpgChibi(fg, 19, 27, T_INDIGO);
      drawRpgChibi(fg, 53, 27, T_RED, { short: v === 'yaru' });
      fg.rect(31, 22, 10, 9, T_CREAM.base);
      fg.rect(35, 22, 2, 9, T_RED.base);
      fg.rect(31, 26, 10, 2, T_RED.base);
      if (v === 'kureru' || v === 'kudasaru') drawRpgArrow(fg, 44, 13, 28, 13);
      else drawRpgArrow(fg, 28, 13, 44, 13);
      break;

    case 'path_walk':
      fg.quadCurve(12, 36, 36, 28, 59, 19, T_WOOD.hi, 4);
      if (v === 'come' || v === 'approach') {
        drawRpgChibi(fg, 49, 21, T_INDIGO, { short: true });
        drawRpgArrow(fg, 41, 24, 23, 30);
      } else {
        drawRpgChibi(fg, 20, 28, T_RED, { short: true });
        drawRpgArrow(fg, 28, 25, 49, 18);
      }
      break;

    case 'time_scene':
      if (v === 'early' || v === 'sun' || v === 'today') {
        fg.circle(36, 32, 12, T_RED.base, T_RED);
        fg.rect(20, 33, 32, 12, null);
        fg.line(12, 32, 60, 32, T_WOOD.deep, 2);
        fg.line(36, 12, 36, 16, T_GOLD.hi, 2);
        fg.line(19, 19, 23, 22, T_GOLD.hi, 2);
        fg.line(53, 19, 49, 22, T_GOLD.hi, 2);
      } else if (v === 'wait' || v === 'yet' || v === 'soon') {
        fg.rect(27, 11, 18, 3, T_WOOD.base);
        fg.rect(27, 34, 18, 3, T_WOOD.base);
        fg.line(29, 14, 43, 34, '#dff0fa', 2);
        fg.line(43, 14, 29, 34, '#dff0fa', 2);
        fg.rect(31, 29, 10, 5, T_GOLD.base);
      } else {
        fg.circle(36, 24, 13, T_CREAM.base);
        fg.line(36, 24, 36, 15, '#2b180c', 2);
        fg.line(36, 24, 43, 26, T_RED.base, 2);
        fg.px(36, 24, T_GOLD.base);
      }
      break;

    case 'swift_wind':
      fg.line(14, 16, 46, 16, T_INDIGO.hi, 2);
      drawRpgArrow(fg, 12, 24, 57, 24, T_RED.base);
      fg.line(18, 32, 50, 32, T_INDIGO.base, 2);
      drawSparkle(fg, 49, 12);
      break;

    case 'existence_pedestal':
      fg.rect(18, 31, 36, 6, T_STONE.base);
      if (v === 'nai') {
        fg.circle(36, 21, 7, '#ead7b0');
        drawSparkle(fg, 36, 21, T_RED.base);
      } else {
        fg.rect(28, 17, 16, 14, T_INDIGO.base);
        fg.rect(28, 17, 16, 3, T_GOLD.base);
      }
      break;

    case 'think_cloud':
      fg.ellipse(36, 20, 16, 8, '#ffffff');
      fg.ellipse(27, 16, 7, 6, '#ffffff');
      fg.ellipse(43, 17, 7, 5, '#f2f4f8');
      fg.circle(26, 31, 2, '#ffffff');
      fg.circle(21, 36, 1, '#ffffff');
      if (v === 'understand' || v === 'notice' || v === 'know' || v === 'known') {
        fg.circle(36, 19, 4, T_GOLD.base, T_GOLD);
        drawSparkle(fg, 36, 13);
      } else {
        fg.line(29, 20, 43, 20, T_INDIGO.base, 2);
      }
      break;

    case 'stamp_mark':
      fg.rect(23, 11, 26, 26, T_CREAM.base);
      if (v === 'wrong' || v === 'forbidden') {
        fg.line(29, 17, 43, 31, T_RED.base, 3);
        fg.line(43, 17, 29, 31, T_RED.base, 3);
      } else if (v === 'same' || v === 'same_as' || v === 'unchanged') {
        fg.line(28, 20, 44, 20, T_RED.base, 3);
        fg.line(28, 28, 44, 28, T_RED.base, 3);
      } else if (v === 'different' || v === 'separate') {
        fg.line(28, 20, 44, 20, T_WOOD.deep, 2);
        fg.line(28, 28, 44, 28, T_WOOD.deep, 2);
        fg.line(33, 32, 39, 16, T_RED.base, 2);
      } else {
        fg.circle(36, 24, 7, T_RED.base, T_RED);
        fg.circle(36, 24, 4, T_CREAM.base);
      }
      break;

    case 'scale_compare':
      fg.line(16, 36, 56, 36, T_WOOD.deep, 2);
      fg.rect(20, 26, 11, 10, T_STONE.base);
      fg.rect(39, v === 'not_much' ? 30 : 14, 15, v === 'not_much' ? 6 : 22, T_RED.base);
      if (v === 'plus' || v === 'more_than') drawRpgArrow(fg, 58, 28, 58, 13);
      break;

    case 'desk_work':
    default:
      fg.rect(18, 13, 28, 24, T_CREAM.base);
      fg.line(22, 19, 41, 19, T_WOOD.sh, 2);
      fg.line(22, 24, 38, 24, T_WOOD.sh, 2);
      fg.rect(35, 28, 7, 5, T_RED.base);
      fg.line(54, 11, 47, 32, T_PURPLE.base, 2);
      fg.px(46, 34, T_RED.base);
      break;
  }
}

export const KotobakoRpgArt: React.FC<KotobakoRpgArtProps> = ({
  word,
  compact = false,
}) => {
  const pngSrc = RPG_PNG_BY_ID[word.id] ?? RPG_PNG_BY_KANA[word.kana];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (pngSrc) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fg = new PixelBuffer(W, H);
    const dummyBg = new PixelBuffer(W, H);
    const isDiptych = renderRpgDiptych(word, dummyBg, fg);

    const bg = makeBackdrop(isDiptych);
    if (isDiptych) {
      bg.composite(dummyBg);
      bg.composite(fg);
    } else {
      fg.clear();
      renderRpgSingle(word, fg);
      fg.applyOutline(RPG_OUTLINE);
      bg.composite(fg);
    }
    bg.flushToCanvas(ctx, true);
  }, [pngSrc, word]);

  if (pngSrc) {
    return (
      <img
        src={pngSrc}
        alt={`Ilustración RPG de ${word.meaningEs}`}
        className={compact ? 'kotobako-rpg-png is-compact' : 'kotobako-rpg-png'}
        draggable={false}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      className={compact ? 'kotobako-rpg-canvas is-compact' : 'kotobako-rpg-canvas'}
      role="img"
      aria-label={`Ilustración RPG de ${word.meaningEs}`}
    />
  );
};
