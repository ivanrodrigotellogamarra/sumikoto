import { DEFAULT_OPTIONS } from '../../core/storage';
import type { AppOptions } from '../../types/app';
import { AudioContextManager } from './audioContextManager';
import { BgmPlayer } from './bgmPlayer';
import { SfxPlayer } from './sfxPlayer';
import { TtsOrchestrator } from './ttsOrchestrator';
import type { TtsLang } from './ttsTextUtils';

/**
 * SUMIKOTO — Motor de audio original (Web Audio API)
 * Fachada que compone `AudioContextManager`, `BgmPlayer`, `SfxPlayer` y `TtsOrchestrator`.
 */
export class SoundEngine {
  private options: AppOptions = DEFAULT_OPTIONS;
  private readonly audio: AudioContextManager;
  public readonly bgm: BgmPlayer;
  public readonly sfx: SfxPlayer;
  public readonly tts: TtsOrchestrator;

  constructor() {
    this.audio = new AudioContextManager();
    const getOptions = () => this.options;
    this.bgm = new BgmPlayer(this.audio, getOptions);
    this.sfx = new SfxPlayer(this.audio, getOptions);
    this.tts = new TtsOrchestrator(getOptions, {
      onEnsureContext: () => {
        this.audio.ensureContext();
      },
    });
  }

  public setOptions(options: AppOptions): void {
    this.options = options;
    this.bgm.syncGain(0.09);
  }

  public setCallDucking(active: boolean): void {
    this.bgm.setCallDucking(active);
  }

  public startBgm(): void {
    this.bgm.start();
  }

  public stopBgm(): void {
    this.bgm.stop();
  }

  public playHover(): void {
    this.sfx.playHover();
  }

  public playConfirm(): void {
    this.sfx.playConfirm();
  }

  public playCancel(): void {
    this.sfx.playCancel();
  }

  public playWrong(isFinalFail = false): void {
    this.sfx.playWrong(isFinalFail);
  }

  public playDelete(): void {
    this.sfx.playDelete();
  }

  public playKanjiTransform(): void {
    this.sfx.playKanjiTransform();
  }

  public playKanaCorrect(): void {
    this.sfx.playKanaCorrect();
  }

  public playPageTurn(): void {
    this.sfx.playPageTurn();
  }

  public stopVoice(): void {
    this.tts.stopVoice();
  }

  public prefetchTts(text: string, lang: TtsLang = 'ja'): Promise<string | null> {
    return this.tts.prefetchTts(text, lang);
  }

  public prefetchJapaneseTts(text: string): Promise<string | null> {
    return this.tts.prefetchJapaneseTts(text);
  }

  public playUrlAsync(url: string, rate = 1): Promise<boolean> {
    return this.tts.playUrlAsync(url, rate);
  }

  public playUrlAsyncWithProgress(
    url: string,
    rate = 1,
    onProgress?: (fraction: number, currentSec?: number, durationSec?: number) => void,
    startFraction = 0,
  ): Promise<boolean> {
    return this.tts.playUrlAsyncWithProgress(url, rate, onProgress, startFraction);
  }

  public seekActiveAudioFraction(fraction: number): boolean {
    return this.tts.seekActiveAudioFraction(fraction);
  }

  public setActivePlaybackRate(rate: number): void {
    this.tts.setActivePlaybackRate(rate);
  }

  public pauseVoice(): void {
    this.tts.pauseVoice();
  }

  public resumeVoice(): void {
    this.tts.resumeVoice();
  }

  public speakSegmentFallbackAsync(
    text: string,
    rate: number,
    lang: TtsLang = 'ja',
  ): Promise<void> {
    return this.tts.speakSegmentFallbackAsync(text, rate, lang);
  }

  public speakTextAsync(
    text: string,
    rate = 0.95,
    opts?: {
      lang?: 'auto' | TtsLang;
      defaultLang?: TtsLang;
      cancelPrevious?: boolean;
    },
  ): Promise<void> {
    return this.tts.speakTextAsync(text, rate, opts);
  }

  public speakJapaneseAsync(
    text: string,
    rate = 0.95,
    opts?: { cancelPrevious?: boolean },
  ): Promise<void> {
    return this.tts.speakJapaneseAsync(text, rate, opts);
  }

  public playWordAudio(fallbackText: string, customAudioDataUrl?: string, rate = 0.95): void {
    this.tts.playWordAudio(fallbackText, customAudioDataUrl, rate);
  }

  public playWordAudioAsync(
    fallbackText: string,
    customAudioDataUrl?: string,
    rate = 0.95,
  ): Promise<void> {
    return this.tts.playWordAudioAsync(fallbackText, customAudioDataUrl, rate);
  }

  public speakKana(text: string, rate = 0.95): void {
    this.tts.speakKana(text, rate);
  }
}

export const soundEngine = new SoundEngine();
