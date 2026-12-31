import { isSafeRegexPattern, sanitizeMediaDataUrl } from '../core/deckImporter';
import { normalizeSrsMap } from '../core/srs';
import type { StoragePort } from '../platform/ports';
import type { CustomDeck } from '../types/deck';
import type { KanaHistoryState, KanaSessionRecord } from '../types/kana';
import type { KanjiModeStats, KanjiPracticeMode, KanjiProgressState } from '../types/kanji';
import type { Profile, ProfileBackupBundle } from '../types/profile';
import type { SrsProgressMap, WordSrsEntry } from '../types/srs';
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

export interface ProfileMergeSummary {
  srsMerged: number;
  decksAdded: number;
  decksUpdated: number;
  kanjiMasteredAdded: number;
}

export interface BackupService {
  exportProfileBackup(profileId: string): Promise<ProfileBackupBundle | null>;
  importProfileBackup(rawText: string): Promise<ProfilesSavePayload & { imported: Profile }>;
  mergeProfileBackup(
    targetProfileId: string,
    rawText: string,
  ): Promise<ProfilesSavePayload & { merged: Profile; summary: ProfileMergeSummary }>;
}

function isIncomingSrsStronger(inc: WordSrsEntry, cur: WordSrsEntry): boolean {
  const incLvl = inc.srsLevel ?? 0;
  const curLvl = cur.srsLevel ?? 0;
  if (incLvl !== curLvl) return incLvl > curLvl;
  if (inc.box !== cur.box) return inc.box > cur.box;
  if (inc.correctCount !== cur.correctCount) return inc.correctCount > cur.correctCount;
  return (inc.lastReviewedAt || '') > (cur.lastReviewedAt || '');
}

function toNonNegInt(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
}

function sanitizePositiveIntMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(k) || !k || k.length > 64) continue;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = Math.round(v);
    }
  }
  return out;
}

function sanitizeKanjiProgress(raw: unknown): KanjiProgressState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { masteredWordIds: [], drawnKanjiCounts: {}, sessionsCompleted: 0 };
  }
  const inc = stripDangerousKeys(raw) as Partial<KanjiProgressState>;
  const masteredWordIds = Array.from(
    new Set(toStringList(inc.masteredWordIds, MAX_BACKUP_LEARNED_WORDS)),
  );
  const drawnKanjiCounts = sanitizePositiveIntMap(inc.drawnKanjiCounts);
  const sessionsCompleted = toNonNegInt(inc.sessionsCompleted);
  const byMode = mergeKanjiByMode(undefined, inc.byMode);
  return {
    masteredWordIds,
    drawnKanjiCounts,
    sessionsCompleted,
    ...(byMode ? { byMode } : {}),
  };
}

function sanitizeKanaHistory(raw: unknown): KanaHistoryState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { sessions: [], errorCounts: {} };
  }
  const inc = stripDangerousKeys(raw) as Partial<KanaHistoryState>;
  const seen = new Set<string>();
  const sessions: KanaSessionRecord[] = [];
  if (Array.isArray(inc.sessions)) {
    for (const s of inc.sessions) {
      if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
      if (typeof s.id !== 'string' || !s.id || s.id.length > 120 || seen.has(s.id)) continue;
      seen.add(s.id);
      sessions.push(s);
    }
  }
  sessions.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  return {
    sessions: sessions.slice(0, 50),
    errorCounts: sanitizePositiveIntMap(inc.errorCounts),
  };
}

function mergeKanjiByMode(
  cur: KanjiProgressState['byMode'],
  inc: KanjiProgressState['byMode'],
): KanjiProgressState['byMode'] {
  if (!cur && !inc) return undefined;
  const out: Partial<Record<KanjiPracticeMode, KanjiModeStats>> = {};
  for (const mode of ['single', 'word', 'sentence'] as KanjiPracticeMode[]) {
    const a = cur && typeof cur === 'object' ? cur[mode] : undefined;
    const b = inc && typeof inc === 'object' ? inc[mode] : undefined;
    if (!a && !b) continue;
    out[mode] = {
      wordsCompleted: Math.max(toNonNegInt(a?.wordsCompleted), toNonNegInt(b?.wordsCompleted)),
      kanjisDrawn: Math.max(toNonNegInt(a?.kanjisDrawn), toNonNegInt(b?.kanjisDrawn)),
      sessionsCompleted: Math.max(
        toNonNegInt(a?.sessionsCompleted),
        toNonNegInt(b?.sessionsCompleted),
      ),
      bestStreak: Math.max(toNonNegInt(a?.bestStreak), toNonNegInt(b?.bestStreak)),
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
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
        await storage.write(`kana_history_${newId}`, sanitizeKanaHistory(parsed.kanaHistory));
      }
      if (parsed.kanjiSettings && typeof parsed.kanjiSettings === 'object') {
        await studyModes.saveKanjiSettings(
          { ...DEFAULT_KANJI_SETTINGS, ...stripDangerousKeys(parsed.kanjiSettings) },
          newId,
        );
      }
      if (parsed.kanjiProgress && typeof parsed.kanjiProgress === 'object') {
        await storage.write(`kanji_progress_${newId}`, sanitizeKanjiProgress(parsed.kanjiProgress));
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

    async mergeProfileBackup(targetProfileId, rawText) {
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
      const target = state.profiles.find((p) => p.id === targetProfileId);
      if (!target) {
        throw new Error('No se encontró el perfil destino para sincronizar.');
      }

      const incomingStudyStep =
        typeof parsed.profile.studyStep === 'number' && Number.isFinite(parsed.profile.studyStep)
          ? Math.max(0, Math.round(parsed.profile.studyStep))
          : 0;
      const incomingSrs = normalizeSrsMap(parsed.profile.srsMap, incomingStudyStep);
      const mergedSrs: SrsProgressMap = { ...target.srsMap };
      let srsMerged = 0;
      for (const [wordId, entry] of Object.entries(incomingSrs)) {
        const existing = mergedSrs[wordId];
        if (!existing || isIncomingSrsStronger(entry, existing)) {
          mergedSrs[wordId] = entry;
          srsMerged += 1;
        }
      }

      const learnedSet = new Set<string>(target.learnedWords);
      for (const w of toStringList(parsed.profile.learnedWords, MAX_BACKUP_LEARNED_WORDS)) {
        learnedSet.add(w);
        if (learnedSet.size >= MAX_BACKUP_LEARNED_WORDS) break;
      }

      const mergedProfile: Profile = {
        ...target,
        lastStudiedAt: new Date().toISOString(),
        learnedWords: Array.from(learnedSet),
        srsMap: mergedSrs,
        studyStep: Math.max(target.studyStep ?? 0, incomingStudyStep),
      };

      const storage = getStorage();
      let decksAdded = 0;
      let decksUpdated = 0;
      if (Array.isArray(parsed.customDecks)) {
        const localDecks = await decks.loadCustomDecks(targetProfileId);
        const incomingDecks = sanitizeImportedDecks(parsed.customDecks);
        const nextDecks = [...localDecks];
        const byId = new Map(nextDecks.map((d, idx) => [d.id, idx]));
        for (const incDeck of incomingDecks) {
          const idx = byId.get(incDeck.id);
          if (idx === undefined) {
            if (nextDecks.length < MAX_BACKUP_DECKS) {
              nextDecks.push(incDeck);
              byId.set(incDeck.id, nextDecks.length - 1);
              decksAdded += 1;
            }
            continue;
          }
          const curDeck = nextDecks[idx];
          const cardIds = new Set(curDeck.cards.map((c) => c.id));
          const addedCards = incDeck.cards.filter((c) => !cardIds.has(c.id));
          if (addedCards.length > 0) {
            nextDecks[idx] = {
              ...curDeck,
              cards: [...curDeck.cards, ...addedCards].slice(0, MAX_BACKUP_CARDS_PER_DECK),
            };
            decksUpdated += 1;
          }
        }
        await storage.write(`decks_${targetProfileId}`, nextDecks);
      }

      let kanjiMasteredAdded = 0;
      if (parsed.kanjiProgress && typeof parsed.kanjiProgress === 'object') {
        const localKanji = await studyModes.loadKanjiProgress(targetProfileId);
        const incKanji = sanitizeKanjiProgress(parsed.kanjiProgress);
        const masteredSet = new Set(localKanji.masteredWordIds);
        const beforeSize = masteredSet.size;
        for (const id of incKanji.masteredWordIds) {
          masteredSet.add(id);
        }
        kanjiMasteredAdded = masteredSet.size - beforeSize;
        const drawnCounts: Record<string, number> = { ...localKanji.drawnKanjiCounts };
        for (const [ch, cnt] of Object.entries(incKanji.drawnKanjiCounts)) {
          drawnCounts[ch] = Math.max(drawnCounts[ch] ?? 0, cnt);
        }
        const mergedByMode = mergeKanjiByMode(localKanji.byMode, incKanji.byMode);
        await storage.write(`kanji_progress_${targetProfileId}`, {
          masteredWordIds: Array.from(masteredSet),
          drawnKanjiCounts: drawnCounts,
          sessionsCompleted: Math.max(localKanji.sessionsCompleted, incKanji.sessionsCompleted),
          ...(mergedByMode ? { byMode: mergedByMode } : {}),
        });
      }

      if (parsed.kanaHistory && Array.isArray(parsed.kanaHistory.sessions)) {
        const localKana = await studyModes.loadKanaHistory(targetProfileId);
        const incKana = sanitizeKanaHistory(parsed.kanaHistory);
        const seenIds = new Set(localKana.sessions.map((s) => s.id));
        const mergedSessions = [
          ...localKana.sessions,
          ...incKana.sessions.filter((s) => !seenIds.has(s.id)),
        ]
          .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
          .slice(0, 50);
        const mergedErrors: Record<string, number> = { ...localKana.errorCounts };
        for (const [ch, cnt] of Object.entries(incKana.errorCounts)) {
          mergedErrors[ch] = Math.max(mergedErrors[ch] ?? 0, cnt);
        }
        await storage.write(`kana_history_${targetProfileId}`, {
          sessions: mergedSessions,
          errorCounts: mergedErrors,
        });
      }

      if (parsed.grammarProgress && Array.isArray(parsed.grammarProgress.studiedIds)) {
        const localGrammar = await studyModes.loadGrammarProgress(targetProfileId);
        const mergedIds = new Set([
          ...localGrammar.studiedIds,
          ...toStringList(parsed.grammarProgress.studiedIds, 2000),
        ]);
        await storage.write(`grammar_progress_${targetProfileId}`, {
          studiedIds: Array.from(mergedIds),
        });
      }

      if (Array.isArray(parsed.builtinSelection)) {
        const localSel = await decks.loadSelection(targetProfileId, 'builtin');
        const mergedSel = new Set([
          ...localSel,
          ...toStringList(parsed.builtinSelection, 25000),
        ]);
        await decks.saveSelection(Array.from(mergedSel), targetProfileId, 'builtin');
      }

      const nextState: ProfilesSavePayload = {
        ...state,
        profiles: state.profiles.map((p) => (p.id === targetProfileId ? mergedProfile : p)),
      };
      await profiles.saveState(nextState);
      return {
        ...nextState,
        merged: mergedProfile,
        summary: { srsMerged, decksAdded, decksUpdated, kanjiMasteredAdded },
      };
    },
  };
}
