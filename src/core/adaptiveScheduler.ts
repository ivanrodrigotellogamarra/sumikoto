import type { PracticeCard, PracticeMode, SrsProgressMap, WordSrsEntry } from '../types/app';
import { hasSentenceContext } from './japaneseInput';
import { isCardInTimeSrsForMode } from './srs';

export const ADAPTIVE_BLOCK_SIZE = 5;
export const ANTI_STARVATION_REVIEW_LIMIT = 4;

export type AdaptivePickReason =
  | 'struggle'
  | 'review'
  | 'block_new'
  | 'block_drill'
  | 'reinforce';

export interface AdaptivePickResult {
  card: PracticeCard;
  reason: AdaptivePickReason;
  cardBlockNumber: number; // 1-indexed
  activeBlockNumber: number; // 1-indexed
  activeBlockRange: [number, number]; // [rankInicio, rankFin]
  totalBlocks: number;
  troubleIds: string[]; // TODAS las difíciles/prioritarias sin tope
  totalTroubleCount: number;
  dueReviewCount: number;
}

export interface CardBlockContext {
  blockNumber: number; // 1-indexed
  blockCardIds: string[];
  blockHasSentenceMap: Record<string, boolean>;
  poolSize: number;
}

function getCardDifficulty(srsMap: SrsProgressMap, id: string): number {
  return srsMap[id]?.difficulty ?? 0.5;
}

function isPriorityTroubleEntry(entry: WordSrsEntry | undefined): boolean {
  if (!entry) return false;
  return (
    entry.status === 'trouble' ||
    (entry.status === 'mastered' && (entry.masteredFailCount ?? 0) > 0)
  );
}

function getModeLevel(entry: WordSrsEntry | undefined, mode: PracticeMode): number {
  if (!entry) return 0;
  return mode === 'sentence' ? (entry.sentenceModeLevel ?? 0) : (entry.wordModeLevel ?? 0);
}

function getModeDueAtStep(entry: WordSrsEntry | undefined, mode: PracticeMode): number | undefined {
  if (!entry) return undefined;
  if (mode === 'sentence') return entry.sentenceDueAtStep;
  return entry.wordDueAtStep ?? entry.dueAtStep;
}

/**
 * Obtiene el contexto del bloque de 5 palabras al que pertenece `cardId`
 * dentro de `orderedPool` (ordenado por `rank`).
 */
export function getBlockContextForCard(
  orderedPool: PracticeCard[],
  cardId: string,
): CardBlockContext | null {
  if (orderedPool.length === 0) return null;
  const sorted = [...orderedPool].sort((a, b) => a.rank - b.rank);
  const idx = sorted.findIndex((c) => c.id === cardId);
  if (idx < 0) return null;
  const blockIdx = Math.floor(idx / ADAPTIVE_BLOCK_SIZE);
  const start = blockIdx * ADAPTIVE_BLOCK_SIZE;
  const end = Math.min(sorted.length, start + ADAPTIVE_BLOCK_SIZE);
  const blockCards = sorted.slice(start, end);
  const blockHasSentenceMap: Record<string, boolean> = {};
  for (const c of blockCards) {
    blockHasSentenceMap[c.id] = hasSentenceContext(c);
  }
  return {
    blockNumber: blockIdx + 1,
    blockCardIds: blockCards.map((c) => c.id),
    blockHasSentenceMap,
    poolSize: sorted.length,
  };
}

/**
 * Elige la siguiente tarjeta en modo `Bloques 5 · SRS` medido en CANTIDAD DE PALABRAS:
 * - SIN tope de difíciles: todas las palabras difíciles o dominadas con fallos recientes
 *   compiten por urgencia.
 * - Con conciencia de modo (`1 Palabra` / `Frase · 1 palabra` vs `Oración completa`).
 *
 * Prioridades (evitando repetir `lastCardId` cuando hay > 1 tarjeta):
 * 1. Todas las difíciles/prioritarias ya vencidas en este modo.
 * 2. Repasos vencidos ya vistos en este modo (aprendiendo antes que dominadas).
 * 3. Siguiente palabra nueva o nivel 0 dentro del bloque activo de 5.
 * 4. Tarjeta más próxima por vencer (priorizando difíciles y menor nivel).
 */
export function pickNextAdaptiveCard(
  pool: PracticeCard[],
  srsMap: SrsProgressMap,
  currentStep: number,
  lastCardId: string | null,
  practiceMode: PracticeMode = 'word',
  consecutiveReviews = 0,
): AdaptivePickResult | null {
  if (pool.length === 0) return null;

  const fullOrderedPool = [...pool].sort((a, b) => a.rank - b.rank);
  const totalBlocks = Math.max(1, Math.ceil(fullOrderedPool.length / ADAPTIVE_BLOCK_SIZE));

  // Excluir palabras que ya se graduaron al apartado aparte de REPASO SRS por tiempo en este modo
  const activePool = fullOrderedPool.filter(
    (c) => !isCardInTimeSrsForMode(srsMap[c.id], practiceMode),
  );
  if (activePool.length === 0) {
    // Todas las palabras del rango ya pasaron a Repaso SRS por tiempo
    return null;
  }

  const indexById = new Map<string, number>();
  fullOrderedPool.forEach((c, idx) => indexById.set(c.id, idx));

  // Primer bloque de 5 con alguna palabra pendiente (no graduada) y en nivel 0 para el modo actual
  let activeBlockIdx = totalBlocks - 1;
  let activeBlockCards: PracticeCard[] = [];
  for (let b = 0; b < totalBlocks; b += 1) {
    const start = b * ADAPTIVE_BLOCK_SIZE;
    const end = Math.min(fullOrderedPool.length, start + ADAPTIVE_BLOCK_SIZE);
    const slice = fullOrderedPool
      .slice(start, end)
      .filter((c) => !isCardInTimeSrsForMode(srsMap[c.id], practiceMode));
    if (slice.length === 0) continue;
    const hasUnpassed = slice.some((c) => {
      const entry = srsMap[c.id];
      return !entry || getModeLevel(entry, practiceMode) === 0;
    });
    if (hasUnpassed) {
      activeBlockIdx = b;
      activeBlockCards = slice;
      break;
    }
    if (activeBlockCards.length === 0) {
      activeBlockIdx = b;
      activeBlockCards = slice;
    }
  }
  if (activeBlockCards.length === 0) {
    activeBlockCards = activePool.slice(0, ADAPTIVE_BLOCK_SIZE);
  }
  const activeBlockRange: [number, number] = [
    activeBlockCards[0]?.rank ?? 1,
    activeBlockCards[activeBlockCards.length - 1]?.rank ?? activeBlockCards.length,
  ];

  // Todas las palabras difíciles/prioritarias (aún en cola corta) sin ningún límite máximo
  const troubleIds = activePool
    .filter((c) => isPriorityTroubleEntry(srsMap[c.id]))
    .map((c) => c.id);
  const troubleSet = new Set(troubleIds);

  const allowCard = (card: PracticeCard) =>
    activePool.length <= 1 || card.id !== lastCardId;

  const makeResult = (
    card: PracticeCard,
    reason: AdaptivePickReason,
    dueReviewCount: number,
  ): AdaptivePickResult => {
    const idx = indexById.get(card.id) ?? 0;
    return {
      card,
      reason,
      cardBlockNumber: Math.floor(idx / ADAPTIVE_BLOCK_SIZE) + 1,
      activeBlockNumber: activeBlockIdx + 1,
      activeBlockRange,
      totalBlocks,
      troubleIds,
      totalTroubleCount: troubleIds.length,
      dueReviewCount,
    };
  };

  // Tarjetas aún en cola corta cuyo turno ya venció
  const seenDueCards = activePool.filter((c) => {
    const dueStep = getModeDueAtStep(srsMap[c.id], practiceMode);
    return dueStep !== undefined && dueStep <= currentStep;
  });
  const dueReviewCount = seenDueCards.length;

  // Válvula anti-atascamiento: si ya hubo >= 4 repasos seguidos y quedan palabras nuevas en el bloque activo,
  // SIEMPRE dar paso a una palabra nueva para que las viejas jamás tomen de rehén la fila.
  const nextUnseenInMode = activeBlockCards.find((c) => {
    if (!allowCard(c)) return false;
    const dueStep = getModeDueAtStep(srsMap[c.id], practiceMode);
    return !srsMap[c.id] || dueStep === undefined;
  });
  if (consecutiveReviews >= ANTI_STARVATION_REVIEW_LIMIT && nextUnseenInMode) {
    return makeResult(nextUnseenInMode, 'block_new', dueReviewCount);
  }

  // PRIORIDAD ESTRICTA POR NIVEL (menor nivel SIEMPRE gana: 0 -> 1 (3 pal) -> 2 (6) -> 3 (9) -> 4 (12) -> 5 (15))
  const allDueCandidates = activePool
    .filter((c) => {
      if (!allowCard(c)) return false;
      const entry = srsMap[c.id];
      const dueStep = getModeDueAtStep(entry, practiceMode);
      if (troubleSet.has(c.id) && (dueStep === undefined || dueStep <= currentStep)) {
        return true;
      }
      return dueStep !== undefined && dueStep <= currentStep;
    })
    .sort((a, b) => {
      const entryA = srsMap[a.id];
      const entryB = srsMap[b.id];
      // 1. Nivel más bajo SIEMPRE tiene prioridad absoluta (3 palabras vence a 6 y a 15)
      const lvlDelta = getModeLevel(entryA, practiceMode) - getModeLevel(entryB, practiceMode);
      if (lvlDelta !== 0) return lvlDelta;
      // 2. Difíciles primero dentro del mismo nivel
      const tA = troubleSet.has(a.id) ? 0 : 1;
      const tB = troubleSet.has(b.id) ? 0 : 1;
      if (tA !== tB) return tA - tB;
      // 3. Mayor atraso relativo dentro del mismo nivel
      const overdueA = currentStep - (getModeDueAtStep(entryA, practiceMode) ?? currentStep);
      const overdueB = currentStep - (getModeDueAtStep(entryB, practiceMode) ?? currentStep);
      if (overdueB !== overdueA) return overdueB - overdueA;
      // 4. Dificultad / errores
      const lapseDelta = (entryB?.lapses ?? 0) - (entryA?.lapses ?? 0);
      if (lapseDelta !== 0) return lapseDelta;
      return getCardDifficulty(srsMap, b.id) - getCardDifficulty(srsMap, a.id);
    });

  if (allDueCandidates.length > 0) {
    const picked = allDueCandidates[0];
    return makeResult(
      picked,
      troubleSet.has(picked.id) ? 'struggle' : 'review',
      dueReviewCount,
    );
  }

  // Siguiente tarjeta nueva o nivel 0 en el bloque activo de 5
  if (nextUnseenInMode) {
    return makeResult(nextUnseenInMode, 'block_new', dueReviewCount);
  }

  const nextLevelZero = activeBlockCards.find((c) => {
    if (!allowCard(c)) return false;
    return getModeLevel(srsMap[c.id], practiceMode) === 0;
  });
  if (nextLevelZero) {
    return makeResult(nextLevelZero, 'block_drill', dueReviewCount);
  }

  // Tarjeta más próxima por vencer (priorizando menor nivel, luego cercanía)
  const reinforceCandidates = activePool
    .filter((c) => allowCard(c))
    .sort((a, b) => {
      const entryA = srsMap[a.id];
      const entryB = srsMap[b.id];
      const lvlDelta = getModeLevel(entryA, practiceMode) - getModeLevel(entryB, practiceMode);
      if (lvlDelta !== 0) return lvlDelta;
      const dueA = getModeDueAtStep(entryA, practiceMode) ?? currentStep + 999;
      const dueB = getModeDueAtStep(entryB, practiceMode) ?? currentStep + 999;
      if (dueA !== dueB) return dueA - dueB;
      const sA = troubleSet.has(a.id) ? 0 : 1;
      const sB = troubleSet.has(b.id) ? 0 : 1;
      return sA - sB;
    });

  return makeResult(reinforceCandidates[0] ?? activePool[0], 'reinforce', dueReviewCount);
}
