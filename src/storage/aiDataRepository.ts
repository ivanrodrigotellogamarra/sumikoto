import type { StoragePort } from '../platform/ports';
import type {
  AiChatSession,
  AiConfig,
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
  sttQuality: 'medium',
  thinkingLevel: 'low',
  autoTeachUnknown: true,
  callHandsFree: true,
  noiseSuppression: true,
  autoSpeakChat: true,
  webSearchEnabled: false,
  targetResponseWords: 0,
  speechRate: 0.95,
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
      const sttQuality: AiConfig['sttQuality'] =
        rawSttQ === 'fast' ||
        rawSttQ === 'medium' ||
        rawSttQ === 'turbo' ||
        rawSttQ === 'kotoba' ||
        rawSttQ === 'deep'
          ? rawSttQ
          : 'medium';
      const rawThink = (saved as { thinkingLevel?: unknown }).thinkingLevel;
      const thinkingLevel: AiConfig['thinkingLevel'] =
        rawThink === 'low' || rawThink === 'medium' || rawThink === 'high' || rawThink === 'ultra'
          ? rawThink
          : 'low';
      return {
        ...DEFAULT_AI_CONFIG,
        ...saved,
        languageMode,
        sttQuality,
        thinkingLevel,
        apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : '',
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
