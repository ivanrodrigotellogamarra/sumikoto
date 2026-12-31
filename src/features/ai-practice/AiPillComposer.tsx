import React from 'react';
import {
  AI_PROVIDER_PRESETS,
  STT_MODEL_FAMILIES,
  getActiveSttTier,
  getSttFamilyForQuality,
  resolveQualityForFamilyChange,
} from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import type { AiConfig, AiLanguageMode, AiSttQuality, AiThinkingLevel } from '../../types/app';
import {
  IconAutoRoute,
  IconCallWaves,
  IconGear,
  IconMic,
  IconStop,
  IconThinking,
} from './AiIcons';
import { THINKING_LEVEL_LABELS, THINKING_LEVEL_OPTIONS, shortModelLabel } from './aiPracticeUtils';

export interface AiModelChoice {
  id: string;
  label: string;
  desc: string;
}

export interface AiModelSelectorProps {
  direction: 'up' | 'down';
  aiConfig: AiConfig;
  aiReady: boolean;
  modelChoices: AiModelChoice[];
  modelMenuOpen: boolean;
  thinkingSubmenuOpen: boolean;
  thinkingFlipLeft: boolean;
  modelWrapRef: React.RefObject<HTMLDivElement | null>;
  thinkingAnchorRef: React.RefObject<HTMLDivElement | null>;
  onToggleModelMenu: () => void;
  onSelectModel: (modelId: string) => void;
  onOpenThinkingSubmenu: () => void;
  onCloseThinkingSubmenu: () => void;
  onToggleThinkingSubmenu: () => void;
  onSelectThinkingLevel: (level: AiThinkingLevel) => void;
  onToggleAutoRoute: () => void;
  onOpenConnectModal: () => void;
  displayModelId?: string;
}

export const AiModelSelector: React.FC<AiModelSelectorProps> = ({
  direction,
  aiConfig,
  aiReady,
  modelChoices,
  modelMenuOpen,
  thinkingSubmenuOpen,
  thinkingFlipLeft,
  modelWrapRef,
  thinkingAnchorRef,
  onToggleModelMenu,
  onSelectModel,
  onOpenThinkingSubmenu,
  onCloseThinkingSubmenu,
  onToggleThinkingSubmenu,
  onSelectThinkingLevel,
  onToggleAutoRoute,
  onOpenConnectModal,
  displayModelId,
}) => {
  const [modelQuery, setModelQuery] = React.useState('');
  const [popoverLayout, setPopoverLayout] = React.useState<{
    direction: 'up' | 'down';
    maxHeight: number | null;
  }>({ direction, maxHeight: null });
  const hoverOpenedAtRef = React.useRef(0);

  React.useEffect(() => {
    if (!modelMenuOpen) {
      setModelQuery('');
      setPopoverLayout({ direction, maxHeight: null });
    }
  }, [modelMenuOpen, direction]);

  React.useLayoutEffect(() => {
    if (!modelMenuOpen) return;
    const measure = () => {
      const wrapEl = modelWrapRef.current;
      if (!wrapEl) {
        setPopoverLayout({ direction, maxHeight: null });
        return;
      }
      const wrapRect = wrapEl.getBoundingClientRect();
      const containerEl = wrapEl.closest('.ai-main-stage, .viewport-shell');
      const boundsRect = containerEl ? containerEl.getBoundingClientRect() : null;
      const boundsTop = boundsRect && boundsRect.height > 0 ? boundsRect.top : 0;
      const boundsBottom =
        boundsRect && boundsRect.height > 0 ? boundsRect.bottom : window.innerHeight;
      const boundsHeight = boundsBottom - boundsTop;

      if (boundsHeight <= 0 || wrapRect.height <= 0) {
        setPopoverLayout({ direction, maxHeight: null });
        return;
      }

      const spaceBelow = Math.max(0, boundsBottom - wrapRect.bottom - 14);
      const spaceAbove = Math.max(0, wrapRect.top - boundsTop - 14);
      let effectiveDirection: 'up' | 'down' = direction;
      if (direction === 'down' && spaceBelow < 320 && spaceAbove > spaceBelow) {
        effectiveDirection = 'up';
      } else if (direction === 'up' && spaceAbove < 320 && spaceBelow > spaceAbove) {
        effectiveDirection = 'down';
      }
      const avail = effectiveDirection === 'down' ? spaceBelow : spaceAbove;
      const maxHeight = avail > 0 ? Math.max(200, Math.floor(avail)) : null;
      setPopoverLayout({ direction: effectiveDirection, maxHeight });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [modelMenuOpen, direction, modelWrapRef]);

  const filteredChoices = React.useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (!q) return modelChoices;
    return modelChoices.filter(
      (choice) =>
        choice.id.toLowerCase().includes(q) ||
        choice.label.toLowerCase().includes(q) ||
        choice.desc.toLowerCase().includes(q),
    );
  }, [modelChoices, modelQuery]);

  const pillModelId = displayModelId || aiConfig.model;

  return (
    <div className="ai-model-wrap" ref={modelWrapRef}>
      <button
        type="button"
        className={`ai-model-pill-btn ${modelMenuOpen ? 'is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={modelMenuOpen}
        title={
          aiConfig.autoRouteEnabled && pillModelId !== aiConfig.model
            ? `Auto usando: ${pillModelId} (preferido: ${aiConfig.model})`
            : pillModelId
        }
        onClick={() => {
          soundEngine.playHover();
          onToggleModelMenu();
        }}
      >
        <span>
          {aiConfig.autoRouteEnabled ? 'Auto · ' : ''}
          {shortModelLabel(pillModelId)}
        </span>
        <span className="ai-caret" aria-hidden="true">
          {modelMenuOpen ? '▴' : '▾'}
        </span>
      </button>

      {modelMenuOpen ? (
        <div
          className={`ai-model-popover ${popoverLayout.direction === 'up' ? 'is-up' : 'is-down'}`}
          style={
            popoverLayout.maxHeight !== null
              ? { maxHeight: `${popoverLayout.maxHeight}px` }
              : undefined
          }
        >
          <div className="ai-model-pop-head">
            <span>
              {AI_PROVIDER_PRESETS[aiConfig.provider].name}
              {!aiReady ? ' · Sin clave' : ''}
            </span>
            {modelChoices.length > 1 ? <span>{modelChoices.length}</span> : null}
          </div>
          {modelChoices.length > 6 ? (
            <div className="ai-model-search-wrap">
              <input
                type="search"
                className="ai-model-search-input"
                placeholder="Filtrar modelo…"
                aria-label="Filtrar modelo"
                value={modelQuery}
                onChange={(e) => setModelQuery(e.target.value)}
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          ) : null}
          <div className="ai-model-list-scroll" role="listbox" aria-label="Modelos disponibles">
            {filteredChoices.length === 0 ? (
              <div className="ai-model-empty">Sin modelos para «{modelQuery}».</div>
            ) : (
              filteredChoices.map((choice) => {
                const isSelected = choice.id === aiConfig.model;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`ai-model-option ${isSelected ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      onSelectModel(choice.id);
                    }}
                  >
                    <span className="ai-model-opt-check">{isSelected ? '✓' : ''}</span>
                    <span className="ai-model-opt-text">
                      <strong>{choice.label}</strong>
                      <small>{choice.desc}</small>
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <div className="ai-model-pop-footer">
            <div className="ai-popover-sep" />
            <div
              ref={thinkingAnchorRef}
              className="ai-submenu-anchor ai-thinking-anchor"
              onMouseEnter={() => {
                if (!thinkingSubmenuOpen) {
                  hoverOpenedAtRef.current = Date.now();
                }
                onOpenThinkingSubmenu();
              }}
              onMouseLeave={onCloseThinkingSubmenu}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={thinkingSubmenuOpen}
                className={`ai-popover-item is-has-sub ai-thinking-trigger ${thinkingSubmenuOpen ? 'is-sub-open' : ''}`}
                onClick={() => {
                  soundEngine.playHover();
                  if (thinkingSubmenuOpen && Date.now() - hoverOpenedAtRef.current < 400) {
                    return;
                  }
                  onToggleThinkingSubmenu();
                }}
              >
                <span className="ai-pop-ico" aria-hidden="true">
                  <IconThinking />
                </span>
                <span>Nivel de pensamiento</span>
                <span className="ai-thinking-current-tag">
                  {THINKING_LEVEL_LABELS[aiConfig.thinkingLevel]}
                </span>
                <span className="ai-sub-chevron" aria-hidden="true">
                  ▸
                </span>
              </button>

              {thinkingSubmenuOpen ? (
                <div
                  className={`ai-model-submenu ${thinkingFlipLeft ? 'is-flip-left' : ''}`}
                  role="menu"
                  aria-label="Nivel de pensamiento de la IA"
                >
                  {THINKING_LEVEL_OPTIONS.map((opt) => {
                    const isSelected = aiConfig.thinkingLevel === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isSelected}
                        className={`ai-model-option ai-thinking-option ${isSelected ? 'is-active' : ''}`}
                        onClick={() => {
                          soundEngine.playHover();
                          onSelectThinkingLevel(opt.id);
                        }}
                      >
                        <span className="ai-model-opt-check">{isSelected ? '✓' : ''}</span>
                        <span className="ai-model-opt-text">
                          <strong>{opt.label}</strong>
                          <small>{opt.desc}</small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={Boolean(aiConfig.autoRouteEnabled)}
              className={`ai-popover-item ai-auto-toggle-item ${aiConfig.autoRouteEnabled ? 'is-on' : ''}`}
              title="Activar o desactivar selección automática de modelo según cada petición"
              onClick={() => {
                soundEngine.playHover();
                onToggleAutoRoute();
              }}
            >
              <span className="ai-pop-ico" aria-hidden="true">
                <IconAutoRoute />
              </span>
              <span>IA en Automático</span>
              <span
                className={`ai-thinking-current-tag ai-auto-state-tag ${aiConfig.autoRouteEnabled ? 'is-on' : ''}`}
              >
                {aiConfig.autoRouteEnabled ? 'Activo' : 'Apagado'}
              </span>
            </button>
            <button type="button" className="ai-popover-item" onClick={onOpenConnectModal}>
              <span className="ai-pop-ico" aria-hidden="true">
                <IconGear />
              </span>
              <span>Conectar IA y voz</span>
              <span className="ai-sub-chevron" aria-hidden="true">
                ▸
              </span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export interface AiPillComposerProps {
  isDocked: boolean;
  inputText: string;
  busy: boolean;
  aiReady: boolean;
  aiConfig: AiConfig;
  chatRecording: boolean;
  chatTranscribing: boolean;
  plusMenuOpen: boolean;
  plusSubmenuOpen: boolean;
  hasSubtitleLines: boolean;
  plusWrapRef: React.RefObject<HTMLDivElement | null>;
  chatInputRef: React.RefObject<HTMLInputElement | null>;
  modelSelectorNode: React.ReactNode;
  onInputChange: (val: string) => void;
  onSubmit: () => void;
  onTogglePlusMenu: () => void;
  onSetPlusSubmenuOpen: (next: boolean | ((v: boolean) => boolean)) => void;
  onQuickPrompt: (text: string) => void;
  onCreateDeckFromSubtitles: () => void;
  onDemoPreview: () => void;
  onOpenConnectModal: () => void;
  onSelectLanguageMode: (mode: AiLanguageMode) => void;
  onSelectSttQuality: (quality: AiSttQuality) => void;
  onToggleWebSearch: () => void;
  onToggleAutoTeachUnknown: () => void;
  onToggleChatMic: () => void;
  onOpenLiveCall: () => void;
}

export const AiPillComposer: React.FC<AiPillComposerProps> = ({
  isDocked,
  inputText,
  busy,
  aiConfig,
  chatRecording,
  chatTranscribing,
  plusMenuOpen,
  plusSubmenuOpen,
  plusWrapRef,
  chatInputRef,
  modelSelectorNode,
  onInputChange,
  onSubmit,
  onTogglePlusMenu,
  onSetPlusSubmenuOpen,
  onQuickPrompt,
  onCreateDeckFromSubtitles,
  onDemoPreview,
  onOpenConnectModal,
  onSelectLanguageMode,
  onSelectSttQuality,
  onToggleWebSearch,
  onToggleAutoTeachUnknown,
  onToggleChatMic,
  onOpenLiveCall,
}) => {
  const activeSttFamily = getSttFamilyForQuality(aiConfig.sttQuality);
  const activeSttTier = getActiveSttTier(aiConfig.sttQuality);

  return (
  <form
    className={`ai-pill-composer ${isDocked ? 'is-docked' : 'is-hero'} ${chatRecording || chatTranscribing ? 'is-dictating' : ''}`}
    onSubmit={(e) => {
      e.preventDefault();
      if (!inputText.trim() || busy || chatTranscribing) return;
      onSubmit();
    }}
  >
    {/* Botón redondo [+] / [×] con popover Sumi-e y submenú lateral */}
    <div className="ai-plus-wrap" ref={plusWrapRef}>
      <button
        type="button"
        className={`ai-pill-circle-btn ${plusMenuOpen ? 'is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={plusMenuOpen}
        title={plusMenuOpen ? 'Cerrar acciones' : 'Acciones rápidas y opciones'}
        onClick={() => {
          soundEngine.playHover();
          onTogglePlusMenu();
        }}
      >
        {plusMenuOpen ? '×' : '+'}
      </button>

      {plusMenuOpen ? (
        <div className={`ai-plus-popover ${isDocked ? 'is-up' : 'is-down'}`} role="menu">
          <button
            type="button"
            role="menuitem"
            className="ai-popover-item"
            onClick={() =>
              onQuickPrompt(
                'Enséñame en japonés las próximas 5 palabras nuevas de mi mazo con ejemplos simples.',
              )
            }
          >
            <span className="ai-pop-ico" aria-hidden="true">
              冊
            </span>
            <span>Enseñar 5 palabras nuevas</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="ai-popover-item"
            onClick={() =>
              onQuickPrompt('Repasemos mis palabras difíciles y en proceso en una minicharla.')
            }
          >
            <span className="ai-pop-ico" aria-hidden="true">
              火
            </span>
            <span>Repasar difíciles</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="ai-popover-item"
            onClick={onCreateDeckFromSubtitles}
          >
            <span className="ai-pop-ico" aria-hidden="true">
              録
            </span>
            <span>Crear mazo desde subtítulos</span>
          </button>

          <div className="ai-popover-sep" />

          <button type="button" role="menuitem" className="ai-popover-item" onClick={onDemoPreview}>
            <span className="ai-pop-ico" aria-hidden="true">
              試
            </span>
            <span>Vista previa demostrativa</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="ai-popover-item"
            onClick={onOpenConnectModal}
          >
            <span className="ai-pop-ico" aria-hidden="true">
              <IconGear />
            </span>
            <span>Conectar IA y voz</span>
          </button>

          <div
            className="ai-submenu-anchor"
            onMouseEnter={() => onSetPlusSubmenuOpen(true)}
            onMouseLeave={() => onSetPlusSubmenuOpen(false)}
          >
            <button
              type="button"
              role="menuitem"
              className={`ai-popover-item is-has-sub ${plusSubmenuOpen ? 'is-sub-open' : ''}`}
              onClick={() => onSetPlusSubmenuOpen((v) => !v)}
            >
              <span className="ai-pop-ico" aria-hidden="true">
                ⋯
              </span>
              <span>Más opciones</span>
              <span className="ai-sub-chevron" aria-hidden="true">
                ▸
              </span>
            </button>

            {plusSubmenuOpen ? (
              <div className="ai-plus-submenu" role="menu">
                {(
                  [
                    ['jp_only', 'Full Japonés'],
                    ['mixed', 'Combinado (JP + ES)'],
                    ['es_only', 'Full Español'],
                  ] as [AiLanguageMode, string][]
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    role="menuitem"
                    className="ai-popover-item"
                    onClick={() => {
                      soundEngine.playHover();
                      onSelectLanguageMode(mode);
                    }}
                  >
                    <span className="ai-pop-check">
                      {aiConfig.languageMode === mode ? '✓' : ''}
                    </span>
                    <span>{label}</span>
                  </button>
                ))}

                <div className="ai-popover-sep" />

                {STT_MODEL_FAMILIES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="menuitem"
                    className="ai-popover-item"
                    onClick={() => {
                      soundEngine.playHover();
                      onSelectSttQuality(
                        resolveQualityForFamilyChange(f.id, aiConfig.sttQuality),
                      );
                    }}
                  >
                    <span className="ai-pop-check">
                      {activeSttFamily.id === f.id ? '✓' : ''}
                    </span>
                    <span>{f.sidebarLabel}</span>
                  </button>
                ))}
                {activeSttFamily.tiers.length > 0 ? (
                  <div className="ai-popover-stt-tier-wrap">
                    <span className="ai-popover-stt-tier-label">
                      Nivel · {activeSttFamily.label}
                    </span>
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
                            onSelectSttQuality(tier.quality);
                          }}
                        >
                          {tier.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="ai-popover-sep" />

                <button
                  type="button"
                  role="menuitem"
                  className="ai-popover-item"
                  onClick={onToggleWebSearch}
                >
                  <span className="ai-pop-check">{aiConfig.webSearchEnabled ? '✓' : ''}</span>
                  <span>
                    {aiConfig.webSearchEnabled
                      ? 'Online (internet activo)'
                      : 'Offline (sin internet)'}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ai-popover-item"
                  onClick={() => {
                    soundEngine.playHover();
                    onToggleAutoTeachUnknown();
                  }}
                >
                  <span className="ai-pop-check">{aiConfig.autoTeachUnknown ? '✓' : ''}</span>
                  <span>Auto-enseñar nuevas</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>

    {/* Campo principal de escritura */}
    <input
      ref={chatInputRef}
      type="text"
      className="ai-pill-input"
      placeholder={
        chatRecording
          ? 'Te escucho… habla en español o japonés'
          : chatTranscribing
            ? 'Transcribiendo…'
            : aiConfig.languageMode === 'jp_only'
              ? '日本語で話してみよう…'
              : aiConfig.languageMode === 'es_only'
                ? 'Escribe en español o pregunta sobre tu mazo…'
                : 'Escribe en japonés o español…'
      }
      value={inputText}
      onChange={(e) => onInputChange(e.target.value)}
    />

    {/* Selector de modelo tipo píldora [Modelo ▾] */}
    {modelSelectorNode}

    {/* Botones redondos: primero Micrófono (dictado al campo), luego Llamada en vivo */}
    <div className="ai-pill-voice-actions">
      <button
        type="button"
        className={`ai-pill-circle-btn is-mic ${chatRecording ? 'is-recording' : ''}`}
        title={chatRecording ? 'Detener dictado' : 'Dictar por micrófono'}
        aria-label={chatRecording ? 'Detener dictado' : 'Dictar por micrófono'}
        aria-pressed={chatRecording}
        onClick={onToggleChatMic}
      >
        {chatRecording ? <IconStop /> : <IconMic />}
      </button>

      <button
        type="button"
        className="ai-pill-circle-btn is-call-btn"
        title="Iniciar llamada en vivo"
        aria-label="Iniciar llamada en vivo"
        onClick={onOpenLiveCall}
      >
        <IconCallWaves />
      </button>
    </div>

    {inputText.trim() ? (
      <button
        type="submit"
        className="ai-pill-send-btn"
        disabled={busy || chatTranscribing}
        title="Enviar mensaje"
      >
        →
      </button>
    ) : null}
  </form>
  );
};
