import { useCallback, useState } from 'react';
import {
  AI_PROVIDER_PRESETS,
  clearAutoRouteHealthCache,
  detectProviderFromApiKey,
  discoverLocalProviders,
  fetchProviderModels,
  fetchProviderModelsDetailed,
  getProviderApiKey,
  probeCustomOpenAiEndpoint,
  sanitizeApiKeyInput,
  smartDetectApiKey,
  testAiConnection,
  type LocalAiDiscovery,
} from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import { saveAiConfig } from '../../core/storage';
import type {
  AiConfig,
  AiProviderId,
  CustomAiProviderEntry,
} from '../../types/app';
import {
  extractPortFromUrl,
  trackFromProvider,
  type SetupTrack,
} from './aiPracticeUtils';

export interface UseAiSetupHandlersParams {
  aiConfigRef: React.MutableRefObject<AiConfig>;
  draftConfig: AiConfig;
  setDraftConfig: React.Dispatch<React.SetStateAction<AiConfig>>;
  setAiConfig: React.Dispatch<React.SetStateAction<AiConfig>>;
  sessionPromptRef: React.MutableRefObject<{ sig: string; prompt: string } | null>;
  setConfigOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setLocalReachable: React.Dispatch<
    React.SetStateAction<'unknown' | 'checking' | 'online' | 'offline'>
  >;
  probeActiveLocalProvider: (cfg: AiConfig) => Promise<void>;
  closePopovers: () => void;
  onClearError: () => void;
}

export function useAiSetupHandlers({
  aiConfigRef,
  draftConfig,
  setDraftConfig,
  setAiConfig,
  sessionPromptRef,
  setConfigOpen,
  setLocalReachable,
  probeActiveLocalProvider,
  closePopovers,
  onClearError,
}: UseAiSetupHandlersParams) {
  const [detectedProvider, setDetectedProvider] = useState<AiProviderId | null>(null);
  const [localServers, setLocalServers] = useState<LocalAiDiscovery[]>([]);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [setupTrack, setSetupTrack] = useState<SetupTrack>('gemini');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [detectingKey, setDetectingKey] = useState(false);
  const [refreshingProviderId, setRefreshingProviderId] = useState<AiProviderId | null>(null);
  const [promptCustomUrl, setPromptCustomUrl] = useState(false);
  const [connStatus, setConnStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const handleScanLocal = useCallback(
    async (overrideBaseUrl?: string) => {
      setScanningLocal(true);
      setConnStatus(null);
      onClearError();
      const targetBaseUrl = overrideBaseUrl ?? draftConfig.baseUrl;
      try {
        const found = await discoverLocalProviders(targetBaseUrl);
        setLocalServers(found);
        const activeMatch = found.find(
          (srv) => srv.provider === aiConfigRef.current.provider && srv.models.length > 0,
        );
        if (activeMatch) {
          setLocalReachable('online');
        }
        if (found[0]) {
          const chosen = found[0];
          setDraftConfig((prev) => ({
            ...prev,
            provider: chosen.provider,
            baseUrl: chosen.baseUrl,
            model: chosen.models[0] || AI_PROVIDER_PRESETS[chosen.provider].defaultModel,
          }));
          setAvailableModels(chosen.models);
          const port = extractPortFromUrl(
            chosen.baseUrl,
            chosen.provider === 'lmstudio' ? '1234' : '11434',
          );
          setConnStatus({
            ok: chosen.models.length > 0,
            message:
              chosen.models.length > 0
                ? `Listo: se encontró ${AI_PROVIDER_PRESETS[chosen.provider].name} en el puerto ${port} (${chosen.models.length} modelos).`
                : `Se encontró ${AI_PROVIDER_PRESETS[chosen.provider].name} en el puerto ${port}, pero aún no tiene modelos descargados.`,
          });
        } else {
          setConnStatus({
            ok: false,
            message: 'No se encontró Ollama ni LM Studio abierto en tu PC. Revisa el puerto abajo.',
          });
        }
      } finally {
        setScanningLocal(false);
      }
    },
    [aiConfigRef, draftConfig.baseUrl, onClearError, setDraftConfig, setLocalReachable],
  );

  const openConnectModal = useCallback(() => {
    soundEngine.playHover();
    closePopovers();
    const current = aiConfigRef.current;
    const track = trackFromProvider(current.provider);
    setDraftConfig({ ...current });
    setSetupTrack(track);
    setDetectedProvider(detectProviderFromApiKey(current.apiKey));
    setShowApiKey(false);
    setShowAdvanced(false);
    setConnStatus(null);
    setConfigOpen(true);
    if (track === 'local') {
      void handleScanLocal(current.baseUrl);
    } else {
      void discoverLocalProviders(current.localUrlsByProvider?.custom)
        .then((found) => setLocalServers(found))
        .catch(() => {});
    }
  }, [aiConfigRef, closePopovers, handleScanLocal, setConfigOpen, setDraftConfig]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnStatus(null);
    try {
      const res = await testAiConnection(draftConfig);
      setConnStatus({ ok: res.ok, message: res.message });
      if (
        draftConfig.provider === aiConfigRef.current.provider &&
        draftConfig.baseUrl === aiConfigRef.current.baseUrl
      ) {
        setLocalReachable(res.ok ? 'online' : 'offline');
      }
      if (res.models && res.models.length > 0) {
        setAvailableModels(res.models);
        if (!res.models.includes(draftConfig.model)) {
          setDraftConfig((prev) => ({ ...prev, model: res.models![0] }));
        }
      }
    } finally {
      setTestingConn(false);
    }
  };

  const handlePasteApiKey = async () => {
    try {
      const text = sanitizeApiKeyInput(await navigator.clipboard.readText());
      if (!text) return;
      const auto = detectProviderFromApiKey(text);
      setDetectedProvider(auto);
      setConnStatus(null);
      if (auto) {
        setSetupTrack(trackFromProvider(auto));
        setDraftConfig((prev) => ({
          ...prev,
          apiKey: text,
          provider: auto,
          baseUrl: AI_PROVIDER_PRESETS[auto].baseUrl,
          model: AI_PROVIDER_PRESETS[auto].defaultModel,
        }));
      } else {
        setDraftConfig((prev) => ({ ...prev, apiKey: text }));
      }
      soundEngine.playConfirm();
    } catch {
      setConnStatus({
        ok: false,
        message: 'No se pudo leer el portapapeles. Pega la clave con Ctrl+V.',
      });
    }
  };

  const handleSelectSetupTrack = (track: SetupTrack) => {
    soundEngine.playHover();
    setSetupTrack(track);
    setConnStatus(null);
    setDetectedProvider(null);
    if (track === 'gemini') {
      setDraftConfig((prev) => ({
        ...prev,
        provider: 'gemini',
        baseUrl: AI_PROVIDER_PRESETS.gemini.baseUrl,
        model: AI_PROVIDER_PRESETS.gemini.defaultModel,
      }));
    } else if (track === 'local') {
      const localPid: 'ollama' | 'lmstudio' =
        draftConfig.provider === 'lmstudio' ? 'lmstudio' : 'ollama';
      const nextBaseUrl =
        draftConfig.provider === localPid
          ? draftConfig.baseUrl
          : AI_PROVIDER_PRESETS[localPid].baseUrl;
      setDraftConfig((prev) => ({
        ...prev,
        provider: localPid,
        baseUrl: nextBaseUrl,
        model: AI_PROVIDER_PRESETS[localPid].defaultModel,
      }));
      void handleScanLocal(nextBaseUrl);
    } else if (
      draftConfig.provider === 'gemini' ||
      draftConfig.provider === 'ollama' ||
      draftConfig.provider === 'lmstudio'
    ) {
      setDraftConfig((prev) => ({
        ...prev,
        provider: 'openai',
        baseUrl: AI_PROVIDER_PRESETS.openai.baseUrl,
        model: AI_PROVIDER_PRESETS.openai.defaultModel,
      }));
    }
  };

  const handleLoadModels = async () => {
    setLoadingModels(true);
    try {
      const models = await fetchProviderModels(draftConfig);
      setAvailableModels(models);
      if (models.length > 0 && !models.includes(draftConfig.model)) {
        setDraftConfig((prev) => ({ ...prev, model: models[0] }));
      }
    } finally {
      setLoadingModels(false);
    }
  };

  const upsertCustomProvider = (entry: CustomAiProviderEntry, selectedModel?: string) => {
    const nextModel = selectedModel || entry.models[0]?.id || 'default';
    setDetectedProvider('custom');
    setSetupTrack(entry.pricingHint === 'local' ? 'local' : 'other');
    if (entry.models.length > 0) {
      setAvailableModels(entry.models.map((m) => m.id));
    }
    setDraftConfig((prev) => {
      const existing = prev.customProviders ?? [];
      const nextList = existing.some((c) => c.id === entry.id)
        ? existing.map((c) => (c.id === entry.id ? entry : c))
        : [entry, ...existing];
      return {
        ...prev,
        provider: 'custom',
        activeCustomProviderId: entry.id,
        apiKey: entry.apiKey,
        baseUrl: entry.baseUrl,
        model: nextModel,
        customProviders: nextList,
      };
    });
  };

  const handleSmartConnectKey = async (rawKey: string, customUrlOrDomain?: string) => {
    const clean = sanitizeApiKeyInput(rawKey);
    const urlClean = (customUrlOrDomain || '').trim();
    if (!clean && !urlClean) return;
    setDetectingKey(true);
    setPromptCustomUrl(false);
    setConnStatus(null);
    try {
      const result = await smartDetectApiKey(clean, draftConfig.provider, urlClean || undefined);
      setConnStatus({ ok: result.ok, message: result.message });
      if (result.needsCustomUrl) {
        setPromptCustomUrl(true);
      }
      if (result.customProvider) {
        upsertCustomProvider(result.customProvider, result.selectedModel);
        if (result.ok) soundEngine.playConfirm();
        return;
      }
      if (result.provider) {
        const pid = result.provider;
        setDetectedProvider(pid);
        setSetupTrack(trackFromProvider(pid));
        const nextModel = result.selectedModel || AI_PROVIDER_PRESETS[pid].defaultModel;
        if (result.models.length > 0) {
          setAvailableModels(result.models.map((m) => m.id));
        }
        setDraftConfig((prev) => ({
          ...prev,
          provider: pid,
          activeCustomProviderId: '',
          apiKey: clean,
          baseUrl: AI_PROVIDER_PRESETS[pid].baseUrl,
          model: nextModel,
          apiKeysByProvider: {
            ...(prev.apiKeysByProvider ?? {}),
            [pid]: clean,
          },
          modelsByProvider:
            result.models.length > 0
              ? {
                  ...(prev.modelsByProvider ?? {}),
                  [pid]: result.models,
                }
              : prev.modelsByProvider,
        }));
        if (result.ok) soundEngine.playConfirm();
      }
    } finally {
      setDetectingKey(false);
    }
  };

  const handleConnectCustomProvider = async (
    urlOrDomain: string,
    rawKey: string,
    preferredName?: string,
  ) => {
    setDetectingKey(true);
    setConnStatus(null);
    try {
      const result = await probeCustomOpenAiEndpoint(urlOrDomain, rawKey, preferredName);
      setConnStatus({ ok: result.ok, message: result.message });
      if (result.customProvider) {
        upsertCustomProvider(result.customProvider, result.selectedModel);
        if (result.ok) {
          setPromptCustomUrl(false);
          soundEngine.playConfirm();
        }
      }
    } finally {
      setDetectingKey(false);
    }
  };

  const handleRefreshCustomProvider = async (customId: string) => {
    const target = (draftConfig.customProviders ?? []).find((c) => c.id === customId);
    if (!target) return;
    setRefreshingProviderId(`custom:${customId}` as unknown as AiProviderId);
    setConnStatus(null);
    try {
      const result = await probeCustomOpenAiEndpoint(target.baseUrl, target.apiKey, target.name);
      setConnStatus({ ok: result.ok, message: result.message });
      if (result.customProvider) {
        upsertCustomProvider(
          { ...result.customProvider, id: target.id },
          draftConfig.activeCustomProviderId === target.id
            ? draftConfig.model
            : result.selectedModel,
        );
        if (result.ok) soundEngine.playConfirm();
      }
    } finally {
      setRefreshingProviderId(null);
    }
  };

  const handleRemoveCustomProvider = (customId: string) => {
    soundEngine.playCancel();
    const target = (draftConfig.customProviders ?? []).find((c) => c.id === customId);
    setDraftConfig((prev) => {
      const nextList = (prev.customProviders ?? []).filter((c) => c.id !== customId);
      const removingActive =
        prev.provider === 'custom' && prev.activeCustomProviderId === customId;
      return {
        ...prev,
        customProviders: nextList,
        ...(removingActive
          ? {
              provider: 'gemini' as const,
              activeCustomProviderId: '',
              apiKey: prev.apiKeysByProvider?.gemini ?? '',
              baseUrl: AI_PROVIDER_PRESETS.gemini.baseUrl,
              model: AI_PROVIDER_PRESETS.gemini.defaultModel,
            }
          : {}),
      };
    });
    setConnStatus({
      ok: true,
      message: target ? `${target.name} eliminada.` : 'Empresa eliminada.',
    });
  };

  const handleSelectCustomProviderModel = (customId: string, modelId: string) => {
    const target = (draftConfig.customProviders ?? []).find((c) => c.id === customId);
    if (!target) return;
    setSetupTrack(target.pricingHint === 'local' ? 'local' : 'other');
    setDraftConfig((prev) => ({
      ...prev,
      provider: 'custom',
      activeCustomProviderId: target.id,
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      model: modelId,
    }));
    setAvailableModels(target.models.map((m) => m.id));
    setConnStatus({
      ok: true,
      message: `Seleccionado: ${target.name} · ${modelId}`,
    });
  };

  const handleRefreshProviderModels = async (provider: AiProviderId) => {
    const key = getProviderApiKey(draftConfig, provider);
    if (!key) return;
    setRefreshingProviderId(provider);
    setConnStatus(null);
    try {
      const detailed = await fetchProviderModelsDetailed({
        ...draftConfig,
        provider,
        apiKey: key,
        baseUrl:
          draftConfig.provider === provider && draftConfig.baseUrl.trim()
            ? draftConfig.baseUrl.trim()
            : AI_PROVIDER_PRESETS[provider].baseUrl,
      });
      setDraftConfig((prev) => ({
        ...prev,
        modelsByProvider: {
          ...(prev.modelsByProvider ?? {}),
          [provider]: detailed,
        },
      }));
      if (draftConfig.provider === provider) {
        setAvailableModels(detailed.map((m) => m.id));
      }
      setConnStatus({
        ok: true,
        message: `${AI_PROVIDER_PRESETS[provider].name}: ${detailed.length} modelos actualizados.`,
      });
      soundEngine.playConfirm();
    } catch {
      setConnStatus({
        ok: false,
        message: `No se pudieron cargar los modelos de ${AI_PROVIDER_PRESETS[provider].name}.`,
      });
    } finally {
      setRefreshingProviderId(null);
    }
  };

  const handleRemoveProviderKey = (provider: AiProviderId) => {
    soundEngine.playCancel();
    setDraftConfig((prev) => {
      const nextKeys = { ...(prev.apiKeysByProvider ?? {}) };
      delete nextKeys[provider];
      return {
        ...prev,
        apiKeysByProvider: nextKeys,
        ...(prev.provider === provider ? { apiKey: '' } : {}),
      };
    });
    setConnStatus({
      ok: true,
      message: `Clave de ${AI_PROVIDER_PRESETS[provider].name} eliminada.`,
    });
  };

  const handleSelectProviderModel = (provider: AiProviderId, modelId: string) => {
    const preset = AI_PROVIDER_PRESETS[provider];
    const isLocalP = preset.isLocal || provider === 'custom';
    const providerKey = getProviderApiKey(draftConfig, provider);
    const localHit = localServers.find((s) => s.provider === provider);
    const baseUrl = isLocalP
      ? localHit?.baseUrl ||
        draftConfig.localUrlsByProvider?.[provider as 'ollama' | 'lmstudio' | 'custom'] ||
        preset.baseUrl
      : preset.baseUrl;
    setSetupTrack(trackFromProvider(provider));
    setDraftConfig((prev) => ({
      ...prev,
      provider,
      activeCustomProviderId: '',
      model: modelId,
      baseUrl,
      apiKey: providerKey,
    }));
    const savedModels = draftConfig.modelsByProvider?.[provider];
    if (savedModels && savedModels.length > 0) {
      setAvailableModels(savedModels.map((m) => m.id));
    }
    setConnStatus({
      ok: true,
      message: `Seleccionado: ${preset.name} · ${modelId}`,
    });
  };

  const handleSaveConfig = async () => {
    const cleanKey = sanitizeApiKeyInput(draftConfig.apiKey);
    const nextConfig: AiConfig = {
      ...draftConfig,
      apiKey: cleanKey,
      apiKeysByProvider: {
        ...(draftConfig.apiKeysByProvider ?? {}),
        ...(cleanKey ? { [draftConfig.provider]: cleanKey } : {}),
      },
    };
    sessionPromptRef.current = null;
    clearAutoRouteHealthCache();
    aiConfigRef.current = nextConfig;
    setAiConfig(nextConfig);
    setDraftConfig(nextConfig);
    await saveAiConfig(nextConfig);
    void probeActiveLocalProvider(nextConfig);
    soundEngine.playConfirm();
    setConfigOpen(false);
  };

  return {
    detectedProvider,
    setDetectedProvider,
    localServers,
    setLocalServers,
    availableModels,
    setAvailableModels,
    scanningLocal,
    loadingModels,
    setupTrack,
    setSetupTrack,
    showApiKey,
    setShowApiKey,
    showAdvanced,
    setShowAdvanced,
    testingConn,
    detectingKey,
    refreshingProviderId,
    promptCustomUrl,
    connStatus,
    setConnStatus,
    handleScanLocal,
    openConnectModal,
    handleTestConnection,
    handlePasteApiKey,
    handleSelectSetupTrack,
    handleLoadModels,
    handleSmartConnectKey,
    handleConnectCustomProvider,
    handleRefreshCustomProvider,
    handleRemoveCustomProvider,
    handleSelectCustomProviderModel,
    handleRefreshProviderModels,
    handleRemoveProviderKey,
    handleSelectProviderModel,
    handleSaveConfig,
  };
}
