import type {
  AiFetchPayload,
  AiFetchResult,
  AiLanguageMode,
  AiStreamEvent,
  AiSttQuality,
  AiWebSource,
  SttStreamChunkResult,
  SttTranscribeResult,
  SubtitleOverlayPayload,
} from '../types/ai';
import type { ApkgParseResult, DeckFileOpenResult } from '../types/deck';
import type {
  HandwritingApiPayload,
  WindowDisplayPayload,
  WindowDisplayState,
} from '../types/platform';

export type SttChannel = 'mic' | 'screen_sub' | 'sys_ref' | 'practice';

export interface StoragePort {
  read<T>(key: string): Promise<T | null>;
  write(key: string, data: unknown): Promise<boolean>;
  readSync<T>(key: string): T | null;
  writeSync(key: string, data: unknown): boolean;
}

export interface WindowPort {
  readonly isDesktop: boolean;
  getDisplay(): Promise<WindowDisplayState>;
  applyDisplay(payload: WindowDisplayPayload): Promise<WindowDisplayState>;
  setFullscreen(value: boolean): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
  toggleFullscreen(): Promise<WindowDisplayState>;
  setResolution(width: number, height: number): Promise<boolean>;
  minimize(): Promise<boolean>;
  setPreventSleep(enabled: boolean): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;
  quit(): Promise<void>;
}

export interface FileDialogPort {
  openDeckFile(): Promise<DeckFileOpenResult | null>;
  parseApkg(payload: {
    filePath?: string;
    base64?: string;
    fileName?: string;
  }): Promise<{ ok: true; data: ApkgParseResult } | { ok: false; error: string }>;
  saveExportFile(payload: { defaultName: string; content: string }): Promise<boolean>;
}

export interface HandwritingPort {
  recognize(payload: HandwritingApiPayload): Promise<string[] | null>;
}

export interface AiStreamStartPayload {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface AiStreamStartResult {
  ok: boolean;
  streamId?: string;
  status?: number;
  statusText?: string;
  text?: string;
  error?: string;
}

export interface AiTransportPort {
  fetch(payload: AiFetchPayload): Promise<AiFetchResult>;
  streamStart(payload: AiStreamStartPayload): Promise<AiStreamStartResult>;
  streamAbort(streamId: string): Promise<boolean>;
  onStreamEvent(cb: (event: AiStreamEvent) => void): () => void;
  discoverLocal(
    customBaseUrl?: string,
  ): Promise<{ provider: 'ollama' | 'lmstudio'; baseUrl: string; models: string[] }[]>;
  lookupJaWordsBatch(
    words: string[],
  ): Promise<{ ok: boolean; entries?: Record<string, { reading?: string; meaningEs: string }> }>;
  searchWeb(
    query: string,
    opts?: { maxResults?: number },
  ): Promise<{ ok: boolean; results: AiWebSource[]; error?: string }>;
  readWebPages(
    urls: string[],
    query?: string,
  ): Promise<{
    ok: boolean;
    pages: { url: string; title: string; domain: string; text: string }[];
  }>;
}

export interface SttPort {
  warmup(): Promise<{ ok: boolean; available?: boolean }>;
  transcribe(payload: {
    audioBase64: string;
    mimeType?: string;
    hintLang?: AiLanguageMode;
    deckWordsJa?: string[];
  }): Promise<SttTranscribeResult>;
  streamChunk(payload: {
    pcm16Base64: string;
    hintLang?: AiLanguageMode;
    finalize?: boolean;
    channel?: SttChannel;
  }): Promise<SttStreamChunkResult>;
  streamReset(
    channel?: SttChannel,
  ): Promise<{ ok: boolean; state?: string; word_detected?: boolean }>;
  canSilentSystemLoopback(): Promise<boolean>;
  setConfig(payload: {
    quality?: AiSttQuality;
    deckWordsJa?: string[];
    hintLang?: AiLanguageMode;
    customModelPath?: string;
  }): Promise<{
    ok: boolean;
    quality?: AiSttQuality;
    resolvedQuality?: AiSttQuality;
    resolved_quality?: AiSttQuality;
    model?: string;
    engine?: string;
    autoSummary?: string;
    auto_summary?: string;
    fallbackNote?: string;
    fallback_note?: string;
    customModelPath?: string;
    custom_model_path?: string;
    customModelTier?: 'fast' | 'medium' | 'high';
    custom_model_tier?: 'fast' | 'medium' | 'high';
    customModelSizeMb?: number;
    custom_model_size_mb?: number;
    error?: string;
  }>;
  pickModelDialog?: () => Promise<{
    canceled: boolean;
    exists?: boolean;
    isDirectory?: boolean;
    path?: string;
    name?: string;
    sizeBytes?: number;
    hasModelFiles?: boolean;
    format?: 'ct2' | 'onnx' | 'mlx' | 'transformers' | 'ggml' | 'unknown';
    architecture?: string;
  } | null>;
  inspectModelPath?: (rawPath: string) => Promise<{
    exists: boolean;
    isDirectory?: boolean;
    path: string;
    name?: string;
    sizeBytes?: number;
    hasModelFiles?: boolean;
    format?: 'ct2' | 'onnx' | 'mlx' | 'transformers' | 'ggml' | 'unknown';
    architecture?: string;
  }>;
  setScreenContext(payload: {
    contextWords?: string[];
    recentLines?: string[];
  }): Promise<{ ok: boolean }>;
}

export interface TtsResult {
  ok: boolean;
  dataUrl?: string;
  status?: number;
}

export interface TtsPort {
  speakJa(text: string): Promise<TtsResult>;
  speak(text: string, lang?: 'ja' | 'es'): Promise<TtsResult>;
}

export interface ScreenOverlayPort {
  listScreenSources(): Promise<{ id: string; name: string }[]>;
  selectScreenSource(sourceId: string | null): Promise<boolean>;
  setSubtitleOverlayVisible(visible: boolean): Promise<boolean>;
  updateSubtitleOverlay(payload: SubtitleOverlayPayload): void;
  onSubtitleOverlayAction(
    cb: (action: 'prev' | 'next' | 'close' | `lookup:${string}`) => void,
  ): () => void;
}

export interface PlatformServices {
  storage: StoragePort;
  window: WindowPort;
  fileDialog: FileDialogPort;
  handwriting: HandwritingPort;
  aiTransport: AiTransportPort;
  stt: SttPort;
  tts: TtsPort;
  screenOverlay: ScreenOverlayPort;
}
