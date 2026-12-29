import type { AppOptions } from '../types/app';
import { DEFAULT_OPTIONS } from './storage';

/**
 * SUMIKOTO — Motor de audio original (Web Audio API)
 * Banda sonora: "Sumi no Ame" (墨の雨 — Lluvia de tinta)
 * Tonalidad: Re menor / pentatónica Yo-Dórica (D, E, F, G, A, Bb, C)
 * Compás: 4/4 sereno a 66 BPM (16 compases ≈ 58 s en bucle continuo)
 * Instrumentos sintetizados: Koto (箏), Shakuhachi (尺八), Shō (笙), Fūrin (風鈴) y Shishi-odoshi (鹿威し).
 * Efectos de sonido orgánicos: bambú, hanko de madera, tiza/papel kozo, mokugyo y koto pentatónico.
 */

const NOTE_FREQ: Record<string, number> = {
  D2: 73.42,
  E2: 82.41,
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  Bb2: 116.54,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  Bb3: 233.08,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  Bb4: 466.16,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  Bb5: 932.33,
  C6: 1046.5,
  D6: 1174.66,
  E6: 1318.51,
};

interface SumiBar {
  pad?: string[]; // Shō breathing chord (sostenido todo el compás)
  koto: (string | null)[]; // 8 corcheas por compás (4/4)
  flute?: (string | null)[]; // Shakuhachi expresivo en Secciones B y Coda
  fluteDur?: number; // duración en corcheas de la nota de shakuhachi
  furin?: string; // Campanilla de vidrio fūrin ocasional
  furinStep?: number; // paso (0..7)
  bambooKnock?: boolean; // Shishi-odoshi muy sutil al inicio de sección
}

// 16 compases en 4/4 a 66 BPM (stepDur ≈ 0.4545 s -> bucle ≈ 58.2 s)
const SUMI_NO_AME_BARS: SumiBar[] = [
  // === INTRO (Compases 1-4): Arpegios de Koto sobre respiración de Shō ===
  // 1: Dm9
  {
    pad: ['D3', 'A3', 'E4'],
    koto: ['D4', null, 'A4', 'E5', null, 'F4', 'A4', null],
  },
  // 2: BbMaj7
  {
    pad: ['Bb2', 'F3', 'A3'],
    koto: ['Bb3', null, 'F4', 'A4', null, 'D5', 'C5', null],
  },
  // 3: C6/9
  {
    pad: ['C3', 'G3', 'D4'],
    koto: ['C4', null, 'G4', 'A4', null, 'D5', null, 'E5'],
  },
  // 4: Am7 + Fūrin
  {
    pad: ['A2', 'E3', 'G3'],
    koto: ['A3', null, 'E4', 'G4', 'C5', null, null, null],
    furin: 'A5',
    furinStep: 6,
  },

  // === TEMA A (Compases 5-8): Melodía lírica de Koto ===
  // 5: Dm9 + Shishi-odoshi
  {
    pad: ['D3', 'A3', 'E4'],
    koto: ['D4', 'A4', 'F5', null, 'E5', 'D5', 'A4', null],
    bambooKnock: true,
  },
  // 6: Fmaj7
  {
    pad: ['F2', 'C3', 'A3'],
    koto: ['F3', 'C4', 'A4', null, 'G4', 'A4', 'C5', null],
  },
  // 7: Gm7
  {
    pad: ['G2', 'D3', 'Bb3'],
    koto: ['G3', 'D4', 'Bb4', 'A4', null, 'G4', 'F4', null],
  },
  // 8: A7sus4 + Fūrin
  {
    pad: ['A2', 'E3', 'D4'],
    koto: ['A3', 'E4', 'A4', null, 'G4', null, 'E4', null],
    furin: 'E6',
    furinStep: 5,
  },

  // === TEMA B (Compases 9-12): Entra el Shakuhachi sobre acompañamiento de Koto ===
  // 9: BbMaj7 + Shishi-odoshi
  {
    pad: ['Bb2', 'F3', 'A3'],
    koto: ['Bb3', null, 'F4', null, 'A4', null, 'D5', null],
    flute: ['F5', null, null, null, 'G5', null, 'A5', null],
    fluteDur: 3.8,
    bambooKnock: true,
  },
  // 10: C6
  {
    pad: ['C3', 'G3', 'A3'],
    koto: ['C4', null, 'G4', null, 'E4', null, 'A4', null],
    flute: ['G5', null, null, null, 'E5', null, null, null],
    fluteDur: 4.0,
  },
  // 11: Dm9
  {
    pad: ['D3', 'A3', 'E4'],
    koto: ['D4', null, 'A4', 'E4', 'F4', null, 'A4', null],
    flute: ['D5', null, 'E5', null, 'F5', null, 'E5', null],
    fluteDur: 3.2,
  },
  // 12: Am7 + Fūrin
  {
    pad: ['A2', 'E3', 'G3'],
    koto: ['A3', null, 'E4', null, 'C5', null, 'G4', null],
    flute: ['C5', null, null, null, null, null, null, null],
    fluteDur: 5.5,
    furin: 'D6',
    furinStep: 5,
  },

  // === CODA (Compases 13-16): Diálogo sereno hasta reposo en Re ===
  // 13: Gm7 + Shishi-odoshi
  {
    pad: ['G2', 'D3', 'Bb3'],
    koto: ['G3', null, 'D4', 'F4', 'Bb4', null, 'A4', null],
    flute: ['D5', null, null, null, 'C5', null, 'Bb4', null],
    fluteDur: 3.6,
    bambooKnock: true,
  },
  // 14: C9sus4
  {
    pad: ['C3', 'G3', 'D4'],
    koto: ['C4', null, 'G4', 'A4', null, 'D5', 'C5', null],
    flute: ['A4', null, null, null, 'G4', null, null, null],
    fluteDur: 4.2,
  },
  // 15: Dm9
  {
    pad: ['D3', 'A3', 'E4'],
    koto: ['D4', null, 'A4', null, 'F4', null, 'E4', null],
    flute: ['A4', null, null, null, 'E5', null, 'D5', null],
    fluteDur: 3.8,
  },
  // 16: Reposo abierto en D5 + Fūrin de cierre
  {
    pad: ['D3', 'A3', 'D4'],
    koto: ['D4', null, 'A4', null, 'D5', null, null, null],
    flute: ['D5', null, null, null, null, null, null, null],
    fluteDur: 6.2,
    furin: 'A5',
    furinStep: 6,
  },
];

export type TtsLang = 'ja' | 'es';

const JA_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9faf]/g;
const LATIN_CHAR_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g;

export function detectTtsLang(text: string, fallback: TtsLang = 'ja'): TtsLang {
  const jaCount = (text.match(JA_CHAR_RE) || []).length;
  const latCount = (text.match(LATIN_CHAR_RE) || []).length;
  if (jaCount === 0 && latCount === 0) return fallback;
  if (jaCount > 0 && latCount === 0) return 'ja';
  if (latCount > 0 && jaCount === 0) return 'es';
  return jaCount >= latCount ? 'ja' : 'es';
}

export function splitLongChunk(text: string, maxLen = 160): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const parts: string[] = [];
  const sentences = clean.split(/(?<=[。！？!?.\n])/);
  let buf = '';
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    const sep = buf && !/[。！？!?]$/.test(buf) ? ' ' : '';
    if ((buf + sep + piece).length <= maxLen) {
      buf += sep + piece;
    } else {
      if (buf) parts.push(buf);
      if (piece.length <= maxLen) {
        buf = piece;
      } else {
        for (let i = 0; i < piece.length; i += maxLen) {
          parts.push(piece.slice(i, i + maxLen).trim());
        }
        buf = '';
      }
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

export function splitBilingualSegments(
  text: string,
  defaultLang: TtsLang = 'ja',
): { text: string; lang: TtsLang }[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const jaMatches = (clean.match(JA_CHAR_RE) || []).length;
  const latMatches = (clean.match(LATIN_CHAR_RE) || []).length;

  // Si es monolingüe, solo dividir por longitud
  if (jaMatches === 0 || latMatches === 0) {
    const lang: TtsLang = jaMatches > 0 ? 'ja' : latMatches > 0 ? 'es' : defaultLang;
    return splitLongChunk(clean).map((t) => ({ text: t, lang }));
  }

  // Separar bloques de japonés vs español manteniendo signos ligados
  const tokens = clean.split(/([\u3040-\u30ff\u4e00-\u9faf\u3000-\u303f\uff01-\uff60ー々〆ヶ]+)/);
  const rawSegments: { text: string; lang: TtsLang }[] = [];
  for (const tok of tokens) {
    const t = tok.trim();
    if (!t) continue;
    const hasJa = /[\u3040-\u30ff\u4e00-\u9faf]/.test(t);
    const hasLat = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(t);
    if (!hasJa && !hasLat) {
      if (rawSegments.length > 0) {
        rawSegments[rawSegments.length - 1].text += t;
      }
      continue;
    }
    const segLang: TtsLang = hasJa ? 'ja' : 'es';
    if (rawSegments.length > 0 && rawSegments[rawSegments.length - 1].lang === segLang) {
      rawSegments[rawSegments.length - 1].text +=
        segLang === 'es' ? ` ${t}` : t;
    } else {
      rawSegments.push({ text: t, lang: segLang });
    }
  }

  const out: { text: string; lang: TtsLang }[] = [];
  for (const seg of rawSegments) {
    for (const piece of splitLongChunk(seg.text)) {
      if (piece) out.push({ text: piece, lang: seg.lang });
    }
  }
  return out;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private options: AppOptions = DEFAULT_OPTIONS;

  private bgmBus: GainNode | null = null;
  private bgmInput: GainNode | null = null;
  private bgmRunning = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private nextNoteTime = 0;
  private callDucking = false;

  private noiseBuffer: AudioBuffer | null = null;
  private customVoiceAudio: HTMLAudioElement | null = null;
  private activeAudioFinish: (() => void) | null = null;
  private ttsUrlCache = new Map<string, string>();
  private voiceSeq = 0;
  private warnedNoJaVoice = false;

  public setOptions(options: AppOptions) {
    this.options = options;
    if (this.bgmBus && this.ctx) {
      this.bgmBus.gain.setTargetAtTime(this.getMusicGain(), this.ctx.currentTime, 0.09);
    }
  }

  public setCallDucking(active: boolean) {
    this.callDucking = active;
    if (this.bgmBus && this.ctx) {
      this.bgmBus.gain.setTargetAtTime(this.getMusicGain(), this.ctx.currentTime, 0.05);
    }
  }

  private getGain(): number {
    if (this.options.muted) return 0;
    return Math.max(0, Math.min(1, this.options.sfxVolume));
  }

  private getMusicGain(): number {
    if (this.options.muted || this.callDucking) return 0;
    return Math.max(0, Math.min(1, this.options.musicVolume * 0.52));
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private createWashitsuReverb(ctx: AudioContext, seconds = 2.6, decay = 2.6): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i += 1) {
        const env = Math.pow(1 - i / length, decay);
        const white = (Math.random() * 2 - 1) * env;
        // Reverberación cálida de madera japonesa (washitsu)
        lp = lp * 0.78 + white * 0.22;
        data[i] = lp;
      }
    }
    return impulse;
  }

  private ensureBgmBus(ctx: AudioContext): GainNode {
    if (this.bgmBus && this.bgmInput) return this.bgmInput;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.getMusicGain();

    const masterLp = ctx.createBiquadFilter();
    masterLp.type = 'lowpass';
    masterLp.frequency.value = 5200;
    masterLp.Q.value = 0.5;

    const inputNode = ctx.createGain();
    inputNode.gain.value = 1.0;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.70;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createWashitsuReverb(ctx, 2.6, 2.6);

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.42;

    inputNode.connect(dryGain);
    dryGain.connect(masterLp);

    inputNode.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(masterLp);

    masterLp.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.bgmBus = masterGain;
    this.bgmInput = inputNode;
    return inputNode;
  }

  // Koto (箏): ataque sutil de plectro de marfil/seda + asentamiento de afinación + caída cálida
  private scheduleKoto(
    ctx: AudioContext,
    freq: number,
    when: number,
    duration: number,
    peakVol: number,
    dest?: AudioNode,
  ) {
    const target = dest ?? this.bgmInput;
    if (!target) return;

    const safeFreq = Math.max(40, freq);

    // Transiente breve de cuerda pulsada
    const pluck = ctx.createBufferSource();
    pluck.buffer = this.getNoiseBuffer(ctx);
    const pluckHp = ctx.createBiquadFilter();
    pluckHp.type = 'bandpass';
    pluckHp.frequency.value = Math.min(3600, safeFreq * 3.4);
    pluckHp.Q.value = 1.8;
    const pluckGain = ctx.createGain();
    pluckGain.gain.setValueAtTime(0.0001, when);
    pluckGain.gain.linearRampToValueAtTime(peakVol * 0.28, when + 0.002);
    pluckGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.016);

    pluck.connect(pluckHp);
    pluckHp.connect(pluckGain);
    pluckGain.connect(target);
    pluck.start(when);
    pluck.stop(when + 0.025);

    // Cuerpo de cuerda (fundamental triangular + segundo armónico levemente desafinado)
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(safeFreq * 1.004, when);
    osc1.frequency.exponentialRampToValueAtTime(safeFreq, when + 0.036);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(safeFreq * 2.003, when);
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.16;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(3800, safeFreq * 5), when);
    filter.frequency.exponentialRampToValueAtTime(Math.max(500, safeFreq * 1.6), when + duration * 0.72);
    filter.Q.value = 0.8;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peakVol, when + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc1.connect(filter);
    osc2.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(amp);
    amp.connect(target);

    osc1.start(when);
    osc2.start(when);
    osc1.stop(when + duration + 0.04);
    osc2.stop(when + duration + 0.04);
  }

  // Shakuhachi (尺八): flauta de bambú con ataque suave ascendente, aire respirado y vibrato lento
  private scheduleShakuhachi(
    ctx: AudioContext,
    freq: number,
    when: number,
    duration: number,
    peakVol: number,
  ) {
    if (!this.bgmInput) return;
    const safeFreq = Math.max(80, freq);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(safeFreq * 0.988, when);
    osc.frequency.exponentialRampToValueAtTime(safeFreq, when + 0.12);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(safeFreq * 3 * 0.988, when);
    osc3.frequency.exponentialRampToValueAtTime(safeFreq * 3, when + 0.12);
    const harm3Gain = ctx.createGain();
    harm3Gain.gain.value = 0.065;

    // Vibrato sutil que entra tras 0.25 s
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(4.2, when);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0.0001, when);
    lfoGain.gain.linearRampToValueAtTime(safeFreq * 0.0065, when + 0.34);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    // Capa de aire suave (soplo de bambú)
    const air = ctx.createBufferSource();
    air.buffer = this.getNoiseBuffer(ctx);
    air.loop = true;
    const airBp = ctx.createBiquadFilter();
    airBp.type = 'bandpass';
    airBp.frequency.value = Math.min(2600, safeFreq);
    airBp.Q.value = 9.5;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.1;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2400;

    const amp = ctx.createGain();
    const atk = Math.min(0.22, duration * 0.28);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peakVol, when + atk);
    amp.gain.setValueAtTime(peakVol * 0.85, when + duration * 0.62);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc.connect(filter);
    osc3.connect(harm3Gain);
    harm3Gain.connect(filter);
    air.connect(airBp);
    airBp.connect(airGain);
    airGain.connect(filter);
    filter.connect(amp);
    amp.connect(this.bgmInput);

    osc.start(when);
    osc3.start(when);
    lfo.start(when);
    air.start(when);

    const stopAt = when + duration + 0.05;
    osc.stop(stopAt);
    osc3.stop(stopAt);
    lfo.stop(stopAt);
    air.stop(stopAt);
  }

  // Shō (笙): acorde armónico respirado muy suave
  private scheduleShoPad(
    ctx: AudioContext,
    notes: string[],
    when: number,
    duration: number,
    peakVol: number,
  ) {
    if (!this.bgmInput) return;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 880;
    lp.Q.value = 0.4;

    const amp = ctx.createGain();
    const attack = Math.min(0.85, duration * 0.28);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peakVol, when + attack);
    amp.gain.setValueAtTime(peakVol * 0.88, when + Math.max(attack + 0.05, duration - 1.4));
    amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    lp.connect(amp);
    amp.connect(this.bgmInput);

    notes.forEach((n, idx) => {
      const f = NOTE_FREQ[n];
      if (!f) return;
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      const detuneRatio = idx % 2 === 0 ? 1.0009 : 0.9991;
      osc.frequency.setValueAtTime(f * detuneRatio, when);

      const nGain = ctx.createGain();
      nGain.gain.value = 1 / Math.max(1, notes.length);
      osc.connect(nGain);
      nGain.connect(lp);

      osc.start(when);
      osc.stop(when + duration + 0.06);
    });
  }

  // Fūrin (風鈴): campanilla de vidrio japonesa con armónicos inarmónicos suaves
  private scheduleFurin(
    ctx: AudioContext,
    freq: number,
    when: number,
    peakVol: number,
    dest?: AudioNode,
  ) {
    const target = dest ?? this.bgmInput;
    if (!target) return;
    const safeFreq = Math.max(200, freq);

    const partials: [number, number, number][] = [
      [1.0, 1.0, 2.2],
      [2.76, 0.26, 1.25],
      [5.4, 0.09, 0.55],
    ];

    for (const [ratio, gainMul, dur] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(safeFreq * ratio, when);

      const amp = ctx.createGain();
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(peakVol * gainMul, when + 0.006);
      amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

      osc.connect(amp);
      amp.connect(target);
      osc.start(when);
      osc.stop(when + dur + 0.04);
    }
  }

  // Shishi-odoshi (鹿威し): leve golpe hueco de bambú en inicios de sección
  private scheduleShishiOdoshi(ctx: AudioContext, when: number, peakVol = 0.028) {
    if (!this.bgmInput) return;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, when);
    osc.frequency.exponentialRampToValueAtTime(430, when + 0.055);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peakVol, when + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.14);
    osc.connect(amp);
    amp.connect(this.bgmInput);
    osc.start(when);
    osc.stop(when + 0.16);

    const click = ctx.createBufferSource();
    click.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 4.2;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, when);
    cGain.gain.linearRampToValueAtTime(peakVol * 0.65, when + 0.002);
    cGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.028);
    click.connect(bp);
    bp.connect(cGain);
    cGain.connect(this.bgmInput);
    click.start(when);
    click.stop(when + 0.04);
  }

  public startBgm() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.ensureBgmBus(ctx);
    if (this.bgmBus) {
      this.bgmBus.gain.setTargetAtTime(this.getMusicGain(), ctx.currentTime, 0.1);
    }

    if (this.bgmRunning) return;
    this.bgmRunning = true;

    // 4/4 a 66 BPM -> 1 corchea cada ~0.4545 s (8 por compás)
    const stepDur = 60 / 66 / 2;
    const totalSteps = SUMI_NO_AME_BARS.length * 8;
    this.nextNoteTime = ctx.currentTime + 0.08;

    const tickScheduler = () => {
      if (!this.bgmRunning || !this.ctx) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }

      while (this.nextNoteTime < this.ctx.currentTime + 0.3) {
        const barIdx = Math.floor(this.bgmStep / 8) % SUMI_NO_AME_BARS.length;
        const subStep = this.bgmStep % 8;
        const bar = SUMI_NO_AME_BARS[barIdx];

        if (subStep === 0 && bar.pad) {
          this.scheduleShoPad(
            this.ctx,
            bar.pad,
            this.nextNoteTime,
            stepDur * 8.4,
            0.055,
          );
        }

        if (subStep === 0 && bar.bambooKnock) {
          this.scheduleShishiOdoshi(this.ctx, this.nextNoteTime + 0.01, 0.028);
        }

        const kNote = bar.koto[subStep];
        if (kNote && NOTE_FREQ[kNote]) {
          const isDownbeat = subStep === 0;
          this.scheduleKoto(
            this.ctx,
            NOTE_FREQ[kNote],
            this.nextNoteTime + (isDownbeat ? 0 : 0.008),
            stepDur * (isDownbeat ? 4.4 : 2.9),
            isDownbeat ? 0.125 : 0.092,
          );
        }

        if (bar.flute) {
          const fNote = bar.flute[subStep];
          if (fNote && NOTE_FREQ[fNote]) {
            this.scheduleShakuhachi(
              this.ctx,
              NOTE_FREQ[fNote],
              this.nextNoteTime,
              stepDur * (bar.fluteDur ?? 3.6),
              0.082,
            );
          }
        }

        if (bar.furin && subStep === (bar.furinStep ?? 6) && NOTE_FREQ[bar.furin]) {
          this.scheduleFurin(this.ctx, NOTE_FREQ[bar.furin], this.nextNoteTime, 0.044);
        }

        this.nextNoteTime += stepDur;
        this.bgmStep = (this.bgmStep + 1) % totalSteps;
      }
    };

    tickScheduler();
    this.bgmTimer = window.setInterval(tickScheduler, 80);
  }

  public stopBgm() {
    this.bgmRunning = false;
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  // Helper breve para chasquidos / susurros de ruido filtrado
  private playFilteredNoise(params: {
    freq: number;
    endFreq?: number;
    q?: number;
    type?: BiquadFilterType;
    duration: number;
    attack?: number;
    volume: number;
    delay?: number;
  }) {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + (params.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = params.type ?? 'bandpass';
    filter.frequency.setValueAtTime(Math.max(40, params.freq), now);
    if (params.endFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, params.endFreq),
        now + params.duration,
      );
    }
    filter.Q.value = params.q ?? 2.2;

    const gain = ctx.createGain();
    const peak = Math.max(0.0002, params.volume * master);
    const atk = Math.min(params.duration * 0.4, params.attack ?? 0.008);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + params.duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + params.duration + 0.02);
  }

  // Toque sutil de bambú hueco al pasar el cursor
  public playHover() {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(630, now + 0.032);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09 * master, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);

    this.playFilteredNoise({
      freq: 1800,
      q: 3.5,
      duration: 0.018,
      attack: 0.002,
      volume: 0.045,
    });
  }

  // Sello suave hanko de madera + doble pellizco de koto (D5 -> A5)
  public playConfirm() {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Golpecito de sello de madera hanko
    const tap = ctx.createOscillator();
    tap.type = 'sine';
    tap.frequency.setValueAtTime(240, now);
    tap.frequency.exponentialRampToValueAtTime(145, now + 0.045);
    const tapGain = ctx.createGain();
    tapGain.gain.setValueAtTime(0.0001, now);
    tapGain.gain.linearRampToValueAtTime(0.11 * master, now + 0.004);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    tap.connect(tapGain);
    tapGain.connect(ctx.destination);
    tap.start(now);
    tap.stop(now + 0.065);

    this.scheduleKoto(ctx, NOTE_FREQ.D5, now, 0.24, 0.14 * master, ctx.destination);
    this.scheduleKoto(ctx, NOTE_FREQ.A5, now + 0.045, 0.30, 0.125 * master, ctx.destination);
  }

  // Madera amortiguada descendente + susurro breve de papel/tiza
  public playCancel() {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(250, now + 0.075);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.12 * master, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);

    this.playFilteredNoise({
      freq: 950,
      endFreq: 520,
      type: 'lowpass',
      q: 1.0,
      duration: 0.055,
      attack: 0.006,
      volume: 0.07,
    });
  }

  // Error respetuoso: golpe grave amortiguado de mokugyo/taiko (cero zumbido sawtooth)
  public playWrong(isFinalFail = false) {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const scheduleThud = (startOffset: number, fStart: number, fEnd: number, dur: number, peak: number) => {
      const t0 = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(fStart, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), t0 + dur);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, t0);
      lp.Q.value = 0.8;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak * master, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.025);

      this.playFilteredNoise({
        freq: 420,
        endFreq: 180,
        type: 'lowpass',
        q: 1.1,
        duration: 0.06,
        attack: 0.004,
        volume: peak * 0.35,
        delay: startOffset,
      });
    };

    scheduleThud(0, 190, 112, 0.14, 0.24);
    if (isFinalFail) {
      scheduleThud(0.115, 140, 82, 0.24, 0.28);
    }
  }

  // Borrado suave de papel/borrador + caída tenue de madera
  public playDelete() {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.playFilteredNoise({
      freq: 650,
      endFreq: 420,
      q: 1.4,
      duration: 0.09,
      attack: 0.012,
      volume: 0.09,
    });

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(230, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.085);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.095 * master, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  // Transformación a kanji: roce breve de tiza/pincel + arpegio koto Yo + destello fūrin
  public playKanjiTransform() {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    this.playFilteredNoise({
      freq: 2200,
      endFreq: 3100,
      q: 2.0,
      duration: 0.026,
      attack: 0.004,
      volume: 0.075,
    });

    this.scheduleKoto(ctx, NOTE_FREQ.D5, now + 0.015, 0.36, 0.15 * master, ctx.destination);
    this.scheduleKoto(ctx, NOTE_FREQ.A5, now + 0.075, 0.44, 0.135 * master, ctx.destination);
    this.scheduleKoto(ctx, NOTE_FREQ.D6, now + 0.14, 0.56, 0.11 * master, ctx.destination);
    this.scheduleFurin(ctx, NOTE_FREQ.D6, now + 0.14, 0.07 * master, ctx.destination);
  }

  // Acierto rápido en Kana: pellizco limpio de koto (A5 -> E6)
  public playKanaCorrect() {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    this.scheduleKoto(ctx, NOTE_FREQ.A5, now, 0.14, 0.135 * master, ctx.destination);
    this.scheduleKoto(ctx, NOTE_FREQ.E6, now + 0.03, 0.12, 0.095 * master, ctx.destination);
  }

  public stopVoice() {
    this.voiceSeq += 1;
    if (this.customVoiceAudio) {
      try {
        this.customVoiceAudio.pause();
        this.customVoiceAudio.currentTime = 0;
      } catch {
        // Ignorar errores al detener audio previo
      }
      this.customVoiceAudio = null;
    }
    if (this.activeAudioFinish) {
      const fin = this.activeAudioFinish;
      this.activeAudioFinish = null;
      fin();
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignorar si SpeechSynthesis no está disponible
    }
  }

  public async prefetchTts(text: string, lang: TtsLang = 'ja'): Promise<string | null> {
    const clean = text.trim().slice(0, 180);
    if (!clean) return null;
    const cacheKey = `${lang}:${clean}`;
    const cached = this.ttsUrlCache.get(cacheKey);
    if (cached) {
      this.ttsUrlCache.delete(cacheKey);
      this.ttsUrlCache.set(cacheKey, cached);
      return cached;
    }

    const remember = (url: string) => {
      if (this.ttsUrlCache.size >= 160) {
        const oldest = this.ttsUrlCache.keys().next().value;
        if (oldest !== undefined) this.ttsUrlCache.delete(oldest);
      }
      this.ttsUrlCache.set(cacheKey, url);
      return url;
    };

    try {
      if (typeof window !== 'undefined' && window.sumikotoAPI?.ttsSpeak) {
        const res = await window.sumikotoAPI.ttsSpeak(clean, lang);
        if (res?.ok && res.dataUrl) return remember(res.dataUrl);
        return null;
      }
      if (lang === 'ja' && typeof window !== 'undefined' && window.sumikotoAPI?.ttsJa) {
        const res = await window.sumikotoAPI.ttsJa(clean);
        if (res?.ok && res.dataUrl) return remember(res.dataUrl);
        return null;
      }
      if (typeof window !== 'undefined') {
        const proxyUrl = `/api/tts?tl=${lang}&q=${encodeURIComponent(clean)}`;
        const res = await fetch(proxyUrl);
        if (!res.ok) return null;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('audio') && !ct.includes('octet-stream')) return null;
        const blob = await res.blob();
        if (!blob || blob.size < 100) return null;
        const objectUrl = URL.createObjectURL(blob);
        return remember(objectUrl);
      }
    } catch {
      return null;
    }
    return null;
  }

  public async prefetchJapaneseTts(text: string): Promise<string | null> {
    return this.prefetchTts(text, 'ja');
  }

  public async playUrlAsync(url: string, rate = 1): Promise<boolean> {
    return this.playUrlAwait(url, rate, this.voiceSeq);
  }

  public async playUrlAsyncWithProgress(
    url: string,
    rate = 1,
    onProgress?: (fraction: number, currentSec?: number, durationSec?: number) => void,
    startFraction = 0,
  ): Promise<boolean> {
    return this.playUrlAwait(url, rate, this.voiceSeq, onProgress, startFraction);
  }

  public seekActiveAudioFraction(fraction: number): boolean {
    const audio = this.customVoiceAudio;
    if (!audio || !audio.duration || !Number.isFinite(audio.duration) || audio.duration <= 0) {
      return false;
    }
    const clamped = Math.max(0, Math.min(0.99, fraction));
    try {
      audio.currentTime = audio.duration * clamped;
      return true;
    } catch {
      return false;
    }
  }

  public setActivePlaybackRate(rate: number): void {
    const safe = Math.max(0.5, Math.min(2.0, rate));
    try {
      if (this.customVoiceAudio) {
        const pitched = this.customVoiceAudio as HTMLAudioElement & {
          preservesPitch?: boolean;
          webkitPreservesPitch?: boolean;
          mozPreservesPitch?: boolean;
        };
        if ('preservesPitch' in pitched) pitched.preservesPitch = true;
        if ('webkitPreservesPitch' in pitched) pitched.webkitPreservesPitch = true;
        if ('mozPreservesPitch' in pitched) pitched.mozPreservesPitch = true;
        this.customVoiceAudio.playbackRate = safe;
      }
    } catch {
      // Ignorar
    }
  }

  public pauseVoice(): void {
    try {
      if (this.customVoiceAudio && !this.customVoiceAudio.paused) {
        this.customVoiceAudio.pause();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.pause();
      }
    } catch {
      // Ignorar
    }
  }

  public resumeVoice(): void {
    try {
      if (this.customVoiceAudio && this.customVoiceAudio.paused) {
        void this.customVoiceAudio.play().catch(() => {});
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.resume();
      }
    } catch {
      // Ignorar
    }
  }

  private playUrlAwait(
    url: string,
    rate: number,
    seq: number,
    onProgress?: (fraction: number, currentSec?: number, durationSec?: number) => void,
    startFraction = 0,
  ): Promise<boolean> {
    if (seq !== this.voiceSeq) return Promise.resolve(false);
    return new Promise((resolve) => {
      try {
        if (this.customVoiceAudio) {
          try {
            this.customVoiceAudio.pause();
            this.customVoiceAudio.currentTime = 0;
          } catch {
            // Ignorar
          }
          this.customVoiceAudio = null;
        }
        if (this.activeAudioFinish) {
          const prevFin = this.activeAudioFinish;
          this.activeAudioFinish = null;
          prevFin();
        }
        const audio = new Audio(url);
        audio.volume = Math.max(0, Math.min(1, this.options.voiceVolume));
        const pitched = audio as HTMLAudioElement & {
          preservesPitch?: boolean;
          webkitPreservesPitch?: boolean;
          mozPreservesPitch?: boolean;
        };
        if ('preservesPitch' in pitched) pitched.preservesPitch = true;
        if ('webkitPreservesPitch' in pitched) pitched.webkitPreservesPitch = true;
        if ('mozPreservesPitch' in pitched) pitched.mozPreservesPitch = true;
        audio.playbackRate = Math.max(0.5, Math.min(2.0, rate));
        this.customVoiceAudio = audio;

        let appliedStartSeek = false;
        const safeStartFrac = Math.max(0, Math.min(0.99, startFraction));
        const applyStartSeek = () => {
          if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
            if (!appliedStartSeek && safeStartFrac > 0.02) {
              appliedStartSeek = true;
              try {
                audio.currentTime = audio.duration * safeStartFrac;
              } catch {
                // Ignorar si el navegador aún no permite seek
              }
            }
            if (onProgress) {
              onProgress(safeStartFrac, audio.currentTime, audio.duration);
            }
          }
        };

        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          if (this.customVoiceAudio === audio) this.customVoiceAudio = null;
          if (this.activeAudioFinish === abortFinish) this.activeAudioFinish = null;
          audio.onended = null;
          audio.onerror = null;
          audio.ontimeupdate = null;
          audio.onloadedmetadata = null;
          if (ok && onProgress) {
            const dur =
              audio.duration && Number.isFinite(audio.duration) && audio.duration > 0
                ? audio.duration
                : undefined;
            onProgress(1, dur, dur);
          }
          resolve(ok);
        };
        const abortFinish = () => finish(false);
        this.activeAudioFinish = abortFinish;

        if (audio.readyState >= 1) {
          applyStartSeek();
        } else {
          audio.onloadedmetadata = applyStartSeek;
        }
        if (onProgress) {
          audio.ontimeupdate = () => {
            if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
              onProgress(
                Math.max(0, Math.min(1, audio.currentTime / audio.duration)),
                audio.currentTime,
                audio.duration,
              );
            }
          };
        }
        audio.onended = () => finish(true);
        audio.onerror = () => finish(false);

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => finish(false));
        }
      } catch {
        resolve(false);
      }
    });
  }

  public async speakSegmentFallbackAsync(
    text: string,
    rate: number,
    lang: TtsLang = 'ja',
  ): Promise<void> {
    return this.speakFallbackSpeechSynthesis(text, rate, this.voiceSeq, lang);
  }

  private speakFallbackSpeechSynthesis(
    text: string,
    rate: number,
    seq: number,
    lang: TtsLang = 'ja',
  ): Promise<void> {
    if (seq !== this.voiceSeq) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      let keepAlive: number | null = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (keepAlive !== null) {
          window.clearInterval(keepAlive);
          keepAlive = null;
        }
        if (this.activeAudioFinish === finish) this.activeAudioFinish = null;
        resolve();
      };
      this.activeAudioFinish = finish;
      try {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          finish();
          return;
        }
        const synth = window.speechSynthesis;
        let voices = synth.getVoices();
        const startSpeak = () => {
          if (settled || seq !== this.voiceSeq) {
            finish();
            return;
          }
          voices = synth.getVoices();
          const targetVoice = voices.find((v) =>
            v.lang.toLowerCase().startsWith(lang),
          );
          // En japonés, si no hay voz ja-* instalada, evitar leer japonés con voz española/inglesa
          if (lang === 'ja' && !targetVoice) {
            if (!this.warnedNoJaVoice) {
              this.warnedNoJaVoice = true;
              console.warn('[SUMIKOTO Audio] No hay voz japonesa local instalada y TTS en línea no respondió.');
            }
            finish();
            return;
          }
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = lang === 'es' ? 'es-ES' : 'ja-JP';
          if (targetVoice) utter.voice = targetVoice;
          utter.rate = Math.max(0.5, Math.min(2.0, rate));
          utter.pitch = 1.02;
          utter.volume = Math.max(0, Math.min(1, this.options.voiceVolume));
          utter.onend = finish;
          utter.onerror = finish;
          // Keep-alive en Chromium para lecturas muy largas sin que SpeechSynthesis se corte
          keepAlive = window.setInterval(() => {
            try {
              if (!synth.speaking) {
                finish();
                return;
              }
              if (!synth.paused) {
                synth.pause();
                synth.resume();
              }
            } catch {
              // Ignorar
            }
          }, 10000);
          synth.speak(utter);
        };
        if (voices.length === 0) {
          let started = false;
          const go = () => {
            if (started) return;
            started = true;
            try {
              synth.removeEventListener('voiceschanged', go);
            } catch {
              // Ignorar
            }
            startSpeak();
          };
          try {
            synth.addEventListener('voiceschanged', go);
          } catch {
            // Ignorar
          }
          window.setTimeout(go, 400);
          return;
        }
        startSpeak();
      } catch {
        finish();
      }
    });
  }

  public async speakTextAsync(
    text: string,
    rate = 0.95,
    opts?: {
      lang?: 'auto' | TtsLang;
      defaultLang?: TtsLang;
      cancelPrevious?: boolean;
    },
  ): Promise<void> {
    if (this.options.muted || this.options.voiceVolume <= 0.01) return;
    const modeLang = opts?.lang ?? 'auto';
    const defaultLang = opts?.defaultLang ?? 'ja';
    const segments =
      modeLang === 'auto'
        ? splitBilingualSegments(text, defaultLang)
        : splitLongChunk(text).map((t) => ({ text: t, lang: modeLang }));
    if (segments.length === 0) return;

    if (opts?.cancelPrevious !== false) {
      this.stopVoice();
    }
    const seq = this.voiceSeq;
    const safeRate = Math.max(0.5, Math.min(2.0, rate));

    for (let i = 0; i < segments.length; i += 1) {
      if (seq !== this.voiceSeq) return;
      const seg = segments[i];
      const nextPrefetch =
        i + 1 < segments.length
          ? this.prefetchTts(segments[i + 1].text, segments[i + 1].lang)
          : null;
      const audioUrl = await this.prefetchTts(seg.text, seg.lang);
      if (seq !== this.voiceSeq) return;
      if (audioUrl) {
        const played = await this.playUrlAwait(audioUrl, safeRate, seq);
        if (!played && seq === this.voiceSeq) {
          await this.speakFallbackSpeechSynthesis(seg.text, safeRate, seq, seg.lang);
        }
      } else {
        await this.speakFallbackSpeechSynthesis(seg.text, safeRate, seq, seg.lang);
      }
      if (nextPrefetch) void nextPrefetch;
    }
  }

  public async speakJapaneseAsync(
    text: string,
    rate = 0.95,
    opts?: { cancelPrevious?: boolean },
  ): Promise<void> {
    await this.speakTextAsync(text, rate, {
      lang: 'ja',
      cancelPrevious: opts?.cancelPrevious,
    });
  }

  public playWordAudio(fallbackText: string, customAudioDataUrl?: string, rate = 0.95) {
    void this.playWordAudioAsync(fallbackText, customAudioDataUrl, rate);
  }

  public async playWordAudioAsync(
    fallbackText: string,
    customAudioDataUrl?: string,
    rate = 0.95,
  ): Promise<void> {
    if (this.options.muted || this.options.voiceVolume <= 0.01) return;
    this.ensureContext();
    this.stopVoice();
    const safeRate = Math.max(0.5, Math.min(2.0, rate));
    const cleanFallback = String(fallbackText || '')
      .replace(/\{[^|{}]+\|([^|{}]+)\}/g, '$1')
      .replace(/[{}]/g, '')
      .trim();
    const cleanedUrl = typeof customAudioDataUrl === 'string' ? customAudioDataUrl.trim() : '';
    if (cleanedUrl) {
      try {
        const played = await new Promise<boolean>((resolve) => {
          const audio = new Audio(cleanedUrl);
          audio.volume = Math.max(0, Math.min(1, this.options.voiceVolume));
          audio.playbackRate = safeRate;
          this.customVoiceAudio = audio;
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            if (this.customVoiceAudio === audio) {
              this.customVoiceAudio = null;
            }
            resolve(ok);
          };
          audio.onended = () => finish(true);
          audio.onerror = () => finish(false);
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => finish(false));
          }
        });
        if (played) return;
      } catch {
        this.customVoiceAudio = null;
      }
    }
    if (cleanFallback) {
      await this.speakJapaneseAsync(cleanFallback, safeRate, { cancelPrevious: true });
    }
  }

  public speakKana(text: string, rate = 0.95) {
    void this.speakJapaneseAsync(text, rate, { cancelPrevious: true });
  }

  // Paso de hoja natural de papel kozo (deslizamiento y asentamiento en dos fases)
  public playPageTurn() {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 0.165;

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(820, now);
    filter.frequency.exponentialRampToValueAtTime(2050, now + duration * 0.52);
    filter.frequency.exponentialRampToValueAtTime(1050, now + duration);
    filter.Q.value = 1.45;

    const gain = ctx.createGain();
    const peak = 0.14 * master;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.032);
    gain.gain.linearRampToValueAtTime(peak * 0.72, now + 0.095);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
