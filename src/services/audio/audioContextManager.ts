export const NOTE_FREQ: Record<string, number> = {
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

export interface FilteredNoiseParams {
  freq: number;
  endFreq?: number;
  q?: number;
  type?: BiquadFilterType;
  duration: number;
  attack?: number;
  volume: number;
  delay?: number;
}

export class AudioContextManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getNoiseBuffer(ctx: AudioContext): AudioBuffer {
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

  public createWashitsuReverb(ctx: AudioContext, seconds = 2.6, decay = 2.6): AudioBuffer {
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

  // Koto (箏): ataque sutil de plectro de marfil/seda + asentamiento de afinación + caída cálida
  public scheduleKoto(
    ctx: AudioContext,
    freq: number,
    when: number,
    duration: number,
    peakVol: number,
    dest: AudioNode,
  ): void {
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
    pluckGain.connect(dest);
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
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(500, safeFreq * 1.6),
      when + duration * 0.72,
    );
    filter.Q.value = 0.8;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peakVol, when + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc1.connect(filter);
    osc2.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(amp);
    amp.connect(dest);

    osc1.start(when);
    osc2.start(when);
    osc1.stop(when + duration + 0.04);
    osc2.stop(when + duration + 0.04);
  }

  // Fūrin (風鈴): campanilla de vidrio japonesa con armónicos inarmónicos suaves
  public scheduleFurin(
    ctx: AudioContext,
    freq: number,
    when: number,
    peakVol: number,
    dest: AudioNode,
  ): void {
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
      amp.connect(dest);
      osc.start(when);
      osc.stop(when + dur + 0.04);
    }
  }

  // Helper breve para chasquidos / susurros de ruido filtrado
  public playFilteredNoise(masterGain: number, params: FilteredNoiseParams): void {
    if (masterGain <= 0.01) return;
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
    const peak = Math.max(0.0002, params.volume * masterGain);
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
}
