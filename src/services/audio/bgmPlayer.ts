import type { AppOptions } from '../../types/app';
import { NOTE_FREQ, type AudioContextManager } from './audioContextManager';

/**
 * Banda sonora: "Sumi no Ame" (墨の雨 — Lluvia de tinta)
 * Tonalidad: Re menor / pentatónica Yo-Dórica (D, E, F, G, A, Bb, C)
 * Compás: 4/4 sereno a 66 BPM (16 compases ≈ 58 s en bucle continuo)
 */

export interface SumiBar {
  pad?: string[]; // Shō breathing chord (sostenido todo el compás)
  koto: (string | null)[]; // 8 corcheas por compás (4/4)
  flute?: (string | null)[]; // Shakuhachi expresivo en Secciones B y Coda
  fluteDur?: number; // duración en corcheas de la nota de shakuhachi
  furin?: string; // Campanilla de vidrio fūrin ocasional
  furinStep?: number; // paso (0..7)
  bambooKnock?: boolean; // Shishi-odoshi muy sutil al inicio de sección
}

// 16 compases en 4/4 a 66 BPM (stepDur ≈ 0.4545 s -> bucle ≈ 58.2 s)
export const SUMI_NO_AME_BARS: SumiBar[] = [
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

export class BgmPlayer {
  private bgmBus: GainNode | null = null;
  private bgmInput: GainNode | null = null;
  private bgmRunning = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private nextNoteTime = 0;
  private callDucking = false;

  constructor(
    private readonly audio: AudioContextManager,
    private readonly getOptions: () => AppOptions,
  ) {}

  public getMusicGain(): number {
    const opts = this.getOptions();
    if (opts.muted || this.callDucking) return 0;
    return Math.max(0, Math.min(1, opts.musicVolume * 0.52));
  }

  public syncGain(timeConstant = 0.09): void {
    const ctx = this.audio.getContext();
    if (this.bgmBus && ctx) {
      this.bgmBus.gain.setTargetAtTime(this.getMusicGain(), ctx.currentTime, timeConstant);
    }
  }

  public setCallDucking(active: boolean): void {
    this.callDucking = active;
    this.syncGain(0.05);
  }

  public isRunning(): boolean {
    return this.bgmRunning;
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
    dryGain.gain.value = 0.7;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.audio.createWashitsuReverb(ctx, 2.6, 2.6);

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

  // Shakuhachi (尺八): flauta de bambú con ataque suave ascendente, aire respirado y vibrato lento
  private scheduleShakuhachi(
    ctx: AudioContext,
    freq: number,
    when: number,
    duration: number,
    peakVol: number,
  ): void {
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
    air.buffer = this.audio.getNoiseBuffer(ctx);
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
  ): void {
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

  // Shishi-odoshi (鹿威し): leve golpe hueco de bambú en inicios de sección
  private scheduleShishiOdoshi(ctx: AudioContext, when: number, peakVol = 0.028): void {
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
    click.buffer = this.audio.getNoiseBuffer(ctx);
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

  public start(): void {
    const ctx = this.audio.ensureContext();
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
      const currentCtx = this.audio.getContext();
      if (!this.bgmRunning || !currentCtx) return;
      if (currentCtx.state === 'suspended') {
        currentCtx.resume().catch(() => {});
      }

      while (this.nextNoteTime < currentCtx.currentTime + 0.3) {
        const barIdx = Math.floor(this.bgmStep / 8) % SUMI_NO_AME_BARS.length;
        const subStep = this.bgmStep % 8;
        const bar = SUMI_NO_AME_BARS[barIdx];

        if (subStep === 0 && bar.pad) {
          this.scheduleShoPad(currentCtx, bar.pad, this.nextNoteTime, stepDur * 8.4, 0.055);
        }

        if (subStep === 0 && bar.bambooKnock) {
          this.scheduleShishiOdoshi(currentCtx, this.nextNoteTime + 0.01, 0.028);
        }

        const kNote = bar.koto[subStep];
        if (kNote && NOTE_FREQ[kNote] && this.bgmInput) {
          const isDownbeat = subStep === 0;
          this.audio.scheduleKoto(
            currentCtx,
            NOTE_FREQ[kNote],
            this.nextNoteTime + (isDownbeat ? 0 : 0.008),
            stepDur * (isDownbeat ? 4.4 : 2.9),
            isDownbeat ? 0.125 : 0.092,
            this.bgmInput,
          );
        }

        if (bar.flute) {
          const fNote = bar.flute[subStep];
          if (fNote && NOTE_FREQ[fNote]) {
            this.scheduleShakuhachi(
              currentCtx,
              NOTE_FREQ[fNote],
              this.nextNoteTime,
              stepDur * (bar.fluteDur ?? 3.6),
              0.082,
            );
          }
        }

        if (
          bar.furin &&
          subStep === (bar.furinStep ?? 6) &&
          NOTE_FREQ[bar.furin] &&
          this.bgmInput
        ) {
          this.audio.scheduleFurin(
            currentCtx,
            NOTE_FREQ[bar.furin],
            this.nextNoteTime,
            0.044,
            this.bgmInput,
          );
        }

        this.nextNoteTime += stepDur;
        this.bgmStep = (this.bgmStep + 1) % totalSteps;
      }
    };

    tickScheduler();
    this.bgmTimer = window.setInterval(tickScheduler, 80);
  }

  public stop(): void {
    this.bgmRunning = false;
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}
