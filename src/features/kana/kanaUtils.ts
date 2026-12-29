import type { KanaQuizItem } from '../../data/kanaData';
import type { KanaFontStyle, KanaScriptMode } from '../../types/app';

export type KanaView = 'setup' | 'session' | 'summary';
export type SummaryMode = 'completed' | 'unfinished';
export type TriState = 'checked' | 'mixed' | 'unchecked';

export interface TrailEntry {
  uid: number;
  item: KanaQuizItem;
  status: 'correct' | 'wrong';
  isSerif: boolean;
}

export interface SessionSnapshot {
  initialItems: KanaQuizItem[];
  queue: KanaQuizItem[];
  cursor: number;
  trail: TrailEntry[];
  answeredKeys: string[];
  masteredKeys: string[];
  wrongKeys: string[];
  responseTimesMs: Record<string, number>;
  elapsedMs: number;
  script: KanaScriptMode;
  isRetrySubset: boolean;
}

export interface KanaSummaryStats {
  correctItems: KanaQuizItem[];
  wrongItems: KanaQuizItem[];
  unansweredItems: KanaQuizItem[];
  timedItems: { item: KanaQuizItem; ms: number }[];
  accuracy: number;
}

export function getGroupTriState(ids: string[], selectedSet: Set<string>): TriState {
  if (ids.length === 0) return 'unchecked';
  let hits = 0;
  for (const id of ids) {
    if (selectedSet.has(id)) hits += 1;
  }
  if (hits === 0) return 'unchecked';
  if (hits === ids.length) return 'checked';
  return 'mixed';
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

export function formatSec(ms: number): string {
  const sec = Math.max(0.1, ms / 1000);
  return `${sec.toFixed(1)}s`;
}

export function formatScriptLabel(script: KanaScriptMode): string {
  if (script === 'hiragana') return 'Hiragana';
  if (script === 'katakana') return 'Katakana';
  return 'Ambos';
}

export function resolveFontSerif(style: KanaFontStyle): boolean {
  if (style === 'serif') return true;
  if (style === 'random') return Math.random() >= 0.5;
  return false;
}

export function computeKanaSummaryStats(
  session: SessionSnapshot | null,
  summaryMode: SummaryMode,
): KanaSummaryStats {
  if (!session) {
    return {
      correctItems: [],
      wrongItems: [],
      unansweredItems: [],
      timedItems: [],
      accuracy: 100,
    };
  }
  const answeredSet = new Set(session.answeredKeys);
  const wrongSet = new Set(session.wrongKeys);

  const correctItems = session.initialItems.filter(
    (it) => answeredSet.has(it.itemKey) && !wrongSet.has(it.itemKey),
  );
  const wrongItems = session.initialItems.filter((it) => wrongSet.has(it.itemKey));
  const unansweredItems = session.initialItems.filter((it) => !answeredSet.has(it.itemKey));
  const timedItems = session.initialItems
    .filter((it) => session.responseTimesMs[it.itemKey] !== undefined)
    .map((it) => ({ item: it, ms: session.responseTimesMs[it.itemKey] }))
    .sort((a, b) => b.ms - a.ms);

  const uniqueAnswered = answeredSet.size;
  const denom =
    summaryMode === 'completed' ? session.initialItems.length : Math.max(1, uniqueAnswered);
  const accuracy = denom > 0 ? Math.round((correctItems.length / denom) * 100) : 100;

  return { correctItems, wrongItems, unansweredItems, timedItems, accuracy };
}
