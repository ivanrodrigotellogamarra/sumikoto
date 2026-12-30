import React from 'react';
import { SumiSelect } from '../../components/SumiSelect';
import {
  AI_PROVIDER_PRESETS,
  GEMINI_TTS_VOICES,
  OPENAI_TTS_VOICES,
  STT_MODEL_FAMILIES,
  detectProviderFromApiKey,
  getActiveSttTier,
  getSttFamilyForQuality,
  resolveQualityForFamilyChange,
  type LocalAiDiscovery,
  type SttModelFamilyId,
} from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import type { AiConfig, AiProviderId, AiVoiceProvider } from '../../types/app';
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
}

export const AiSetupWizard: React.FC<AiSetupWizardProps> = ({
  setupTrack,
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
  onClose,
  onSelectSetupTrack,
  onDraftConfigChange,
  onSetSetupTrack,
  onSetDetectedProvider,
  onSetConnStatus,
  onToggleShowApiKey,
  onPasteApiKey,
  onScanLocal,
  onToggleShowAdvanced,
  onLoadModels,
  onTestConnection,
  onSaveConfig,
}) => {
  const activeSttFamily = getSttFamilyForQuality(draftConfig.sttQuality);
  const activeSttTier = getActiveSttTier(draftConfig.sttQuality);

  return (
    <div
      className="draw-studio-overlay ai-config-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Conectar IA"
    >
      <div className="ai-config-card ai-setup-card-dialog">
        <header className="ai-config-head">
          <div className="ai-config-brand">
            <span className="ai-config-seal" lang="ja" aria-hidden="true">
              墨
            </span>
            <div>
              <strong>Conectar IA</strong>
              <span>Elige una opción y listo · tus claves se guardan solo en tu PC</span>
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

        <div className="ai-config-body ai-setup-body">
          {/* Paso 1: 3 tarjetas claras */}
          <div className="ai-setup-cards" role="radiogroup" aria-label="Tipo de conexión IA">
            <button
              type="button"
              role="radio"
              aria-checked={setupTrack === 'gemini'}
              className={`ai-setup-card ${setupTrack === 'gemini' ? 'is-active' : ''}`}
              onClick={() => onSelectSetupTrack('gemini')}
            >
              <span className="ai-setup-badge">Recomendado · Gratis</span>
              <strong>Google Gemini</strong>
              <small>Escucha tu voz real y evalúa pronunciación</small>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={setupTrack === 'local'}
              className={`ai-setup-card ${setupTrack === 'local' ? 'is-active' : ''}`}
              onClick={() => onSelectSetupTrack('local')}
            >
              <span className="ai-setup-badge is-local">Gratis · Sin internet</span>
              <strong>IA en tu PC</strong>
              <small>Ollama o LM Studio instalados localmente</small>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={setupTrack === 'other'}
              className={`ai-setup-card ${setupTrack === 'other' ? 'is-active' : ''}`}
              onClick={() => onSelectSetupTrack('other')}
            >
              <span className="ai-setup-badge is-other">Avanzado</span>
              <strong>Otra IA</strong>
              <small>OpenAI, OpenRouter, Groq, Claude…</small>
            </button>
          </div>

          {/* Paso 2: panel guiado según la tarjeta elegida */}
          {setupTrack === 'gemini' ? (
            <div className="ai-setup-panel">
              <div className="ai-guide-strip">
                <span>{AI_PROVIDER_PRESETS.gemini.quickGuideEs}</span>
                <button
                  type="button"
                  className="ai-btn-soft is-compact"
                  onClick={() => openExternalLink(AI_PROVIDER_PRESETS.gemini.keyUrl!)}
                >
                  Obtener clave gratis ↗
                </button>
              </div>

              <div className="ai-config-grid-2">
                <label className="ai-field">
                  <span>Tu clave (API Key)</span>
                  <div className="ai-key-input-wrap">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      className="ai-field-input"
                      placeholder="AIza..."
                      value={draftConfig.apiKey}
                      onChange={(e) => {
                        const val = e.target.value;
                        const auto = detectProviderFromApiKey(val);
                        onSetDetectedProvider(auto);
                        onSetConnStatus(null);
                        if (auto && auto !== 'gemini') {
                          onSetSetupTrack(trackFromProvider(auto));
                          onDraftConfigChange((prev) => ({
                            ...prev,
                            apiKey: val,
                            provider: auto,
                            baseUrl: AI_PROVIDER_PRESETS[auto].baseUrl,
                            model: AI_PROVIDER_PRESETS[auto].defaultModel,
                          }));
                        } else {
                          onDraftConfigChange((prev) => ({ ...prev, apiKey: val }));
                        }
                      }}
                    />
                    <button type="button" className="ai-key-action-btn" onClick={onPasteApiKey}>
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
                </label>

                <label className="ai-field">
                  <span>Modelo</span>
                  <SumiSelect
                    className="ai-field-select"
                    ariaLabel="Modelo Gemini"
                    value={draftConfig.model}
                    options={Array.from(
                      new Set([
                        draftConfig.model,
                        ...(availableModels.length > 0
                          ? availableModels
                          : AI_PROVIDER_PRESETS.gemini.suggestedModels),
                      ]),
                    )
                      .filter(Boolean)
                      .map((m) => ({ value: m, label: m }))}
                    onChange={(val) => onDraftConfigChange((prev) => ({ ...prev, model: val }))}
                  />
                </label>
              </div>
            </div>
          ) : null}

          {setupTrack === 'local' ? (
            <div className="ai-setup-panel">
              <div className="ai-guide-strip">
                <span>
                  {
                    AI_PROVIDER_PRESETS[draftConfig.provider === 'lmstudio' ? 'lmstudio' : 'ollama']
                      .quickGuideEs
                  }
                </span>
                <button
                  type="button"
                  className="ai-btn-ink is-compact"
                  disabled={scanningLocal}
                  onClick={onScanLocal}
                >
                  {scanningLocal ? 'Buscando…' : 'Buscar Ollama / LM Studio en mi PC'}
                </button>
              </div>

              <div className="ai-local-grid">
                <label className="ai-field">
                  <span>Programa local</span>
                  <SumiSelect
                    className="ai-field-select"
                    ariaLabel="Programa local"
                    value={draftConfig.provider === 'lmstudio' ? 'lmstudio' : 'ollama'}
                    options={[
                      { value: 'ollama', label: 'Ollama (Local)' },
                      { value: 'lmstudio', label: 'LM Studio (Local)' },
                    ]}
                    onChange={(val) => {
                      const pid = val as 'ollama' | 'lmstudio';
                      onSetConnStatus(null);
                      onDraftConfigChange((prev) => ({
                        ...prev,
                        provider: pid,
                        baseUrl: AI_PROVIDER_PRESETS[pid].baseUrl,
                        model: AI_PROVIDER_PRESETS[pid].defaultModel,
                      }));
                    }}
                  />
                </label>

                <label className="ai-field">
                  <span>Puerto</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="ai-field-input"
                    placeholder={draftConfig.provider === 'lmstudio' ? '1234' : '11434'}
                    value={extractPortFromUrl(
                      draftConfig.baseUrl,
                      draftConfig.provider === 'lmstudio' ? '1234' : '11434',
                    )}
                    onChange={(e) => {
                      const pid: 'ollama' | 'lmstudio' =
                        draftConfig.provider === 'lmstudio' ? 'lmstudio' : 'ollama';
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 5);
                      onSetConnStatus(null);
                      onDraftConfigChange((prev) => ({
                        ...prev,
                        baseUrl: buildLocalBaseUrl(pid, digits),
                      }));
                    }}
                  />
                </label>

                <label className="ai-field">
                  <span>Modelo detectado</span>
                  <SumiSelect
                    className="ai-field-select"
                    ariaLabel="Modelo detectado"
                    value={draftConfig.model}
                    options={Array.from(
                      new Set([
                        draftConfig.model,
                        ...(availableModels.length > 0
                          ? availableModels
                          : AI_PROVIDER_PRESETS[
                              draftConfig.provider === 'lmstudio' ? 'lmstudio' : 'ollama'
                            ].suggestedModels),
                      ]),
                    )
                      .filter(Boolean)
                      .map((m) => ({ value: m, label: m }))}
                    onChange={(val) => onDraftConfigChange((prev) => ({ ...prev, model: val }))}
                  />
                </label>
              </div>

              {localServers.length === 0 ? (
                <div className="ai-local-links-row">
                  <span>¿Aún no lo instalas?</span>
                  <button
                    type="button"
                    className="ai-link-btn"
                    onClick={() => openExternalLink('https://ollama.com/download')}
                  >
                    Descargar Ollama ↗
                  </button>
                  <button
                    type="button"
                    className="ai-link-btn"
                    onClick={() => openExternalLink('https://lmstudio.ai')}
                  >
                    Descargar LM Studio ↗
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {setupTrack === 'other' ? (
            <div className="ai-setup-panel">
              <div className="ai-config-grid-2">
                <label className="ai-field">
                  <span>Proveedor</span>
                  <SumiSelect
                    className="ai-field-select"
                    ariaLabel="Proveedor"
                    value={draftConfig.provider}
                    options={Object.values(AI_PROVIDER_PRESETS)
                      .filter((p) => p.id !== 'gemini' && !p.isLocal)
                      .map((p) => ({ value: p.id, label: p.name }))}
                    onChange={(val) => {
                      const pid = val as AiProviderId;
                      onSetConnStatus(null);
                      onDraftConfigChange((prev) => ({
                        ...prev,
                        provider: pid,
                        baseUrl: AI_PROVIDER_PRESETS[pid].baseUrl,
                        model: AI_PROVIDER_PRESETS[pid].defaultModel,
                      }));
                    }}
                  />
                </label>

                <label className="ai-field">
                  <span>Modelo</span>
                  <SumiSelect
                    className="ai-field-select"
                    ariaLabel="Modelo"
                    value={draftConfig.model}
                    options={Array.from(
                      new Set([
                        draftConfig.model,
                        ...(availableModels.length > 0
                          ? availableModels
                          : AI_PROVIDER_PRESETS[draftConfig.provider].suggestedModels),
                      ]),
                    )
                      .filter(Boolean)
                      .map((m) => ({ value: m, label: m }))}
                    onChange={(val) => onDraftConfigChange((prev) => ({ ...prev, model: val }))}
                  />
                </label>
              </div>

              <label className="ai-field">
                <div className="ai-label-with-link">
                  <span>Tu clave (API Key)</span>
                  {AI_PROVIDER_PRESETS[draftConfig.provider].keyUrl ? (
                    <button
                      type="button"
                      className="ai-link-btn"
                      onClick={() =>
                        openExternalLink(AI_PROVIDER_PRESETS[draftConfig.provider].keyUrl!)
                      }
                    >
                      Obtener clave ↗
                    </button>
                  ) : null}
                </div>
                <div className="ai-key-input-wrap">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    className="ai-field-input"
                    placeholder={AI_PROVIDER_PRESETS[draftConfig.provider].keyHint}
                    value={draftConfig.apiKey}
                    onChange={(e) => {
                      const val = e.target.value;
                      const auto = detectProviderFromApiKey(val);
                      onSetDetectedProvider(auto);
                      onSetConnStatus(null);
                      onDraftConfigChange((prev) =>
                        auto && auto !== prev.provider
                          ? {
                              ...prev,
                              apiKey: val,
                              provider: auto,
                              baseUrl: AI_PROVIDER_PRESETS[auto].baseUrl,
                              model: AI_PROVIDER_PRESETS[auto].defaultModel,
                            }
                          : { ...prev, apiKey: val },
                      );
                      if (auto) onSetSetupTrack(trackFromProvider(auto));
                    }}
                  />
                  <button type="button" className="ai-key-action-btn" onClick={onPasteApiKey}>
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
                {detectedProvider ? (
                  <span className="ai-detected-badge">
                    ✓ Detectado: {AI_PROVIDER_PRESETS[detectedProvider].name}
                  </span>
                ) : null}
              </label>
            </div>
          ) : null}

          {/* Paso 3: Voz y supresión de ruido */}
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
                  <span>URL base</span>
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
                    <input
                      type="text"
                      list="sumikoto-ai-models"
                      className="ai-field-input"
                      value={draftConfig.model}
                      onChange={(e) =>
                        onDraftConfigChange((prev) => ({ ...prev, model: e.target.value }))
                      }
                    />
                    <datalist id="sumikoto-ai-models">
                      {(availableModels.length > 0
                        ? availableModels
                        : AI_PROVIDER_PRESETS[draftConfig.provider].suggestedModels
                      ).map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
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
