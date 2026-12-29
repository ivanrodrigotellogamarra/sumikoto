import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import { DEFAULT_OPTIONS } from '../core/storage';
import { createWebDevPlatformAdapter, resetPlatform, setPlatform } from '../platform';
import type { AppOptions, CustomDeck, PracticeCard, Profile } from '../types/app';
import { applyProfileStudyPrefs, computeShellAppearance, useAppOptions } from './useAppOptions';
import { useProfiles } from './useProfiles';
import { useSrsClock } from './useSrsClock';
import { parseResolution, reconcileDisplayOptions, useWindowDisplay } from './useWindowDisplay';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

const SAMPLE_CARD: PracticeCard = {
  id: 'w1',
  rank: 1,
  sourceGroup: 'core200',
  kana: 'みず',
  kanji: '水',
  commonKanji: true,
  romajiHints: ['mizu'],
  meaningEs: 'agua',
  category: 'Naturaleza',
  script: 'hiragana',
  wordKind: 'concrete',
  usualKana: false,
  contextBeforeJa: '',
  contextAfterJa: '',
  contextEs: '',
};

const SAMPLE_DECK: CustomDeck = {
  id: 'deck-1',
  name: 'Custom',
  sourceFormat: 'csv',
  createdAt: '2026-01-01T00:00:00.000Z',
  cards: [{ ...SAMPLE_CARD, id: 'c1' }],
};

describe('pure helpers', () => {
  it('parseResolution parses WxH and falls back to 1280x720', () => {
    expect(parseResolution('1920x1080')).toEqual({ width: 1920, height: 1080 });
    expect(parseResolution('invalid')).toEqual({ width: 1280, height: 720 });
  });

  it('reconcileDisplayOptions keeps displayMode and smallInterfaceBehavior consistent', () => {
    const prev: AppOptions = {
      ...DEFAULT_OPTIONS,
      displayMode: 'windowed',
      smallInterface: '16:9',
      smallInterfaceBehavior: 'switch_windowed',
    };

    const switchedToFullscreen = reconcileDisplayOptions(
      { ...prev, displayMode: 'fullscreen' },
      prev,
    );
    expect(switchedToFullscreen.smallInterfaceBehavior).toBe('keep_display');

    const switchedBehavior = reconcileDisplayOptions(
      { ...prev, smallInterfaceBehavior: 'borderless_fit' },
      prev,
    );
    expect(switchedBehavior.displayMode).toBe('borderless');
  });

  it('applyProfileStudyPrefs merges studyPrefs only when present', () => {
    expect(applyProfileStudyPrefs(DEFAULT_OPTIONS, undefined)).toBe(DEFAULT_OPTIONS);
    const profile: Profile = {
      id: 'p1',
      name: 'Aoi',
      seal: { glyph: '墨', color: '#9e2a20' },
      createdAt: '2026-01-01T00:00:00.000Z',
      lastStudiedAt: '2026-01-01T00:00:00.000Z',
      learnedWords: [],
      srsMap: {},
      activeDeckId: 'builtin',
      studyPrefs: { dailyReviewWords: 40 },
    };
    expect(applyProfileStudyPrefs(DEFAULT_OPTIONS, profile).dailyReviewWords).toBe(40);
  });

  it('computeShellAppearance handles all visual themes, letterbox, window bar, and accessibility flags', () => {
    const themes = ['sumie', 'sumie_dark', 'indigo_night', 'sakura_warm', 'pixel'] as const;
    for (const visualTheme of themes) {
      const res = computeShellAppearance({
        options: {
          ...DEFAULT_OPTIONS,
          visualTheme,
          smallInterface: '16:9',
          smallInterfaceBehavior: 'keep_display',
          lightEffects: false,
          disableFlashingEffects: true,
          disableTextAnimation: true,
        },
        isDesktop: true,
        showCustomWindowBar: true,
        isBorderlessFloating: true,
      });
      expect(res.hasWindowBar).toBe(true);
      expect(res.isPixel).toBe(visualTheme === 'pixel');
      expect(res.shellClasses).toContain('has-custom-window-bar');
      expect(res.shellClasses).toContain('ui-aspect-16-9');
      expect(res.shellClasses).toContain('no-light-effects');
      expect(res.shellClasses).toContain('no-flashing-effects');
      expect(res.shellClasses).toContain('no-text-animation');
      expect(res.shellClasses).toContain('is-borderless-floating');
    }
  });
});

describe('useSrsClock', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('combines builtin + custom deck IDs and ticks every 30s', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));

    const { result } = renderHook(() => useSrsClock(null, [SAMPLE_CARD], [SAMPLE_DECK]));
    expect(result.current.allProfileCardIds.has('w1')).toBe(true);
    expect(result.current.allProfileCardIds.has('c1')).toBe(true);

    const t0 = result.current.srsNowTick;
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    expect(result.current.srsNowTick).toBe(t0 + 30000);
  });
});

describe('useWindowDisplay', () => {
  afterEach(() => {
    resetPlatform();
  });

  it('hydrates desktop state, handles F11 toggle, and applies display changes', async () => {
    const base = createWebDevPlatformAdapter({ storage: createMemoryStorage() });
    const applyDisplayMock = vi.fn().mockResolvedValue({
      displayMode: 'windowed' as const,
      isBorderlessFloating: true,
      showCustomWindowBar: true,
    });
    const toggleFullscreenMock = vi.fn().mockResolvedValue({
      displayMode: 'fullscreen' as const,
      isBorderlessFloating: false,
      showCustomWindowBar: false,
    });
    setPlatform({
      ...base,
      window: {
        ...base.window,
        isDesktop: true,
        getDisplay: vi.fn().mockResolvedValue({
          displayMode: 'windowed' as const,
          isBorderlessFloating: true,
          showCustomWindowBar: true,
        }),
        applyDisplay: applyDisplayMock,
        toggleFullscreen: toggleFullscreenMock,
      },
    });

    const onDisplayModeToggle = vi.fn();
    const { result } = renderHook(() => useWindowDisplay({ onDisplayModeToggle }));

    await act(async () => {
      await result.current.hydrateDisplayState();
    });
    expect(result.current.isBorderlessFloating).toBe(true);
    expect(result.current.showCustomWindowBar).toBe(true);

    await act(async () => {
      await result.current.applyDisplay({ ...DEFAULT_OPTIONS, resolution: '1600x900' });
    });
    expect(applyDisplayMock).toHaveBeenCalledWith(
      expect.objectContaining({ width: 1600, height: 900 }),
    );

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', cancelable: true }));
      await Promise.resolve();
    });
    expect(toggleFullscreenMock).toHaveBeenCalledTimes(1);
    expect(onDisplayModeToggle).toHaveBeenCalledWith('fullscreen');
  });
});

describe('useProfiles', () => {
  beforeEach(() => {
    setPlatform(createWebDevPlatformAdapter({ storage: createMemoryStorage() }));
  });

  afterEach(() => {
    resetPlatform();
  });

  it('creates, selects, manages decks, records outcomes, and discovers cards', async () => {
    const { result } = renderHook(() => useProfiles());

    await act(async () => {
      await result.current.createNewProfile(
        { name: 'Aoi', seal: { glyph: '墨', color: '#9e2a20' } },
        DEFAULT_OPTIONS,
      );
    });
    expect(result.current.profiles).toHaveLength(1);
    const id1 = result.current.activeProfileId!;

    await act(async () => {
      await result.current.saveDeck(SAMPLE_DECK);
    });
    expect(result.current.customDecks).toHaveLength(1);

    await act(async () => {
      await result.current.changeActiveDeckId('deck-1');
    });
    expect(result.current.activeDeckId).toBe('deck-1');

    await act(async () => {
      await result.current.deleteDeck('deck-1');
    });
    expect(result.current.customDecks).toHaveLength(0);
    expect(result.current.activeDeckId).toBe('builtin');

    await act(async () => {
      await result.current.recordOutcome('w1', true);
      await result.current.discoverCards(['w2']);
    });
    expect(result.current.activeProfile?.learnedWords).toContain('w2');

    await act(async () => {
      await result.current.createNewProfile(
        { name: 'Ren', seal: { glyph: '風', color: '#284f5c' } },
        DEFAULT_OPTIONS,
      );
    });
    expect(result.current.activeProfile?.name).toBe('Ren');

    await act(async () => {
      const chosen = await result.current.selectActiveProfile(id1);
      expect(chosen?.name).toBe('Aoi');
    });
    expect(result.current.activeProfileId).toBe(id1);
  });
});

describe('useAppOptions', () => {
  beforeEach(() => {
    setPlatform(createWebDevPlatformAdapter({ storage: createMemoryStorage() }));
    vi.spyOn(soundEngine, 'setOptions').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'startBgm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'stopBgm').mockImplementation(() => {});
  });

  afterEach(() => {
    resetPlatform();
  });

  it('persists options and only calls applyDisplay / setPreventSleep when changed', async () => {
    const { result } = renderHook(() => useAppOptions());
    const onPersistProfileStudyPrefs = vi.fn().mockResolvedValue(undefined);
    const applyDisplay = vi.fn().mockResolvedValue(undefined);
    const setPreventSleep = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      await result.current.updateOptions(
        { ...DEFAULT_OPTIONS, brightness: 90 },
        {
          activeProfileId: 'p1',
          activeModal: 'options',
          onPersistProfileStudyPrefs,
          applyDisplay,
          setPreventSleep,
        },
      );
    });
    expect(result.current.options.brightness).toBe(90);
    expect(onPersistProfileStudyPrefs).toHaveBeenCalledTimes(1);
    expect(applyDisplay).not.toHaveBeenCalled();
    expect(setPreventSleep).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.updateOptions(
        { ...result.current.options, resolution: '1920x1080', preventSleep: true },
        {
          activeProfileId: 'p1',
          activeModal: 'options',
          onPersistProfileStudyPrefs,
          applyDisplay,
          setPreventSleep,
        },
      );
    });
    expect(applyDisplay).toHaveBeenCalledWith(
      expect.objectContaining({ resolution: '1920x1080' }),
      'options:screen',
    );
    expect(setPreventSleep).toHaveBeenCalledWith(true);
  });
});
