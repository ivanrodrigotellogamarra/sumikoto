import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { MainMenu, type MenuActionId } from './components/MainMenu';
import { SakuraCanvas } from './components/SakuraCanvas';
import type { ChapterId } from './components/modals/OptionsModal';
import { loadCustomDecks, loadOptions, loadProfilesState } from './core/storage';
import { computeShellAppearance, useAppOptions } from './hooks/useAppOptions';
import { useProfiles } from './hooks/useProfiles';
import { useSrsClock } from './hooks/useSrsClock';
import { useWindowDisplay } from './hooks/useWindowDisplay';
import type { ActiveModal, AppOptions, HankoSealConfig, PracticeCard } from './types/app';

const AiPracticeModal = lazy(() =>
  import('./components/modals/AiPracticeModal').then((m) => ({ default: m.AiPracticeModal })),
);
const GrammarModal = lazy(() =>
  import('./components/modals/GrammarModal').then((m) => ({ default: m.GrammarModal })),
);
const ImportDeckModal = lazy(() =>
  import('./components/modals/ImportDeckModal').then((m) => ({ default: m.ImportDeckModal })),
);
const KanaModal = lazy(() =>
  import('./components/modals/KanaModal').then((m) => ({ default: m.KanaModal })),
);
const KanjiModal = lazy(() =>
  import('./components/modals/KanjiModal').then((m) => ({ default: m.KanjiModal })),
);
const OptionsModal = lazy(() =>
  import('./components/modals/OptionsModal').then((m) => ({ default: m.OptionsModal })),
);
const PracticeModal = lazy(() =>
  import('./components/modals/PracticeModal').then((m) => ({ default: m.PracticeModal })),
);
const ProfilesModal = lazy(() =>
  import('./components/modals/ProfilesModal').then((m) => ({ default: m.ProfilesModal })),
);
const ProgressModal = lazy(() =>
  import('./components/modals/ProgressModal').then((m) => ({ default: m.ProgressModal })),
);
const SrsStatusModal = lazy(() =>
  import('./components/modals/SrsStatusModal').then((m) => ({ default: m.SrsStatusModal })),
);

export const App: React.FC = () => {
  const [builtinCards, setBuiltinCards] = useState<PracticeCard[]>([]);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [isClosingModal, setIsClosingModal] = useState(false);
  const [initialOptionsChapter, setInitialOptionsChapter] = useState<ChapterId | undefined>(
    undefined,
  );
  const [srsReviewWordIds, setSrsReviewWordIds] = useState<string[] | null>(null);
  const [isTimeSrsSession, setIsTimeSrsSession] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const {
    profiles,
    activeProfile,
    activeProfileId,
    mustCreateProfile,
    customDecks,
    activeDeckId,
    hydrateProfilesState,
    createNewProfile,
    selectActiveProfile,
    updateProfileInfo,
    persistProfileStudyPrefs,
    resetProgress,
    removeProfile,
    changeActiveDeckId,
    recordOutcome,
    saveDeck,
    deleteDeck,
    importBackup,
    mergeBackup,
    discoverCards,
  } = useProfiles();

  const {
    options,
    hydrateOptions,
    syncProfileStudyPrefs,
    setDisplayModeAndSave,
    updateOptions,
  } = useAppOptions();

  const {
    isDesktop,
    isBorderlessFloating,
    showCustomWindowBar,
    hydrateDisplayState,
    applyDisplay,
    toggleFullscreen,
    minimizeWindow,
    quitApp,
    setPreventSleep,
  } = useWindowDisplay({
    onDisplayModeToggle: setDisplayModeAndSave,
  });

  const { srsNowTick, allProfileCardIds, timeSrsSummary } = useSrsClock(
    activeProfile,
    builtinCards,
    customDecks,
  );

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    (async () => {
      const [profilesState, loadedOptions, wordsMod] = await Promise.all([
        loadProfilesState(),
        loadOptions(),
        import('./data/kotobakoWords'),
      ]);
      setBuiltinCards(wordsMod.KOTOBAKO_WORDS as PracticeCard[]);

      const initialProfile = profilesState.profiles.find(
        (p) => p.id === profilesState.activeProfileId,
      );
      const decks = initialProfile ? await loadCustomDecks(initialProfile.id) : [];

      const hash = window.location.hash;
      if (hash.startsWith('#reopen=options')) {
        const parts = hash.slice('#reopen='.length).split(':');
        const chap = decodeURIComponent(parts[1] || '');
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        setInitialOptionsChapter((chap as ChapterId) || 'screen');
        setActiveModal('options');
      }

      const hydratedOpts = hydrateOptions(loadedOptions, initialProfile);
      await hydrateDisplayState();
      await setPreventSleep(hydratedOpts.preventSleep);
      hydrateProfilesState(profilesState, decks);
    })();
  }, [hydrateDisplayState, hydrateOptions, hydrateProfilesState, setPreventSleep]);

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
    }, 140);
  }, [mustCreateProfile, options.disableTextAnimation]);

  const openMenuAction = useCallback(
    (actionId: MenuActionId) => {
      if (actionId === 'exit') {
        quitApp();
        return;
      }

      clearPendingClose();
      if (actionId === 'practice') {
        setSrsReviewWordIds(null);
        setIsTimeSrsSession(false);
      }

      if (actionId === 'srs_review') {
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

      setActiveModal(actionId);
    },
    [clearPendingClose, quitApp, timeSrsSummary.dueCount, timeSrsSummary.dueIds],
  );

  const handleOptionsChange = useCallback(
    (rawNext: AppOptions) =>
      updateOptions(rawNext, {
        activeProfileId,
        activeModal,
        onPersistProfileStudyPrefs: persistProfileStudyPrefs,
        applyDisplay,
        setPreventSleep,
      }),
    [activeModal, activeProfileId, applyDisplay, persistProfileStudyPrefs, setPreventSleep, updateOptions],
  );

  const handleCreateProfile = useCallback(
    (params: { name: string; seal: HankoSealConfig }) => createNewProfile(params, options),
    [createNewProfile, options],
  );

  const handleSelectProfile = useCallback(
    async (profileId: string) => {
      const chosen = await selectActiveProfile(profileId);
      syncProfileStudyPrefs(chosen);
    },
    [selectActiveProfile, syncProfileStudyPrefs],
  );

  const handleStartSrsReview = useCallback(
    async (profileId: string, dueWordIds: string[]) => {
      if (profileId !== activeProfileId) {
        await handleSelectProfile(profileId);
      }
      clearPendingClose();
      setSrsReviewWordIds(dueWordIds);
      setIsTimeSrsSession(true);
      setActiveModal('practice');
    },
    [activeProfileId, clearPendingClose, handleSelectProfile],
  );

  const handleImportProfileBackup = useCallback(
    async (rawText: string) => {
      const imported = await importBackup(rawText);
      syncProfileStudyPrefs(imported);
      return imported;
    },
    [importBackup, syncProfileStudyPrefs],
  );

  const handleMergeProfileBackup = useCallback(
    async (profileId: string, rawText: string) => mergeBackup(profileId, rawText),
    [mergeBackup],
  );

  const visibleModal: ActiveModal = mustCreateProfile ? 'profiles' : activeModal;

  const { shellClasses, menuBg, isPixel, hasWindowBar } = computeShellAppearance({
    options,
    isDesktop,
    showCustomWindowBar,
    isBorderlessFloating,
  });

  const isMacDesktop =
    isDesktop &&
    typeof navigator !== 'undefined' &&
    /Mac/i.test(navigator.platform || navigator.userAgent);
  const mainClasses = isMacDesktop ? `${shellClasses} is-mac-desktop` : shellClasses;

  return (
    <main className={mainClasses} style={{ filter: `brightness(${options.brightness}%)` }}>
      {isMacDesktop ? <div className="mac-titlebar-drag-strip" aria-hidden="true" /> : null}
      {hasWindowBar ? (
        <div className="custom-window-bar" aria-label="Controles de ventana">
          <div className="custom-window-actions">
            <button
              type="button"
              className="custom-win-btn is-close"
              title="Cerrar"
              aria-label="Cerrar aplicación"
              onClick={quitApp}
            >
              ×
            </button>
            <button
              type="button"
              className="custom-win-btn"
              title="Minimizar"
              aria-label="Minimizar ventana"
              onClick={minimizeWindow}
            >
              —
            </button>
            <button
              type="button"
              className="custom-win-btn"
              title="Pantalla completa (F11)"
              aria-label="Pantalla completa"
              onClick={() => {
                toggleFullscreen().catch(() => {});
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

        <MainMenu
          profiles={profiles}
          activeProfile={activeProfile}
          activeProfileId={activeProfileId}
          options={options}
          timeSrsSummary={timeSrsSummary}
          isKeyboardBlocked={(activeModal !== null && !isClosingModal) || mustCreateProfile}
          onMenuAction={openMenuAction}
          onSelectProfile={(profileId) => {
            void handleSelectProfile(profileId);
          }}
          onOpenProgress={() => {
            clearPendingClose();
            setActiveModal('progress');
          }}
          onOpenProfiles={() => {
            clearPendingClose();
            setActiveModal('profiles');
          }}
          onVisualThemeChange={(visualTheme) => {
            void handleOptionsChange({ ...options, visualTheme });
          }}
        />

        {visibleModal ? (
          <div
            key={visibleModal}
            className={`modal-transition-shell is-modal-${visibleModal} ${
              isClosingModal ? 'is-closing' : ''
            }`}
          >
            <Suspense fallback={<div className="modal-lazy-fallback" aria-busy="true" />}>
              {visibleModal === 'profiles' ? (
              <ProfilesModal
                profiles={profiles}
                activeProfileId={activeProfileId}
                totalBuiltinCount={builtinCards.length}
                options={options}
                mandatory={mustCreateProfile}
                onClose={closeModalWithAnimation}
                onCreateProfile={handleCreateProfile}
                onSelectProfile={handleSelectProfile}
                onUpdateProfile={updateProfileInfo}
                onResetProgress={resetProgress}
                onDeleteProfile={removeProfile}
                onImportProfileBackup={handleImportProfileBackup}
                onMergeProfileBackup={handleMergeProfileBackup}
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
                builtinCards={builtinCards}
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
                builtinCards={builtinCards}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                srsWordIds={srsReviewWordIds}
                isTimeSrsSession={isTimeSrsSession}
                onUpdateOptions={handleOptionsChange}
                onChangeDeckId={changeActiveDeckId}
                onClose={closeModalWithAnimation}
                onRecordCardOutcome={recordOutcome}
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
                builtinCards={builtinCards}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                onChangeDeckId={changeActiveDeckId}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'grammar' ? (
              <GrammarModal
                activeProfile={activeProfile}
                builtinCards={builtinCards}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                onChangeDeckId={changeActiveDeckId}
                onClose={closeModalWithAnimation}
              />
            ) : null}

            {visibleModal === 'ai_practice' ? (
              <AiPracticeModal
                activeProfile={activeProfile}
                builtinCards={builtinCards}
                customDecks={customDecks}
                activeDeckId={activeDeckId}
                options={options}
                onChangeDeckId={changeActiveDeckId}
                onUpdateOptions={handleOptionsChange}
                onDiscoverCards={discoverCards}
                onPracticeWordIds={(wordIds) => {
                  clearPendingClose();
                  setSrsReviewWordIds(wordIds);
                  setIsTimeSrsSession(false);
                  setActiveModal('practice');
                }}
                onSaveCustomDeck={saveDeck}
                onPracticeCustomDeck={async (deckId) => {
                  await changeActiveDeckId(deckId);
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
                builtinCount={builtinCards.length}
                customDecks={customDecks}
                options={options}
                onClose={closeModalWithAnimation}
                onSaveDeck={saveDeck}
                onDeleteDeck={deleteDeck}
                onPracticeDeck={async (deckId) => {
                  await changeActiveDeckId(deckId);
                  clearPendingClose();
                  setSrsReviewWordIds(null);
                  setActiveModal('practice');
                }}
              />
            ) : null}
            </Suspense>
          </div>
        ) : null}
      </div>
    </main>
  );
};

export default App;
