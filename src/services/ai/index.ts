export {
  AI_PROVIDER_PRESETS,
  GEMINI_TTS_VOICES,
  OPENAI_TTS_VOICES,
  detectProviderFromApiKey,
  isAiConfigReady,
  type AiProviderPreset,
  type AiUsageReport,
} from './presets';

export {
  discoverLocalProviders,
  fetchProviderModels,
  probeLocalAiHealth,
  type LocalAiDiscovery,
} from './transport';

export {
  STT_MODEL_CATALOG,
  STT_MODEL_FAMILIES,
  STT_QUALITY_IDS,
  formatSttEngineBadge,
  getActiveSttTier,
  getSttFamilyById,
  getSttFamilyForQuality,
  getSttModelMeta,
  isAiSttQuality,
  resolveQualityForFamilyChange,
  type SttModelFamilyId,
  type SttModelFamilyMeta,
  type SttModelMeta,
  type SttModelTier,
  type SttTierId,
} from './sttCatalog';

export {
  configureLocalStt,
  pushSttStreamChunk,
  resetSttStream,
  transcribeSpokenAudio,
  updateLocalSttScreenContext,
  warmupLocalStt,
} from './sttClient';

export { synthesizeAiSpeech, wrapPcm16ToWavDataUrl } from './ttsClient';

export type {
  AiChatTurn,
  AiConnectionTestResult,
  AiProtocol,
  AiProviderAdapter,
  CallTutorParams,
  StreamTutorCallbacks,
  StreamTutorParams,
} from './adapters/types';

export {
  callAiTutorModel,
  callAiTutorModelStream,
  getAiProviderAdapter,
  registerAiProviderAdapter,
  resetAiProviderRegistry,
  testAiConnection,
  warmLocalAiPrefix,
} from './registry';

export {
  extractScreenContextKeywords,
  parseSubtitleContextWords,
  parseSubtitleRefinerOutput,
  refineJapaneseSubtitleWithVision,
} from './subtitleVision';

export {
  loadCachedDynamicGlosses,
  lookupJapaneseWordsBatch,
  lookupSingleJapaneseWordWithAi,
  saveCachedDynamicGlosses,
} from './wordGlossClient';

export {
  computeAiTurnCostUsd,
  estimateJapaneseMixTokens,
  fetchLiveModelQuota,
  formatDurationSec,
  formatTokenCount,
  formatUsdCost,
  getCatalogModelQuota,
} from './pricingQuota';

export {
  formatWebSearchContextBlock,
  readWebPagesForAi,
  searchWebForAi,
  shouldRunWebSearchForTurn,
} from './webSearch';
