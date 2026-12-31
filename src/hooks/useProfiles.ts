import { useCallback, useMemo, useState } from 'react';
import {
  createProfile,
  deleteCustomDeck,
  deleteProfile,
  discoverCardsForProfile,
  extractStudyPrefs,
  importProfileBackup,
  loadCustomDecks,
  mergeProfileBackup,
  recordCardOutcome,
  resetProfileProgress,
  saveCustomDeck,
  selectProfile,
  updateProfile,
} from '../core/storage';
import type { ProfilesSavePayload } from '../storage/profileRepository';
import type {
  AppOptions,
  CardOutcomeTelemetry,
  CustomDeck,
  HankoSealConfig,
  Profile,
} from '../types/app';

export function useProfiles() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [customDecks, setCustomDecks] = useState<CustomDeck[]>([]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? null,
    [profiles, activeProfileId],
  );
  const mustCreateProfile = profilesLoaded && !activeProfile;
  const activeDeckId = activeProfile?.activeDeckId ?? 'builtin';

  const hydrateProfilesState = useCallback((state: ProfilesSavePayload, decks: CustomDeck[]) => {
    setProfiles(state.profiles);
    setActiveProfileId(state.activeProfileId);
    setCustomDecks(decks);
    setProfilesLoaded(true);
  }, []);

  const createNewProfile = useCallback(
    async (
      params: { name: string; seal: HankoSealConfig },
      currentOptions: AppOptions,
    ): Promise<Profile> => {
      const next = await createProfile({
        name: params.name,
        seal: params.seal,
        studyPrefs: extractStudyPrefs(currentOptions),
      });
      setProfiles(next.profiles);
      setActiveProfileId(next.activeProfileId);
      setCustomDecks([]);
      return next.created;
    },
    [],
  );

  const selectActiveProfile = useCallback(
    async (profileId: string): Promise<Profile | undefined> => {
      const next = await selectProfile(profileId);
      setProfiles(next.profiles);
      setActiveProfileId(next.activeProfileId);
      const chosen = next.profiles.find((p) => p.id === profileId);
      const decks = await loadCustomDecks(profileId);
      setCustomDecks(decks);
      return chosen;
    },
    [],
  );

  const updateProfileInfo = useCallback(
    async (profileId: string, patch: { name: string; seal: HankoSealConfig }) => {
      const next = await updateProfile(profileId, patch);
      setProfiles(next.profiles);
    },
    [],
  );

  const persistProfileStudyPrefs = useCallback(
    async (profileId: string, nextOptions: AppOptions) => {
      const updated = await updateProfile(profileId, {
        studyPrefs: extractStudyPrefs(nextOptions),
      });
      setProfiles(updated.profiles);
    },
    [],
  );

  const resetProgress = useCallback(async (profileId: string) => {
    const next = await resetProfileProgress(profileId);
    setProfiles(next.profiles);
  }, []);

  const removeProfile = useCallback(async (profileId: string) => {
    const next = await deleteProfile(profileId);
    setProfiles(next.profiles);
    setActiveProfileId(next.activeProfileId);
    if (next.activeProfileId) {
      const decks = await loadCustomDecks(next.activeProfileId);
      setCustomDecks(decks);
    } else {
      setCustomDecks([]);
    }
  }, []);

  const changeActiveDeckId = useCallback(
    async (deckId: string) => {
      if (!activeProfileId) return;
      const next = await updateProfile(activeProfileId, { activeDeckId: deckId });
      setProfiles(next.profiles);
    },
    [activeProfileId],
  );

  const recordOutcome = useCallback(
    async (cardId: string, isCorrect: boolean, telemetry?: CardOutcomeTelemetry) => {
      if (!activeProfileId) return;
      const next = await recordCardOutcome(activeProfileId, cardId, isCorrect, telemetry);
      setProfiles(next.profiles);
    },
    [activeProfileId],
  );

  const saveDeck = useCallback(
    async (deck: CustomDeck) => {
      if (!activeProfileId) return;
      const nextDecks = await saveCustomDeck(activeProfileId, deck);
      setCustomDecks(nextDecks);
    },
    [activeProfileId],
  );

  const deleteDeck = useCallback(
    async (deckId: string) => {
      if (!activeProfileId) return;
      const nextDecks = await deleteCustomDeck(activeProfileId, deckId);
      setCustomDecks(nextDecks);
      if (activeProfile?.activeDeckId === deckId) {
        const next = await updateProfile(activeProfileId, { activeDeckId: 'builtin' });
        setProfiles(next.profiles);
      }
    },
    [activeProfileId, activeProfile?.activeDeckId],
  );

  const importBackup = useCallback(async (rawText: string): Promise<Profile> => {
    const next = await importProfileBackup(rawText);
    setProfiles(next.profiles);
    setActiveProfileId(next.activeProfileId);
    const decks = await loadCustomDecks(next.imported.id);
    setCustomDecks(decks);
    return next.imported;
  }, []);

  const mergeBackup = useCallback(
    async (targetProfileId: string, rawText: string) => {
      const next = await mergeProfileBackup(targetProfileId, rawText);
      setProfiles(next.profiles);
      if (targetProfileId === activeProfileId) {
        const decks = await loadCustomDecks(targetProfileId);
        setCustomDecks(decks);
      }
      return { merged: next.merged, summary: next.summary };
    },
    [activeProfileId],
  );

  const discoverCards = useCallback(
    async (wordIds: string[]) => {
      if (!activeProfileId || wordIds.length === 0) return;
      const next = await discoverCardsForProfile(activeProfileId, wordIds);
      setProfiles(next.profiles);
    },
    [activeProfileId],
  );

  return {
    profiles,
    activeProfile,
    activeProfileId,
    profilesLoaded,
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
  };
}
