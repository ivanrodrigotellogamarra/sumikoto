import type { VisualTheme } from './options';

export type AiProviderId =
  | 'gemini'
  | 'openai'
  | 'openrouter'
  | 'groq'
  | 'anthropic'
  | 'deepseek'
  | 'xai'
  | 'mistral'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

export type AiVoiceProvider = 'native' | 'gemini_tts' | 'openai_tts' | 'kokoro_local';
export type AiScriptDisplay = 'kana' | 'furigana' | 'kanji';
export type AiLanguageMode = 'jp_only' | 'mixed' | 'es_only';
export type AiAutoRoutePool = 'all' | 'free' | 'paid' | 'local';
export type AiModelFilterId = 'all' | 'local' | 'free' | 'paid' | 'no_train' | 'vision';
export type AiModelPricingTier = 'local' | 'free' | 'free_tier' | 'paid';
export type AiModelPrivacyTier = 'no_train' | 'may_train_free' | 'zdr_varies';

export interface AiDiscoveredModel {
  id: string;
  displayName?: string;
  inputPricePer1M?: number;
  outputPricePer1M?: number;
  isFreeLive?: boolean;
  supportsVision?: boolean;
  contextWindow?: number;
}

export interface CustomAiProviderEntry {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  models: AiDiscoveredModel[];
  privacyNote?: string;
  pricingHint?: 'free' | 'free_tier' | 'paid' | 'local';
  keyUrl?: string;
}
export type AiSttQuality =
  | 'auto'
  | 'cohere_nano'
  | 'cohere'
  | 'qwen3_asr'
  | 'qwen3_asr_large'
  | 'voxtral'
  | 'anime_whisper'
  | 'kotoba'
  | 'parakeet_es'
  | 'turbo'
  | 'medium'
  | 'fast'
  | 'deep';
export type AiThinkingLevel = 'low' | 'medium' | 'high' | 'ultra';

export interface AiResearchTrace {
  rounds: number;
  queries: string[];
  pagesRead: number;
  stageLabel?: string;
}

export interface SttTranscribeResult {
  ok: boolean;
  text: string;
  language?: 'es' | 'ja' | string;
  ignored?: boolean;
  reason?: string;
  engine?: string;
  error?: string;
}

export interface SttStreamChunkResult {
  ok: boolean;
  state: 'idle' | 'hearing_words' | 'final';
  word_detected?: boolean;
  in_speech?: boolean;
  vad_prob?: number;
  music_detected?: boolean;
  partial_text?: string;
  kana_hint?: string;
  text?: string;
  ended_sentence?: boolean;
  language?: string;
  ignored?: boolean;
  echo_blocked?: boolean;
  reason?: string;
  error?: string;
}

export interface AiConfig {
  provider: AiProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  voiceProvider: AiVoiceProvider;
  voiceName: string;
  kokoroUrl: string;
  scriptDisplay: AiScriptDisplay;
  languageMode: AiLanguageMode;
  sttQuality: AiSttQuality;
  thinkingLevel: AiThinkingLevel;
  autoTeachUnknown: boolean;
  callHandsFree: boolean;
  noiseSuppression: boolean;
  autoSpeakChat: boolean;
  webSearchEnabled: boolean;
  targetResponseWords: number;
  speechRate: number;
  apiKeysByProvider?: Partial<Record<AiProviderId, string>>;
  modelsByProvider?: Partial<Record<AiProviderId, AiDiscoveredModel[]>>;
  localUrlsByProvider?: Partial<Record<'ollama' | 'lmstudio' | 'custom', string>>;
  autoRouteEnabled?: boolean;
  autoRoutePool?: AiAutoRoutePool;
  customProviders?: CustomAiProviderEntry[];
  activeCustomProviderId?: string;
  customSttModelPath?: string;
  customSttModelLabel?: string;
  customSttModelTier?: 'fast' | 'medium' | 'high';
  customSttModelSizeMb?: number;
}

export interface AiWebSource {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
  publishedAt?: string;
}

export interface AiTurnMetrics {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  costUsd: number;
  isLocal?: boolean;
  isEstimated?: boolean;
  modelId?: string;
  provider?: AiProviderId;
}

export interface AiModelQuotaInfo {
  contextWindow: number;
  inputPricePer1M: number;
  outputPricePer1M: number;
  isLocal: boolean;
  accountRemainingUsd?: number | null;
  accountLimitUsd?: number | null;
  source: 'live' | 'catalog';
}

export interface AiChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  annotatedJa: string;
  translationEs?: string;
  feedbackEs?: string;
  heardJa?: string;
  pronunciationScore?: number;
  pronunciationFeedbackEs?: string;
  matchedCardIds?: string[];
  newlyDiscoveredIds?: string[];
  isDemo?: boolean;
  metrics?: AiTurnMetrics;
  webSources?: AiWebSource[];
  webSearchQuery?: string;
  wordCount?: number;
  targetWordCount?: number;
  researchTrace?: AiResearchTrace;
}

export interface AiChatSession {
  id: string;
  title: string;
  deckId: string;
  updatedAt: string;
  messages: AiChatMessageRecord[];
}

export interface AiFetchPayload {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  bodyBase64?: string;
  timeoutMs?: number;
  responseType?: 'text' | 'base64';
}

export interface AiFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  text?: string;
  base64?: string;
  contentType?: string;
  error?: string;
}

export interface AiStreamEvent {
  streamId: string;
  type: 'chunk' | 'end' | 'error';
  text?: string;
  error?: string;
}

export interface SubtitleOverlaySegment {
  text: string;
  reading?: string;
  meaningEs?: string;
  hasKanji: boolean;
  isWord: boolean;
  isParticle?: boolean;
  isGrammar?: boolean;
  needsLookup?: boolean;
  isLiveKana?: boolean;
  isLiveDraft?: boolean;
}

export interface SubtitleOverlayPayload {
  text: string;
  segments: SubtitleOverlaySegment[];
  previousText?: string;
  previousSegments?: SubtitleOverlaySegment[];
  isLive: boolean;
  isRefining?: boolean;
  isRefined?: boolean;
  historyIndex: number;
  historyTotal: number;
  theme: VisualTheme;
  statusNote?: string;
  aiStatusLabel?: string;
  audioActive?: boolean;
  isMusic?: boolean;
}

export interface SubtitleHistoryLine {
  id: string;
  textJa: string;
  capturedAt: string;
  refined?: boolean;
}

export interface SubtitleHistorySession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  sourceLabel?: string;
  lines: SubtitleHistoryLine[];
}
