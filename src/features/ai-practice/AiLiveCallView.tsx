import React from 'react';
import { soundEngine } from '../../core/audio';
import type { ResearchProgressEvent } from '../../core/localAiBoost';
import { formatElapsedClock } from '../../core/screenObserver';
import type { AiChatMessageRecord, AiConfig } from '../../types/app';
import {
  IconCamera,
  IconCameraOff,
  IconCaptions,
  IconCheck,
  IconClose,
  IconCopy,
  IconExpandCam,
  IconMic,
  IconMicOff,
  IconNoiseSuppress,
  IconScreenShare,
  IconScreenShareOff,
  IconSwitchCamera,
  IconWifi,
} from './AiIcons';

export interface AiLiveCallViewProps {
  messages: AiChatMessageRecord[];
  renderMessage: (m: AiChatMessageRecord, idx: number) => React.ReactNode;
  callPhase: 'idle' | 'listening' | 'speaking' | 'thinking' | 'ai_speaking';
  micLevel: number;
  busy: boolean;
  streamingMsgId: string | null;
  aiReady: boolean;
  aiConfig: AiConfig;
  researchProgress: ResearchProgressEvent | null;
  webSearchingQuery: string | null;
  liveHeardPreview: string;
  callMicLive: boolean;
  callMicMuted: boolean;
  callMicNotice: string;
  callScreenOn: boolean;
  callScreenExpanded: boolean;
  callScreenHasAudio: boolean;
  callScreenSources: { id: string; name: string }[];
  callScreenNotice: string;
  callCameraOn: boolean;
  callCameraExpanded: boolean;
  callCameraDevices: MediaDeviceInfo[];
  callCameraLabel?: string;
  callCameraNotice: string;
  callScreenSubsOn: boolean;
  callScreenAiContextOn: boolean;
  callScreenReadEsSubsOn: boolean;
  callSubOverlayOn: boolean;
  callSubHistoryRecordOn?: boolean;
  screenSubCurrent: {
    text: string;
    isFinal: boolean;
    lockedPrefix?: string;
    liveStablePrefix?: string;
    liveTail?: string;
    previousLine?: string;
    kanaHint?: string;
  } | null;
  screenSubHistory: string[];
  screenSubViewOffset: number;
  screenSubListeningLive: boolean;
  screenSubAudioActive?: boolean;
  screenSubMusicActive?: boolean;
  screenSubAiStatus?: {
    state: 'idle' | 'checking' | 'ok' | 'corrected' | 'error';
    ms?: number;
    note?: string;
  };
  screenSubRefining: boolean;
  screenSubRefined: boolean;
  screenSubCopied: boolean;
  subtitleSessionsCount: number;
  screenObsActive: boolean;
  screenObsElapsedSec: number;
  screenObsTargetSec: number | null;
  screenObsPickerOpen: boolean;
  callInputText: string;
  screenVideoRef: React.RefObject<HTMLVideoElement | null>;
  cameraVideoRef: React.RefObject<HTMLVideoElement | null>;
  callFeedRef: React.RefObject<HTMLDivElement | null>;
  callInputRef: React.RefObject<HTMLInputElement | null>;
  modelSelectorNode: React.ReactNode;
  renderGlossedJapanese: (annotated: string, isStreaming: boolean) => React.ReactNode;
  renderSubtitleJapanese?: (
    text: string,
    isLive: boolean,
    kanaHint?: string,
    lockedPrefix?: string,
    liveTail?: string,
    liveStablePrefix?: string,
  ) => React.ReactNode;
  onFeedScroll: (el: HTMLDivElement) => void;
  onFeedWheelUp: () => void;
  onBargeIn: () => void;
  onDemoOral: () => void;
  onCycleScreenSource: () => void;
  onToggleScreenExpanded: () => void;
  onStopScreenShare: () => void;
  onToggleScreenSubtitles: () => void;
  onOpenSubtitleHistory: () => void;
  onFinishScreenObservation: () => void;
  onCancelScreenObservation: () => void;
  onToggleScreenObsPicker: () => void;
  onStartScreenObservation: (targetSec: number | null, goal: string) => void;
  onCycleCamera: () => void;
  onToggleCameraExpanded: () => void;
  onStopCamera: () => void;
  onToggleReadEsSubs: () => void;
  onToggleAiContextSubs: () => void;
  onToggleSubOverlay: () => void;
  onToggleSubHistoryRecord?: () => void;
  onStepSubBack: () => void;
  onStepSubForward: () => void;
  onCopySubtitle: (text: string) => void;
  onAskSubtitle: (text: string) => void;
  onCallInputChange: (val: string) => void;
  onSendCallText: (e: React.FormEvent) => void;
  onToggleNoiseSuppression: () => void;
  onToggleScreenShare: () => void;
  onToggleCamera: () => void;
  onToggleMicMute: () => void;
  onHangUp: () => void;
}

export const AiLiveCallView: React.FC<AiLiveCallViewProps> = ({
  messages,
  renderMessage,
  callPhase,
  micLevel,
  busy,
  streamingMsgId,
  aiReady,
  aiConfig,
  researchProgress,
  webSearchingQuery,
  liveHeardPreview,
  callMicLive,
  callMicMuted,
  callMicNotice,
  callScreenOn,
  callScreenExpanded,
  callScreenHasAudio,
  callScreenSources,
  callScreenNotice,
  callCameraOn,
  callCameraExpanded,
  callCameraDevices,
  callCameraLabel = '',
  callCameraNotice,
  callScreenSubsOn,
  callScreenAiContextOn,
  callScreenReadEsSubsOn,
  callSubOverlayOn,
  callSubHistoryRecordOn = true,
  screenSubCurrent,
  screenSubHistory,
  screenSubViewOffset,
  screenSubListeningLive,
  screenSubAudioActive = false,
  screenSubMusicActive = false,
  screenSubAiStatus,
  screenSubRefining,
  screenSubRefined,
  screenSubCopied,
  subtitleSessionsCount,
  screenObsActive,
  screenObsElapsedSec,
  screenObsTargetSec,
  screenObsPickerOpen,
  callInputText,
  screenVideoRef,
  cameraVideoRef,
  callFeedRef,
  callInputRef,
  modelSelectorNode,
  renderGlossedJapanese,
  renderSubtitleJapanese,
  onFeedScroll,
  onFeedWheelUp,
  onBargeIn,
  onDemoOral,
  onCycleScreenSource,
  onToggleScreenExpanded,
  onStopScreenShare,
  onToggleScreenSubtitles,
  onOpenSubtitleHistory,
  onFinishScreenObservation,
  onCancelScreenObservation,
  onToggleScreenObsPicker,
  onStartScreenObservation,
  onCycleCamera,
  onToggleCameraExpanded,
  onStopCamera,
  onToggleReadEsSubs,
  onToggleAiContextSubs,
  onToggleSubOverlay,
  onToggleSubHistoryRecord,
  onStepSubBack,
  onStepSubForward,
  onCopySubtitle,
  onAskSubtitle,
  onCallInputChange,
  onSendCallText,
  onToggleNoiseSuppression,
  onToggleScreenShare,
  onToggleCamera,
  onToggleMicMute,
  onHangUp,
}) => {
  const hasCallThread =
    messages.length > 0 || (callPhase === 'speaking' && Boolean(liveHeardPreview));
  const callStatusText = screenObsActive
    ? `Observando tu pantalla (${formatElapsedClock(screenObsElapsedSec)}${
        screenObsTargetSec ? ` / ${formatElapsedClock(screenObsTargetSec)}` : ''
      }) · di «para» cuando termines`
    : callPhase === 'idle'
      ? !callMicLive
        ? 'Llamada lista · escribe abajo o pulsa el micrófono para hablar'
        : callMicMuted
          ? 'Micrófono silenciado · pulsa para activar o escribe abajo'
          : 'En espera…'
      : callPhase === 'listening'
        ? 'En espera · habla en español o japonés cuando quieras (ignoro el ruido)'
        : callPhase === 'speaking'
          ? 'Te escucho…'
          : callPhase === 'thinking'
            ? researchProgress?.stageLabel
              ? researchProgress.stageLabel
              : aiConfig.webSearchEnabled && webSearchingQuery
                ? webSearchingQuery
                : 'Preparando respuesta…'
            : 'Tutor hablando (pulsa Interrumpir para cortar)';
  const orbTransform = `scale(${callPhase === 'speaking' ? 1.05 + micLevel * 0.07 : 1})`;
  const hasAnyMedia = callScreenOn || callCameraOn;
  const displayedSubText =
    screenSubViewOffset > 0
      ? (screenSubHistory[screenSubHistory.length - 1 - screenSubViewOffset] ?? '')
      : (screenSubCurrent?.text ?? '');
  const copyableSubText =
    displayedSubText || (screenSubViewOffset === 0 ? (screenSubCurrent?.previousLine ?? '') : '');
  const canStepSubBack =
    screenSubHistory.length > 1 && screenSubViewOffset < screenSubHistory.length - 1;
  const canStepSubForward = screenSubViewOffset > 0;
  const subAudioState: 'running' | 'audio' | 'idle' =
    screenSubListeningLive && screenSubViewOffset === 0
      ? 'running'
      : screenSubAudioActive && screenSubViewOffset === 0
        ? 'audio'
        : 'idle';
  const subAudioLampTitle =
    subAudioState === 'running'
      ? 'Corriendo · transcribiendo voz JP'
      : subAudioState === 'audio'
        ? 'Tomando audio del video'
        : 'Sin audio del video';

  const screenPreviewNode = callScreenOn ? (
    <div
      className={`ai-call-screen-card ${hasCallThread ? 'is-side-cam' : 'is-hero-screen'} ${callScreenExpanded ? 'is-expanded' : ''} ${busy || callPhase === 'thinking' ? 'is-analyzing' : ''}`}
    >
      <video ref={screenVideoRef} className="ai-call-screen-video" autoPlay playsInline muted />
      <span className="ai-call-camera-badge" aria-live="polite">
        <span className="ai-live-dot" aria-hidden="true" />
        {busy || callPhase === 'thinking' ? 'IA mirando pantalla…' : 'Pantalla · IA te ve'}
      </span>
      <div className="ai-call-camera-actions">
        {callScreenSources.length > 1 ? (
          <button
            type="button"
            className="ai-cam-mini-btn"
            title="Cambiar pantalla"
            aria-label="Cambiar pantalla"
            onClick={onCycleScreenSource}
          >
            <IconSwitchCamera />
          </button>
        ) : null}
        <button
          type="button"
          className="ai-cam-mini-btn"
          title={callScreenExpanded ? 'Reducir vista de pantalla' : 'Ampliar vista de pantalla'}
          aria-label={
            callScreenExpanded ? 'Reducir vista de pantalla' : 'Ampliar vista de pantalla'
          }
          onClick={() => {
            soundEngine.playHover();
            onToggleScreenExpanded();
          }}
        >
          <IconExpandCam />
        </button>
        <button
          type="button"
          className="ai-cam-mini-btn is-close"
          title="Dejar de compartir pantalla"
          aria-label="Dejar de compartir pantalla"
          onClick={() => {
            soundEngine.playHover();
            onStopScreenShare();
          }}
        >
          <IconClose />
        </button>
      </div>
      <div className="ai-screen-subs-bar">
        <button
          type="button"
          className={`ai-screen-subs-toggle ${callScreenSubsOn ? 'is-on' : ''} ${!callScreenHasAudio ? 'is-no-audio' : ''}`}
          aria-pressed={callScreenSubsOn}
          title={
            !callScreenHasAudio
              ? 'Esta pantalla se compartió sin audio del sistema'
              : callScreenSubsOn
                ? 'Desactivar subtítulos japoneses en vivo'
                : 'Activar subtítulos japoneses del audio del video'
          }
          onClick={onToggleScreenSubtitles}
        >
          <IconCaptions />
          {callScreenSubsOn && callScreenHasAudio ? (
            <span
              className={`ai-sub-audio-lamp is-compact is-${subAudioState}`}
              data-audio-state={subAudioState}
              title={subAudioLampTitle}
              aria-hidden="true"
            />
          ) : null}
          <span>
            {!callScreenHasAudio
              ? 'Sin audio'
              : callScreenSubsOn
                ? 'Subtítulos JP · Activos'
                : 'Subtítulos JP'}
          </span>
        </button>

        <button
          type="button"
          className="ai-screen-subs-toggle"
          title="Abrir historial guardado de subtítulos japoneses y crear mazos con IA"
          onClick={() => {
            soundEngine.playHover();
            onOpenSubtitleHistory();
          }}
        >
          <span>Historial{subtitleSessionsCount > 0 ? ` (${subtitleSessionsCount})` : ''}</span>
        </button>

        {screenObsActive ? (
          <div className="ai-screen-obs-pill" role="status" aria-live="polite">
            <span className="ai-live-dot" aria-hidden="true" />
            <span>
              {formatElapsedClock(screenObsElapsedSec)}
              {screenObsTargetSec ? ` / ${formatElapsedClock(screenObsTargetSec)}` : ''}
            </span>
            <button
              type="button"
              className="ai-screen-obs-action"
              title="Detener observación y analizar todo ahora"
              onClick={() => {
                soundEngine.playConfirm();
                onFinishScreenObservation();
              }}
            >
              Analizar
            </button>
            <button
              type="button"
              className="ai-screen-obs-cancel"
              title="Cancelar observación"
              aria-label="Cancelar observación"
              onClick={() => {
                soundEngine.playHover();
                onCancelScreenObservation();
              }}
            >
              ×
            </button>
          </div>
        ) : (
          <div className="ai-screen-obs-wrap">
            <button
              type="button"
              className={`ai-screen-subs-toggle ai-screen-obs-btn ${screenObsPickerOpen ? 'is-on' : ''}`}
              title="Observar pantalla durante un tiempo o hasta que digas «para» y analizarla completa"
              onClick={() => {
                soundEngine.playHover();
                onToggleScreenObsPicker();
              }}
            >
              <span>Observar</span>
            </button>
            {screenObsPickerOpen ? (
              <div
                className="ai-screen-obs-presets"
                role="menu"
                aria-label="Duración de observación"
              >
                {(
                  [
                    [null, 'Ver juntos'],
                    [30, '30s'],
                    [60, '1m'],
                    [120, '2m'],
                    [300, '5m'],
                    [600, '10m'],
                  ] as Array<[number | null, string]>
                ).map(([sec, label]) => (
                  <button
                    key={label}
                    type="button"
                    className="ai-screen-obs-preset-btn"
                    onClick={() => {
                      soundEngine.playConfirm();
                      onStartScreenObservation(
                        sec,
                        sec
                          ? `Analiza lo que hice en mi pantalla durante ${label}, qué hice bien y qué puedo mejorar.`
                          : 'Observa lo que hago en pantalla y dime paso a paso cómo me salió.',
                      );
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  ) : null;

  const cameraPreviewNode = callCameraOn ? (
    <div
      className={`ai-call-camera-card ${hasCallThread ? 'is-side-cam' : 'is-hero-cam'} ${callCameraExpanded ? 'is-expanded' : ''} ${busy || callPhase === 'thinking' ? 'is-analyzing' : ''}`}
    >
      <video ref={cameraVideoRef} className="ai-call-camera-video" autoPlay playsInline muted />
      <span
        className="ai-call-camera-badge"
        aria-live="polite"
        title={callCameraLabel ? `Cámara activa: ${callCameraLabel}` : undefined}
      >
        <span className="ai-live-dot" aria-hidden="true" />
        {busy || callPhase === 'thinking' ? 'IA mirando…' : 'Cámara · IA te ve'}
      </span>
      <div className="ai-call-camera-actions">
        {callCameraDevices.length > 1 ? (
          <button
            type="button"
            className="ai-cam-mini-btn"
            title={callCameraLabel ? `Cambiar cámara · actual: ${callCameraLabel}` : 'Cambiar cámara'}
            aria-label="Cambiar cámara"
            onClick={onCycleCamera}
          >
            <IconSwitchCamera />
          </button>
        ) : null}
        <button
          type="button"
          className="ai-cam-mini-btn"
          title={callCameraExpanded ? 'Reducir vista de cámara' : 'Ampliar vista de cámara'}
          aria-label={callCameraExpanded ? 'Reducir vista de cámara' : 'Ampliar vista de cámara'}
          onClick={() => {
            soundEngine.playHover();
            onToggleCameraExpanded();
          }}
        >
          <IconExpandCam />
        </button>
        <button
          type="button"
          className="ai-cam-mini-btn is-close"
          title="Apagar cámara"
          aria-label="Apagar cámara"
          onClick={() => {
            soundEngine.playHover();
            onStopCamera();
          }}
        >
          <IconClose />
        </button>
      </div>
    </div>
  ) : null;

  const subtitleBarNode =
    callScreenOn && callScreenSubsOn ? (
      <div className="ai-call-subtitle-bar" role="region" aria-label="Subtítulos japoneses en vivo">
        <div className="ai-call-subtitle-head">
          <span className="ai-call-subtitle-status">
            <span
              className={`ai-sub-audio-lamp is-${subAudioState}`}
              data-audio-state={subAudioState}
              title={subAudioLampTitle}
              aria-hidden="true"
            />
            {screenSubListeningLive && screenSubViewOffset === 0 ? (
              'Corriendo · transcribiendo JP…'
            ) : screenSubMusicActive && screenSubViewOffset === 0 && !displayedSubText ? (
              'Música detectada…'
            ) : screenSubAudioActive && screenSubViewOffset === 0 && !displayedSubText ? (
              'Tomando audio del video…'
            ) : screenSubRefining && screenSubViewOffset === 0 ? (
              'Refinando con vista…'
            ) : copyableSubText ? (
              screenSubViewOffset > 0
                ? `Subtítulo anterior (${screenSubHistory.length - screenSubViewOffset}/${screenSubHistory.length})`
                : !displayedSubText && screenSubCurrent?.previousLine && screenSubRefined
                  ? 'Verificado con IA · esperando siguiente frase'
                  : screenSubRefined
                    ? 'Subtítulo fijado · IA + vista'
                    : screenSubAudioActive
                      ? 'Subtítulo fijado · tomando audio'
                      : 'Subtítulo fijado · sin audio'
            ) : (
              'Sin audio del video'
            )}
            {screenSubMusicActive && screenSubViewOffset === 0 ? (
              <span
                className="ai-sub-music-badge"
                data-music-active="true"
                title="Música detectada"
                aria-label="Música detectada"
              >
                ♪
              </span>
            ) : null}
          </span>
          <div className="ai-call-subtitle-tools">
            <button
              type="button"
              className={`ai-sub-overlay-btn ${callScreenReadEsSubsOn && callScreenAiContextOn && aiReady ? 'is-on' : ''}`}
              aria-pressed={callScreenReadEsSubsOn && callScreenAiContextOn && aiReady}
              disabled={!aiReady || !callScreenAiContextOn}
              title={
                !aiReady
                  ? 'Conecta una IA para leer subtítulos en español del video'
                  : !callScreenAiContextOn
                    ? 'Activa «Contexto IA» primero'
                    : callScreenReadEsSubsOn
                      ? 'La IA lee los subtítulos en español del anime/video (si existen en pantalla) para acertar mejor lo que dice en japonés'
                      : 'Activar lectura de subtítulos en español en pantalla para afinar el japonés'
              }
              onClick={() => {
                soundEngine.playHover();
                onToggleReadEsSubs();
              }}
            >
              Subs ES
            </button>
            <button
              type="button"
              className={`ai-sub-overlay-btn ${callScreenAiContextOn && aiReady ? 'is-on' : ''}`}
              aria-pressed={callScreenAiContextOn && aiReady}
              disabled={!aiReady}
              title={
                !aiReady
                  ? 'Conecta una IA para analizar la pantalla y mejorar la precisión de lo que escucha'
                  : screenSubAiStatus?.state === 'error'
                    ? `Contexto IA con error: ${screenSubAiStatus.note || 'sin respuesta'}`
                    : callScreenAiContextOn
                      ? 'La IA verifica y corrige rápidamente cada frase (clic para desactivar)'
                      : 'Activar verificación rápida con IA para subtítulos más precisos'
              }
              onClick={() => {
                soundEngine.playHover();
                onToggleAiContextSubs();
              }}
            >
              {callScreenAiContextOn && aiReady && screenSubAiStatus?.state === 'checking'
                ? 'Contexto IA · …'
                : callScreenAiContextOn && aiReady && screenSubAiStatus?.state === 'ok'
                  ? `Contexto IA · ✓${screenSubAiStatus.ms != null ? ` ${screenSubAiStatus.ms}ms` : ''}`
                  : callScreenAiContextOn && aiReady && screenSubAiStatus?.state === 'corrected'
                    ? `Contexto IA · ✦${screenSubAiStatus.ms != null ? ` ${screenSubAiStatus.ms}ms` : ''}`
                    : callScreenAiContextOn && aiReady && screenSubAiStatus?.state === 'error'
                      ? 'Contexto IA · ⚠'
                      : 'Contexto IA'}
            </button>
            {onToggleSubHistoryRecord ? (
              <button
                type="button"
                className={`ai-sub-overlay-btn ${callSubHistoryRecordOn ? 'is-on' : ''}`}
                aria-pressed={callSubHistoryRecordOn}
                title={
                  callSubHistoryRecordOn
                    ? 'Guardando subtítulos en el historial (clic para desactivar)'
                    : 'Guardado de historial desactivado (clic para activar)'
                }
                onClick={() => {
                  soundEngine.playHover();
                  onToggleSubHistoryRecord();
                }}
              >
                {callSubHistoryRecordOn ? 'Historial ON' : 'Historial OFF'}
              </button>
            ) : null}
            {typeof window !== 'undefined' && window.sumikotoAPI?.setSubtitleOverlayVisible ? (
              <button
                type="button"
                className={`ai-sub-overlay-btn ${callSubOverlayOn ? 'is-on' : ''}`}
                aria-pressed={callSubOverlayOn}
                title={
                  callSubOverlayOn
                    ? 'Ocultar subtítulos flotantes sobre el video'
                    : 'Mostrar subtítulos flotantes sobre el video (en segundo plano)'
                }
                onClick={() => {
                  soundEngine.playHover();
                  onToggleSubOverlay();
                }}
              >
                Sobre video
              </button>
            ) : null}
            {screenSubHistory.length > 1 ? (
              <>
                <button
                  type="button"
                  className="ai-sub-nav-btn"
                  disabled={!canStepSubBack}
                  title="Subtítulo anterior"
                  aria-label="Subtítulo anterior"
                  onClick={onStepSubBack}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="ai-sub-nav-btn"
                  disabled={!canStepSubForward}
                  title="Subtítulo siguiente"
                  aria-label="Subtítulo siguiente"
                  onClick={onStepSubForward}
                >
                  ›
                </button>
              </>
            ) : null}
            {copyableSubText ? (
              <>
                <button
                  type="button"
                  className="ai-sub-nav-btn"
                  title="Copiar subtítulo"
                  aria-label="Copiar subtítulo"
                  onClick={() => onCopySubtitle(copyableSubText)}
                >
                  {screenSubCopied ? <IconCheck /> : <IconCopy />}
                </button>
                <button
                  type="button"
                  className="ai-sub-ask-btn"
                  title="Preguntar a la IA por este subtítulo"
                  onClick={() => {
                    soundEngine.playHover();
                    onAskSubtitle(copyableSubText);
                  }}
                >
                  Preguntar
                </button>
              </>
            ) : null}
          </div>
        </div>
        {screenSubViewOffset === 0 && screenSubCurrent?.previousLine ? (
          <p
            key={screenSubCurrent.previousLine}
            className="ai-call-subtitle-prev"
            lang="ja"
          >
            {renderGlossedJapanese(screenSubCurrent.previousLine, false)}
          </p>
        ) : null}
        {displayedSubText ? (
          <p className="ai-call-subtitle-text" lang="ja">
            {renderSubtitleJapanese
              ? renderSubtitleJapanese(
                  displayedSubText,
                  screenSubViewOffset === 0 && Boolean(screenSubCurrent && !screenSubCurrent.isFinal),
                  screenSubViewOffset === 0 ? screenSubCurrent?.kanaHint : undefined,
                  screenSubViewOffset === 0 ? screenSubCurrent?.lockedPrefix : undefined,
                  screenSubViewOffset === 0 ? screenSubCurrent?.liveTail : undefined,
                  screenSubViewOffset === 0 ? screenSubCurrent?.liveStablePrefix : undefined,
                )
              : renderGlossedJapanese(displayedSubText, false)}
          </p>
        ) : screenSubViewOffset === 0 && screenSubCurrent?.previousLine ? (
          <p className="ai-call-subtitle-placeholder">Esperando siguiente oración…</p>
        ) : (
          <p className="ai-call-subtitle-placeholder">
            Reproduce un video en japonés: los subtítulos también se superponen sobre el video en
            segundo plano y quedan fijos al pausar para ver furigana y significado.
          </p>
        )}
      </div>
    ) : null;

  return (
    <main className={`ai-call-stage is-studio-call ${hasCallThread ? 'has-thread' : ''}`}>
      {hasCallThread ? (
        <div className={`ai-call-main-row ${hasAnyMedia ? 'has-camera' : ''}`}>
          <div className="ai-call-thread-col">
            <div className="ai-call-header">
              <div
                className={`ai-enso-orb is-compact is-${callPhase}`}
                style={{ transform: orbTransform }}
              >
                <span lang="ja">声</span>
              </div>
              <div className="ai-call-header-meta">
                <p className="ai-call-status">{callStatusText}</p>
                {callMicNotice ? <p className="ai-call-mic-notice">{callMicNotice}</p> : null}
                {callScreenNotice ? <p className="ai-call-mic-notice">{callScreenNotice}</p> : null}
                {callCameraNotice ? <p className="ai-call-mic-notice">{callCameraNotice}</p> : null}
              </div>
              {callPhase === 'ai_speaking' || !aiReady ? (
                <div className="ai-call-header-actions">
                  {callPhase === 'ai_speaking' ? (
                    <button type="button" className="ai-btn-secondary" onClick={onBargeIn}>
                      Interrumpir
                    </button>
                  ) : null}
                  {!aiReady ? (
                    <button type="button" className="ai-btn-secondary" onClick={onDemoOral}>
                      Probar demo oral
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div
              className="ai-chat-feed is-studio-feed is-call-feed"
              ref={callFeedRef}
              onScroll={(e) => onFeedScroll(e.currentTarget)}
              onWheel={(e) => {
                if (e.deltaY < 0) onFeedWheelUp();
              }}
            >
              {messages.map((m, idx) => renderMessage(m, idx))}

              {callPhase === 'speaking' && liveHeardPreview ? (
                <article className="ai-bubble is-user is-live-voice" aria-live="polite">
                  <span className="ai-live-voice-tag">
                    <span className="ai-live-dot" aria-hidden="true" />
                    Hablando en vivo…
                  </span>
                  <p className="ai-bubble-ja">{liveHeardPreview}</p>
                </article>
              ) : null}

              {busy &&
              (!streamingMsgId ||
                !messages.some((m) => m.id === streamingMsgId && m.annotatedJa)) ? (
                researchProgress?.stageLabel ? (
                  <div
                    className={`ai-thinking-pill ${
                      aiConfig.webSearchEnabled && researchProgress.queries.length > 0
                        ? 'is-web'
                        : ''
                    }`}
                  >
                    {aiConfig.webSearchEnabled && researchProgress.queries.length > 0 ? (
                      <IconWifi online />
                    ) : (
                      <span className="ai-live-dot" aria-hidden="true" />
                    )}
                    <span>{researchProgress.stageLabel}</span>
                  </div>
                ) : aiConfig.webSearchEnabled && webSearchingQuery ? (
                  <div className="ai-thinking-pill is-web">
                    <IconWifi online />
                    <span>{webSearchingQuery}</span>
                  </div>
                ) : (
                  <div className="ai-thinking-pill">Preparando respuesta…</div>
                )
              ) : null}
            </div>
          </div>
          {hasAnyMedia ? (
            <div className="ai-call-media-col">
              {screenPreviewNode}
              {cameraPreviewNode}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="ai-call-body">
          {hasAnyMedia ? (
            <div className="ai-call-hero-media">
              {screenPreviewNode}
              {cameraPreviewNode}
            </div>
          ) : null}
          <div className="ai-call-visual">
            <div
              className={`ai-enso-orb ${hasAnyMedia ? 'is-compact' : ''} is-${callPhase}`}
              style={{ transform: orbTransform }}
            >
              <span lang="ja">声</span>
            </div>
            <p className="ai-call-status">{callStatusText}</p>
          </div>

          {callPhase === 'ai_speaking' || !aiReady ? (
            <div className="ai-call-aux-actions">
              {callPhase === 'ai_speaking' ? (
                <button type="button" className="ai-btn-secondary" onClick={onBargeIn}>
                  Interrumpir
                </button>
              ) : null}

              {!aiReady ? (
                <button type="button" className="ai-btn-secondary" onClick={onDemoOral}>
                  Probar demo oral
                </button>
              ) : null}
            </div>
          ) : null}

          {callMicNotice ? <p className="ai-call-mic-notice">{callMicNotice}</p> : null}
          {callScreenNotice ? <p className="ai-call-mic-notice">{callScreenNotice}</p> : null}
          {callCameraNotice ? <p className="ai-call-mic-notice">{callCameraNotice}</p> : null}

          <p className="ai-call-hint">
            Habla en español o japonés (o escribe abajo): solo se aceptan palabras reales y se
            ignora el ruido o el audio del PC. Comparte tu <strong>pantalla</strong> (con subtítulos
            JP para videos) o tu <strong>cámara</strong> si quieres que la IA te vea.
          </p>
        </div>
      )}

      <div className="ai-call-bottom-dock">
        {subtitleBarNode}
        <form className="ai-call-composer" onSubmit={onSendCallText}>
          <input
            ref={callInputRef}
            type="text"
            className="ai-call-input"
            placeholder={
              aiConfig.languageMode === 'jp_only'
                ? '話したくない時はここに日本語で入力…'
                : '¿No quieres hablar? Escribe aquí y te responderé por voz…'
            }
            value={callInputText}
            onChange={(e) => onCallInputChange(e.target.value)}
          />
          {modelSelectorNode}
          <button
            type="submit"
            className="ai-pill-send-btn ai-call-send-btn"
            disabled={(busy && callPhase !== 'ai_speaking') || !callInputText.trim()}
            title="Enviar en la llamada"
            aria-label="Enviar mensaje en la llamada"
          >
            →
          </button>
        </form>

        <div className="ai-call-controls is-bottom">
          <button
            type="button"
            className={`ai-call-icon-btn is-ns-btn ${aiConfig.noiseSuppression ? 'is-ns-on' : ''}`}
            title={
              aiConfig.noiseSuppression
                ? 'Supresión de ruido activa (clic para desactivar)'
                : 'Supresión de ruido desactivada (clic para activar)'
            }
            aria-label={
              aiConfig.noiseSuppression
                ? 'Supresión de ruido activa'
                : 'Supresión de ruido desactivada'
            }
            aria-pressed={aiConfig.noiseSuppression}
            onClick={onToggleNoiseSuppression}
          >
            <IconNoiseSuppress />
          </button>

          <button
            type="button"
            className={`ai-call-icon-btn is-screen-btn ${callScreenOn ? 'is-screen-on' : ''}`}
            title={
              callScreenOn
                ? 'Dejar de compartir pantalla'
                : 'Compartir pantalla completa (con subtítulos JP)'
            }
            aria-label={
              callScreenOn ? 'Dejar de compartir pantalla' : 'Compartir pantalla completa'
            }
            aria-pressed={callScreenOn}
            onClick={onToggleScreenShare}
          >
            {callScreenOn ? <IconScreenShare /> : <IconScreenShareOff />}
          </button>

          <button
            type="button"
            className={`ai-call-icon-btn is-cam-btn ${callCameraOn ? 'is-cam-on' : ''}`}
            title={callCameraOn ? 'Apagar cámara' : 'Compartir cámara con la IA'}
            aria-label={callCameraOn ? 'Apagar cámara' : 'Compartir cámara con la IA'}
            aria-pressed={callCameraOn}
            onClick={onToggleCamera}
          >
            {callCameraOn ? <IconCamera /> : <IconCameraOff />}
          </button>

          <button
            type="button"
            className={`ai-call-icon-btn ${!callMicLive || callMicMuted ? 'is-muted' : ''}`}
            title={!callMicLive || callMicMuted ? 'Activar micrófono' : 'Silenciar micrófono'}
            aria-label={!callMicLive || callMicMuted ? 'Activar micrófono' : 'Silenciar micrófono'}
            aria-pressed={!callMicLive || callMicMuted}
            onClick={onToggleMicMute}
          >
            {!callMicLive || callMicMuted ? <IconMicOff /> : <IconMic />}
          </button>

          <button
            type="button"
            className="ai-call-icon-btn is-hangup"
            title="Colgar llamada"
            aria-label="Colgar llamada"
            onClick={onHangUp}
          >
            <IconClose />
          </button>
        </div>
      </div>
    </main>
  );
};
