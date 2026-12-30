import { clamp } from '../shared/math';
import type {
  CardOutcomeTelemetry,
  SrsProgressMap,
  WordMasteryStatus,
  WordSrsEntry,
} from '../types/game';

/**
 * Escalera SRS por cantidad de palabras:
 * - Máximo dinámico: min(15, max(1, tamañoLista - 1))
 * - 5 aciertos limpios (0 errores, 0 intentos extra) para alcanzar el nivel 5.
 *   En listas de 16+ palabras los peldaños son exactamente: 3 -> 6 -> 9 -> 12 -> 15.
 * - Al fallar (o necesitar intentos extra), baja 1 peldaño directo: 15 -> 12 -> 9 -> 6 -> 3 -> 2 -> 1.
 * - Dominado requiere nivel 5 en 1 Palabra + Oración completa (si la tarjeta tiene oración)
 *   para TODAS las tarjetas del bloque de 5.
 * - Una tarjeta ya Dominada tolera hasta 3 fallos (baja intervalo para repasar más seguido)
 *   y recién pierde Dominado al 4.º fallo (`masteredFailCount > 3`).
 */
export const MAX_SRS_LEVEL = 5;
export const SRS_LEVEL_STEP = 3;
export const MAX_INTERVAL_CAP = 15;
export const MAX_LEVEL_CLEARS_TO_TIME_SRS = 3;
export const MASTERED_MAX_FORGIVEN_FAILS = 3;
export const TIME_SRS_MAX_CONSECUTIVE_FAILS = 3;

export const TIME_SRS_INTERVALS_MS: readonly number[] = [
  24 * 60 * 60 * 1000,       // 0: 1 día
  3 * 24 * 60 * 60 * 1000,   // 1: 3 días
  7 * 24 * 60 * 60 * 1000,   // 2: 7 días
  14 * 24 * 60 * 60 * 1000,  // 3: 14 días
  30 * 24 * 60 * 60 * 1000,  // 4: 30 días
  60 * 24 * 60 * 60 * 1000,  // 5: 60 días
  120 * 24 * 60 * 60 * 1000, // 6: 120 días
  240 * 24 * 60 * 60 * 1000, // 7: 240 días
];

export const TIME_SRS_RETRY_FAIL_MS: readonly number[] = [
  10 * 60 * 1000,            // Fallo 1: 10 min
  4 * 60 * 60 * 1000,        // Fallo 2: 4 h
];

/** Respaldo legado en ms para compatibilidad con perfiles antiguos. */
export const BOX_INTERVAL_MS: readonly number[] = [
  10 * 60 * 1000,
  4 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000,
  3 * 24 * 60 * 60 * 1000,
  7 * 24 * 60 * 60 * 1000,
  14 * 24 * 60 * 60 * 1000,
  30 * 24 * 60 * 60 * 1000,
];

export type RecallGrade = 'again' | 'hard' | 'good' | 'easy';

export interface MasteryStats {
  mastered: number;
  learning: number;
  trouble: number;
  unknown: number;
  learnedTotal: number;
  totalPoolSize: number;
  dueNow: number;
  dueWordIds: string[];
  practiceWordIds: string[];
}

export function computeMaxInterval(poolSize?: number): number {
  if (typeof poolSize === 'number' && Number.isFinite(poolSize) && poolSize > 0) {
    return Math.min(MAX_INTERVAL_CAP, Math.max(1, Math.round(poolSize) - 1));
  }
  return MAX_INTERVAL_CAP;
}

export function computeIntervalForLevel(
  level: number,
  poolSize?: number,
  zeroLevelFails = 0,
): number {
  const maxInt = computeMaxInterval(poolSize);
  const lvl = clamp(Math.round(level), 0, MAX_SRS_LEVEL);

  if (lvl >= MAX_SRS_LEVEL) return maxInt;

  if (maxInt === MAX_INTERVAL_CAP) {
    if (lvl >= 1) return lvl * SRS_LEVEL_STEP; // 3, 6, 9, 12, 15
    return zeroLevelFails >= 2 ? 1 : 2; // 2 -> 1
  }

  const minStep = maxInt >= 3 ? 2 : 1;
  if (lvl === 0) {
    if (maxInt >= 5) return zeroLevelFails >= 2 ? 1 : 2;
    return minStep;
  }

  const minLvl1 = maxInt >= 5 ? 3 : minStep;
  const maxBelowTop = maxInt >= 3 ? maxInt - 1 : maxInt;
  const t = (lvl - 1) / (MAX_SRS_LEVEL - 1);
  return clamp(Math.round(minLvl1 + t * (maxInt - minLvl1)), minLvl1, maxBelowTop);
}

export function isCardInTimeSrsForMode(
  entry: WordSrsEntry | undefined,
  practiceMode: 'word' | 'cloze' | 'sentence' | 'listening' = 'word',
): boolean {
  if (!entry) return false;
  return practiceMode === 'sentence'
    ? Boolean(entry.sentenceTimeSrs)
    : Boolean(entry.wordTimeSrs);
}

export function isCardInAnyTimeSrs(entry: WordSrsEntry | undefined): boolean {
  return Boolean(entry && (entry.wordTimeSrs || entry.sentenceTimeSrs));
}

export function formatShortWaitDuration(msRemaining: number): string {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) return 'Ahora';
  const totalSec = Math.ceil(msRemaining / 1000);
  if (totalSec < 60) return `En ${totalSec} s`;
  const totalMin = Math.ceil(msRemaining / 60000);
  if (totalMin < 60) return `En ${totalMin} min`;
  const totalHr = Math.ceil(msRemaining / 3600000);
  if (totalHr < 24) return `En ${totalHr} h`;
  const totalDays = Math.round(msRemaining / (24 * 3600000));
  return totalDays === 1 ? 'En 1 día' : `En ${totalDays} días`;
}

export interface TimeSrsSummary {
  totalInTimeSrs: number;
  dueIds: string[];
  dueCount: number;
  nextDueAtMs: number | null;
  countdownLabel: string;
}

export function computeTimeSrsSummary(
  srsMap: SrsProgressMap | undefined,
  validWordIds?: Set<string>,
  nowMs = Date.now(),
): TimeSrsSummary {
  const map = srsMap ?? {};
  const dueEntries: { id: string; dueMs: number }[] = [];
  let totalInTimeSrs = 0;
  let nextDueAtMs: number | null = null;

  for (const [id, entry] of Object.entries(map)) {
    if (validWordIds && !validWordIds.has(id)) continue;
    if (!isCardInAnyTimeSrs(entry)) continue;
    totalInTimeSrs += 1;
    const dueMs = Date.parse(entry.timeSrsDueAt || entry.nextReviewAt || '');
    if (!Number.isFinite(dueMs) || dueMs <= nowMs) {
      dueEntries.push({ id, dueMs: Number.isFinite(dueMs) ? dueMs : 0 });
    } else if (nextDueAtMs === null || dueMs < nextDueAtMs) {
      nextDueAtMs = dueMs;
    }
  }

  dueEntries.sort((a, b) => a.dueMs - b.dueMs);
  const dueIds = dueEntries.map((e) => e.id);
  const countdownLabel =
    dueIds.length > 0
      ? `${dueIds.length} pendientes`
      : nextDueAtMs !== null
        ? formatShortWaitDuration(nextDueAtMs - nowMs)
        : '0 en SRS';

  return {
    totalInTimeSrs,
    dueIds,
    dueCount: dueIds.length,
    nextDueAtMs,
    countdownLabel,
  };
}

export function isCardMaxReady(
  entry: WordSrsEntry | undefined,
  hasSentence = true,
): boolean {
  if (!entry) return false;
  const wordOk =
    Boolean(entry.wordTimeSrs) || (entry.wordModeLevel ?? 0) >= MAX_SRS_LEVEL;
  if (!hasSentence) return wordOk;
  const sentOk =
    Boolean(entry.sentenceTimeSrs) || (entry.sentenceModeLevel ?? 0) >= MAX_SRS_LEVEL;
  return wordOk && sentOk;
}

function legacyDefaultsForStatus(
  status: Exclude<WordMasteryStatus, 'unknown'>,
  fallbackStep: number,
): { cardInterval: number; dueAtStep: number; difficulty: number; wordLevel: number; sentenceLevel: number } {
  if (status === 'trouble') {
    return { cardInterval: 2, dueAtStep: fallbackStep, difficulty: 0.78, wordLevel: 0, sentenceLevel: 0 };
  }
  if (status === 'mastered') {
    return {
      cardInterval: MAX_INTERVAL_CAP,
      dueAtStep: fallbackStep + MAX_INTERVAL_CAP,
      difficulty: 0.25,
      wordLevel: MAX_SRS_LEVEL,
      sentenceLevel: MAX_SRS_LEVEL,
    };
  }
  return { cardInterval: SRS_LEVEL_STEP, dueAtStep: fallbackStep + SRS_LEVEL_STEP, difficulty: 0.48, wordLevel: 1, sentenceLevel: 0 };
}

export function normalizeSrsMap(raw: unknown, fallbackStep = 0): SrsProgressMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const safeStep = Number.isFinite(fallbackStep) ? Math.max(0, Math.round(fallbackStep)) : 0;
  const out: SrsProgressMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const v = val as Partial<WordSrsEntry>;
    const status: Exclude<WordMasteryStatus, 'unknown'> =
      v.status === 'mastered' || v.status === 'learning' || v.status === 'trouble'
        ? v.status
        : 'learning';
    const legacy = legacyDefaultsForStatus(status, safeStep);
    const wrongCount =
      typeof v.wrongCount === 'number' && Number.isFinite(v.wrongCount)
        ? Math.max(0, Math.round(v.wrongCount))
        : 0;
    const streak =
      typeof v.streak === 'number' && Number.isFinite(v.streak)
        ? Math.max(0, Math.round(v.streak))
        : 0;

    const cardInterval =
      typeof v.cardInterval === 'number' && Number.isFinite(v.cardInterval)
        ? clamp(Math.round(v.cardInterval), 1, MAX_INTERVAL_CAP)
        : legacy.cardInterval;
    const maxDueCap = safeStep + MAX_INTERVAL_CAP;
    const dueAtStep =
      typeof v.dueAtStep === 'number' && Number.isFinite(v.dueAtStep)
        ? Math.min(maxDueCap, Math.max(0, Math.round(v.dueAtStep)))
        : legacy.dueAtStep;

    const inferredWordLevel =
      status === 'mastered'
        ? MAX_SRS_LEVEL
        : status === 'trouble'
          ? clamp(Math.floor(cardInterval / SRS_LEVEL_STEP), 0, 3)
          : clamp(Math.max(1, Math.round(cardInterval / SRS_LEVEL_STEP)), 1, 4);

    const wordModeLevel =
      typeof v.wordModeLevel === 'number' && Number.isFinite(v.wordModeLevel)
        ? clamp(Math.round(v.wordModeLevel), 0, MAX_SRS_LEVEL)
        : inferredWordLevel;
    const sentenceModeLevel =
      typeof v.sentenceModeLevel === 'number' && Number.isFinite(v.sentenceModeLevel)
        ? clamp(Math.round(v.sentenceModeLevel), 0, MAX_SRS_LEVEL)
        : legacy.sentenceLevel;
    const srsLevel =
      typeof v.srsLevel === 'number' && Number.isFinite(v.srsLevel)
        ? clamp(Math.round(v.srsLevel), 0, MAX_SRS_LEVEL)
        : Math.min(wordModeLevel, sentenceModeLevel);

    const correctCount =
      typeof v.correctCount === 'number' && Number.isFinite(v.correctCount)
        ? Math.max(0, Math.round(v.correctCount))
        : 0;
    const wordIntroSeen =
      typeof v.wordIntroSeen === 'boolean'
        ? v.wordIntroSeen
        : Boolean(
            correctCount > 0 ||
              wrongCount > 0 ||
              wordModeLevel > 0 ||
              status === 'mastered' ||
              status === 'trouble',
          );
    const sentenceIntroSeen =
      typeof v.sentenceIntroSeen === 'boolean'
        ? v.sentenceIntroSeen
        : Boolean(
            sentenceModeLevel > 0 ||
              v.sentenceDueAtStep !== undefined ||
              v.sentenceTimeSrs ||
              status === 'mastered',
          );

    out[key] = {
      wordId: typeof v.wordId === 'string' && v.wordId ? v.wordId : key,
      status,
      box:
        typeof v.box === 'number' && Number.isFinite(v.box)
          ? Math.max(0, Math.min(6, Math.round(v.box)))
          : status === 'mastered'
            ? 6
            : wordModeLevel,
      streak,
      correctCount,
      wrongCount,
      discoveredInGame: Boolean(v.discoveredInGame),
      lastReviewedAt:
        typeof v.lastReviewedAt === 'string' ? v.lastReviewedAt : new Date().toISOString(),
      nextReviewAt:
        typeof v.nextReviewAt === 'string' ? v.nextReviewAt : new Date().toISOString(),
      cardInterval,
      dueAtStep,
      difficulty:
        typeof v.difficulty === 'number' && Number.isFinite(v.difficulty)
          ? clamp(Number(v.difficulty.toFixed(3)), 0.15, 1.0)
          : legacy.difficulty,
      lapses:
        typeof v.lapses === 'number' && Number.isFinite(v.lapses)
          ? Math.max(0, Math.round(v.lapses))
          : status === 'trouble'
            ? Math.max(1, wrongCount)
            : 0,
      cleanStreak:
        typeof v.cleanStreak === 'number' && Number.isFinite(v.cleanStreak)
          ? Math.max(0, Math.round(v.cleanStreak))
          : status === 'trouble'
            ? 0
            : streak,
      avgResponseMs:
        typeof v.avgResponseMs === 'number' && Number.isFinite(v.avgResponseMs) && v.avgResponseMs > 0
          ? Math.round(v.avgResponseMs)
          : undefined,
      srsLevel,
      wordModeLevel,
      sentenceModeLevel,
      wordInterval:
        typeof v.wordInterval === 'number' && Number.isFinite(v.wordInterval)
          ? clamp(Math.round(v.wordInterval), 1, MAX_INTERVAL_CAP)
          : cardInterval,
      sentenceInterval:
        typeof v.sentenceInterval === 'number' && Number.isFinite(v.sentenceInterval)
          ? clamp(Math.round(v.sentenceInterval), 1, MAX_INTERVAL_CAP)
          : undefined,
      wordDueAtStep:
        typeof v.wordDueAtStep === 'number' && Number.isFinite(v.wordDueAtStep)
          ? Math.min(maxDueCap, Math.max(0, Math.round(v.wordDueAtStep)))
          : dueAtStep,
      sentenceDueAtStep:
        typeof v.sentenceDueAtStep === 'number' && Number.isFinite(v.sentenceDueAtStep)
          ? Math.min(maxDueCap, Math.max(0, Math.round(v.sentenceDueAtStep)))
          : undefined,
      wordZeroFails:
        typeof v.wordZeroFails === 'number' && Number.isFinite(v.wordZeroFails)
          ? Math.max(0, Math.round(v.wordZeroFails))
          : 0,
      sentenceZeroFails:
        typeof v.sentenceZeroFails === 'number' && Number.isFinite(v.sentenceZeroFails)
          ? Math.max(0, Math.round(v.sentenceZeroFails))
          : 0,
      masteredFailCount:
        typeof v.masteredFailCount === 'number' && Number.isFinite(v.masteredFailCount)
          ? Math.max(0, Math.round(v.masteredFailCount))
          : 0,
      wordMaxClears:
        typeof v.wordMaxClears === 'number' && Number.isFinite(v.wordMaxClears)
          ? clamp(Math.round(v.wordMaxClears), 0, MAX_LEVEL_CLEARS_TO_TIME_SRS)
          : 0,
      sentenceMaxClears:
        typeof v.sentenceMaxClears === 'number' && Number.isFinite(v.sentenceMaxClears)
          ? clamp(Math.round(v.sentenceMaxClears), 0, MAX_LEVEL_CLEARS_TO_TIME_SRS)
          : 0,
      wordTimeSrs: Boolean(v.wordTimeSrs),
      sentenceTimeSrs: Boolean(v.sentenceTimeSrs),
      timeSrsStage:
        typeof v.timeSrsStage === 'number' && Number.isFinite(v.timeSrsStage)
          ? clamp(Math.round(v.timeSrsStage), 0, TIME_SRS_INTERVALS_MS.length - 1)
          : 0,
      timeSrsDueAt:
        typeof v.timeSrsDueAt === 'string' && v.timeSrsDueAt ? v.timeSrsDueAt : undefined,
      timeSrsFailCount:
        typeof v.timeSrsFailCount === 'number' && Number.isFinite(v.timeSrsFailCount)
          ? clamp(Math.round(v.timeSrsFailCount), 0, TIME_SRS_MAX_CONSECUTIVE_FAILS)
          : 0,
      wordIntroSeen,
      sentenceIntroSeen,
    };
  }
  return out;
}

export function isFirstEncounterInMode(
  entry: WordSrsEntry | undefined,
  isSentenceMode: boolean,
): boolean {
  if (!entry) return true;
  if (isSentenceMode) {
    if (
      entry.sentenceIntroSeen === true ||
      (entry.sentenceModeLevel ?? 0) > 0 ||
      Boolean(entry.sentenceTimeSrs) ||
      entry.status === 'mastered'
    ) {
      return false;
    }
    if (entry.sentenceIntroSeen === false) return true;
    return entry.sentenceDueAtStep === undefined;
  }
  if (
    entry.wordIntroSeen === true ||
    (entry.wordModeLevel ?? 0) > 0 ||
    Boolean(entry.wordTimeSrs) ||
    entry.status === 'mastered' ||
    (entry.correctCount ?? 0) > 0 ||
    (entry.wrongCount ?? 0) > 0
  ) {
    return false;
  }
  return true;
}

export function discoverWordInSrs(
  map: SrsProgressMap,
  wordId: string,
  nowIso = new Date().toISOString(),
  currentStep = 0,
): SrsProgressMap {
  const existing = map[wordId];
  if (existing) {
    if (existing.discoveredInGame) return map;
    return {
      ...map,
      [wordId]: { ...existing, discoveredInGame: true },
    };
  }
  const step = Math.max(0, Math.round(currentStep));
  return {
    ...map,
    [wordId]: {
      wordId,
      status: 'learning',
      box: 0,
      streak: 0,
      correctCount: 0,
      wrongCount: 0,
      discoveredInGame: true,
      lastReviewedAt: nowIso,
      nextReviewAt: nowIso,
      cardInterval: 2,
      dueAtStep: step,
      difficulty: 0.5,
      lapses: 0,
      cleanStreak: 0,
      srsLevel: 0,
      wordModeLevel: 0,
      sentenceModeLevel: 0,
      wordInterval: 2,
      wordDueAtStep: step,
      wordZeroFails: 0,
      sentenceZeroFails: 0,
      masteredFailCount: 0,
      wordIntroSeen: false,
      sentenceIntroSeen: false,
    },
  };
}

export function classifyRecallGrade(
  isCorrect: boolean,
  telemetry?: CardOutcomeTelemetry,
): RecallGrade {
  if (!isCorrect) return 'again';
  if ((telemetry?.wrongAttempts ?? 0) > 0) return 'hard';
  return 'good';
}

export function recordSrsOutcome(
  map: SrsProgressMap,
  wordId: string,
  isCorrect: boolean,
  discoveredInGame = false,
  nowIso = new Date().toISOString(),
  currentStep = 0,
  telemetry?: CardOutcomeTelemetry,
): SrsProgressMap {
  const nowMs = Date.parse(nowIso);
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const safeStep = Number.isFinite(currentStep) ? Math.max(0, Math.round(currentStep)) : 0;
  const nextStep = Math.max(1, safeStep + 1);
  const prev = map[wordId];

  const isSentence =
    telemetry?.practiceMode === 'sentence' || Boolean(telemetry?.isSentenceMode);
  const poolSize = telemetry?.poolSize;
  const hasSentence = telemetry?.hasSentence !== false;
  const wrongAttempts = telemetry?.wrongAttempts ?? 0;
  const hasError = !isCorrect || wrongAttempts > 0;

  const prevDiff = prev?.difficulty ?? 0.5;
  const prevLapses = prev?.lapses ?? 0;
  const prevClean = prev?.cleanStreak ?? 0;
  const prevWordLevel = prev?.wordModeLevel ?? 0;
  const prevSentenceLevel = prev?.sentenceModeLevel ?? 0;
  const prevWordZeroFails = prev?.wordZeroFails ?? 0;
  const prevSentenceZeroFails = prev?.sentenceZeroFails ?? 0;
  const prevWordMaxClears = prev?.wordMaxClears ?? 0;
  const prevSentenceMaxClears = prev?.sentenceMaxClears ?? 0;
  const prevWordTimeSrs = Boolean(prev?.wordTimeSrs);
  const prevSentenceTimeSrs = Boolean(prev?.sentenceTimeSrs);
  const prevTimeStage = clamp(prev?.timeSrsStage ?? 0, 0, TIME_SRS_INTERVALS_MS.length - 1);
  const prevTimeFails = prev?.timeSrsFailCount ?? 0;
  const prevBucketLevel = isSentence ? prevSentenceLevel : prevWordLevel;
  const prevZeroFails = isSentence ? prevSentenceZeroFails : prevWordZeroFails;

  const responseMs =
    typeof telemetry?.responseMs === 'number' &&
    Number.isFinite(telemetry.responseMs) &&
    telemetry.responseMs > 0
      ? Math.round(telemetry.responseMs)
      : undefined;

  const avgResponseMs =
    responseMs === undefined
      ? prev?.avgResponseMs
      : prev?.avgResponseMs
        ? Math.round(prev.avgResponseMs * 0.65 + responseMs * 0.35)
        : responseMs;

  // Rama dedicada: sesión de REPASO SRS por tiempo estilo Wagotabi
  if (telemetry?.isTimeSrsReview) {
    const nextCorrect = (prev?.correctCount ?? 0) + (isCorrect ? 1 : 0);
    const nextWrong =
      (prev?.wrongCount ?? 0) + (!isCorrect ? 1 : 0) + (wrongAttempts > 0 ? wrongAttempts : 0);
    const nextStreak = hasError ? 0 : (prev?.streak ?? 0) + 1;

    if (!hasError) {
      const nextStage = Math.min(TIME_SRS_INTERVALS_MS.length - 1, prevTimeStage + 1);
      const nextDueIso = new Date(safeNowMs + TIME_SRS_INTERVALS_MS[nextStage]).toISOString();
      const updatedEntry: WordSrsEntry = {
        wordId,
        status: 'mastered',
        box: 6,
        streak: nextStreak,
        correctCount: nextCorrect,
        wrongCount: nextWrong,
        discoveredInGame: Boolean(prev?.discoveredInGame || discoveredInGame),
        lastReviewedAt: nowIso,
        nextReviewAt: nextDueIso,
        cardInterval: computeIntervalForLevel(MAX_SRS_LEVEL, poolSize),
        dueAtStep: nextStep + computeIntervalForLevel(MAX_SRS_LEVEL, poolSize),
        difficulty: clamp(Number((prevDiff - 0.06).toFixed(3)), 0.15, 1.0),
        lapses: prevLapses,
        cleanStreak: prevClean + 1,
        avgResponseMs,
        srsLevel: MAX_SRS_LEVEL,
        wordModeLevel: Math.max(prevWordLevel, MAX_SRS_LEVEL),
        sentenceModeLevel: prevSentenceTimeSrs
          ? Math.max(prevSentenceLevel, MAX_SRS_LEVEL)
          : prevSentenceLevel,
        wordInterval: computeIntervalForLevel(MAX_SRS_LEVEL, poolSize),
        sentenceInterval: prev?.sentenceInterval,
        wordDueAtStep: prev?.wordDueAtStep,
        sentenceDueAtStep: prev?.sentenceDueAtStep,
        wordZeroFails: 0,
        sentenceZeroFails: 0,
        masteredFailCount: 0,
        wordMaxClears: prevWordTimeSrs ? MAX_LEVEL_CLEARS_TO_TIME_SRS : prevWordMaxClears,
        sentenceMaxClears: prevSentenceTimeSrs
          ? MAX_LEVEL_CLEARS_TO_TIME_SRS
          : prevSentenceMaxClears,
        wordTimeSrs: prevWordTimeSrs || !prevSentenceTimeSrs,
        sentenceTimeSrs: prevSentenceTimeSrs,
        timeSrsStage: nextStage,
        timeSrsDueAt: nextDueIso,
        timeSrsFailCount: 0,
        wordIntroSeen: isSentence ? Boolean(prev?.wordIntroSeen) : true,
        sentenceIntroSeen: isSentence ? true : Boolean(prev?.sentenceIntroSeen),
      };
      return { ...map, [wordId]: updatedEntry };
    }

    // Error dentro de Repaso SRS por tiempo: 1-2 fallos reintenta más rápido; 3.º seguido degrada a bloques cortos (Nivel 4 · 12 pal.)
    const nextFails = prevTimeFails + 1;
    if (nextFails >= TIME_SRS_MAX_CONSECUTIVE_FAILS) {
      const demoteLevel = 4;
      const demoteInt = computeIntervalForLevel(demoteLevel, poolSize);
      const demoteDueStep = nextStep + demoteInt;
      const updatedEntry: WordSrsEntry = {
        wordId,
        status: 'trouble',
        box: demoteLevel,
        streak: 0,
        correctCount: nextCorrect,
        wrongCount: nextWrong,
        discoveredInGame: Boolean(prev?.discoveredInGame || discoveredInGame),
        lastReviewedAt: nowIso,
        nextReviewAt: new Date(safeNowMs + BOX_INTERVAL_MS[0]).toISOString(),
        cardInterval: demoteInt,
        dueAtStep: demoteDueStep,
        difficulty: clamp(Number((prevDiff + 0.16).toFixed(3)), 0.15, 1.0),
        lapses: prevLapses + 1,
        cleanStreak: 0,
        avgResponseMs,
        srsLevel: demoteLevel,
        wordModeLevel: Math.min(prevWordLevel || demoteLevel, demoteLevel),
        sentenceModeLevel: prevSentenceTimeSrs
          ? Math.min(prevSentenceLevel || demoteLevel, demoteLevel)
          : prevSentenceLevel,
        wordInterval: demoteInt,
        sentenceInterval: prevSentenceTimeSrs ? demoteInt : prev?.sentenceInterval,
        wordDueAtStep: demoteDueStep,
        sentenceDueAtStep: prevSentenceTimeSrs ? demoteDueStep : prev?.sentenceDueAtStep,
        wordZeroFails: 0,
        sentenceZeroFails: 0,
        masteredFailCount: 0,
        wordMaxClears: 0,
        sentenceMaxClears: 0,
        wordTimeSrs: false,
        sentenceTimeSrs: false,
        timeSrsStage: 0,
        timeSrsDueAt: undefined,
        timeSrsFailCount: 0,
        wordIntroSeen: isSentence ? Boolean(prev?.wordIntroSeen) : true,
        sentenceIntroSeen: isSentence ? true : Boolean(prev?.sentenceIntroSeen),
      };
      return { ...map, [wordId]: updatedEntry };
    }

    const nextStage = Math.max(0, prevTimeStage - 1);
    const retryMs = TIME_SRS_RETRY_FAIL_MS[Math.min(TIME_SRS_RETRY_FAIL_MS.length - 1, nextFails - 1)];
    const retryDueIso = new Date(safeNowMs + retryMs).toISOString();
    const updatedEntry: WordSrsEntry = {
      ...(prev as WordSrsEntry),
      wordId,
      status: prev?.status ?? 'mastered',
      streak: 0,
      correctCount: nextCorrect,
      wrongCount: nextWrong,
      lastReviewedAt: nowIso,
      nextReviewAt: retryDueIso,
      difficulty: clamp(Number((prevDiff + 0.12).toFixed(3)), 0.15, 1.0),
      lapses: prevLapses + 1,
      cleanStreak: 0,
      avgResponseMs,
      wordTimeSrs: prevWordTimeSrs || !prevSentenceTimeSrs,
      sentenceTimeSrs: prevSentenceTimeSrs,
      timeSrsStage: nextStage,
      timeSrsDueAt: retryDueIso,
      timeSrsFailCount: nextFails,
      wordIntroSeen: isSentence ? Boolean(prev?.wordIntroSeen) : true,
      sentenceIntroSeen: isSentence ? true : Boolean(prev?.sentenceIntroSeen),
    };
    return { ...map, [wordId]: updatedEntry };
  }

  // Rama dedicada: primera vez que se muestra cómo se dice la palabra/oración (sin regalar Nivel 1 en acierto limpio, pero marcando Difícil si hubo error)
  if (telemetry?.isFirstEncounterIntro) {
    const nextCorrect = (prev?.correctCount ?? 0) + (isCorrect ? 1 : 0);
    const nextWrong =
      (prev?.wrongCount ?? 0) +
      (hasError ? (!isCorrect ? 1 : 0) + (wrongAttempts > 0 ? wrongAttempts : 0) : 0);
    const nextLapses = hasError ? prevLapses + 1 : prevLapses;
    const nextDifficulty = hasError
      ? clamp(Number((prevDiff + (isCorrect ? 0.08 : 0.14)).toFixed(3)), 0.15, 1.0)
      : prevDiff;
    const introInterval = Math.min(
      hasError ? 3 : 4,
      Math.max(1, computeMaxInterval(poolSize)),
    );
    const introDueAtStep = nextStep + introInterval;
    const keepStatus: Exclude<WordMasteryStatus, 'unknown'> =
      prev?.status === 'mastered'
        ? 'mastered'
        : hasError || prev?.status === 'trouble'
          ? 'trouble'
          : 'learning';
    const wordIntroSeen = isSentence ? Boolean(prev?.wordIntroSeen) : isCorrect;
    const sentenceIntroSeen = isSentence ? isCorrect : Boolean(prev?.sentenceIntroSeen);
    const updatedEntry: WordSrsEntry = {
      wordId,
      status: keepStatus,
      box:
        keepStatus === 'mastered'
          ? 6
          : keepStatus === 'trouble'
            ? 0
            : Math.min(6, Math.max(prev?.box ?? 0, 0)),
      streak: !hasError ? (prev?.streak ?? 0) + 1 : 0,
      correctCount: nextCorrect,
      wrongCount: nextWrong,
      discoveredInGame: Boolean(prev?.discoveredInGame || discoveredInGame),
      lastReviewedAt: nowIso,
      nextReviewAt:
        prev?.nextReviewAt || new Date(safeNowMs + BOX_INTERVAL_MS[0]).toISOString(),
      cardInterval: introInterval,
      dueAtStep: introDueAtStep,
      difficulty: nextDifficulty,
      lapses: nextLapses,
      cleanStreak: !hasError ? prevClean : 0,
      avgResponseMs,
      srsLevel: hasSentence ? Math.min(prevWordLevel, prevSentenceLevel) : prevWordLevel,
      wordModeLevel: prevWordLevel,
      sentenceModeLevel: prevSentenceLevel,
      wordInterval: isSentence ? prev?.wordInterval : introInterval,
      sentenceInterval: isSentence ? introInterval : prev?.sentenceInterval,
      wordDueAtStep: isSentence ? prev?.wordDueAtStep : introDueAtStep,
      sentenceDueAtStep: isSentence ? introDueAtStep : prev?.sentenceDueAtStep,
      wordZeroFails: prevWordZeroFails,
      sentenceZeroFails: prevSentenceZeroFails,
      masteredFailCount: prev?.masteredFailCount ?? 0,
      wordMaxClears: prevWordMaxClears,
      sentenceMaxClears: prevSentenceMaxClears,
      wordTimeSrs: prevWordTimeSrs,
      sentenceTimeSrs: prevSentenceTimeSrs,
      timeSrsStage: prevTimeStage,
      timeSrsDueAt: prev?.timeSrsDueAt,
      timeSrsFailCount: prevTimeFails,
      wordIntroSeen,
      sentenceIntroSeen,
    };
    return { ...map, [wordId]: updatedEntry };
  }

  let nextBucketLevel: number;
  let nextZeroFails: number;
  let nextCleanStreak: number;
  let nextLapses = prevLapses;
  let nextDifficulty: number;
  let nextBucketMaxClears = isSentence ? prevSentenceMaxClears : prevWordMaxClears;
  let nextBucketTimeSrs = isSentence ? prevSentenceTimeSrs : prevWordTimeSrs;
  let nextTimeStage = prevTimeStage;
  let nextTimeDueAt = prev?.timeSrsDueAt;
  let nextTimeFails = prevTimeFails;

  if (!hasError) {
    if (prevBucketLevel >= MAX_SRS_LEVEL) {
      // Ya está en el tope (15 palabras): ahora contar 1/3, 2/3, 3/3 para pasar a Repaso SRS por tiempo
      nextBucketLevel = MAX_SRS_LEVEL;
      nextBucketMaxClears = Math.min(MAX_LEVEL_CLEARS_TO_TIME_SRS, nextBucketMaxClears + 1);
      if (nextBucketMaxClears >= MAX_LEVEL_CLEARS_TO_TIME_SRS && !nextBucketTimeSrs) {
        nextBucketTimeSrs = true;
        if (!nextTimeDueAt) {
          nextTimeStage = 0;
          nextTimeDueAt = new Date(safeNowMs + TIME_SRS_INTERVALS_MS[0]).toISOString();
          nextTimeFails = 0;
        }
      }
    } else {
      nextBucketLevel = Math.min(MAX_SRS_LEVEL, prevBucketLevel + 1);
      nextBucketMaxClears = 0;
    }
    nextZeroFails = 0;
    nextCleanStreak = prevClean + 1;
    nextDifficulty = clamp(Number((prevDiff - 0.08).toFixed(3)), 0.15, 1.0);
  } else {
    nextBucketLevel = Math.max(0, prevBucketLevel - 1);
    nextBucketMaxClears = 0;
    nextZeroFails = nextBucketLevel === 0 ? prevZeroFails + 1 : 0;
    nextCleanStreak = 0;
    nextLapses = prevLapses + 1;
    nextDifficulty = clamp(Number((prevDiff + (isCorrect ? 0.1 : 0.16)).toFixed(3)), 0.15, 1.0);
  }

  const nextBucketInterval = computeIntervalForLevel(
    nextBucketLevel,
    poolSize,
    nextZeroFails,
  );
  const nextBucketDueAtStep = nextStep + nextBucketInterval;

  const wordModeLevel = isSentence ? prevWordLevel : nextBucketLevel;
  const sentenceModeLevel = isSentence ? nextBucketLevel : prevSentenceLevel;
  const wordMaxClears = isSentence ? prevWordMaxClears : nextBucketMaxClears;
  const sentenceMaxClears = isSentence ? nextBucketMaxClears : prevSentenceMaxClears;
  const wordTimeSrs = isSentence ? prevWordTimeSrs : nextBucketTimeSrs;
  const sentenceTimeSrs = isSentence ? nextBucketTimeSrs : prevSentenceTimeSrs;
  const wordInterval = isSentence ? prev?.wordInterval : nextBucketInterval;
  const sentenceInterval = isSentence ? nextBucketInterval : prev?.sentenceInterval;
  const wordDueAtStep = isSentence ? prev?.wordDueAtStep : nextBucketDueAtStep;
  const sentenceDueAtStep = isSentence ? nextBucketDueAtStep : prev?.sentenceDueAtStep;
  const wordZeroFails = isSentence ? prevWordZeroFails : nextZeroFails;
  const sentenceZeroFails = isSentence ? nextZeroFails : prevSentenceZeroFails;
  const srsLevel = hasSentence
    ? Math.min(wordModeLevel, sentenceModeLevel)
    : wordModeLevel;

  const nextCorrect = (prev?.correctCount ?? 0) + (isCorrect ? 1 : 0);
  const nextWrong =
    (prev?.wrongCount ?? 0) + (!isCorrect ? 1 : 0) + (wrongAttempts > 0 ? wrongAttempts : 0);
  const nextStreak = hasError ? 0 : (prev?.streak ?? 0) + 1;

  const candidateForReady: WordSrsEntry = {
    wordId,
    status: prev?.status ?? 'learning',
    box: Math.min(6, nextBucketLevel),
    streak: nextStreak,
    correctCount: nextCorrect,
    wrongCount: nextWrong,
    discoveredInGame: Boolean(prev?.discoveredInGame || discoveredInGame),
    lastReviewedAt: nowIso,
    nextReviewAt:
      (wordTimeSrs || sentenceTimeSrs) && nextTimeDueAt
        ? nextTimeDueAt
        : new Date(
            safeNowMs +
              BOX_INTERVAL_MS[Math.min(BOX_INTERVAL_MS.length - 1, hasError ? 0 : nextBucketLevel)],
          ).toISOString(),
    cardInterval: nextBucketInterval,
    dueAtStep: nextBucketDueAtStep,
    difficulty: nextDifficulty,
    lapses: nextLapses,
    cleanStreak: nextCleanStreak,
    avgResponseMs,
    srsLevel,
    wordModeLevel,
    sentenceModeLevel,
    wordInterval,
    sentenceInterval,
    wordDueAtStep,
    sentenceDueAtStep,
    wordZeroFails,
    sentenceZeroFails,
    masteredFailCount: prev?.masteredFailCount ?? 0,
    wordMaxClears,
    sentenceMaxClears,
    wordTimeSrs,
    sentenceTimeSrs,
    timeSrsStage: nextTimeStage,
    timeSrsDueAt: nextTimeDueAt,
    timeSrsFailCount: nextTimeFails,
    wordIntroSeen: isSentence ? Boolean(prev?.wordIntroSeen) : true,
    sentenceIntroSeen: isSentence ? true : Boolean(prev?.sentenceIntroSeen),
  };

  const wasMastered = prev?.status === 'mastered';
  let nextStatus: Exclude<WordMasteryStatus, 'unknown'>;
  let nextMasteredFails = 0;

  if (wasMastered) {
    if (hasError) {
      const fails = (prev?.masteredFailCount ?? 0) + 1;
      if (fails > MASTERED_MAX_FORGIVEN_FAILS) {
        nextStatus = 'trouble';
        nextMasteredFails = 0;
      } else {
        nextStatus = 'mastered';
        nextMasteredFails = fails;
      }
    } else {
      nextStatus = 'mastered';
      // Los fallos en Dominado son consecutivos: cualquier acierto limpio resetea el contador a 0
      nextMasteredFails = 0;
    }
  } else if (hasError) {
    nextStatus = 'trouble';
    nextMasteredFails = 0;
  } else if (prev?.status === 'trouble') {
    nextStatus = nextBucketLevel >= 2 || nextCleanStreak >= 2 ? 'learning' : 'trouble';
    nextMasteredFails = 0;
  } else {
    nextStatus = 'learning';
    nextMasteredFails = 0;
  }

  const updatedEntry: WordSrsEntry = {
    ...candidateForReady,
    status: nextStatus,
    box: nextStatus === 'mastered' ? 6 : nextStatus === 'trouble' ? 0 : Math.max(1, nextBucketLevel),
    masteredFailCount: nextMasteredFails,
  };

  const nextMap: SrsProgressMap = {
    ...map,
    [wordId]: updatedEntry,
  };

  // Promoción a Dominado únicamente cuando el bloque entero de 5 cumple el máximo sin errores
  const blockIds = telemetry?.blockCardIds;
  if (!hasError && blockIds && blockIds.length > 0) {
    const allBlockReady = blockIds.every((bid) => {
      const entry = nextMap[bid];
      if (!entry) return false;
      if (entry.status === 'mastered') return true;
      const needsSentence = telemetry?.blockHasSentenceMap?.[bid] ?? true;
      return isCardMaxReady(entry, needsSentence);
    });

    if (allBlockReady) {
      for (const bid of blockIds) {
        const entry = nextMap[bid];
        if (!entry) continue;
        if (entry.status !== 'mastered' || (entry.masteredFailCount ?? 0) !== 0) {
          nextMap[bid] = {
            ...entry,
            status: 'mastered',
            masteredFailCount: 0,
            box: 6,
          };
        }
      }
    }
  }

  return nextMap;
}

export function computeMasteryStats(
  srsMap: SrsProgressMap | undefined,
  totalPoolSize: number,
  dailyCap: number,
  nowMs = Date.now(),
  currentStep?: number,
): MasteryStats {
  const map = srsMap ?? {};
  let mastered = 0;
  let learning = 0;
  let trouble = 0;

  const troubleDue: WordSrsEntry[] = [];
  const learningDue: WordSrsEntry[] = [];
  const masteredDue: WordSrsEntry[] = [];
  const extraPractice: WordSrsEntry[] = [];

  const useStepMode = typeof currentStep === 'number' && Number.isFinite(currentStep);

  for (const entry of Object.values(map)) {
    if (entry.status === 'mastered') mastered += 1;
    else if (entry.status === 'trouble') trouble += 1;
    else learning += 1;

    const isDue = useStepMode
      ? (entry.dueAtStep ?? 0) <= (currentStep as number)
      : (() => {
          const dueMs = Date.parse(entry.nextReviewAt);
          return !Number.isFinite(dueMs) || dueMs <= nowMs;
        })();

    if (entry.status === 'trouble') {
      troubleDue.push(entry);
    } else if (entry.status === 'learning') {
      if (isDue) learningDue.push(entry);
      else extraPractice.push(entry);
    } else if (isDue) {
      masteredDue.push(entry);
    }
  }

  const byUrgency = (a: WordSrsEntry, b: WordSrsEntry) => {
    if (useStepMode) {
      const diffA = a.difficulty ?? 0.5;
      const diffB = b.difficulty ?? 0.5;
      if (Math.abs(diffB - diffA) > 0.01) return diffB - diffA;
      return (a.dueAtStep ?? 0) - (b.dueAtStep ?? 0);
    }
    return Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt);
  };

  troubleDue.sort(byUrgency);
  learningDue.sort(byUrgency);
  masteredDue.sort(byUrgency);
  extraPractice.sort(byUrgency);

  const orderedDue = [...troubleDue, ...learningDue, ...masteredDue];
  const cap = Math.max(1, Math.round(dailyCap || 20));
  const dueWordIds = orderedDue.slice(0, cap).map((e) => e.wordId);

  const practicePool =
    dueWordIds.length > 0
      ? dueWordIds
      : [...troubleDue, ...extraPractice].slice(0, cap).map((e) => e.wordId);

  const learnedTotal = mastered + learning + trouble;
  const unknown = Math.max(0, totalPoolSize - learnedTotal);

  return {
    mastered,
    learning,
    trouble,
    unknown,
    learnedTotal,
    totalPoolSize,
    dueNow: orderedDue.length,
    dueWordIds,
    practiceWordIds: practicePool,
  };
}

export function formatReviewDueLabel(
  entry: WordSrsEntry,
  currentStepOrNow?: number,
  isStepCount = true,
): string {
  if (isStepCount && typeof entry.dueAtStep === 'number' && typeof currentStepOrNow === 'number') {
    const remaining = Math.round(entry.dueAtStep - currentStepOrNow);
    if (remaining <= 0) return 'Pendiente ahora';
    if (remaining === 1) return 'En 1 palabra';
    return `En ${remaining} palabras`;
  }
  const nowMs = typeof currentStepOrNow === 'number' && !isStepCount ? currentStepOrNow : Date.now();
  const dueMs = Date.parse(entry.nextReviewAt);
  if (!Number.isFinite(dueMs) || dueMs <= nowMs) {
    return 'Pendiente ahora';
  }
  const diffMin = Math.round((dueMs - nowMs) / 60000);
  if (diffMin < 60) return `En ${Math.max(1, diffMin)} min`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `En ${diffHr} h`;
  const diffDays = Math.round(diffHr / 24);
  return diffDays === 1 ? 'En 1 día' : `En ${diffDays} días`;
}
