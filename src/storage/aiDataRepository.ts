import type { StoragePort } from '../platform/ports';
import { sanitizeApiKeyInput } from '../services/ai/presets';
import { isAiSttQuality } from '../services/ai/sttCatalog';
import type {
  AiAutoRoutePool,
  AiChatSession,
  AiConfig,
  AiDiscoveredModel,
  AiProviderId,
  CustomAiProviderEntry,
  SubtitleHistoryLine,
  SubtitleHistorySession,
} from '../types/ai';

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'gemini',
  apiKey: '',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  model: 'gemini-2.5-flash',
  voiceProvider: 'native',
  voiceName: 'Kore',
  kokoroUrl: 'http://127.0.0.1:8880',
  scriptDisplay: 'kanji',
  languageMode: 'mixed',
  sttQuality: 'auto',
  thinkingLevel: 'low',
  autoTeachUnknown: true,
  callHandsFree: true,
  noiseSuppression: true,
  autoSpeakChat: true,
  webSearchEnabled: false,
  targetResponseWords: 0,
  speechRate: 0.95,
  apiKeysByProvider: {},
  modelsByProvider: {},
  localUrlsByProvider: {},
  autoRouteEnabled: false,
  autoRoutePool: 'all',
  customProviders: [],
  activeCustomProviderId: '',
  customSttModelPath: '',
  customSttModelLabel: '',
  customSttModelTier: undefined,
  customSttModelSizeMb: undefined,
};

export interface AiDataRepository {
  loadAiConfig(): Promise<AiConfig>;
  saveAiConfig(config: AiConfig): Promise<void>;
  loadAiSessions(profileId?: string | null): Promise<AiChatSession[]>;
  saveAiSessions(sessions: AiChatSession[], profileId?: string | null): Promise<void>;
  loadSubtitleHistory(profileId?: string | null): Promise<SubtitleHistorySession[]>;
  saveSubtitleHistory(sessions: SubtitleHistorySession[], profileId?: string | null): Promise<void>;
}

export function createAiDataRepository(getStorage: () => StoragePort): AiDataRepository {
  const scopedKey = (base: string, profileId?: string | null) =>
    profileId ? `${base}_${profileId}` : base;

  return {
    async loadAiConfig() {
      const saved = await getStorage().read<Partial<AiConfig>>('ai_config');
      if (!saved || typeof saved !== 'object') return { ...DEFAULT_AI_CONFIG };
      const rawLang = (saved as { languageMode?: unknown }).languageMode;
      const languageMode: AiConfig['languageMode'] =
        rawLang === 'jp_only' || rawLang === 'mixed' || rawLang === 'es_only' ? rawLang : 'mixed';
      const rawSttQ = (saved as { sttQuality?: unknown }).sttQuality;
      const sttQuality: AiConfig['sttQuality'] = isAiSttQuality(rawSttQ) ? rawSttQ : 'auto';
      const rawThink = (saved as { thinkingLevel?: unknown }).thinkingLevel;
      const thinkingLevel: AiConfig['thinkingLevel'] =
        rawThink === 'low' || rawThink === 'medium' || rawThink === 'high' || rawThink === 'ultra'
          ? rawThink
          : 'low';
      const rawPool = (saved as { autoRoutePool?: unknown }).autoRoutePool;
      const autoRoutePool: AiAutoRoutePool =
        rawPool === 'all' || rawPool === 'free' || rawPool === 'paid' || rawPool === 'local'
          ? rawPool
          : 'all';
      const activeProvider =
        typeof saved.provider === 'string' && saved.provider.trim()
          ? (saved.provider.trim() as AiProviderId)
          : DEFAULT_AI_CONFIG.provider;
      let activeApiKey = sanitizeApiKeyInput(saved.apiKey);

      const apiKeysByProvider: Partial<Record<AiProviderId, string>> = {};
      if (saved.apiKeysByProvider && typeof saved.apiKeysByProvider === 'object') {
        for (const [k, v] of Object.entries(saved.apiKeysByProvider)) {
          const cleanVal = sanitizeApiKeyInput(typeof v === 'string' ? v : '');
          if (cleanVal) {
            apiKeysByProvider[k as AiProviderId] = cleanVal;
          }
        }
      }
      if (!activeApiKey && apiKeysByProvider[activeProvider]) {
        activeApiKey = apiKeysByProvider[activeProvider]!;
      } else if (activeApiKey && !apiKeysByProvider[activeProvider]) {
        apiKeysByProvider[activeProvider] = activeApiKey;
      }

      const modelsByProvider: Partial<Record<AiProviderId, AiDiscoveredModel[]>> = {};
      if (saved.modelsByProvider && typeof saved.modelsByProvider === 'object') {
        for (const [k, list] of Object.entries(saved.modelsByProvider)) {
          if (!Array.isArray(list)) continue;
          const cleaned = list
            .filter(
              (m): m is AiDiscoveredModel =>
                Boolean(m) && typeof m === 'object' && typeof m.id === 'string' && Boolean(m.id.trim()),
            )
            .slice(0, 80)
            .map((m) => ({
              id: m.id.trim(),
              ...(typeof m.displayName === 'string' && m.displayName.trim()
                ? { displayName: m.displayName.trim() }
                : {}),
              ...(typeof m.inputPricePer1M === 'number' && Number.isFinite(m.inputPricePer1M)
                ? { inputPricePer1M: m.inputPricePer1M }
                : {}),
              ...(typeof m.outputPricePer1M === 'number' && Number.isFinite(m.outputPricePer1M)
                ? { outputPricePer1M: m.outputPricePer1M }
                : {}),
              ...(typeof m.isFreeLive === 'boolean' ? { isFreeLive: m.isFreeLive } : {}),
              ...(typeof m.supportsVision === 'boolean'
                ? { supportsVision: m.supportsVision }
                : {}),
              ...(typeof m.contextWindow === 'number' && Number.isFinite(m.contextWindow)
                ? { contextWindow: m.contextWindow }
                : {}),
            }));
          if (cleaned.length > 0) {
            modelsByProvider[k as AiProviderId] = cleaned;
          }
        }
      }

      const localUrlsByProvider: Partial<Record<'ollama' | 'lmstudio' | 'custom', string>> = {};
      if (saved.localUrlsByProvider && typeof saved.localUrlsByProvider === 'object') {
        for (const localKey of ['ollama', 'lmstudio', 'custom'] as const) {
          const val = saved.localUrlsByProvider[localKey];
          if (typeof val === 'string' && val.trim()) {
            localUrlsByProvider[localKey] = val.trim();
          }
        }
      }

      const customProviders: CustomAiProviderEntry[] = [];
      if (Array.isArray(saved.customProviders)) {
        const seenIds = new Set<string>();
        for (const item of saved.customProviders.slice(0, 25)) {
          if (!item || typeof item !== 'object') continue;
          const id = typeof item.id === 'string' ? item.id.trim() : '';
          const baseUrl = typeof item.baseUrl === 'string' ? item.baseUrl.trim() : '';
          const name = typeof item.name === 'string' ? item.name.trim() : '';
          if (!id || !baseUrl || !name || seenIds.has(id)) continue;
          seenIds.add(id);
          const models: AiDiscoveredModel[] = Array.isArray(item.models)
            ? item.models
                .filter(
                  (m): m is AiDiscoveredModel =>
                    Boolean(m) &&
                    typeof m === 'object' &&
                    typeof m.id === 'string' &&
                    Boolean(m.id.trim()),
                )
                .slice(0, 80)
                .map((m) => ({
                  id: m.id.trim(),
                  ...(typeof m.displayName === 'string' && m.displayName.trim()
                    ? { displayName: m.displayName.trim() }
                    : {}),
                  ...(typeof m.inputPricePer1M === 'number' && Number.isFinite(m.inputPricePer1M)
                    ? { inputPricePer1M: m.inputPricePer1M }
                    : {}),
                  ...(typeof m.outputPricePer1M === 'number' && Number.isFinite(m.outputPricePer1M)
                    ? { outputPricePer1M: m.outputPricePer1M }
                    : {}),
                  ...(typeof m.isFreeLive === 'boolean' ? { isFreeLive: m.isFreeLive } : {}),
                  ...(typeof m.supportsVision === 'boolean'
                    ? { supportsVision: m.supportsVision }
                    : {}),
                  ...(typeof m.contextWindow === 'number' && Number.isFinite(m.contextWindow)
                    ? { contextWindow: m.contextWindow }
                    : {}),
                }))
            : [];
          const pricingHint =
            item.pricingHint === 'free' ||
            item.pricingHint === 'free_tier' ||
            item.pricingHint === 'paid' ||
            item.pricingHint === 'local'
              ? item.pricingHint
              : undefined;
          customProviders.push({
            id,
            name,
            baseUrl,
            apiKey: typeof item.apiKey === 'string' ? item.apiKey.trim() : '',
            models,
            ...(typeof item.privacyNote === 'string' && item.privacyNote.trim()
              ? { privacyNote: item.privacyNote.trim() }
              : {}),
            ...(pricingHint ? { pricingHint } : {}),
            ...(typeof item.keyUrl === 'string' && item.keyUrl.trim()
              ? { keyUrl: item.keyUrl.trim() }
              : {}),
          });
        }
      }

      const rawCustomTier = (saved as { customSttModelTier?: unknown }).customSttModelTier;
      const customSttModelTier: AiConfig['customSttModelTier'] =
        rawCustomTier === 'fast' || rawCustomTier === 'medium' || rawCustomTier === 'high'
          ? rawCustomTier
          : undefined;
      const rawCustomSize = (saved as { customSttModelSizeMb?: unknown }).customSttModelSizeMb;
      const customSttModelSizeMb =
        typeof rawCustomSize === 'number' && Number.isFinite(rawCustomSize) && rawCustomSize > 0
          ? rawCustomSize
          : undefined;
      const customSttModelPath =
        typeof saved.customSttModelPath === 'string' ? saved.customSttModelPath.trim() : '';
      const customSttModelLabel =
        typeof saved.customSttModelLabel === 'string' ? saved.customSttModelLabel.trim() : '';
      const activeCustomProviderId =
        typeof saved.activeCustomProviderId === 'string' ? saved.activeCustomProviderId.trim() : '';

      return {
        ...DEFAULT_AI_CONFIG,
        ...saved,
        provider: activeProvider,
        languageMode,
        sttQuality,
        thinkingLevel,
        apiKey: activeApiKey,
        apiKeysByProvider,
        modelsByProvider,
        localUrlsByProvider,
        customProviders,
        activeCustomProviderId,
        customSttModelPath,
        customSttModelLabel,
        customSttModelTier,
        customSttModelSizeMb,
        autoRouteEnabled:
          typeof saved.autoRouteEnabled === 'boolean' ? saved.autoRouteEnabled : false,
        autoRoutePool,
        baseUrl:
          typeof saved.baseUrl === 'string' && saved.baseUrl.trim()
            ? saved.baseUrl.trim()
            : DEFAULT_AI_CONFIG.baseUrl,
        model:
          typeof saved.model === 'string' && saved.model.trim()
            ? saved.model.trim()
            : DEFAULT_AI_CONFIG.model,
        noiseSuppression:
          typeof saved.noiseSuppression === 'boolean' ? saved.noiseSuppression : true,
        autoSpeakChat: typeof saved.autoSpeakChat === 'boolean' ? saved.autoSpeakChat : true,
        webSearchEnabled:
          typeof saved.webSearchEnabled === 'boolean' ? saved.webSearchEnabled : false,
        targetResponseWords:
          typeof saved.targetResponseWords === 'number' &&
          Number.isFinite(saved.targetResponseWords) &&
          saved.targetResponseWords > 0
            ? Math.round(saved.targetResponseWords)
            : 0,
        speechRate:
          typeof saved.speechRate === 'number' && Number.isFinite(saved.speechRate)
            ? Math.max(0.6, Math.min(1.5, saved.speechRate))
            : DEFAULT_AI_CONFIG.speechRate,
      };
    },

    async saveAiConfig(config) {
      await getStorage().write('ai_config', config);
    },

    async loadAiSessions(profileId) {
      const saved = await getStorage().read<unknown>(scopedKey('ai_sessions', profileId));
      if (!Array.isArray(saved)) return [];
      return saved.filter((s): s is AiChatSession =>
        Boolean(
          s &&
          typeof s === 'object' &&
          typeof (s as AiChatSession).id === 'string' &&
          Array.isArray((s as AiChatSession).messages),
        ),
      );
    },

    async saveAiSessions(sessions, profileId) {
      await getStorage().write(scopedKey('ai_sessions', profileId), sessions.slice(0, 25));
    },

    async loadSubtitleHistory(profileId) {
      const saved = await getStorage().read<unknown>(scopedKey('subtitle_history', profileId));
      if (!Array.isArray(saved)) return [];
      return saved
        .filter(
          (s): s is SubtitleHistorySession =>
            Boolean(s) && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string',
        )
        .map((s) => ({
          id: s.id,
          title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : 'Subtítulos',
          createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
          updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
          sourceLabel:
            typeof s.sourceLabel === 'string' && s.sourceLabel.trim()
              ? s.sourceLabel.trim()
              : undefined,
          lines: Array.isArray(s.lines)
            ? s.lines
                .filter(
                  (l): l is SubtitleHistoryLine =>
                    Boolean(l) &&
                    typeof l === 'object' &&
                    typeof l.textJa === 'string' &&
                    l.textJa.trim().length > 0,
                )
                .slice(-1500)
                .map((l) => ({
                  id:
                    typeof l.id === 'string' && l.id
                      ? l.id
                      : `sl_${Math.random().toString(36).slice(2, 8)}`,
                  textJa: l.textJa.trim(),
                  capturedAt:
                    typeof l.capturedAt === 'string' ? l.capturedAt : new Date().toISOString(),
                  refined: Boolean(l.refined),
                }))
            : [],
        }))
        .slice(0, 60);
    },

    async saveSubtitleHistory(sessions, profileId) {
      const safe = Array.isArray(sessions)
        ? sessions.slice(0, 60).map((s) => ({
            ...s,
            lines: Array.isArray(s.lines) ? s.lines.slice(-1500) : [],
          }))
        : [];
      await getStorage().write(scopedKey('subtitle_history', profileId), safe);
    },
  };
}
