import type { AppOptions } from '../../types/app';
import { NOTE_FREQ, type AudioContextManager } from './audioContextManager';

/**
 * Efectos de sonido orgánicos: bambú, hanko de madera, tiza/papel kozo, mokugyo y koto pentatónico.
 */
export class SfxPlayer {
  constructor(
    private readonly audio: AudioContextManager,
    private readonly getOptions: () => AppOptions,
  ) {}

  public getGain(): number {
    const opts = this.getOptions();
    if (opts.muted) return 0;
    return Math.max(0, Math.min(1, opts.sfxVolume));
  }

  // Toque sutil de bambú hueco al pasar el cursor
  public playHover(): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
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

    this.audio.playFilteredNoise(master, {
      freq: 1800,
      q: 3.5,
      duration: 0.018,
      attack: 0.002,
      volume: 0.045,
    });
  }

  // Sello suave hanko de madera + doble pellizco de koto (D5 -> A5)
  public playConfirm(): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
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

    this.audio.scheduleKoto(ctx, NOTE_FREQ.D5, now, 0.24, 0.14 * master, ctx.destination);
    this.audio.scheduleKoto(ctx, NOTE_FREQ.A5, now + 0.045, 0.3, 0.125 * master, ctx.destination);
  }

  // Madera amortiguada descendente + susurro breve de papel/tiza
  public playCancel(): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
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

    this.audio.playFilteredNoise(master, {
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
  public playWrong(isFinalFail = false): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
    if (!ctx) return;

    const scheduleThud = (
      startOffset: number,
      fStart: number,
      fEnd: number,
      dur: number,
      peak: number,
    ) => {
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

      this.audio.playFilteredNoise(master, {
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
  public playDelete(): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
    if (!ctx) return;

    this.audio.playFilteredNoise(master, {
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
  public playKanjiTransform(): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    this.audio.playFilteredNoise(master, {
      freq: 2200,
      endFreq: 3100,
      q: 2.0,
      duration: 0.026,
      attack: 0.004,
      volume: 0.075,
    });

    this.audio.scheduleKoto(ctx, NOTE_FREQ.D5, now + 0.015, 0.36, 0.15 * master, ctx.destination);
    this.audio.scheduleKoto(ctx, NOTE_FREQ.A5, now + 0.075, 0.44, 0.135 * master, ctx.destination);
    this.audio.scheduleKoto(ctx, NOTE_FREQ.D6, now + 0.14, 0.56, 0.11 * master, ctx.destination);
    this.audio.scheduleFurin(ctx, NOTE_FREQ.D6, now + 0.14, 0.07 * master, ctx.destination);
  }

  // Acierto rápido en Kana: pellizco limpio de koto (A5 -> E6)
  public playKanaCorrect(): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    this.audio.scheduleKoto(ctx, NOTE_FREQ.A5, now, 0.14, 0.135 * master, ctx.destination);
    this.audio.scheduleKoto(ctx, NOTE_FREQ.E6, now + 0.03, 0.12, 0.095 * master, ctx.destination);
  }

  // Paso de hoja natural de papel kozo (deslizamiento y asentamiento en dos fases)
  public playPageTurn(): void {
    const master = this.getGain();
    if (master <= 0.01) return;
    const ctx = this.audio.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 0.165;

    const noise = ctx.createBufferSource();
    noise.buffer = this.audio.getNoiseBuffer(ctx);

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
