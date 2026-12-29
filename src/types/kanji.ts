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
