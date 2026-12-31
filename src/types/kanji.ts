export type KanjiOrderMode = 'sequential' | 'shuffle';
export type KanjiPracticeMode = 'single' | 'word' | 'sentence';

export interface KanjiPracticeSettings {
  showKanaReading: boolean;
  orderMode: KanjiOrderMode;
  practiceMode?: KanjiPracticeMode;
}

export interface KanjiModeStats {
  wordsCompleted: number;
  kanjisDrawn: number;
  sessionsCompleted: number;
  bestStreak: number;
}

export interface KanjiProgressState {
  masteredWordIds: string[];
  drawnKanjiCounts: Record<string, number>;
  sessionsCompleted: number;
  byMode?: Partial<Record<KanjiPracticeMode, KanjiModeStats>>;
}
