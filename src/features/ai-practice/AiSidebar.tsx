import React from 'react';
import { SumiSelect } from '../../components/SumiSelect';
import {
  STT_MODEL_FAMILIES,
  formatDurationSec,
  formatTokenCount,
  formatUsdCost,
  getActiveSttTier,
  getSttFamilyForQuality,
  resolveQualityForFamilyChange,
  type SttModelFamilyId,
} from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import { formatWordTargetBadge } from '../../core/longResponse';
import { VISUAL_THEME_META } from '../../core/storage';
import type {
  AiChatSession,
  AiConfig,
  AiLanguageMode,
  AiModelQuotaInfo,
  AiThinkingLevel,
  AppOptions,
  CustomDeck,
  VisualTheme,
} from '../../types/app';
import { IconCaptions, IconGear, IconVolumeOff, IconVolumeOn, IconWifi } from './AiIcons';
import {
  THINKING_LEVEL_LABELS,
  type AiConnDotState,
  type ChatUsageSummary,
  type ContextUsageSummary,
  type LiveGenStats,
} from './aiPracticeUtils';

export interface AiSidebarProps {
  activeDeckId: string;
  builtinCardsCount: number;
  customDecks: CustomDeck[];
  aiConfig: AiConfig;
  options: AppOptions;
  subtitleSessionsCount: number;
  aiReady: boolean;
  aiConnDotState: AiConnDotState;
  aiConnSidebarLabel: string;
  aiConnSidebarBadge: string;
  sttLoadingLabel: string;
  modelQuota: AiModelQuotaInfo;
  contextUsage: ContextUsageSummary;
  chatUsageSummary: ChatUsageSummary;
  busy: boolean;
  liveGenStats: LiveGenStats | null;
  sessions: AiChatSession[];
  activeSessionId: string | null;
  onCollapse: () => void;
  onNewChat: () => void;
  onChangeDeckId: (deckId: string) => void;
  onUpdateAiPrefs: (patch: Partial<AiConfig>, opts?: { resetSessionPrompt?: boolean }) => void;
  onToggleWebSearch: () => void;
  onOpenSubtitleHistory: () => void;
  onOpenConnectModal: () => void;
  onUpdateOptions?: (next: AppOptions) => void;
  onOpenSession: (session: AiChatSession) => void;
  onDeleteSession: (sessionId: string) => void;
}

export const AiSidebar: React.FC<AiSidebarProps> = ({
  activeDeckId,
  builtinCardsCount,
  customDecks,
  aiConfig,
  options,
  subtitleSessionsCount,
  aiReady,
  aiConnDotState,
  aiConnSidebarLabel,
  aiConnSidebarBadge,
  sttLoadingLabel,
  modelQuota,
  contextUsage,
  chatUsageSummary,
  busy,
  liveGenStats,
  sessions,
  activeSessionId,
  onCollapse,
  onNewChat,
  onChangeDeckId,
  onUpdateAiPrefs,
  onToggleWebSearch,
  onOpenSubtitleHistory,
  onOpenConnectModal,
  onUpdateOptions,
  onOpenSession,
  onDeleteSession,
}) => {
  const activeSttFamily = getSttFamilyForQuality(aiConfig.sttQuality);
  const activeSttTier = getActiveSttTier(aiConfig.sttQuality);

  return (
    <aside className="ai-sidebar" aria-label="Navegación de práctica IA">
      <div className="ai-sidebar-head">
        <div className="ai-sidebar-brand">
          <span className="ai-brand-seal" lang="ja" aria-hidden="true">
            話
          </span>
          <strong>PRÁCTICA IA</strong>
        </div>
        <button
          type="button"
          className="ai-rail-icon-btn"
          title="Contraer barra lateral"
          aria-label="Contraer barra lateral"
          onClick={() => {
            soundEngine.playHover();
            onCollapse();
          }}
        >
          ◧
        </button>
      </div>

      <button type="button" className="ai-new-chat-btn" onClick={onNewChat}>
        <span>✎</span>
        <span>Nuevo chat</span>
      </button>

      <div className="ai-sidebar-scroll">
        <div className="ai-sidebar-section">
          <span className="ai-sidebar-label">Estudio</span>

          <SumiSelect
            className="ai-side-select"
            value={activeDeckId}
            ariaLabel="Mazo activo"
            options={[
              { value: 'builtin', label: 'Mazo integrado', badge: String(builtinCardsCount) },
              ...customDecks.map((d) => ({
                value: d.id,
                label: d.name,
                badge: String(d.cards.length),
              })),
            ]}
            onChange={onChangeDeckId}
          />

          <div
            className="ai-side-script-seg ai-side-lang-seg"
            role="group"
            aria-label="Idioma de respuesta de la IA"
          >
            {(
              [
                ['jp_only', 'Full JP'],
                ['mixed', 'Combinado'],
                ['es_only', 'Full ES'],
              ] as [AiLanguageMode, string][]
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`ai-seg-btn ${aiConfig.languageMode === mode ? 'is-active' : ''}`}
                title={
                  mode === 'jp_only'
                    ? 'Solo japonés'
                    : mode === 'es_only'
                      ? 'Solo español'
                      : 'Japonés y español combinados'
                }
                onClick={() => {
                  soundEngine.playHover();
                  onUpdateAiPrefs({ languageMode: mode }, { resetSessionPrompt: true });
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="ai-side-action-btn is-connect-row"
            onClick={() => {
              soundEngine.playHover();
              onOpenSubtitleHistory();
            }}
            title="Ver historial guardado de subtítulos japoneses y crear mazos con IA"
          >
            <span className="ai-side-btn-label">
              <IconCaptions />
              <span>Subtítulos</span>
            </span>
            <small className="ai-side-provider-badge">
              {subtitleSessionsCount > 0 ? `${subtitleSessionsCount}` : '0'}
            </small>
          </button>

          <button
            type="button"
            className="ai-side-action-btn is-connect-row"
            onClick={onOpenConnectModal}
            title={
              aiConnDotState === 'offline' && aiReady
                ? 'El servidor local no responde. Haz clic para revisar o cambiar proveedor.'
                : undefined
            }
          >
            <span className="ai-side-btn-label">
              {aiReady ? (
                <span
                  className={`ai-ready-dot is-inline ${
                    aiConnDotState === 'offline'
                      ? 'is-offline'
                      : aiConnDotState === 'checking'
                        ? 'is-checking'
                        : ''
                  }`}
                  aria-hidden="true"
                />
              ) : (
                <IconGear />
              )}
              <span>{aiConnSidebarLabel}</span>
            </span>
            <small className="ai-side-provider-badge">{aiConnSidebarBadge}</small>
          </button>

          <details className="ai-side-advanced-details">
            <summary className="ai-side-advanced-summary">
              <span>Respuesta y voz</span>
              <small className="ai-side-summary-meta">
                {THINKING_LEVEL_LABELS[aiConfig.thinkingLevel]} ·{' '}
                {formatWordTargetBadge(aiConfig.targetResponseWords)}
              </small>
            </summary>
            <div className="ai-side-advanced-body">
              <div
                className="ai-side-script-seg ai-side-think-seg"
                role="group"
                aria-label="Nivel de pensamiento de la IA"
                title="Cuánto piensa e investiga la IA antes de responder"
              >
                {(
                  [
                    ['low', 'Bajo', 'Rápido y directo'],
                    ['medium', 'Medio', 'Equilibrado'],
                    ['high', 'Alto', 'Muy minucioso'],
                    ['ultra', 'Ultra', 'Análisis profundo + investigación web (2 rondas)'],
                  ] as [AiThinkingLevel, string, string][]
                ).map(([lvl, label, tip]) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`ai-seg-btn ${lvl === 'ultra' ? 'is-ultra' : ''} ${
                      aiConfig.thinkingLevel === lvl ? 'is-active' : ''
                    }`}
                    title={tip}
                    onClick={() => {
                      soundEngine.playHover();
                      onUpdateAiPrefs({ thinkingLevel: lvl }, { resetSessionPrompt: true });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="ai-side-action-btn is-switch-row"
                aria-pressed={aiConfig.autoSpeakChat}
                title={aiConfig.autoSpeakChat ? 'Voz automática activa' : 'Solo manual'}
                onClick={() => {
                  soundEngine.playHover();
                  const next = !aiConfig.autoSpeakChat;
                  if (!next) soundEngine.stopVoice();
                  onUpdateAiPrefs({ autoSpeakChat: next });
                }}
              >
                <span className="ai-side-btn-label">
                  {aiConfig.autoSpeakChat ? <IconVolumeOn /> : <IconVolumeOff />}
                  <span>Voz auto</span>
                </span>
                <span
                  className={`ai-mini-switch ${aiConfig.autoSpeakChat ? 'is-on' : ''}`}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                className={`ai-side-action-btn is-switch-row ${
                  aiConfig.webSearchEnabled ? 'is-net-online' : 'is-net-offline'
                }`}
                aria-pressed={aiConfig.webSearchEnabled}
                title={
                  aiConfig.webSearchEnabled
                    ? 'Online · la IA puede buscar en internet y consultar el diccionario web'
                    : 'Offline · sin búsquedas en internet ni consultas web externas'
                }
                onClick={onToggleWebSearch}
              >
                <span className="ai-side-btn-label">
                  <IconWifi online={aiConfig.webSearchEnabled} />
                  <span>Buscar web</span>
                </span>
                <span
                  className={`ai-mini-switch ${aiConfig.webSearchEnabled ? 'is-on' : ''}`}
                  aria-hidden="true"
                />
              </button>

              <div
                className="ai-length-card"
                aria-label="Extensión deseada de la respuesta"
                title="En Auto evalúa si necesitas una respuesta breve o larga (en chat y en llamada). Si pides una cantidad explícita de palabras en tu mensaje, siempre se respeta."
              >
                <div className="ai-length-head">
                  <span>Extensión</span>
                  <strong>{formatWordTargetBadge(aiConfig.targetResponseWords)}</strong>
                </div>
                <div className="ai-length-presets">
                  {(
                    [
                      [0, 'Auto'],
                      [500, '500'],
                      [1000, '1k'],
                      [5000, '5k'],
                      [10000, '10k'],
                    ] as [number, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`ai-length-preset-btn ${
                        (aiConfig.targetResponseWords || 0) === val ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        soundEngine.playHover();
                        onUpdateAiPrefs({ targetResponseWords: val });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  className="ai-length-input"
                  min={0}
                  step={100}
                  placeholder="Ej: 2000 (0 = Auto)"
                  aria-label="Cantidad exacta de palabras"
                  value={aiConfig.targetResponseWords > 0 ? aiConfig.targetResponseWords : ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === '' ? 0 : Math.max(0, Math.round(Number(raw) || 0));
                    onUpdateAiPrefs({ targetResponseWords: num });
                  }}
                />
              </div>
            </div>
          </details>

          <details className="ai-side-advanced-details">
            <summary className="ai-side-advanced-summary">
              <span>Ajustes y uso</span>
              <small className="ai-side-summary-meta">
                {activeSttFamily.sidebarLabel.replace(/^Oído:\s*/i, '')}
              </small>
            </summary>
            <div className="ai-side-advanced-body">
              <SumiSelect
                className="ai-side-select"
                value={activeSttFamily.id}
                ariaLabel="Modelo de voz (STT local)"
                title="Elegir modelo local de voz para subtítulos JP y micrófono ES/JP"
                options={STT_MODEL_FAMILIES.map((f) => ({
                  value: f.id,
                  label: f.sidebarLabel,
                  badge: f.badge,
                }))}
                onChange={(val) => {
                  soundEngine.playHover();
                  onUpdateAiPrefs({
                    sttQuality: resolveQualityForFamilyChange(
                      val as SttModelFamilyId,
                      aiConfig.sttQuality,
                    ),
                  });
                }}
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
                        onUpdateAiPrefs({ sttQuality: tier.quality });
                      }}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {sttLoadingLabel ? <div className="ai-side-stt-status">{sttLoadingLabel}</div> : null}

              {onUpdateOptions ? (
                <SumiSelect
                  className="ai-side-select"
                  value={options.visualTheme}
                  ariaLabel="Estilo visual"
                  title="Cambiar estilo visual en toda la aplicación"
                  options={VISUAL_THEME_META.map((t) => ({
                    value: t.id,
                    label: `Estilo: ${t.label}`,
                  }))}
                  onChange={(val) =>
                    onUpdateOptions({
                      ...options,
                      visualTheme: val as VisualTheme,
                    })
                  }
                />
              ) : null}

              <div className="ai-usage-card" aria-label="Uso de tokens y costo">
                <div className="ai-usage-head">
                  <span>TOKENS Y COSTO</span>
                  <small className={modelQuota.isLocal ? 'is-local' : 'is-cloud'}>
                    {modelQuota.isLocal ? 'Local · Gratis' : 'Nube · USD'}
                  </small>
                </div>
                <div className="ai-usage-row">
                  <span>Disponibles</span>
                  <strong
                    title={`Ventana ${modelQuota.source === 'live' ? 'real' : 'estimada'} del modelo: ${modelQuota.contextWindow.toLocaleString()} tok · Usados en contexto: ${contextUsage.used.toLocaleString()} tok`}
                  >
                    {formatTokenCount(contextUsage.available)}{' '}
                    <span className="ai-usage-muted">
                      / {formatTokenCount(contextUsage.maxWin)}
                    </span>
                  </strong>
                </div>
                <div className="ai-usage-bar" aria-hidden="true">
                  <div
                    className={`ai-usage-bar-fill ${
                      contextUsage.pct > 90 ? 'is-high' : contextUsage.pct > 75 ? 'is-warn' : ''
                    }`}
                    style={{
                      width: `${Math.max(contextUsage.used > 0 ? 2 : 0, contextUsage.pct)}%`,
                    }}
                  />
                </div>
                <div className="ai-usage-row">
                  <span>Usados en chat</span>
                  <strong
                    title={`Entrada acumulada: ${chatUsageSummary.inputTokens.toLocaleString()} tok · Salida acumulada: ${chatUsageSummary.outputTokens.toLocaleString()} tok`}
                  >
                    {chatUsageSummary.estimatedCount > 0 && !chatUsageSummary.lastMetrics
                      ? '~'
                      : ''}
                    {formatTokenCount(chatUsageSummary.totalTokens)} tok
                  </strong>
                </div>
                <div className="ai-usage-row">
                  <span>Dinero usado</span>
                  <strong>
                    {modelQuota.isLocal ? '$0.00 (Local)' : formatUsdCost(chatUsageSummary.costUsd)}
                  </strong>
                </div>
                {typeof modelQuota.accountRemainingUsd === 'number' ? (
                  <div className="ai-usage-row">
                    <span>Saldo API</span>
                    <strong>{formatUsdCost(modelQuota.accountRemainingUsd)}</strong>
                  </div>
                ) : null}
                {busy && liveGenStats ? (
                  <div className="ai-usage-live">
                    <span className="ai-live-dot" aria-hidden="true" />
                    <span>
                      En vivo: {formatDurationSec(liveGenStats.elapsedMs)} · ~
                      {liveGenStats.estOutputTokens} tok
                    </span>
                  </div>
                ) : chatUsageSummary.lastMetrics ? (
                  <div className="ai-usage-row is-last">
                    <span>Última</span>
                    <strong>
                      {formatDurationSec(chatUsageSummary.lastMetrics.durationMs)} ·{' '}
                      {formatTokenCount(chatUsageSummary.lastMetrics.totalTokens)} tok
                    </strong>
                  </div>
                ) : null}
              </div>
            </div>
          </details>
        </div>

        <div className="ai-sidebar-section is-sessions-sec">
          <span className="ai-sidebar-label">Sesiones</span>
          <div className="ai-sessions-list">
            {sessions.length === 0 ? (
              <p className="ai-sessions-empty">Tus charlas reales se guardan aquí.</p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className={`ai-session-row ${activeSessionId === s.id ? 'is-active' : ''}`}
                >
                  <button
                    type="button"
                    className="ai-session-open"
                    onClick={() => onOpenSession(s)}
                    title={s.title}
                  >
                    {s.title}
                  </button>
                  <button
                    type="button"
                    className="ai-session-del"
                    title="Eliminar sesión"
                    aria-label="Eliminar sesión"
                    onClick={() => onDeleteSession(s.id)}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
