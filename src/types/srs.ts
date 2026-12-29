import type { PracticeMode } from './options';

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
