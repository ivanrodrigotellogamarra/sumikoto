import type { StoragePort } from '../platform/ports';
import type {
  AppOptions,
  DisplayMode,
  SmallInterfaceBehavior,
  StudyPreferences,
  TabletActionBindings,
  TabletActionId,
  VisualTheme,
} from '../types/options';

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

export interface OptionsRepository {
  load(): Promise<AppOptions>;
  save(options: AppOptions): Promise<void>;
}

const clampRange = (val: unknown, fallback: number, min: number, max: number) =>
  typeof val === 'number' && Number.isFinite(val)
    ? Math.max(min, Math.min(max, Math.round(val)))
    : fallback;

export function createOptionsRepository(getStorage: () => StoragePort): OptionsRepository {
  return {
    async load(): Promise<AppOptions> {
      const saved = await getStorage().read<Partial<AppOptions>>('options');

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
        tabletSmoothing: clampRange(saved?.tabletSmoothing, DEFAULT_OPTIONS.tabletSmoothing, 0, 10),
        tabletBindings: mergedTabletBindings,
      };
    },

    async save(options: AppOptions): Promise<void> {
      await getStorage().write('options', options);
    },
  };
}
