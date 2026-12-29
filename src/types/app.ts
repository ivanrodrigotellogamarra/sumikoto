import type { SceneMotif } from '../data/kotobakoWords';

export type VisualTheme =
  | 'sumie'
  | 'sumie_dark'
  | 'indigo_night'
  | 'sakura_warm'
  | 'pixel';
export type PracticeMode = 'word' | 'cloze' | 'sentence' | 'listening';
export type PracticeInputMode = 'keyboard' | 'tablet';
export type MaxAttemptsOption = 1 | 2 | 3 | 0; // 0 = ilimitados

export type PetalsIntensity = 'normal' | 'soft' | 'off';
export type CursorSize = 'small' | 'normal' | 'large';
export type DailyReviewCount = 10 | 20 | 30 | 40 | 50;
export type FuriganaDifficulty = 'always' | 'never' | 'unmastered' | 'custom';
export type ContextFuriganaMode = 'hover' | 'always' | 'off';
export type FontSizeOption = 'small' | 'medium' | 'large';
export type SmallInterfaceMode = 'none' | '16:9' | '4:3' | '5:4' | '16:10';
export type DisplayMode = 'fullscreen' | 'borderless' | 'windowed';
export type SmallInterfaceBehavior = 'keep_display' | 'switch_windowed' | 'borderless_fit';
export type TargetFps = 30 | 60 | 90;
export type ResolutionOption = '1280x720' | '1600x900' | '1920x1080' | '2560x1440';
export type DeckScope =
  | 'all'
  | 'core200'
  | 'extras'
  | 'concrete'
  | 'abstract'
  | 'homophones';
export type OrderMode = 'adaptive' | 'sequential' | 'shuffle';
export type RoundSize = 20 | 50 | 100 | 200 | 0;

export type TabletActionId =
  | 'confirmOk'
  | 'undoStroke'
  | 'clearCanvas'
  | 'backspaceChar'
  | 'clearAll'
  | 'skip';

export type TabletActionBindings = Record<TabletActionId, [string, string]>;

export interface KeyBindings {
  up: string;
  down: string;
  left: string;
  right: string;
  confirm: string;
  back: string;
}

export interface HankoSealConfig {
  glyph: string;
  color: string;
}

export type WordMasteryStatus = 'unknown' | 'learning' | 'trouble' | 'mastered';

export interface CardOutcomeTelemetry {
  wrongAttempts?: number;
  responseMs?: number;
  expectedCharCount?: number;
  isSentenceMode?: boolean;
  practiceMode?: PracticeMode;
  poolSize?: number;
  hasSentence?: boolean;
  blockCardIds?: string[];
  blockHasSentenceMap?: Record<string, boolean>;
  isTimeSrsReview?: boolean;
  isFirstEncounterIntro?: boolean;
}

export interface WordSrsEntry {
  wordId: string;
  status: Exclude<WordMasteryStatus, 'unknown'>;
  box: number;
  streak: number;
  correctCount: number;
  wrongCount: number;
  discoveredInGame: boolean;
  lastReviewedAt: string;
  nextReviewAt: string;
  // SRS adaptativo de corto/medio plazo medido en cantidad de palabras
  cardInterval?: number;
  dueAtStep?: number;
  difficulty?: number; // 0.15..1.0
  lapses?: number;
  cleanStreak?: number;
  avgResponseMs?: number;
  // Escalera de 5 niveles por modo + dominio por bloque de 5
  srsLevel?: number; // 0..5
  wordModeLevel?: number; // 0..5 (1 Palabra / Frase · 1 palabra)
  sentenceModeLevel?: number; // 0..5 (Oración completa)
  wordInterval?: number;
  sentenceInterval?: number;
  wordDueAtStep?: number;
  sentenceDueAtStep?: number;
  wordZeroFails?: number;
  sentenceZeroFails?: number;
  masteredFailCount?: number; // > 3 pierde Dominado
  // Graduación tras 3 aciertos limpios en Nivel 5 (15 palabras) -> Repaso SRS por tiempo estilo Wagotabi
  wordMaxClears?: number; // 0..3
  sentenceMaxClears?: number; // 0..3
  wordTimeSrs?: boolean;
  sentenceTimeSrs?: boolean;
  timeSrsStage?: number; // 0..7
  timeSrsDueAt?: string; // ISO timestamp
  timeSrsFailCount?: number; // 0..3 fallos consecutivos en Repaso SRS
  // Si ya se le mostró cómo se dice por primera vez en cada modo
  wordIntroSeen?: boolean;
  sentenceIntroSeen?: boolean;
}

export type SrsProgressMap = Record<string, WordSrsEntry>;

export interface StudyPreferences {
  practiceMode: PracticeMode;
  inputMode: PracticeInputMode;
  deckScope: DeckScope;
  orderMode: OrderMode;
  roundSize: RoundSize;
  showWordSelector: boolean;
  showKanaNote: boolean;
  showNuance: boolean;
  autoVoice: boolean;
  furigana: FuriganaDifficulty;
  contextFurigana: ContextFuriganaMode;
  maxAttempts: MaxAttemptsOption;
  hideAnswerCharCount: boolean;
  hideRomaji: boolean;
  dailyReviewWords: DailyReviewCount;
}

export interface Profile {
  id: string;
  name: string;
  seal: HankoSealConfig;
  createdAt: string;
  lastStudiedAt: string;
  learnedWords: string[];
  srsMap: SrsProgressMap;
  activeDeckId: string;
  studyStep?: number;
  studyPrefs?: Partial<StudyPreferences>;
}

export interface PracticeCard {
  id: string;
  rank: number;
  sourceGroup: 'core200' | 'context_extra' | 'custom';
  kana: string;
  acceptedKana?: string[];
  kanji: string;
  commonKanji: boolean;
  romajiHints: string[];
  meaningEs: string;
  category: string;
  script: 'hiragana' | 'katakana';
  wordKind: 'concrete' | 'abstract';
  usualKana: boolean;
  homophoneGroup?: string;
  nuanceEs?: string;
  contextBeforeJa: string;
  contextAfterJa: string;
  contextEs: string;
  fullSentenceJa?: string;
  fullSentenceEs?: string;
  customImageDataUrl?: string;
  customAudioDataUrl?: string;
  customAudioName?: string;
  customSentenceAudioDataUrl?: string;
  customSentenceAudioName?: string;
  grammarNoteEs?: string;
  sceneMotif?: SceneMotif;
  sceneVariant?: string;
}

export interface CustomDeck {
  id: string;
  name: string;
  description?: string;
  sourceFormat: 'apkg' | 'csv' | 'tsv' | 'json' | 'txt' | 'manual';
  createdAt: string;
  cards: PracticeCard[];
  grammarPoints?: GrammarPoint[];
}

export interface AppOptions {
  // I. Audio
  muted: boolean;
  voiceVolume: number;
  sfxVolume: number;
  musicVolume: number;

  // II. Controles
  keyBindings: KeyBindings;
  showKeyboardControls: boolean;
  cursorSize: CursorSize;
  scrollSensitivity: number;
  tabletUsePressure: boolean;
  tabletPressureSensitivity: number;
  tabletStrokeWidth: number;
  tabletSmoothing: number;
  tabletBindings: TabletActionBindings;

  // III. Dificultad
  furigana: FuriganaDifficulty;
  contextFurigana: ContextFuriganaMode;
  maxAttempts: MaxAttemptsOption;
  hideAnswerCharCount: boolean;
  hideRomaji: boolean;
  dailyReviewWords: DailyReviewCount;

  // IV. Accesibilidad
  disableScreenShake: boolean;
  disableFlashingEffects: boolean;
  disableTextAnimation: boolean;
  lightEffects: boolean;
  petalsIntensity: PetalsIntensity;
  fontSize: FontSizeOption;
  preventSleep: boolean;

  // V. Pantalla
  displayMode: DisplayMode;
  resolution: ResolutionOption;
  targetFps: TargetFps;
  smallInterface: SmallInterfaceMode;
  smallInterfaceBehavior: SmallInterfaceBehavior;
  brightness: number;

  // VI. Preferencias
  visualTheme: VisualTheme;
  practiceMode: PracticeMode;
  inputMode: PracticeInputMode;
  deckScope: DeckScope;
  orderMode: OrderMode;
  roundSize: RoundSize;
  showWordSelector: boolean;
  showKanaNote: boolean;
  showNuance: boolean;
  autoVoice: boolean;
}

export type ActiveModal =
  | null
  | 'practice'
  | 'srs_status'
  | 'kana'
  | 'kanji'
  | 'grammar'
  | 'ai_practice'
  | 'profiles'
  | 'progress'
  | 'options'
  | 'import';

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
export type AiSttQuality = 'fast' | 'medium' | 'deep';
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
  partial_text?: string;
  text?: string;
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

export interface ProfileBackupBundle {
  format: 'sumikoto-profile-backup';
  version: 1;
  exportedAt: string;
  profile: Profile;
  customDecks: CustomDeck[];
  kanaSettings: KanaPracticeSettings;
  kanaSelection: KanaSelectionState;
  kanaHistory: KanaHistoryState;
  kanjiSettings: KanjiPracticeSettings;
  kanjiProgress: KanjiProgressState;
  grammarProgress: GrammarProgressState;
  builtinSelection: string[];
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

export type GrammarCategoryId =
  | 'particulas_basicas'
  | 'particulas_alcance'
  | 'copula_base'
  | 'adjetivos'
  | 'verbos_tiempos'
  | 'conectores'
  | 'condicionales_mas';

export interface GrammarFormulaPart {
  text: string;
  highlight?: boolean;
}

export interface GrammarExample {
  annotatedJa: string;
  highlightTargets: string[];
  meaningEs: string;
  deckWordIds: string[];
}

export interface GrammarQuizItem {
  promptBeforeJa: string;
  promptAfterJa: string;
  meaningEs: string;
  options: string[];
  answer: string;
  explanationEs: string;
  deckWordIds: string[];
}

export interface GrammarPoint {
  id: string;
  category: GrammarCategoryId;
  badge: string;
  title: string;
  summaryEs: string;
  formula: GrammarFormulaPart[];
  explanationEs: string;
  tipEs?: string;
  examples: GrammarExample[];
  deckMatchRegex: string;
  quiz?: GrammarQuizItem;
  isCustomDeckPoint?: boolean;
}

export interface GrammarProgressState {
  studiedIds: string[];
}

export type KanjiOrderMode = 'sequential' | 'shuffle';

export interface KanjiPracticeSettings {
  showKanaReading: boolean;
  orderMode: KanjiOrderMode;
}

export interface KanjiProgressState {
  masteredWordIds: string[];
  drawnKanjiCounts: Record<string, number>;
  sessionsCompleted: number;
}

export type KanaScriptMode = 'hiragana' | 'katakana' | 'both';
export type KanaCategoryId = 'gojuon' | 'dakuon' | 'yoon' | 'dakuon_yoon';
export type KanaAutoSubmitMode = 'never' | 'correct' | 'always';
export type KanaFontStyle = 'sans' | 'serif' | 'random';

export interface KanaPracticeSettings {
  inputMode: PracticeInputMode;
  autoSubmit: KanaAutoSubmitMode;
  requeueWrong: boolean;
  showMismatchX: boolean;
  showProgressBar: boolean;
  confettiOnCorrect: boolean;
  fontStyle: KanaFontStyle;
  voicePronunciation: boolean;
}

export interface KanaSelectionState {
  script: KanaScriptMode;
  selectedIds: string[];
}

export interface KanaSessionRecord {
  id: string;
  timestamp: string;
  script: KanaScriptMode;
  accuracy: number;
  answered: number;
  total: number;
  durationMs: number;
  incorrectChars: string[];
}

export interface KanaHistoryState {
  sessions: KanaSessionRecord[];
  errorCounts: Record<string, number>;
}

export interface ApkgModelData {
  id: string;
  name: string;
  fields: string[];
  rows: string[][];
}

export interface ApkgParseResult {
  deckName: string;
  models: ApkgModelData[];
}

export interface DeckFileOpenResult {
  filePath: string;
  fileName: string;
  ext: string;
  base64?: string;
  text?: string;
}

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
}

export interface SubtitleOverlayPayload {
  text: string;
  segments: SubtitleOverlaySegment[];
  isLive: boolean;
  isRefining?: boolean;
  isRefined?: boolean;
  historyIndex: number;
  historyTotal: number;
  theme: VisualTheme;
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
    url: string;
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }) => Promise<{ ok: boolean; streamId?: string; status?: number; statusText?: string; text?: string; error?: string }>;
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
  }) => Promise<{ ok: boolean; quality?: AiSttQuality; model?: string; error?: string }>;
  sttSetScreenContext?: (payload: {
    contextWords?: string[];
    recentLines?: string[];
  }) => Promise<{ ok: boolean }>;
  warmupStt?: () => Promise<{ ok: boolean; available?: boolean }>;
  listScreenSources?: () => Promise<{ id: string; name: string }[]>;
  selectScreenSource?: (sourceId: string | null) => Promise<boolean>;
  setSubtitleOverlayVisible?: (visible: boolean) => Promise<boolean>;
  updateSubtitleOverlay?: (payload: SubtitleOverlayPayload) => void;
  onSubtitleOverlayAction?: (cb: (action: 'prev' | 'next' | 'close') => void) => () => void;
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
