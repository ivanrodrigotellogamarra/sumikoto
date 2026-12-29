import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HankoSeal } from './components/HankoSeal';
import { SakuraCanvas } from './components/SakuraCanvas';
import { SumiSelect } from './components/SumiSelect';
import { ImportDeckModal } from './components/modals/ImportDeckModal';
import { AiPracticeModal } from './components/modals/AiPracticeModal';
import { GrammarModal } from './components/modals/GrammarModal';
import { KanaModal } from './components/modals/KanaModal';
import { KanjiModal } from './components/modals/KanjiModal';
import { OptionsModal, type ChapterId } from './components/modals/OptionsModal';
import { PracticeModal } from './components/modals/PracticeModal';
import { ProfilesModal } from './components/modals/ProfilesModal';
import { ProgressModal } from './components/modals/ProgressModal';
import { SrsStatusModal } from './components/modals/SrsStatusModal';
import { soundEngine } from './core/audio';
import { computeTimeSrsSummary } from './core/srs';
import {
  DEFAULT_OPTIONS,
  DEFAULT_SEAL,
  VISUAL_THEME_META,
  createProfile,
  deleteCustomDeck,
  deleteProfile,
  discoverCardsForProfile,
  extractStudyPrefs,
  importProfileBackup,
  loadCustomDecks,
  loadOptions,
  loadProfilesState,
  recordCardOutcome,
  resetProfileProgress,
  saveCustomDeck,
  saveOptions,
  selectProfile,
  updateProfile,
} from './core/storage';
import { KOTOBAKO_WORDS } from './data/kotobakoWords';
import type {
  ActiveModal,
  AppOptions,
  CardOutcomeTelemetry,
  CustomDeck,
  HankoSealConfig,
  PracticeCard,
  Profile,
  VisualTheme,
} from './types/app';

type MenuActionId =
  | 'practice'
  | 'srs_review'
  | 'kana'
  | 'kanji'
  | 'grammar'
  | 'ai_practice'
  | 'profiles'
  | 'options'
  | 'import'
  | 'exit';

const MENU_ITEMS: { id: MenuActionId; label: string; kanji: string }[] = [
  { id: 'practice', label: 'COMENZAR', kanji: '始' },
  { id: 'srs_review', label: 'REPASO SRS', kanji: '復' },
  { id: 'kana', label: 'KANA', kanji: '仮' },
  { id: 'kanji', label: 'KANJI', kanji: '漢' },
  { id: 'grammar', label: 'GRAMÁTICA', kanji: '文' },
  { id: 'ai_practice', label: 'PRÁCTICA IA', kanji: '話' },
  { id: 'profiles', label: 'PERFILES', kanji: '名' },
  { id: 'options', label: 'OPCIONES', kanji: '書' },
  { id: 'import', label: 'IMPORTAR MAZO', kanji: '冊' },
  { id: 'exit', label: 'SALIR', kanji: '終' },
];

const BUILTIN_CARDS: PracticeCard[] = KOTOBAKO_WORDS as PracticeCard[];

function parseResolution(res: string): { width: number; height: number } {
  const m = res.match(/^(\d+)x(\d+)$/);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return { width: 1280, height: 720 };
}

export const App: React.FC = () => {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [isClosingModal, setIsClosingModal] = useState(false);
  const [pressedMenuId, setPressedMenuId] = useState<MenuActionId | null>(null);
  const [initialOptionsChapter, setInitialOptionsChapter] = useState<ChapterId | undefined>(undefined);
  const [srsReviewWordIds, setSrsReviewWordIds] = useState<string[] | null>(null);
  const [isTimeSrsSession, setIsTimeSrsSession] = useState(false);
  const [srsNowTick, setSrsNowTick] = useState(() => Date.now());
  const [isBorderlessFloating, setIsBorderlessFloating] = useState(false);
  const [showCustomWindowBar, setShowCustomWindowBar] = useState(false);
  const [menuProfileMenuOpen, setMenuProfileMenuOpen] = useState(false);

  const closeTimerRef = useRef<number | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const menuProfileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuProfileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuProfileRef.current && !menuProfileRef.current.contains(e.target as Node)) {
        setMenuProfileMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuProfileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [menuProfileMenuOpen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
    };
  }, []);

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [customDecks, setCustomDecks] = useState<CustomDeck[]>([]);
  const [options, setOptions] = useState<AppOptions>(DEFAULT_OPTIONS);

  const applyProfileStudyPrefs = useCallback(
    (baseOpts: AppOptions, profile: Profile | undefined): AppOptions => {
      if (!profile?.studyPrefs) return baseOpts;
      return {
        ...baseOpts,
        ...profile.studyPrefs,
      };
    },
    [],
  );

  useEffect(() => {
    (async () => {
      const [profilesState, loadedOptions] = await Promise.all([
        loadProfilesState(),
        loadOptions(),
      ]);

      setProfiles(profilesState.profiles);
      setActiveProfileId(profilesState.activeProfileId);

      const initialProfile = profilesState.profiles.find(
        (p) => p.id === profilesState.activeProfileId,
      );
      if (initialProfile) {
        const decks = await loadCustomDecks(initialProfile.id);
        setCustomDecks(decks);
      }

      const hydratedOpts = applyProfileStudyPrefs(loadedOptions, initialProfile);

      const hash = window.location.hash;
      if (hash.startsWith('#reopen=options')) {
        const parts = hash.slice('#reopen='.length).split(':');
        const chap = decodeURIComponent(parts[1] || '');
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        setInitialOptionsChapter((chap as ChapterId) || 'screen');
        setActiveModal('options');
      }

      if (window.sumikotoAPI?.getWindowDisplay) {
        const winState = await window.sumikotoAPI.getWindowDisplay();
        setIsBorderlessFloating(Boolean(winState?.isBorderlessFloating));
        setShowCustomWindowBar(Boolean(winState?.showCustomWindowBar));
      }
      if (window.sumikotoAPI?.setPreventSleep) {
        await window.sumikotoAPI.setPreventSleep(hydratedOpts.preventSleep);
      }

      setOptions(hydratedOpts);
      soundEngine.setOptions(hydratedOpts);
      soundEngine.startBgm();
      setProfilesLoaded(true);
    })();

    const resumeBgmOnGesture = () => {
      soundEngine.startBgm();
    };
    window.addEventListener('pointerdown', resumeBgmOnGesture, { once: true });
    window.addEventListener('keydown', resumeBgmOnGesture, { once: true });

    return () => {
      window.removeEventListener('pointerdown', resumeBgmOnGesture);
      window.removeEventListener('keydown', resumeBgmOnGesture);
      soundEngine.stopBgm();
    };
  }, [applyProfileStudyPrefs]);

  useEffect(() => {
    if (options.scrollSensitivity === 5) return;
    const scale = options.scrollSensitivity / 5;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) < 0.01) return;
      let el = e.target instanceof Element ? e.target : null;
      while (el && el !== document.body && el !== document.documentElement) {
        const style = window.getComputedStyle(el);
        const canScroll =
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 1;
        if (canScroll) {
          el.scrollTop += e.deltaY * scale;
          e.preventDefault();
          return;
        }
        el = el.parentElement;
      }
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [options.scrollSensitivity]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? null,
    [profiles, activeProfileId],
  );
  const mustCreateProfile = profilesLoaded && !activeProfile;
  const activeDeckId = activeProfile?.activeDeckId ?? 'builtin';

  // Reloj en vivo para la cuenta regresiva del botón REPASO SRS (estilo Wagotabi)
  useEffect(() => {
    const id = window.setInterval(() => setSrsNowTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const allProfileCardIds = useMemo(() => {
    const s = new Set<string>();
    for (const c of BUILTIN_CARDS) s.add(c.id);
    for (const d of customDecks) {
      for (const c of d.cards) s.add(c.id);
    }
    return s;
  }, [customDecks]);

  const timeSrsSummary = useMemo(
    () => computeTimeSrsSummary(activeProfile?.srsMap, allProfileCardIds, srsNowTick),
    [activeProfile?.srsMap, allProfileCardIds, srsNowTick],
  );

  // F11 toggles fullscreen cleanly inside Electron desktop
  useEffect(() => {
    const onF11 = (e: KeyboardEvent) => {
      if (e.key !== 'F11' || !window.sumikotoAPI?.toggleFullscreen) return;
      e.preventDefault();
      window.sumikotoAPI.toggleFullscreen().then((st) => {
        setIsBorderlessFloating(Boolean(st.isBorderlessFloating));
        setShowCustomWindowBar(Boolean(st.showCustomWindowBar));
        setOptions((prev) => {
          const next = { ...prev, displayMode: st.displayMode };
          saveOptions(next).catch(() => {});
          return next;
        });
      }).catch(() => {});
    };
    window.addEventListener('keydown', onF11);
    return () => window.removeEventListener('keydown', onF11);
  }, []);

  const clearPendingClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosingModal(false);
  }, []);

  const closeModalWithAnimation = useCallback(() => {
    if (mustCreateProfile) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (options.disableTextAnimation) {
      setActiveModal(null);
      setSrsReviewWordIds(null);
      setIsTimeSrsSession(false);
      setInitialOptionsChapter(undefined);
      setIsClosingModal(false);
      return;
    }
    setIsClosingModal(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setActiveModal(null);
      setSrsReviewWordIds(null);
      setIsTimeSrsSession(false);
      setInitialOptionsChapter(undefined);
      setIsClosingModal(false);
    }, 190);
  }, [mustCreateProfile, options.disableTextAnimation]);

  const openMenuAction = useCallback(
    (actionId: MenuActionId) => {
      if (actionId === 'exit') {
        if (window.sumikotoAPI?.quitApp) {
          window.sumikotoAPI.quitApp();
        } else {
          window.close();
        }
        return;
      }

      clearPendingClose();
      if (actionId === 'practice') {
        setSrsReviewWordIds(null);
        setIsTimeSrsSession(false);
      }

      if (actionId === 'srs_review') {
        if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
        setPressedMenuId(actionId);
        pressTimerRef.current = window.setTimeout(() => {
          pressTimerRef.current = null;
          setPressedMenuId(null);
        }, 260);
        soundEngine.playConfirm();
        setSelectedIndex(null);
        if (timeSrsSummary.dueCount > 0) {
          setSrsReviewWordIds(timeSrsSummary.dueIds);
          setIsTimeSrsSession(true);
          setActiveModal('practice');
        } else {
          setSrsReviewWordIds(null);
          setIsTimeSrsSession(false);
          setActiveModal('srs_status');
        }
        return;
      }

      if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
      setPressedMenuId(actionId);
      pressTimerRef.current = window.setTimeout(() => {
        pressTimerRef.current = null;
        setPressedMenuId(null);
      }, 260);

      soundEngine.playConfirm();
      setMenuProfileMenuOpen(false);
      setSelectedIndex(null);
      setActiveModal(actionId);
    },
    [clearPendingClose, timeSrsSummary.dueCount, timeSrsSummary.dueIds],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeModal !== null || mustCreateProfile) return;
      const kb = options.keyBindings;
      if (e.key === kb.down || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        soundEngine.playHover();
        setSelectedIndex((prev) => (prev === null ? 0 : (prev + 1) % MENU_ITEMS.length));
      } else if (e.key === kb.up || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        soundEngine.playHover();
        setSelectedIndex((prev) =>
          prev === null ? MENU_ITEMS.length - 1 : (prev - 1 + MENU_ITEMS.length) % MENU_ITEMS.length,
        );
      } else if (e.key === kb.confirm || e.key === 'Enter' || e.key === ' ') {
        if (selectedIndex === null) return;
        e.preventDefault();
        openMenuAction(MENU_ITEMS[selectedIndex].id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal, mustCreateProfile, selectedIndex, openMenuAction, options.keyBindings]);

  const handleOptionsChange = async (rawNext: AppOptions) => {
    const next: AppOptions = { ...rawNext };

    const displayModeChanged = rawNext.displayMode !== options.displayMode;
    const behaviorChanged = rawNext.smallInterfaceBehavior !== options.smallInterfaceBehavior;
    const smallChanged = rawNext.smallInterface !== options.smallInterface;
    const resolutionChanged = rawNext.resolution !== options.resolution;
    const sleepChanged = rawNext.preventSleep !== options.preventSleep;

    if (displayModeChanged && next.smallInterface !== 'none') {
      if (
        (next.displayMode === 'fullscreen' && next.smallInterfaceBehavior !== 'keep_display') ||
        (next.displayMode === 'borderless' && next.smallInterfaceBehavior === 'switch_windowed') ||
        (next.displayMode === 'windowed' && next.smallInterfaceBehavior === 'borderless_fit')
      ) {
        next.smallInterfaceBehavior = 'keep_display';
      }
    } else if (behaviorChanged || (smallChanged && next.smallInterface !== 'none')) {
      if (next.smallInterfaceBehavior === 'switch_windowed') {
        next.displayMode = 'windowed';
      } else if (next.smallInterfaceBehavior === 'borderless_fit') {
        next.displayMode = 'borderless';
      }
    }

    setOptions(next);
    soundEngine.setOptions(next);
    await saveOptions(next);

    // Guardar preferencias de estudio también en el perfil activo
    if (activeProfile) {
      const updated = await updateProfile(activeProfile.id, {
        studyPrefs: extractStudyPrefs(next),
      });
      setProfiles(updated.profiles);
    }

    if (displayModeChanged || behaviorChanged || smallChanged || resolutionChanged) {
      if (window.sumikotoAPI?.applyWindowDisplay) {
        const { width, height } = parseResolution(next.resolution);
        const winState = await window.sumikotoAPI.applyWindowDisplay({
          displayMode: next.displayMode,
          width,
          height,
          smallInterface: next.smallInterface,
          smallInterfaceBehavior: next.smallInterfaceBehavior,
          reopenAnchor: activeModal === 'options' ? 'options:screen' : undefined,
        });
        setIsBorderlessFloating(Boolean(winState?.isBorderlessFloating));
        setShowCustomWindowBar(Boolean(winState?.showCustomWindowBar));
      } else if (document.fullscreenEnabled) {
        if (next.displayMode === 'fullscreen' && !document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else if (next.displayMode !== 'fullscreen' && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
    }

    if (sleepChanged && window.sumikotoAPI?.setPreventSleep) {
      await window.sumikotoAPI.setPreventSleep(next.preventSleep);
    }
  };

  const handleCreateProfile = async (params: { name: string; seal: HankoSealConfig }) => {
    const next = await createProfile({
      name: params.name,
      seal: params.seal,
      studyPrefs: extractStudyPrefs(options),
    });
    setProfiles(next.profiles);
    setActiveProfileId(next.activeProfileId);
    setCustomDecks([]);
  };

  const handleSelectProfile = async (profileId: string) => {
    const next = await selectProfile(profileId);
    setProfiles(next.profiles);
    setActiveProfileId(next.activeProfileId);
    const chosen = next.profiles.find((p) => p.id === profileId);
    const decks = await loadCustomDecks(profileId);
    setCustomDecks(decks);
    const mergedOpts = applyProfileStudyPrefs(options, chosen);
    setOptions(mergedOpts);
    soundEngine.setOptions(mergedOpts);
  };

  const handleUpdateProfile = async (
    profileId: string,
    patch: { name: string; seal: HankoSealConfig },
  ) => {
    const next = await updateProfile(profileId, patch);
    setProfiles(next.profiles);
  };

  const handleResetProgress = async (profileId: string) => {
    const next = await resetProfileProgress(profileId);
    setProfiles(next.profiles);
  };

  const handleDeleteProfile = async (profileId: string) => {
    const next = await deleteProfile(profileId);
    setProfiles(next.profiles);
    setActiveProfileId(next.activeProfileId);
    if (next.activeProfileId) {
      const decks = await loadCustomDecks(next.activeProfileId);
      setCustomDecks(decks);
    } else {
      setCustomDecks([]);
    }
  };

  const handleChangeDeckId = async (deckId: string) => {
    if (!activeProfile) return;
    const next = await updateProfile(activeProfile.id, { activeDeckId: deckId });
    setProfiles(next.profiles);
  };

  const handleRecordCardOutcome = async (
    cardId: string,
    isCorrect: boolean,
    telemetry?: CardOutcomeTelemetry,
  ) => {
    if (!activeProfile) return;
    const next = await recordCardOutcome(activeProfile.id, cardId, isCorrect, telemetry);
    setProfiles(next.profiles);
  };

  const handleSaveCustomDeck = async (deck: CustomDeck) => {
    if (!activeProfile) return;
    const nextDecks = await saveCustomDeck(activeProfile.id, deck);
    setCustomDecks(nextDecks);
  };

  const handleDeleteCustomDeck = async (deckId: string) => {
    if (!activeProfile) return;
    const nextDecks = await deleteCustomDeck(activeProfile.id, deckId);
    setCustomDecks(nextDecks);
    if (activeProfile.activeDeckId === deckId) {
      const next = await updateProfile(activeProfile.id, { activeDeckId: 'builtin' });
      setProfiles(next.profiles);
    }
  };

  const handleStartSrsReview = async (profileId: string, dueWordIds: string[]) => {
    if (profileId !== activeProfileId) {
      await handleSelectProfile(profileId);
    }
    clearPendingClose();
    setSrsReviewWordIds(dueWordIds);
    setIsTimeSrsSession(true);
    setActiveModal('practice');
  };

  const handleImportProfileBackup = async (rawText: string): Promise<Profile> => {
    const next = await importProfileBackup(rawText);
    setProfiles(next.profiles);
    setActiveProfileId(next.activeProfileId);
    const decks = await loadCustomDecks(next.imported.id);
    setCustomDecks(decks);
    const mergedOpts = applyProfileStudyPrefs(options, next.imported);
    setOptions(mergedOpts);
    soundEngine.setOptions(mergedOpts);
    return next.imported;
  };

  const handleDiscoverCards = async (wordIds: string[]) => {
    if (!activeProfile || wordIds.length === 0) return;
    const next = await discoverCardsForProfile(activeProfile.id, wordIds);
    setProfiles(next.profiles);
  };

  const visibleModal: ActiveModal = mustCreateProfile ? 'profiles' : activeModal;

  const isPixel = options.visualTheme === 'pixel';
  const menuBg = isPixel
    ? './assets/pixel/bg_menu_pixel.png'
    : options.visualTheme === 'sumie_dark'
      ? './assets/sumie/bg_menu_dark.png'
      : options.visualTheme === 'indigo_night'
        ? './assets/sumie/bg_menu_indigo.png'
        : './assets/sumie/bg_menu_sumie.png';

  const useLetterboxStage =
    options.smallInterface !== 'none' &&
    (!window.sumikotoAPI?.isDesktop || options.smallInterfaceBehavior === 'keep_display');

  const aspectClass = useLetterboxStage
    ? `ui-aspect-${options.smallInterface.replace(':', '-')}`
    : '';

  const themeClass =
    options.visualTheme === 'pixel'
      ? 'theme-pixel'
      : options.visualTheme === 'sumie_dark'
        ? 'theme-sumie theme-dark theme-sumie-dark'
        : options.visualTheme === 'indigo_night'
          ? 'theme-sumie theme-dark theme-indigo-night'
          : options.visualTheme === 'sakura_warm'
            ? 'theme-sumie theme-sakura-warm'
            : 'theme-sumie';

  const hasWindowBar = Boolean(showCustomWindowBar && window.sumikotoAPI?.isDesktop);

  const shellClasses = [
    'viewport-shell',
    themeClass,
    hasWindowBar ? 'has-custom-window-bar' : '',
    `font-scale-${options.fontSize}`,
    `cursor-size-${options.cursorSize}`,
    options.lightEffects ? '' : 'no-light-effects',
    options.disableFlashingEffects ? 'no-flashing-effects' : '',
    options.disableTextAnimation ? 'no-text-animation' : '',
    aspectClass,
    isBorderlessFloating ? 'is-borderless-floating' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <main className={shellClasses} style={{ filter: `brightness(${options.brightness}%)` }}>
      {showCustomWindowBar && window.sumikotoAPI?.isDesktop ? (
        <div className="custom-window-bar" aria-label="Controles de ventana">
          <div className="custom-window-actions">
            <button
              type="button"
              className="custom-win-btn is-close"
              title="Cerrar"
              aria-label="Cerrar aplicación"
              onClick={() => window.sumikotoAPI?.quitApp?.()}
            >
              ×
            </button>
            <button
              type="button"
              className="custom-win-btn"
              title="Minimizar"
              aria-label="Minimizar ventana"
              onClick={() => window.sumikotoAPI?.minimizeWindow?.()}
            >
              —
            </button>
            <button
              type="button"
              className="custom-win-btn"
              title="Pantalla completa (F11)"
              aria-label="Pantalla completa"
              onClick={() => {
                window.sumikotoAPI?.toggleFullscreen?.().then((st) => {
                  setIsBorderlessFloating(Boolean(st.isBorderlessFloating));
                  setShowCustomWindowBar(Boolean(st.showCustomWindowBar));
                  const next = { ...options, displayMode: st.displayMode };
                  setOptions(next);
                  saveOptions(next).catch(() => {});
                }).catch(() => {});
              }}
            >
              ⛶
            </button>
          </div>
          <div className="custom-window-drag-strip" aria-hidden="true" />
        </div>
      ) : null}
      <div className={`menu-stage ${visibleModal && !isClosingModal ? 'is-modal-active' : ''}`}>
        <img
          src={menuBg}
          alt=""
          className={`menu-backdrop-img ${isPixel ? 'is-pixel-bg' : 'is-sumie-bg'}`}
          draggable={false}
        />

        <SakuraCanvas
          intensity={options.petalsIntensity}
          targetFps={options.targetFps}
          lightEffects={options.lightEffects}
        />

        <div className="stage-left-column">
          <header className="sumikoto-title-block">
            <div className="sumikoto-title-seal-row">
              <span className="sumikoto-logo-seal" lang="ja" aria-hidden="true">
                墨言
              </span>
              <div className="sumikoto-title-text">
                <h1 className="sumikoto-logo-word">SUMIKOTO</h1>
                <p className="sumikoto-logo-sub">Práctica de japonés · Escritura y lectura</p>
              </div>
            </div>
            <div className="sumikoto-brush-rule" aria-hidden="true" />
          </header>

          <nav
            className="menu-stack"
            aria-label="Menú principal"
            onMouseLeave={() => setSelectedIndex(null)}
          >
            {MENU_ITEMS.map((item, index) => {
              const isSelected = index === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  style={{ ['--item-idx' as string]: index }}
                  className={`sumie-menu-btn ${isSelected ? 'is-selected' : ''} ${
                    item.id === 'practice' ? 'is-primary' : ''
                  } ${item.id === 'srs_review' ? 'has-srs-badge' : ''} ${
                    pressedMenuId === item.id ? 'is-pressed' : ''
                  }`}
                  onMouseEnter={() => {
                    if (selectedIndex !== index) {
                      soundEngine.playHover();
                      setSelectedIndex(index);
                    }
                  }}
                  onMouseLeave={() => {
                    setSelectedIndex((prev) => (prev === index ? null : prev));
                  }}
                  onClick={() => {
                    setSelectedIndex(index);
                    openMenuAction(item.id);
                  }}
                >
                  <span className="sumie-btn-kanji" lang="ja" aria-hidden="true">
                    {item.kanji}
                  </span>
                  <span className="sumie-btn-label">{item.label}</span>
                  {item.id === 'srs_review' ? (
                    <span
                      className={`sumie-srs-badge ${
                        timeSrsSummary.dueCount > 0
                          ? 'is-due'
                          : timeSrsSummary.totalInTimeSrs > 0
                            ? 'is-waiting'
                            : 'is-empty'
                      }`}
                    >
                      {timeSrsSummary.countdownLabel}
                    </span>
                  ) : null}
                  <span className="sumie-btn-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sello del perfil activo con desplegable rápido de cambio de perfil */}
        <div className="menu-profile-switcher" ref={menuProfileRef}>
          <button
            type="button"
            className={`profile-corner-btn ${menuProfileMenuOpen ? 'is-open' : ''}`}
            aria-haspopup="menu"
            aria-expanded={menuProfileMenuOpen}
            onMouseEnter={() => soundEngine.playHover()}
            onClick={() => {
              soundEngine.playHover();
              setMenuProfileMenuOpen((v) => !v);
            }}
            title="Cambiar de perfil o ver progreso"
          >
            <HankoSeal seal={activeProfile?.seal ?? DEFAULT_SEAL} size={34} />
            <strong className="profile-corner-name">
              {activeProfile ? activeProfile.name : 'Perfil'}
            </strong>
          </button>

          {menuProfileMenuOpen ? (
            <div className="menu-profile-dropdown" role="menu" aria-label="Cambiar perfil">
              {profiles.map((profile) => {
                const isCurrent = profile.id === activeProfileId;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isCurrent}
                    className={`menu-profile-option ${isCurrent ? 'is-active' : ''}`}
                    onMouseEnter={() => soundEngine.playHover()}
                    onClick={() => {
                      setMenuProfileMenuOpen(false);
                      if (!isCurrent) {
                        soundEngine.playConfirm();
                        void handleSelectProfile(profile.id);
                      } else {
                        soundEngine.playHover();
                      }
                    }}
                  >
                    <HankoSeal seal={profile.seal} size={24} />
                    <span className="menu-profile-option-name">{profile.name}</span>
                    {isCurrent ? (
                      <span className="menu-profile-option-check" aria-hidden="true">
                        ✓
                      </span>
                    ) : null}
                  </button>
                );
              })}
              <div className="menu-profile-actions-sep" />
              <button
                type="button"
                role="menuitem"
                className="menu-profile-footer-btn"
                onMouseEnter={() => soundEngine.playHover()}
                onClick={() => {
                  setMenuProfileMenuOpen(false);
                  clearPendingClose();
                  soundEngine.playConfirm();
                  setSelectedIndex(null);
                  setActiveModal('progress');
                }}
              >
                Ver progreso
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-profile-footer-btn"
                onMouseEnter={() => soundEngine.playHover()}
                onClick={() => {
                  setMenuProfileMenuOpen(false);
                  clearPendingClose();
                  soundEngine.playConfirm();
                  setSelectedIndex(null);
                  setActiveModal('profiles');
                }}
              >
                Gestionar perfiles
              </button>
            </div>
          ) : null}
        </div>

        <footer className="stage-footer is-right-only">
          <div className="footer-right">
            <SumiSelect
              className="footer-theme-select"
              value={options.visualTheme}
              ariaLabel="Estilo visual"
              title="Cambiar estilo visual"
              options={VISUAL_THEME_META.map((t) => ({
                value: t.id,
                label: t.label,
              }))}
              onChange={(val) => {
                soundEngine.playHover();
                handleOptionsChange({
                  ...options,
                  visualTheme: val as VisualTheme,
                });
              }}
            />
          </div>
        </footer>

        {visibleModal ? (
          <div
            key={visibleModal}
            className={`modal-transition-shell is-modal-${visibleModal} ${
              isClosingModal ? 'is-closing' : ''
            }`}
          >
            {visibleModal === 'profiles' ? (
              <ProfilesModal
                profiles={profiles}
                activeProfileId={activeProfileId}
                totalBuiltinCount={BUILTIN_CARDS.length}
                options={options}
                mandatory={mustCreateProfile}
                onClose={closeModalWithAnimation}
                onCreateProfile={handleCreateProfile}
                onSelectProfile={handleSelectProfile}
                onUpdateProfile={handleUpdateProfile}
                onResetProgress={handleResetProgress}
                onDeleteProfile={handleDeleteProfile}
                onImportProfileBackup={handleImportProfileBackup}
                onStartSrsReview={handleStartSrsReview}
              />
            ) : null}

            {visibleModal === 'srs_status' ? (
              <SrsStatusModal
                activeProfile={activeProfile}
                allProfileCardIds={allProfileCardIds}
                nowTick={srsNowTick}
                options={options}
                onGoPractice={() => {
                  clearPendingClose();
                  setSrsReviewWordIds(null);
                  setIsTimeSrsSession(false);
                  setActiveModal('practice');
                }}
                onGoProgress={() => {
                  clearPendingClose();
                  setActiveModal('progress');
                }}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'progress' ? (
              <ProgressModal
                activeProfile={activeProfile}
                profiles={profiles}
                builtinCards={BUILTIN_CARDS}
                customDecks={customDecks}
                options={options}
                onClose={closeModalWithAnimation}
                onSelectProfile={handleSelectProfile}
                onStartTimeSrsReview={(dueIds) => {
                  clearPendingClose();
                  setSrsReviewWordIds(dueIds);
                  setIsTimeSrsSession(true);
                  setActiveModal('practice');
                }}
                onPracticeBlockPending={(wordIds) => {
                  clearPendingClose();
                  setSrsReviewWordIds(wordIds);
                  setIsTimeSrsSession(false);
                  setActiveModal('practice');
                }}
              />
            ) : null}

            {visibleModal === 'practice' ? (
              <PracticeModal
                activeProfile={activeProfile}
                builtinCards={BUILTIN_CARDS}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                srsWordIds={srsReviewWordIds}
                isTimeSrsSession={isTimeSrsSession}
                onUpdateOptions={handleOptionsChange}
                onChangeDeckId={handleChangeDeckId}
                onClose={closeModalWithAnimation}
                onRecordCardOutcome={handleRecordCardOutcome}
              />
            ) : null}

            {visibleModal === 'kana' ? (
              <KanaModal
                activeProfile={activeProfile}
                options={options}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'kanji' ? (
              <KanjiModal
                activeProfile={activeProfile}
                builtinCards={BUILTIN_CARDS}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                onChangeDeckId={handleChangeDeckId}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'grammar' ? (
              <GrammarModal
                activeProfile={activeProfile}
                builtinCards={BUILTIN_CARDS}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                onChangeDeckId={handleChangeDeckId}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'ai_practice' ? (
              <AiPracticeModal
                activeProfile={activeProfile}
                builtinCards={BUILTIN_CARDS}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                onChangeDeckId={handleChangeDeckId}
                onUpdateOptions={handleOptionsChange}
                onDiscoverCards={handleDiscoverCards}
                onPracticeWordIds={(wordIds) => {
                  clearPendingClose();
                  setSrsReviewWordIds(wordIds);
                  setIsTimeSrsSession(false);
                  setActiveModal('practice');
                }}
                onSaveCustomDeck={handleSaveCustomDeck}
                onPracticeCustomDeck={async (deckId) => {
                  await handleChangeDeckId(deckId);
                  clearPendingClose();
                  setSrsReviewWordIds(null);
                  setIsTimeSrsSession(false);
                  setActiveModal('practice');
                }}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'options' ? (
              <OptionsModal
                options={options}
                initialChapter={initialOptionsChapter}
                onChange={handleOptionsChange}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'import' ? (
              <ImportDeckModal
                activeProfile={activeProfile}
                builtinCount={BUILTIN_CARDS.length}
                customDecks={customDecks}
                options={options}
                onClose={closeModalWithAnimation}
                onSaveDeck={handleSaveCustomDeck}
                onDeleteDeck={handleDeleteCustomDeck}
                onPracticeDeck={async (deckId) => {
                  await handleChangeDeckId(deckId);
                  clearPendingClose();
                  setSrsReviewWordIds(null);
                  setActiveModal('practice');
                }}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </main>
  );
};

export default App;
