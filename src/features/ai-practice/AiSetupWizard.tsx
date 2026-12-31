import React, { useEffect, useMemo, useState } from 'react';
import { SumiCombobox } from '../../components/SumiCombobox';
import { SumiSelect } from '../../components/SumiSelect';
import {
  AI_PROVIDER_PRESETS,
  AUTO_ROUTE_POOL_META,
  CLOUD_PROVIDER_IDS,
  GEMINI_TTS_VOICES,
  LOCAL_PROVIDER_IDS,
  MODEL_FILTER_ITEMS,
  OPENAI_TTS_VOICES,
  PROVIDER_PRIVACY_META,
  STT_MODEL_FAMILIES,
  classifyAiModel,
  classifyCustomSttModel,
  detectIndieProviderFromApiKey,
  detectProviderFromApiKey,
  getActiveSttTier,
  getProviderApiKey,
  getProviderModelEntries,
  getSttFamilyForQuality,
  groupModelsByPrice,
  isLocalHostUrl,
  matchesModelFilter,
  resolveQualityForFamilyChange,
  type ClassifiedAiModel,
  type CustomSttInspectMeta,
  type LocalAiDiscovery,
  type SttModelFamilyId,
} from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import type {
  AiAutoRoutePool,
  AiConfig,
  AiModelFilterId,
  AiProviderId,
  AiVoiceProvider,
  CustomAiProviderEntry,
} from '../../types/app';
import { IconClose, IconEye, IconRefresh, IconVolumeOn } from './AiIcons';
import {
  buildLocalBaseUrl,
  extractPortFromUrl,
  openExternalLink,
  trackFromProvider,
  type SetupTrack,
} from './aiPracticeUtils';

export interface AiSetupWizardProps {
  setupTrack: SetupTrack;
  draftConfig: AiConfig;
  showApiKey: boolean;
  availableModels: string[];
  scanningLocal: boolean;
  localServers: LocalAiDiscovery[];
  detectedProvider: AiProviderId | null;
  showAdvanced: boolean;
  loadingModels: boolean;
  testingConn: boolean;
  connStatus: { ok: boolean; message: string } | null;
  detectingKey?: boolean;
  refreshingProviderId?: AiProviderId | null;
  promptCustomUrl?: boolean;
  onClose: () => void;
  onSelectSetupTrack: (track: SetupTrack) => void;
  onDraftConfigChange: React.Dispatch<React.SetStateAction<AiConfig>>;
  onSetSetupTrack: (track: SetupTrack) => void;
  onSetDetectedProvider: (provider: AiProviderId | null) => void;
  onSetConnStatus: (status: { ok: boolean; message: string } | null) => void;
  onToggleShowApiKey: () => void;
  onPasteApiKey: () => void;
  onScanLocal: () => void;
  onToggleShowAdvanced: () => void;
  onLoadModels: () => void;
  onTestConnection: () => void;
  onSaveConfig: () => void;
  onSmartConnectKey?: (rawKey: string, customUrlOrDomain?: string) => void;
  onRefreshProviderModels?: (provider: AiProviderId) => void;
  onRemoveProviderKey?: (provider: AiProviderId) => void;
  onSelectProviderModel?: (provider: AiProviderId, modelId: string) => void;
  onConnectCustomProvider?: (
    urlOrDomain: string,
    rawKey: string,
    preferredName?: string,
  ) => void;
  onRefreshCustomProvider?: (customId: string) => void;
  onRemoveCustomProvider?: (customId: string) => void;
  onSelectCustomProviderModel?: (customId: string, modelId: string) => void;
}

const LOCAL_DISPLAY_NAMES: Record<'ollama' | 'lmstudio' | 'custom', string> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  custom: 'Apple MLX / Red LAN',
};

const PROVIDER_KANJI_SEALS: Record<AiProviderId, string> = {
  gemini: '星',
  openrouter: '路',
  groq: '雷',
  openai: '知',
  anthropic: '雅',
  deepseek: '深',
  xai: '宙',
  mistral: '風',
  ollama: '炉',
  lmstudio: '工',
  custom: '枠',
};

const INDIE_QUICK_CHIPS = [
  { id: 'cerebras', label: 'Cerebras', domain: 'cerebras.ai' },
  { id: 'fireworks', label: 'Fireworks AI', domain: 'fireworks.ai' },
  { id: 'perplexity', label: 'Perplexity', domain: 'perplexity.ai' },
  { id: 'nvidia', label: 'NVIDIA NIM', domain: 'integrate.api.nvidia.com/v1' },
  { id: 'huggingface', label: 'Hugging Face', domain: 'router.huggingface.co/v1' },
  { id: 'together', label: 'Together AI', domain: 'together.xyz' },
  { id: 'sambanova', label: 'SambaNova', domain: 'sambanova.ai' },
  { id: 'other', label: 'Otra URL…', domain: '' },
] as const;

const CUSTOM_ASR_EXAMPLES = [
  { id: 'qwen_06b', label: 'Qwen3-ASR 0.6B', ref: 'Qwen/Qwen3-ASR-0.6B' },
  { id: 'qwen_17b', label: 'Qwen3-ASR 1.7B', ref: 'mlx-community/Qwen3-ASR-1.7B-4bit' },
  { id: 'parakeet', label: 'Parakeet ONNX', ref: 'istupakov/parakeet-tdt-0.6b-v3-onnx' },
  { id: 'sensevoice', label: 'SenseVoice', ref: 'FunAudioLLM/SenseVoiceSmall' },
  { id: 'moonshine', label: 'Moonshine Tiny', ref: 'UsefulSensors/moonshine-tiny' },
  { id: 'whisper', label: 'Whisper Small', ref: 'Systran/faster-whisper-small' },
] as const;

function extractCleanHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

export const AiSetupWizard: React.FC<AiSetupWizardProps> = ({
  draftConfig,
  showApiKey,
  availableModels,
  scanningLocal,
  localServers,
  detectedProvider,
  showAdvanced,
  loadingModels,
  testingConn,
  connStatus,
  detectingKey = false,
  refreshingProviderId = null,
  promptCustomUrl = false,
  onClose,
  onDraftConfigChange,
  onSetSetupTrack,
  onSetDetectedProvider,
  onSetConnStatus,
  onToggleShowApiKey,
  onScanLocal,
  onToggleShowAdvanced,
  onLoadModels,
  onTestConnection,
  onSaveConfig,
  onSmartConnectKey,
  onRefreshProviderModels,
  onRemoveProviderKey,
  onSelectProviderModel,
  onConnectCustomProvider,
  onRefreshCustomProvider,
  onRemoveCustomProvider,
  onSelectCustomProviderModel,
}) => {
  const [quickKey, setQuickKey] = useState('');
  const [modelFilter, setModelFilter] = useState<AiModelFilterId>('all');
  const [expandedProviders, setExpandedProviders] = useState<Record<string, boolean>>(() => ({
    [draftConfig.provider]: true,
    ...(draftConfig.activeCustomProviderId
      ? { [`custom:${draftConfig.activeCustomProviderId}`]: true }
      : {}),
  }));
  const [showNetworkForm, setShowNetworkForm] = useState(false);
  const [customDrawerOpen, setCustomDrawerOpen] = useState(promptCustomUrl);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [customNameInput, setCustomNameInput] = useState('');
  const [customSttInput, setCustomSttInput] = useState(draftConfig.customSttModelPath || '');
  const [customSttMeta, setCustomSttMeta] = useState<CustomSttInspectMeta | null>(null);
  const [customSttNote, setCustomSttNote] = useState('');
  const [pickingStt, setPickingStt] = useState(false);

  const customProviders = useMemo(
    () => draftConfig.customProviders ?? [],
    [draftConfig.customProviders],
  );
  const activeCustomEntry = useMemo(
    () =>
      draftConfig.provider === 'custom' && draftConfig.activeCustomProviderId
        ? customProviders.find((c) => c.id === draftConfig.activeCustomProviderId) ?? null
        : null,
    [customProviders, draftConfig.activeCustomProviderId, draftConfig.provider],
  );

  const activeSttFamily = getSttFamilyForQuality(draftConfig.sttQuality);
  const activeSttTier = getActiveSttTier(draftConfig.sttQuality);
  const autoRouteOn = Boolean(draftConfig.autoRouteEnabled);
  const autoRoutePool: AiAutoRoutePool = draftConfig.autoRoutePool ?? 'all';
  const activePoolMeta =
    AUTO_ROUTE_POOL_META.find((p) => p.id === autoRoutePool) ?? AUTO_ROUTE_POOL_META[0];

  useEffect(() => {
    if (promptCustomUrl) {
      setCustomDrawerOpen(true);
    }
  }, [promptCustomUrl]);

  useEffect(() => {
    setExpandedProviders((prev) => {
      const next = { ...prev };
      let changed = false;
      if (!next[draftConfig.provider]) {
        next[draftConfig.provider] = true;
        changed = true;
      }
      if (draftConfig.activeCustomProviderId) {
        const key = `custom:${draftConfig.activeCustomProviderId}`;
        if (!next[key]) {
          next[key] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [draftConfig.activeCustomProviderId, draftConfig.provider]);

  useEffect(() => {
    setCustomSttInput(draftConfig.customSttModelPath || '');
  }, [draftConfig.customSttModelPath]);

  const toggleExpand = (key: string) => {
    soundEngine.playHover();
    setExpandedProviders((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const quickPrefixDetected = useMemo(() => detectProviderFromApiKey(quickKey), [quickKey]);
  const quickIndieDetected = useMemo(() => detectIndieProviderFromApiKey(quickKey), [quickKey]);

  const handleQuickKeyChange = (val: string) => {
    setQuickKey(val);
    const auto = detectProviderFromApiKey(val);
    const indie = !auto ? detectIndieProviderFromApiKey(val) : null;
    onSetDetectedProvider(auto ?? (indie ? 'custom' : null));
    onSetConnStatus(null);
    if (auto) {
      onSetSetupTrack(trackFromProvider(auto));
      setExpandedProviders((prev) => ({ ...prev, [auto]: true }));
      onDraftConfigChange((prev) => ({
        ...prev,
        provider: auto,
        activeCustomProviderId: '',
        apiKey: val,
        baseUrl: AI_PROVIDER_PRESETS[auto].baseUrl,
        ...(auto !== prev.provider ? { model: AI_PROVIDER_PRESETS[auto].defaultModel } : {}),
        apiKeysByProvider: {
          ...(prev.apiKeysByProvider ?? {}),
          [auto]: val.trim(),
        },
      }));
    } else if (indie) {
      setCustomUrlInput(indie.baseUrl);
      setCustomNameInput(indie.name);
      onSetSetupTrack('other');
    }
  };

  const handleQuickPaste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      handleQuickKeyChange(text);
      soundEngine.playConfirm();
      if (onSmartConnectKey) {
        const maybeUrl = customDrawerOpen ? customUrlInput.trim() : '';
        if (maybeUrl) onSmartConnectKey(text, maybeUrl);
        else onSmartConnectKey(text);
      }
    } catch {
      onSetConnStatus({
        ok: false,
        message: 'No se pudo leer el portapapeles. Pega la clave con Ctrl+V.',
      });
    }
  };

  const handleQuickDetectSubmit = () => {
    const clean = quickKey.trim() || draftConfig.apiKey.trim();
    const urlHint = customDrawerOpen ? customUrlInput.trim() : '';
    if (!clean && !urlHint) {
      onSetConnStatus({
        ok: false,
        message: 'Pega una API Key o agrega el dominio de la empresa para detectar sus modelos.',
      });
      return;
    }
    if (urlHint && onConnectCustomProvider) {
      onConnectCustomProvider(urlHint, clean, customNameInput.trim() || undefined);
      return;
    }
    if (onSmartConnectKey) {
      if (urlHint) onSmartConnectKey(clean, urlHint);
      else onSmartConnectKey(clean);
      return;
    }
    onTestConnection();
  };

  const handleCustomSubmit = () => {
    const urlVal = customUrlInput.trim();
    const keyVal = quickKey.trim();
    if (!urlVal) {
      onSetConnStatus({
        ok: false,
        message: 'Pega el dominio o URL de la empresa (ej. cerebras.ai o https://api.mi-ia.com/v1).',
      });
      return;
    }
    if (onConnectCustomProvider) {
      onConnectCustomProvider(urlVal, keyVal, customNameInput.trim() || undefined);
    } else if (onSmartConnectKey) {
      onSmartConnectKey(keyVal, urlVal);
    }
  };

  const pickModel = (provider: AiProviderId, modelId: string) => {
    soundEngine.playConfirm();
    if (onSelectProviderModel) {
      onSelectProviderModel(provider, modelId);
      return;
    }
    const preset = AI_PROVIDER_PRESETS[provider];
    const providerKey = getProviderApiKey(draftConfig, provider);
    const localUrl =
      provider === 'ollama' || provider === 'lmstudio' || provider === 'custom'
        ? draftConfig.localUrlsByProvider?.[provider] || preset.baseUrl
        : preset.baseUrl;
    onSetSetupTrack(trackFromProvider(provider));
    onDraftConfigChange((prev) => ({
      ...prev,
      provider,
      activeCustomProviderId: '',
      model: modelId,
      baseUrl: localUrl,
      apiKey: preset.isLocal || provider === 'custom' ? providerKey : providerKey || prev.apiKey,
    }));
  };

  const pickCustomModel = (entry: CustomAiProviderEntry, modelId: string) => {
    soundEngine.playConfirm();
    if (onSelectCustomProviderModel) {
      onSelectCustomProviderModel(entry.id, modelId);
      return;
    }
    onSetSetupTrack(entry.pricingHint === 'local' ? 'local' : 'other');
    onDraftConfigChange((prev) => ({
      ...prev,
      provider: 'custom',
      activeCustomProviderId: entry.id,
      baseUrl: entry.baseUrl,
      apiKey: entry.apiKey,
      model: modelId,
    }));
  };

  const handleProviderKeyEdit = (provider: AiProviderId, nextKey: string) => {
    onSetConnStatus(null);
    onDraftConfigChange((prev) => {
      const nextMap = { ...(prev.apiKeysByProvider ?? {}) };
      if (nextKey.trim()) nextMap[provider] = nextKey.trim();
      else delete nextMap[provider];
      return {
        ...prev,
        apiKeysByProvider: nextMap,
        ...(prev.provider === provider && !prev.activeCustomProviderId ? { apiKey: nextKey } : {}),
      };
    });
  };

  const applyCustomSttSelection = (rawPath: string, meta?: number | CustomSttInspectMeta) => {
    const clean = rawPath.trim();
    if (!clean) {
      setCustomSttNote('');
      setCustomSttMeta(null);
      onDraftConfigChange((prev) => ({
        ...prev,
        customSttModelPath: '',
        customSttModelLabel: '',
        customSttModelTier: undefined,
        customSttModelSizeMb: undefined,
      }));
      return;
    }
    const normalizedMeta: CustomSttInspectMeta | undefined =
      typeof meta === 'number' ? { sizeBytes: meta } : meta;
    setCustomSttMeta(normalizedMeta ?? null);
    const info = classifyCustomSttModel(clean, normalizedMeta);
    setCustomSttNote(info.reason);
    onDraftConfigChange((prev) => ({
      ...prev,
      customSttModelPath: clean,
      customSttModelLabel: info.label,
      customSttModelTier: info.tier,
      customSttModelSizeMb: info.sizeMb,
    }));
  };

  const handlePickSttFolder = async () => {
    soundEngine.playHover();
    setCustomSttNote('');
    if (!window.sumikotoAPI?.pickSttModelDialog) {
      setCustomSttNote(
        'En modo navegador pega la ruta local, el ID de repo en Hugging Face (ej. Qwen/Qwen3-ASR-0.6B) o una URL HTTP local.',
      );
      return;
    }
    setPickingStt(true);
    try {
      const res = await window.sumikotoAPI.pickSttModelDialog();
      if (!res || res.canceled || !res.path) return;
      setCustomSttInput(res.path);
      applyCustomSttSelection(res.path, {
        sizeBytes: res.sizeBytes,
        format: res.format,
        architecture: res.architecture,
      });
      if (res.hasModelFiles === false) {
        setCustomSttNote(
          'Carpeta seleccionada sin pesos estándar (.bin/.safetensors/.onnx/.npz). Si falla al cargar, se usará el modelo predeterminado.',
        );
      }
      soundEngine.playConfirm();
    } catch {
      setCustomSttNote('No se pudo abrir el selector de carpetas.');
    } finally {
      setPickingStt(false);
    }
  };

  const handleInspectAndApplyCustomStt = async () => {
    const clean = customSttInput.trim();
    if (!clean) {
      applyCustomSttSelection('');
      return;
    }
    if (!/^https?:\/\//i.test(clean) && window.sumikotoAPI?.inspectSttModelPath) {
      try {
        const info = await window.sumikotoAPI.inspectSttModelPath(clean);
        if (info.exists) {
          applyCustomSttSelection(info.path || clean, {
            sizeBytes: info.sizeBytes,
            format: info.format,
            architecture: info.architecture,
          });
          soundEngine.playConfirm();
          return;
        }
      } catch {
        // Fallback a clasificación por nombre
      }
    }
    applyCustomSttSelection(clean);
    soundEngine.playConfirm();
  };

  const cloudProvidersSorted = useMemo(() => {
    return [...CLOUD_PROVIDER_IDS].sort((a, b) => {
      const aActive = draftConfig.provider === a ? 0 : 1;
      const bActive = draftConfig.provider === b ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      const aConn = getProviderApiKey(draftConfig, a) ? 0 : 1;
      const bConn = getProviderApiKey(draftConfig, b) ? 0 : 1;
      return aConn - bConn;
    });
  }, [draftConfig]);

  // Calcular conteos en vivo para chips de filtro
  const allClassifiedModels = useMemo(() => {
    const out: ClassifiedAiModel[] = [];
    for (const pid of CLOUD_PROVIDER_IDS) {
      const entries = getProviderModelEntries(draftConfig, pid, localServers);
      for (const m of entries) out.push(classifyAiModel(pid, m.id, m));
    }
    for (const pid of LOCAL_PROVIDER_IDS) {
      const entries = getProviderModelEntries(draftConfig, pid, localServers);
      for (const m of entries) out.push(classifyAiModel(pid, m.id, m));
    }
    for (const custom of customProviders) {
      const meta = {
        isLocal: custom.pricingHint === 'local' || isLocalHostUrl(custom.baseUrl),
        pricingHint: custom.pricingHint,
        privacyNote: custom.privacyNote,
      };
      for (const m of custom.models) out.push(classifyAiModel('custom', m.id, m, meta));
    }
    return out;
  }, [customProviders, draftConfig, localServers]);

  const filterCounts = useMemo(() => {
    const counts: Record<AiModelFilterId, number> = {
      all: allClassifiedModels.length,
      local: 0,
      free: 0,
      paid: 0,
      no_train: 0,
      vision: 0,
    };
    for (const m of allClassifiedModels) {
      if (matchesModelFilter(m, 'local')) counts.local += 1;
      if (matchesModelFilter(m, 'free')) counts.free += 1;
      if (matchesModelFilter(m, 'paid')) counts.paid += 1;
      if (matchesModelFilter(m, 'no_train')) counts.no_train += 1;
      if (matchesModelFilter(m, 'vision')) counts.vision += 1;
    }
    return counts;
  }, [allClassifiedModels]);

  const connectedCompaniesCount = useMemo(() => {
    let total = 0;
    for (const pid of CLOUD_PROVIDER_IDS) {
      if (getProviderApiKey(draftConfig, pid)) total += 1;
    }
    for (const custom of customProviders) {
      if (custom.apiKey.trim() || custom.pricingHint === 'local') total += 1;
    }
    total += localServers.length;
    return total;
  }, [customProviders, draftConfig, localServers.length]);

  const activeRibbonInfo = useMemo(() => {
    if (activeCustomEntry) {
      const classified = classifyAiModel(
        'custom',
        draftConfig.model,
        activeCustomEntry.models.find((m) => m.id === draftConfig.model),
        {
          isLocal:
            activeCustomEntry.pricingHint === 'local' ||
            isLocalHostUrl(activeCustomEntry.baseUrl),
          pricingHint: activeCustomEntry.pricingHint,
          privacyNote: activeCustomEntry.privacyNote,
        },
      );
      return {
        seal: '枠',
        name: activeCustomEntry.name,
        model: draftConfig.model || '—',
        classified,
      };
    }
    const preset = AI_PROVIDER_PRESETS[draftConfig.provider];
    const entry = draftConfig.modelsByProvider?.[draftConfig.provider]?.find(
      (m) => m.id === draftConfig.model,
    );
    return {
      seal: PROVIDER_KANJI_SEALS[draftConfig.provider] || '墨',
      name: preset?.name || draftConfig.provider,
      model: draftConfig.model || preset?.defaultModel || '—',
      classified: classifyAiModel(draftConfig.provider, draftConfig.model, entry),
    };
  }, [activeCustomEntry, draftConfig.model, draftConfig.modelsByProvider, draftConfig.provider]);

  const activeCustomSttAnalysis = useMemo(() => {
    if (!draftConfig.customSttModelPath) return null;
    const sizeBytes =
      customSttMeta?.sizeBytes ??
      (typeof draftConfig.customSttModelSizeMb === 'number'
        ? draftConfig.customSttModelSizeMb * 1024 * 1024
        : undefined);
    const base = classifyCustomSttModel(draftConfig.customSttModelPath, {
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
      ...(customSttMeta?.format ? { format: customSttMeta.format } : {}),
      ...(customSttMeta?.architecture ? { architecture: customSttMeta.architecture } : {}),
    });
    const tier = draftConfig.customSttModelTier ?? base.tier;
    const tierLabel = tier === 'fast' ? 'Rápido' : tier === 'high' ? 'Alto' : 'Medio';
    return {
      ...base,
      tier,
      tierLabel,
      label: draftConfig.customSttModelLabel || base.label,
    };
  }, [
    customSttMeta,
    draftConfig.customSttModelLabel,
    draftConfig.customSttModelPath,
    draftConfig.customSttModelSizeMb,
    draftConfig.customSttModelTier,
  ]);

  const showCloudSection = modelFilter !== 'local';
  const showLocalSection = modelFilter !== 'paid';

  const renderModelRow = (
    model: ClassifiedAiModel,
    isSelected: boolean,
    onPick: () => void,
    keySuffix = '',
  ) => (
    <button
      key={`${model.provider}${keySuffix}:${model.id}`}
      type="button"
      role="option"
      aria-selected={isSelected}
      className={`ai-model-row ${isSelected ? 'is-selected' : ''}`}
      onClick={onPick}
    >
      <div className="ai-model-row-top">
        <strong className="ai-model-row-name">{model.displayName}</strong>
        <div className="ai-model-row-badges">
          <span
            className={`ai-meta-pill ${
              model.isLocal || model.pricingTier === 'free'
                ? 'is-free'
                : model.pricingTier === 'free_tier'
                  ? 'is-free-tier'
                  : 'is-paid'
            }`}
          >
            {model.priceBadge}
          </span>
          <span
            className={`ai-meta-pill ${
              model.privacyTier === 'no_train' ? 'is-privacy-safe' : 'is-privacy-warn'
            }`}
          >
            {model.privacyBadge}
          </span>
          {isSelected ? <span className="ai-meta-pill is-active-use">Activo</span> : null}
        </div>
      </div>
      <div className="ai-model-row-bottom">
        <code className="ai-model-row-id">{model.id}</code>
        <div className="ai-model-cap-tags">
          {model.supportsVision ? <span className="ai-cap-tag">Visión</span> : null}
          {model.supportsReasoning ? <span className="ai-cap-tag">Análisis</span> : null}
          {model.isFast ? <span className="ai-cap-tag">Rápido</span> : null}
        </div>
      </div>
    </button>
  );

  return (
    <div
      className="draw-studio-overlay ai-config-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Conectar IA"
    >
      <div className="ai-config-card ai-setup-card-dialog ai-hub-dialog">
        <header className="ai-config-head">
          <div className="ai-config-brand">
            <span className="ai-config-seal" lang="ja" aria-hidden="true">
              墨
            </span>
            <div>
              <strong>Conectar IA</strong>
              <span>
                Grandes y pequeñas empresas, API keys cifradas en tu PC y cualquier modelo ASR de voz
              </span>
            </div>
          </div>
          <button
            type="button"
            className="ai-modal-close-btn"
            aria-label="Cerrar"
            onClick={onClose}
          >
            <IconClose />
          </button>
        </header>

        <div className="ai-config-body ai-setup-body ai-hub-body">
          {/* Cinta de estado activa */}
          <div className="ai-active-ribbon" aria-label="IA activa actualmente">
            <div className="ai-active-ribbon-left">
              <span className="ai-provider-seal is-active" lang="ja" aria-hidden="true">
                {activeRibbonInfo.seal}
              </span>
              <div className="ai-active-ribbon-copy">
                <div className="ai-active-ribbon-title">
                  <strong>{activeRibbonInfo.name}</strong>
                  <code className="ai-active-model-code">{activeRibbonInfo.model}</code>
                </div>
                <div className="ai-active-ribbon-pills">
                  <span
                    className={`ai-meta-pill ${
                      activeRibbonInfo.classified.isLocal ||
                      activeRibbonInfo.classified.pricingTier === 'free'
                        ? 'is-free'
                        : activeRibbonInfo.classified.pricingTier === 'free_tier'
                          ? 'is-free-tier'
                          : 'is-paid'
                    }`}
                  >
                    {activeRibbonInfo.classified.priceBadge}
                  </span>
                  <span
                    className={`ai-meta-pill ${
                      activeRibbonInfo.classified.privacyTier === 'no_train'
                        ? 'is-privacy-safe'
                        : 'is-privacy-warn'
                    }`}
                  >
                    {activeRibbonInfo.classified.privacyBadge}
                  </span>
                  {autoRouteOn ? <span className="ai-meta-pill is-free">Auto activo</span> : null}
                </div>
              </div>
            </div>
            <div className="ai-active-ribbon-right">
              <span className="ai-ribbon-count">
                {connectedCompaniesCount === 1
                  ? '1 conectada'
                  : `${connectedCompaniesCount} conectadas`}
              </span>
            </div>
          </div>

          {/* A. Detección rápida con solo pegar API Key */}
          <section className="ai-quick-key-bar" aria-label="Detección rápida por API Key">
            <div className="ai-quick-key-head">
              <strong>Conexión rápida por API Key</strong>
              <span>
                {quickPrefixDetected
                  ? `✓ Detectado: ${AI_PROVIDER_PRESETS[quickPrefixDetected].name}`
                  : quickIndieDetected
                    ? `✓ Detectado: ${quickIndieDetected.name}`
                    : detectedProvider && detectedProvider !== 'custom'
                      ? `✓ Detectado: ${AI_PROVIDER_PRESETS[detectedProvider].name}`
                      : 'Gemini · OpenRouter · Groq · OpenAI · Claude · Cerebras · Fireworks · Perplexity · + cualquier API'}
              </span>
            </div>
            <div className="ai-quick-key-row">
              <div className="ai-key-input-wrap">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  className="ai-field-input"
                  aria-label="Pega cualquier API Key"
                  placeholder="Pega cualquier API Key (AIza..., sk-or-v1-..., gsk_..., csk-..., pplx-..., fw_..., hf_...)"
                  value={quickKey}
                  onChange={(e) => handleQuickKeyChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleQuickDetectSubmit();
                    }
                  }}
                />
                <button
                  type="button"
                  className="ai-key-action-btn"
                  onClick={() => void handleQuickPaste()}
                >
                  Pegar
                </button>
                <button
                  type="button"
                  className="ai-key-action-btn is-icon"
                  title={showApiKey ? 'Ocultar clave' : 'Mostrar clave'}
                  aria-label={showApiKey ? 'Ocultar clave' : 'Mostrar clave'}
                  onClick={onToggleShowApiKey}
                >
                  <IconEye off={showApiKey} />
                </button>
              </div>
              <button
                type="button"
                className="ai-btn-primary ai-detect-btn"
                disabled={detectingKey}
                onClick={handleQuickDetectSubmit}
              >
                {detectingKey ? 'Detectando…' : 'Detectar y conectar'}
              </button>
            </div>

            <div className="ai-custom-company-bar">
              <button
                type="button"
                className="ai-link-btn ai-custom-company-toggle"
                aria-expanded={customDrawerOpen}
                onClick={() => {
                  soundEngine.playHover();
                  setCustomDrawerOpen((v) => !v);
                }}
              >
                {customDrawerOpen ? '▾' : '▸'} ¿Empresa chica o IA no reconocida? Agregar por
                dominio / URL
              </button>
            </div>

            {customDrawerOpen ? (
              <div className="ai-custom-company-drawer">
                <div className="ai-indie-quick-chips" role="group" aria-label="Empresas rápidas">
                  {INDIE_QUICK_CHIPS.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      className={`ai-indie-quick-chip ${
                        chip.domain && customUrlInput.includes(chip.domain.split('/')[0])
                          ? 'is-active'
                          : ''
                      }`}
                      onClick={() => {
                        soundEngine.playHover();
                        setCustomUrlInput(chip.domain);
                        setCustomNameInput(chip.id === 'other' ? '' : chip.label);
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <div className="ai-custom-company-fields">
                  <label className="ai-field">
                    <span>Dominio o URL de la empresa</span>
                    <input
                      type="text"
                      className="ai-field-input"
                      aria-label="Dominio o URL de la empresa"
                      placeholder="cerebras.ai o https://api.mi-ia.com/v1"
                      value={customUrlInput}
                      onChange={(e) => setCustomUrlInput(e.target.value)}
                    />
                  </label>
                  <label className="ai-field">
                    <span>Nombre (opcional, se detecta solo)</span>
                    <input
                      type="text"
                      className="ai-field-input"
                      aria-label="Nombre de la empresa"
                      placeholder="Se infiere del dominio"
                      value={customNameInput}
                      onChange={(e) => setCustomNameInput(e.target.value)}
                    />
                  </label>
                </div>
                <div className="ai-custom-company-actions">
                  <span className="ai-custom-hint">
                    Probamos <code>/models</code> automáticamente, inferimos el nombre y clasificamos
                    si es gratis o de pago.
                  </span>
                  <button
                    type="button"
                    className="ai-btn-primary ai-detect-btn"
                    disabled={detectingKey}
                    onClick={handleCustomSubmit}
                  >
                    {detectingKey ? 'Probando…' : 'Detectar empresa y modelos'}
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          {/* B. IA en Automático (adaptativo + fallback al llegar al límite) */}
          <section className={`ai-auto-route-card ${autoRouteOn ? 'is-on' : ''}`}>
            <div className="ai-auto-route-top">
              <div className="ai-auto-route-copy">
                <div className="ai-auto-route-title-row">
                  <strong>IA en Automático</strong>
                  {autoRouteOn ? <span className="ai-meta-pill is-free">Adaptativo</span> : null}
                </div>
                <span>
                  Elige el mejor modelo según tu petición (rápida, conversación, código, visión o
                  análisis) y cambia automáticamente a otro modelo o proveedor si alguno falla o
                  llega al límite.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="IA en Automático"
                aria-checked={autoRouteOn}
                className={`ai-toggle-pill ${autoRouteOn ? 'is-on' : ''}`}
                onClick={() => {
                  soundEngine.playHover();
                  onDraftConfigChange((prev) => ({
                    ...prev,
                    autoRouteEnabled: !prev.autoRouteEnabled,
                  }));
                }}
              >
                <span className="ai-toggle-track" aria-hidden="true">
                  <span className="ai-toggle-dot" />
                </span>
                <span>{autoRouteOn ? 'Activo' : 'Apagado'}</span>
              </button>
            </div>

            {autoRouteOn ? (
              <div className="ai-auto-route-pools">
                <div className="ai-filter-chips" role="group" aria-label="Alcance de IA en Automático">
                  {AUTO_ROUTE_POOL_META.map((pool) => (
                    <button
                      key={pool.id}
                      type="button"
                      aria-pressed={autoRoutePool === pool.id}
                      className={`ai-filter-chip ${autoRoutePool === pool.id ? 'is-active is-auto' : ''}`}
                      onClick={() => {
                        soundEngine.playHover();
                        onDraftConfigChange((prev) => ({ ...prev, autoRoutePool: pool.id }));
                      }}
                    >
                      {pool.label}
                    </button>
                  ))}
                </div>
                <small className="ai-auto-route-desc">{activePoolMeta.desc}</small>
              </div>
            ) : null}
          </section>

          {/* C. Filtros rápidos de modelos */}
          <div className="ai-filter-chips ai-hub-filters" role="group" aria-label="Filtrar modelos IA">
            {MODEL_FILTER_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={modelFilter === item.id}
                className={`ai-filter-chip ${modelFilter === item.id ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playHover();
                  setModelFilter(item.id);
                }}
              >
                {item.label}
                <span className="ai-chip-count" aria-hidden="true">
                  {filterCounts[item.id]}
                </span>
              </button>
            ))}
          </div>

          {/* C2. Empresas pequeñas y personalizadas */}
          {customProviders.length > 0 ? (
            <section className="ai-hub-section" aria-label="Empresas pequeñas y personalizadas">
              <div className="ai-hub-section-head">
                <span>Empresas pequeñas y personalizadas</span>
              </div>
              <div className="ai-provider-list">
                {customProviders.map((entry) => {
                  const expandKey = `custom:${entry.id}`;
                  const isExpanded = Boolean(expandedProviders[expandKey]);
                  const isInUse =
                    draftConfig.provider === 'custom' &&
                    draftConfig.activeCustomProviderId === entry.id;
                  const isLocalEntry =
                    entry.pricingHint === 'local' || isLocalHostUrl(entry.baseUrl);
                  const classifyMeta = {
                    isLocal: isLocalEntry,
                    pricingHint: entry.pricingHint,
                    privacyNote: entry.privacyNote,
                  };
                  const filtered = entry.models
                    .map((m) => classifyAiModel('custom', m.id, m, classifyMeta))
                    .filter((m) => matchesModelFilter(m, modelFilter));
                  const { freeModels, paidModels } = groupModelsByPrice(filtered);
                  const isRefreshing = refreshingProviderId === (`custom:${entry.id}` as unknown);

                  return (
                    <div
                      key={entry.id}
                      className={`ai-provider-card ${isInUse ? 'is-in-use' : ''} ${
                        isExpanded ? 'is-expanded' : ''
                      }`}
                    >
                      <div className="ai-provider-head">
                        <button
                          type="button"
                          className="ai-provider-head-toggle"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpand(expandKey)}
                        >
                          <span className="ai-provider-chevron" aria-hidden="true">
                            {isExpanded ? '▾' : '▸'}
                          </span>
                          <span className="ai-provider-seal" lang="ja" aria-hidden="true">
                            枠
                          </span>
                          <strong className="ai-provider-name">{entry.name}</strong>
                          <code className="ai-provider-host">{extractCleanHost(entry.baseUrl)}</code>
                          <span
                            className={`ai-meta-pill ${
                              isLocalEntry || entry.pricingHint === 'free'
                                ? 'is-free'
                                : entry.pricingHint === 'free_tier'
                                  ? 'is-free-tier'
                                  : 'is-paid'
                            }`}
                          >
                            {isLocalEntry
                              ? 'Local'
                              : entry.pricingHint === 'free'
                                ? 'Gratis'
                                : entry.pricingHint === 'free_tier'
                                  ? 'Capa gratis'
                                  : 'De pago'}
                          </span>
                          {isInUse ? (
                            <span className="ai-meta-pill is-active-use">En uso</span>
                          ) : (
                            <span className="ai-meta-pill is-connected">Conectada</span>
                          )}
                        </button>
                        <div className="ai-provider-head-btns">
                          {onRefreshCustomProvider ? (
                            <button
                              type="button"
                              className="ai-btn-soft is-compact ai-provider-search-btn"
                              disabled={isRefreshing}
                              onClick={() => onRefreshCustomProvider(entry.id)}
                            >
                              {isRefreshing ? 'Buscando…' : 'Buscar'}
                            </button>
                          ) : null}
                          {onRemoveCustomProvider ? (
                            <button
                              type="button"
                              className="ai-key-action-btn"
                              onClick={() => onRemoveCustomProvider(entry.id)}
                            >
                              Quitar
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {isExpanded ? (
                        <div className="ai-provider-body">
                          {filtered.length === 0 ? (
                            <p className="ai-provider-empty">
                              Ningún modelo de {entry.name} coincide con el filtro actual.
                            </p>
                          ) : (
                            <div
                              className="ai-model-groups"
                              role="listbox"
                              aria-label={`Modelos de ${entry.name}`}
                            >
                              {freeModels.length > 0 ? (
                                <div className="ai-model-group">
                                  <div className="ai-model-group-head is-free">
                                    GRATIS / LOCAL ({freeModels.length})
                                  </div>
                                  {freeModels.map((m) =>
                                    renderModelRow(
                                      m,
                                      isInUse && draftConfig.model === m.id,
                                      () => pickCustomModel(entry, m.id),
                                      `:${entry.id}`,
                                    ),
                                  )}
                                </div>
                              ) : null}
                              {paidModels.length > 0 ? (
                                <div className="ai-model-group">
                                  <div className="ai-model-group-head is-paid">
                                    DE PAGO ({paidModels.length})
                                  </div>
                                  {paidModels.map((m) =>
                                    renderModelRow(
                                      m,
                                      isInUse && draftConfig.model === m.id,
                                      () => pickCustomModel(entry, m.id),
                                      `:${entry.id}`,
                                    ),
                                  )}
                                </div>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* D. Empresas en la nube (gratis y de pago) */}
          {showCloudSection ? (
            <section className="ai-hub-section" aria-label="Empresas en la nube">
              <div className="ai-hub-section-head">
                <span>Empresas en la nube (gratis y de pago)</span>
              </div>
              <div className="ai-provider-list">
                {cloudProvidersSorted.map((pid) => {
                  const preset = AI_PROVIDER_PRESETS[pid];
                  const privacy = PROVIDER_PRIVACY_META[pid];
                  const savedKey = getProviderApiKey(draftConfig, pid);
                  const isConnected = Boolean(savedKey);
                  const isInUse =
                    draftConfig.provider === pid && !draftConfig.activeCustomProviderId;
                  const isExpanded = Boolean(expandedProviders[pid]);
                  const rawModels = getProviderModelEntries(draftConfig, pid, localServers);
                  const classifiedAll = rawModels.map((m) => classifyAiModel(pid, m.id, m));
                  const filteredModels = classifiedAll.filter((m) =>
                    matchesModelFilter(m, modelFilter),
                  );
                  if (modelFilter !== 'all' && filteredModels.length === 0 && !isConnected) {
                    return null;
                  }
                  const { freeModels, paidModels } = groupModelsByPrice(filteredModels);
                  const isRefreshing = refreshingProviderId === pid;

                  return (
                    <div
                      key={pid}
                      className={`ai-provider-card ${isInUse ? 'is-in-use' : ''} ${
                        isExpanded ? 'is-expanded' : ''
                      }`}
                    >
                      <div className="ai-provider-head">
                        <button
                          type="button"
                          className="ai-provider-head-toggle"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpand(pid)}
                        >
                          <span className="ai-provider-chevron" aria-hidden="true">
                            {isExpanded ? '▾' : '▸'}
                          </span>
                          <span className="ai-provider-seal" lang="ja" aria-hidden="true">
                            {PROVIDER_KANJI_SEALS[pid]}
                          </span>
                          <strong className="ai-provider-name">{preset.name}</strong>
                          <span
                            className={`ai-meta-pill ${
                              privacy.tier === 'no_train' ? 'is-privacy-safe' : 'is-privacy-warn'
                            }`}
                            title={privacy.note}
                          >
                            {privacy.badge}
                          </span>
                          {isInUse ? (
                            <span className="ai-meta-pill is-active-use">En uso</span>
                          ) : isConnected ? (
                            <span className="ai-meta-pill is-connected">Conectada</span>
                          ) : (
                            <span className="ai-meta-pill is-offline-tag">Sin clave</span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="ai-btn-soft is-compact ai-provider-search-btn"
                          disabled={isRefreshing}
                          onClick={() => {
                            setExpandedProviders((prev) => ({ ...prev, [pid]: true }));
                            if (!isConnected) {
                              return;
                            }
                            if (onRefreshProviderModels) {
                              onRefreshProviderModels(pid);
                            } else {
                              onLoadModels();
                            }
                          }}
                        >
                          {isRefreshing ? 'Buscando…' : 'Buscar'}
                        </button>
                      </div>

                      {isExpanded ? (
                        <div className="ai-provider-body">
                          <div className="ai-provider-key-strip">
                            <input
                              type={showApiKey ? 'text' : 'password'}
                              className="ai-field-input"
                              aria-label={`API Key de ${preset.name}`}
                              placeholder={`API Key de ${preset.name} (${preset.keyHint})`}
                              value={
                                draftConfig.provider === pid && !draftConfig.activeCustomProviderId
                                  ? draftConfig.apiKey || savedKey
                                  : savedKey
                              }
                              onChange={(e) => handleProviderKeyEdit(pid, e.target.value)}
                            />
                            {isConnected && onRemoveProviderKey ? (
                              <button
                                type="button"
                                className="ai-key-action-btn"
                                onClick={() => onRemoveProviderKey(pid)}
                              >
                                Quitar
                              </button>
                            ) : null}
                            {preset.keyUrl ? (
                              <button
                                type="button"
                                className="ai-link-btn ai-provider-key-link"
                                onClick={() => openExternalLink(preset.keyUrl!)}
                              >
                                Obtener clave ↗
                              </button>
                            ) : null}
                          </div>

                          {filteredModels.length === 0 ? (
                            <p className="ai-provider-empty">
                              Ningún modelo de {preset.name} coincide con el filtro actual.
                            </p>
                          ) : (
                            <div
                              className="ai-model-groups"
                              role="listbox"
                              aria-label={`Modelos de ${preset.name}`}
                            >
                              {freeModels.length > 0 ? (
                                <div className="ai-model-group">
                                  <div className="ai-model-group-head is-free">
                                    GRATIS / CAPA GRATIS ({freeModels.length})
                                  </div>
                                  {freeModels.map((m) =>
                                    renderModelRow(m, isInUse && draftConfig.model === m.id, () =>
                                      pickModel(pid, m.id),
                                    ),
                                  )}
                                </div>
                              ) : null}

                              {paidModels.length > 0 ? (
                                <div className="ai-model-group">
                                  <div className="ai-model-group-head is-paid">
                                    DE PAGO ({paidModels.length})
                                  </div>
                                  {paidModels.map((m) =>
                                    renderModelRow(m, isInUse && draftConfig.model === m.id, () =>
                                      pickModel(pid, m.id),
                                    ),
                                  )}
                                </div>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* E. Modelos locales y PC en red */}
          {showLocalSection ? (
            <section className="ai-hub-section" aria-label="Modelos locales y PC en red">
              <div className="ai-hub-section-head">
                <span>Modelos locales y PC en red</span>
                <button
                  type="button"
                  className="ai-btn-soft is-compact"
                  onClick={() => {
                    soundEngine.playHover();
                    setShowNetworkForm((v) => !v);
                    setExpandedProviders((prev) => ({ ...prev, custom: true }));
                  }}
                >
                  Conectar PC / LM Studio
                </button>
              </div>

              <div className="ai-provider-list">
                {LOCAL_PROVIDER_IDS.map((pid) => {
                  const preset = AI_PROVIDER_PRESETS[pid];
                  const localHit = localServers.find((s) => s.provider === pid);
                  const isOnline = Boolean(localHit);
                  const isInUse =
                    draftConfig.provider === pid && !draftConfig.activeCustomProviderId;
                  const isExpanded = Boolean(expandedProviders[pid]);
                  const rawModels = getProviderModelEntries(draftConfig, pid, localServers);
                  const filteredModels = rawModels
                    .map((m) => classifyAiModel(pid, m.id, m))
                    .filter((m) => matchesModelFilter(m, modelFilter));
                  const configuredUrl =
                    draftConfig.localUrlsByProvider?.[pid] ||
                    (isInUse ? draftConfig.baseUrl : '') ||
                    preset.baseUrl;

                  return (
                    <div
                      key={pid}
                      className={`ai-provider-card is-local-card ${isInUse ? 'is-in-use' : ''} ${
                        isExpanded ? 'is-expanded' : ''
                      }`}
                    >
                      <div className="ai-provider-head">
                        <button
                          type="button"
                          className="ai-provider-head-toggle"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpand(pid)}
                        >
                          <span className="ai-provider-chevron" aria-hidden="true">
                            {isExpanded ? '▾' : '▸'}
                          </span>
                          <span className="ai-provider-seal" lang="ja" aria-hidden="true">
                            {pid === 'custom' ? '果' : PROVIDER_KANJI_SEALS[pid]}
                          </span>
                          <strong className="ai-provider-name">{LOCAL_DISPLAY_NAMES[pid]}</strong>
                          {isInUse ? (
                            <span className="ai-meta-pill is-active-use">En uso</span>
                          ) : null}
                          <span className="ai-meta-pill is-privacy-safe">No entrena (Local)</span>
                          <span
                            className={`ai-meta-pill ${isOnline ? 'is-connected' : 'is-offline-tag'}`}
                          >
                            {isOnline ? 'Encendido' : 'Apagado'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="ai-btn-soft is-compact ai-provider-search-btn"
                          disabled={scanningLocal}
                          onClick={() => {
                            setExpandedProviders((prev) => ({ ...prev, [pid]: true }));
                            onScanLocal();
                          }}
                        >
                          {scanningLocal ? 'Buscando…' : 'Buscar'}
                        </button>
                      </div>

                      {isExpanded ? (
                        <div className="ai-provider-body">
                          <div className="ai-local-inline-row">
                            {pid === 'ollama' || pid === 'lmstudio' ? (
                              <label className="ai-field ai-local-port-field">
                                <span>Puerto</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  className="ai-field-input"
                                  value={extractPortFromUrl(
                                    configuredUrl,
                                    pid === 'lmstudio' ? '1234' : '11434',
                                  )}
                                  onChange={(e) => {
                                    const digits = e.target.value.replace(/\D/g, '').slice(0, 5);
                                    const nextUrl = buildLocalBaseUrl(pid, digits);
                                    onSetConnStatus(null);
                                    onDraftConfigChange((prev) => ({
                                      ...prev,
                                      localUrlsByProvider: {
                                        ...(prev.localUrlsByProvider ?? {}),
                                        [pid]: nextUrl,
                                      },
                                      ...(prev.provider === pid ? { baseUrl: nextUrl } : {}),
                                    }));
                                  }}
                                />
                              </label>
                            ) : (
                              <label className="ai-field ai-local-url-field">
                                <span>URL de servidor local o red (Apple MLX / vLLM / LAN)</span>
                                <input
                                  type="text"
                                  className="ai-field-input"
                                  placeholder="http://192.168.1.50:8080/v1"
                                  value={configuredUrl}
                                  onChange={(e) => {
                                    const nextUrl = e.target.value;
                                    onSetConnStatus(null);
                                    onDraftConfigChange((prev) => ({
                                      ...prev,
                                      localUrlsByProvider: {
                                        ...(prev.localUrlsByProvider ?? {}),
                                        custom: nextUrl,
                                      },
                                      ...(prev.provider === 'custom' && !prev.activeCustomProviderId
                                        ? { baseUrl: nextUrl }
                                        : {}),
                                    }));
                                  }}
                                />
                              </label>
                            )}
                            {!isOnline && preset.keyUrl ? (
                              <button
                                type="button"
                                className="ai-link-btn ai-provider-key-link"
                                onClick={() => openExternalLink(preset.keyUrl!)}
                              >
                                Descargar {LOCAL_DISPLAY_NAMES[pid]} ↗
                              </button>
                            ) : null}
                          </div>

                          {filteredModels.length === 0 ? (
                            <p className="ai-provider-empty">
                              {isOnline
                                ? 'No hay modelos que coincidan con este filtro.'
                                : 'Servidor apagado o sin detectar. Ábrelo y pulsa «Buscar».'}
                            </p>
                          ) : (
                            <div
                              className="ai-model-groups"
                              role="listbox"
                              aria-label={`Modelos de ${LOCAL_DISPLAY_NAMES[pid]}`}
                            >
                              {filteredModels.map((m) =>
                                renderModelRow(m, isInUse && draftConfig.model === m.id, () =>
                                  pickModel(pid, m.id),
                                ),
                              )}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {showNetworkForm ? (
                <div className="ai-network-connect-box">
                  <span>
                    Para usar otro equipo en tu red local, ingresa su IP y puerto en{' '}
                    <strong>Apple MLX / Red LAN</strong> (ej. <code>http://192.168.1.50:1234/v1</code>)
                    y pulsa <strong>Buscar</strong>.
                  </span>
                </div>
              ) : null}

              <button
                type="button"
                className="ai-btn-soft ai-network-footer-btn"
                disabled={scanningLocal}
                onClick={() => {
                  setExpandedProviders((prev) => ({ ...prev, custom: true, lmstudio: true }));
                  onScanLocal();
                }}
              >
                Buscar o conectar servidor Apple MLX / local en otra PC
              </button>
            </section>
          ) : null}

          {/* F. Voz y micrófono */}
          <div className="ai-setup-section-head">Voz y micrófono</div>
          <div className="ai-voice-row">
            <label className="ai-field">
              <span>Voz del tutor</span>
              <SumiSelect
                className="ai-field-select"
                ariaLabel="Voz del tutor"
                value={draftConfig.voiceProvider}
                options={[
                  { value: 'native', label: 'Voz integrada (JP + ES)' },
                  { value: 'gemini_tts', label: 'Gemini IA TTS' },
                  { value: 'openai_tts', label: 'OpenAI IA TTS' },
                  { value: 'kokoro_local', label: 'Kokoro Local (:8880)' },
                ]}
                onChange={(val) => {
                  const vp = val as AiVoiceProvider;
                  onDraftConfigChange((prev) => ({
                    ...prev,
                    voiceProvider: vp,
                    voiceName:
                      vp === 'openai_tts' ? OPENAI_TTS_VOICES[0].id : GEMINI_TTS_VOICES[0].id,
                  }));
                }}
              />
            </label>

            {draftConfig.voiceProvider === 'gemini_tts' ||
            draftConfig.voiceProvider === 'openai_tts' ? (
              <label className="ai-field">
                <span>Tono</span>
                <SumiSelect
                  className="ai-field-select"
                  ariaLabel="Tono"
                  value={draftConfig.voiceName}
                  options={(draftConfig.voiceProvider === 'gemini_tts'
                    ? GEMINI_TTS_VOICES
                    : OPENAI_TTS_VOICES
                  ).map((v) => ({ value: v.id, label: v.label }))}
                  onChange={(val) => onDraftConfigChange((prev) => ({ ...prev, voiceName: val }))}
                />
              </label>
            ) : null}

            <label className="ai-field ai-field-slider">
              <div className="ai-slider-head">
                <span>Velocidad</span>
                <strong>{draftConfig.speechRate.toFixed(2)}×</strong>
              </div>
              <input
                type="range"
                min="0.65"
                max="1.35"
                step="0.05"
                className="ai-range-slider"
                style={{
                  ['--range-pct' as string]: `${((draftConfig.speechRate - 0.65) / (1.35 - 0.65)) * 100}%`,
                }}
                value={draftConfig.speechRate}
                onChange={(e) =>
                  onDraftConfigChange((prev) => ({
                    ...prev,
                    speechRate: Number(e.target.value),
                  }))
                }
              />
            </label>

            <button
              type="button"
              className="ai-btn-soft is-voice-test"
              title="Probar voz del tutor"
              onClick={() => {
                const sample =
                  draftConfig.languageMode === 'es_only'
                    ? 'Hola, estoy listo para practicar contigo.'
                    : draftConfig.languageMode === 'jp_only'
                      ? 'こんにちは、一緒に練習しましょう。'
                      : 'こんにちは。Hola, practiquemos juntos.';
                void soundEngine.speakTextAsync(sample, draftConfig.speechRate, {
                  lang: draftConfig.languageMode === 'jp_only' ? 'ja' : 'auto',
                  defaultLang: draftConfig.languageMode === 'es_only' ? 'es' : 'ja',
                  cancelPrevious: true,
                });
              }}
            >
              <IconVolumeOn />
              <span>Probar voz</span>
            </button>
          </div>

          <div className="ai-ns-row">
            <div className="ai-ns-info">
              <strong>Precisión del oído (STT local ES/JP)</strong>
              <span>{activeSttTier ? activeSttTier.detail : activeSttFamily.description}</span>
            </div>
            <div className="ai-stt-controls-col">
              <SumiSelect
                className="ai-field-select ai-stt-select"
                ariaLabel="Modelo de oído (STT local ES/JP)"
                value={activeSttFamily.id}
                options={STT_MODEL_FAMILIES.map((f) => ({
                  value: f.id,
                  label: f.label,
                  badge: f.badge,
                }))}
                onChange={(val) =>
                  onDraftConfigChange((prev) => ({
                    ...prev,
                    sttQuality: resolveQualityForFamilyChange(
                      val as SttModelFamilyId,
                      prev.sttQuality,
                    ),
                  }))
                }
              />
              {activeSttFamily.tiers.length > 0 ? (
                <div
                  className={`ai-side-script-seg ai-side-stt-tier-seg ${
                    activeSttFamily.tiers.length === 2 ? 'is-two-cols' : ''
                  }`}
                  role="group"
                  aria-label={`Nivel de ${activeSttFamily.label}`}
                >
                  {activeSttFamily.tiers.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      className={`ai-seg-btn ${activeSttTier?.id === tier.id ? 'is-active' : ''}`}
                      title={tier.detail}
                      onClick={() => {
                        soundEngine.playHover();
                        onDraftConfigChange((prev) => ({
                          ...prev,
                          sttQuality: tier.quality,
                        }));
                      }}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* Modelo propio de transcripción de voz (cualquier ASR) */}
          <div className="ai-custom-stt-card" aria-label="Modelo propio de transcripción de voz">
            <div className="ai-custom-stt-head">
              <div className="ai-ns-info">
                <strong>Modelo propio de transcripción de voz (cualquier ASR)</strong>
                <span>
                  {activeCustomSttAnalysis
                    ? `${customSttNote || activeCustomSttAnalysis.reason} Si falla al cargar, se usa el predeterminado.`
                    : 'Agrega cualquier modelo de voz: Qwen-ASR, Whisper, Cohere, Parakeet, Voxtral, SenseVoice, Moonshine, Wav2Vec2 u otro (carpeta local, repo Hugging Face o API HTTP). Detectamos familia, motor y nivel; si no pones ninguno, se usa el predeterminado.'}
                </span>
              </div>
              {activeCustomSttAnalysis ? (
                <button
                  type="button"
                  className="ai-btn-soft is-compact"
                  onClick={() => {
                    soundEngine.playCancel();
                    setCustomSttInput('');
                    applyCustomSttSelection('');
                  }}
                >
                  Usar predeterminado
                </button>
              ) : null}
            </div>

            {activeCustomSttAnalysis ? (
              <div className="ai-custom-stt-active">
                <strong className="ai-custom-stt-name">{activeCustomSttAnalysis.label}</strong>
                <span className="ai-meta-pill is-connected">
                  {activeCustomSttAnalysis.familyLabel}
                </span>
                <span className={`ai-stt-tier-badge is-${activeCustomSttAnalysis.tier}`}>
                  Nivel detectado: {activeCustomSttAnalysis.tierLabel}
                </span>
                {activeCustomSttAnalysis.sizeLabel ? (
                  <span className="ai-meta-pill is-offline-tag">
                    {activeCustomSttAnalysis.sizeLabel}
                  </span>
                ) : null}
                <span className="ai-meta-pill is-privacy-safe">
                  {activeCustomSttAnalysis.engineLabel}
                </span>
              </div>
            ) : null}

            <div className="ai-custom-stt-row">
              <input
                type="text"
                className="ai-field-input"
                aria-label="Ruta, repo o URL de modelo de transcripción de voz"
                placeholder="Carpeta local, repo HF (ej. Qwen/Qwen3-ASR-0.6B) o URL HTTP local"
                value={customSttInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomSttInput(val);
                  if (!val.trim()) {
                    setCustomSttNote('');
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleInspectAndApplyCustomStt();
                  }
                }}
              />
              <button
                type="button"
                className="ai-btn-soft is-compact"
                disabled={pickingStt}
                onClick={() => void handlePickSttFolder()}
              >
                {pickingStt ? 'Abriendo…' : 'Elegir carpeta…'}
              </button>
              <button
                type="button"
                className="ai-btn-secondary is-compact"
                onClick={() => void handleInspectAndApplyCustomStt()}
              >
                Usar este modelo
              </button>
            </div>
            <div className="ai-stt-example-chips" role="group" aria-label="Ejemplos de modelos ASR">
              {CUSTOM_ASR_EXAMPLES.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  className={`ai-indie-quick-chip ai-stt-example-chip ${
                    customSttInput.trim() === ex.ref ? 'is-active' : ''
                  }`}
                  onClick={() => {
                    soundEngine.playHover();
                    setCustomSttInput(ex.ref);
                    applyCustomSttSelection(ex.ref);
                  }}
                >
                  {ex.label}
                </button>
              ))}
            </div>
            {customSttNote && !activeCustomSttAnalysis ? (
              <small className="ai-custom-stt-note">{customSttNote}</small>
            ) : null}
          </div>

          <div className="ai-ns-row">
            <div className="ai-ns-info">
              <strong>Supresión de ruido</strong>
              <span>Filtra ventilador, teclado y eco en llamadas y notas de voz.</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draftConfig.noiseSuppression}
              className={`ai-toggle-pill ${draftConfig.noiseSuppression ? 'is-on' : ''}`}
              onClick={() =>
                onDraftConfigChange((prev) => ({
                  ...prev,
                  noiseSuppression: !prev.noiseSuppression,
                }))
              }
            >
              <span className="ai-toggle-track" aria-hidden="true">
                <span className="ai-toggle-dot" />
              </span>
              <span>{draftConfig.noiseSuppression ? 'Activa' : 'Apagada'}</span>
            </button>
          </div>

          {/* Opciones avanzadas plegadas por defecto */}
          <button
            type="button"
            className="ai-advanced-toggle"
            aria-expanded={showAdvanced}
            onClick={onToggleShowAdvanced}
          >
            <span>{showAdvanced ? '▾' : '▸'} Opciones avanzadas</span>
          </button>

          {showAdvanced ? (
            <div className="ai-advanced-box">
              <div className="ai-config-grid-2">
                <label className="ai-field">
                  <span>URL base activa</span>
                  <input
                    type="text"
                    className="ai-field-input"
                    value={draftConfig.baseUrl}
                    onChange={(e) =>
                      onDraftConfigChange((prev) => ({ ...prev, baseUrl: e.target.value }))
                    }
                  />
                </label>

                <label className="ai-field">
                  <span>ID de modelo manual</span>
                  <div className="ai-field-inline">
                    <SumiCombobox
                      value={draftConfig.model}
                      options={
                        availableModels.length > 0
                          ? availableModels
                          : AI_PROVIDER_PRESETS[draftConfig.provider].suggestedModels
                      }
                      ariaLabel="ID de modelo manual"
                      inputClassName="ai-field-input"
                      onChange={(nextModel) =>
                        onDraftConfigChange((prev) => ({ ...prev, model: nextModel }))
                      }
                    />
                    <button
                      type="button"
                      className="ai-icon-refresh-btn"
                      title="Actualizar lista de modelos"
                      aria-label="Actualizar lista de modelos"
                      disabled={loadingModels}
                      onClick={onLoadModels}
                    >
                      {loadingModels ? '…' : <IconRefresh />}
                    </button>
                  </div>
                </label>
              </div>

              {draftConfig.voiceProvider === 'kokoro_local' ? (
                <label className="ai-field">
                  <span>URL Kokoro local</span>
                  <input
                    type="text"
                    className="ai-field-input"
                    value={draftConfig.kokoroUrl}
                    onChange={(e) =>
                      onDraftConfigChange((prev) => ({ ...prev, kokoroUrl: e.target.value }))
                    }
                  />
                </label>
              ) : null}
            </div>
          ) : null}
        </div>

        <footer className="ai-config-footer ai-setup-footer">
          {connStatus ? (
            <div className={`ai-conn-banner ${connStatus.ok ? 'is-ok' : 'is-err'}`}>
              {connStatus.ok ? '✓ ' : '! '}
              {connStatus.message}
            </div>
          ) : (
            <span className="ai-config-note">Sin claves en respaldos ni exportaciones.</span>
          )}
          <div className="ai-config-actions">
            <button
              type="button"
              className="ai-btn-soft"
              disabled={testingConn}
              onClick={onTestConnection}
            >
              {testingConn ? 'Probando…' : 'Probar conexión'}
            </button>
            <button type="button" className="ai-btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="ai-btn-primary" onClick={onSaveConfig}>
              Guardar
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
