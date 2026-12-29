import { ADAPTIVE_BLOCK_SIZE } from '../../core/adaptiveScheduler';
import { foldText } from '../../shared/text';
import type { PracticeCard } from '../../types/app';

export type KanjiView = 'setup' | 'session' | 'summary';
export type KanjiScope = 'all' | 'unlearned' | 'learned' | 'selected';
export type WordPhase = 'drawing' | 'completed' | 'skipped' | 'failed';

export interface KanjiBlockGroup {
  blockIndex: number;
  blockNumber: number;
  rangeStart: number;
  rangeEnd: number;
  cards: PracticeCard[];
}

export interface FilterKanjiCardsParams {
  scope: KanjiScope;
  searchQuery: string;
  rangeFrom: string;
  rangeTo: string;
  selectedSet: Set<string>;
  masteredSet: Set<string>;
}

export function filterKanjiCards(
  cards: PracticeCard[],
  { scope, searchQuery, rangeFrom, rangeTo, selectedSet, masteredSet }: FilterKanjiCardsParams,
): PracticeCard[] {
  const fromVal = rangeFrom.trim() !== '' ? Number(rangeFrom) : null;
  const toVal = rangeTo.trim() !== '' ? Number(rangeTo) : null;
  const validFrom = fromVal !== null && Number.isFinite(fromVal) ? fromVal : null;
  const validTo = toVal !== null && Number.isFinite(toVal) ? toVal : null;
  const numericBounds =
    validFrom !== null && validTo !== null
      ? { min: Math.min(validFrom, validTo), max: Math.max(validFrom, validTo) }
      : { min: validFrom, max: validTo };

  const qRaw = searchQuery.trim();
  const q = foldText(qRaw);
  const rangeMatch = qRaw.match(/^#?\s*(\d+)\s*(?:-|–|—|\.\.|a|hasta|al)\s*#?\s*(\d+)$/i);
  const singleMatch = !rangeMatch ? qRaw.match(/^#?\s*(\d+)$/) : null;

  return cards.filter((w) => {
    if (scope === 'selected' && !selectedSet.has(w.id)) return false;
    if (scope === 'unlearned' && masteredSet.has(w.id)) return false;
    if (scope === 'learned' && !masteredSet.has(w.id)) return false;
    if (numericBounds.min !== null && w.rank < numericBounds.min) return false;
    if (numericBounds.max !== null && w.rank > numericBounds.max) return false;

    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (w.rank < Math.min(a, b) || w.rank > Math.max(a, b)) return false;
    } else if (singleMatch) {
      if (w.rank !== Number(singleMatch[1])) return false;
    } else if (q) {
      const hit =
        foldText(w.meaningEs).includes(q) ||
        w.kanji.includes(qRaw) ||
        w.kana.includes(qRaw) ||
        w.romajiHints.some((r) => r.toLowerCase().includes(q));
      if (!hit) return false;
    }
    return true;
  });
}

export function groupKanjiCardsIntoBlocks(
  cards: PracticeCard[],
  blockSize = ADAPTIVE_BLOCK_SIZE,
): KanjiBlockGroup[] {
  const sorted = [...cards].sort((a, b) => a.rank - b.rank);
  const blocks: KanjiBlockGroup[] = [];
  for (let i = 0; i < sorted.length; i += blockSize) {
    const slice = sorted.slice(i, i + blockSize);
    blocks.push({
      blockIndex: Math.floor(i / blockSize),
      blockNumber: Math.floor(i / blockSize) + 1,
      rangeStart: slice[0].rank,
      rangeEnd: slice[slice.length - 1].rank,
      cards: slice,
    });
  }
  return blocks;
}
