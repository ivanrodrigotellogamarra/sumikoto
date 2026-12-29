export type {
  AppOptions as GameOptions,
  CardOutcomeTelemetry,
  ContextFuriganaMode as KotobakoContextFurigana,
  DisplayMode,
  FontSizeOption,
  FuriganaDifficulty,
  HankoSealConfig,
  KanaAutoSubmitMode,
  KanaCategoryId,
  KanaFontStyle,
  KanaHistoryState,
  KanaPracticeSettings,
  KanaScriptMode,
  KanaSelectionState,
  KanaSessionRecord,
  KeyBindings,
  MaxAttemptsOption,
  OrderMode,
  PetalsIntensity,
  PracticeCard,
  PracticeInputMode as KotobakoInputMode,
  PracticeMode,
  Profile,
  RoundSize,
  SmallInterfaceBehavior,
  SmallInterfaceMode,
  SrsProgressMap,
  StudyPreferences,
  SumikotoDesktopAPI,
  TabletActionBindings,
  TabletActionId,
  TargetFps,
  VisualTheme,
  WordMasteryStatus,
  WordSrsEntry,
} from './app';

export interface WordEntry {
  id: string;
  kana: string;
  acceptedKana?: string[];
  kanji: string;
  commonKanji: boolean;
  romajiHints: string[];
  meaningEs: string;
  category: string;
  script: 'hiragana' | 'katakana';
}
