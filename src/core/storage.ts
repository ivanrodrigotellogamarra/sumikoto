import { DEFAULT_SELECTED_KANA_IDS } from '../data/kanaData';
import type {
  AiChatSession,
  AiConfig,
  AppOptions,
  CardOutcomeTelemetry,
  CustomDeck,
  DisplayMode,
  GrammarProgressState,
  HankoSealConfig,
  KanaHistoryState,
  KanaPracticeSettings,
  KanaSelectionState,
  KanaSessionRecord,
  KanjiPracticeSettings,
  KanjiProgressState,
  Profile,
  ProfileBackupBundle,
  SmallInterfaceBehavior,
  StudyPreferences,
  TabletActionBindings,
  TabletActionId,
  VisualTheme,
} from '../types/app';

export interface VisualThemeMeta {
  id: VisualTheme;
  label: string;
  swatch: string;
  isDark: boolean;
}

export const VISUAL_THEME_META: VisualThemeMeta[] = [
  { id: 'sumie', label: 'Tinta Clara', swatch: '#f3efe6', isDark: false },
  { id: 'sumie_dark', label: 'Tinta Negra', swatch: '#14181f', isDark: true },
  { id: 'indigo_night', label: 'Noche Índigo', swatch: '#142138', isDark: true },
  { id: 'sakura_warm', label: 'Sakura', swatch: '#f3dce1', isDark: false },
  { id: 'pixel', label: 'Pixel Art', swatch: '#d8be90', isDark: false },
];

export function normalizeVisualTheme(value: unknown): VisualTheme {
  if (
    value === 'sumie' ||
    value === 'sumie_dark' ||
    value === 'indigo_night' ||
    value === 'sakura_warm' ||
    value === 'pixel'
  ) {
    return value;
  }
  return 'sumie';
}
import { discoverWordInSrs, normalizeSrsMap, recordSrsOutcome } from './srs';

const LS_PREFIX = 'sumikoto_';

export const HANKO_GLYPHS: readonly string[] = [
  '墨', '言', '和', '桜', '風', '月',
  '山', '川', '心', '夢', '学', '光',
];

export const HANKO_COLORS: readonly { hex: string; label: string }[] = [
  { hex: '#9e2a20', label: 'Bermellón' },
  { hex: '#284f5c', label: 'Índigo' },
  { hex: '#3d5a34', label: 'Matcha' },
  { hex: '#7a4f25', label: 'Ocre' },
  { hex: '#5f3246', label: 'Ciruela' },
  { hex: '#2b221e', label: 'Tinta' },
];

export const DEFAULT_SEAL: HankoSealConfig = {
  glyph: '墨',
  color: '#9e2a20',
};

export const DEFAULT_OPTIONS: AppOptions = {
  // I. Audio
  muted: false,
  voiceVolume: 0.9,
  sfxVolume: 0.8,
  musicVolume: 0.55,

  // II. Controles
  keyBindings: {
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
    confirm: 'Enter',
    back: 'Escape',
  },
  showKeyboardControls: true,
  cursorSize: 'normal',
  scrollSensitivity: 5,
  tabletUsePressure: true,
  tabletPressureSensitivity: 5,
  tabletStrokeWidth: 4,
  tabletSmoothing: 3,
  tabletBindings: {
    confirmOk: ['Key:Enter', 'Key:Space'],
    undoStroke: ['Key:Ctrl+Z', 'Btn:2'],
    clearCanvas: ['Key:Delete', 'Btn:5'],
    backspaceChar: ['Key:Backspace', ''],
    clearAll: ['Key:Shift+Backspace', ''],
    skip: ['', ''],
  },

  // III. Dificultad
  furigana: 'always',
  contextFurigana: 'hover',
  maxAttempts: 3,
  hideAnswerCharCount: false,
  hideRomaji: false,
  dailyReviewWords: 20,

  // IV. Accesibilidad
  disableScreenShake: false,
  disableFlashingEffects: false,
  disableTextAnimation: false,
  lightEffects: true,
  petalsIntensity: 'normal',
  fontSize: 'medium',
  preventSleep: false,

  // V. Pantalla
  displayMode: 'fullscreen',
  resolution: '1280x720',
  targetFps: 60,
  smallInterface: 'none',
  smallInterfaceBehavior: 'keep_display',
  brightness: 100,

  // VI. Preferencias (Sumi-e por defecto!)
  visualTheme: 'sumie',
  practiceMode: 'word',
  inputMode: 'keyboard',
  deckScope: 'all',
  orderMode: 'adaptive',
  roundSize: 0,
  showWordSelector: true,
  showKanaNote: true,
  showNuance: true,
  autoVoice: true,
};

export function extractStudyPrefs(opts: AppOptions): StudyPreferences {
  return {
    practiceMode: opts.practiceMode,
    inputMode: opts.inputMode,
    deckScope: opts.deckScope,
    orderMode: opts.orderMode,
    roundSize: opts.roundSize,
    showWordSelector: opts.showWordSelector,
    showKanaNote: opts.showKanaNote,
    showNuance: opts.showNuance,
    autoVoice: opts.autoVoice,
    furigana: opts.furigana,
    contextFurigana: opts.contextFurigana,
    maxAttempts: opts.maxAttempts,
    hideAnswerCharCount: opts.hideAnswerCharCount,
    hideRomaji: opts.hideRomaji,
    dailyReviewWords: opts.dailyReviewWords,
  };
}

interface ProfilesSavePayload {
  activeProfileId: string | null;
  profiles: Profile[];
}

async function readKey<T>(key: string): Promise<T | null> {
  if (window.sumikotoAPI?.readSave) {
    return window.sumikotoAPI.readSave<T>(key);
  }
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeKey<T>(key: string, value: T): Promise<void> {
  if (window.sumikotoAPI?.writeSave) {
    await window.sumikotoAPI.writeSave(key, value);
    return;
  }
  try {
    localStorage.setItem(`${LS_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignorar errores de cuota en fallback web
  }
}

function normalizeSeal(raw: unknown): HankoSealConfig {
  if (raw && typeof raw === 'object') {
    const s = raw as Partial<HankoSealConfig>;
    return {
      glyph: typeof s.glyph === 'string' && s.glyph.trim() ? s.glyph.trim() : DEFAULT_SEAL.glyph,
      color: typeof s.color === 'string' && s.color.trim() ? s.color.trim() : DEFAULT_SEAL.color,
    };
  }
  return { ...DEFAULT_SEAL };
}

export async function loadProfilesState(): Promise<ProfilesSavePayload> {
  const data = await readKey<ProfilesSavePayload>('profiles');
  if (!data || !Array.isArray(data.profiles)) {
    return { activeProfileId: null, profiles: [] };
  }
  const hydrated: Profile[] = data.profiles.map((p) => {
    const studyStep =
      typeof p.studyStep === 'number' && Number.isFinite(p.studyStep)
        ? Math.max(0, Math.round(p.studyStep))
        : 0;
    return {
      ...p,
      seal: normalizeSeal(p.seal),
      learnedWords: Array.isArray(p.learnedWords) ? p.learnedWords : [],
      srsMap: normalizeSrsMap(p.srsMap, studyStep),
      studyStep,
      activeDeckId:
        typeof p.activeDeckId === 'string' && p.activeDeckId ? p.activeDeckId : 'builtin',
      studyPrefs: p.studyPrefs && typeof p.studyPrefs === 'object' ? p.studyPrefs : undefined,
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
      lastStudiedAt:
        typeof p.lastStudiedAt === 'string' ? p.lastStudiedAt : new Date().toISOString(),
    };
  });
  return {
    activeProfileId: data.activeProfileId ?? hydrated[0]?.id ?? null,
    profiles: hydrated,
  };
}

export async function saveProfilesState(payload: ProfilesSavePayload): Promise<void> {
  await writeKey('profiles', payload);
}

export async function createProfile(params: {
  name: string;
  seal?: HankoSealConfig;
  studyPrefs?: Partial<StudyPreferences>;
}): Promise<ProfilesSavePayload & { created: Profile }> {
  const state = await loadProfilesState();
  const now = new Date().toISOString();
  const id = `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const created: Profile = {
    id,
    name: params.name.trim(),
    seal: normalizeSeal(params.seal ?? DEFAULT_SEAL),
    createdAt: now,
    lastStudiedAt: now,
    learnedWords: [],
    srsMap: {},
    studyStep: 0,
    activeDeckId: 'builtin',
    studyPrefs: params.studyPrefs ? { ...params.studyPrefs } : undefined,
  };
  const next: ProfilesSavePayload = {
    activeProfileId: created.id,
    profiles: [created, ...state.profiles],
  };
  await saveProfilesState(next);
  return { ...next, created };
}

export async function updateProfile(
  profileId: string,
  patch: {
    name?: string;
    seal?: HankoSealConfig;
    activeDeckId?: string;
    studyPrefs?: Partial<StudyPreferences>;
  },
): Promise<ProfilesSavePayload> {
  const state = await loadProfilesState();
  const now = new Date().toISOString();
  const profiles = state.profiles.map((p) => {
    if (p.id !== profileId) return p;
    return {
      ...p,
      name: patch.name !== undefined && patch.name.trim() ? patch.name.trim() : p.name,
      seal: patch.seal ? normalizeSeal(patch.seal) : p.seal,
      activeDeckId: patch.activeDeckId ?? p.activeDeckId,
      studyPrefs: patch.studyPrefs ? { ...(p.studyPrefs ?? {}), ...patch.studyPrefs } : p.studyPrefs,
      lastStudiedAt: now,
    };
  });
  const next: ProfilesSavePayload = {
    activeProfileId: state.activeProfileId,
    profiles,
  };
  await saveProfilesState(next);
  return next;
}

export async function selectProfile(profileId: string): Promise<ProfilesSavePayload> {
  const state = await loadProfilesState();
  const now = new Date().toISOString();
  const profiles = state.profiles.map((p) =>
    p.id === profileId ? { ...p, lastStudiedAt: now } : p,
  );
  const next: ProfilesSavePayload = {
    activeProfileId: profileId,
    profiles,
  };
  await saveProfilesState(next);
  return next;
}

export async function deleteProfile(profileId: string): Promise<ProfilesSavePayload> {
  const state = await loadProfilesState();
  const remaining = state.profiles.filter((p) => p.id !== profileId);
  const nextActive =
    state.activeProfileId === profileId
      ? remaining[0]?.id ?? null
      : state.activeProfileId;
  const next: ProfilesSavePayload = {
    activeProfileId: nextActive,
    profiles: remaining,
  };
  await saveProfilesState(next);
  return next;
}

export async function resetProfileProgress(profileId: string): Promise<ProfilesSavePayload> {
  const state = await loadProfilesState();
  const now = new Date().toISOString();
  const profiles = state.profiles.map((p) =>
    p.id === profileId
      ? {
          ...p,
          learnedWords: [],
          srsMap: {},
          studyStep: 0,
          lastStudiedAt: now,
        }
      : p,
  );
  const next: ProfilesSavePayload = {
    activeProfileId: state.activeProfileId,
    profiles,
  };
  await saveProfilesState(next);
  return next;
}

export async function recordCardOutcome(
  profileId: string,
  wordId: string,
  isCorrect: boolean,
  telemetry?: CardOutcomeTelemetry,
): Promise<ProfilesSavePayload> {
  const state = await loadProfilesState();
  const now = new Date().toISOString();
  const profiles = state.profiles.map((p) => {
    if (p.id !== profileId) return p;
    const prevStep =
      typeof p.studyStep === 'number' && Number.isFinite(p.studyStep)
        ? Math.max(0, Math.round(p.studyStep))
        : 0;
    const nextStep = prevStep + 1;
    const baseSrs = normalizeSrsMap(p.srsMap, prevStep);
    const nextSrs = recordSrsOutcome(baseSrs, wordId, isCorrect, false, now, prevStep, telemetry);
    const nextLearned =
      isCorrect && !p.learnedWords.includes(wordId)
        ? [...p.learnedWords, wordId]
        : p.learnedWords;
    return {
      ...p,
      learnedWords: nextLearned,
      srsMap: nextSrs,
      studyStep: nextStep,
      lastStudiedAt: now,
    };
  });
  const next: ProfilesSavePayload = {
    activeProfileId: state.activeProfileId,
    profiles,
  };
  await saveProfilesState(next);
  return next;
}

export async function discoverCardsForProfile(
  profileId: string,
  wordIds: string[],
): Promise<ProfilesSavePayload> {
  const state = await loadProfilesState();
  const now = new Date().toISOString();
  const profiles = state.profiles.map((p) => {
    if (p.id !== profileId) return p;
    let nextSrs = normalizeSrsMap(p.srsMap);
    const nextLearned = [...p.learnedWords];
    for (const id of wordIds) {
      if (!id) continue;
      nextSrs = discoverWordInSrs(nextSrs, id, now);
      if (!nextLearned.includes(id)) nextLearned.push(id);
    }
    return { ...p, learnedWords: nextLearned, srsMap: nextSrs, lastStudiedAt: now };
  });
  const next: ProfilesSavePayload = {
    activeProfileId: state.activeProfileId,
    profiles,
  };
  await saveProfilesState(next);
  return next;
}

export async function loadOptions(): Promise<AppOptions> {
  const saved = await readKey<Partial<AppOptions>>('options');
  const clampRange = (val: unknown, fallback: number, min: number, max: number) =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(min, Math.min(max, Math.round(val)))
      : fallback;

  const mergedTabletBindings: TabletActionBindings = {
    confirmOk: [...DEFAULT_OPTIONS.tabletBindings.confirmOk],
    undoStroke: [...DEFAULT_OPTIONS.tabletBindings.undoStroke],
    clearCanvas: [...DEFAULT_OPTIONS.tabletBindings.clearCanvas],
    backspaceChar: [...DEFAULT_OPTIONS.tabletBindings.backspaceChar],
    clearAll: [...DEFAULT_OPTIONS.tabletBindings.clearAll],
    skip: [...DEFAULT_OPTIONS.tabletBindings.skip],
  };

  if (saved?.tabletBindings && typeof saved.tabletBindings === 'object') {
    for (const action of Object.keys(DEFAULT_OPTIONS.tabletBindings) as TabletActionId[]) {
      const tuple = saved.tabletBindings[action];
      if (Array.isArray(tuple)) {
        mergedTabletBindings[action] = [
          typeof tuple[0] === 'string' ? tuple[0] : DEFAULT_OPTIONS.tabletBindings[action][0],
          typeof tuple[1] === 'string' ? tuple[1] : DEFAULT_OPTIONS.tabletBindings[action][1],
        ];
      }
    }
  }

  const resolvedDisplayMode: DisplayMode =
    saved?.displayMode === 'fullscreen' ||
    saved?.displayMode === 'borderless' ||
    saved?.displayMode === 'windowed'
      ? saved.displayMode
      : DEFAULT_OPTIONS.displayMode;

  const resolvedBehavior: SmallInterfaceBehavior =
    saved?.smallInterfaceBehavior === 'keep_display' ||
    saved?.smallInterfaceBehavior === 'switch_windowed' ||
    saved?.smallInterfaceBehavior === 'borderless_fit'
      ? saved.smallInterfaceBehavior
      : DEFAULT_OPTIONS.smallInterfaceBehavior;

  return {
    ...DEFAULT_OPTIONS,
    ...(saved ?? {}),
    displayMode: resolvedDisplayMode,
    smallInterfaceBehavior: resolvedBehavior,
    visualTheme: normalizeVisualTheme(saved?.visualTheme),
    practiceMode:
      saved?.practiceMode === 'cloze' ||
      saved?.practiceMode === 'sentence' ||
      saved?.practiceMode === 'listening'
        ? saved.practiceMode
        : 'word',
    orderMode:
      saved?.orderMode === 'sequential' ||
      saved?.orderMode === 'shuffle' ||
      saved?.orderMode === 'adaptive'
        ? saved.orderMode
        : DEFAULT_OPTIONS.orderMode,
    maxAttempts:
      saved?.maxAttempts === 0 ||
      saved?.maxAttempts === 1 ||
      saved?.maxAttempts === 2 ||
      saved?.maxAttempts === 3
        ? saved.maxAttempts
        : DEFAULT_OPTIONS.maxAttempts,
    keyBindings: {
      ...DEFAULT_OPTIONS.keyBindings,
      ...(saved?.keyBindings ?? {}),
    },
    tabletUsePressure:
      typeof saved?.tabletUsePressure === 'boolean'
        ? saved.tabletUsePressure
        : DEFAULT_OPTIONS.tabletUsePressure,
    tabletPressureSensitivity: clampRange(
      saved?.tabletPressureSensitivity,
      DEFAULT_OPTIONS.tabletPressureSensitivity,
      1,
      10,
    ),
    tabletStrokeWidth: clampRange(
      saved?.tabletStrokeWidth,
      DEFAULT_OPTIONS.tabletStrokeWidth,
      1,
      10,
    ),
    tabletSmoothing: clampRange(
      saved?.tabletSmoothing,
      DEFAULT_OPTIONS.tabletSmoothing,
      0,
      10,
    ),
    tabletBindings: mergedTabletBindings,
  };
}

export async function saveOptions(options: AppOptions): Promise<void> {
  await writeKey('options', options);
}

// ============================================================
// SELECCIÓN MANUAL POR PERFIL Y MAZO
// ============================================================
export async function loadCardSelection(
  profileId: string | null | undefined,
  deckId = 'builtin',
): Promise<string[]> {
  const safeDeck = deckId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const key = profileId ? `selection_${profileId}_${safeDeck}` : `selection_${safeDeck}`;
  const saved = await readKey<unknown>(key);
  if (!Array.isArray(saved)) return [];
  return saved.filter((item): item is string => typeof item === 'string');
}

export async function saveCardSelection(
  selectedIds: string[],
  profileId: string | null | undefined,
  deckId = 'builtin',
): Promise<void> {
  const safeDeck = deckId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const key = profileId ? `selection_${profileId}_${safeDeck}` : `selection_${safeDeck}`;
  await writeKey(key, selectedIds);
}

// ============================================================
// MAZOS PERSONALIZADOS POR PERFIL
// ============================================================
export async function loadCustomDecks(profileId?: string | null): Promise<CustomDeck[]> {
  if (!profileId) return [];
  const saved = await readKey<unknown>(`decks_${profileId}`);
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (d): d is CustomDeck =>
      Boolean(d && typeof d === 'object' && typeof (d as CustomDeck).id === 'string' && Array.isArray((d as CustomDeck).cards)),
  );
}

export async function saveCustomDeck(
  profileId: string,
  deck: CustomDeck,
): Promise<CustomDeck[]> {
  const current = await loadCustomDecks(profileId);
  const existingIdx = current.findIndex((d) => d.id === deck.id);
  const next =
    existingIdx >= 0
      ? current.map((d, idx) => (idx === existingIdx ? deck : d))
      : [deck, ...current];
  await writeKey(`decks_${profileId}`, next);
  return next;
}

export async function deleteCustomDeck(
  profileId: string,
  deckId: string,
): Promise<CustomDeck[]> {
  const current = await loadCustomDecks(profileId);
  const next = current.filter((d) => d.id !== deckId);
  await writeKey(`decks_${profileId}`, next);
  return next;
}

// ============================================================
// MODO KANA POR PERFIL (100% AISLADO)
// ============================================================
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

export async function loadKanaSettings(
  profileId?: string | null,
): Promise<KanaPracticeSettings> {
  const key = profileId ? `kana_settings_${profileId}` : 'kana_settings';
  const saved = await readKey<Partial<KanaPracticeSettings>>(key);
  return { ...DEFAULT_KANA_SETTINGS, ...(saved ?? {}) };
}

export async function saveKanaSettings(
  settings: KanaPracticeSettings,
  profileId?: string | null,
): Promise<void> {
  const key = profileId ? `kana_settings_${profileId}` : 'kana_settings';
  await writeKey(key, settings);
}

export async function loadKanaSelection(
  profileId?: string | null,
): Promise<KanaSelectionState> {
  const key = profileId ? `kana_selection_${profileId}` : 'kana_selection';
  const saved = await readKey<Partial<KanaSelectionState>>(key);
  if (!saved || !Array.isArray(saved.selectedIds)) {
    return { ...DEFAULT_KANA_SELECTION };
  }
  return {
    script: saved.script ?? 'hiragana',
    selectedIds: saved.selectedIds,
  };
}

export async function saveKanaSelection(
  selection: KanaSelectionState,
  profileId?: string | null,
): Promise<void> {
  const key = profileId ? `kana_selection_${profileId}` : 'kana_selection';
  await writeKey(key, selection);
}

export async function loadKanaHistory(profileId?: string | null): Promise<KanaHistoryState> {
  const key = profileId ? `kana_history_${profileId}` : 'kana_history';
  const saved = await readKey<Partial<KanaHistoryState>>(key);
  return {
    sessions: Array.isArray(saved?.sessions) ? saved.sessions : [],
    errorCounts:
      saved?.errorCounts && typeof saved.errorCounts === 'object' ? saved.errorCounts : {},
  };
}

export async function recordKanaSession(
  record: Omit<KanaSessionRecord, 'id' | 'timestamp'>,
  profileId?: string | null,
): Promise<KanaHistoryState> {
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
  const key = profileId ? `kana_history_${profileId}` : 'kana_history';
  await writeKey(key, next);
  return next;
}

export async function clearKanaHistory(profileId?: string | null): Promise<KanaHistoryState> {
  const empty: KanaHistoryState = { sessions: [], errorCounts: {} };
  const key = profileId ? `kana_history_${profileId}` : 'kana_history';
  await writeKey(key, empty);
  return empty;
}

// ============================================================
// MODO KANJI POR PERFIL (SOLO TABLETA GRÁFICA)
// ============================================================
export const DEFAULT_KANJI_SETTINGS: KanjiPracticeSettings = {
  showKanaReading: true,
  orderMode: 'sequential',
};

export async function loadKanjiSettings(
  profileId?: string | null,
): Promise<KanjiPracticeSettings> {
  const key = profileId ? `kanji_settings_${profileId}` : 'kanji_settings';
  const saved = await readKey<Partial<KanjiPracticeSettings>>(key);
  return { ...DEFAULT_KANJI_SETTINGS, ...(saved ?? {}) };
}

export async function saveKanjiSettings(
  settings: KanjiPracticeSettings,
  profileId?: string | null,
): Promise<void> {
  const key = profileId ? `kanji_settings_${profileId}` : 'kanji_settings';
  await writeKey(key, settings);
}

export async function loadKanjiSelection(
  profileId?: string | null,
  deckId = 'builtin',
): Promise<string[]> {
  const key = profileId
    ? `kanji_selection_${profileId}_${deckId}`
    : `kanji_selection_${deckId}`;
  const saved = await readKey<unknown>(key);
  if (!Array.isArray(saved)) return [];
  return saved.filter((id): id is string => typeof id === 'string');
}

export async function saveKanjiSelection(
  ids: string[],
  profileId?: string | null,
  deckId = 'builtin',
): Promise<void> {
  const key = profileId
    ? `kanji_selection_${profileId}_${deckId}`
    : `kanji_selection_${deckId}`;
  await writeKey(key, ids);
}

export async function loadKanjiProgress(
  profileId?: string | null,
): Promise<KanjiProgressState> {
  const key = profileId ? `kanji_progress_${profileId}` : 'kanji_progress';
  const saved = await readKey<Partial<KanjiProgressState>>(key);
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
  };
}

export async function recordKanjiWordSuccess(
  wordId: string,
  kanjiChars: string[],
  profileId?: string | null,
): Promise<KanjiProgressState> {
  const current = await loadKanjiProgress(profileId);
  const nextWords = current.masteredWordIds.includes(wordId)
    ? current.masteredWordIds
    : [...current.masteredWordIds, wordId];
  const nextCounts: Record<string, number> = { ...current.drawnKanjiCounts };
  for (const ch of kanjiChars) {
    nextCounts[ch] = (nextCounts[ch] ?? 0) + 1;
  }
  const next: KanjiProgressState = {
    ...current,
    masteredWordIds: nextWords,
    drawnKanjiCounts: nextCounts,
  };
  const key = profileId ? `kanji_progress_${profileId}` : 'kanji_progress';
  await writeKey(key, next);
  return next;
}

export async function recordKanjiSessionCompleted(
  profileId?: string | null,
): Promise<KanjiProgressState> {
  const current = await loadKanjiProgress(profileId);
  const next: KanjiProgressState = {
    ...current,
    sessionsCompleted: current.sessionsCompleted + 1,
  };
  const key = profileId ? `kanji_progress_${profileId}` : 'kanji_progress';
  await writeKey(key, next);
  return next;
}

// ============================================================
// MODO GRAMÁTICA POR PERFIL
// ============================================================
export async function loadGrammarProgress(
  profileId?: string | null,
): Promise<GrammarProgressState> {
  const key = profileId ? `grammar_progress_${profileId}` : 'grammar_progress';
  const saved = await readKey<Partial<GrammarProgressState>>(key);
  return {
    studiedIds: Array.isArray(saved?.studiedIds)
      ? saved.studiedIds.filter((id): id is string => typeof id === 'string')
      : [],
  };
}

export async function toggleGrammarStudied(
  grammarId: string,
  profileId?: string | null,
): Promise<GrammarProgressState> {
  const current = await loadGrammarProgress(profileId);
  const exists = current.studiedIds.includes(grammarId);
  const next: GrammarProgressState = {
    studiedIds: exists
      ? current.studiedIds.filter((id) => id !== grammarId)
      : [...current.studiedIds, grammarId],
  };
  const key = profileId ? `grammar_progress_${profileId}` : 'grammar_progress';
  await writeKey(key, next);
  return next;
}

// ============================================================
// CONFIGURACIÓN DE IA (local, nunca incluida en respaldos de perfil)
// ============================================================
export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'gemini',
  apiKey: '',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  model: 'gemini-2.5-flash',
  voiceProvider: 'native',
  voiceName: 'Kore',
  kokoroUrl: 'http://127.0.0.1:8880',
  scriptDisplay: 'kanji',
  languageMode: 'mixed',
  sttQuality: 'medium',
  thinkingLevel: 'low',
  autoTeachUnknown: true,
  callHandsFree: true,
  noiseSuppression: true,
  autoSpeakChat: true,
  webSearchEnabled: false,
  targetResponseWords: 0,
  speechRate: 0.95,
};

export async function loadAiConfig(): Promise<AiConfig> {
  const saved = await readKey<Partial<AiConfig>>('ai_config');
  if (!saved || typeof saved !== 'object') return { ...DEFAULT_AI_CONFIG };
  const rawLang = (saved as { languageMode?: unknown }).languageMode;
  const languageMode: AiConfig['languageMode'] =
    rawLang === 'jp_only' || rawLang === 'mixed' || rawLang === 'es_only'
      ? rawLang
      : 'mixed';
  const rawSttQ = (saved as { sttQuality?: unknown }).sttQuality;
  const sttQuality: AiConfig['sttQuality'] =
    rawSttQ === 'fast' || rawSttQ === 'medium' || rawSttQ === 'deep'
      ? rawSttQ
      : 'medium';
  const rawThink = (saved as { thinkingLevel?: unknown }).thinkingLevel;
  const thinkingLevel: AiConfig['thinkingLevel'] =
    rawThink === 'low' || rawThink === 'medium' || rawThink === 'high' || rawThink === 'ultra'
      ? rawThink
      : 'low';
  return {
    ...DEFAULT_AI_CONFIG,
    ...saved,
    languageMode,
    sttQuality,
    thinkingLevel,
    apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : '',
    baseUrl:
      typeof saved.baseUrl === 'string' && saved.baseUrl.trim()
        ? saved.baseUrl.trim()
        : DEFAULT_AI_CONFIG.baseUrl,
    model:
      typeof saved.model === 'string' && saved.model.trim()
        ? saved.model.trim()
        : DEFAULT_AI_CONFIG.model,
    noiseSuppression:
      typeof saved.noiseSuppression === 'boolean' ? saved.noiseSuppression : true,
    autoSpeakChat:
      typeof saved.autoSpeakChat === 'boolean' ? saved.autoSpeakChat : true,
    webSearchEnabled:
      typeof saved.webSearchEnabled === 'boolean' ? saved.webSearchEnabled : false,
    targetResponseWords:
      typeof saved.targetResponseWords === 'number' &&
      Number.isFinite(saved.targetResponseWords) &&
      saved.targetResponseWords > 0
        ? Math.round(saved.targetResponseWords)
        : 0,
    speechRate:
      typeof saved.speechRate === 'number' && Number.isFinite(saved.speechRate)
        ? Math.max(0.6, Math.min(1.5, saved.speechRate))
        : DEFAULT_AI_CONFIG.speechRate,
  };
}

export async function saveAiConfig(config: AiConfig): Promise<void> {
  await writeKey('ai_config', config);
}

export async function loadAiSessions(
  profileId?: string | null,
): Promise<AiChatSession[]> {
  const key = profileId ? `ai_sessions_${profileId}` : 'ai_sessions';
  const saved = await readKey<unknown>(key);
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (s): s is AiChatSession =>
      Boolean(
        s &&
          typeof s === 'object' &&
          typeof (s as AiChatSession).id === 'string' &&
          Array.isArray((s as AiChatSession).messages),
      ),
  );
}

export async function saveAiSessions(
  sessions: AiChatSession[],
  profileId?: string | null,
): Promise<void> {
  const key = profileId ? `ai_sessions_${profileId}` : 'ai_sessions';
  await writeKey(key, sessions.slice(0, 25));
}

// ============================================================
// HISTORIAL PERSISTENTE DE SUBTÍTULOS JAPONESES (por perfil)
// ============================================================
export async function loadSubtitleHistory(
  profileId?: string | null,
): Promise<import('../types/app').SubtitleHistorySession[]> {
  const key = profileId ? `subtitle_history_${profileId}` : 'subtitle_history';
  const saved = await readKey<unknown>(key);
  if (!Array.isArray(saved)) return [];
  return saved
    .filter(
      (s): s is import('../types/app').SubtitleHistorySession =>
        Boolean(s) && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string',
    )
    .map((s) => ({
      id: s.id,
      title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : 'Subtítulos',
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
      sourceLabel:
        typeof s.sourceLabel === 'string' && s.sourceLabel.trim()
          ? s.sourceLabel.trim()
          : undefined,
      lines: Array.isArray(s.lines)
        ? s.lines
            .filter(
              (l): l is import('../types/app').SubtitleHistoryLine =>
                Boolean(l) &&
                typeof l === 'object' &&
                typeof l.textJa === 'string' &&
                l.textJa.trim().length > 0,
            )
            .slice(-1500)
            .map((l) => ({
              id:
                typeof l.id === 'string' && l.id
                  ? l.id
                  : `sl_${Math.random().toString(36).slice(2, 8)}`,
              textJa: l.textJa.trim(),
              capturedAt:
                typeof l.capturedAt === 'string' ? l.capturedAt : new Date().toISOString(),
              refined: Boolean(l.refined),
            }))
        : [],
    }))
    .slice(0, 60);
}

export async function saveSubtitleHistory(
  sessions: import('../types/app').SubtitleHistorySession[],
  profileId?: string | null,
): Promise<void> {
  const key = profileId ? `subtitle_history_${profileId}` : 'subtitle_history';
  const safe = Array.isArray(sessions)
    ? sessions.slice(0, 60).map((s) => ({
        ...s,
        lines: Array.isArray(s.lines) ? s.lines.slice(-1500) : [],
      }))
    : [];
  await writeKey(key, safe);
}

// ============================================================
// RESPALDO COMPLETO DE PERFIL (sin incluir claves de IA)
// ============================================================
export async function exportProfileBackup(
  profileId: string,
): Promise<ProfileBackupBundle | null> {
  const state = await loadProfilesState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) return null;

  const [
    customDecks,
    kanaSettings,
    kanaSelection,
    kanaHistory,
    kanjiSettings,
    kanjiProgress,
    grammarProgress,
    builtinSelection,
  ] = await Promise.all([
    loadCustomDecks(profileId),
    loadKanaSettings(profileId),
    loadKanaSelection(profileId),
    loadKanaHistory(profileId),
    loadKanjiSettings(profileId),
    loadKanjiProgress(profileId),
    loadGrammarProgress(profileId),
    loadCardSelection(profileId, 'builtin'),
  ]);

  return {
    format: 'sumikoto-profile-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    profile,
    customDecks,
    kanaSettings,
    kanaSelection,
    kanaHistory,
    kanjiSettings,
    kanjiProgress,
    grammarProgress,
    builtinSelection,
  };
}

export async function importProfileBackup(
  rawText: string,
): Promise<ProfilesSavePayload & { imported: Profile }> {
  const parsed = JSON.parse(rawText.replace(/^\uFEFF/, '')) as Partial<ProfileBackupBundle>;
  if (
    !parsed ||
    parsed.format !== 'sumikoto-profile-backup' ||
    !parsed.profile ||
    typeof parsed.profile.name !== 'string'
  ) {
    throw new Error('El archivo no es un respaldo válido de perfil de SUMIKOTO.');
  }

  const state = await loadProfilesState();
  const newId = `p_imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const existingNames = new Set(state.profiles.map((p) => p.name.toLowerCase()));
  const baseName = parsed.profile.name.trim() || 'Perfil importado';
  const finalName = existingNames.has(baseName.toLowerCase())
    ? `${baseName} (restaurado)`
    : baseName;

  const imported: Profile = {
    ...parsed.profile,
    id: newId,
    name: finalName,
    seal: normalizeSeal(parsed.profile.seal),
    learnedWords: Array.isArray(parsed.profile.learnedWords) ? parsed.profile.learnedWords : [],
    srsMap: normalizeSrsMap(parsed.profile.srsMap, parsed.profile.studyStep ?? 0),
    studyStep:
      typeof parsed.profile.studyStep === 'number' && Number.isFinite(parsed.profile.studyStep)
        ? Math.max(0, Math.round(parsed.profile.studyStep))
        : 0,
    activeDeckId:
      typeof parsed.profile.activeDeckId === 'string' && parsed.profile.activeDeckId
        ? parsed.profile.activeDeckId
        : 'builtin',
    lastStudiedAt: now,
  };

  if (Array.isArray(parsed.customDecks)) {
    await writeKey(`decks_${newId}`, parsed.customDecks);
  }
  if (parsed.kanaSettings && typeof parsed.kanaSettings === 'object') {
    await saveKanaSettings({ ...DEFAULT_KANA_SETTINGS, ...parsed.kanaSettings }, newId);
  }
  if (parsed.kanaSelection && Array.isArray(parsed.kanaSelection.selectedIds)) {
    await saveKanaSelection(parsed.kanaSelection, newId);
  }
  if (parsed.kanaHistory && Array.isArray(parsed.kanaHistory.sessions)) {
    await writeKey(`kana_history_${newId}`, parsed.kanaHistory);
  }
  if (parsed.kanjiSettings && typeof parsed.kanjiSettings === 'object') {
    await saveKanjiSettings({ ...DEFAULT_KANJI_SETTINGS, ...parsed.kanjiSettings }, newId);
  }
  if (parsed.kanjiProgress && typeof parsed.kanjiProgress === 'object') {
    await writeKey(`kanji_progress_${newId}`, parsed.kanjiProgress);
  }
  if (parsed.grammarProgress && Array.isArray(parsed.grammarProgress.studiedIds)) {
    await writeKey(`grammar_progress_${newId}`, parsed.grammarProgress);
  }
  if (Array.isArray(parsed.builtinSelection)) {
    await saveCardSelection(parsed.builtinSelection, newId, 'builtin');
  }

  const next: ProfilesSavePayload = {
    activeProfileId: newId,
    profiles: [imported, ...state.profiles],
  };
  await saveProfilesState(next);
  return { ...next, imported };
}
