export type VisualTheme = 'sumie' | 'sumie_dark' | 'indigo_night' | 'sakura_warm' | 'pixel';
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
export type DeckScope = 'all' | 'core200' | 'extras' | 'concrete' | 'abstract' | 'homophones';
export type OrderMode = 'adaptive' | 'sequential' | 'shuffle';
export type RoundSize = 20 | 50 | 100 | 200 | 0;

export type TabletActionId =
  'confirmOk' | 'undoStroke' | 'clearCanvas' | 'backspaceChar' | 'clearAll' | 'skip';

export type TabletActionBindings = Record<TabletActionId, [string, string]>;

export interface KeyBindings {
  up: string;
  down: string;
  left: string;
  right: string;
  confirm: string;
  back: string;
}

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
