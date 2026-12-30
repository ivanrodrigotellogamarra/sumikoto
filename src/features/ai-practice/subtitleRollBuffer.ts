const SENTENCE_END_RE = /[。！？!?]\s*$/;
const TAIL_PUNCT_OR_SPACE_RE = /[、。！？!?,\s]$/;
const HEAD_PUNCT_OR_SPACE_RE = /^[、。！？!?,\s]/;
const FREEZE_BOUNDARY_CHAR_RE = /[、,\sはがをにでとものへてただよなね]$/;

export const MAX_ACTIVE_LINE_CHARS = 18;
export const MAX_MERGED_LINE_CHARS = 28;
export const LONG_PAUSE_ROLL_MS = 2200;
export const DUPLICATE_FINAL_GUARD_MS = 1500;

export interface SubtitleRollState {
  previousLine: string;
  previousKanaHint: string;
  lockedPrefix: string;
  lockedKanaHint: string;
  lockedEndedSentence: boolean;
  liveStablePrefix: string;
  liveTail: string;
  lastRawPartial: string;
  lastFinalAt: number;
}

export function createEmptySubtitleRoll(): SubtitleRollState {
  return {
    previousLine: '',
    previousKanaHint: '',
    lockedPrefix: '',
    lockedKanaHint: '',
    lockedEndedSentence: false,
    liveStablePrefix: '',
    liveTail: '',
    lastRawPartial: '',
    lastFinalAt: 0,
  };
}

export function shouldRollToNewSentence(
  lockedPrefix: string,
  lastFinalAt: number,
  nowMs: number,
  lockedEndedSentence = false,
): boolean {
  if (!lockedPrefix.trim()) return false;
  if (lockedEndedSentence) return true;
  if (SENTENCE_END_RE.test(lockedPrefix)) return true;
  if (lockedPrefix.length >= MAX_ACTIVE_LINE_CHARS) return true;
  if (lastFinalAt > 0 && nowMs - lastFinalAt >= LONG_PAUSE_ROLL_MS) return true;
  return false;
}

function longestCommonPrefix(a: string, b: string): string {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) {
    i += 1;
  }
  return a.slice(0, i);
}

function computeSafeLiveFreezePrefix(prevRaw: string, nextRaw: string): string {
  const lcp = longestCommonPrefix(prevRaw, nextRaw);
  const maxFreeze = Math.min(lcp.length, nextRaw.length - 2);
  if (maxFreeze < 4) return '';
  for (let len = maxFreeze; len >= 4; len -= 1) {
    const slice = lcp.slice(0, len);
    if (FREEZE_BOUNDARY_CHAR_RE.test(slice)) {
      return slice;
    }
  }
  return maxFreeze >= 6 ? lcp.slice(0, maxFreeze) : '';
}

export function joinJapaneseClauses(prefix: string, nextClause: string): string {
  const a = (prefix || '').trim();
  const b = (nextClause || '').trim();
  if (!a) return b;
  if (!b) return a;
  if (TAIL_PUNCT_OR_SPACE_RE.test(a) || HEAD_PUNCT_OR_SPACE_RE.test(b)) {
    return `${a}${b}`;
  }
  return `${a} ${b}`;
}

export function formatRollingActiveLine(
  state: Pick<SubtitleRollState, 'lockedPrefix' | 'liveStablePrefix' | 'liveTail'>,
): string {
  return joinJapaneseClauses(state.lockedPrefix, `${state.liveStablePrefix}${state.liveTail}`);
}

export function promoteLockedSentence(state: SubtitleRollState): {
  next: SubtitleRollState;
  promoted: boolean;
} {
  if (!state.lockedPrefix.trim() || state.liveTail || state.liveStablePrefix) {
    return { next: state, promoted: false };
  }
  return {
    next: {
      ...state,
      previousLine: state.lockedPrefix,
      previousKanaHint: state.lockedKanaHint,
      lockedPrefix: '',
      lockedKanaHint: '',
      lockedEndedSentence: false,
      liveStablePrefix: '',
      liveTail: '',
      lastRawPartial: '',
      lastFinalAt: 0,
    },
    promoted: true,
  };
}

export function applyLivePartial(
  state: SubtitleRollState,
  partialText: string,
  nowMs: number,
): SubtitleRollState {
  const partial = (partialText || '').trim();
  if (!partial) return state;

  if (
    shouldRollToNewSentence(
      state.lockedPrefix,
      state.lastFinalAt,
      nowMs,
      state.lockedEndedSentence,
    )
  ) {
    if (partial === state.lockedPrefix) {
      return state;
    }
    return {
      previousLine: state.lockedPrefix,
      previousKanaHint: state.lockedKanaHint,
      lockedPrefix: '',
      lockedKanaHint: '',
      lockedEndedSentence: false,
      liveStablePrefix: '',
      liveTail: partial,
      lastRawPartial: partial,
      lastFinalAt: 0,
    };
  }

  let rawLive = partial;
  if (state.lockedPrefix && rawLive.startsWith(state.lockedPrefix)) {
    rawLive = rawLive.slice(state.lockedPrefix.length).trimStart();
  }
  if (!rawLive) {
    return {
      ...state,
      liveStablePrefix: '',
      liveTail: '',
      lastRawPartial: '',
    };
  }

  const candidate = state.lastRawPartial
    ? computeSafeLiveFreezePrefix(state.lastRawPartial, rawLive)
    : '';
  let nextStable = '';
  if (state.liveStablePrefix && rawLive.startsWith(state.liveStablePrefix)) {
    nextStable =
      candidate.length > state.liveStablePrefix.length ? candidate : state.liveStablePrefix;
    if (nextStable.length >= rawLive.length) {
      nextStable = state.liveStablePrefix.length < rawLive.length ? state.liveStablePrefix : '';
    }
  } else {
    nextStable = candidate;
  }

  return {
    ...state,
    liveStablePrefix: nextStable,
    liveTail: rawLive.slice(nextStable.length),
    lastRawPartial: rawLive,
  };
}

export function applyFinalClause(
  state: SubtitleRollState,
  finalText: string,
  kanaHint: string | undefined,
  nowMs: number,
  endedSentence = false,
): { next: SubtitleRollState; activeLine: string; rolledOver: boolean } {
  const clause = (finalText || '').trim();
  const cleanKana = (kanaHint || '').trim();
  if (!clause) {
    return {
      next: { ...state, liveStablePrefix: '', liveTail: '', lastRawPartial: '' },
      activeLine: state.lockedPrefix,
      rolledOver: false,
    };
  }

  if (
    state.lockedPrefix &&
    (clause === state.lockedPrefix || state.lockedPrefix.endsWith(clause)) &&
    !state.liveTail &&
    !state.liveStablePrefix &&
    state.lastFinalAt > 0 &&
    nowMs - state.lastFinalAt < DUPLICATE_FINAL_GUARD_MS
  ) {
    return {
      next: { ...state, liveStablePrefix: '', liveTail: '', lastRawPartial: '' },
      activeLine: state.lockedPrefix,
      rolledOver: false,
    };
  }

  const clauseEnded = Boolean(endedSentence) || SENTENCE_END_RE.test(clause);

  if (
    state.lockedPrefix &&
    (shouldRollToNewSentence(
      state.lockedPrefix,
      state.lastFinalAt,
      nowMs,
      state.lockedEndedSentence,
    ) ||
      state.lockedPrefix.length + clause.length > MAX_MERGED_LINE_CHARS)
  ) {
    const next: SubtitleRollState = {
      previousLine: state.lockedPrefix,
      previousKanaHint: state.lockedKanaHint,
      lockedPrefix: clause,
      lockedKanaHint: cleanKana,
      lockedEndedSentence: clauseEnded,
      liveStablePrefix: '',
      liveTail: '',
      lastRawPartial: '',
      lastFinalAt: nowMs,
    };
    return { next, activeLine: next.lockedPrefix, rolledOver: true };
  }

  if (state.lockedPrefix) {
    const merged = joinJapaneseClauses(state.lockedPrefix, clause);
    const mergedKana = [state.lockedKanaHint, cleanKana].filter(Boolean).join(' ');
    const next: SubtitleRollState = {
      ...state,
      lockedPrefix: merged,
      lockedKanaHint: mergedKana,
      lockedEndedSentence: clauseEnded,
      liveStablePrefix: '',
      liveTail: '',
      lastRawPartial: '',
      lastFinalAt: nowMs,
    };
    return { next, activeLine: next.lockedPrefix, rolledOver: false };
  }

  const next: SubtitleRollState = {
    ...state,
    lockedPrefix: clause,
    lockedKanaHint: cleanKana,
    lockedEndedSentence: clauseEnded,
    liveStablePrefix: '',
    liveTail: '',
    lastRawPartial: '',
    lastFinalAt: nowMs,
  };
  return { next, activeLine: next.lockedPrefix, rolledOver: false };
}

function replaceLastClauseOccurrence(line: string, target: string, replacement: string | null): string {
  const idx = line.lastIndexOf(target);
  if (idx < 0) return line;
  const before = line.slice(0, idx);
  const after = line.slice(idx + target.length);
  const combined = replacement === null ? `${before} ${after}` : `${before}${replacement}${after}`;
  return combined.replace(/\s{2,}/g, ' ').trim();
}

export function applyRefinedClause(
  state: SubtitleRollState,
  oldClause: string,
  refinedClause: string | null,
): SubtitleRollState {
  const needle = (oldClause || '').trim();
  if (!needle) return state;
  const repl = refinedClause === null ? null : refinedClause.trim();

  if (state.lockedPrefix.includes(needle)) {
    return {
      ...state,
      lockedPrefix: replaceLastClauseOccurrence(state.lockedPrefix, needle, repl),
    };
  }
  if (state.previousLine.includes(needle)) {
    return {
      ...state,
      previousLine: replaceLastClauseOccurrence(state.previousLine, needle, repl),
    };
  }
  return state;
}
