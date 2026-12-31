import React from 'react';
import { GeneratedDeckCard } from '../../components/GeneratedDeckCard';
import { formatDurationSec, formatTokenCount, formatUsdCost } from '../../core/aiProviders';
import { getAnnotatedDisplayText } from '../../core/aiTutor';
import { soundEngine } from '../../core/audio';
import type { ParsedSubtitleDeckResult } from '../../core/subtitleDeckGenerator';
import type { AiChatMessageRecord, AiLanguageMode, CustomDeck } from '../../types/app';
import {
  IconCheck,
  IconCopy,
  IconEdit,
  IconPause,
  IconPlay,
  IconSkipBack,
  IconSkipForward,
  IconStop,
  IconVolumeOn,
  IconWifi,
} from './AiIcons';
import {
  formatAudioCountdown,
  type GenProgressState,
  type LiveGenStats,
  type MappedTtsSegment,
  type ReadAloudProgressState,
  type TtsScrubHoverState,
} from './aiPracticeUtils';

const displayModelName = (raw?: string): string => {
  const clean = (raw || '').trim();
  if (!clean) return '';
  return clean.split('/').pop() || clean;
};

export interface AiMessageBubbleProps {
  message: AiChatMessageRecord;
  idx: number;
  isStreaming: boolean;
  isEditing: boolean;
  editingText: string;
  isCopied: boolean;
  languageMode: AiLanguageMode;
  parsedChatDeck: ParsedSubtitleDeckResult | null;
  liveGenStats: LiveGenStats | null;
  genProgress: GenProgressState | null;
  readAloudProgress: ReadAloudProgressState | null;
  readAloudRate: number;
  ttsScrubHover: TtsScrubHoverState | null;
  ttsDraggingRef: React.MutableRefObject<boolean>;
  renderGlossedJapanese: (annotated: string, isStreaming: boolean) => React.ReactNode;
  onEditingTextChange: (text: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (idx: number) => void;
  onStartEdit: (message: AiChatMessageRecord) => void;
  onCopyMessage: (msgId: string, text: string) => void;
  onSaveCustomDeck?: (deck: CustomDeck) => Promise<void>;
  onPracticeCustomDeck?: (deckId: string) => Promise<void>;
  onStopGeneration: () => void;
  onToggleReadAloud: (message: AiChatMessageRecord) => void;
  onCycleReadAloudRate: () => void;
  onStepReadAloudChunk: (delta: -1 | 1) => void;
  onTogglePauseReadAloud: () => void;
  onStopReadAloud: () => void;
  onMapFractionToSegment: (fraction: number) => MappedTtsSegment | null;
  onSetTtsScrubHover: (next: TtsScrubHoverState | null) => void;
  onSeekReadAloudTo: (idx: number, localFrac: number) => void;
  onOpenExternalUrl: (url: string) => void;
}

export const AiMessageBubble: React.FC<AiMessageBubbleProps> = ({
  message: m,
  idx,
  isStreaming,
  isEditing,
  editingText,
  isCopied,
  languageMode,
  parsedChatDeck,
  liveGenStats,
  genProgress,
  readAloudProgress,
  readAloudRate,
  ttsScrubHover,
  ttsDraggingRef,
  renderGlossedJapanese,
  onEditingTextChange,
  onCancelEdit,
  onSaveEdit,
  onStartEdit,
  onCopyMessage,
  onSaveCustomDeck,
  onPracticeCustomDeck,
  onStopGeneration,
  onToggleReadAloud,
  onCycleReadAloudRate,
  onStepReadAloudChunk,
  onTogglePauseReadAloud,
  onStopReadAloud,
  onMapFractionToSegment,
  onSetTtsScrubHover,
  onSeekReadAloudTo,
  onOpenExternalUrl,
}) => {
  if (m.role === 'assistant' && !m.annotatedJa && isStreaming) {
    return null;
  }

  if (m.role === 'user') {
    if (isEditing) {
      return (
        <div className="ai-msg-group is-user is-editing">
          <div className="ai-bubble is-user is-editing">
            <textarea
              className="ai-msg-edit-input"
              rows={2}
              autoFocus
              value={editingText}
              onChange={(e) => onEditingTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  onCancelEdit();
                } else if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  onSaveEdit(idx);
                }
              }}
            />
            <div className="ai-msg-edit-actions">
              <button type="button" className="ai-msg-edit-cancel" onClick={onCancelEdit}>
                Cancelar
              </button>
              <button
                type="button"
                className="ai-msg-edit-save"
                disabled={!editingText.trim()}
                onClick={() => onSaveEdit(idx)}
              >
                Guardar y enviar
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="ai-msg-group is-user">
        <article
          className="ai-bubble is-user"
          title="Doble clic para editar"
          onDoubleClick={() => onStartEdit(m)}
        >
          <p className="ai-bubble-ja">{m.annotatedJa}</p>
        </article>
        <div className={`ai-msg-action-bar is-user ${isCopied ? 'is-copied' : ''}`}>
          <button
            type="button"
            className={`ai-msg-action-btn ${isCopied ? 'is-copied' : ''}`}
            title={isCopied ? 'Copiado' : 'Copiar mensaje'}
            aria-label="Copiar mensaje"
            onClick={() => onCopyMessage(m.id, m.annotatedJa)}
          >
            {isCopied ? <IconCheck /> : <IconCopy />}
          </button>
          <button
            type="button"
            className="ai-msg-action-btn ai-msg-edit-btn"
            title="Editar mensaje"
            aria-label="Editar mensaje"
            onClick={() => onStartEdit(m)}
          >
            <IconEdit />
          </button>
        </div>
      </div>
    );
  }

  const isReadingThis = readAloudProgress?.msgId === m.id;

  return (
    <div className="ai-msg-group is-assistant">
      {parsedChatDeck ? (
        <GeneratedDeckCard
          compact
          parsed={parsedChatDeck}
          onSaveDeck={onSaveCustomDeck}
          onPracticeDeck={onPracticeCustomDeck}
        />
      ) : (
        <article className="ai-bubble is-assistant">
          <p className="ai-bubble-ja" lang="ja">
            {renderGlossedJapanese(m.annotatedJa, isStreaming)}
            {isStreaming ? <span className="ai-stream-cursor" aria-hidden="true" /> : null}
          </p>
          {languageMode === 'mixed' && m.translationEs ? (
            <p className="ai-bubble-es">{m.translationEs}</p>
          ) : null}
        </article>
      )}

      {isStreaming && liveGenStats?.msgId === m.id ? (
        <div className="ai-gen-progress-card" aria-live="polite">
          <div className="ai-progress-head">
            <span className="ai-progress-status">
              <span className="ai-live-dot" aria-hidden="true" />
              {genProgress?.msgId === m.id && genProgress.isLongForm ? (
                <span>
                  {genProgress.autoLabel ? `${genProgress.autoLabel} · ` : ''}
                  Generando parte {genProgress.chunkIndex} ·{' '}
                  {genProgress.currentWords.toLocaleString('es-ES')} /{' '}
                  {genProgress.targetWords.toLocaleString('es-ES')} palabras
                </span>
              ) : (
                <span>
                  {liveGenStats.modelId ? `${displayModelName(liveGenStats.modelId)} · ` : ''}
                  {liveGenStats.estOutputTokens > 0
                    ? `${formatDurationSec(liveGenStats.elapsedMs)} · ~${liveGenStats.estOutputTokens} tok${
                        liveGenStats.elapsedMs >= 300
                          ? ` · ${(liveGenStats.estOutputTokens / (liveGenStats.elapsedMs / 1000)).toFixed(1)} tok/s`
                          : ''
                      }`
                    : `Generando… ${formatDurationSec(liveGenStats.elapsedMs)}`}
                </span>
              )}
            </span>
            <span className="ai-progress-right">
              <strong className="ai-progress-pct">
                {genProgress?.msgId === m.id ? `${genProgress.pct}%` : '…'}
              </strong>
              <button
                type="button"
                className="ai-progress-btn is-stop"
                onClick={onStopGeneration}
                title="Detener y conservar el texto generado hasta aquí"
              >
                <IconStop />
                <span>Detener</span>
              </button>
            </span>
          </div>
          <div className="ai-progress-track" aria-hidden="true">
            <div
              className="ai-progress-fill is-gen"
              style={{
                width: `${Math.max(3, genProgress?.msgId === m.id ? genProgress.pct : 6)}%`,
              }}
            />
          </div>
        </div>
      ) : (
        <div className={`ai-msg-action-bar is-assistant ${isCopied ? 'is-copied' : ''}`}>
          <button
            type="button"
            className={`ai-msg-action-btn ${isReadingThis ? 'is-speaking' : ''}`}
            title={isReadingThis ? 'Detener lectura en voz alta' : 'Escuchar en voz alta'}
            aria-label={isReadingThis ? 'Detener lectura en voz alta' : 'Escuchar en voz alta'}
            onClick={() => onToggleReadAloud(m)}
          >
            {isReadingThis ? <IconStop /> : <IconVolumeOn />}
          </button>
          <button
            type="button"
            className={`ai-msg-action-btn ${isCopied ? 'is-copied' : ''}`}
            title={isCopied ? 'Copiado' : 'Copiar respuesta'}
            aria-label="Copiar respuesta"
            onClick={() => onCopyMessage(m.id, getAnnotatedDisplayText(m.annotatedJa, 'kanji'))}
          >
            {isCopied ? <IconCheck /> : <IconCopy />}
          </button>
          {m.metrics?.modelId ? (
            <span
              className="ai-msg-model-tag"
              title={`Modelo que respondió: ${m.metrics.modelId}`}
            >
              {displayModelName(m.metrics.modelId)}
            </span>
          ) : null}
          {m.wordCount ? (
            <span className="ai-msg-metrics">
              {m.wordCount.toLocaleString('es-ES')}
              {m.targetWordCount ? `/${m.targetWordCount.toLocaleString('es-ES')}` : ''} pal
            </span>
          ) : null}
          {m.metrics ? (
            <span
              className="ai-msg-metrics"
              title={`${m.metrics.modelId ? `Modelo: ${m.metrics.modelId} · ` : ''}Tiempo: ${formatDurationSec(m.metrics.durationMs)} · Entrada: ${m.metrics.inputTokens} tok · Salida: ${m.metrics.outputTokens} tok · Total: ${m.metrics.totalTokens} tok${
                m.metrics.durationMs > 0
                  ? ` · Velocidad: ${(m.metrics.outputTokens / (m.metrics.durationMs / 1000)).toFixed(1)} tok/s`
                  : ''
              } · Costo: ${m.metrics.isLocal ? '$0.00 (Local)' : formatUsdCost(m.metrics.costUsd)}${
                m.metrics.isEstimated ? ' (estimado)' : ' (exacto)'
              }`}
            >
              {formatDurationSec(m.metrics.durationMs)} · {m.metrics.isEstimated ? '~' : ''}
              {formatTokenCount(m.metrics.inputTokens)}→{formatTokenCount(m.metrics.outputTokens)}{' '}
              tok ({formatTokenCount(m.metrics.totalTokens)}) ·{' '}
              {m.metrics.isLocal ? '$0.00' : formatUsdCost(m.metrics.costUsd)}
            </span>
          ) : null}
        </div>
      )}

      {isReadingThis && readAloudProgress
        ? (() => {
            const displayPct =
              ttsScrubHover?.msgId === m.id && ttsDraggingRef.current
                ? ttsScrubHover.pct
                : readAloudProgress.pct;
            const computeHoverFromPointer = (ev: React.PointerEvent<HTMLDivElement>) => {
              const rect = ev.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return null;
              const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
              return onMapFractionToSegment(frac);
            };
            return (
              <div className="ai-tts-progress-card" aria-live="polite">
                {ttsScrubHover?.msgId === m.id ? (
                  <div
                    className="ai-tts-scrub-tooltip"
                    style={{ left: `clamp(16%, ${ttsScrubHover.pct}%, 84%)` }}
                  >
                    <strong>
                      {ttsScrubHover.pct}% · Tramo {ttsScrubHover.idx + 1}/
                      {ttsScrubHover.totalChunks}
                      {ttsScrubHover.remainingSec > 0
                        ? ` · Restan ${formatAudioCountdown(ttsScrubHover.remainingSec)}`
                        : ''}
                    </strong>
                    <span>{ttsScrubHover.snippet}</span>
                  </div>
                ) : null}
                <div className="ai-progress-head">
                  <span className="ai-progress-status">
                    <IconVolumeOn />
                    <span>
                      {readAloudProgress.status === 'loading'
                        ? 'Preparando audio…'
                        : readAloudProgress.status === 'waiting_ai'
                          ? 'Esperando a la IA…'
                          : readAloudProgress.status === 'paused'
                            ? 'En pausa'
                            : readAloudProgress.isLiveStream
                              ? 'En vivo'
                              : 'Escuchando'}{' '}
                      · {readAloudProgress.spokenWords.toLocaleString('es-ES')} /{' '}
                      {readAloudProgress.totalWords.toLocaleString('es-ES')} pal (
                      {readAloudProgress.chunkIdx}/{readAloudProgress.totalChunks})
                      {readAloudProgress.status !== 'waiting_ai' ? (
                        <>
                          {' '}
                          <span className="ai-tts-eta-pill">
                            {readAloudProgress.isLiveStream ? 'Cola ~' : 'Restan '}
                            {formatAudioCountdown(readAloudProgress.remainingSec)}
                          </span>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <span className="ai-progress-right">
                    <strong className="ai-progress-pct">{displayPct}%</strong>
                    <button
                      type="button"
                      className="ai-progress-btn is-speed"
                      title="Cambiar velocidad de reproducción (1.0× / 1.2× / 1.4× / 1.6× / 1.8× / 2.0× / 0.8×)"
                      onClick={() => {
                        soundEngine.playHover();
                        onCycleReadAloudRate();
                      }}
                    >
                      {readAloudRate.toFixed(1)}×
                    </button>
                    <button
                      type="button"
                      className="ai-progress-btn is-icon-only"
                      disabled={readAloudProgress.chunkIdx <= 1}
                      onClick={() => onStepReadAloudChunk(-1)}
                      title="Atrasar al tramo anterior"
                      aria-label="Atrasar al tramo anterior"
                    >
                      <IconSkipBack />
                    </button>
                    <button
                      type="button"
                      className="ai-progress-btn"
                      onClick={onTogglePauseReadAloud}
                      title={readAloudProgress.paused ? 'Reanudar lectura' : 'Pausar lectura'}
                    >
                      {readAloudProgress.paused ? <IconPlay /> : <IconPause />}
                      <span>{readAloudProgress.paused ? 'Reanudar' : 'Pausar'}</span>
                    </button>
                    <button
                      type="button"
                      className="ai-progress-btn is-icon-only"
                      disabled={readAloudProgress.chunkIdx >= readAloudProgress.totalChunks}
                      onClick={() => onStepReadAloudChunk(1)}
                      title="Adelantar al siguiente tramo"
                      aria-label="Adelantar al siguiente tramo"
                    >
                      <IconSkipForward />
                    </button>
                    <button
                      type="button"
                      className="ai-progress-btn is-stop"
                      onClick={() => {
                        soundEngine.playCancel();
                        onStopReadAloud();
                      }}
                      title="Detener lectura en voz alta"
                    >
                      <IconStop />
                      <span>Parar</span>
                    </button>
                  </span>
                </div>

                <div
                  className="ai-tts-scrubber"
                  role="slider"
                  tabIndex={0}
                  aria-label="Posición de lectura en voz alta"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={displayPct}
                  aria-valuetext={`${displayPct}% · Tramo ${readAloudProgress.chunkIdx} de ${readAloudProgress.totalChunks}`}
                  onPointerDown={(ev) => {
                    ev.preventDefault();
                    try {
                      ev.currentTarget.setPointerCapture(ev.pointerId);
                    } catch {
                      // Ignorar
                    }
                    ttsDraggingRef.current = true;
                    const mapped = computeHoverFromPointer(ev);
                    if (mapped) {
                      onSetTtsScrubHover({
                        msgId: m.id,
                        pct: mapped.pct,
                        idx: mapped.idx,
                        totalChunks: mapped.totalChunks,
                        snippet: mapped.snippet,
                        remainingSec: mapped.remainingSec,
                      });
                      onSeekReadAloudTo(mapped.idx, mapped.localFrac);
                    }
                  }}
                  onPointerMove={(ev) => {
                    const mapped = computeHoverFromPointer(ev);
                    if (!mapped) return;
                    onSetTtsScrubHover({
                      msgId: m.id,
                      pct: mapped.pct,
                      idx: mapped.idx,
                      totalChunks: mapped.totalChunks,
                      snippet: mapped.snippet,
                      remainingSec: mapped.remainingSec,
                    });
                  }}
                  onPointerUp={(ev) => {
                    if (!ttsDraggingRef.current) return;
                    ttsDraggingRef.current = false;
                    try {
                      ev.currentTarget.releasePointerCapture(ev.pointerId);
                    } catch {
                      // Ignorar
                    }
                    const mapped = computeHoverFromPointer(ev);
                    if (mapped) {
                      onSeekReadAloudTo(mapped.idx, mapped.localFrac);
                    }
                  }}
                  onPointerCancel={(ev) => {
                    ttsDraggingRef.current = false;
                    try {
                      ev.currentTarget.releasePointerCapture(ev.pointerId);
                    } catch {
                      // Ignorar
                    }
                    onSetTtsScrubHover(null);
                  }}
                  onPointerLeave={() => {
                    if (!ttsDraggingRef.current) onSetTtsScrubHover(null);
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === 'ArrowLeft') {
                      ev.preventDefault();
                      onStepReadAloudChunk(-1);
                    } else if (ev.key === 'ArrowRight') {
                      ev.preventDefault();
                      onStepReadAloudChunk(1);
                    }
                  }}
                >
                  <div className="ai-tts-scrubber-track">
                    <div
                      className="ai-tts-scrubber-fill"
                      style={{ width: `${Math.max(0, Math.min(100, displayPct))}%` }}
                    />
                    <div
                      className="ai-tts-scrubber-thumb"
                      style={{ left: `${Math.max(0, Math.min(100, displayPct))}%` }}
                    />
                  </div>
                </div>

                {readAloudProgress.currentSnippet ? (
                  <p className="ai-tts-now-snippet" title={readAloudProgress.currentSnippet}>
                    {readAloudProgress.currentSnippet}
                  </p>
                ) : null}
              </div>
            );
          })()
        : null}

      {m.researchTrace ? (
        <details className="ai-research-trace">
          <summary>
            Investigación Ultra · {m.researchTrace.rounds} ronda(s) ·{' '}
            {m.researchTrace.queries.length} búsquedas · {m.researchTrace.pagesRead} fuentes leídas
          </summary>
          <ul>
            {m.researchTrace.queries.map((q, qIdx) => (
              <li key={qIdx}>{q}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {m.webSources && m.webSources.length > 0 ? (
        <details className="ai-web-sources-details" aria-label="Fuentes consultadas en internet">
          <summary className="ai-web-sources-summary">
            <span className="ai-web-sources-caret" aria-hidden="true">
              ▸
            </span>
            <IconWifi online />
            <span>
              Fuentes web · {m.webSources.length} {m.webSources.length === 1 ? 'fuente' : 'fuentes'}
            </span>
          </summary>
          <div className="ai-web-sources">
            {m.webSources.map((src, sIdx) => (
              <button
                key={`${m.id}_src_${sIdx}`}
                type="button"
                className="ai-web-source-chip"
                title={`${src.title}${src.publishedAt ? ` · ${src.publishedAt}` : ''}\n${src.url}`}
                onClick={() => onOpenExternalUrl(src.url)}
              >
                <span className="ai-web-source-domain">{src.domain}</span>
                <span className="ai-web-source-title">{src.title}</span>
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
};
