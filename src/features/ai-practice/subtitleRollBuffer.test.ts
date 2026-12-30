import { describe, expect, it } from 'vitest';
import {
  applyFinalClause,
  applyLivePartial,
  applyRefinedClause,
  createEmptySubtitleRoll,
  DUPLICATE_FINAL_GUARD_MS,
  formatRollingActiveLine,
  LONG_PAUSE_ROLL_MS,
  MAX_ACTIVE_LINE_CHARS,
  MAX_MERGED_LINE_CHARS,
  promoteLockedSentence,
} from './subtitleRollBuffer';

describe('subtitleRollBuffer', () => {
  it('reproduces the 2-line white-frozen-left + yellow-live-right flow from the mockup', () => {
    let state = createEmptySubtitleRoll();
    // 1) Previous sentence closes with endedSentence=true (even if normalized text strips '。')
    state = applyFinalClause(state, 'この心には書かれている', 'このこころにはかかれている', 1000, true).next;
    expect(state.previousLine).toBe('');
    expect(state.lockedPrefix).toBe('この心には書かれている');

    // 2) Next sentence starts -> previous sentence promotes to top dimmed line
    state = applyLivePartial(state, 'どんなに平気な振りしても', 1500);
    expect(state.previousLine).toBe('この心には書かれている');
    expect(state.lockedPrefix).toBe('');
    expect(state.liveTail).toBe('どんなに平気な振りしても');

    // 3) First clause finishes without sentence-end -> stays frozen white on bottom left
    state = applyFinalClause(state, 'どんなに平気な振りしても', 'どんなにへいきなふりしても', 2000, false).next;
    expect(state.previousLine).toBe('この心には書かれている');
    expect(state.lockedPrefix).toBe('どんなに平気な振りしても');
    expect(state.liveTail).toBe('');

    // Wait: 12 chars < MAX_ACTIVE_LINE_CHARS (18), short pause (400ms < 2200ms) ->
    // new clause streams in cream-yellow right beside the frozen white left!
    // Use a shorter clause to test MAX_ACTIVE_LINE_CHARS boundary cleanly too.
    let shortState = applyFinalClause(createEmptySubtitleRoll(), 'この心には', 'このこころには', 1000, true).next;
    shortState = applyFinalClause(shortState, 'どんなに平気', 'どんなにへいき', 1400, false).next;
    shortState = applyLivePartial(shortState, '君にあいたい', 1800);
    expect(shortState.previousLine).toBe('この心には');
    expect(shortState.lockedPrefix).toBe('どんなに平気');
    expect(shortState.liveStablePrefix).toBe('');
    expect(shortState.liveTail).toBe('君にあいたい');
    expect(formatRollingActiveLine(shortState)).toBe('どんなに平気 君にあいたい');

    // Confirming the second clause turns the whole bottom sentence white
    const merged = applyFinalClause(shortState, '君にあいたい', 'きみにあいたい', 2100, true);
    expect(merged.rolledOver).toBe(false);
    expect(merged.next.previousLine).toBe('この心には');
    expect(merged.next.lockedPrefix).toBe('どんなに平気 君にあいたい');
    expect(merged.next.liveTail).toBe('');
    expect(merged.next.liveStablePrefix).toBe('');

    // Starting the next sentence promotes the full finished sentence up to previousLine
    const nextSent = applyLivePartial(merged.next, 'だから', 2500);
    expect(nextSent.previousLine).toBe('どんなに平気 君にあいたい');
    expect(nextSent.lockedPrefix).toBe('');
    expect(nextSent.liveTail).toBe('だから');
  });

  it('freezes stable prefixes inside a single live utterance and self-heals on revision', () => {
    let state = createEmptySubtitleRoll();
    for (const step of ['なり', 'なりも', '何もか', '何もかも', '何もかもか', '何もかも書いて']) {
      state = applyLivePartial(state, step, 1000);
    }
    expect(state.liveStablePrefix).toBe('何もかも');
    expect(state.liveTail).toBe('書いて');
    expect(formatRollingActiveLine(state)).toBe('何もかも書いて');

    // Subsequent partial extending the phrase keeps liveStablePrefix monotonic
    state = applyLivePartial(state, '何もかも書いてある', 1200);
    expect(state.liveStablePrefix.startsWith('何もかも')).toBe(true);
    expect(formatRollingActiveLine(state)).toBe('何もかも書いてある');

    // Self-heal if ASR revises the beginning of the utterance
    state = applyLivePartial(state, '実は書いてある', 1400);
    expect(state.liveStablePrefix).toBe('');
    expect(state.liveTail).toBe('実は書いてある');
  });

  it('promotes on long pause, char limits, or punctuation and guards against duplicates/echoes', () => {
    const first = applyFinalClause(createEmptySubtitleRoll(), 'ありがとう', 'ありがとう', 1000).next;

    // Stale echo partial does not promote or duplicate
    const echoed = applyLivePartial(first, 'ありがとう', 1200);
    expect(echoed.previousLine).toBe('');
    expect(echoed.lockedPrefix).toBe('ありがとう');

    // Duplicate final within DUPLICATE_FINAL_GUARD_MS does not duplicate to both lines
    const dup = applyFinalClause(first, 'ありがとう', 'ありがとう', 1000 + DUPLICATE_FINAL_GUARD_MS - 100);
    expect(dup.rolledOver).toBe(false);
    expect(dup.next.previousLine).toBe('');
    expect(dup.next.lockedPrefix).toBe('ありがとう');

    // Long pause triggers roll on next partial
    const afterPause = applyLivePartial(first, 'じゃね', 1000 + LONG_PAUSE_ROLL_MS);
    expect(afterPause.previousLine).toBe('ありがとう');
    expect(afterPause.lockedPrefix).toBe('');
    expect(afterPause.liveTail).toBe('じゃね');

    // MAX_ACTIVE_LINE_CHARS triggers roll on next final
    const longLine = 'あ'.repeat(MAX_ACTIVE_LINE_CHARS);
    const overActive = applyFinalClause(
      applyFinalClause(createEmptySubtitleRoll(), longLine, longLine, 1000).next,
      '次',
      'つぎ',
      1400,
    );
    expect(overActive.rolledOver).toBe(true);
    expect(overActive.next.previousLine).toBe(longLine);
    expect(overActive.next.lockedPrefix).toBe('次');

    // MAX_MERGED_LINE_CHARS triggers roll on merge overflow
    const base15 = 'あ'.repeat(15);
    const next14 = 'い'.repeat(MAX_MERGED_LINE_CHARS - 14);
    const overMerge = applyFinalClause(
      applyFinalClause(createEmptySubtitleRoll(), base15, base15, 1000).next,
      next14,
      next14,
      1300,
    );
    expect(overMerge.rolledOver).toBe(true);
    expect(overMerge.next.previousLine).toBe(base15);
    expect(overMerge.next.lockedPrefix).toBe(next14);
  });

  it('applies vision refinements and discards inside lockedPrefix and previousLine', () => {
    let state = applyFinalClause(createEmptySubtitleRoll(), 'べんきょした', 'べんきょした', 1000).next;
    state = applyRefinedClause(state, 'べんきょした', '勉強した');
    expect(state.lockedPrefix).toBe('勉強した');

    state = { ...state, previousLine: '昨日のミス' };
    state = applyRefinedClause(state, '昨日のミス', null);
    expect(state.previousLine).toBe('');
  });

  it('promotes a completed lockedPrefix cleanly and refuses when live text is active or empty', () => {
    const empty = promoteLockedSentence(createEmptySubtitleRoll());
    expect(empty.promoted).toBe(false);

    const active = applyLivePartial(
      applyFinalClause(createEmptySubtitleRoll(), '心は', 'こころは', 1000, false).next,
      '痛い',
      1200,
    );
    expect(promoteLockedSentence(active).promoted).toBe(false);

    const ready = applyFinalClause(createEmptySubtitleRoll(), '恋は嘘をつけない', 'こいはうそをつけない', 1000, true).next;
    const promoted = promoteLockedSentence(ready);
    expect(promoted.promoted).toBe(true);
    expect(promoted.next.previousLine).toBe('恋は嘘をつけない');
    expect(promoted.next.previousKanaHint).toBe('こいはうそをつけない');
    expect(promoted.next.lockedPrefix).toBe('');
    expect(promoted.next.liveTail).toBe('');
    expect(promoted.next.liveStablePrefix).toBe('');

    const rolled = applyFinalClause(ready, '次へ', 'つぎへ', 1200, false);
    expect(rolled.rolledOver).toBe(true);
    expect(rolled.next.previousKanaHint).toBe('こいはうそをつけない');

    const partialRolled = applyLivePartial(ready, '次の', 1200);
    expect(partialRolled.previousLine).toBe('恋は嘘をつけない');
    expect(partialRolled.previousKanaHint).toBe('こいはうそをつけない');
  });
});
