import { isSafeRegexPattern, sanitizeMediaDataUrl } from '../core/deckImporter';
import { normalizeSrsMap } from '../core/srs';
import type { StoragePort } from '../platform/ports';
import type { CustomDeck } from '../types/deck';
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

const MAX_BACKUP_TEXT_CHARS = 25 * 1024 * 1024;
const MAX_BACKUP_DECKS = 100;
const MAX_BACKUP_CARDS_PER_DECK = 25000;
const MAX_BACKUP_LEARNED_WORDS = 50000;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousKeys<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    out[k] = stripDangerousKeys(v);
  }
  return out as T;
}

function sanitizeImportedDecks(rawDecks: unknown): CustomDeck[] {
  if (!Array.isArray(rawDecks)) return [];
  const cleanDecks: CustomDeck[] = [];
  for (const rawDeck of rawDecks.slice(0, MAX_BACKUP_DECKS)) {
    if (!rawDeck || typeof rawDeck !== 'object' || Array.isArray(rawDeck)) continue;
    const deck = stripDangerousKeys(rawDeck) as Partial<CustomDeck>;
    if (typeof deck.id !== 'string' || !deck.id.trim()) continue;
    const rawCards = Array.isArray(deck.cards) ? deck.cards.slice(0, MAX_BACKUP_CARDS_PER_DECK) : [];
    const cards = rawCards
      .filter((c): c is CustomDeck['cards'][number] => Boolean(c && typeof c === 'object'))
      .map((card) => ({
        ...card,
        customImageDataUrl: sanitizeMediaDataUrl(card.customImageDataUrl, 'image'),
        customAudioDataUrl: sanitizeMediaDataUrl(card.customAudioDataUrl, 'audio'),
        customSentenceAudioDataUrl: sanitizeMediaDataUrl(card.customSentenceAudioDataUrl, 'audio'),
      }));
    const grammarPoints = Array.isArray(deck.grammarPoints)
      ? deck.grammarPoints
          .filter(
            (gp): gp is NonNullable<CustomDeck['grammarPoints']>[number] =>
              Boolean(gp && typeof gp === 'object' && typeof gp.id === 'string'),
          )
          .slice(0, 200)
          .map((gp) => ({
            ...gp,
            deckMatchRegex: isSafeRegexPattern(gp.deckMatchRegex)
              ? gp.deckMatchRegex
              : typeof gp.badge === 'string' && gp.badge.trim()
                ? gp.badge.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                : '。',
          }))
      : undefined;
    cleanDecks.push({
      id: deck.id.trim().slice(0, 120),
      name:
        typeof deck.name === 'string' && deck.name.trim()
          ? deck.name.trim().slice(0, 120)
          : 'Mazo importado',
      description:
        typeof deck.description === 'string' ? deck.description.slice(0, 500) : undefined,
      sourceFormat:
        deck.sourceFormat === 'apkg' ||
        deck.sourceFormat === 'csv' ||
        deck.sourceFormat === 'tsv' ||
        deck.sourceFormat === 'txt' ||
        deck.sourceFormat === 'json' ||
        deck.sourceFormat === 'manual'
          ? deck.sourceFormat
          : 'json',
      createdAt:
        typeof deck.createdAt === 'string' && deck.createdAt
          ? deck.createdAt
          : new Date().toISOString(),
      cards,
      ...(grammarPoints && grammarPoints.length > 0 ? { grammarPoints } : {}),
    });
  }
  return cleanDecks;
}

function toStringList(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.length <= 200)
    .slice(0, maxLen);
}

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
      if (typeof rawText !== 'string' || rawText.length > MAX_BACKUP_TEXT_CHARS) {
        throw new Error('El respaldo excede el tamaño máximo permitido (25 MB).');
      }
      const parsed = stripDangerousKeys(
        JSON.parse(rawText.replace(/^\uFEFF/, '')) as Partial<ProfileBackupBundle>,
      );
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
      const baseName = (parsed.profile.name.trim() || 'Perfil importado').slice(0, 60);
      const finalName = existingNames.has(baseName.toLowerCase())
        ? `${baseName} (restaurado)`.slice(0, 72)
        : baseName;

      const imported: Profile = {
        id: newId,
        name: finalName,
        seal: normalizeSeal(parsed.profile.seal),
        createdAt:
          typeof parsed.profile.createdAt === 'string' && parsed.profile.createdAt
            ? parsed.profile.createdAt
            : now,
        lastStudiedAt: now,
        learnedWords: toStringList(parsed.profile.learnedWords, MAX_BACKUP_LEARNED_WORDS),
        srsMap: normalizeSrsMap(parsed.profile.srsMap, parsed.profile.studyStep ?? 0),
        studyStep:
          typeof parsed.profile.studyStep === 'number' && Number.isFinite(parsed.profile.studyStep)
            ? Math.max(0, Math.round(parsed.profile.studyStep))
            : 0,
        activeDeckId:
          typeof parsed.profile.activeDeckId === 'string' && parsed.profile.activeDeckId
            ? parsed.profile.activeDeckId.slice(0, 120)
            : 'builtin',
        ...(parsed.profile.studyPrefs && typeof parsed.profile.studyPrefs === 'object'
          ? { studyPrefs: stripDangerousKeys(parsed.profile.studyPrefs) }
          : {}),
      };

      const storage = getStorage();
      if (Array.isArray(parsed.customDecks)) {
        await storage.write(`decks_${newId}`, sanitizeImportedDecks(parsed.customDecks));
      }
      if (parsed.kanaSettings && typeof parsed.kanaSettings === 'object') {
        await studyModes.saveKanaSettings(
          { ...DEFAULT_KANA_SETTINGS, ...stripDangerousKeys(parsed.kanaSettings) },
          newId,
        );
      }
      if (parsed.kanaSelection && Array.isArray(parsed.kanaSelection.selectedIds)) {
        await studyModes.saveKanaSelection(
          {
            ...stripDangerousKeys(parsed.kanaSelection),
            selectedIds: toStringList(parsed.kanaSelection.selectedIds, 5000),
          },
          newId,
        );
      }
      if (parsed.kanaHistory && Array.isArray(parsed.kanaHistory.sessions)) {
        await storage.write(`kana_history_${newId}`, stripDangerousKeys(parsed.kanaHistory));
      }
      if (parsed.kanjiSettings && typeof parsed.kanjiSettings === 'object') {
        await studyModes.saveKanjiSettings(
          { ...DEFAULT_KANJI_SETTINGS, ...stripDangerousKeys(parsed.kanjiSettings) },
          newId,
        );
      }
      if (parsed.kanjiProgress && typeof parsed.kanjiProgress === 'object') {
        await storage.write(`kanji_progress_${newId}`, stripDangerousKeys(parsed.kanjiProgress));
      }
      if (parsed.grammarProgress && Array.isArray(parsed.grammarProgress.studiedIds)) {
        await storage.write(`grammar_progress_${newId}`, {
          ...stripDangerousKeys(parsed.grammarProgress),
          studiedIds: toStringList(parsed.grammarProgress.studiedIds, 2000),
        });
      }
      if (Array.isArray(parsed.builtinSelection)) {
        await decks.saveSelection(toStringList(parsed.builtinSelection, 25000), newId, 'builtin');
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
