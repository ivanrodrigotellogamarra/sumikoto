import { getPlatform } from '../platform';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_KANA_SELECTION,
  DEFAULT_KANA_SETTINGS,
  DEFAULT_KANJI_SETTINGS,
  DEFAULT_OPTIONS,
  DEFAULT_SEAL,
  HANKO_COLORS,
  HANKO_GLYPHS,
  VISUAL_THEME_META,
  createAiDataRepository,
  createBackupService,
  createDeckRepository,
  createOptionsRepository,
  createProfileRepository,
  createStudyModesRepository,
  extractStudyPrefs,
  normalizeVisualTheme,
  type VisualThemeMeta,
} from '../storage';

export {
  DEFAULT_AI_CONFIG,
  DEFAULT_KANA_SELECTION,
  DEFAULT_KANA_SETTINGS,
  DEFAULT_KANJI_SETTINGS,
  DEFAULT_OPTIONS,
  DEFAULT_SEAL,
  HANKO_COLORS,
  HANKO_GLYPHS,
  VISUAL_THEME_META,
  extractStudyPrefs,
  normalizeVisualTheme,
};
export type { VisualThemeMeta };

const getStorage = () => getPlatform().storage;

const optionsRepo = createOptionsRepository(getStorage);
const profileRepo = createProfileRepository(getStorage);
const deckRepo = createDeckRepository(getStorage);
const studyModesRepo = createStudyModesRepository(getStorage);
const aiDataRepo = createAiDataRepository(getStorage);
const backupService = createBackupService({
  getStorage,
  profiles: profileRepo,
  decks: deckRepo,
  studyModes: studyModesRepo,
});

export const loadProfilesState = profileRepo.loadState;
export const saveProfilesState = profileRepo.saveState;
export const createProfile = profileRepo.create;
export const updateProfile = profileRepo.update;
export const selectProfile = profileRepo.select;
export const deleteProfile = profileRepo.remove;
export const resetProfileProgress = profileRepo.resetProgress;
export const recordCardOutcome = profileRepo.recordCardOutcome;
export const discoverCardsForProfile = profileRepo.discoverCards;

export const loadOptions = optionsRepo.load;
export const saveOptions = optionsRepo.save;

export const loadCardSelection = deckRepo.loadSelection;
export const saveCardSelection = deckRepo.saveSelection;
export const loadCustomDecks = deckRepo.loadCustomDecks;
export const saveCustomDeck = deckRepo.saveCustomDeck;
export const deleteCustomDeck = deckRepo.deleteCustomDeck;

export const loadKanaSettings = studyModesRepo.loadKanaSettings;
export const saveKanaSettings = studyModesRepo.saveKanaSettings;
export const loadKanaSelection = studyModesRepo.loadKanaSelection;
export const saveKanaSelection = studyModesRepo.saveKanaSelection;
export const loadKanaHistory = studyModesRepo.loadKanaHistory;
export const recordKanaSession = studyModesRepo.recordKanaSession;
export const clearKanaHistory = studyModesRepo.clearKanaHistory;

export const loadKanjiSettings = studyModesRepo.loadKanjiSettings;
export const saveKanjiSettings = studyModesRepo.saveKanjiSettings;
export const loadKanjiSelection = studyModesRepo.loadKanjiSelection;
export const saveKanjiSelection = studyModesRepo.saveKanjiSelection;
export const loadKanjiProgress = studyModesRepo.loadKanjiProgress;
export const recordKanjiWordSuccess = studyModesRepo.recordKanjiWordSuccess;
export const recordKanjiSessionCompleted = studyModesRepo.recordKanjiSessionCompleted;

export const loadGrammarProgress = studyModesRepo.loadGrammarProgress;
export const toggleGrammarStudied = studyModesRepo.toggleGrammarStudied;

export const loadAiConfig = aiDataRepo.loadAiConfig;
export const saveAiConfig = aiDataRepo.saveAiConfig;
export const loadAiSessions = aiDataRepo.loadAiSessions;
export const saveAiSessions = aiDataRepo.saveAiSessions;
export const loadSubtitleHistory = aiDataRepo.loadSubtitleHistory;
export const saveSubtitleHistory = aiDataRepo.saveSubtitleHistory;

export const exportProfileBackup = backupService.exportProfileBackup;
export const importProfileBackup = backupService.importProfileBackup;
export const mergeProfileBackup = backupService.mergeProfileBackup;
