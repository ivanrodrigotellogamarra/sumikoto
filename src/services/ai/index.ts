export {
  AI_PROVIDER_PRESETS,
  GEMINI_TTS_VOICES,
  KNOWN_INDIE_PROVIDERS,
  OPENAI_TTS_VOICES,
  detectIndieProviderFromApiKey,
  detectProviderFromApiKey,
  findIndieProviderByDomain,
  inferCompanyNameFromUrl,
  isAiConfigReady,
  isLocalHostUrl,
  normalizeEndpointCandidates,
  sanitizeApiKeyInput,
  type AiProviderPreset,
  type AiUsageReport,
  type IndieProviderRule,
} from './presets';

export {
  discoverLocalProviders,
  fetchProviderModels,
  fetchProviderModelsDetailed,
  probeCustomOpenAiEndpoint,
  probeLocalAiHealth,
  smartDetectApiKey,
  type LocalAiDiscovery,
  type SmartApiKeyDetectionResult,
} from './transport';

export {
  AUTO_ROUTE_POOL_META,
  CLOUD_PROVIDER_IDS,
  LOCAL_PROVIDER_IDS,
  MODEL_FILTER_ITEMS,
  PROVIDER_PRIVACY_META,
  classifyAiModel,
  formatShortModelDesc,
  getProviderApiKey,
  getProviderModelEntries,
  groupModelsByPrice,
  isRateLimitOrQuotaError,
  matchesModelFilter,
  pickBestDefaultModel,
  resolveAutoRouteCandidates,
  type AutoRouteTask,
  type ClassifiedAiModel,
  type CustomModelClassifyMeta,
  type ProviderPrivacyMeta,
} from './modelCatalog';

export {
  STT_MODEL_CATALOG,
  STT_MODEL_FAMILIES,
  STT_QUALITY_IDS,
  classifyCustomSttModel,
  formatSttEngineBadge,
  getActiveSttTier,
  getSttFamilyById,
  getSttFamilyForQuality,
  getSttModelMeta,
  isAiSttQuality,
  resolveQualityForFamilyChange,
  type CustomSttEngineHint,
  type CustomSttFamilyId,
  type CustomSttInspectMeta,
  type CustomSttModelAnalysis,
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
  clearAutoRouteHealthCache,
  getAiProviderAdapter,
  inferAutoRouteTask,
  isProviderWideAuthOrNetworkError,
  registerAiProviderAdapter,
  resetAiProviderRegistry,
  testAiConnection,
  warmLocalAiPrefix,
} from './registry';

export {
  FAST_SUBTITLE_VERIFY_SYSTEM_PROMPT,
  extractScreenContextKeywords,
  parseSubtitleContextWords,
  parseSubtitleRefinerOutput,
  refineJapaneseSubtitleWithVision,
  warmSubtitleVerifier,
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
