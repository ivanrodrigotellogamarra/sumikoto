import { DEFAULT_SELECTED_KANA_IDS } from '../data/kanaData';
import type { StoragePort } from '../platform/ports';
import type { GrammarProgressState } from '../types/grammar';
import type {
  KanaHistoryState,
  KanaPracticeSettings,
  KanaSelectionState,
  KanaSessionRecord,
} from '../types/kana';
import type {
  KanjiModeStats,
  KanjiPracticeMode,
  KanjiPracticeSettings,
  KanjiProgressState,
} from '../types/kanji';

function sanitizeKanjiModeStats(raw: unknown): KanjiModeStats | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const safeInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
  return {
    wordsCompleted: safeInt(r.wordsCompleted),
    kanjisDrawn: safeInt(r.kanjisDrawn),
    sessionsCompleted: safeInt(r.sessionsCompleted),
    bestStreak: safeInt(r.bestStreak),
  };
}

function sanitizeKanjiByMode(
  raw: unknown,
): Partial<Record<KanjiPracticeMode, KanjiModeStats>> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: Partial<Record<KanjiPracticeMode, KanjiModeStats>> = {};
  for (const mode of ['single', 'word', 'sentence'] as KanjiPracticeMode[]) {
    const clean = sanitizeKanjiModeStats(r[mode]);
    if (clean) out[mode] = clean;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const DEFAULT_KANA_SETTINGS: KanaPracticeSettings = {
  inputMode: 'keyboard',
  autoSubmit: 'never',
  requeueWrong: true,
  showMismatchX: false,
  showProgressBar: true,
  confettiOnCorrect: true,
  fontStyle: 'sans',
  voicePronunciation: true,
};

export const DEFAULT_KANA_SELECTION: KanaSelectionState = {
  script: 'hiragana',
  selectedIds: [...DEFAULT_SELECTED_KANA_IDS],
};

export const DEFAULT_KANJI_SETTINGS: KanjiPracticeSettings = {
  showKanaReading: true,
  orderMode: 'sequential',
  practiceMode: 'single',
};

export interface StudyModesRepository {
  loadKanaSettings(profileId?: string | null): Promise<KanaPracticeSettings>;
  saveKanaSettings(settings: KanaPracticeSettings, profileId?: string | null): Promise<void>;
  loadKanaSelection(profileId?: string | null): Promise<KanaSelectionState>;
  saveKanaSelection(selection: KanaSelectionState, profileId?: string | null): Promise<void>;
  loadKanaHistory(profileId?: string | null): Promise<KanaHistoryState>;
  recordKanaSession(
    record: Omit<KanaSessionRecord, 'id' | 'timestamp'>,
    profileId?: string | null,
  ): Promise<KanaHistoryState>;
  clearKanaHistory(profileId?: string | null): Promise<KanaHistoryState>;

  loadKanjiSettings(profileId?: string | null): Promise<KanjiPracticeSettings>;
  saveKanjiSettings(settings: KanjiPracticeSettings, profileId?: string | null): Promise<void>;
  loadKanjiSelection(profileId?: string | null, deckId?: string): Promise<string[]>;
  saveKanjiSelection(ids: string[], profileId?: string | null, deckId?: string): Promise<void>;
  loadKanjiProgress(profileId?: string | null): Promise<KanjiProgressState>;
  recordKanjiWordSuccess(
    wordId: string,
    kanjiChars: string[],
    profileId?: string | null,
    mode?: KanjiPracticeMode,
  ): Promise<KanjiProgressState>;
  recordKanjiSessionCompleted(
    profileId?: string | null,
    mode?: KanjiPracticeMode,
    bestStreak?: number,
  ): Promise<KanjiProgressState>;

  loadGrammarProgress(profileId?: string | null): Promise<GrammarProgressState>;
  toggleGrammarStudied(grammarId: string, profileId?: string | null): Promise<GrammarProgressState>;
}

export function createStudyModesRepository(getStorage: () => StoragePort): StudyModesRepository {
  const scopedKey = (base: string, profileId?: string | null) =>
    profileId ? `${base}_${profileId}` : base;

  const loadKanaHistory = async (profileId?: string | null): Promise<KanaHistoryState> => {
    const saved = await getStorage().read<Partial<KanaHistoryState>>(
      scopedKey('kana_history', profileId),
    );
    return {
      sessions: Array.isArray(saved?.sessions) ? saved.sessions : [],
      errorCounts:
        saved?.errorCounts && typeof saved.errorCounts === 'object' ? saved.errorCounts : {},
    };
  };

  const loadKanjiProgress = async (profileId?: string | null): Promise<KanjiProgressState> => {
    const saved = await getStorage().read<Partial<KanjiProgressState>>(
      scopedKey('kanji_progress', profileId),
    );
    const byMode = sanitizeKanjiByMode(saved?.byMode);
    return {
      masteredWordIds: Array.isArray(saved?.masteredWordIds)
        ? saved.masteredWordIds.filter((id): id is string => typeof id === 'string')
        : [],
      drawnKanjiCounts:
        saved?.drawnKanjiCounts && typeof saved.drawnKanjiCounts === 'object'
          ? saved.drawnKanjiCounts
          : {},
      sessionsCompleted:
        typeof saved?.sessionsCompleted === 'number' && Number.isFinite(saved.sessionsCompleted)
          ? Math.max(0, Math.round(saved.sessionsCompleted))
          : 0,
      ...(byMode ? { byMode } : {}),
    };
  };

  const loadGrammarProgress = async (profileId?: string | null): Promise<GrammarProgressState> => {
    const saved = await getStorage().read<Partial<GrammarProgressState>>(
      scopedKey('grammar_progress', profileId),
    );
    return {
      studiedIds: Array.isArray(saved?.studiedIds)
        ? saved.studiedIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  };

  return {
    async loadKanaSettings(profileId) {
      const saved = await getStorage().read<Partial<KanaPracticeSettings>>(
        scopedKey('kana_settings', profileId),
      );
      return { ...DEFAULT_KANA_SETTINGS, ...(saved ?? {}) };
    },

    async saveKanaSettings(settings, profileId) {
      await getStorage().write(scopedKey('kana_settings', profileId), settings);
    },

    async loadKanaSelection(profileId) {
      const saved = await getStorage().read<Partial<KanaSelectionState>>(
        scopedKey('kana_selection', profileId),
      );
      if (!saved || !Array.isArray(saved.selectedIds)) {
        return { ...DEFAULT_KANA_SELECTION };
      }
      return {
        script: saved.script ?? 'hiragana',
        selectedIds: saved.selectedIds,
      };
    },

    async saveKanaSelection(selection, profileId) {
      await getStorage().write(scopedKey('kana_selection', profileId), selection);
    },

    loadKanaHistory,

    async recordKanaSession(record, profileId) {
      const current = await loadKanaHistory(profileId);
      const nextErrors: Record<string, number> = { ...current.errorCounts };
      for (const ch of record.incorrectChars) {
        nextErrors[ch] = (nextErrors[ch] ?? 0) + 1;
      }
      const entry: KanaSessionRecord = {
        ...record,
        id: `ks_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      };
      const next: KanaHistoryState = {
        sessions: [entry, ...current.sessions].slice(0, 50),
        errorCounts: nextErrors,
      };
      await getStorage().write(scopedKey('kana_history', profileId), next);
      return next;
    },

    async clearKanaHistory(profileId) {
      const empty: KanaHistoryState = { sessions: [], errorCounts: {} };
      await getStorage().write(scopedKey('kana_history', profileId), empty);
      return empty;
    },

    async loadKanjiSettings(profileId) {
      const saved = await getStorage().read<Partial<KanjiPracticeSettings>>(
        scopedKey('kanji_settings', profileId),
      );
      const rawMode = saved?.practiceMode;
      const practiceMode =
        rawMode === 'single' || rawMode === 'word' || rawMode === 'sentence'
          ? rawMode
          : 'single';
      return { ...DEFAULT_KANJI_SETTINGS, ...(saved ?? {}), practiceMode };
    },

    async saveKanjiSettings(settings, profileId) {
      await getStorage().write(scopedKey('kanji_settings', profileId), settings);
    },

    async loadKanjiSelection(profileId, deckId = 'builtin') {
      const key = profileId
        ? `kanji_selection_${profileId}_${deckId}`
        : `kanji_selection_${deckId}`;
      const saved = await getStorage().read<unknown>(key);
      if (!Array.isArray(saved)) return [];
      return saved.filter((id): id is string => typeof id === 'string');
    },

    async saveKanjiSelection(ids, profileId, deckId = 'builtin') {
      const key = profileId
        ? `kanji_selection_${profileId}_${deckId}`
        : `kanji_selection_${deckId}`;
      await getStorage().write(key, ids);
    },

    loadKanjiProgress,

    async recordKanjiWordSuccess(wordId, kanjiChars, profileId, mode = 'single') {
      const current = await loadKanjiProgress(profileId);
      const nextWords = current.masteredWordIds.includes(wordId)
        ? current.masteredWordIds
        : [...current.masteredWordIds, wordId];
      const nextCounts: Record<string, number> = { ...current.drawnKanjiCounts };
      for (const ch of kanjiChars) {
        nextCounts[ch] = (nextCounts[ch] ?? 0) + 1;
      }
      const prevMode: KanjiModeStats = current.byMode?.[mode] ?? {
        wordsCompleted: 0,
        kanjisDrawn: 0,
        sessionsCompleted: 0,
        bestStreak: 0,
      };
      const nextByMode: Partial<Record<KanjiPracticeMode, KanjiModeStats>> = {
        ...(current.byMode ?? {}),
        [mode]: {
          ...prevMode,
          wordsCompleted: prevMode.wordsCompleted + 1,
          kanjisDrawn: prevMode.kanjisDrawn + kanjiChars.length,
        },
      };
      const next: KanjiProgressState = {
        ...current,
        masteredWordIds: nextWords,
        drawnKanjiCounts: nextCounts,
        byMode: nextByMode,
      };
      await getStorage().write(scopedKey('kanji_progress', profileId), next);
      return next;
    },

    async recordKanjiSessionCompleted(profileId, mode = 'single', bestStreak = 0) {
      const current = await loadKanjiProgress(profileId);
      const prevMode: KanjiModeStats = current.byMode?.[mode] ?? {
        wordsCompleted: 0,
        kanjisDrawn: 0,
        sessionsCompleted: 0,
        bestStreak: 0,
      };
      const safeBest = Number.isFinite(bestStreak) ? Math.max(0, Math.round(bestStreak)) : 0;
      const nextByMode: Partial<Record<KanjiPracticeMode, KanjiModeStats>> = {
        ...(current.byMode ?? {}),
        [mode]: {
          ...prevMode,
          sessionsCompleted: prevMode.sessionsCompleted + 1,
          bestStreak: Math.max(prevMode.bestStreak, safeBest),
        },
      };
      const next: KanjiProgressState = {
        ...current,
        sessionsCompleted: current.sessionsCompleted + 1,
        byMode: nextByMode,
      };
      await getStorage().write(scopedKey('kanji_progress', profileId), next);
      return next;
    },

    loadGrammarProgress,

    async toggleGrammarStudied(grammarId, profileId) {
      const current = await loadGrammarProgress(profileId);
      const exists = current.studiedIds.includes(grammarId);
      const next: GrammarProgressState = {
        studiedIds: exists
          ? current.studiedIds.filter((id) => id !== grammarId)
          : [...current.studiedIds, grammarId],
      };
      await getStorage().write(scopedKey('grammar_progress', profileId), next);
      return next;
    },
  };
}
