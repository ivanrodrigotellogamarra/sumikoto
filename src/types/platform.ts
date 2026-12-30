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
} from './ai';
import type { ApkgParseResult, DeckFileOpenResult } from './deck';
import type { DisplayMode, SmallInterfaceBehavior, SmallInterfaceMode } from './options';

export interface HandwritingApiPayload {
  width: number;
  height: number;
  ink: [number[], number[], number[]][];
}

export interface WindowDisplayPayload {
  displayMode: DisplayMode;
  width: number;
  height: number;
  smallInterface: SmallInterfaceMode;
  smallInterfaceBehavior: SmallInterfaceBehavior;
  reopenAnchor?: string;
}

export interface WindowDisplayState {
  displayMode: DisplayMode;
  isBorderlessFloating: boolean;
  showCustomWindowBar?: boolean;
}

export interface SumikotoDesktopAPI {
  isDesktop: boolean;
  readSave: <T>(key: string) => Promise<T | null>;
  writeSave: (key: string, data: unknown) => Promise<boolean>;
  openDeckFileDialog: () => Promise<DeckFileOpenResult | null>;
  parseApkg: (payload: {
    filePath?: string;
    base64?: string;
    fileName?: string;
  }) => Promise<{ ok: true; data: ApkgParseResult } | { ok: false; error: string }>;
  saveExportFile: (payload: { defaultName: string; content: string }) => Promise<boolean>;
  setFullscreen: (value: boolean) => Promise<boolean>;
  isFullscreen: () => Promise<boolean>;
  setResolution: (width: number, height: number) => Promise<boolean>;
  applyWindowDisplay?: (payload: WindowDisplayPayload) => Promise<WindowDisplayState>;
  getWindowDisplay?: () => Promise<WindowDisplayState>;
  minimizeWindow?: () => Promise<boolean>;
  toggleFullscreen?: () => Promise<WindowDisplayState>;
  setPreventSleep: (enabled: boolean) => Promise<boolean>;
  recognizeHandwriting?: (payload: HandwritingApiPayload) => Promise<string[] | null>;
  aiFetch?: (payload: AiFetchPayload) => Promise<AiFetchResult>;
  aiStreamStart?: (payload: {
    streamId?: string;
    url: string;
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }) => Promise<{
    ok: boolean;
    streamId?: string;
    status?: number;
    statusText?: string;
    text?: string;
    error?: string;
  }>;
  aiStreamAbort?: (streamId: string) => Promise<boolean>;
  onAiStreamEvent?: (cb: (event: AiStreamEvent) => void) => () => void;
  ttsJa?: (text: string) => Promise<{ ok: boolean; dataUrl?: string; status?: number }>;
  ttsSpeak?: (
    text: string,
    lang?: 'ja' | 'es',
  ) => Promise<{ ok: boolean; dataUrl?: string; status?: number }>;
  lookupJaWordsBatch?: (
    words: string[],
  ) => Promise<{ ok: boolean; entries?: Record<string, { reading?: string; meaningEs: string }> }>;
  searchWeb?: (
    query: string,
    opts?: { maxResults?: number },
  ) => Promise<{ ok: boolean; results: AiWebSource[]; error?: string }>;
  readWebPages?: (
    urls: string[],
    query?: string,
  ) => Promise<{
    ok: boolean;
    pages: { url: string; title: string; domain: string; text: string }[];
  }>;
  transcribeAudio?: (payload: {
    audioBase64: string;
    mimeType?: string;
    hintLang?: AiLanguageMode;
    deckWordsJa?: string[];
  }) => Promise<SttTranscribeResult>;
  sttStreamChunk?: (payload: {
    pcm16Base64: string;
    hintLang?: AiLanguageMode;
    finalize?: boolean;
    channel?: 'mic' | 'screen_sub' | 'sys_ref' | 'practice';
  }) => Promise<SttStreamChunkResult>;
  sttStreamReset?: (
    channel?: 'mic' | 'screen_sub' | 'sys_ref' | 'practice',
  ) => Promise<{ ok: boolean; state?: string; word_detected?: boolean }>;
  canSilentSystemLoopback?: () => Promise<boolean>;
  sttSetConfig?: (payload: {
    quality?: AiSttQuality;
    deckWordsJa?: string[];
    hintLang?: AiLanguageMode;
    customModelPath?: string;
  }) => Promise<{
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
  pickSttModelDialog?: () => Promise<{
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
  inspectSttModelPath?: (rawPath: string) => Promise<{
    exists: boolean;
    isDirectory?: boolean;
    path: string;
    name?: string;
    sizeBytes?: number;
    hasModelFiles?: boolean;
    format?: 'ct2' | 'onnx' | 'mlx' | 'transformers' | 'ggml' | 'unknown';
    architecture?: string;
  }>;
  sttSetScreenContext?: (payload: {
    contextWords?: string[];
    recentLines?: string[];
  }) => Promise<{ ok: boolean }>;
  warmupStt?: () => Promise<{ ok: boolean; available?: boolean }>;
  listScreenSources?: () => Promise<{ id: string; name: string }[]>;
  selectScreenSource?: (sourceId: string | null) => Promise<boolean>;
  setSubtitleOverlayVisible?: (visible: boolean) => Promise<boolean>;
  updateSubtitleOverlay?: (payload: SubtitleOverlayPayload) => void;
  onSubtitleOverlayAction?: (
    cb: (action: 'prev' | 'next' | 'close' | `lookup:${string}`) => void,
  ) => () => void;
  discoverLocalAi?: (
    customBaseUrl?: string,
  ) => Promise<{ provider: 'ollama' | 'lmstudio'; baseUrl: string; models: string[] }[]>;
  openExternal?: (url: string) => Promise<boolean>;
  quitApp: () => Promise<void>;
}

declare global {
  interface Window {
    sumikotoAPI?: SumikotoDesktopAPI;
  }
}
