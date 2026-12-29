import { normalizeSrsMap } from '../core/srs';
import type { StoragePort } from '../platform/ports';
import type { Profile, ProfileBackupBundle } from '../types/profile';
import type { DeckRepository } from './deckRepository';
import {
  normalizeSeal,
  type ProfileRepository,
  type ProfilesSavePayload,
} from './profileRepository';
import {
  DEFAULT_KANA_SETTINGS,
  DEFAULT_KANJI_SETTINGS,
  type StudyModesRepository,
} from './studyModesRepository';

export interface BackupService {
  exportProfileBackup(profileId: string): Promise<ProfileBackupBundle | null>;
  importProfileBackup(rawText: string): Promise<ProfilesSavePayload & { imported: Profile }>;
}

export interface BackupServiceDeps {
  getStorage: () => StoragePort;
  profiles: ProfileRepository;
  decks: DeckRepository;
  studyModes: StudyModesRepository;
}

export function createBackupService(deps: BackupServiceDeps): BackupService {
  const { getStorage, profiles, decks, studyModes } = deps;

  return {
    async exportProfileBackup(profileId) {
      const state = await profiles.loadState();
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
        decks.loadCustomDecks(profileId),
        studyModes.loadKanaSettings(profileId),
        studyModes.loadKanaSelection(profileId),
        studyModes.loadKanaHistory(profileId),
        studyModes.loadKanjiSettings(profileId),
        studyModes.loadKanjiProgress(profileId),
        studyModes.loadGrammarProgress(profileId),
        decks.loadSelection(profileId, 'builtin'),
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
    },

    async importProfileBackup(rawText) {
      const parsed = JSON.parse(rawText.replace(/^\uFEFF/, '')) as Partial<ProfileBackupBundle>;
      if (
        !parsed ||
        parsed.format !== 'sumikoto-profile-backup' ||
        !parsed.profile ||
        typeof parsed.profile.name !== 'string'
      ) {
        throw new Error('El archivo no es un respaldo válido de perfil de SUMIKOTO.');
      }

      const state = await profiles.loadState();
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

      const storage = getStorage();
      if (Array.isArray(parsed.customDecks)) {
        await storage.write(`decks_${newId}`, parsed.customDecks);
      }
      if (parsed.kanaSettings && typeof parsed.kanaSettings === 'object') {
        await studyModes.saveKanaSettings(
          { ...DEFAULT_KANA_SETTINGS, ...parsed.kanaSettings },
          newId,
        );
      }
      if (parsed.kanaSelection && Array.isArray(parsed.kanaSelection.selectedIds)) {
        await studyModes.saveKanaSelection(parsed.kanaSelection, newId);
      }
      if (parsed.kanaHistory && Array.isArray(parsed.kanaHistory.sessions)) {
        await storage.write(`kana_history_${newId}`, parsed.kanaHistory);
      }
      if (parsed.kanjiSettings && typeof parsed.kanjiSettings === 'object') {
        await studyModes.saveKanjiSettings(
          { ...DEFAULT_KANJI_SETTINGS, ...parsed.kanjiSettings },
          newId,
        );
      }
      if (parsed.kanjiProgress && typeof parsed.kanjiProgress === 'object') {
        await storage.write(`kanji_progress_${newId}`, parsed.kanjiProgress);
      }
      if (parsed.grammarProgress && Array.isArray(parsed.grammarProgress.studiedIds)) {
        await storage.write(`grammar_progress_${newId}`, parsed.grammarProgress);
      }
      if (Array.isArray(parsed.builtinSelection)) {
        await decks.saveSelection(parsed.builtinSelection, newId, 'builtin');
      }

      const next: ProfilesSavePayload = {
        activeProfileId: newId,
        profiles: [imported, ...state.profiles],
      };
      await profiles.saveState(next);
      return { ...next, imported };
    },
  };
}
