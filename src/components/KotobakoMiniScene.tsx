import React from 'react';
import type { KotobakoWord } from '../data/kotobakoWords';

interface KotobakoMiniSceneProps {
  word: KotobakoWord;
  compact?: boolean;
}

const INK = '#3b2212';
const INK_SOFT = '#6b472d';
const WASH = '#e6d0a1';
const WASH_DEEP = '#d2b47c';
const RED = '#a62b1f';
const INDIGO = '#285466';
const MATCHA = '#4c6b31';
const OCHRE = '#c78b36';
const PAPER = '#fbf2dc';
const SAKURA = '#df8d98';

/** Panel doble tradicional ("Antes -> Después") con pincelada bermellón en el centro */
function renderDiptych(left: React.ReactNode, right: React.ReactNode) {
  return (
    <g>
      <rect
        x="8"
        y="12"
        width="68"
        height="92"
        rx="2"
        fill={WASH}
        fillOpacity="0.28"
        stroke={INK_SOFT}
        strokeWidth="1.35"
        strokeDasharray="3 2"
      />
      <rect
        x="104"
        y="12"
        width="68"
        height="92"
        rx="2"
        fill={PAPER}
        fillOpacity="0.48"
        stroke={INK}
        strokeWidth="1.55"
      />
      {/* Pincelada bermellón entre ambos cuadros */}
      <path
        d="M 79 58 C 85 56, 91 56, 98 58"
        fill="none"
        stroke={RED}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M 93 52.5 L 100 58 L 93 63.5"
        fill="none"
        stroke={RED}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g transform="translate(8, 12)">{left}</g>
      <g transform="translate(104, 12)">{right}</g>
    </g>
  );
}

/** Halo suave en aguada sepia detrás de viñetas simples */
function renderHalo() {
  return (
    <g aria-hidden="true">
      <ellipse cx="90" cy="60" rx="64" ry="42" fill={WASH} fillOpacity="0.34" />
      <path
        d="M 28 96 Q 90 102 152 96"
        fill="none"
        stroke={INK_SOFT}
        strokeOpacity="0.38"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </g>
  );
}

function renderPersonSilhouette(
  cx: number,
  cy: number,
  scale = 1,
  cloakColor = INDIGO,
  options?: { short?: boolean; hat?: boolean; hairBun?: boolean; highlightSelf?: boolean },
) {
  const hScale = options?.short ? 0.78 : 1;
  return (
    <g transform={`translate(${cx}, ${cy}) scale(${scale}, ${scale * hScale})`}>
      {options?.highlightSelf ? (
        <circle cx="0" cy="-8" r="24" fill="none" stroke={RED} strokeWidth="1.4" strokeDasharray="3 2" />
      ) : null}
      <circle cx="0" cy="-18" r="7.5" fill={PAPER} stroke={INK} strokeWidth="1.7" />
      {options?.hairBun ? (
        <circle cx="6" cy="-23" r="3.4" fill={INK} />
      ) : null}
      {options?.hat ? (
        <path
          d="M -13 -21 Q 0 -31 13 -21 Z"
          fill={WASH_DEEP}
          stroke={INK}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      ) : null}
      {/* Kimono / Yukata */}
      <path
        d="M -11 16 L -8 -7 Q 0 -11 8 -7 L 11 16 Z"
        fill={cloakColor}
        fillOpacity="0.82"
        stroke={INK}
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M -4 -8 L 3 2 M 4 -8 L -1 -1"
        fill="none"
        stroke={PAPER}
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <rect x="-8.5" y="2" width="17" height="3.5" fill={RED} fillOpacity="0.75" stroke={INK} strokeWidth="1" />
    </g>
  );
}

function renderToriiOrHouse(cx: number, cy: number, scale = 1, lightOn = false) {
  return (
    <g transform={`translate(${cx}, ${cy}) scale(${scale})`}>
      {/* Base de madera */}
      <rect x="-24" y="-6" width="48" height="28" fill={PAPER} stroke={INK} strokeWidth="1.7" />
      {/* Tejado tradicional */}
      <path
        d="M -31 -4 Q 0 -24 31 -4 L 24 -4 L -24 -4 Z"
        fill={WASH_DEEP}
        stroke={INK}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M -29 -5 Q 0 -22 29 -5" fill="none" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
      {/* Shoji puerta/ventana */}
      <rect
        x="-14"
        y="0"
        width="16"
        height="22"
        fill={lightOn ? OCHRE : WASH}
        fillOpacity={lightOn ? 0.45 : 0.4}
        stroke={INK}
        strokeWidth="1.4"
      />
      <path d="M -6 0 V 22 M -14 7 H 2 M -14 14 H 2" stroke={INK_SOFT} strokeWidth="1" />
      <rect x="6" y="2" width="12" height="10" fill={WASH} stroke={INK} strokeWidth="1.3" />
    </g>
  );
}

function renderBrushArrow(x1: number, y1: number, x2: number, y2: number, color = RED) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const head = 6.5;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth="2.2" strokeLinecap="round" />
      <path
        d={`M ${x2 - ux * head + px * 4.5} ${y2 - uy * head + py * 4.5} L ${x2} ${y2} L ${x2 - ux * head - px * 4.5} ${y2 - uy * head - py * 4.5}`}
        fill="none"
        stroke={color}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function renderWordSpecificInkArtwork(word: KotobakoWord): React.ReactNode | null {
  switch (word.id) {
    case 'ex_mizu':
      return (
        <g>
          {renderHalo()}
          <path d="M 62 24 H 118 L 111 92 H 69 Z" fill={PAPER} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <path d="M 66 44 L 114 44 L 110 89 H 70 Z" fill={INDIGO} fillOpacity="0.45" />
          <ellipse cx="90" cy="24" rx="28" ry="5.5" fill={PAPER} stroke={INK} strokeWidth="1.9" />
          <ellipse cx="90" cy="44" rx="24" ry="4.5" fill={INDIGO} fillOpacity="0.32" stroke={INK} strokeWidth="1.4" />
          <path d="M 76 58 Q 90 63 104 58 M 78 72 Q 90 76 102 72" fill="none" stroke={PAPER} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );
    case 'ex_neko':
      return (
        <g>
          {renderHalo()}
          <ellipse cx="96" cy="72" rx="24" ry="18" fill={PAPER} stroke={INK} strokeWidth="2" />
          <circle cx="72" cy="48" r="15" fill={PAPER} stroke={INK} strokeWidth="2" />
          <path d="M 60 39 L 58 24 L 69 34 M 77 34 L 86 24 L 85 39" fill={WASH_DEEP} stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="66" cy="47" r="2.2" fill={INK} />
          <circle cx="78" cy="47" r="2.2" fill={INK} />
          <path d="M 71 52 L 73 52 L 72 54 Z" fill={RED} />
          <path d="M 52 50 H 61 M 52 55 H 61 M 83 50 H 92 M 83 55 H 92" stroke={INK_SOFT} strokeWidth="1.3" strokeLinecap="round" />
          <path d="M 118 74 C 134 72, 136 46, 122 44" fill="none" stroke={INK} strokeWidth="2.8" strokeLinecap="round" />
        </g>
      );
    case 'ex_hana':
      return (
        <g>
          {renderHalo()}
          <path d="M 38 90 Q 72 72 90 54" fill="none" stroke={INK} strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="90" cy="40" r="9.5" fill={SAKURA} stroke={INK} strokeWidth="1.6" />
          <circle cx="105" cy="51" r="9.5" fill={SAKURA} stroke={INK} strokeWidth="1.6" />
          <circle cx="99" cy="68" r="9.5" fill={SAKURA} stroke={INK} strokeWidth="1.6" />
          <circle cx="81" cy="68" r="9.5" fill={SAKURA} stroke={INK} strokeWidth="1.6" />
          <circle cx="75" cy="51" r="9.5" fill={SAKURA} stroke={INK} strokeWidth="1.6" />
          <circle cx="90" cy="56" r="6.5" fill={OCHRE} stroke={INK} strokeWidth="1.4" />
        </g>
      );
    case 'ex_densha':
      return (
        <g>
          {renderHalo()}
          <line x1="28" y1="86" x2="152" y2="86" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
          <rect x="42" y="34" width="96" height="44" rx="5" fill={PAPER} stroke={INK} strokeWidth="2.1" />
          <rect x="42" y="60" width="96" height="8" fill={MATCHA} fillOpacity="0.72" />
          <rect x="52" y="42" width="16" height="14" rx="1.5" fill={INDIGO} fillOpacity="0.32" stroke={INK} strokeWidth="1.4" />
          <rect x="74" y="42" width="16" height="14" rx="1.5" fill={INDIGO} fillOpacity="0.32" stroke={INK} strokeWidth="1.4" />
          <rect x="96" y="42" width="16" height="14" rx="1.5" fill={INDIGO} fillOpacity="0.32" stroke={INK} strokeWidth="1.4" />
          <rect x="118" y="42" width="12" height="24" rx="1.5" fill={WASH} stroke={INK} strokeWidth="1.4" />
          <path d="M 78 34 L 86 22 H 94 L 102 34" fill="none" stroke={INK} strokeWidth="1.7" strokeLinejoin="round" />
          <circle cx="62" cy="82" r="4" fill={INK} />
          <circle cx="118" cy="82" r="4" fill={INK} />
        </g>
      );
    case 'ex_hon':
      return (
        <g>
          {renderHalo()}
          <rect x="54" y="24" width="72" height="68" rx="3" fill={INDIGO} fillOpacity="0.82" stroke={INK} strokeWidth="2.1" />
          <line x1="66" y1="24" x2="66" y2="92" stroke={PAPER} strokeWidth="1.5" />
          <path d="M 56 38 H 66 M 56 58 H 66 M 56 78 H 66" stroke={PAPER} strokeWidth="1.5" />
          <rect x="82" y="34" width="28" height="44" rx="1" fill={PAPER} stroke={INK} strokeWidth="1.4" />
          <path d="M 88 44 H 104 M 88 54 H 104 M 88 64 H 100" stroke={RED} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );
    case 'ex_ocha':
    case 'ex_cha':
      return (
        <g>
          {renderHalo()}
          <path d="M 62 44 H 118 L 112 84 Q 90 92 68 84 Z" fill={WASH} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <ellipse cx="90" cy="44" rx="28" ry="6" fill={MATCHA} fillOpacity="0.8" stroke={INK} strokeWidth="1.8" />
          <path d="M 78 32 Q 74 22 80 15 M 94 30 Q 98 20 92 13" fill="none" stroke={INK_SOFT} strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case 'ex_gohan':
      return (
        <g>
          {renderHalo()}
          <path d="M 50 54 Q 90 100 130 54 Z" fill={RED} fillOpacity="0.78" stroke={INK} strokeWidth="2.1" />
          <path d="M 54 54 Q 90 26 126 54 Z" fill={PAPER} stroke={INK} strokeWidth="1.8" />
          <rect x="76" y="79" width="28" height="6" fill={INK} />
          <line x1="78" y1="30" x2="144" y2="18" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
          <line x1="82" y1="36" x2="146" y2="27" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
        </g>
      );
    case 'ex_kasa':
      return (
        <g>
          {renderHalo()}
          <path d="M 38 62 Q 90 14 142 62 Q 116 56 90 62 Q 64 56 38 62 Z" fill={RED} fillOpacity="0.78" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <line x1="90" y1="24" x2="90" y2="86" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M 90 86 Q 90 95 81 95" fill="none" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M 64 58 L 90 30 L 116 58" fill="none" stroke={PAPER} strokeOpacity="0.55" strokeWidth="1.4" />
        </g>
      );
    case 'ex_kagi':
      return (
        <g>
          {renderHalo()}
          <circle cx="62" cy="58" r="18" fill={OCHRE} fillOpacity="0.78" stroke={INK} strokeWidth="2.1" />
          <circle cx="62" cy="58" r="7" fill={PAPER} stroke={INK} strokeWidth="1.6" />
          <path d="M 80 58 H 134 V 72 M 116 58 V 70" fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    default:
      return null;
  }
}

function renderSceneArtwork(word: KotobakoWord): React.ReactNode {
  const customInk = renderWordSpecificInkArtwork(word);
  if (customInk) return customInk;

  const v = word.sceneVariant ?? '';

  switch (word.sceneMotif) {
    /* =================== 2-PANEL BEFORE -> AFTER DIPTYCHS =================== */
    case 'transform_bloom':
      return renderDiptych(
        <g>
          <path d="M 34 74 C 34 54, 34 46, 34 38" stroke={MATCHA} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M 34 60 Q 22 52 24 44 Q 33 48 34 57" fill={MATCHA} fillOpacity="0.55" stroke={INK} strokeWidth="1.4" />
          <path d="M 28 38 Q 34 22 40 38 Z" fill={SAKURA} stroke={INK} strokeWidth="1.5" />
        </g>,
        <g>
          <path d="M 34 74 C 34 54, 34 46, 34 40" stroke={MATCHA} strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="34" cy="34" r="13" fill={SAKURA} fillOpacity="0.4" stroke={INK} strokeWidth="1.4" />
          <circle cx="25" cy="34" r="6" fill={SAKURA} stroke={INK} strokeWidth="1.3" />
          <circle cx="43" cy="34" r="6" fill={SAKURA} stroke={INK} strokeWidth="1.3" />
          <circle cx="34" cy="25" r="6" fill={SAKURA} stroke={INK} strokeWidth="1.3" />
          <circle cx="34" cy="43" r="6" fill={SAKURA} stroke={INK} strokeWidth="1.3" />
          <circle cx="34" cy="34" r="4" fill={RED} />
        </g>,
      );

    case 'transform_leaf':
      return renderDiptych(
        <g>
          <path d="M 20 68 Q 36 48 48 26" fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M 28 56 C 18 32, 34 20, 48 26 C 46 44, 36 58, 28 56 Z"
            fill={MATCHA}
            fillOpacity="0.78"
            stroke={INK}
            strokeWidth="1.6"
          />
        </g>,
        <g>
          <path d="M 20 68 Q 36 48 48 26" fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M 28 56 C 18 32, 34 20, 48 26 C 46 44, 36 58, 28 56 Z"
            fill={RED}
            fillOpacity="0.78"
            stroke={INK}
            strokeWidth="1.6"
          />
          <circle cx="20" cy="30" r="2.2" fill={OCHRE} />
        </g>,
      );

    case 'transform_swap':
      return renderDiptych(
        <g>
          <rect x="20" y="32" width="28" height="28" rx="3" fill={INDIGO} fillOpacity="0.72" stroke={INK} strokeWidth="1.7" />
          <path d="M 27 46 H 41" stroke={PAPER} strokeWidth="2" strokeLinecap="round" />
        </g>,
        <g>
          <circle cx="34" cy="46" r="15" fill={RED} fillOpacity="0.74" stroke={INK} strokeWidth="1.7" />
          <circle cx="34" cy="46" r="6" fill={PAPER} stroke={INK} strokeWidth="1.3" />
        </g>,
      );

    case 'door_enter':
      return renderDiptych(
        <g>
          <rect x="34" y="18" width="24" height="54" fill={PAPER} stroke={INK} strokeWidth="1.6" />
          <path d="M 46 18 V 72 M 34 36 H 58 M 34 54 H 58" stroke={INK_SOFT} strokeWidth="1" />
          {renderPersonSilhouette(18, 56, 0.72, INDIGO)}
          {renderBrushArrow(22, 78, 42, 78, RED)}
        </g>,
        <g>
          <rect x="14" y="18" width="40" height="54" fill={OCHRE} fillOpacity="0.22" stroke={INK} strokeWidth="1.6" />
          <path d="M 28 18 V 72 M 42 18 V 72" stroke={INK_SOFT} strokeWidth="0.9" />
          {renderPersonSilhouette(34, 56, 0.74, RED)}
        </g>,
      );

    case 'door_exit':
      return renderDiptych(
        <g>
          <rect x="14" y="18" width="40" height="54" fill={WASH} stroke={INK} strokeWidth="1.6" />
          {renderPersonSilhouette(34, 56, 0.74, INDIGO)}
        </g>,
        <g>
          <rect x="10" y="18" width="22" height="54" fill={WASH_DEEP} fillOpacity="0.5" stroke={INK} strokeWidth="1.6" />
          {renderPersonSilhouette(49, 56, 0.74, RED)}
          {renderBrushArrow(28, 78, 52, 78, RED)}
        </g>,
      );

    case 'box_put_in':
      return renderDiptych(
        <g>
          <rect x="18" y="48" width="32" height="24" fill={WASH_DEEP} stroke={INK} strokeWidth="1.6" />
          <path d="M 18 48 L 12 40 M 50 48 L 56 40" stroke={INK} strokeWidth="1.5" />
          <circle cx="34" cy="26" r="7.5" fill={RED} stroke={INK} strokeWidth="1.5" />
          {renderBrushArrow(34, 35, 34, 46, RED)}
        </g>,
        <g>
          <rect x="18" y="46" width="32" height="24" fill={WASH_DEEP} stroke={INK} strokeWidth="1.6" />
          <circle cx="34" cy="54" r="7" fill={RED} stroke={INK} strokeWidth="1.4" />
          <path d="M 16 46 H 52" stroke={INK} strokeWidth="2.1" />
        </g>,
      );

    case 'box_take_out':
      return renderDiptych(
        <g>
          <rect x="18" y="46" width="32" height="24" fill={WASH_DEEP} stroke={INK} strokeWidth="1.6" />
          <rect x="26" y="41" width="16" height="10" rx="1" fill={PAPER} stroke={INK} strokeWidth="1.4" />
        </g>,
        <g>
          <rect x="18" y="48" width="32" height="24" fill={WASH_DEEP} stroke={INK} strokeWidth="1.6" />
          <rect x="25" y="18" width="18" height="14" rx="1" fill={RED} fillOpacity="0.82" stroke={INK} strokeWidth="1.5" />
          {renderBrushArrow(34, 45, 34, 34, RED)}
        </g>,
      );

    case 'lantern_light_on':
      return renderDiptych(
        <g>
          <line x1="34" y1="14" x2="34" y2="26" stroke={INK} strokeWidth="1.6" />
          <ellipse cx="34" cy="46" rx="13" ry="18" fill={WASH} fillOpacity="0.45" stroke={INK} strokeWidth="1.6" />
          <path d="M 23 39 H 45 M 22 46 H 46 M 23 53 H 45" stroke={INK_SOFT} strokeWidth="1" />
          <rect x="28" y="25" width="12" height="4" fill={INK} />
          <rect x="28" y="63" width="12" height="4" fill={INK} />
          {v === 'transitive' ? renderBrushArrow(12, 46, 20, 46, RED) : null}
        </g>,
        <g>
          <circle cx="34" cy="46" r="26" fill={OCHRE} fillOpacity="0.34" />
          <line x1="34" y1="14" x2="34" y2="26" stroke={INK} strokeWidth="1.6" />
          <ellipse cx="34" cy="46" rx="13" ry="18" fill={OCHRE} fillOpacity="0.85" stroke={INK} strokeWidth="1.7" />
          <path d="M 23 39 H 45 M 22 46 H 46 M 23 53 H 45" stroke={INK} strokeWidth="1" />
          <rect x="28" y="25" width="12" height="4" fill={INK} />
          <rect x="28" y="63" width="12" height="4" fill={INK} />
          <path d="M 14 34 L 18 37 M 54 34 L 50 37 M 12 46 H 17 M 51 46 H 56" stroke={RED} strokeWidth="1.6" strokeLinecap="round" />
        </g>,
      );

    case 'seal_attach':
      return renderDiptych(
        <g>
          <rect x="14" y="24" width="32" height="44" fill={PAPER} stroke={INK} strokeWidth="1.6" />
          <path d="M 20 34 H 38 M 20 42 H 34" stroke={INK_SOFT} strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="54" cy="46" r="7" fill={SAKURA} stroke={RED} strokeWidth="1.6" />
          {v === 'active' ? renderBrushArrow(51, 56, 40, 56, RED) : null}
        </g>,
        <g>
          <rect x="18" y="24" width="32" height="44" fill={PAPER} stroke={INK} strokeWidth="1.6" />
          <path d="M 24 34 H 42 M 24 42 H 38" stroke={INK_SOFT} strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="38" cy="56" r="7.5" fill={SAKURA} stroke={RED} strokeWidth="1.7" />
          <circle cx="38" cy="56" r="2.6" fill={RED} />
        </g>,
      );

    case 'journey_home':
      return renderDiptych(
        <g>
          <circle cx="48" cy="24" r="7" fill={OCHRE} fillOpacity="0.65" stroke={INK} strokeWidth="1.4" />
          <path d="M 14 70 Q 34 56 54 68" fill="none" stroke={INK_SOFT} strokeWidth="1.5" strokeDasharray="3 2" />
          {renderPersonSilhouette(24, 52, 0.72, INDIGO)}
        </g>,
        <g>
          {renderToriiOrHouse(34, 48, 0.85, true)}
          {renderPersonSilhouette(18, 60, 0.56, RED)}
        </g>,
      );

    case 'journey_return':
      return renderDiptych(
        <g>
          <circle cx="18" cy="46" r="6" fill={WASH_DEEP} stroke={INK} strokeWidth="1.5" />
          <path d="M 26 42 Q 44 28 54 46" fill="none" stroke={INK_SOFT} strokeWidth="1.7" />
          <circle cx="52" cy="52" r="5" fill={INDIGO} stroke={INK} strokeWidth="1.4" />
        </g>,
        <g>
          <circle cx="18" cy="46" r="6.5" fill={RED} stroke={INK} strokeWidth="1.6" />
          <path d="M 52 50 Q 40 66 25 51" fill="none" stroke={RED} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M 24 57 L 23 49 L 31 50" fill="none" stroke={RED} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </g>,
      );

    case 'brush_start':
      return renderDiptych(
        <g>
          <rect x="16" y="20" width="36" height="52" fill={PAPER} stroke={INK_SOFT} strokeWidth="1.4" />
        </g>,
        <g>
          <rect x="16" y="20" width="36" height="52" fill={PAPER} stroke={INK} strokeWidth="1.5" />
          <path d="M 24 38 C 30 35, 36 37, 42 35" fill="none" stroke={RED} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M 42 35 L 54 21" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
        </g>,
      );

    case 'brush_continue':
      return renderDiptych(
        <g>
          <rect x="14" y="22" width="40" height="48" fill={PAPER} stroke={INK} strokeWidth="1.4" />
          <path d="M 22 36 H 38 M 22 46 H 34" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
        </g>,
        <g>
          <rect x="14" y="22" width="40" height="48" fill={PAPER} stroke={INK} strokeWidth="1.5" />
          <path d="M 22 36 H 46 M 22 46 H 46 M 22 56 H 46" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M 40 56 H 50" stroke={RED} strokeWidth="2.4" strokeLinecap="round" />
        </g>,
      );

    case 'brush_finish':
      return renderDiptych(
        <g>
          <rect x="16" y="22" width="36" height="48" fill={PAPER} stroke={INK} strokeWidth="1.5" />
          <path d="M 22 34 H 46 M 22 44 H 46 M 22 54 H 40" stroke={INK_SOFT} strokeWidth="2" strokeLinecap="round" />
          <circle cx="42" cy="59" r="5" fill={RED} fillOpacity="0.85" />
        </g>,
        <g>
          <rect x="24" y="20" width="20" height="52" rx="4" fill={WASH_DEEP} stroke={INK} strokeWidth="1.7" />
          <rect x="22" y="42" width="24" height="7" fill={RED} stroke={INK} strokeWidth="1.3" />
          <circle cx="34" cy="18" r="4" fill={INK} />
          <circle cx="34" cy="74" r="4" fill={INK} />
        </g>,
      );

    case 'raise_up':
      return renderDiptych(
        <g>
          <line x1="16" y1="68" x2="52" y2="68" stroke={INK_SOFT} strokeWidth="1.5" />
          <circle cx="34" cy="56" r="10" fill={OCHRE} stroke={INK} strokeWidth="1.6" />
        </g>,
        <g>
          <line x1="16" y1="68" x2="52" y2="68" stroke={INK_SOFT} strokeWidth="1.5" />
          <circle cx="34" cy="28" r="10" fill={RED} fillOpacity="0.85" stroke={INK} strokeWidth="1.7" />
          {renderBrushArrow(34, 62, 34, 42, RED)}
        </g>,
      );

    case 'cut_ribbon':
      return renderDiptych(
        <g>
          <path d="M 14 46 C 24 38, 44 54, 54 46" fill="none" stroke={RED} strokeWidth="2.8" strokeLinecap="round" />
        </g>,
        <g>
          <path d="M 12 46 Q 22 40 28 46" fill="none" stroke={RED} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M 40 46 Q 48 52 56 46" fill="none" stroke={RED} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M 29 30 L 39 60 M 39 30 L 29 60" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
        </g>,
      );

    case 'craft_bowl':
      return renderDiptych(
        <g>
          <path d="M 22 64 Q 24 40 34 38 Q 44 40 46 64 Z" fill={WASH_DEEP} stroke={INK} strokeWidth="1.6" />
          <ellipse cx="34" cy="64" rx="16" ry="4" fill={WASH} stroke={INK} strokeWidth="1.3" />
        </g>,
        <g>
          <path d="M 18 42 Q 34 72 50 42 Z" fill={INDIGO} fillOpacity="0.75" stroke={INK} strokeWidth="1.7" />
          <ellipse cx="34" cy="42" rx="16" ry="4.5" fill={PAPER} stroke={INK} strokeWidth="1.5" />
          <rect x="28" y="61" width="12" height="4" fill={INK} />
        </g>,
      );

    case 'overflow_cup':
      return renderDiptych(
        <g>
          <path d="M 20 38 H 48 L 44 64 H 24 Z" fill={PAPER} stroke={INK} strokeWidth="1.6" />
          <line x1="22" y1="45" x2="46" y2="45" stroke={MATCHA} strokeWidth="2.4" />
        </g>,
        <g>
          <path d="M 20 40 H 48 L 44 64 H 24 Z" fill={MATCHA} fillOpacity="0.4" stroke={INK} strokeWidth="1.6" />
          <path d="M 20 40 C 16 46, 17 55, 16 62 M 48 40 C 52 47, 51 56, 52 63" fill="none" stroke={RED} strokeWidth="2" strokeLinecap="round" />
          <circle cx="15" cy="67" r="2.2" fill={RED} />
          <circle cx="53" cy="68" r="2.2" fill={RED} />
        </g>,
      );

    case 'build_house':
      return renderDiptych(
        <g>
          <line x1="16" y1="68" x2="52" y2="68" stroke={INK} strokeWidth="1.6" />
          <line x1="22" y1="68" x2="22" y2="34" stroke={WASH_DEEP} strokeWidth="3.2" />
          <line x1="46" y1="68" x2="46" y2="34" stroke={WASH_DEEP} strokeWidth="3.2" />
          <line x1="18" y1="36" x2="50" y2="36" stroke={INK} strokeWidth="2.2" />
          <path d="M 22 36 L 34 24 L 46 36" fill="none" stroke={INK_SOFT} strokeWidth="1.8" strokeDasharray="3 2" />
        </g>,
        <g>{renderToriiOrHouse(34, 48, 0.85, false)}</g>,
      );

    case 'stand_up':
      return renderDiptych(
        <g>
          <line x1="14" y1="68" x2="54" y2="68" stroke={INK_SOFT} strokeWidth="1.4" />
          {renderPersonSilhouette(34, 56, 0.72, INDIGO, { short: true })}
        </g>,
        <g>
          <line x1="14" y1="68" x2="54" y2="68" stroke={INK_SOFT} strokeWidth="1.4" />
          {renderPersonSilhouette(34, 48, 0.82, RED)}
          {renderBrushArrow(54, 62, 54, 30, RED)}
        </g>,
      );

    /* =================== SINGLE WOODBLOCK VIGNETTES =================== */
    case 'body_part':
      return (
        <g>
          {renderHalo()}
          {v === 'hand' && (
            <g transform="translate(90,62)">
              <path
                d="M -16 26 L -18 -2 Q -18 -8 -13 -8 L -11 8 L -11 -24 Q -11 -30 -6 -30 Q -2 -30 -2 -24 L -1 -2 L 1 -28 Q 1 -34 6 -34 Q 10 -34 10 -28 L 10 -2 L 13 -22 Q 13 -27 18 -27 Q 22 -27 22 -22 L 21 8 Q 22 26 6 28 L -10 28 Z"
                fill={PAPER}
                stroke={INK}
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </g>
          )}
          {v === 'eye' && (
            <g transform="translate(90,58)">
              <path
                d="M -48 0 Q 0 -30 48 0 Q 0 30 -48 0 Z"
                fill={PAPER}
                stroke={INK}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <circle cx="0" cy="0" r="15" fill={INDIGO} fillOpacity="0.82" stroke={INK} strokeWidth="1.8" />
              <circle cx="0" cy="0" r="6" fill={INK} />
              <circle cx="-4" cy="-5" r="3" fill={PAPER} />
            </g>
          )}
          {v === 'face' && (
            <g transform="translate(90,58)">
              <ellipse cx="0" cy="2" rx="28" ry="33" fill={PAPER} stroke={INK} strokeWidth="2.1" />
              <path d="M -28 -6 Q 0 -38 28 -6" fill="none" stroke={INK} strokeWidth="3.2" strokeLinecap="round" />
              <path d="M -14 -4 Q -9 -8 -4 -4 M 4 -4 Q 9 -8 14 -4" fill="none" stroke={INK} strokeWidth="1.9" strokeLinecap="round" />
              <path d="M 0 -2 L -2 8 L 2 9" fill="none" stroke={INK_SOFT} strokeWidth="1.5" strokeLinecap="round" />
              <path d="M -8 18 Q 0 23 8 18" fill="none" stroke={RED} strokeWidth="2" strokeLinecap="round" />
            </g>
          )}
          {v === 'head' && (
            <g transform="translate(90,62)">
              <path d="M -24 26 L -20 8 Q -28 -20 0 -28 Q 28 -20 22 10 L 18 26" fill={WASH} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
              <path d="M -24 -8 Q 0 -32 24 -8 Q 22 -24 0 -29 Q -22 -24 -24 -8 Z" fill={INK} />
              <path d="M -32 -16 L -18 -14 M 32 -16 L 18 -14 M 0 -38 L 0 -31" stroke={RED} strokeWidth="2" strokeLinecap="round" />
            </g>
          )}
          {v === 'mouth' && (
            <g transform="translate(90,58)">
              <path
                d="M -34 0 Q -14 -16 0 -9 Q 14 -16 34 0 Q 16 20 0 20 Q -16 20 -34 0 Z"
                fill={RED}
                fillOpacity="0.72"
                stroke={INK}
                strokeWidth="2.1"
                strokeLinejoin="round"
              />
              <path d="M -26 0 Q 0 5 26 0" fill="none" stroke={PAPER} strokeWidth="2.2" strokeLinecap="round" />
            </g>
          )}
          {v === 'body' && renderPersonSilhouette(90, 62, 1.35, INDIGO, { highlightSelf: true })}
          {v === 'heart' && (
            <g transform="translate(90,60)">
              <path
                d="M 0 24 C -36 2, -38 -26, -16 -28 C -5 -29, 0 -16, 0 -16 C 0 -16, 5 -29, 16 -28 C 38 -26, 36 2, 0 24 Z"
                fill={RED}
                fillOpacity="0.76"
                stroke={INK}
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </g>
          )}
          {v === 'spirit' && (
            <g transform="translate(90,60)">
              <path
                d="M -42 12 C -26 -2, -16 -2, 0 10 C 16 22, 28 20, 42 4"
                fill="none"
                stroke={INDIGO}
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M -34 -6 C -16 -20, -2 -18, 12 -6 C 24 4, 34 2, 44 -10"
                fill="none"
                stroke={RED}
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx="0" cy="-22" r="5" fill={OCHRE} />
            </g>
          )}
          {v === 'strength' && (
            <g transform="translate(90,62)">
              <rect x="-32" y="-12" width="16" height="36" rx="2" fill={WASH_DEEP} stroke={INK} strokeWidth="1.8" />
              <rect x="16" y="-12" width="16" height="36" rx="2" fill={WASH_DEEP} stroke={INK} strokeWidth="1.8" />
              <path d="M -16 4 H 16" stroke={RED} strokeWidth="4.5" strokeLinecap="round" />
              <path d="M -44 12 L -37 4 M 44 12 L 37 4" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
            </g>
          )}
        </g>
      );

    case 'person_role':
      return (
        <g>
          {renderHalo()}
          {v === 'male_ore' && (
            <g>
              {renderPersonSilhouette(90, 62, 1.3, INDIGO)}
              {renderBrushArrow(50, 56, 72, 56, RED)}
            </g>
          )}
          {v === 'male_boku' && (
            <g>
              {renderPersonSilhouette(90, 64, 1.15, MATCHA, { short: true })}
              {renderBrushArrow(52, 56, 72, 56, RED)}
            </g>
          )}
          {v === 'neutral_watashi' && (
            <g>
              {renderPersonSilhouette(90, 62, 1.25, RED, { hairBun: true })}
              {renderBrushArrow(50, 56, 72, 56, RED)}
            </g>
          )}
          {v === 'you_anata' && (
            <g>
              {renderPersonSilhouette(60, 66, 0.95, WASH_DEEP)}
              {renderPersonSilhouette(122, 62, 1.18, INDIGO)}
              {renderBrushArrow(78, 56, 102, 56, RED)}
            </g>
          )}
          {v === 'you_omae' && (
            <g>
              {renderPersonSilhouette(118, 62, 1.2, INDIGO)}
              <line x1="56" y1="54" x2="96" y2="54" stroke={RED} strokeWidth="3.2" strokeLinecap="round" />
              <path d="M 90 48 L 99 54 L 90 60" fill="none" stroke={RED} strokeWidth="2.5" strokeLinecap="round" />
            </g>
          )}
          {v === 'he' && (
            <g>
              {renderPersonSilhouette(114, 62, 1.18, INDIGO)}
              <circle cx="58" cy="58" r="14" fill="none" stroke={INK_SOFT} strokeWidth="1.4" strokeDasharray="3 2" />
              {renderBrushArrow(74, 58, 96, 58, RED)}
            </g>
          )}
          {v === 'she' && (
            <g>
              {renderPersonSilhouette(114, 62, 1.18, SAKURA, { hairBun: true })}
              <circle cx="58" cy="58" r="14" fill="none" stroke={INK_SOFT} strokeWidth="1.4" strokeDasharray="3 2" />
              {renderBrushArrow(74, 58, 96, 58, RED)}
            </g>
          )}
          {v === 'man' && renderPersonSilhouette(90, 62, 1.35, INDIGO)}
          {v === 'child' && renderPersonSilhouette(90, 68, 1.1, MATCHA, { short: true })}
          {v === 'children' && (
            <g>
              {renderPersonSilhouette(68, 68, 0.96, MATCHA, { short: true })}
              {renderPersonSilhouette(110, 68, 0.96, SAKURA, { short: true, hairBun: true })}
            </g>
          )}
          {v === 'two' && (
            <g>
              {renderPersonSilhouette(70, 62, 1.15, INDIGO)}
              {renderPersonSilhouette(110, 62, 1.15, RED, { hairBun: true })}
            </g>
          )}
          {v === 'one' && (
            <g>
              {renderPersonSilhouette(90, 62, 1.25, INDIGO)}
              <path d="M 38 88 H 142" stroke={INK_SOFT} strokeWidth="1.2" strokeDasharray="4 3" />
            </g>
          )}
          {v === 'all' && (
            <g>
              {renderPersonSilhouette(50, 64, 0.88, INDIGO)}
              {renderPersonSilhouette(90, 60, 0.95, RED, { hairBun: true })}
              {renderPersonSilhouette(130, 64, 0.88, MATCHA)}
            </g>
          )}
          {v === 'together' && (
            <g>
              {renderPersonSilhouette(75, 62, 1.12, INDIGO)}
              {renderPersonSilhouette(105, 62, 1.12, RED)}
              <circle cx="90" cy="56" r="30" fill="none" stroke={OCHRE} strokeWidth="1.5" strokeDasharray="4 2" />
            </g>
          )}
          {v === 'opponent' && (
            <g>
              {renderPersonSilhouette(58, 62, 1.05, WASH_DEEP)}
              {renderPersonSilhouette(122, 62, 1.05, RED)}
              {renderBrushArrow(76, 56, 102, 56, INK)}
            </g>
          )}
          {v === 'who' && (
            <g>
              <path
                d="M 74 44 C 74 20, 106 20, 106 44 C 106 58, 90 58, 90 70"
                fill="none"
                stroke={RED}
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <circle cx="90" cy="82" r="3.4" fill={RED} />
              <circle cx="90" cy="56" r="38" fill="none" stroke={INK_SOFT} strokeWidth="1.3" strokeDasharray="3 3" />
            </g>
          )}
          {v === 'self' && renderPersonSilhouette(90, 62, 1.25, RED, { highlightSelf: true })}
          {v === 'traveler' && renderPersonSilhouette(90, 62, 1.25, INDIGO, { hat: true })}
          {(v === 'person' || v === 'human' || !v) && renderPersonSilhouette(90, 62, 1.28, WASH_DEEP)}
        </g>
      );

    case 'house_trad':
      return (
        <g>
          {renderHalo()}
          {renderToriiOrHouse(90, 60, 1.4, true)}
        </g>
      );

    case 'room_tatami':
      return (
        <g>
          {renderHalo()}
          <rect x="34" y="20" width="112" height="72" fill={PAPER} stroke={INK} strokeWidth="1.9" />
          {/* Shoji */}
          <rect x="44" y="26" width="42" height="36" fill={WASH} fillOpacity="0.45" stroke={INK} strokeWidth="1.4" />
          <path d="M 65 26 V 62 M 44 38 H 86 M 44 50 H 86" stroke={INK_SOFT} strokeWidth="1" />
          {/* Colgante tokonoma */}
          <rect x="104" y="26" width="24" height="32" fill={WASH_DEEP} fillOpacity="0.5" stroke={INK} strokeWidth="1.4" />
          <circle cx="116" cy="40" r="5" fill={RED} fillOpacity="0.8" />
          {/* Tatami */}
          <path d="M 34 66 H 146 M 74 66 L 58 92 M 114 66 L 122 92" stroke={MATCHA} strokeWidth="1.6" />
        </g>
      );

    case 'street_lanterns':
      return (
        <g>
          {renderHalo()}
          <path d="M 24 96 L 76 34 M 156 96 L 104 34" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
          <line x1="90" y1="96" x2="90" y2="38" stroke={INK_SOFT} strokeWidth="1.4" strokeDasharray="5 4" />
          <circle cx="52" cy="48" r="7" fill={OCHRE} stroke={INK} strokeWidth="1.5" />
          <circle cx="128" cy="48" r="7" fill={OCHRE} stroke={INK} strokeWidth="1.5" />
          <circle cx="68" cy="34" r="4.5" fill={RED} fillOpacity="0.7" />
          <circle cx="112" cy="34" r="4.5" fill={RED} fillOpacity="0.7" />
        </g>
      );

    case 'world_horizon':
      return (
        <g>
          {renderHalo()}
          <circle cx="90" cy="58" r="36" fill={WASH} fillOpacity="0.55" stroke={INK} strokeWidth="1.9" />
          <path d="M 54 58 H 126 M 90 22 V 94" stroke={INK_SOFT} strokeWidth="1.2" />
          <ellipse cx="90" cy="58" rx="18" ry="36" fill="none" stroke={INK_SOFT} strokeWidth="1.2" />
          {/* Monte Fuji estilizado */}
          <path d="M 62 76 L 84 44 L 96 44 L 118 76 Z" fill={INDIGO} fillOpacity="0.65" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M 80 51 L 84 44 L 96 44 L 100 51 Q 90 55 80 51 Z" fill={PAPER} />
        </g>
      );

    case 'spatial_box':
      return (
        <g>
          {renderHalo()}
          {v === 'between' ? (
            <g>
              <rect x="34" y="34" width="32" height="44" fill={WASH_DEEP} stroke={INK} strokeWidth="1.7" />
              <rect x="114" y="34" width="32" height="44" fill={WASH_DEEP} stroke={INK} strokeWidth="1.7" />
              <circle cx="90" cy="56" r="10" fill={RED} stroke={INK} strokeWidth="1.6" />
            </g>
          ) : v === 'next' ? (
            <g>
              <rect x="28" y="34" width="36" height="44" fill={WASH} stroke={INK_SOFT} strokeWidth="1.5" />
              <rect x="108" y="34" width="36" height="44" fill={PAPER} stroke={INK} strokeWidth="1.9" />
              {renderBrushArrow(70, 56, 100, 56, RED)}
            </g>
          ) : v === 'all' ? (
            <g>
              <circle cx="90" cy="58" r="36" fill={WASH} stroke={INK} strokeWidth="1.8" strokeDasharray="4 2" />
              <circle cx="72" cy="46" r="6" fill={RED} />
              <circle cx="106" cy="46" r="6" fill={INDIGO} />
              <circle cx="72" cy="70" r="6" fill={MATCHA} />
              <circle cx="106" cy="70" r="6" fill={OCHRE} />
            </g>
          ) : (
            <g>
              <rect x="64" y="42" width="52" height="38" fill={WASH_DEEP} fillOpacity="0.5" stroke={INK} strokeWidth="1.8" />
              {v === 'up' && (
                <g>
                  <circle cx="90" cy="26" r="9.5" fill={RED} stroke={INK} strokeWidth="1.6" />
                  {renderBrushArrow(128, 62, 128, 28, RED)}
                </g>
              )}
              {v === 'front' && (
                <g>
                  <circle cx="42" cy="64" r="10" fill={RED} stroke={INK} strokeWidth="1.6" />
                  {renderBrushArrow(42, 42, 60, 42, RED)}
                </g>
              )}
              {(v === 'in' || v === 'inner' || !v) && (
                <circle cx="90" cy="61" r="11" fill={RED} stroke={INK} strokeWidth="1.7" />
              )}
            </g>
          )}
        </g>
      );

    case 'point_distance':
      return (
        <g>
          {renderHalo()}
          {v === 'direction' || v === 'way_kochira' ? (
            <g>
              {renderPersonSilhouette(50, 64, 0.95, INDIGO)}
              {renderBrushArrow(78, 56, 134, 42, RED)}
              <circle cx="142" cy="40" r="8" fill={OCHRE} stroke={INK} strokeWidth="1.5" />
            </g>
          ) : v === 'pin' || v === 'where' ? (
            <g>
              <rect x="34" y="24" width="112" height="68" fill={PAPER} stroke={INK} strokeWidth="1.7" />
              <path d="M 38 66 Q 74 44 106 58 T 142 36" fill="none" stroke={INK_SOFT} strokeWidth="1.6" strokeDasharray="3 2" />
              <circle cx="104" cy="54" r="9" fill={v === 'where' ? OCHRE : RED} stroke={INK} strokeWidth="1.6" />
              <circle cx="104" cy="54" r="3" fill={PAPER} />
            </g>
          ) : (
            <g>
              {renderPersonSilhouette(42, 66, 0.92, INDIGO)}
              {v === 'kore' || v === 'here_koko' ? (
                <g>
                  <circle cx="64" cy="66" r="10" fill={RED} stroke={INK} strokeWidth="1.6" />
                  <circle cx="104" cy="66" r="7" fill={WASH} stroke={INK_SOFT} strokeWidth="1.3" />
                  <circle cx="140" cy="66" r="7" fill={WASH} stroke={INK_SOFT} strokeWidth="1.3" />
                </g>
              ) : v === 'sore' || v === 'soko' ? (
                <g>
                  <circle cx="64" cy="66" r="7" fill={WASH} stroke={INK_SOFT} strokeWidth="1.3" />
                  <circle cx="104" cy="66" r="10" fill={RED} stroke={INK} strokeWidth="1.6" />
                  <circle cx="140" cy="66" r="7" fill={WASH} stroke={INK_SOFT} strokeWidth="1.3" />
                </g>
              ) : (
                <g>
                  <circle cx="64" cy="66" r="7" fill={WASH} stroke={INK_SOFT} strokeWidth="1.3" />
                  <circle cx="104" cy="66" r="7" fill={WASH} stroke={INK_SOFT} strokeWidth="1.3" />
                  <circle cx="140" cy="66" r="10" fill={RED} stroke={INK} strokeWidth="1.6" />
                </g>
              )}
            </g>
          )}
        </g>
      );

    case 'count_stones': {
      const n = Number(v);
      const count = Number.isFinite(n) && n >= 1 && n <= 5 ? n : v === 'many' ? 8 : v === 'few' ? 1 : 3;
      const coords: [number, number][] =
        count === 1
          ? [[90, 58]]
          : count === 2
            ? [[68, 58], [112, 58]]
            : count === 3
              ? [[54, 62], [90, 50], [126, 62]]
              : count === 4
                ? [[66, 44], [114, 44], [66, 74], [114, 74]]
                : count === 5
                  ? [[54, 44], [90, 44], [126, 44], [72, 74], [108, 74]]
                  : [[46, 42], [74, 38], [104, 42], [134, 40], [56, 72], [86, 68], [116, 72], [136, 68]];
      return (
        <g>
          {renderHalo()}
          {v === 'few' ? (
            <circle cx="90" cy="58" r="26" fill="none" stroke={INK_SOFT} strokeWidth="1.4" strokeDasharray="3 3" />
          ) : null}
          {coords.map(([cx, cy], idx) => (
            <ellipse
              key={idx}
              cx={cx}
              cy={cy}
              rx={count >= 8 ? 9 : 13}
              ry={count >= 8 ? 7.5 : 11}
              fill={idx % 2 === 0 ? RED : OCHRE}
              fillOpacity="0.82"
              stroke={INK}
              strokeWidth="1.6"
            />
          ))}
          {v === 'more' ? renderBrushArrow(126, 46, 146, 30, RED) : null}
        </g>
      );
    }

    case 'eat_bowl':
      return (
        <g>
          {renderHalo()}
          <path d="M 52 54 Q 90 100 128 54 Z" fill={INDIGO} fillOpacity="0.82" stroke={INK} strokeWidth="2" />
          <path d="M 54 54 Q 90 26 126 54 Z" fill={PAPER} stroke={INK} strokeWidth="1.7" />
          <rect x="76" y="79" width="28" height="6" fill={INK} />
          <line x1="78" y1="32" x2="142" y2="18" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          <line x1="82" y1="37" x2="146" y2="27" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M 74 26 Q 70 16 76 10 M 96 24 Q 100 14 94 9" fill="none" stroke={INK_SOFT} strokeWidth="1.3" strokeLinecap="round" />
        </g>
      );

    case 'smile_sakura':
      return (
        <g>
          {renderHalo()}
          <circle cx="90" cy="58" r="30" fill={PAPER} stroke={INK} strokeWidth="2" />
          {v === 'bad' ? (
            <>
              <path d="M 72 48 L 82 54 M 108 48 L 98 54" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
              <path d="M 76 72 Q 90 61 104 72" fill="none" stroke={RED} strokeWidth="2.4" strokeLinecap="round" />
            </>
          ) : (
            <>
              <path d="M 72 52 Q 78 44 84 52 M 96 52 Q 102 44 108 52" fill="none" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
              <path
                d={v === 'laugh' || v === 'happy' ? 'M 74 63 Q 90 79 106 63 Z' : 'M 76 64 Q 90 74 104 64'}
                fill={v === 'laugh' || v === 'happy' ? RED : 'none'}
                fillOpacity="0.72"
                stroke={RED}
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </>
          )}
          {(v === 'happy' || v === 'great' || v === 'love') ? (
            <>
              <circle cx="48" cy="36" r="5" fill={SAKURA} stroke={INK} strokeWidth="1.2" />
              <circle cx="132" cy="36" r="5" fill={SAKURA} stroke={INK} strokeWidth="1.2" />
              <circle cx="136" cy="74" r="4" fill={OCHRE} />
            </>
          ) : null}
        </g>
      );

    case 'speech_scroll':
      return (
        <g>
          {renderHalo()}
          <path
            d="M 44 26 H 136 Q 144 26 144 34 V 70 Q 144 78 136 78 H 84 L 68 92 L 72 78 H 44 Q 36 78 36 70 V 34 Q 36 26 44 26 Z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          {v === 'sound' || v === 'voice' || v === 'call' ? (
            <g>
              <circle cx="72" cy="52" r="6" fill={RED} />
              <path d="M 86 40 Q 98 52 86 64 M 98 33 Q 116 52 98 71 M 110 29 Q 130 52 110 75" fill="none" stroke={INDIGO} strokeWidth="2.1" strokeLinecap="round" />
            </g>
          ) : v === 'question' || v === 'what_nan' || v === 'why' || v === 'how' ? (
            <g>
              <path
                d="M 78 44 C 78 30, 102 30, 102 44 C 102 52, 90 52, 90 61"
                fill="none"
                stroke={RED}
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <circle cx="90" cy="68" r="2.8" fill={RED} />
            </g>
          ) : (
            <g>
              <path d="M 54 44 C 66 39, 86 49, 104 42 C 114 39, 122 44, 126 42" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
              <path d="M 54 58 C 72 62, 94 54, 120 59" fill="none" stroke={RED} strokeWidth="2.1" strokeLinecap="round" />
            </g>
          )}
        </g>
      );

    case 'ear_listen':
      return (
        <g>
          {renderHalo()}
          <path
            d="M 68 32 C 92 22, 104 42, 92 58 C 86 66, 86 78, 76 80 C 66 82, 60 72, 64 62"
            fill={PAPER}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path d="M 74 42 C 84 40, 86 52, 76 58" fill="none" stroke={INK_SOFT} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M 106 38 Q 118 54 106 70 M 118 30 Q 134 54 118 78" fill="none" stroke={RED} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );

    case 'tea_remedy':
      return (
        <g>
          {renderHalo()}
          <path d="M 54 56 Q 90 96 126 56 Z" fill={WASH_DEEP} stroke={INK} strokeWidth="2" />
          <ellipse cx="90" cy="56" rx="36" ry="7" fill={MATCHA} fillOpacity="0.72" stroke={INK} strokeWidth="1.6" />
          <path d="M 74 44 C 72 34, 78 28, 74 20 M 90 42 C 88 32, 94 26, 90 16 M 106 44 C 104 34, 110 28, 106 20" fill="none" stroke={RED} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );

    case 'hand_take':
      return (
        <g>
          {renderHalo()}
          <path d="M 38 72 Q 66 56 96 66 L 122 60 Q 128 60 126 67 L 94 82 Q 62 84 38 82 Z" fill={PAPER} stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="98" cy="48" r="13" fill={v === 'use' ? INDIGO : RED} fillOpacity="0.78" stroke={INK} strokeWidth="1.7" />
          {v === 'bring' ? renderBrushArrow(134, 48, 114, 48, RED) : null}
          {v === 'take_away' ? renderBrushArrow(114, 48, 142, 48, RED) : null}
          {v === 'put' ? renderBrushArrow(98, 22, 98, 34, RED) : null}
          {v === 'receive' ? renderBrushArrow(98, 22, 98, 34, MATCHA) : null}
        </g>
      );

    case 'camera_frame':
      return (
        <g>
          {renderHalo()}
          <rect x="44" y="34" width="92" height="54" rx="4" fill={WASH_DEEP} stroke={INK} strokeWidth="2" />
          <rect x="68" y="26" width="28" height="8" fill={INK} />
          <circle cx="90" cy="61" r="19" fill={PAPER} stroke={INK} strokeWidth="2" />
          <circle cx="90" cy="61" r="11" fill={INDIGO} fillOpacity="0.82" stroke={INK} strokeWidth="1.5" />
          <circle cx="86" cy="57" r="3" fill={PAPER} />
          <circle cx="122" cy="44" r="3.5" fill={RED} />
        </g>
      );

    case 'basket_harvest':
      return (
        <g>
          {renderHalo()}
          <path d="M 52 54 L 62 86 H 118 L 128 54 Z" fill={WASH_DEEP} stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M 56 64 H 124 M 60 75 H 120 M 76 54 L 78 86 M 104 54 L 102 86" stroke={INK_SOFT} strokeWidth="1.2" />
          <circle cx="74" cy="46" r="8" fill={SAKURA} stroke={INK} strokeWidth="1.4" />
          <circle cx="92" cy="42" r="9" fill={MATCHA} stroke={INK} strokeWidth="1.4" />
          <circle cx="108" cy="47" r="8" fill={RED} fillOpacity="0.8" stroke={INK} strokeWidth="1.4" />
        </g>
      );

    case 'coat_hook':
      return (
        <g>
          {renderHalo()}
          <line x1="38" y1="26" x2="142" y2="26" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M 90 26 V 34 C 90 39, 96 39, 96 34" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <path d="M 56 44 L 90 34 L 124 44 L 130 62 L 116 64 L 112 52 V 92 H 68 V 52 L 64 64 L 50 62 Z" fill={INDIGO} fillOpacity="0.8" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
        </g>
      );

    case 'wooden_dice':
      return (
        <g>
          {renderHalo()}
          <rect x="44" y="40" width="38" height="38" rx="4" fill={PAPER} stroke={INK} strokeWidth="1.9" />
          <circle cx="63" cy="59" r="5.5" fill={RED} />
          <rect x="96" y="34" width="38" height="38" rx="4" fill={WASH} stroke={INK} strokeWidth="1.9" />
          <circle cx="107" cy="45" r="3.4" fill={INK} />
          <circle cx="123" cy="45" r="3.4" fill={INK} />
          <circle cx="107" cy="61" r="3.4" fill={INK} />
          <circle cx="123" cy="61" r="3.4" fill={INK} />
        </g>
      );

    case 'gift_exchange':
      return (
        <g>
          {renderHalo()}
          {renderPersonSilhouette(44, 64, 0.88, INDIGO)}
          {renderPersonSilhouette(136, 64, 0.88, v === 'yaru' ? MATCHA : RED, {
            short: v === 'yaru',
          })}
          <rect x="78" y="44" width="24" height="20" fill={PAPER} stroke={INK} strokeWidth="1.6" />
          <path d="M 90 44 V 64 M 78 54 H 102" stroke={RED} strokeWidth="2.2" />
          {v === 'kureru' || v === 'kudasaru'
            ? renderBrushArrow(116, 30, 64, 30, RED)
            : renderBrushArrow(64, 30, 116, 30, RED)}
        </g>
      );

    case 'path_walk':
      return (
        <g>
          {renderHalo()}
          <path d="M 30 88 Q 90 66 150 48" fill="none" stroke={WASH_DEEP} strokeWidth="9" strokeLinecap="round" />
          <path d="M 30 88 Q 90 66 150 48" fill="none" stroke={INK_SOFT} strokeWidth="1.5" strokeDasharray="4 3" />
          {v === 'come' || v === 'approach' ? (
            <>
              {renderPersonSilhouette(128, 46, 0.84, INDIGO)}
              {renderBrushArrow(108, 48, 56, 64, RED)}
            </>
          ) : (
            <>
              {renderPersonSilhouette(48, 66, 0.9, RED)}
              {renderBrushArrow(70, 56, 128, 40, RED)}
              {v === 'visible' || v === 'see' || v === 'show' ? (
                <circle cx="144" cy="36" r="10" fill={OCHRE} fillOpacity="0.7" stroke={INK} strokeWidth="1.6" />
              ) : null}
            </>
          )}
        </g>
      );

    case 'time_scene':
      return (
        <g>
          {renderHalo()}
          {v === 'early' || v === 'sun' || v === 'today' ? (
            <g>
              <line x1="28" y1="78" x2="152" y2="78" stroke={INK} strokeWidth="2" strokeLinecap="round" />
              <path d="M 52 78 A 38 38 0 0 1 128 78 Z" fill={RED} fillOpacity="0.74" stroke={INK} strokeWidth="1.8" />
              <path d="M 90 22 V 32 M 46 38 L 54 45 M 134 38 L 126 45" stroke={OCHRE} strokeWidth="2.4" strokeLinecap="round" />
            </g>
          ) : v === 'wait' || v === 'yet' || v === 'soon' ? (
            <g>
              <path d="M 66 24 H 114 L 94 58 L 114 92 H 66 L 86 58 Z" fill={PAPER} stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
              <path d="M 76 86 H 104 L 90 66 Z" fill={OCHRE} fillOpacity="0.82" />
            </g>
          ) : (
            <g>
              <circle cx="90" cy="58" r="32" fill={PAPER} stroke={INK} strokeWidth="2" />
              <line x1="90" y1="58" x2="90" y2="36" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
              <line x1="90" y1="58" x2="110" y2="62" stroke={RED} strokeWidth="2.1" strokeLinecap="round" />
              <circle cx="90" cy="58" r="3" fill={INK} />
              {(v === 'now' || v === 'after' || v === 'already') ? (
                <circle cx="90" cy="58" r="38" fill="none" stroke={RED} strokeWidth="1.4" strokeDasharray="4 3" />
              ) : null}
            </g>
          )}
        </g>
      );

    case 'swift_wind':
      return (
        <g>
          {renderHalo()}
          <path d="M 32 40 H 108 Q 116 40 116 32 Q 116 25 108 25" fill="none" stroke={INDIGO} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M 24 58 H 132" fill="none" stroke={RED} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M 122 50 L 136 58 L 122 66" fill="none" stroke={RED} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 40 76 H 116 Q 124 76 124 84" fill="none" stroke={INDIGO} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );

    case 'existence_pedestal':
      return (
        <g>
          {renderHalo()}
          <rect x="44" y="72" width="92" height="12" rx="2" fill={WASH_DEEP} stroke={INK} strokeWidth="1.8" />
          {v === 'nai' ? (
            <circle cx="90" cy="50" r="18" fill="none" stroke={RED} strokeWidth="1.7" strokeDasharray="4 3" />
          ) : v === 'iru' ? (
            <g transform="translate(90, 52)">
              {/* Gatito en tinta sentado sobre el pedestal */}
              <ellipse cx="0" cy="10" rx="14" ry="12" fill={PAPER} stroke={INK} strokeWidth="1.8" />
              <circle cx="0" cy="-6" r="10" fill={PAPER} stroke={INK} strokeWidth="1.8" />
              <path d="M -8 -12 L -10 -22 L -2 -16 M 8 -12 L 10 -22 L 2 -16" fill={PAPER} stroke={INK} strokeWidth="1.7" strokeLinejoin="round" />
              <path d="M 13 14 Q 24 8 20 -2" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
            </g>
          ) : (
            <g>
              <rect x="70" y="38" width="40" height="32" rx="2" fill={INDIGO} fillOpacity="0.78" stroke={INK} strokeWidth="1.8" />
              <path d="M 76 48 H 104" stroke={PAPER} strokeWidth="2" />
            </g>
          )}
        </g>
      );

    case 'think_cloud':
      return (
        <g>
          {renderHalo()}
          <path
            d="M 54 66 Q 38 66 40 50 Q 42 36 58 36 Q 66 22 86 24 Q 106 20 116 34 Q 134 34 136 50 Q 138 66 120 66 Z"
            fill={PAPER}
            stroke={INK}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <circle cx="64" cy="78" r="5" fill={PAPER} stroke={INK} strokeWidth="1.5" />
          <circle cx="52" cy="88" r="3" fill={PAPER} stroke={INK} strokeWidth="1.4" />
          {v === 'understand' || v === 'notice' || v === 'know' || v === 'known' ? (
            <circle cx="90" cy="46" r="9" fill={OCHRE} stroke={RED} strokeWidth="1.8" />
          ) : v === 'if_branch' ? (
            <path d="M 74 52 H 86 L 104 38 M 86 52 L 104 60" fill="none" stroke={RED} strokeWidth="2.2" strokeLinecap="round" />
          ) : (
            <path d="M 72 48 H 108" stroke={INDIGO} strokeWidth="2.2" strokeDasharray="4 4" strokeLinecap="round" />
          )}
        </g>
      );

    case 'stamp_mark':
      return (
        <g>
          {renderHalo()}
          <rect
            x="60"
            y="28"
            width="60"
            height="60"
            rx="4"
            fill={PAPER}
            stroke={v === 'wrong' || v === 'forbidden' ? RED : INK}
            strokeWidth="2.2"
          />
          {v === 'wrong' || v === 'forbidden' ? (
            <path d="M 74 42 L 106 74 M 106 42 L 74 74" stroke={RED} strokeWidth="3.6" strokeLinecap="round" />
          ) : v === 'different' || v === 'separate' ? (
            <g>
              <line x1="72" y1="50" x2="108" y2="50" stroke={INK} strokeWidth="2.8" strokeLinecap="round" />
              <line x1="72" y1="66" x2="108" y2="66" stroke={INK} strokeWidth="2.8" strokeLinecap="round" />
              <line x1="82" y1="74" x2="98" y2="42" stroke={RED} strokeWidth="2.6" strokeLinecap="round" />
            </g>
          ) : v === 'same' || v === 'same_as' || v === 'unchanged' ? (
            <g>
              <line x1="72" y1="50" x2="108" y2="50" stroke={RED} strokeWidth="3.2" strokeLinecap="round" />
              <line x1="72" y1="66" x2="108" y2="66" stroke={RED} strokeWidth="3.2" strokeLinecap="round" />
            </g>
          ) : (
            <circle cx="90" cy="58" r="16" fill="none" stroke={RED} strokeWidth="3.2" />
          )}
        </g>
      );

    case 'scale_compare':
      return (
        <g>
          {renderHalo()}
          <line x1="40" y1="84" x2="140" y2="84" stroke={INK} strokeWidth="1.8" />
          <rect x="48" y="64" width="24" height="20" fill={WASH_DEEP} stroke={INK} strokeWidth="1.6" />
          <rect
            x="92"
            y={v === 'not_much' ? 72 : 30}
            width="38"
            height={v === 'not_much' ? 12 : 54}
            fill={RED}
            fillOpacity="0.78"
            stroke={INK}
            strokeWidth="1.8"
          />
          {v === 'plus' || v === 'more_than' ? renderBrushArrow(142, 66, 142, 32, RED) : null}
        </g>
      );

    case 'desk_work':
    default:
      return (
        <g>
          {renderHalo()}
          <rect x="40" y="28" width="66" height="62" fill={PAPER} stroke={INK} strokeWidth="1.8" />
          <path d="M 52 42 H 94 M 52 54 H 90 M 52 66 H 84" stroke={INK_SOFT} strokeWidth="2" strokeLinecap="round" />
          <rect x="78" y="70" width="16" height="12" fill="none" stroke={RED} strokeWidth="1.6" />
          <line x1="126" y1="24" x2="110" y2="76" stroke={INK} strokeWidth="3" strokeLinecap="round" />
          <circle cx="109" cy="79" r="3" fill={RED} />
        </g>
      );
  }
}

export const KotobakoMiniScene: React.FC<KotobakoMiniSceneProps> = ({
  word,
  compact = false,
}) => {
  return (
    <svg
      className={compact ? 'kotobako-scene-svg is-compact' : 'kotobako-scene-svg'}
      viewBox="0 0 180 116"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Escena tradicional de ${word.meaningEs}`}
    >
      {renderSceneArtwork(word)}
    </svg>
  );
};
