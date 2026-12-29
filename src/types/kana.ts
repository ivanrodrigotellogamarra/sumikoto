import type { PracticeInputMode } from './options';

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
