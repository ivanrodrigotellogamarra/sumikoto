import type { AppOptions } from '../../types/app';
import { splitBilingualSegments, splitLongChunk, type TtsLang } from './ttsTextUtils';

export interface TtsOrchestratorDeps {
  onEnsureContext?: () => void;
  fetchAudioUrl?: (cleanText: string, lang: TtsLang) => Promise<string | null>;
  createAudio?: (url: string) => HTMLAudioElement;
}

export class TtsOrchestrator {
  private customVoiceAudio: HTMLAudioElement | null = null;
  private activeAudioFinish: (() => void) | null = null;
  private ttsUrlCache = new Map<string, string>();
  private voiceSeq = 0;
  private warnedNoJaVoice = false;

  constructor(
    private readonly getOptions: () => AppOptions,
    private readonly deps: TtsOrchestratorDeps = {},
  ) {}

  private createAudioElement(url: string): HTMLAudioElement {
    return this.deps.createAudio ? this.deps.createAudio(url) : new Audio(url);
  }

  private async fetchRemoteTtsUrl(clean: string, lang: TtsLang): Promise<string | null> {
    if (this.deps.fetchAudioUrl) {
      return this.deps.fetchAudioUrl(clean, lang);
    }
    if (typeof window !== 'undefined' && window.sumikotoAPI?.ttsSpeak) {
      const res = await window.sumikotoAPI.ttsSpeak(clean, lang);
      return res?.ok && res.dataUrl ? res.dataUrl : null;
    }
    if (lang === 'ja' && typeof window !== 'undefined' && window.sumikotoAPI?.ttsJa) {
      const res = await window.sumikotoAPI.ttsJa(clean);
      return res?.ok && res.dataUrl ? res.dataUrl : null;
    }
    if (typeof window !== 'undefined') {
      const proxyUrl = `/api/tts?tl=${lang}&q=${encodeURIComponent(clean)}`;
      const res = await fetch(proxyUrl);
      if (!res.ok) return null;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('audio') && !ct.includes('octet-stream')) return null;
      const blob = await res.blob();
      if (!blob || blob.size < 100) return null;
      return URL.createObjectURL(blob);
    }
    return null;
  }

  public stopVoice(): void {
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
      const url = await this.fetchRemoteTtsUrl(clean, lang);
      return url ? remember(url) : null;
    } catch {
      return null;
    }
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
        const audio = this.createAudioElement(url);
        audio.volume = Math.max(0, Math.min(1, this.getOptions().voiceVolume));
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
          const targetVoice = voices.find((v) => v.lang.toLowerCase().startsWith(lang));
          // En japonés, si no hay voz ja-* instalada, evitar leer japonés con voz española/inglesa
          if (lang === 'ja' && !targetVoice) {
            if (!this.warnedNoJaVoice) {
              this.warnedNoJaVoice = true;
              console.warn(
                '[SUMIKOTO Audio] No hay voz japonesa local instalada y TTS en línea no respondió.',
              );
            }
            finish();
            return;
          }
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = lang === 'es' ? 'es-ES' : 'ja-JP';
          if (targetVoice) utter.voice = targetVoice;
          utter.rate = Math.max(0.5, Math.min(2.0, rate));
          utter.pitch = 1.02;
          utter.volume = Math.max(0, Math.min(1, this.getOptions().voiceVolume));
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
    const options = this.getOptions();
    if (options.muted || options.voiceVolume <= 0.01) return;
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

  public playWordAudio(fallbackText: string, customAudioDataUrl?: string, rate = 0.95): void {
    void this.playWordAudioAsync(fallbackText, customAudioDataUrl, rate);
  }

  public async playWordAudioAsync(
    fallbackText: string,
    customAudioDataUrl?: string,
    rate = 0.95,
  ): Promise<void> {
    const options = this.getOptions();
    if (options.muted || options.voiceVolume <= 0.01) return;
    this.deps.onEnsureContext?.();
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
          const audio = this.createAudioElement(cleanedUrl);
          audio.volume = Math.max(0, Math.min(1, this.getOptions().voiceVolume));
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

  public speakKana(text: string, rate = 0.95): void {
    void this.speakJapaneseAsync(text, rate, { cancelPrevious: true });
  }
}
