import React from 'react';
import { AI_PROVIDER_PRESETS } from '../../core/aiProviders';
import { soundEngine } from '../../core/audio';
import type { AiConfig, AiLanguageMode, AiSttQuality, AiThinkingLevel } from '../../types/app';
import { IconCallWaves, IconGear, IconMic, IconStop, IconThinking } from './AiIcons';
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
  onOpenConnectModal: () => void;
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
  onOpenConnectModal,
}) => (
  <div className="ai-model-wrap" ref={modelWrapRef}>
    <button
      type="button"
      className={`ai-model-pill-btn ${modelMenuOpen ? 'is-open' : ''}`}
      aria-haspopup="listbox"
      aria-expanded={modelMenuOpen}
      onClick={() => {
        soundEngine.playHover();
        onToggleModelMenu();
      }}
    >
      <span>{shortModelLabel(aiConfig.model)}</span>
      <span className="ai-caret" aria-hidden="true">
        {modelMenuOpen ? '▴' : '▾'}
      </span>
    </button>

    {modelMenuOpen ? (
      <div
        className={`ai-model-popover ${direction === 'up' ? 'is-up' : 'is-down'}`}
        role="listbox"
      >
        <div className="ai-model-pop-head">
          {AI_PROVIDER_PRESETS[aiConfig.provider].name}
          {!aiReady ? ' · Sin clave' : ''}
        </div>
        {modelChoices.map((choice) => {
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
        })}
        <div className="ai-popover-sep" />
        <div
          ref={thinkingAnchorRef}
          className="ai-submenu-anchor ai-thinking-anchor"
          onMouseEnter={onOpenThinkingSubmenu}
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
    ) : null}
  </div>
);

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
}) => (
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

                {(
                  [
                    ['kotoba', 'Oído: Kotoba v2.0 (JP + ES)'],
                    ['turbo', 'Oído: Large v3 Turbo (ES/JP)'],
                    ['medium', 'Oído: Small (ES/JP)'],
                    ['fast', 'Oído: Base (ES/JP)'],
                    ['deep', 'Oído: Medium (ES/JP)'],
                  ] as [AiSttQuality, string][]
                ).map(([q, label]) => (
                  <button
                    key={q}
                    type="button"
                    role="menuitem"
                    className="ai-popover-item"
                    onClick={() => {
                      soundEngine.playHover();
                      onSelectSttQuality(q);
                    }}
                  >
                    <span className="ai-pop-check">{aiConfig.sttQuality === q ? '✓' : ''}</span>
                    <span>{label}</span>
                  </button>
                ))}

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
