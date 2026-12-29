import { discoverWordInSrs, normalizeSrsMap, recordSrsOutcome } from '../core/srs';
import type { StoragePort } from '../platform/ports';
import type { StudyPreferences } from '../types/options';
import type { HankoSealConfig, Profile } from '../types/profile';
import type { CardOutcomeTelemetry } from '../types/srs';

export const HANKO_GLYPHS: readonly string[] = [
  '墨',
  '言',
  '和',
  '桜',
  '風',
  '月',
  '山',
  '川',
  '心',
  '夢',
  '学',
  '光',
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

export interface ProfilesSavePayload {
  activeProfileId: string | null;
  profiles: Profile[];
}

export function normalizeSeal(raw: unknown): HankoSealConfig {
  if (raw && typeof raw === 'object') {
    const s = raw as Partial<HankoSealConfig>;
    return {
      glyph: typeof s.glyph === 'string' && s.glyph.trim() ? s.glyph.trim() : DEFAULT_SEAL.glyph,
      color: typeof s.color === 'string' && s.color.trim() ? s.color.trim() : DEFAULT_SEAL.color,
    };
  }
  return { ...DEFAULT_SEAL };
}

export interface ProfileRepository {
  loadState(): Promise<ProfilesSavePayload>;
  saveState(payload: ProfilesSavePayload): Promise<void>;
  create(params: {
    name: string;
    seal?: HankoSealConfig;
    studyPrefs?: Partial<StudyPreferences>;
  }): Promise<ProfilesSavePayload & { created: Profile }>;
  update(
    profileId: string,
    patch: {
      name?: string;
      seal?: HankoSealConfig;
      activeDeckId?: string;
      studyPrefs?: Partial<StudyPreferences>;
    },
  ): Promise<ProfilesSavePayload>;
  select(profileId: string): Promise<ProfilesSavePayload>;
  remove(profileId: string): Promise<ProfilesSavePayload>;
  resetProgress(profileId: string): Promise<ProfilesSavePayload>;
  recordCardOutcome(
    profileId: string,
    wordId: string,
    isCorrect: boolean,
    telemetry?: CardOutcomeTelemetry,
  ): Promise<ProfilesSavePayload>;
  discoverCards(profileId: string, wordIds: string[]): Promise<ProfilesSavePayload>;
}

export function createProfileRepository(getStorage: () => StoragePort): ProfileRepository {
  const loadState = async (): Promise<ProfilesSavePayload> => {
    const data = await getStorage().read<ProfilesSavePayload>('profiles');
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
  };

  const saveState = async (payload: ProfilesSavePayload): Promise<void> => {
    await getStorage().write('profiles', payload);
  };

  return {
    loadState,
    saveState,

    async create(params) {
      const state = await loadState();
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
      await saveState(next);
      return { ...next, created };
    },

    async update(profileId, patch) {
      const state = await loadState();
      const now = new Date().toISOString();
      const profiles = state.profiles.map((p) => {
        if (p.id !== profileId) return p;
        return {
          ...p,
          name: patch.name !== undefined && patch.name.trim() ? patch.name.trim() : p.name,
          seal: patch.seal ? normalizeSeal(patch.seal) : p.seal,
          activeDeckId: patch.activeDeckId ?? p.activeDeckId,
          studyPrefs: patch.studyPrefs
            ? { ...(p.studyPrefs ?? {}), ...patch.studyPrefs }
            : p.studyPrefs,
          lastStudiedAt: now,
        };
      });
      const next: ProfilesSavePayload = {
        activeProfileId: state.activeProfileId,
        profiles,
      };
      await saveState(next);
      return next;
    },

    async select(profileId) {
      const state = await loadState();
      const now = new Date().toISOString();
      const profiles = state.profiles.map((p) =>
        p.id === profileId ? { ...p, lastStudiedAt: now } : p,
      );
      const next: ProfilesSavePayload = {
        activeProfileId: profileId,
        profiles,
      };
      await saveState(next);
      return next;
    },

    async remove(profileId) {
      const state = await loadState();
      const remaining = state.profiles.filter((p) => p.id !== profileId);
      const nextActive =
        state.activeProfileId === profileId ? (remaining[0]?.id ?? null) : state.activeProfileId;
      const next: ProfilesSavePayload = {
        activeProfileId: nextActive,
        profiles: remaining,
      };
      await saveState(next);
      return next;
    },

    async resetProgress(profileId) {
      const state = await loadState();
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
      await saveState(next);
      return next;
    },

    async recordCardOutcome(profileId, wordId, isCorrect, telemetry) {
      const state = await loadState();
      const now = new Date().toISOString();
      const profiles = state.profiles.map((p) => {
        if (p.id !== profileId) return p;
        const prevStep =
          typeof p.studyStep === 'number' && Number.isFinite(p.studyStep)
            ? Math.max(0, Math.round(p.studyStep))
            : 0;
        const nextStep = prevStep + 1;
        const baseSrs = normalizeSrsMap(p.srsMap, prevStep);
        const nextSrs = recordSrsOutcome(
          baseSrs,
          wordId,
          isCorrect,
          false,
          now,
          prevStep,
          telemetry,
        );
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
      await saveState(next);
      return next;
    },

    async discoverCards(profileId, wordIds) {
      const state = await loadState();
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
      await saveState(next);
      return next;
    },
  };
}
