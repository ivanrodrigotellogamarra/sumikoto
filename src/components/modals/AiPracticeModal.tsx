import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_PROVIDER_PRESETS,
  GEMINI_TTS_VOICES,
  OPENAI_TTS_VOICES,
  callAiTutorModel,
  callAiTutorModelStream,
  computeAiTurnCostUsd,
  configureLocalStt,
  detectProviderFromApiKey,
  discoverLocalProviders,
  estimateJapaneseMixTokens,
  extractScreenContextKeywords,
  fetchLiveModelQuota,
  fetchProviderModels,
  formatDurationSec,
  formatTokenCount,
  probeLocalAiHealth,
  formatUsdCost,
  formatWebSearchContextBlock,
  getCatalogModelQuota,
  isAiConfigReady,
  loadCachedDynamicGlosses,
  lookupJapaneseWordsBatch,
  lookupSingleJapaneseWordWithAi,
  pushSttStreamChunk,
  refineJapaneseSubtitleWithVision,
  resetSttStream,
  saveCachedDynamicGlosses,
  synthesizeAiSpeech,
  testAiConnection,
  transcribeSpokenAudio,
  updateLocalSttScreenContext,
  warmLocalAiPrefix,
  warmupLocalStt,
  type AiChatTurn,
  type AiUsageReport,
  type LocalAiDiscovery,
} from '../../core/aiProviders';
import {
  annotatedToPlainKanji,
  buildDeckLearningContext,
  buildDemoTutorReply,
  buildOnDemandProgressContext,
  buildTutorSystemPrompt,
  extractStreamingPreview,
  getAnnotatedDisplayText,
  parseAiTutorReply,
  sanitizeStreamingAnnotatedJa,
  scanDeckWordsInText,
} from '../../core/aiTutor';
import {
  runSmartWebResearch,
  type ResearchProgressEvent,
} from '../../core/localAiBoost';
import {
  buildObservationStoryboards,
  detectObservationStartIntent,
  detectObservationStopIntent,
  formatElapsedClock,
  thinCapturedMoments,
  type CapturedScreenMoment,
} from '../../core/screenObserver';
import { soundEngine, splitBilingualSegments, splitLongChunk, type TtsLang } from '../../core/audio';
import { SumiSelect } from '../SumiSelect';
import {
  buildLongFormContinuationTurn,
  buildLongFormInitialTurn,
  buildLongFormSystemPrompt,
  buildRescueCloseTurn,
  computeLongFormWordBounds,
  countBilingualWords,
  evaluateAutoResponseLength,
  findCleanSentenceCutoff,
  formatWordTargetBadge,
  isAbruptEnding,
  planNextLongFormChunk,
  sanitizeLongStreamingText,
  stitchLongChunk,
} from '../../core/longResponse';
import {
  buildWordGlossDictionary,
  collectUnresolvedJapaneseWords,
  segmentAnnotatedJapanese,
  type DynamicWordGloss,
  type GlossedTextSegment,
} from '../../core/japaneseWordGloss';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_SEAL,
  VISUAL_THEME_META,
  loadAiConfig,
  loadAiSessions,
  loadGrammarProgress,
  loadSubtitleHistory,
  saveAiConfig,
  saveAiSessions,
  saveSubtitleHistory,
} from '../../core/storage';
import {
  buildSubtitleDeckPrompt,
  collectKnownVocabularyKeys,
  detectSubtitleDeckChatIntent,
  parseGeneratedDeckFromAiText,
  type ParsedSubtitleDeckResult,
} from '../../core/subtitleDeckGenerator';
import { GeneratedDeckCard } from '../GeneratedDeckCard';
import { SubtitleHistoryModal } from './SubtitleHistoryModal';
import { GRAMMAR_POINTS } from '../../data/grammarGuide';
import type {
  AiChatMessageRecord,
  AiChatSession,
  AiConfig,
  AiLanguageMode,
  AiModelQuotaInfo,
  AiProviderId,
  AiResearchTrace,
  AiSttQuality,
  AiThinkingLevel,
  AiTurnMetrics,
  AiVoiceProvider,
  AiWebSource,
  AppOptions,
  CustomDeck,
  PracticeCard,
  Profile,
  SubtitleHistorySession,
  VisualTheme,
} from '../../types/app';
import { HankoSeal } from '../HankoSeal';

interface AiPracticeModalProps {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  onChangeDeckId: (deckId: string) => void;
  onUpdateOptions?: (next: AppOptions) => void;
  onDiscoverCards: (wordIds: string[]) => Promise<void>;
  onPracticeWordIds: (wordIds: string[]) => void;
  onSaveCustomDeck?: (deck: CustomDeck) => Promise<void>;
  onPracticeCustomDeck?: (deckId: string) => Promise<void>;
  onClose: () => void;
}

type AiSubTab = 'chat' | 'call';

function joinDictatedText(base: string, chunk: string): string {
  const b = base.trim();
  const c = chunk.trim();
  if (!b) return c;
  if (!c) return b;
  return /[。！？、]$/.test(b) ? `${b}${c}` : `${b} ${c}`;
}

function shortModelLabel(modelId: string): string {
  const clean = modelId.trim();
  if (!clean) return 'Modelo';
  const parts = clean.split('/');
  const leaf = parts[parts.length - 1];
  return leaf.length > 20 ? `${leaf.slice(0, 19)}…` : leaf;
}

function computeCanvasLuma16(
  canvas: HTMLCanvasElement,
  scratchRef: React.MutableRefObject<HTMLCanvasElement | null>,
): Uint8Array | null {
  try {
    let sc = scratchRef.current;
    if (!sc) {
      sc = document.createElement('canvas');
      sc.width = 16;
      sc.height = 16;
      scratchRef.current = sc;
    }
    const sctx = sc.getContext('2d', { willReadFrequently: true });
    if (!sctx) return null;
    sctx.drawImage(canvas, 0, 0, 16, 16);
    const data = sctx.getImageData(0, 0, 16, 16).data;
    const out = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) {
      const o = i * 4;
      out[i] = Math.round(data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114);
    }
    return out;
  } catch {
    return null;
  }
}

function hasLumaChanged(
  prev: Uint8Array | null,
  next: Uint8Array | null,
  threshold = 11,
): boolean {
  if (!next) return false;
  if (!prev || prev.length !== next.length) return true;
  let totalDiff = 0;
  for (let i = 0; i < next.length; i += 1) {
    totalDiff += Math.abs(next[i] - prev[i]);
  }
  return totalDiff / next.length >= threshold;
}

async function captureLiveTrackFrame(
  stream: MediaStream | null,
  video: HTMLVideoElement | null,
  canvasRef: React.MutableRefObject<HTMLCanvasElement | null>,
  maxSide: number,
  options?: {
    quality?: number;
    lumaScratchRef?: React.MutableRefObject<HTMLCanvasElement | null>;
  },
): Promise<{ base64: string; mimeType: string; luma?: Uint8Array | null } | null> {
  const quality = options?.quality ?? 0.78;
  const drawToJpeg = (
    src: CanvasImageSource,
    srcW: number,
    srcH: number,
  ): { base64: string; mimeType: string; luma?: Uint8Array | null } | null => {
    if (!srcW || !srcH) return null;
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Dibujar siempre sin espejo para que la IA lea texto y kanji en orientación correcta
    ctx.drawImage(src, 0, 0, w, h);
    const luma = options?.lumaScratchRef
      ? computeCanvasLuma16(canvas, options.lumaScratchRef)
      : undefined;
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    return { base64: dataUrl.slice(commaIdx + 1), mimeType: 'image/jpeg', luma };
  };

  // Intenta extraer el fotograma vivo directo del MediaStreamTrack (funciona incluso en segundo plano/oculta)
  const track = stream?.getVideoTracks?.()[0];
  const ImageCaptureCtor = (
    window as unknown as {
      ImageCapture?: new (t: MediaStreamTrack) => { grabFrame: () => Promise<ImageBitmap> };
    }
  ).ImageCapture;
  if (track && track.readyState === 'live' && typeof ImageCaptureCtor === 'function') {
    try {
      const cap = new ImageCaptureCtor(track);
      const bitmap = await Promise.race([
        cap.grabFrame(),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('grabFrame_timeout')), 1200),
        ),
      ]);
      try {
        return drawToJpeg(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback al elemento <video> si ImageCapture falla o no está soportado
    }
  }

  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    return null;
  }
  return drawToJpeg(video, video.videoWidth, video.videoHeight);
}

const IconCallWaves: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
    <path d="M5 10v4" />
    <path d="M9.5 6.5v11" />
    <path d="M14.5 9v6" />
    <path d="M19 7v10" />
  </svg>
);

const IconMic: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <path d="M12 18v3" />
  </svg>
);

const IconMicOff: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="3" y1="3" x2="21" y2="21" />
    <path d="M9 9v2a3 3 0 0 0 5.12 2.12" />
    <path d="M15 9.34V6a3 3 0 0 0-5.94-.6" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 11.12 4.58" />
    <path d="M12 18v3" />
  </svg>
);

const IconStop: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="2.5" />
  </svg>
);

const IconRefresh: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <polyline points="21 3 21 9 15 9" />
  </svg>
);

const IconClose: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

const IconEdit: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
  </svg>
);

const IconCopy: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="11" height="12" rx="2.2" />
    <path d="M5 15V6a2.2 2.2 0 0 1 2.2-2.2H15" />
  </svg>
);

const IconCheck: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const IconVolumeOn: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
);

const IconVolumeOff: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <line x1="22" y1="9" x2="16" y2="15" />
    <line x1="16" y1="9" x2="22" y2="15" />
  </svg>
);

const IconGear: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="1" y1="14" x2="7" y2="14" />
    <line x1="9" y1="8" x2="15" y2="8" />
    <line x1="17" y1="16" x2="23" y2="16" />
  </svg>
);

const IconWifi: React.FC<{ online?: boolean }> = ({ online = true }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <g opacity={online ? 1 : 0.48}>
      <path d="M2.2 8.8a14.2 14.2 0 0 1 19.6 0" />
      <path d="M5.4 12.2a9.5 9.5 0 0 1 13.2 0" />
      <path d="M8.8 15.6a4.8 4.8 0 0 1 6.4 0" />
      <circle cx="12" cy="19.2" r="1.45" fill="currentColor" stroke="none" />
    </g>
    {!online ? <line x1="3" y1="3" x2="21" y2="21" strokeWidth="2.1" /> : null}
  </svg>
);

const IconPause: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
    <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
  </svg>
);

const IconPlay: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 4.5v15a1 1 0 0 0 1.52.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5Z" />
  </svg>
);

const IconSkipBack: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="4" y="5" width="2.8" height="14" rx="1" />
    <path d="M19.2 5.4v13.2a.9.9 0 0 1-1.4.74l-9.6-6.6a.9.9 0 0 1 0-1.48l9.6-6.6a.9.9 0 0 1 1.4.74Z" />
  </svg>
);

const IconSkipForward: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="17.2" y="5" width="2.8" height="14" rx="1" />
    <path d="M4.8 5.4v13.2a.9.9 0 0 0 1.4.74l9.6-6.6a.9.9 0 0 0 0-1.48l-9.6-6.6a.9.9 0 0 0-1.4.74Z" />
  </svg>
);

const IconThinking: React.FC = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3a6 6 0 0 0-3.8 10.65c.65.54 1.05 1.32 1.15 2.16L9.5 17h5l.15-1.19c.1-.84.5-1.62 1.15-2.16A6 6 0 0 0 12 3Z" />
    <path d="M9.5 20h5" />
    <path d="M10.5 22h3" />
  </svg>
);

const THINKING_LEVEL_OPTIONS: { id: AiThinkingLevel; label: string; desc: string }[] = [
  { id: 'low', label: 'Bajo', desc: 'Rápido y eficiente' },
  { id: 'medium', label: 'Medio', desc: 'Profundidad equilibrada' },
  { id: 'high', label: 'Alto', desc: 'Muy minucioso' },
  { id: 'ultra', label: 'Ultra', desc: 'Análisis profundo + investigación web (2 rondas)' },
];

const THINKING_LEVEL_LABELS: Record<AiThinkingLevel, string> = {
  low: 'Bajo',
  medium: 'Medio',
  high: 'Alto',
  ultra: 'Ultra',
};

const TTS_SPEED_OPTIONS = [1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 0.8] as const;

function sanitizeTextForSpeech(raw: string): string {
  return String(raw || '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, ' ')
    .replace(/^\s*[*•-]\s+/gm, '')
    .replace(/\*+|_{2,}|`+/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function formatAudioCountdown(totalSec: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(totalSec) ? totalSec : 0));
  if (s >= 3600) {
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    return `${hh}h ${String(mm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`;
  }
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${mm}:${String(ss).padStart(2, '0')}`;
}

interface ReadAloudSessionState {
  msgId: string;
  segments: { text: string; lang: TtsLang }[];
  weights: number[];
  prefixChars: number[];
  totalChars: number;
  totalWords: number;
  currentIdx: number;
  measuredSecAt1x: (number | null)[];
  calSecEs: number;
  calCharsEs: number;
  calSecJa: number;
  calCharsJa: number;
  lastSegFrac: number;
  isLiveStream: boolean;
}

function getEstimatedChunkSecAt1x(sess: ReadAloudSessionState, idx: number): number {
  const measured = sess.measuredSecAt1x[idx];
  if (typeof measured === 'number' && measured > 0.1) return measured;
  const seg = sess.segments[idx];
  if (!seg) return 0;
  const chars = Math.max(1, seg.text.length);
  if (seg.lang === 'ja') {
    const baseSecPerChar = 1 / 6.2;
    const secPerChar =
      sess.calCharsJa > 0
        ? baseSecPerChar * 0.25 + (sess.calSecJa / sess.calCharsJa) * 0.75
        : baseSecPerChar;
    return Math.max(0.4, chars * secPerChar);
  }
  const baseSecPerChar = 1 / 15.2;
  const secPerChar =
    sess.calCharsEs > 0
      ? baseSecPerChar * 0.25 + (sess.calSecEs / sess.calCharsEs) * 0.75
      : baseSecPerChar;
  return Math.max(0.35, chars * secPerChar);
}

function recordSessionChunkDuration(
  sess: ReadAloudSessionState,
  idx: number,
  durationSec: number | undefined,
): void {
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0.15) {
    return;
  }
  if (sess.measuredSecAt1x[idx] !== null) return;
  const seg = sess.segments[idx];
  if (!seg) return;
  sess.measuredSecAt1x[idx] = durationSec;
  const chars = Math.max(1, seg.text.length);
  if (seg.lang === 'ja') {
    sess.calSecJa += durationSec;
    sess.calCharsJa += chars;
  } else {
    sess.calSecEs += durationSec;
    sess.calCharsEs += chars;
  }
}

function estimateSessionRemainingSec(
  sess: ReadAloudSessionState,
  idx: number,
  segFrac: number,
  rate: number,
): number {
  if (sess.segments.length === 0) return 0;
  const safeIdx = Math.max(0, Math.min(sess.segments.length - 1, idx));
  const clampedFrac = Math.max(0, Math.min(1, segFrac));
  let remAt1x = getEstimatedChunkSecAt1x(sess, safeIdx) * (1 - clampedFrac);
  for (let k = safeIdx + 1; k < sess.segments.length; k += 1) {
    remAt1x += getEstimatedChunkSecAt1x(sess, k);
  }
  return Math.max(0, remAt1x / Math.max(0.5, Math.min(2.0, rate || 1.0)));
}

const IconNoiseSuppress: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
    <path d="M3 12h2" />
    <path d="M8 7v10" />
    <path d="M12 4v16" />
    <path d="M16 7v10" />
    <path d="M19 12h2" />
  </svg>
);

const IconCamera: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="6" width="13.5" height="12" rx="2.4" />
    <path d="m16 10 5.5-3v10L16 14Z" />
  </svg>
);

const IconCameraOff: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="2.5" y1="2.5" x2="21.5" y2="21.5" />
    <path d="M10.5 6H13.6a2.4 2.4 0 0 1 2.4 2.4v2.1" />
    <path d="M16 10l5.5-3v10l-3.1-1.7" />
    <path d="M16 15.6A2.4 2.4 0 0 1 13.6 18H4.9A2.4 2.4 0 0 1 2.5 15.6V8.4A2.4 2.4 0 0 1 4.9 6h1.2" />
  </svg>
);

const IconSwitchCamera: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 7h-5l1.8-1.8" />
    <path d="M4 17h5l-1.8 1.8" />
    <path d="M4 12a8 8 0 0 1 13.6-5.7" />
    <path d="M20 12a8 8 0 0 1-13.6 5.7" />
  </svg>
);

const IconExpandCam: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const IconScreenShare: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="4" width="19" height="13" rx="2.2" />
    <path d="M8.5 20h7" />
    <path d="M12 17v3" />
    <path d="m9.5 10.5 2.5-2.5 2.5 2.5" />
    <path d="M12 8v5.5" />
  </svg>
);

const IconScreenShareOff: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="2.5" y1="2.5" x2="21.5" y2="21.5" />
    <path d="M9 4h10.3A2.2 2.2 0 0 1 21.5 6.2v8.6a2.2 2.2 0 0 1-.8 1.7" />
    <path d="M17.5 17H4.7A2.2 2.2 0 0 1 2.5 14.8V6.2c0-.6.2-1.1.6-1.5" />
    <path d="M8.5 20h7" />
    <path d="M12 17v3" />
  </svg>
);

const IconCaptions: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
    <path d="M10.2 10.3a2 2 0 1 0 0 3.4" />
    <path d="M17.2 10.3a2 2 0 1 0 0 3.4" />
  </svg>
);

const IconEye: React.FC<{ off?: boolean }> = ({ off }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {off ? (
      <>
        <path d="M3 3l18 18" />
        <path d="M10.58 10.58a2 2 0 0 0 2.83 2.83" />
        <path d="M9.88 4.24A10.9 10.9 0 0 1 12 4c5 0 9.27 3.11 11 8-0.61 1.72-1.57 3.24-2.78 4.44" />
        <path d="M6.61 6.61C4.62 8 3.09 9.85 2 12c1.73 4.89 6 8 10 8 1.54 0 3.03-.31 4.39-.88" />
      </>
    ) : (
      <>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )}
  </svg>
);

type SetupTrack = 'gemini' | 'local' | 'other';

function trackFromProvider(provider: AiProviderId): SetupTrack {
  if (provider === 'gemini') return 'gemini';
  if (provider === 'ollama' || provider === 'lmstudio') return 'local';
  return 'other';
}

function extractPortFromUrl(url: string, fallback: string): string {
  try {
    const parsed = new URL(url.trim());
    return parsed.port || fallback;
  } catch {
    return fallback;
  }
}

function buildLocalBaseUrl(provider: 'ollama' | 'lmstudio', port: string): string {
  const cleanPort = port.replace(/\D/g, '') || (provider === 'lmstudio' ? '1234' : '11434');
  return provider === 'lmstudio'
    ? `http://127.0.0.1:${cleanPort}/v1`
    : `http://127.0.0.1:${cleanPort}`;
}

function openExternalLink(url: string): void {
  if (window.sumikotoAPI?.openExternal) {
    void window.sumikotoAPI.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

function buildProcessedMicStream(
  rawStream: MediaStream,
  enableNoiseSuppression: boolean,
): {
  audioCtx: AudioContext;
  outputNode: AudioNode;
  analyser: AnalyserNode;
  recordStream: MediaStream;
} {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const src = ctx.createMediaStreamSource(rawStream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;

  if (!enableNoiseSuppression) {
    src.connect(analyser);
    return { audioCtx: ctx, outputNode: src, analyser, recordStream: rawStream };
  }

  // Solo pasa-altos suave (85 Hz) para eliminar ruido de ventilador/vibración grave
  // SIN DynamicsCompressor ni lowpass agresivo (el compresor amplificaba el ruido de fondo).
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 85;
  highpass.Q.value = 0.707;

  src.connect(highpass);
  highpass.connect(analyser);

  let recordStream = rawStream;
  if (typeof ctx.createMediaStreamDestination === 'function') {
    const dest = ctx.createMediaStreamDestination();
    highpass.connect(dest);
    recordStream = dest.stream;
  }
  return { audioCtx: ctx, outputNode: highpass, analyser, recordStream };
}

function downsampleFloat32ToInt16(
  input: Float32Array,
  inRate: number,
  outRate = 16000,
): Int16Array {
  if (inRate === outRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inRate / outRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
      count += 1;
    }
    const sample = count > 0 ? sum / count : input[Math.min(start, input.length - 1)] || 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function int16ToBase64(samples: Int16Array): string {
  return uint8ToBase64(
    new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength),
  );
}

const VIRTUAL_LOOPBACK_MIC_RE =
  /(stereo\s*mix|mezcla\s*est[eé]reo|what\s*u\s*hear|loopback|monitor\s*of|cable\s*output|voicemeeter|virtual\s*audio|wave\s*out|blackhole|soundflower|vb-audio|wave\s*link|steelseries\s*sonar|sonar\s*-|broadcast\s*stream|desktop\s*audio|system\s*audio|aux\s*output|mix\s*bus|elgato.*stream|virtual\s*cable|scream)/i;

const VIDEO_ECHO_NORM_KEEP_RE = /[^a-záéíóúüñ0-9\u3040-\u309f\u4e00-\u9faf]+/g;

function normalizeVideoEchoText(text: string): string {
  if (!text) return '';
  let out = '';
  const low = text.toLowerCase().trim();
  for (let i = 0; i < low.length; i += 1) {
    const code = low.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += low[i];
    }
  }
  return out.replace(VIDEO_ECHO_NORM_KEEP_RE, '');
}

function isTextOverlapVideoEcho(
  micText: string,
  recentEntries: Array<{ text: string; at: number }>,
  maxAgeMs = 10000,
): boolean {
  const nm = normalizeVideoEchoText(micText);
  if (nm.length < 2 || recentEntries.length === 0) return false;
  const now = Date.now();
  const activeNorms: string[] = [];
  const checkOverlap = (ns: string) => {
    if (ns.length < 2) return false;
    if (nm.includes(ns) && ns.length >= 3) return true;
    if (ns.includes(nm)) return true;
    if (nm.length < 3 || ns.length < 3) return false;
    const bm = new Set<string>();
    const bs = new Set<string>();
    for (let i = 0; i < nm.length - 1; i += 1) bm.add(nm.slice(i, i + 2));
    for (let i = 0; i < ns.length - 1; i += 1) bs.add(ns.slice(i, i + 2));
    if (bm.size === 0) return false;
    let inter = 0;
    bm.forEach((bg) => {
      if (bs.has(bg)) inter += 1;
    });
    return inter / bm.size >= 0.45;
  };
  for (let i = recentEntries.length - 1; i >= 0; i -= 1) {
    const entry = recentEntries[i];
    if (now - entry.at > maxAgeMs) continue;
    const ns = normalizeVideoEchoText(entry.text);
    if (ns.length < 2) continue;
    activeNorms.unshift(ns);
    if (checkOverlap(ns)) return true;
  }
  if (activeNorms.length >= 2) {
    const joined = activeNorms[activeNorms.length - 2] + activeNorms[activeNorms.length - 1];
    if (checkOverlap(joined)) return true;
  }
  return false;
}

async function pickPhysicalMicConstraints(
  useNs: boolean,
): Promise<MediaTrackConstraints> {
  const base: MediaTrackConstraints = {
    noiseSuppression: useNs,
    echoCancellation: true,
    autoGainControl: !useNs,
    channelCount: 1,
  };
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return base;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId);
    if (audioInputs.length === 0) return base;
    const defaultInput = audioInputs.find((d) => d.deviceId === 'default');
    const physicalInputs = audioInputs.filter(
      (d) =>
        d.deviceId !== 'default' &&
        d.deviceId !== 'communications' &&
        !VIRTUAL_LOOPBACK_MIC_RE.test(d.label || ''),
    );
    if (
      defaultInput &&
      VIRTUAL_LOOPBACK_MIC_RE.test(defaultInput.label || '') &&
      physicalInputs.length > 0
    ) {
      return { ...base, deviceId: { exact: physicalInputs[0].deviceId } };
    }
    if (!defaultInput && physicalInputs.length > 0) {
      return { ...base, deviceId: { ideal: physicalInputs[0].deviceId } };
    }
  } catch {
    // Si no se pueden enumerar dispositivos, usar restricciones por defecto
  }
  return base;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function encodeBlobToWav16kBase64(
  blob: Blob,
): Promise<{ base64: string; mimeType: string }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    return {
      base64: await blobToBase64(blob),
      mimeType: blob.type || 'audio/webm',
    };
  }
  let decodeCtx: AudioContext | null = null;
  try {
    const arr = await blob.arrayBuffer();
    decodeCtx = new AudioCtx();
    const decoded = await decodeCtx.decodeAudioData(arr.slice(0));
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const pcmF32 = rendered.getChannelData(0);
    const wavBytes = new Uint8Array(44 + pcmF32.length * 2);
    const view = new DataView(wavBytes.buffer);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + pcmF32.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, pcmF32.length * 2, true);
    for (let i = 0; i < pcmF32.length; i += 1) {
      const s = Math.max(-1, Math.min(1, pcmF32[i]));
      view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return { base64: uint8ToBase64(wavBytes), mimeType: 'audio/wav' };
  } catch {
    return {
      base64: await blobToBase64(blob),
      mimeType: blob.type || 'audio/webm',
    };
  } finally {
    if (decodeCtx) {
      decodeCtx.close().catch(() => {});
    }
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('No se pudo leer el audio.'));
        return;
      }
      const comma = reader.result.indexOf(',');
      resolve(comma >= 0 ? reader.result.slice(comma + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Error leyendo audio.'));
    reader.readAsDataURL(blob);
  });
}

export const AiPracticeModal: React.FC<AiPracticeModalProps> = ({
  activeProfile,
  builtinCards,
  customDecks,
  activeDeckId,
  options,
  onChangeDeckId,
  onUpdateOptions,
  onDiscoverCards,
  onSaveCustomDeck,
  onPracticeCustomDeck,
  onClose,
}) => {
  const isPixel = options.visualTheme === 'pixel';

  const [subTab, setSubTab] = useState<AiSubTab>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [aiConfig, setAiConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [configOpen, setConfigOpen] = useState(false);
  const [draftConfig, setDraftConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [detectedProvider, setDetectedProvider] = useState<AiProviderId | null>(null);
  const [localServers, setLocalServers] = useState<LocalAiDiscovery[]>([]);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [setupTrack, setSetupTrack] = useState<SetupTrack>('gemini');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connStatus, setConnStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [localReachable, setLocalReachable] = useState<'unknown' | 'checking' | 'online' | 'offline'>('unknown');
  const [studiedGrammarIds, setStudiedGrammarIds] = useState<string[]>([]);

  // Popovers del compositor píldora ([+] con submenú lateral y [Modelo ▾])
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusSubmenuOpen, setPlusSubmenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [thinkingSubmenuOpen, setThinkingSubmenuOpen] = useState(false);
  const [thinkingFlipLeft, setThinkingFlipLeft] = useState(false);

  // Sesiones guardadas por perfil
  const [sessions, setSessions] = useState<AiChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessageRecord[]>([]);

  const [inputText, setInputText] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [hoveredWordTip, setHoveredWordTip] = useState<{
    surface?: string;
    reading?: string;
    meaningEs?: string;
    hasKanji: boolean;
    isParticle?: boolean;
    isGrammar?: boolean;
    isLoading?: boolean;
    x: number;
    y: number;
    flipBelow: boolean;
  } | null>(null);
  const [dynamicGlossMap, setDynamicGlossMap] = useState<Record<string, DynamicWordGloss>>(() =>
    loadCachedDynamicGlosses(),
  );
  const triedDynamicWordsRef = useRef<Set<string>>(new Set());
  const dynamicGlossMapRef = useRef<Record<string, DynamicWordGloss>>(dynamicGlossMap);
  useEffect(() => {
    dynamicGlossMapRef.current = dynamicGlossMap;
  }, [dynamicGlossMap]);
  const [webSearchingQuery, setWebSearchingQuery] = useState<string | null>(null);
  const [researchProgress, setResearchProgress] = useState<ResearchProgressEvent | null>(null);
  const skipResearchToAnswerRef = useRef(false);
  const [genProgress, setGenProgress] = useState<{
    msgId: string | null;
    pct: number;
    currentWords: number;
    targetWords: number;
    chunkIndex: number;
    elapsedMs: number;
    isLongForm: boolean;
    autoLabel?: string;
  } | null>(null);
  const [readAloudRate, setReadAloudRate] = useState<number>(1.0);
  const [readAloudProgress, setReadAloudProgress] = useState<{
    msgId: string;
    pct: number;
    chunkIdx: number;
    totalChunks: number;
    spokenWords: number;
    totalWords: number;
    paused: boolean;
    status: 'loading' | 'playing' | 'paused' | 'waiting_ai';
    currentSnippet: string;
    isLiveStream?: boolean;
    remainingSec: number;
  } | null>(null);
  const [ttsScrubHover, setTtsScrubHover] = useState<{
    msgId: string;
    pct: number;
    idx: number;
    totalChunks: number;
    snippet: string;
    remainingSec: number;
  } | null>(null);
  const [chatUnpinned, setChatUnpinned] = useState(false);
  const [modelQuota, setModelQuota] = useState<AiModelQuotaInfo>(() =>
    getCatalogModelQuota(DEFAULT_AI_CONFIG.provider, DEFAULT_AI_CONFIG.model),
  );
  const modelQuotaRef = useRef<AiModelQuotaInfo>(modelQuota);
  useEffect(() => {
    modelQuotaRef.current = modelQuota;
  }, [modelQuota]);
  const [liveGenStats, setLiveGenStats] = useState<{
    msgId: string | null;
    startedAt: number;
    elapsedMs: number;
    estInputTokens: number;
    estOutputTokens: number;
    firstTokenAt: number | null;
  } | null>(null);

  // Modo Llamada (manos libres VAD + barge-in + audio real + escritura dentro de la llamada)
  const [callActive, setCallActive] = useState(false);
  const [callMicLive, setCallMicLive] = useState(false);
  const [callMicMuted, setCallMicMuted] = useState(false);
  const [callMicNotice, setCallMicNotice] = useState('');
  const [liveHeardPreview, setLiveHeardPreview] = useState('');
  const [sttLoadingLabel, setSttLoadingLabel] = useState('');
  const [aiConfigLoaded, setAiConfigLoaded] = useState(false);
  const [callInputText, setCallInputText] = useState('');
  const [callPhase, setCallPhase] = useState<
    'idle' | 'listening' | 'speaking' | 'thinking' | 'ai_speaking'
  >('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [callCameraOn, setCallCameraOn] = useState(false);
  const [callCameraExpanded, setCallCameraExpanded] = useState(false);
  const [callCameraDevices, setCallCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [callCameraDeviceId, setCallCameraDeviceId] = useState('');
  const [callCameraNotice, setCallCameraNotice] = useState('');
  const [callScreenOn, setCallScreenOn] = useState(false);
  const [callScreenExpanded, setCallScreenExpanded] = useState(false);
  const [callScreenHasAudio, setCallScreenHasAudio] = useState(false);
  const [callScreenSubsOn, setCallScreenSubsOn] = useState(false);
  const [callScreenAiContextOn, setCallScreenAiContextOn] = useState(true);
  const [callScreenReadEsSubsOn, setCallScreenReadEsSubsOn] = useState(true);
  const [screenObsActive, setScreenObsActive] = useState(false);
  const [screenObsElapsedSec, setScreenObsElapsedSec] = useState(0);
  const [screenObsTargetSec, setScreenObsTargetSec] = useState<number | null>(null);
  const [screenObsFramesCount, setScreenObsFramesCount] = useState(0);
  const [screenObsPickerOpen, setScreenObsPickerOpen] = useState(false);
  const [callScreenSources, setCallScreenSources] = useState<{ id: string; name: string }[]>([]);
  const [callScreenSourceId, setCallScreenSourceId] = useState('');
  const [callScreenNotice, setCallScreenNotice] = useState('');
  const [screenSubCurrent, setScreenSubCurrent] = useState<{
    text: string;
    isFinal: boolean;
  } | null>(null);
  const [screenSubHistory, setScreenSubHistory] = useState<string[]>([]);
  const [screenSubViewOffset, setScreenSubViewOffset] = useState(0);
  const [screenSubListeningLive, setScreenSubListeningLive] = useState(false);
  const [screenSubRefining, setScreenSubRefining] = useState(false);
  const [screenSubRefined, setScreenSubRefined] = useState(false);
  const [screenSubCopied, setScreenSubCopied] = useState(false);
  const [callSubOverlayOn, setCallSubOverlayOn] = useState(false);
  const [subtitleSessions, setSubtitleSessions] = useState<SubtitleHistorySession[]>([]);
  const [subHistoryOpen, setSubHistoryOpen] = useState(false);
  const [chatRecording, setChatRecording] = useState(false);
  const [chatTranscribing, setChatTranscribing] = useState(false);

  const chatFeedRef = useRef<HTMLDivElement | null>(null);
  const callFeedRef = useRef<HTMLDivElement | null>(null);
  const chatPinnedRef = useRef(true);
  const chatLastScrollTopRef = useRef(0);
  const chatProgrammaticScrollRef = useRef(false);
  const callPinnedRef = useRef(true);
  const callLastScrollTopRef = useRef(0);
  const callProgrammaticScrollRef = useRef(false);
  const callInputRef = useRef<HTMLInputElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const callCameraOnRef = useRef(false);
  const cameraAttemptSeqRef = useRef(0);
  const cameraNoticeTimerRef = useRef<number | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenLumaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const callScreenOnRef = useRef(false);
  const callScreenSubsOnRef = useRef(false);
  const callScreenAiContextOnRef = useRef(true);
  const callScreenReadEsSubsOnRef = useRef(true);
  const screenObsActiveRef = useRef(false);
  const screenObsGoalRef = useRef('');
  const screenObsStartedAtRef = useRef(0);
  const screenObsTargetSecRef = useRef<number | null>(null);
  const screenObsFramesRef = useRef<CapturedScreenMoment[]>([]);
  const screenObsCaptureTimerRef = useRef<number | null>(null);
  const screenObsClockTimerRef = useRef<number | null>(null);
  const screenObsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenObsLumaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenObsLastLumaRef = useRef<Uint8Array | null>(null);
  const screenObsLastPushAtRef = useRef(0);
  const screenObsFinishingRef = useRef(false);
  const finishScreenObservationRef = useRef<((stopUserText?: string) => Promise<void>) | null>(
    null,
  );
  const screenAttemptSeqRef = useRef(0);
  const screenNoticeTimerRef = useRef<number | null>(null);
  const screenAudioCtxRef = useRef<AudioContext | null>(null);
  const screenPcmProcRef = useRef<ScriptProcessorNode | null>(null);
  const screenPcmMuteGainRef = useRef<GainNode | null>(null);
  const screenPcmAccumRef = useRef<number[]>([]);
  const screenPcmQueueRef = useRef<Int16Array[]>([]);
  const screenPcmSendingRef = useRef(false);
  const screenSubGenRef = useRef(0);
  const screenSubAiCooldownUntilRef = useRef(0);
  const screenSubCopyTimerRef = useRef<number | null>(null);
  const screenSubHistoryRef = useRef<string[]>([]);
  const subtitleSessionsRef = useRef<SubtitleHistorySession[]>([]);
  const activeSubSessionIdRef = useRef<string | null>(null);
  const subSaveTimerRef = useRef<number | null>(null);
  const parsedDeckCacheRef = useRef<Map<string, ParsedSubtitleDeckResult | null>>(new Map());
  const recentScreenSubEntriesRef = useRef<Array<{ text: string; at: number }>>([]);
  const sysEchoRefStreamRef = useRef<MediaStream | null>(null);
  const sysEchoRefOwnsStreamRef = useRef(false);
  const sysEchoRefCtxRef = useRef<AudioContext | null>(null);
  const sysEchoRefProcRef = useRef<ScriptProcessorNode | null>(null);
  const sysEchoRefMuteGainRef = useRef<GainNode | null>(null);
  const sysEchoRefAccumRef = useRef<number[]>([]);
  const sysEchoRefQueueRef = useRef<Int16Array[]>([]);
  const sysEchoRefSendingRef = useRef(false);
  const sysEchoRefGenRef = useRef(0);
  const sysEchoRefWasLoudRef = useRef(false);
  const screenSubCurrentRef = useRef<{ text: string; isFinal: boolean } | null>(null);
  const screenContextWordsRef = useRef<string[]>([]);
  const subtitleRefineAbortRef = useRef<AbortController | null>(null);
  const subtitleRefineGenRef = useRef(0);
  const lastScreenScanLumaRef = useRef<Uint8Array | null>(null);
  const lastScreenRefineAtRef = useRef(0);
  const screenVisionUnsupportedRef = useRef(false);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const plusWrapRef = useRef<HTMLDivElement | null>(null);
  const modelWrapRef = useRef<HTMLDivElement | null>(null);
  const thinkingAnchorRef = useRef<HTMLDivElement | null>(null);

  const openThinkingSubmenu = useCallback(() => {
    const rect = thinkingAnchorRef.current?.getBoundingClientRect();
    setThinkingFlipLeft(rect ? rect.right + 228 > window.innerWidth - 12 : false);
    setThinkingSubmenuOpen(true);
  }, []);

  const streamRef = useRef<MediaStream | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardNextRecordingRef = useRef(false);
  const noiseFloorRef = useRef(0.012);
  const vadOnsetStartRef = useRef<number | null>(null);
  const vadSpeakingRef = useRef(false);
  const vadSilenceStartRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef(0);
  const echoCooldownUntilRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const pcmProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmMuteGainRef = useRef<GainNode | null>(null);
  const pcmAccumRef = useRef<number[]>([]);
  const pcmQueueRef = useRef<Int16Array[]>([]);
  const pcmSendingRef = useRef(false);
  const muteFlushPendingRef = useRef(false);
  const localSttFallbackRef = useRef(false);
  const fallbackLoopActiveRef = useRef(false);
  const lastSttConfigSigRef = useRef('');
  const lastSttQualityRef = useRef<AiSttQuality>('medium');
  const callAttemptSeqRef = useRef(0);
  const activeTurnSeqRef = useRef(0);
  const userStoppedLongGenRef = useRef(false);
  const readAloudSeqRef = useRef(0);
  const readAloudPausedRef = useRef(false);
  const readAloudResumeResolverRef = useRef<(() => void) | null>(null);
  const readAloudRateRef = useRef<number>(1.0);
  const readAloudSessionRef = useRef<ReadAloudSessionState | null>(null);
  const readAloudSeekTargetRef = useRef<{ idx: number; localFrac: number } | null>(null);
  const liveTtsGeneratingRef = useRef(false);
  const liveTtsNotifyResolverRef = useRef<(() => void) | null>(null);
  const ttsDraggingRef = useRef(false);
  const startReadAloudRef = useRef<((msg: AiChatMessageRecord) => Promise<void>) | null>(null);
  const startLiveTtsRef = useRef<((msgId: string, langMode: AiLanguageMode) => void) | null>(null);
  const sttStreamGenRef = useRef(0);
  const sttModelSwitchingRef = useRef(false);
  const discardChatRecRef = useRef(false);
  const callActiveRef = useRef(false);
  const callMicLiveRef = useRef(false);
  const callMicMutedRef = useRef(false);
  const callPhaseRef = useRef(callPhase);
  const busyRef = useRef(false);
  const aiConfigRef = useRef(aiConfig);
  const chatRecRef = useRef<MediaRecorder | null>(null);
  const chatChunksRef = useRef<Blob[]>([]);
  const chatAudioCtxRef = useRef<AudioContext | null>(null);
  const chatRecordingRef = useRef(false);
  const chatStreamRef = useRef<MediaStream | null>(null);
  const chatPcmProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const chatPcmMuteGainRef = useRef<GainNode | null>(null);
  const chatPcmAccumRef = useRef<number[]>([]);
  const chatPcmQueueRef = useRef<Int16Array[]>([]);
  const chatPcmSendingRef = useRef(false);
  const chatFlushPendingRef = useRef(false);
  const chatDictateGenRef = useRef(0);
  const chatDictateBaseRef = useRef('');
  const chatSttFallbackRef = useRef(false);
  const stopChatDictationRef = useRef<((flushFinal: boolean) => void) | null>(null);
  const sessionPromptRef = useRef<{ sig: string; prompt: string } | null>(null);
  const activeStreamAbortRef = useRef<AbortController | null>(null);
  const speechQueueRef = useRef<
    { text: string; lang: 'auto' | TtsLang; defaultLang: TtsLang; urlPromise: Promise<string | null> }[]
  >([]);
  const speechDrainingRef = useRef(false);
  const speechSessionSeqRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(null);
  const messagesRef = useRef<AiChatMessageRecord[]>([]);
  const editingMsgIdRef = useRef<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const sendTurnRef = useRef<
    | ((params: {
        userText?: string;
        preTranscribedText?: string;
        kind: 'chat' | 'call';
        audioBlob?: Blob;
        demoMode?: boolean;
        baseMessages?: AiChatMessageRecord[];
        forceReplaceTurn?: boolean;
        overrideImages?: { base64: string; mimeType: string }[];
        observationMeta?: {
          goal: string;
          durationSec: number;
          timestamps: string[];
          gridCount: number;
        };
      }) => Promise<void>)
    | null
  >(null);
  const drainPcmStreamQueueRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    editingMsgIdRef.current = editingMsgId;
  }, [editingMsgId]);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    callActiveRef.current = callActive;
  }, [callActive]);
  useEffect(() => {
    callMicLiveRef.current = callMicLive;
  }, [callMicLive]);
  useEffect(() => {
    callMicMutedRef.current = callMicMuted;
  }, [callMicMuted]);
  useEffect(() => {
    callPhaseRef.current = callPhase;
  }, [callPhase]);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useEffect(() => {
    aiConfigRef.current = aiConfig;
  }, [aiConfig]);

  // Consultar ventana de contexto real (y saldo en OpenRouter) al cambiar proveedor/modelo
  useEffect(() => {
    if (!aiConfigLoaded) return;
    const baseQuota = getCatalogModelQuota(aiConfig.provider, aiConfig.model);
    setModelQuota(baseQuota);
    modelQuotaRef.current = baseQuota;
    let cancelled = false;
    void fetchLiveModelQuota(aiConfig).then((live) => {
      if (!cancelled) {
        setModelQuota(live);
        modelQuotaRef.current = live;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [aiConfig, aiConfigLoaded]);

  // Cronómetro en vivo (100 ms) únicamente mientras la IA está generando una respuesta
  useEffect(() => {
    if (!busy || !liveGenStats) return;
    const timer = window.setInterval(() => {
      setLiveGenStats((prev) =>
        prev ? { ...prev, elapsedMs: Math.max(0, Math.round(performance.now() - prev.startedAt)) } : null,
      );
    }, 100);
    return () => window.clearInterval(timer);
  }, [busy, liveGenStats?.startedAt]);
  useEffect(() => {
    callScreenAiContextOnRef.current = callScreenAiContextOn;
  }, [callScreenAiContextOn]);
  useEffect(() => {
    callScreenReadEsSubsOnRef.current = callScreenReadEsSubsOn;
  }, [callScreenReadEsSubsOn]);
  useEffect(() => {
    screenSubHistoryRef.current = screenSubHistory;
  }, [screenSubHistory]);
  useEffect(() => {
    screenSubCurrentRef.current = screenSubCurrent;
  }, [screenSubCurrent]);
  useEffect(() => {
    screenVisionUnsupportedRef.current = false;
  }, [aiConfig.provider, aiConfig.model]);

  useEffect(() => {
    void warmupLocalStt();
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadAiConfig(),
      loadGrammarProgress(activeProfile?.id),
      loadAiSessions(activeProfile?.id),
      loadSubtitleHistory(activeProfile?.id),
    ])
      .then(([cfg, gram, loadedSessions, loadedSubSessions]) => {
        if (cancelled) return;
        setAiConfig(cfg);
        setDraftConfig(cfg);
        lastSttQualityRef.current = cfg.sttQuality;
        setAiConfigLoaded(true);
        setStudiedGrammarIds(gram.studiedIds);
        setSessions(loadedSessions);
        subtitleSessionsRef.current = loadedSubSessions;
        setSubtitleSessions(loadedSubSessions);
        // Reanudar automáticamente el último chat para mantener 1 sola sesión
        // hasta que el usuario pulse explícitamente «Nuevo chat».
        if (loadedSessions.length > 0) {
          activeSessionIdRef.current = loadedSessions[0].id;
          messagesRef.current = loadedSessions[0].messages;
          setActiveSessionId(loadedSessions[0].id);
          setMessages(loadedSessions[0].messages);
        } else {
          activeSessionIdRef.current = null;
          messagesRef.current = [];
          setActiveSessionId(null);
          setMessages([]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeProfile?.id]);

  // Cierre de popovers al hacer clic fuera
  useEffect(() => {
    if (!plusMenuOpen && !modelMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (plusMenuOpen && plusWrapRef.current && !plusWrapRef.current.contains(target)) {
        setPlusMenuOpen(false);
        setPlusSubmenuOpen(false);
      }
      if (modelMenuOpen && modelWrapRef.current && !modelWrapRef.current.contains(target)) {
        setModelMenuOpen(false);
        setThinkingSubmenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [modelMenuOpen, plusMenuOpen]);

  const scrollFeedToBottom = useCallback(
    (
      el: HTMLDivElement | null,
      lastTopRef: React.MutableRefObject<number>,
      progRef: React.MutableRefObject<boolean>,
    ) => {
      if (!el) return;
      progRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastTopRef.current = el.scrollTop;
      window.requestAnimationFrame(() => {
        progRef.current = false;
      });
    },
    [],
  );

  const handleFeedScroll = useCallback(
    (
      el: HTMLDivElement,
      pinnedRef: React.MutableRefObject<boolean>,
      lastTopRef: React.MutableRefObject<number>,
      progRef: React.MutableRefObject<boolean>,
      setUnpinned?: (unpinned: boolean) => void,
    ) => {
      setHoveredWordTip(null);
      if (progRef.current) {
        lastTopRef.current = el.scrollTop;
        return;
      }
      const distBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (el.scrollTop < lastTopRef.current - 3 && distBottom > 48) {
        pinnedRef.current = false;
        setUnpinned?.(true);
      } else if (distBottom <= 44) {
        pinnedRef.current = true;
        setUnpinned?.(false);
      }
      lastTopRef.current = el.scrollTop;
    },
    [],
  );

  useEffect(() => {
    if (subTab !== 'chat' || !chatPinnedRef.current) return;
    scrollFeedToBottom(chatFeedRef.current, chatLastScrollTopRef, chatProgrammaticScrollRef);
  }, [messages, genProgress?.currentWords, researchProgress?.stageLabel, busy, subTab, scrollFeedToBottom]);

  useEffect(() => {
    if (subTab !== 'call' || !callPinnedRef.current) return;
    scrollFeedToBottom(callFeedRef.current, callLastScrollTopRef, callProgrammaticScrollRef);
  }, [subTab, messages, liveHeardPreview, callPhase, busy, scrollFeedToBottom]);

  useEffect(() => {
    setHoveredWordTip(null);
  }, [subTab, activeSessionId, messages.length]);

  const activeCustomDeck = useMemo(
    () =>
      activeDeckId !== 'builtin'
        ? customDecks.find((d) => d.id === activeDeckId) ?? null
        : null,
    [activeDeckId, customDecks],
  );

  const sourceCards = useMemo(
    () => (activeCustomDeck ? activeCustomDeck.cards : builtinCards),
    [activeCustomDeck, builtinCards],
  );

  const wordGlossDict = useMemo(
    () => buildWordGlossDictionary(sourceCards, builtinCards, dynamicGlossMap),
    [sourceCards, builtinCards, dynamicGlossMap],
  );

  const resolveUnresolvedWords = useCallback(
    async (words: string[], allowOfflineAi = false) => {
      const pending = Array.from(
        new Set(
          words
            .map((w) => w.trim())
            .filter(
              (w) =>
                w &&
                !dynamicGlossMapRef.current[w] &&
                !triedDynamicWordsRef.current.has(w),
            ),
        ),
      ).slice(0, 16);
      if (pending.length === 0) return;

      const cfgNow = aiConfigRef.current;
      const isOnline = Boolean(cfgNow.webSearchEnabled);
      const isLocalProvider = cfgNow.provider === 'ollama' || cfgNow.provider === 'lmstudio';

      if (!isOnline) {
        // En modo Offline jamás llamamos a Jisho ni Google Translate
        if (allowOfflineAi && pending.length === 1 && isLocalProvider && isAiConfigReady(cfgNow) && !busyRef.current) {
          const word = pending[0];
          triedDynamicWordsRef.current.add(word);
          const aiEntry = await lookupSingleJapaneseWordWithAi(cfgNow, word);
          if (aiEntry) {
            setDynamicGlossMap((prev) => {
              const next = { ...prev, [word]: aiEntry };
              dynamicGlossMapRef.current = next;
              saveCachedDynamicGlosses(next);
              return next;
            });
            setHoveredWordTip((prev) =>
              prev?.surface === word
                ? {
                    ...prev,
                    reading: prev.hasKanji ? aiEntry.reading ?? prev.reading : undefined,
                    meaningEs: aiEntry.meaningEs,
                    isLoading: false,
                  }
                : prev,
            );
            return;
          }
        }
        setHoveredWordTip((prev) =>
          prev?.surface && prev.surface === pending[0] && prev.isLoading
            ? { ...prev, isLoading: false }
            : prev,
        );
        return;
      }

      for (const w of pending) {
        triedDynamicWordsRef.current.add(w);
      }

      const found = await lookupJapaneseWordsBatch(pending);
      const additions: Record<string, DynamicWordGloss> = { ...found };

      if (
        allowOfflineAi &&
        pending.length === 1 &&
        !additions[pending[0]] &&
        isAiConfigReady(cfgNow) &&
        !busyRef.current
      ) {
        const aiEntry = await lookupSingleJapaneseWordWithAi(cfgNow, pending[0]);
        if (aiEntry) {
          additions[pending[0]] = aiEntry;
        }
      }

      if (Object.keys(additions).length === 0) return;
      setDynamicGlossMap((prev) => {
        const next = { ...prev, ...additions };
        dynamicGlossMapRef.current = next;
        saveCachedDynamicGlosses(next);
        return next;
      });
      setHoveredWordTip((prev) => {
        if (!prev?.surface || !additions[prev.surface]) return prev;
        const hit = additions[prev.surface];
        return {
          ...prev,
          reading: prev.hasKanji ? hit.reading ?? prev.reading : undefined,
          meaningEs: hit.meaningEs,
          isLoading: false,
        };
      });
    },
    [],
  );

  // Pre-resolver automáticamente palabras fuera del diccionario en subtítulos del video (solo Online)
  useEffect(() => {
    if (!aiConfig.webSearchEnabled) return;
    const texts: string[] = [];
    if (screenSubCurrent?.text) texts.push(screenSubCurrent.text);
    for (const h of screenSubHistory.slice(-2)) {
      if (h) texts.push(h);
    }
    if (texts.length === 0) return;
    const missing: string[] = [];
    for (const t of texts) {
      const segs = segmentAnnotatedJapanese(t, wordGlossDict, 'kanji');
      missing.push(...collectUnresolvedJapaneseWords(segs));
    }
    if (missing.length > 0) {
      void resolveUnresolvedWords(missing, false);
    }
  }, [aiConfig.webSearchEnabled, resolveUnresolvedWords, screenSubCurrent, screenSubHistory, wordGlossDict]);

  // Pre-resolver automáticamente palabras raras en mensajes de Chat/Llamada (solo Online)
  useEffect(() => {
    if (!aiConfig.webSearchEnabled) return;
    const missing: string[] = [];
    for (const m of messages.slice(-6)) {
      if (m.id === streamingMsgId || !m.annotatedJa) continue;
      if (m.role === 'assistant') {
        const segs = segmentAnnotatedJapanese(m.annotatedJa, wordGlossDict, 'kanji');
        missing.push(...collectUnresolvedJapaneseWords(segs));
      }
    }
    if (missing.length > 0) {
      void resolveUnresolvedWords(missing, false);
    }
  }, [aiConfig.webSearchEnabled, messages, resolveUnresolvedWords, streamingMsgId, wordGlossDict]);

  const activeDeckName = activeCustomDeck?.name ?? 'Mazo integrado';

  const deckContext = useMemo(
    () => buildDeckLearningContext(sourceCards, activeProfile?.srsMap ?? {}, 5),
    [activeProfile?.srsMap, sourceCards],
  );

  // Hasta 40 palabras prioritarias del mazo para guiar a Whisper (initial_prompt)
  const sttDeckWordsJa = useMemo(() => {
    const ordered = [
      ...deckContext.trouble,
      ...deckContext.learning,
      ...deckContext.nextUnknown,
      ...deckContext.mastered,
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const card of ordered) {
      const w = (card.kanji || card.kana || '').trim();
      if (!w || w.length > 16 || seen.has(w)) continue;
      seen.add(w);
      out.push(w);
      if (out.length >= 40) break;
    }
    return out;
  }, [deckContext]);

  // Sincronizar automáticamente mazo + idioma + precisión del oído (Rápido / Medio / Profundo)
  useEffect(() => {
    if (!aiConfigLoaded) return;
    const quality = aiConfig.sttQuality;
    const hintLang = aiConfig.languageMode;
    const sig = `${quality}|${hintLang}|${sttDeckWordsJa.join(',')}`;
    if (lastSttConfigSigRef.current === sig) return;
    const isQualityChange = lastSttQualityRef.current !== quality || !lastSttConfigSigRef.current;
    lastSttConfigSigRef.current = sig;
    lastSttQualityRef.current = quality;

    let cancelled = false;
    const labelMap: Record<AiSttQuality, string> = {
      fast: 'Rápido',
      medium: 'Medio',
      deep: 'Profundo',
    };
    if (isQualityChange) {
      sttModelSwitchingRef.current = true;
      pcmAccumRef.current = [];
      pcmQueueRef.current = [];
      setSttLoadingLabel(`Cargando oído (${labelMap[quality]})…`);
    }
    void configureLocalStt({
      quality,
      deckWordsJa: sttDeckWordsJa,
      hintLang,
    }).finally(() => {
      if (isQualityChange) sttModelSwitchingRef.current = false;
      if (!cancelled) setSttLoadingLabel('');
    });
    return () => {
      cancelled = true;
      if (isQualityChange) sttModelSwitchingRef.current = false;
    };
  }, [aiConfig.languageMode, aiConfig.sttQuality, aiConfigLoaded, sttDeckWordsJa]);

  const studiedGrammarTitles = useMemo(() => {
    const set = new Set(studiedGrammarIds);
    const pool = [...(activeCustomDeck?.grammarPoints ?? []), ...GRAMMAR_POINTS];
    return pool.filter((g) => set.has(g.id)).map((g) => `${g.badge} ${g.title}`);
  }, [activeCustomDeck?.grammarPoints, studiedGrammarIds]);

  const aiReady = useMemo(() => isAiConfigReady(aiConfig), [aiConfig]);
  const isLocalActiveProvider = useMemo(() => {
    const preset = AI_PROVIDER_PRESETS[aiConfig.provider];
    if (preset?.isLocal) return true;
    try {
      const host = new URL(aiConfig.baseUrl).hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost' || host === '::1';
    } catch {
      return false;
    }
  }, [aiConfig.baseUrl, aiConfig.provider]);

  const probeActiveLocalProvider = useCallback(async (cfg: AiConfig) => {
    const preset = AI_PROVIDER_PRESETS[cfg.provider];
    let local = Boolean(preset?.isLocal);
    if (!local) {
      try {
        const host = new URL(cfg.baseUrl).hostname.toLowerCase();
        local = host === '127.0.0.1' || host === 'localhost' || host === '::1';
      } catch {
        local = false;
      }
    }
    if (!local || !isAiConfigReady(cfg)) {
      setLocalReachable('unknown');
      return;
    }
    setLocalReachable('checking');
    const ok = await probeLocalAiHealth(cfg);
    setLocalReachable(ok ? 'online' : 'offline');
  }, []);

  useEffect(() => {
    if (!aiConfigLoaded) return;
    if (!aiReady || !isLocalActiveProvider) {
      setLocalReachable('unknown');
      return;
    }
    void probeActiveLocalProvider(aiConfig);
    const onFocus = () => {
      void probeActiveLocalProvider(aiConfigRef.current);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [aiConfig, aiConfigLoaded, aiReady, isLocalActiveProvider, probeActiveLocalProvider]);

  const aiConnDotState: 'online' | 'offline' | 'checking' = !aiReady
    ? 'offline'
    : !isLocalActiveProvider
      ? 'online'
      : localReachable === 'online'
        ? 'online'
        : localReachable === 'offline'
          ? 'offline'
          : 'checking';

  const aiConnSidebarLabel = !aiReady
    ? 'Conectar IA'
    : aiConnDotState === 'online'
      ? 'IA conectada'
      : aiConnDotState === 'offline'
        ? 'IA desconectada'
        : 'Comprobando IA…';

  const aiConnSidebarBadge = !aiReady
    ? 'Empezar'
    : aiConnDotState === 'offline'
      ? 'Apagado'
      : AI_PROVIDER_PRESETS[aiConfig.provider].name;

  const chatUsageSummary = useMemo(() => {
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let costUsd = 0;
    let estimatedCount = 0;
    let lastMetrics: AiTurnMetrics | null = null;
    for (const m of messages) {
      if (m.role !== 'assistant' || m.isDemo) continue;
      if (m.metrics) {
        inputTokens += m.metrics.inputTokens;
        outputTokens += m.metrics.outputTokens;
        totalTokens += m.metrics.totalTokens;
        costUsd += m.metrics.costUsd;
        if (m.metrics.isEstimated) estimatedCount += 1;
        lastMetrics = m.metrics;
      } else if (m.annotatedJa && m.id !== streamingMsgId) {
        const estOut = estimateJapaneseMixTokens(m.annotatedJa);
        outputTokens += estOut;
        totalTokens += estOut;
        estimatedCount += 1;
      }
    }
    return {
      inputTokens,
      outputTokens,
      totalTokens,
      costUsd,
      estimatedCount,
      lastMetrics,
    };
  }, [messages, streamingMsgId]);

  const contextUsage = useMemo(() => {
    let used = 0;
    if (chatUsageSummary.lastMetrics) {
      used = chatUsageSummary.lastMetrics.totalTokens;
    } else if (messages.length > 0) {
      for (const m of messages.slice(-8)) {
        used += estimateJapaneseMixTokens(m.annotatedJa);
      }
    }
    if (liveGenStats) {
      used = Math.max(used, liveGenStats.estInputTokens + liveGenStats.estOutputTokens);
    }
    const maxWin = Math.max(1, modelQuota.contextWindow);
    const available = Math.max(0, maxWin - used);
    const pct = Math.min(100, (used / maxWin) * 100);
    return { used, available, maxWin, pct };
  }, [chatUsageSummary.lastMetrics, liveGenStats, messages, modelQuota.contextWindow]);

  const modelChoices = useMemo(() => {
    const preset = AI_PROVIDER_PRESETS[aiConfig.provider];
    const raw =
      availableModels.length > 0 ? availableModels : preset.suggestedModels;
    const unique = Array.from(new Set([aiConfig.model, ...raw].filter(Boolean)));
    return unique.slice(0, 8).map((id) => {
      const low = id.toLowerCase();
      let desc = preset.name;
      if (low.includes('lite') || low.includes('mini') || low.includes('8b')) {
        desc = 'Rápido y ligero';
      } else if (low.includes('flash')) {
        desc = 'Equilibrado · audio real';
      } else if (low.includes('pro') || low.includes('sonnet') || low.includes('70b')) {
        desc = 'Análisis más profundo';
      } else if (low.includes('free')) {
        desc = 'Gratis en OpenRouter';
      }
      return { id, label: shortModelLabel(id), desc };
    });
  }, [aiConfig.model, aiConfig.provider, availableModels]);

  const persistMessagesToSession = useCallback(
    async (nextMessages: AiChatMessageRecord[], titleHint?: string) => {
      const hasReal = nextMessages.some((m) => !m.isDemo);
      if (!hasReal || nextMessages.length === 0) return;

      let sessionId = activeSessionIdRef.current;
      if (!sessionId) {
        sessionId = `ai_s_${Date.now().toString(36)}`;
        activeSessionIdRef.current = sessionId;
        setActiveSessionId(sessionId);
      }

      const firstUser = nextMessages.find((m) => m.role === 'user');
      const fallbackTitle = (titleHint || firstUser?.annotatedJa || 'Práctica en japonés')
        .replace(/\{([^|{}]+)\|[^|{}]+\}/g, '$1')
        .trim()
        .slice(0, 28);

      setSessions((prev) => {
        const updated: AiChatSession = {
          id: sessionId,
          title: fallbackTitle || 'Práctica en japonés',
          deckId: activeDeckId,
          updatedAt: new Date().toISOString(),
          messages: nextMessages,
        };
        const rest = prev.filter((s) => s.id !== sessionId);
        const nextList = [updated, ...rest].slice(0, 25);
        void saveAiSessions(nextList, activeProfile?.id);
        return nextList;
      });
    },
    [activeDeckId, activeProfile?.id],
  );

  const bumpSttStreamGen = useCallback(() => {
    sttStreamGenRef.current += 1;
    muteFlushPendingRef.current = false;
    pcmAccumRef.current = [];
    pcmQueueRef.current = [];
    void resetSttStream();
  }, []);

  const mapFractionToSegment = useCallback((fraction: number) => {
    const sess = readAloudSessionRef.current;
    if (!sess || sess.segments.length === 0) return null;
    const clamped = Math.max(0, Math.min(1, fraction));
    const targetChar = clamped * sess.totalChars;
    let idx = sess.segments.length - 1;
    for (let k = 0; k < sess.segments.length; k += 1) {
      if (targetChar <= sess.prefixChars[k] + sess.weights[k]) {
        idx = k;
        break;
      }
    }
    const w = Math.max(1, sess.weights[idx]);
    const localFrac = Math.max(0, Math.min(0.99, (targetChar - sess.prefixChars[idx]) / w));
    const pct = Math.max(0, Math.min(100, Math.round(clamped * 100)));
    const spokenWords = Math.min(sess.totalWords, Math.round(clamped * sess.totalWords));
    const rawText = sess.segments[idx].text.replace(/\s+/g, ' ').trim();
    const snippet = rawText.length > 56 ? `${rawText.slice(0, 55)}…` : rawText;
    const remainingSec = estimateSessionRemainingSec(sess, idx, localFrac, readAloudRateRef.current);
    return { idx, localFrac, pct, spokenWords, snippet, totalChunks: sess.segments.length, remainingSec };
  }, []);

  const stopReadAloud = useCallback(() => {
    readAloudSeqRef.current += 1;
    readAloudPausedRef.current = false;
    liveTtsGeneratingRef.current = false;
    readAloudSessionRef.current = null;
    readAloudSeekTargetRef.current = null;
    ttsDraggingRef.current = false;
    if (liveTtsNotifyResolverRef.current) {
      const r = liveTtsNotifyResolverRef.current;
      liveTtsNotifyResolverRef.current = null;
      r();
    }
    if (readAloudResumeResolverRef.current) {
      const r = readAloudResumeResolverRef.current;
      readAloudResumeResolverRef.current = null;
      r();
    }
    soundEngine.stopVoice();
    setTtsScrubHover(null);
    setReadAloudProgress(null);
  }, []);

  const seekReadAloudTo = useCallback((targetIdx: number, localFrac = 0) => {
    const sess = readAloudSessionRef.current;
    if (!sess || sess.segments.length === 0) return;
    const idx = Math.max(0, Math.min(sess.segments.length - 1, Math.round(targetIdx)));
    const clampedLocal = Math.max(0, Math.min(0.98, localFrac));
    const currChars = Math.min(
      sess.totalChars,
      sess.prefixChars[idx] + sess.weights[idx] * clampedLocal,
    );
    const pct = Math.max(0, Math.min(100, Math.round((currChars / sess.totalChars) * 100)));
    const spokenWords = Math.min(sess.totalWords, Math.round((currChars / sess.totalChars) * sess.totalWords));
    const rawText = sess.segments[idx].text.replace(/\s+/g, ' ').trim();
    const snippet = rawText.length > 56 ? `${rawText.slice(0, 55)}…` : rawText;
    const remainingSec = estimateSessionRemainingSec(sess, idx, clampedLocal, readAloudRateRef.current);
    sess.lastSegFrac = clampedLocal;

    // Si estamos dentro del mismo tramo activo, mover currentTime al instante sin re-descargar audio
    if (
      idx === sess.currentIdx &&
      !readAloudPausedRef.current &&
      soundEngine.seekActiveAudioFraction(clampedLocal)
    ) {
      setReadAloudProgress((prev) =>
        prev
          ? {
              ...prev,
              pct,
              chunkIdx: idx + 1,
              spokenWords,
              currentSnippet: snippet,
              remainingSec,
            }
          : prev,
      );
      return;
    }

    // Salto entre tramos (o estando en pausa): programar target y reflejarlo al instante en la UI
    readAloudSeekTargetRef.current = { idx, localFrac: clampedLocal };
    sess.currentIdx = idx;
    setReadAloudProgress((prev) =>
      prev
        ? {
            ...prev,
            pct,
            chunkIdx: idx + 1,
            spokenWords,
            currentSnippet: snippet,
            status: readAloudPausedRef.current ? 'paused' : 'loading',
            remainingSec,
          }
        : prev,
    );
    if (!readAloudPausedRef.current) {
      soundEngine.stopVoice();
    }
  }, []);

  const stepReadAloudChunk = useCallback(
    (delta: -1 | 1) => {
      const sess = readAloudSessionRef.current;
      if (!sess) return;
      soundEngine.playHover();
      seekReadAloudTo(sess.currentIdx + delta, 0);
    },
    [seekReadAloudTo],
  );

  const togglePauseReadAloud = useCallback(() => {
    soundEngine.playHover();
    if (!readAloudPausedRef.current) {
      readAloudPausedRef.current = true;
      soundEngine.pauseVoice();
      setReadAloudProgress((prev) =>
        prev ? { ...prev, paused: true, status: 'paused' } : null,
      );
    } else {
      readAloudPausedRef.current = false;
      soundEngine.resumeVoice();
      if (readAloudResumeResolverRef.current) {
        const r = readAloudResumeResolverRef.current;
        readAloudResumeResolverRef.current = null;
        r();
      }
      setReadAloudProgress((prev) =>
        prev ? { ...prev, paused: false, status: 'playing' } : null,
      );
    }
  }, []);

  const stopGenerationGracefully = useCallback(() => {
    soundEngine.playCancel();
    userStoppedLongGenRef.current = true;
    if (activeStreamAbortRef.current) {
      activeStreamAbortRef.current.abort();
    }
  }, []);

  const startMessageReadAloud = useCallback(
    async (msg: AiChatMessageRecord) => {
      const mainPlain = annotatedToPlainKanji(msg.annotatedJa).trim();
      const extraEs =
        aiConfigRef.current.languageMode === 'mixed' && msg.translationEs?.trim()
          ? msg.translationEs.trim()
          : '';
      const fullText = sanitizeTextForSpeech([mainPlain, extraEs].filter(Boolean).join('\n\n'));
      if (!fullText) return;

      // Detener cualquier voz o lectura anterior
      stopReadAloud();
      speechSessionSeqRef.current += 1;
      speechQueueRef.current = [];
      speechDrainingRef.current = false;
      soundEngine.stopVoice();

      const mySeq = readAloudSeqRef.current;
      const cfg = aiConfigRef.current;
      const segments =
        cfg.languageMode === 'es_only'
          ? splitLongChunk(fullText, 160).map((t) => ({ text: t, lang: 'es' as TtsLang }))
          : cfg.languageMode === 'jp_only'
            ? splitLongChunk(fullText, 160).map((t) => ({ text: t, lang: 'ja' as TtsLang }))
            : splitBilingualSegments(fullText, 'ja');
      if (segments.length === 0) return;

      const weights = segments.map((s) => Math.max(1, s.text.length));
      const prefixChars: number[] = [];
      let running = 0;
      for (const w of weights) {
        prefixChars.push(running);
        running += w;
      }
      const totalChars = running;
      const totalWords = Math.max(1, countBilingualWords(fullText));
      const sessionObj: ReadAloudSessionState = {
        msgId: msg.id,
        segments,
        weights,
        prefixChars,
        totalChars,
        totalWords,
        currentIdx: 0,
        measuredSecAt1x: new Array<number | null>(segments.length).fill(null),
        calSecEs: 0,
        calCharsEs: 0,
        calSecJa: 0,
        calCharsJa: 0,
        lastSegFrac: 0,
        isLiveStream: false,
      };
      readAloudSessionRef.current = sessionObj;
      readAloudSeekTargetRef.current = null;
      let doneChars = 0;

      const snippetFor = (idx: number) => {
        const raw = segments[idx]?.text.replace(/\s+/g, ' ').trim() ?? '';
        return raw.length > 56 ? `${raw.slice(0, 55)}…` : raw;
      };

      const waitIfPaused = async () => {
        while (readAloudPausedRef.current && mySeq === readAloudSeqRef.current) {
          await new Promise<void>((resolve) => {
            readAloudResumeResolverRef.current = resolve;
          });
        }
      };

      const updateProgress = (idx: number, segFrac: number, status: 'loading' | 'playing' | 'paused') => {
        if (mySeq !== readAloudSeqRef.current) return;
        const clampedFrac = Math.max(0, Math.min(1, segFrac));
        sessionObj.lastSegFrac = clampedFrac;
        const currChars = Math.min(totalChars, doneChars + weights[idx] * clampedFrac);
        const pct = Math.max(0, Math.min(100, Math.round((currChars / totalChars) * 100)));
        const spokenWords = Math.min(totalWords, Math.round((currChars / totalChars) * totalWords));
        const remainingSec = estimateSessionRemainingSec(
          sessionObj,
          idx,
          clampedFrac,
          readAloudRateRef.current,
        );
        setReadAloudProgress({
          msgId: msg.id,
          pct,
          chunkIdx: Math.min(segments.length, idx + 1),
          totalChunks: segments.length,
          spokenWords,
          totalWords,
          paused: readAloudPausedRef.current,
          status: readAloudPausedRef.current ? 'paused' : status,
          currentSnippet: snippetFor(idx),
          isLiveStream: false,
          remainingSec,
        });
      };

      updateProgress(0, 0, 'loading');
      let prefetchedNext: { idx: number; promise: Promise<string | null> } | null = null;
      const prefetchSeg = (s: { text: string; lang: TtsLang }): Promise<string | null> => {
        const cfgNow = aiConfigRef.current;
        const canNeural = cfgNow.voiceProvider !== 'native' && s.lang === 'ja';
        if (canNeural) {
          return synthesizeAiSpeech(cfgNow, s.text).then(
            (u) => u ?? soundEngine.prefetchTts(s.text, s.lang),
          );
        }
        return soundEngine.prefetchTts(s.text, s.lang);
      };

      try {
        let i = 0;
        let pendingLocalFrac = 0;
        while (i < segments.length) {
          await waitIfPaused();
          if (mySeq !== readAloudSeqRef.current) return;

          const seekTarget = readAloudSeekTargetRef.current as {
            idx: number;
            localFrac: number;
          } | null;
          if (seekTarget !== null) {
            readAloudSeekTargetRef.current = null;
            i = Math.max(0, Math.min(segments.length - 1, seekTarget.idx));
            pendingLocalFrac = seekTarget.localFrac;
            doneChars = prefixChars[i];
            prefetchedNext = null;
          }

          sessionObj.currentIdx = i;
          const seg = segments[i];
          const startFrac = pendingLocalFrac;
          pendingLocalFrac = 0;

          updateProgress(i, startFrac, 'loading');
          const urlPromise =
            prefetchedNext && prefetchedNext.idx === i
              ? prefetchedNext.promise
              : prefetchSeg(seg);
          prefetchedNext =
            i + 1 < segments.length
              ? { idx: i + 1, promise: prefetchSeg(segments[i + 1]) }
              : null;

          const audioUrl = await urlPromise;
          await waitIfPaused();
          if (mySeq !== readAloudSeqRef.current) return;

          if (readAloudSeekTargetRef.current !== null) {
            continue;
          }

          updateProgress(i, startFrac, 'playing');
          const playbackRate = Math.max(0.5, Math.min(2.0, readAloudRateRef.current || 1.0));

          if (audioUrl) {
            const ok = await soundEngine.playUrlAsyncWithProgress(
              audioUrl,
              playbackRate,
              (frac, _curSec, durSec) => {
                if (durSec && durSec > 0.15) {
                  recordSessionChunkDuration(sessionObj, i, durSec);
                }
                if (readAloudSeekTargetRef.current !== null) return;
                updateProgress(i, frac, 'playing');
              },
              startFrac,
            );
            if (mySeq !== readAloudSeqRef.current) return;
            // Si el usuario adelantó o atrasó durante la reproducción, saltar al nuevo tramo sin usar fallback
            if (readAloudSeekTargetRef.current !== null) {
              continue;
            }
            if (!ok) {
              await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
            }
          } else {
            await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
          }

          if (mySeq !== readAloudSeqRef.current) return;
          if (readAloudSeekTargetRef.current !== null) {
            continue;
          }
          doneChars = prefixChars[i] + weights[i];
          updateProgress(i, 1, 'playing');
          i += 1;
        }
      } finally {
        if (mySeq === readAloudSeqRef.current) {
          readAloudSessionRef.current = null;
          readAloudSeekTargetRef.current = null;
          setTtsScrubHover(null);
          setReadAloudProgress(null);
        }
      }
    },
    [stopReadAloud],
  );
  startReadAloudRef.current = startMessageReadAloud;

  const startLiveStreamingReadAloud = useCallback(
    (msgId: string, langMode: AiLanguageMode) => {
      if (options.muted || options.voiceVolume <= 0.01) return;
      stopReadAloud();
      speechSessionSeqRef.current += 1;
      speechQueueRef.current = [];
      speechDrainingRef.current = false;
      soundEngine.stopVoice();

      const mySeq = readAloudSeqRef.current;
      liveTtsGeneratingRef.current = true;
      const sessionObj: ReadAloudSessionState = {
        msgId,
        segments: [],
        weights: [],
        prefixChars: [],
        totalChars: 0,
        totalWords: 0,
        currentIdx: 0,
        measuredSecAt1x: [],
        calSecEs: 0,
        calCharsEs: 0,
        calSecJa: 0,
        calCharsJa: 0,
        lastSegFrac: 0,
        isLiveStream: true,
      };
      readAloudSessionRef.current = sessionObj;
      readAloudSeekTargetRef.current = null;

      const waitIfPaused = async () => {
        while (readAloudPausedRef.current && mySeq === readAloudSeqRef.current) {
          await new Promise<void>((resolve) => {
            readAloudResumeResolverRef.current = resolve;
          });
        }
      };

      const waitForMoreSegments = async () => {
        await new Promise<void>((resolve) => {
          liveTtsNotifyResolverRef.current = resolve;
        });
      };

      const prefetchCache = new Map<number, Promise<string | null>>();
      const getOrPrefetch = (idx: number): Promise<string | null> => {
        const existing = prefetchCache.get(idx);
        if (existing) return existing;
        const s = sessionObj.segments[idx];
        if (!s) return Promise.resolve(null);
        const cfgNow = aiConfigRef.current;
        const canNeural = cfgNow.voiceProvider !== 'native' && s.lang === 'ja';
        const p = canNeural
          ? synthesizeAiSpeech(cfgNow, s.text).then(
              (u) => u ?? soundEngine.prefetchTts(s.text, s.lang),
            )
          : soundEngine.prefetchTts(s.text, s.lang);
        prefetchCache.set(idx, p);
        // Mantener ventana deslizante limpia de <= 8 entradas para respuestas de 10k palabras
        if (prefetchCache.size > 8) {
          const oldest = prefetchCache.keys().next().value;
          if (oldest !== undefined) prefetchCache.delete(oldest);
        }
        return p;
      };

      const snippetFor = (idx: number) => {
        const raw = sessionObj.segments[idx]?.text.replace(/\s+/g, ' ').trim() ?? '';
        return raw.length > 56 ? `${raw.slice(0, 55)}…` : raw;
      };

      const updateLiveProg = (
        idx: number,
        segFrac: number,
        status: 'loading' | 'playing' | 'paused' | 'waiting_ai',
      ) => {
        if (mySeq !== readAloudSeqRef.current) return;
        const clampedFrac = Math.max(0, Math.min(1, segFrac));
        sessionObj.lastSegFrac = clampedFrac;
        const safeTotal = Math.max(1, sessionObj.totalChars);
        const baseChars = sessionObj.prefixChars[idx] ?? sessionObj.totalChars;
        const w = sessionObj.weights[idx] ?? 0;
        const currChars = Math.min(safeTotal, baseChars + w * clampedFrac);
        const pct = Math.max(0, Math.min(100, Math.round((currChars / safeTotal) * 100)));
        const spokenWords = Math.min(
          sessionObj.totalWords,
          Math.round((currChars / safeTotal) * sessionObj.totalWords),
        );
        const remainingSec =
          status === 'waiting_ai'
            ? 0
            : estimateSessionRemainingSec(sessionObj, idx, clampedFrac, readAloudRateRef.current);
        setReadAloudProgress({
          msgId,
          pct: status === 'waiting_ai' && sessionObj.segments.length === 0 ? 0 : pct,
          chunkIdx: Math.min(Math.max(1, sessionObj.segments.length), idx + 1),
          totalChunks: Math.max(1, sessionObj.segments.length),
          spokenWords,
          totalWords: sessionObj.totalWords,
          paused: readAloudPausedRef.current,
          status: readAloudPausedRef.current ? 'paused' : status,
          currentSnippet:
            status === 'waiting_ai'
              ? 'La voz alcanzó a la IA · esperando siguiente oración…'
              : snippetFor(idx),
          isLiveStream: sessionObj.isLiveStream,
          remainingSec,
        });
      };

      void (async () => {
        try {
          let i = 0;
          let pendingLocalFrac = 0;
          while (mySeq === readAloudSeqRef.current) {
            await waitIfPaused();
            if (mySeq !== readAloudSeqRef.current) return;

            const seekTarget = readAloudSeekTargetRef.current as {
              idx: number;
              localFrac: number;
            } | null;
            if (seekTarget !== null) {
              readAloudSeekTargetRef.current = null;
              i = Math.max(0, Math.min(Math.max(0, sessionObj.segments.length - 1), seekTarget.idx));
              pendingLocalFrac = seekTarget.localFrac;
            }

            if (i >= sessionObj.segments.length) {
              if (!liveTtsGeneratingRef.current) break;
              // Sincronización: si la voz alcanzó a la IA, esperar sin cortarse hasta la siguiente oración
              if (callActiveRef.current) setCallPhase('thinking');
              updateLiveProg(Math.max(0, sessionObj.segments.length - 1), 1, 'waiting_ai');
              await waitForMoreSegments();
              continue;
            }

            sessionObj.currentIdx = i;
            const seg = sessionObj.segments[i];
            const startFrac = pendingLocalFrac;
            pendingLocalFrac = 0;

            updateLiveProg(i, startFrac, 'loading');
            // Ventana deslizante de precarga: hasta 2 frases por delante
            const urlP = getOrPrefetch(i);
            if (i + 1 < sessionObj.segments.length) void getOrPrefetch(i + 1);
            if (i + 2 < sessionObj.segments.length) void getOrPrefetch(i + 2);

            const audioUrl = await urlP;
            await waitIfPaused();
            if (mySeq !== readAloudSeqRef.current) return;
            if (readAloudSeekTargetRef.current !== null) continue;

            if (callActiveRef.current) setCallPhase('speaking');
            updateLiveProg(i, startFrac, 'playing');
            const playbackRate = Math.max(0.5, Math.min(2.0, readAloudRateRef.current || 1.0));

            if (audioUrl) {
              const ok = await soundEngine.playUrlAsyncWithProgress(
                audioUrl,
                playbackRate,
                (frac, _curSec, durSec) => {
                  if (durSec && durSec > 0.15) {
                    recordSessionChunkDuration(sessionObj, i, durSec);
                  }
                  if (readAloudSeekTargetRef.current !== null) return;
                  updateLiveProg(i, frac, 'playing');
                },
                startFrac,
              );
              if (mySeq !== readAloudSeqRef.current) return;
              if (readAloudSeekTargetRef.current !== null) continue;
              if (!ok) {
                await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
              }
            } else {
              await soundEngine.speakSegmentFallbackAsync(seg.text, playbackRate, seg.lang);
            }
            if (mySeq !== readAloudSeqRef.current) return;
            if (readAloudSeekTargetRef.current !== null) continue;
            updateLiveProg(i, 1, 'playing');
            i += 1;
          }
        } finally {
          if (mySeq === readAloudSeqRef.current) {
            readAloudSessionRef.current = null;
            readAloudSeekTargetRef.current = null;
            liveTtsGeneratingRef.current = false;
            setTtsScrubHover(null);
            setReadAloudProgress(null);
            if (callActiveRef.current && !busyRef.current) {
              setCallPhase(
                callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
              );
            }
          }
        }
      })();
      void langMode;
    },
    [options.muted, options.voiceVolume, stopReadAloud],
  );
  startLiveTtsRef.current = startLiveStreamingReadAloud;

  const appendLiveReadAloudSentence = useCallback((rawText: string, langMode: AiLanguageMode) => {
    const sess = readAloudSessionRef.current;
    if (!sess || !liveTtsGeneratingRef.current) return;
    const clean = sanitizeTextForSpeech(annotatedToPlainKanji(rawText));
    if (!clean) return;
    const segs =
      langMode === 'es_only'
        ? splitLongChunk(clean, 160).map((t) => ({ text: t, lang: 'es' as TtsLang }))
        : langMode === 'jp_only'
          ? splitLongChunk(clean, 160).map((t) => ({ text: t, lang: 'ja' as TtsLang }))
          : splitBilingualSegments(clean, 'ja');
    if (segs.length === 0) return;
    for (const s of segs) {
      const w = Math.max(1, s.text.length);
      sess.prefixChars.push(sess.totalChars);
      sess.weights.push(w);
      sess.segments.push(s);
      sess.measuredSecAt1x.push(null);
      sess.totalChars += w;
    }
    sess.totalWords += Math.max(1, countBilingualWords(clean));
    if (liveTtsNotifyResolverRef.current) {
      const r = liveTtsNotifyResolverRef.current;
      liveTtsNotifyResolverRef.current = null;
      r();
    }
  }, []);

  const finishLiveReadAloudStream = useCallback(() => {
    liveTtsGeneratingRef.current = false;
    const sess = readAloudSessionRef.current;
    if (sess) {
      sess.isLiveStream = false;
      const remSec = estimateSessionRemainingSec(
        sess,
        sess.currentIdx,
        sess.lastSegFrac,
        readAloudRateRef.current,
      );
      setReadAloudProgress((prev) =>
        prev && prev.msgId === sess.msgId
          ? {
              ...prev,
              isLiveStream: false,
              totalChunks: Math.max(1, sess.segments.length),
              totalWords: sess.totalWords,
              remainingSec: remSec,
            }
          : prev,
      );
    }
    if (liveTtsNotifyResolverRef.current) {
      const r = liveTtsNotifyResolverRef.current;
      liveTtsNotifyResolverRef.current = null;
      r();
    }
  }, []);

  const resetStreamingAndVoice = useCallback(() => {
    speechSessionSeqRef.current += 1;
    activeTurnSeqRef.current += 1;
    userStoppedLongGenRef.current = false;
    skipResearchToAnswerRef.current = false;
    if (activeStreamAbortRef.current) {
      activeStreamAbortRef.current.abort();
      activeStreamAbortRef.current = null;
    }
    speechQueueRef.current = [];
    speechDrainingRef.current = false;
    busyRef.current = false;
    setBusy(false);
    setStreamingMsgId(null);
    setGenProgress(null);
    setResearchProgress(null);
    stopReadAloud();
  }, [stopReadAloud]);

  const flashCallNotice = useCallback((msg: string, ms = 2600) => {
    setCallMicNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setCallMicNotice((curr) => (curr === msg ? '' : curr));
    }, ms);
  }, []);

  const drainSpeechQueue = useCallback(
    async (isCall: boolean, mySeq: number) => {
      if (speechDrainingRef.current) return;
      speechDrainingRef.current = true;
      try {
        while (speechQueueRef.current.length > 0) {
          if (mySeq !== speechSessionSeqRef.current) return;
          const nextItem = speechQueueRef.current.shift()!;
          if (isCall && callActiveRef.current) {
            setCallPhase('ai_speaking');
            bumpSttStreamGen();
          }
          const cfg = aiConfigRef.current;
          const url = await nextItem.urlPromise;
          if (mySeq !== speechSessionSeqRef.current) return;
          if (url && !options.muted && options.voiceVolume > 0.01) {
            const playbackRate =
              cfg.voiceProvider === 'native'
                ? Math.max(0.5, Math.min(1.8, cfg.speechRate))
                : 1;
            await soundEngine.playUrlAsync(url, playbackRate);
          } else {
            await soundEngine.speakTextAsync(nextItem.text, cfg.speechRate, {
              lang: nextItem.lang,
              defaultLang: nextItem.defaultLang,
              cancelPrevious: false,
            });
          }
        }
      } finally {
        speechDrainingRef.current = false;
        // Enfriamiento post-voz para que el eco de los altavoces no reactive el micrófono ni los subtítulos
        echoCooldownUntilRef.current = performance.now() + 500;
        screenSubAiCooldownUntilRef.current = Date.now() + 550;
        if (
          isCall &&
          mySeq === speechSessionSeqRef.current &&
          callActiveRef.current &&
          !busyRef.current
        ) {
          setCallPhase(callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle');
        }
      }
    },
    [bumpSttStreamGen, options.muted, options.voiceVolume],
  );

  const enqueueSpeechSentence = useCallback(
    (
      plainText: string,
      isCall: boolean,
      mySeq: number,
      opts?: { lang?: 'auto' | TtsLang; defaultLang?: TtsLang },
    ) => {
      const clean = plainText.trim();
      if (!clean || options.muted || options.voiceVolume <= 0.01) return;
      if (mySeq !== speechSessionSeqRef.current) return;
      const cfg = aiConfigRef.current;
      const reqLang = opts?.lang ?? 'ja';
      const defaultLang = opts?.defaultLang ?? 'ja';
      const prefetchLang: TtsLang =
        reqLang === 'auto'
          ? /[\u3040-\u30ff\u4e00-\u9faf]/.test(clean) &&
            !/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}/.test(clean)
            ? 'ja'
            : defaultLang
          : reqLang;
      const isMono =
        reqLang !== 'auto' ||
        !(/[\u3040-\u30ff\u4e00-\u9faf]/.test(clean) && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(clean));
      const urlPromise = !isMono
        ? Promise.resolve(null)
        : cfg.voiceProvider !== 'native'
          ? synthesizeAiSpeech(cfg, clean).then(
              (u) => u ?? soundEngine.prefetchTts(clean, prefetchLang),
            )
          : soundEngine.prefetchTts(clean, prefetchLang);
      speechQueueRef.current.push({ text: clean, lang: reqLang, defaultLang, urlPromise });
      void drainSpeechQueue(isCall, mySeq);
    },
    [drainSpeechQueue, options.muted, options.voiceVolume],
  );

  const speakTutorText = useCallback(
    async (
      annotatedText: string,
      translationEs?: string,
      onDone?: () => void,
    ) => {
      const plain = annotatedToPlainKanji(annotatedText);
      if (!plain && !translationEs?.trim()) {
        onDone?.();
        return;
      }
      const cfg = aiConfigRef.current;
      resetStreamingAndVoice();
      const mySeq = speechSessionSeqRef.current;
      if (callActiveRef.current) {
        bumpSttStreamGen();
        setCallPhase('ai_speaking');
      }

      const speakOne = async (txt: string, lang: 'auto' | TtsLang, defaultLang: TtsLang) => {
        if (mySeq !== speechSessionSeqRef.current) return;
        if (!txt.trim() || options.muted || options.voiceVolume <= 0.01) return;
        const canNeural =
          cfg.voiceProvider !== 'native' && lang === 'ja';
        if (canNeural) {
          const customUrl = await synthesizeAiSpeech(cfg, txt);
          if (mySeq !== speechSessionSeqRef.current) return;
          if (customUrl) {
            const ok = await soundEngine.playUrlAsync(customUrl, 1);
            if (ok || mySeq !== speechSessionSeqRef.current) return;
          }
        }
        if (mySeq !== speechSessionSeqRef.current) return;
        await soundEngine.speakTextAsync(txt, cfg.speechRate, {
          lang,
          defaultLang,
          cancelPrevious: false,
        });
      };

      try {
        if (cfg.languageMode === 'es_only') {
          await speakOne(plain, 'auto', 'es');
        } else if (cfg.languageMode === 'mixed') {
          if (plain) await speakOne(plain, 'auto', 'ja');
          if (mySeq !== speechSessionSeqRef.current) return;
          if (translationEs?.trim()) await speakOne(translationEs.trim(), 'es', 'es');
        } else {
          await speakOne(plain, 'ja', 'ja');
        }
      } finally {
        echoCooldownUntilRef.current = performance.now() + 500;
        screenSubAiCooldownUntilRef.current = Date.now() + 550;
        if (
          mySeq === speechSessionSeqRef.current &&
          callActiveRef.current &&
          !busyRef.current
        ) {
          setCallPhase(callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle');
        }
        onDone?.();
      }
    },
    [bumpSttStreamGen, options.muted, options.voiceVolume, resetStreamingAndVoice],
  );

  const showCameraNotice = useCallback((msg: string) => {
    setCallCameraNotice(msg);
    if (cameraNoticeTimerRef.current !== null) {
      window.clearTimeout(cameraNoticeTimerRef.current);
    }
    cameraNoticeTimerRef.current = window.setTimeout(() => {
      cameraNoticeTimerRef.current = null;
      setCallCameraNotice('');
    }, 5500);
  }, []);

  const stopCameraResources = useCallback(() => {
    cameraAttemptSeqRef.current += 1;
    if (cameraNoticeTimerRef.current !== null) {
      window.clearTimeout(cameraNoticeTimerRef.current);
      cameraNoticeTimerRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    callCameraOnRef.current = false;
    setCallCameraOn(false);
    setCallCameraExpanded(false);
    setCallCameraNotice('');
  }, []);

  const startCallCamera = useCallback(
    async (preferredDeviceId?: string) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        showCameraNotice('Tu dispositivo no permite acceso a la cámara.');
        return;
      }
      const seq = ++cameraAttemptSeqRef.current;
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        cameraStreamRef.current = null;
      }
      try {
        const videoConstraints: MediaTrackConstraints = preferredDeviceId
          ? {
              deviceId: { exact: preferredDeviceId },
              width: { ideal: 640 },
              height: { ideal: 480 },
            }
          : {
              facingMode: 'user',
              width: { ideal: 640 },
              height: { ideal: 480 },
            };
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
        if (seq !== cameraAttemptSeqRef.current || !callActiveRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        callCameraOnRef.current = true;
        sessionPromptRef.current = null;
        setCallCameraNotice('');
        setCallCameraOn(true);

        const activeTrack = stream.getVideoTracks()[0];
        const activeId = activeTrack?.getSettings?.().deviceId || preferredDeviceId || '';
        if (activeId) setCallCameraDeviceId(activeId);

        if (navigator.mediaDevices.enumerateDevices) {
          try {
            const list = await navigator.mediaDevices.enumerateDevices();
            if (seq === cameraAttemptSeqRef.current) {
              setCallCameraDevices(list.filter((d) => d.kind === 'videoinput'));
            }
          } catch {
            // Ignorar si no se pueden listar cámaras
          }
        }
      } catch (err) {
        if (seq !== cameraAttemptSeqRef.current) return;
        callCameraOnRef.current = false;
        setCallCameraOn(false);
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          showCameraNotice('Permiso de cámara denegado · la llamada de voz sigue activa.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          showCameraNotice('No se encontró ninguna cámara conectada.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          showCameraNotice('La cámara está siendo usada por otra aplicación.');
        } else {
          showCameraNotice('No se pudo abrir la cámara · la llamada de voz sigue activa.');
        }
      }
    },
    [showCameraNotice],
  );

  const toggleCallCamera = useCallback(() => {
    soundEngine.playHover();
    if (callCameraOnRef.current) {
      stopCameraResources();
      sessionPromptRef.current = null;
    } else {
      void startCallCamera(callCameraDeviceId || undefined);
    }
  }, [callCameraDeviceId, startCallCamera, stopCameraResources]);

  const cycleCallCamera = useCallback(() => {
    if (callCameraDevices.length < 2) return;
    soundEngine.playHover();
    const curIdx = callCameraDevices.findIndex((d) => d.deviceId === callCameraDeviceId);
    const nextIdx = (curIdx + 1) % callCameraDevices.length;
    const nextId = callCameraDevices[nextIdx]?.deviceId;
    if (nextId) {
      void startCallCamera(nextId);
    }
  }, [callCameraDeviceId, callCameraDevices, startCallCamera]);

  const captureCameraFrame = useCallback(async (): Promise<{
    base64: string;
    mimeType: string;
  } | null> => {
    if (!callCameraOnRef.current) return null;
    return captureLiveTrackFrame(cameraStreamRef.current, cameraVideoRef.current, cameraCanvasRef, 512);
  }, []);

  const showScreenNotice = useCallback((msg: string) => {
    setCallScreenNotice(msg);
    if (screenNoticeTimerRef.current !== null) {
      window.clearTimeout(screenNoticeTimerRef.current);
    }
    screenNoticeTimerRef.current = window.setTimeout(() => {
      screenNoticeTimerRef.current = null;
      setCallScreenNotice('');
    }, 6000);
  }, []);

  const abortSubtitleRefiner = useCallback(() => {
    subtitleRefineGenRef.current += 1;
    if (subtitleRefineAbortRef.current) {
      subtitleRefineAbortRef.current.abort();
      subtitleRefineAbortRef.current = null;
    }
    setScreenSubRefining(false);
  }, []);

  const mergeAndSyncScreenContext = useCallback(
    (newWords: string[] = [], recentLinesOverride?: string[]) => {
      if (newWords.length > 0) {
        const merged: string[] = [];
        const seen = new Set<string>();
        for (const rawW of [...newWords, ...screenContextWordsRef.current]) {
          const w = rawW.trim();
          if (!w || w.length > 20 || seen.has(w)) continue;
          seen.add(w);
          merged.push(w);
          if (merged.length >= 24) break;
        }
        screenContextWordsRef.current = merged;
      }
      const recentLines = (recentLinesOverride ?? screenSubHistoryRef.current).slice(-3);
      void updateLocalSttScreenContext({
        contextWords: screenContextWordsRef.current,
        recentLines,
      });
    },
    [],
  );

  const recordRecentScreenSubText = useCallback((rawText: string) => {
    const clean = rawText.trim();
    if (!clean) return;
    const now = Date.now();
    const pruned = recentScreenSubEntriesRef.current.filter((e) => now - e.at <= 12000);
    const last = pruned[pruned.length - 1];
    if (last && last.text === clean && now - last.at < 2000) {
      last.at = now;
    } else {
      pruned.push({ text: clean, at: now });
    }
    recentScreenSubEntriesRef.current = pruned.slice(-16);
  }, []);

  const stopSystemEchoRefCapture = useCallback(() => {
    sysEchoRefGenRef.current += 1;
    sysEchoRefAccumRef.current = [];
    sysEchoRefQueueRef.current = [];
    sysEchoRefSendingRef.current = false;
    sysEchoRefWasLoudRef.current = false;
    if (sysEchoRefProcRef.current) {
      try {
        sysEchoRefProcRef.current.onaudioprocess = null;
        sysEchoRefProcRef.current.disconnect();
      } catch {
        // Ignorar
      }
      sysEchoRefProcRef.current = null;
    }
    if (sysEchoRefMuteGainRef.current) {
      try {
        sysEchoRefMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      sysEchoRefMuteGainRef.current = null;
    }
    if (sysEchoRefCtxRef.current) {
      sysEchoRefCtxRef.current.close().catch(() => {});
      sysEchoRefCtxRef.current = null;
    }
    if (sysEchoRefOwnsStreamRef.current && sysEchoRefStreamRef.current) {
      sysEchoRefStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignorar
        }
      });
    }
    sysEchoRefStreamRef.current = null;
    sysEchoRefOwnsStreamRef.current = false;
    void resetSttStream('sys_ref');
  }, []);

  const startSystemEchoRefCapture = useCallback(
    async (existingStream?: MediaStream | null) => {
      stopSystemEchoRefCapture();
      const myGen = sysEchoRefGenRef.current;
      if (!callActiveRef.current || callScreenSubsOnRef.current) return;

      let refStream: MediaStream | null = null;
      let ownsStream = false;

      const candidate =
        existingStream && existingStream.getAudioTracks().length > 0
          ? existingStream
          : screenStreamRef.current && screenStreamRef.current.getAudioTracks().length > 0
            ? screenStreamRef.current
            : null;

      if (candidate) {
        refStream = candidate;
        ownsStream = false;
      } else if (
        window.sumikotoAPI?.isDesktop &&
        navigator.mediaDevices?.getDisplayMedia
      ) {
        try {
          const allowed = await window.sumikotoAPI.canSilentSystemLoopback?.();
          if (!allowed || myGen !== sysEchoRefGenRef.current || !callActiveRef.current || callScreenSubsOnRef.current) {
            return;
          }
          const raw = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: 16 },
              height: { ideal: 16 },
              frameRate: { ideal: 1, max: 2 },
            },
            audio: true,
          });
          // Detener de inmediato las pistas de video para evitar borde amarillo/consumo GPU en Windows WGC
          raw.getVideoTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignorar
            }
          });
          if (
            myGen !== sysEchoRefGenRef.current ||
            !callActiveRef.current ||
            callScreenSubsOnRef.current ||
            !raw.getAudioTracks().some((t) => t.readyState === 'live')
          ) {
            raw.getTracks().forEach((t) => {
              try {
                t.stop();
              } catch {
                // Ignorar
              }
            });
            return;
          }
          refStream = raw;
          ownsStream = true;
        } catch {
          return;
        }
      }

      if (!refStream || myGen !== sysEchoRefGenRef.current || !callActiveRef.current || callScreenSubsOnRef.current) {
        if (ownsStream && refStream) {
          refStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignorar
            }
          });
        }
        return;
      }

      const audioTracks = refStream.getAudioTracks().filter((t) => t.readyState === 'live');
      if (audioTracks.length === 0) {
        if (ownsStream) {
          refStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignorar
            }
          });
        }
        return;
      }

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        const source = audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        const muteGain = audioCtx.createGain();
        muteGain.gain.value = 0; // Cero audio duplicado por parlantes
        source.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(audioCtx.destination);

        sysEchoRefStreamRef.current = refStream;
        sysEchoRefOwnsStreamRef.current = ownsStream;
        sysEchoRefCtxRef.current = audioCtx;
        sysEchoRefProcRef.current = processor;
        sysEchoRefMuteGainRef.current = muteGain;

        const TARGET_CHUNK = 4096; // 256 ms a 16 kHz

        const drainSysEchoRef = async () => {
          if (sysEchoRefSendingRef.current) return;
          sysEchoRefSendingRef.current = true;
          try {
            while (
              sysEchoRefQueueRef.current.length > 0 &&
              myGen === sysEchoRefGenRef.current &&
              callActiveRef.current &&
              !callScreenSubsOnRef.current
            ) {
              const chunk = sysEchoRefQueueRef.current.shift();
              if (!chunk) continue;
              const b64 = int16ToBase64(chunk);
              await pushSttStreamChunk(b64, 'mixed', false, 'sys_ref');
            }
          } finally {
            sysEchoRefSendingRef.current = false;
          }
        };

        processor.onaudioprocess = (ev) => {
          if (
            myGen !== sysEchoRefGenRef.current ||
            !callActiveRef.current ||
            callScreenSubsOnRef.current
          ) {
            return;
          }
          const ch = ev.inputBuffer.getChannelData(0);
          const resampled = downsampleFloat32ToInt16(ch, audioCtx.sampleRate, 16000);
          for (let i = 0; i < resampled.length; i += 1) {
            sysEchoRefAccumRef.current.push(resampled[i]);
          }
          if (sysEchoRefAccumRef.current.length >= TARGET_CHUNK) {
            const slice = Int16Array.from(sysEchoRefAccumRef.current.splice(0, TARGET_CHUNK));
            let sumSq = 0;
            for (let i = 0; i < slice.length; i += 1) {
              const v = slice[i] / 32768;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / slice.length);
            if (rms < 0.0018) {
              if (!sysEchoRefWasLoudRef.current) {
                return;
              }
              sysEchoRefWasLoudRef.current = false;
            } else {
              sysEchoRefWasLoudRef.current = true;
            }
            while (sysEchoRefQueueRef.current.length >= 2) {
              sysEchoRefQueueRef.current.shift();
            }
            sysEchoRefQueueRef.current.push(slice);
            void drainSysEchoRef();
          }
        };
      } catch {
        stopSystemEchoRefCapture();
      }
    },
    [stopSystemEchoRefCapture],
  );

  const stopScreenAudioCapture = useCallback(() => {
    screenSubGenRef.current += 1;
    abortSubtitleRefiner();
    screenPcmAccumRef.current = [];
    screenPcmQueueRef.current = [];
    screenPcmSendingRef.current = false;
    if (screenPcmProcRef.current) {
      try {
        screenPcmProcRef.current.onaudioprocess = null;
        screenPcmProcRef.current.disconnect();
      } catch {
        // Ignorar
      }
      screenPcmProcRef.current = null;
    }
    if (screenPcmMuteGainRef.current) {
      try {
        screenPcmMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      screenPcmMuteGainRef.current = null;
    }
    if (screenAudioCtxRef.current) {
      screenAudioCtxRef.current.close().catch(() => {});
      screenAudioCtxRef.current = null;
    }
    setScreenSubListeningLive(false);
    setScreenSubRefining(false);
    setScreenSubRefined(false);
    void resetSttStream('screen_sub');
  }, [abortSubtitleRefiner]);

  const cancelScreenObservation = useCallback(() => {
    if (screenObsCaptureTimerRef.current !== null) {
      window.clearInterval(screenObsCaptureTimerRef.current);
      screenObsCaptureTimerRef.current = null;
    }
    if (screenObsClockTimerRef.current !== null) {
      window.clearInterval(screenObsClockTimerRef.current);
      screenObsClockTimerRef.current = null;
    }
    screenObsActiveRef.current = false;
    screenObsFinishingRef.current = false;
    screenObsGoalRef.current = '';
    screenObsStartedAtRef.current = 0;
    screenObsTargetSecRef.current = null;
    screenObsFramesRef.current = [];
    screenObsLastLumaRef.current = null;
    screenObsLastPushAtRef.current = 0;
    setScreenObsActive(false);
    setScreenObsElapsedSec(0);
    setScreenObsTargetSec(null);
    setScreenObsFramesCount(0);
    setScreenObsPickerOpen(false);
  }, []);

  const captureObservationFrame = useCallback(async (forceKeep = false) => {
    if (!callScreenOnRef.current) return;
    const frame = await captureLiveTrackFrame(
      screenStreamRef.current,
      screenVideoRef.current,
      screenObsCanvasRef,
      640,
      { quality: 0.72, lumaScratchRef: screenObsLumaCanvasRef },
    );
    if (!frame) return;
    const now = Date.now();
    const elapsedSec = Math.max(0, (now - screenObsStartedAtRef.current) / 1000);
    const visualDiff = hasLumaChanged(screenObsLastLumaRef.current, frame.luma ?? null, 6);
    const heartbeatDue = now - screenObsLastPushAtRef.current >= 8000;
    if (!forceKeep && screenObsFramesRef.current.length > 0 && !visualDiff && !heartbeatDue) {
      return;
    }
    if (frame.luma) screenObsLastLumaRef.current = frame.luma;
    screenObsLastPushAtRef.current = now;
    const nextList = thinCapturedMoments(
      [
        ...screenObsFramesRef.current,
        {
          elapsedSec,
          dataUrl: `data:${frame.mimeType};base64,${frame.base64}`,
          luma: frame.luma ?? null,
        },
      ],
      140,
    );
    screenObsFramesRef.current = nextList;
    setScreenObsFramesCount(nextList.length);
  }, []);

  const finishScreenObservationAndAnalyze = useCallback(
    async (stopUserText?: string) => {
      if (!screenObsActiveRef.current || screenObsFinishingRef.current) return;
      screenObsFinishingRef.current = true;
      const goal = screenObsGoalRef.current || 'Analiza lo que hice en la pantalla paso a paso.';
      const startedAt = screenObsStartedAtRef.current || Date.now();
      const totalDurationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      try {
        await captureObservationFrame(true);
      } catch {
        // Usar las capturas ya acumuladas
      }
      const frames = [...screenObsFramesRef.current];
      cancelScreenObservation();
      if (frames.length === 0) {
        flashCallNotice('No se pudieron capturar fotogramas de la pantalla.');
        return;
      }
      setCallPhase('thinking');
      const storyboards = await buildObservationStoryboards(
        frames,
        totalDurationSec,
        modelQuotaRef.current.isLocal,
      );
      if (storyboards.images.length === 0) {
        flashCallNotice('No se pudo preparar la secuencia visual para analizar.');
        return;
      }
      const promptText =
        stopUserText?.trim() ||
        `Terminé la observación de ${formatElapsedClock(totalDurationSec)}. Analiza todo lo que hice paso a paso.`;
      await sendTurnRef.current?.({
        kind: 'call',
        userText: promptText,
        demoMode: !isAiConfigReady(aiConfigRef.current),
        overrideImages: storyboards.images,
        observationMeta: {
          goal,
          durationSec: totalDurationSec,
          timestamps: storyboards.selectedTimestamps,
          gridCount: storyboards.images.length,
        },
      });
    },
    [cancelScreenObservation, captureObservationFrame, flashCallNotice],
  );
  finishScreenObservationRef.current = finishScreenObservationAndAnalyze;

  const startScreenObservation = useCallback(
    (durationSec: number | null, goalText: string) => {
      if (!callScreenOnRef.current || !callActiveRef.current) {
        flashCallNotice('Primero comparte tu pantalla para que la IA pueda observarla.');
        return false;
      }
      cancelScreenObservation();
      const safeDur =
        typeof durationSec === 'number' && Number.isFinite(durationSec)
          ? Math.max(5, Math.min(900, Math.round(durationSec)))
          : null;
      screenObsActiveRef.current = true;
      screenObsGoalRef.current =
        goalText.trim() || 'Analiza lo que hago en pantalla paso a paso y dime cómo mejorar.';
      screenObsStartedAtRef.current = Date.now();
      screenObsTargetSecRef.current = safeDur;
      screenObsFramesRef.current = [];
      screenObsLastLumaRef.current = null;
      screenObsLastPushAtRef.current = 0;
      setScreenObsActive(true);
      setScreenObsElapsedSec(0);
      setScreenObsTargetSec(safeDur);
      setScreenObsFramesCount(0);
      setScreenObsPickerOpen(false);

      void captureObservationFrame(true);
      screenObsCaptureTimerRef.current = window.setInterval(() => {
        if (!screenObsActiveRef.current || !callScreenOnRef.current) {
          cancelScreenObservation();
          return;
        }
        void captureObservationFrame(false);
      }, 1800);
      screenObsClockTimerRef.current = window.setInterval(() => {
        if (!screenObsActiveRef.current) return;
        const elapsed = Math.floor((Date.now() - screenObsStartedAtRef.current) / 1000);
        setScreenObsElapsedSec(elapsed);
        const target = screenObsTargetSecRef.current;
        if (target !== null && elapsed >= target && !screenObsFinishingRef.current) {
          void finishScreenObservationRef.current?.();
        }
      }, 1000);
      return true;
    },
    [cancelScreenObservation, captureObservationFrame, flashCallNotice],
  );

  const persistSubtitleSessionsDebounced = useCallback(
    (next: SubtitleHistorySession[]) => {
      subtitleSessionsRef.current = next;
      setSubtitleSessions(next);
      if (subSaveTimerRef.current !== null) {
        window.clearTimeout(subSaveTimerRef.current);
      }
      const profileId = activeProfile?.id;
      subSaveTimerRef.current = window.setTimeout(() => {
        subSaveTimerRef.current = null;
        void saveSubtitleHistory(subtitleSessionsRef.current, profileId);
      }, 500);
    },
    [activeProfile?.id],
  );

  const appendPersistedSubtitleLine = useCallback(
    (textJa: string) => {
      const clean = textJa.trim();
      if (!clean) return;
      const nowIso = new Date().toISOString();
      const prev = subtitleSessionsRef.current;
      let targetId = activeSubSessionIdRef.current;
      let next: SubtitleHistorySession[];
      if (targetId && prev.some((s) => s.id === targetId)) {
        next = prev.map((s) => {
          if (s.id !== targetId) return s;
          if (s.lines[s.lines.length - 1]?.textJa === clean) return s;
          return {
            ...s,
            updatedAt: nowIso,
            lines: [
              ...s.lines.slice(-1499),
              {
                id: `sl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                textJa: clean,
                capturedAt: nowIso,
              },
            ],
          };
        });
      } else {
        targetId = `subsess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        activeSubSessionIdRef.current = targetId;
        const srcName = callScreenSources.find((s) => s.id === callScreenSourceId)?.name;
        const dateLabel = new Intl.DateTimeFormat('es-ES', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date());
        const newSession: SubtitleHistorySession = {
          id: targetId,
          title: srcName ? `${srcName.slice(0, 28)} · ${dateLabel}` : `Subtítulos · ${dateLabel}`,
          createdAt: nowIso,
          updatedAt: nowIso,
          sourceLabel: srcName,
          lines: [
            {
              id: `sl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              textJa: clean,
              capturedAt: nowIso,
            },
          ],
        };
        next = [newSession, ...prev].slice(0, 60);
      }
      persistSubtitleSessionsDebounced(next);
    },
    [callScreenSourceId, callScreenSources, persistSubtitleSessionsDebounced],
  );

  const syncPersistedSubtitleRefine = useCallback(
    (oldText: string, newText: string | null) => {
      const targetId = activeSubSessionIdRef.current;
      if (!targetId) return;
      const prev = subtitleSessionsRef.current;
      let changed = false;
      const next = prev.map((s) => {
        if (s.id !== targetId) return s;
        const idx = [...s.lines].map((l) => l.textJa).lastIndexOf(oldText);
        if (idx < 0) return s;
        changed = true;
        if (newText === null) {
          const copy = [...s.lines];
          copy.splice(idx, 1);
          return { ...s, updatedAt: new Date().toISOString(), lines: copy };
        }
        const copy = [...s.lines];
        copy[idx] = { ...copy[idx], textJa: newText, refined: true };
        return { ...s, updatedAt: new Date().toISOString(), lines: copy };
      });
      if (changed) {
        persistSubtitleSessionsDebounced(next);
      }
    },
    [persistSubtitleSessionsDebounced],
  );

  const allVocabCardsForSub = useMemo(() => {
    const out: PracticeCard[] = [...builtinCards];
    for (const d of customDecks) out.push(...d.cards);
    return out;
  }, [builtinCards, customDecks]);

  const stopScreenShareResources = useCallback(() => {
    screenAttemptSeqRef.current += 1;
    cancelScreenObservation();
    stopSystemEchoRefCapture();
    stopScreenAudioCapture();
    activeSubSessionIdRef.current = null;
    if (screenNoticeTimerRef.current !== null) {
      window.clearTimeout(screenNoticeTimerRef.current);
      screenNoticeTimerRef.current = null;
    }
    if (screenSubCopyTimerRef.current !== null) {
      window.clearTimeout(screenSubCopyTimerRef.current);
      screenSubCopyTimerRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    callScreenOnRef.current = false;
    callScreenSubsOnRef.current = false;
    screenContextWordsRef.current = [];
    lastScreenScanLumaRef.current = null;
    lastScreenRefineAtRef.current = 0;
    screenSubHistoryRef.current = [];
    screenSubCurrentRef.current = null;
    setCallScreenOn(false);
    setCallScreenExpanded(false);
    setCallScreenHasAudio(false);
    setCallScreenSubsOn(false);
    setCallScreenNotice('');
    setScreenSubCurrent(null);
    setScreenSubHistory([]);
    setScreenSubViewOffset(0);
    setScreenSubRefining(false);
    setScreenSubRefined(false);
    setScreenSubCopied(false);
    setCallSubOverlayOn(false);
    void updateLocalSttScreenContext({ contextWords: [], recentLines: [] });
    void window.sumikotoAPI?.setSubtitleOverlayVisible?.(false);
    if (callActiveRef.current && callMicLiveRef.current && !localSttFallbackRef.current) {
      void startSystemEchoRefCapture();
    }
  }, [cancelScreenObservation, startSystemEchoRefCapture, stopScreenAudioCapture, stopSystemEchoRefCapture]);

  const startScreenAudioCapture = useCallback(
    (stream: MediaStream) => {
      stopSystemEchoRefCapture();
      stopScreenAudioCapture();
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        callScreenSubsOnRef.current = false;
        setCallScreenSubsOn(false);
        showScreenNotice(
          'Esta pantalla no incluye audio del sistema · comparte con audio activado para subtítulos JP.',
        );
        return;
      }
      try {
        const audioOnlyStream = new MediaStream(audioTracks);
        const audioCtx = new AudioContext();
        screenAudioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(audioOnlyStream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        const muteGain = audioCtx.createGain();
        muteGain.gain.value = 0; // Cero eco doble en los altavoces
        screenPcmProcRef.current = processor;
        screenPcmMuteGainRef.current = muteGain;
        source.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(audioCtx.destination);
        const myGen = screenSubGenRef.current;
        const TARGET_CHUNK = 4096;

        const drainScreenPcm = async () => {
          if (screenPcmSendingRef.current) return;
          screenPcmSendingRef.current = true;
          try {
            while (
              screenPcmQueueRef.current.length > 0 &&
              myGen === screenSubGenRef.current &&
              callScreenSubsOnRef.current &&
              callActiveRef.current
            ) {
              const chunk = screenPcmQueueRef.current.shift();
              if (!chunk) continue;
              const b64 = int16ToBase64(chunk);
              const res = await pushSttStreamChunk(b64, 'jp_only', false, 'screen_sub');
              if (myGen !== screenSubGenRef.current || !callScreenSubsOnRef.current) break;
              if (!res) {
                callScreenSubsOnRef.current = false;
                setCallScreenSubsOn(false);
                showScreenNotice('Subtítulos JP no disponibles · no se detectó faster-whisper.');
                break;
              }
              if (res.state === 'hearing_words' && res.partial_text) {
                recordRecentScreenSubText(res.partial_text);
                setScreenSubListeningLive(true);
                setScreenSubViewOffset(0);
                setScreenSubRefined(false);
                screenSubCurrentRef.current = { text: res.partial_text, isFinal: false };
                setScreenSubCurrent({ text: res.partial_text, isFinal: false });
              } else if (res.state === 'final' && res.text) {
                const finalText = res.text.trim();
                setScreenSubListeningLive(false);
                if (finalText) {
                  recordRecentScreenSubText(finalText);
                  const prevLinesBeforeFinal = screenSubHistoryRef.current.slice(-2);
                  const nextHistory =
                    screenSubHistoryRef.current[screenSubHistoryRef.current.length - 1] === finalText
                      ? screenSubHistoryRef.current
                      : [...screenSubHistoryRef.current.slice(-5), finalText];
                  screenSubHistoryRef.current = nextHistory;
                  screenSubCurrentRef.current = { text: finalText, isFinal: true };
                  setScreenSubViewOffset(0);
                  setScreenSubRefined(false);
                  setScreenSubCurrent({ text: finalText, isFinal: true });
                  setScreenSubHistory(nextHistory);
                  appendPersistedSubtitleLine(finalText);
                  mergeAndSyncScreenContext([], nextHistory);

                  // Refinamiento visual en segundo plano (0 ms de retraso al mostrar Whisper)
                  const cfgNow = aiConfigRef.current;
                  if (
                    callScreenAiContextOnRef.current &&
                    isAiConfigReady(cfgNow) &&
                    !busyRef.current &&
                    callActiveRef.current
                  ) {
                    abortSubtitleRefiner();
                    const refineCtrl = new AbortController();
                    subtitleRefineAbortRef.current = refineCtrl;
                    const myRefineGen = subtitleRefineGenRef.current;
                    setScreenSubRefining(true);
                    void (async () => {
                      try {
                        let frame: { base64: string; mimeType: string; luma?: Uint8Array | null } | null = null;
                        if (callScreenOnRef.current && !screenVisionUnsupportedRef.current) {
                          const readEsNow = callScreenReadEsSubsOnRef.current;
                          frame = await captureLiveTrackFrame(
                            screenStreamRef.current,
                            screenVideoRef.current,
                            screenCanvasRef,
                            readEsNow ? 768 : 512,
                            {
                              quality: readEsNow ? 0.78 : 0.72,
                              lumaScratchRef: screenLumaCanvasRef,
                            },
                          );
                          if (frame?.luma) {
                            lastScreenScanLumaRef.current = frame.luma;
                          }
                        }
                        if (
                          refineCtrl.signal.aborted ||
                          myRefineGen !== subtitleRefineGenRef.current ||
                          !callScreenSubsOnRef.current ||
                          !callActiveRef.current
                        ) {
                          return;
                        }
                        const refined = await refineJapaneseSubtitleWithVision(cfgNow, {
                          rawSubtitleJa: finalText,
                          recentLines: prevLinesBeforeFinal,
                          contextWords: screenContextWordsRef.current.slice(0, 14),
                          imageBase64: frame?.base64,
                          imageMimeType: frame?.mimeType,
                          signal: refineCtrl.signal,
                          useEsSubtitles: callScreenReadEsSubsOnRef.current,
                          onVisionUnsupported: () => {
                            screenVisionUnsupportedRef.current = true;
                          },
                        });
                        if (
                          refineCtrl.signal.aborted ||
                          myRefineGen !== subtitleRefineGenRef.current ||
                          !callScreenSubsOnRef.current ||
                          !callActiveRef.current
                        ) {
                          return;
                        }
                        lastScreenRefineAtRef.current = Date.now();
                        if (refined?.contextWords?.length) {
                          mergeAndSyncScreenContext(refined.contextWords);
                        }
                        if (refined?.discard) {
                          const pruned = screenSubHistoryRef.current.filter((h) => h !== finalText);
                          screenSubHistoryRef.current = pruned;
                          setScreenSubHistory(pruned);
                          syncPersistedSubtitleRefine(finalText, null);
                          if (
                            screenSubCurrentRef.current?.isFinal &&
                            screenSubCurrentRef.current.text === finalText
                          ) {
                            const fallbackPrev = pruned[pruned.length - 1] ?? '';
                            screenSubCurrentRef.current = fallbackPrev
                              ? { text: fallbackPrev, isFinal: true }
                              : null;
                            setScreenSubCurrent(screenSubCurrentRef.current);
                            setScreenSubRefined(false);
                          }
                          mergeAndSyncScreenContext([], pruned);
                        } else if (refined?.changed && refined.refinedJa) {
                          const updatedJa = refined.refinedJa.trim();
                          recordRecentScreenSubText(updatedJa);
                          if (
                            screenSubCurrentRef.current?.isFinal &&
                            screenSubCurrentRef.current.text === finalText
                          ) {
                            screenSubCurrentRef.current = { text: updatedJa, isFinal: true };
                            setScreenSubCurrent({ text: updatedJa, isFinal: true });
                            setScreenSubRefined(true);
                          }
                          const updatedHist = [...screenSubHistoryRef.current];
                          const matchIdx = updatedHist.lastIndexOf(finalText);
                          if (matchIdx >= 0) {
                            updatedHist[matchIdx] = updatedJa;
                            screenSubHistoryRef.current = updatedHist;
                            setScreenSubHistory(updatedHist);
                            syncPersistedSubtitleRefine(finalText, updatedJa);
                            mergeAndSyncScreenContext([], updatedHist);
                          }
                        }
                      } finally {
                        if (subtitleRefineAbortRef.current === refineCtrl) {
                          subtitleRefineAbortRef.current = null;
                        }
                        if (myRefineGen === subtitleRefineGenRef.current) {
                          setScreenSubRefining(false);
                        }
                      }
                    })();
                  }
                }
              } else {
                // Cuando se pausa el video (state === 'idle'), JAMÁS borramos el último subtítulo
                setScreenSubListeningLive(false);
              }
            }
          } finally {
            screenPcmSendingRef.current = false;
          }
        };

        processor.onaudioprocess = (ev) => {
          if (
            myGen !== screenSubGenRef.current ||
            !callScreenSubsOnRef.current ||
            !callActiveRef.current
          ) {
            return;
          }
          // Evitar que la propia voz TTS del tutor sobrescriba los subtítulos del video
          if (
            callPhaseRef.current === 'ai_speaking' ||
            Date.now() < screenSubAiCooldownUntilRef.current
          ) {
            screenPcmAccumRef.current = [];
            return;
          }
          const channel = ev.inputBuffer.getChannelData(0);
          const resampled = downsampleFloat32ToInt16(channel, audioCtx.sampleRate, 16000);
          for (let i = 0; i < resampled.length; i += 1) {
            screenPcmAccumRef.current.push(resampled[i]);
          }
          if (screenPcmAccumRef.current.length >= TARGET_CHUNK) {
            const slice = Int16Array.from(screenPcmAccumRef.current.splice(0, TARGET_CHUNK));
            if (screenPcmQueueRef.current.length < 12) {
              screenPcmQueueRef.current.push(slice);
            }
            void drainScreenPcm();
          }
        };
      } catch {
        callScreenSubsOnRef.current = false;
        setCallScreenSubsOn(false);
        showScreenNotice('No se pudo analizar el audio del sistema para subtítulos.');
      }
    },
    [abortSubtitleRefiner, mergeAndSyncScreenContext, recordRecentScreenSubText, showScreenNotice, stopScreenAudioCapture, stopSystemEchoRefCapture],
  );

  const startCallScreenShare = useCallback(
    async (preferredSourceId?: string) => {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        showScreenNotice('Tu entorno no permite compartir pantalla.');
        return;
      }
      const seq = ++screenAttemptSeqRef.current;
      stopSystemEchoRefCapture();
      stopScreenAudioCapture();
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      try {
        if (window.sumikotoAPI?.listScreenSources) {
          try {
            const list = await window.sumikotoAPI.listScreenSources();
            if (seq === screenAttemptSeqRef.current) {
              setCallScreenSources(list);
              if (preferredSourceId) {
                setCallScreenSourceId(preferredSourceId);
              } else if (list[0]?.id) {
                setCallScreenSourceId(list[0].id);
              }
            }
          } catch {
            // Ignorar si no se pueden listar monitores
          }
        }
        if (window.sumikotoAPI?.selectScreenSource) {
          await window.sumikotoAPI.selectScreenSource(preferredSourceId || null);
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              displaySurface: 'monitor',
              frameRate: { ideal: 12, max: 20 },
            } as MediaTrackConstraints,
            audio: true,
          });
        } catch (err) {
          const name = err instanceof Error ? err.name : '';
          if (name === 'AbortError' || name === 'NotAllowedError') {
            throw err;
          }
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: false,
          });
        }

        if (seq !== screenAttemptSeqRef.current || !callActiveRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.addEventListener('ended', () => {
            if (seq === screenAttemptSeqRef.current) {
              stopScreenShareResources();
              sessionPromptRef.current = null;
            }
          });
        }

        const hasAudio = stream.getAudioTracks().length > 0;
        screenStreamRef.current = stream;
        callScreenOnRef.current = true;
        sessionPromptRef.current = null;
        setCallScreenNotice('');
        setCallScreenOn(true);
        setCallScreenHasAudio(hasAudio);

        if (hasAudio && callScreenSubsOnRef.current) {
          startScreenAudioCapture(stream);
        } else if (hasAudio) {
          void startSystemEchoRefCapture(stream);
        } else {
          callScreenSubsOnRef.current = false;
          setCallScreenSubsOn(false);
          showScreenNotice(
            'Pantalla compartida sin audio · activa audio del sistema para subtítulos JP.',
          );
          if (callActiveRef.current && callMicLiveRef.current && !localSttFallbackRef.current) {
            void startSystemEchoRefCapture();
          }
        }
      } catch (err) {
        if (seq !== screenAttemptSeqRef.current) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError' || name === 'NotAllowedError') {
          showScreenNotice('Transmisión de pantalla cancelada.');
        } else {
          showScreenNotice('No se pudo compartir la pantalla.');
        }
      }
    },
    [showScreenNotice, startScreenAudioCapture, startSystemEchoRefCapture, stopScreenAudioCapture, stopScreenShareResources, stopSystemEchoRefCapture],
  );

  const toggleCallScreenShare = useCallback(() => {
    soundEngine.playHover();
    if (callScreenOnRef.current) {
      stopScreenShareResources();
      sessionPromptRef.current = null;
    } else {
      void startCallScreenShare(callScreenSourceId || undefined);
    }
  }, [callScreenSourceId, startCallScreenShare, stopScreenShareResources]);

  const cycleCallScreenSource = useCallback(() => {
    if (callScreenSources.length < 2) return;
    soundEngine.playHover();
    const curIdx = callScreenSources.findIndex((s) => s.id === callScreenSourceId);
    const nextIdx = (curIdx + 1) % callScreenSources.length;
    const nextId = callScreenSources[nextIdx]?.id;
    if (nextId) {
      void startCallScreenShare(nextId);
    }
  }, [callScreenSourceId, callScreenSources, startCallScreenShare]);

  const toggleScreenSubtitles = useCallback(() => {
    soundEngine.playHover();
    if (callScreenSubsOnRef.current) {
      callScreenSubsOnRef.current = false;
      activeSubSessionIdRef.current = null;
      setCallScreenSubsOn(false);
      setCallSubOverlayOn(false);
      void window.sumikotoAPI?.setSubtitleOverlayVisible?.(false);
      stopScreenAudioCapture();
      if (callActiveRef.current && callMicLiveRef.current && !localSttFallbackRef.current) {
        void startSystemEchoRefCapture(
          callScreenOnRef.current ? screenStreamRef.current : null,
        );
      }
      return;
    }
    const stream = screenStreamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) {
      showScreenNotice(
        'Esta pantalla no incluye audio del sistema · comparte con audio activado para subtítulos JP.',
      );
      return;
    }
    callScreenSubsOnRef.current = true;
    setCallScreenSubsOn(true);
    setCallScreenNotice('');
    if (window.sumikotoAPI?.setSubtitleOverlayVisible) {
      setCallSubOverlayOn(true);
      void window.sumikotoAPI.setSubtitleOverlayVisible(true);
    }
    startScreenAudioCapture(stream);
  }, [showScreenNotice, startScreenAudioCapture, startSystemEchoRefCapture, stopScreenAudioCapture]);

  // Escuchar acciones desde la ventana flotante de subtítulos sobre videos
  useEffect(() => {
    const off = window.sumikotoAPI?.onSubtitleOverlayAction?.((action) => {
      if (action === 'close') {
        setCallSubOverlayOn(false);
      } else if (action === 'prev') {
        setScreenSubViewOffset((v) => Math.min(Math.max(0, screenSubHistory.length - 1), v + 1));
      } else if (action === 'next') {
        setScreenSubViewOffset((v) => Math.max(0, v - 1));
      }
    });
    return () => {
      off?.();
    };
  }, [screenSubHistory.length]);

  // Sincronizar en vivo subtítulos pre-segmentados hacia la ventana flotante sobre videos
  useEffect(() => {
    const active = callScreenOn && callScreenSubsOn && callSubOverlayOn && subTab === 'call';
    if (!active) {
      void window.sumikotoAPI?.setSubtitleOverlayVisible?.(false);
      return;
    }
    const text =
      screenSubViewOffset > 0
        ? screenSubHistory[screenSubHistory.length - 1 - screenSubViewOffset] ?? ''
        : screenSubCurrent?.text ?? '';
    const segments = text ? segmentAnnotatedJapanese(text, wordGlossDict, 'kanji') : [];
    window.sumikotoAPI?.updateSubtitleOverlay?.({
      text,
      segments,
      isLive: screenSubListeningLive && screenSubViewOffset === 0,
      isRefining: screenSubRefining && screenSubViewOffset === 0,
      isRefined: screenSubRefined && screenSubViewOffset === 0,
      historyIndex: screenSubViewOffset,
      historyTotal: screenSubHistory.length,
      theme: options.visualTheme,
    });
  }, [
    callScreenOn,
    callScreenSubsOn,
    callSubOverlayOn,
    subTab,
    screenSubCurrent,
    screenSubHistory,
    screenSubViewOffset,
    screenSubListeningLive,
    screenSubRefining,
    screenSubRefined,
    options.visualTheme,
    wordGlossDict,
  ]);

  // Escaneo visual proactivo periódico: alimenta a Whisper con título/personajes/texto en pantalla
  // ANTES de que hablen y solo si la pantalla cambió visualmente (ahorro total en video pausado).
  useEffect(() => {
    const active =
      callScreenOn &&
      callScreenSubsOn &&
      callScreenAiContextOn &&
      aiReady &&
      subTab === 'call';
    if (!active) return;

    let cancelled = false;
    let activeCtrl: AbortController | null = null;

    const runVisualScan = async (forceInitial: boolean) => {
      if (cancelled || busyRef.current || subtitleRefineAbortRef.current !== null) return;
      if (screenVisionUnsupportedRef.current) return;
      if (!forceInitial && Date.now() - lastScreenRefineAtRef.current < 10000) return;

      const frame = await captureLiveTrackFrame(
        screenStreamRef.current,
        screenVideoRef.current,
        screenCanvasRef,
        512,
        { quality: 0.72, lumaScratchRef: screenLumaCanvasRef },
      );
      if (cancelled || !frame) return;
      if (!forceInitial && !hasLumaChanged(lastScreenScanLumaRef.current, frame.luma ?? null, 11)) {
        return;
      }
      if (frame.luma) {
        lastScreenScanLumaRef.current = frame.luma;
      }

      const ctrl = new AbortController();
      activeCtrl = ctrl;
      try {
        const words = await extractScreenContextKeywords(aiConfigRef.current, {
          imageBase64: frame.base64,
          imageMimeType: frame.mimeType,
          signal: ctrl.signal,
          onVisionUnsupported: () => {
            screenVisionUnsupportedRef.current = true;
          },
        });
        if (!cancelled && !ctrl.signal.aborted && words.length > 0) {
          lastScreenRefineAtRef.current = Date.now();
          mergeAndSyncScreenContext(words);
        }
      } finally {
        if (activeCtrl === ctrl) activeCtrl = null;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runVisualScan(true);
    }, 1200);
    const intervalId = window.setInterval(() => {
      void runVisualScan(false);
    }, 14000);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      if (activeCtrl) {
        activeCtrl.abort();
        activeCtrl = null;
      }
    };
  }, [
    aiReady,
    callScreenAiContextOn,
    callScreenOn,
    callScreenSubsOn,
    mergeAndSyncScreenContext,
    subTab,
  ]);

  const captureScreenFrame = useCallback(async (): Promise<{
    base64: string;
    mimeType: string;
  } | null> => {
    if (!callScreenOnRef.current) return null;
    return captureLiveTrackFrame(screenStreamRef.current, screenVideoRef.current, screenCanvasRef, 896);
  }, []);

  const hasAnyCallMessages = messages.length > 0;
  useEffect(() => {
    const video = cameraVideoRef.current;
    if (!callCameraOn || subTab !== 'call' || !video || !cameraStreamRef.current) return;
    if (video.srcObject !== cameraStreamRef.current) {
      video.srcObject = cameraStreamRef.current;
    }
    void video.play().catch(() => {});
  }, [callCameraOn, subTab, hasAnyCallMessages, callPhase]);

  useEffect(() => {
    const video = screenVideoRef.current;
    if (!callScreenOn || subTab !== 'call' || !video || !screenStreamRef.current) return;
    if (video.srcObject !== screenStreamRef.current) {
      video.srcObject = screenStreamRef.current;
    }
    void video.play().catch(() => {});
  }, [callScreenOn, subTab, hasAnyCallMessages, callPhase]);

  const getFrozenSystemPrompt = useCallback(
    (kind: 'chat' | 'call', callInputWasTyped: boolean) => {
      const cfg = aiConfigRef.current;
      const camOn = kind === 'call' && callCameraOnRef.current;
      const scrOn = kind === 'call' && callScreenOnRef.current;
      const srsFp = `${activeProfile?.id ?? 'none'}:${deckContext.mastered.length}:${deckContext.learning.length}:${deckContext.trouble.length}:${deckContext.allUnknownCount}:${
        deckContext.learning
          .slice(0, 6)
          .map((c) => `${c.id}@${activeProfile?.srsMap?.[c.id]?.wordModeLevel ?? 0}`)
          .join(',')
      }`;
      const sig = `${activeDeckId}|${srsFp}|${cfg.languageMode}|${cfg.thinkingLevel}|${kind}|${callInputWasTyped ? 'typed' : 'voice'}|${camOn ? 'cam' : 'nocam'}|${scrOn ? 'scr' : 'noscr'}`;
      if (sessionPromptRef.current?.sig === sig) {
        return sessionPromptRef.current.prompt;
      }
      const prompt = buildTutorSystemPrompt({
        deckName: activeDeckName,
        context: deckContext,
        languageMode: cfg.languageMode,
        interactionKind: kind,
        autoTeachUnknown: cfg.autoTeachUnknown,
        studiedGrammarTitles,
        callInputWasTyped,
        thinkingLevel: cfg.thinkingLevel,
        cameraActive: camOn,
        screenActive: scrOn,
        srsMap: activeProfile?.srsMap,
      });
      sessionPromptRef.current = { sig, prompt };
      return prompt;
    },
    [activeDeckId, activeDeckName, activeProfile?.id, activeProfile?.srsMap, deckContext, studiedGrammarTitles],
  );

  // Pre-calentar KV-cache de LM Studio / Ollama en segundo plano al abrir PRÁCTICA IA
  useEffect(() => {
    if (!aiReady) return;
    if (aiConfig.provider !== 'lmstudio' && aiConfig.provider !== 'ollama') return;
    const warmKind = subTab === 'call' ? 'call' : 'chat';
    warmLocalAiPrefix(aiConfig, getFrozenSystemPrompt(warmKind, true));
  }, [aiConfig, aiReady, getFrozenSystemPrompt, subTab]);

  const stopCallResources = useCallback(() => {
    callAttemptSeqRef.current += 1;
    callActiveRef.current = false;
    stopCameraResources();
    stopSystemEchoRefCapture();
    stopScreenShareResources();
    recentScreenSubEntriesRef.current = [];
    soundEngine.setCallDucking(false);
    bumpSttStreamGen();
    callMicLiveRef.current = false;
    callMicMutedRef.current = false;
    fallbackLoopActiveRef.current = false;
    pcmSendingRef.current = false;
    setCallActive(false);
    setCallMicLive(false);
    setCallMicMuted(false);
    setCallMicNotice('');
    setLiveHeardPreview('');
    setCallPhase('idle');
    setMicLevel(0);
    vadSpeakingRef.current = false;
    vadSilenceStartRef.current = null;
    vadOnsetStartRef.current = null;
    echoCooldownUntilRef.current = 0;
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pcmProcessorRef.current) {
      try {
        pcmProcessorRef.current.onaudioprocess = null;
        pcmProcessorRef.current.disconnect();
      } catch {
        // Ignorar
      }
      pcmProcessorRef.current = null;
    }
    if (pcmMuteGainRef.current) {
      try {
        pcmMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      pcmMuteGainRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      discardNextRecordingRef.current = true;
      try {
        recorderRef.current.stop();
      } catch {
        // Ignorar
      }
    }
    recorderRef.current = null;
    recordStreamRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, [bumpSttStreamGen, stopCameraResources, stopScreenShareResources, stopSystemEchoRefCapture]);

  useEffect(() => {
    chatRecordingRef.current = chatRecording;
  }, [chatRecording]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
      stopChatDictationRef.current?.(false);
      soundEngine.setCallDucking(false);
      resetStreamingAndVoice();
      stopCallResources();
    };
  }, [resetStreamingAndVoice, stopCallResources]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      soundEngine.playCancel();
      if (chatRecordingRef.current) {
        stopChatDictationRef.current?.(true);
        return;
      }
      if (editingMsgIdRef.current) {
        setEditingMsgId(null);
        setEditingText('');
        return;
      }
      if (configOpen) {
        setConfigOpen(false);
        return;
      }
      if (plusMenuOpen || modelMenuOpen) {
        setPlusMenuOpen(false);
        setPlusSubmenuOpen(false);
        setModelMenuOpen(false);
        setThinkingSubmenuOpen(false);
        return;
      }
      if (subTab === 'call') {
        resetStreamingAndVoice();
        stopCallResources();
        setCallInputText('');
        setSubTab('chat');
        return;
      }
      resetStreamingAndVoice();
      stopCallResources();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [configOpen, modelMenuOpen, onClose, plusMenuOpen, resetStreamingAndVoice, stopCallResources, subTab]);

  const openConnectModal = useCallback(() => {
    soundEngine.playHover();
    setPlusMenuOpen(false);
    setPlusSubmenuOpen(false);
    setModelMenuOpen(false);
    setThinkingSubmenuOpen(false);
    const current = aiConfigRef.current;
    const track = trackFromProvider(current.provider);
    setDraftConfig(current);
    setSetupTrack(track);
    setDetectedProvider(detectProviderFromApiKey(current.apiKey));
    setShowApiKey(false);
    setShowAdvanced(false);
    setConnStatus(null);
    setConfigOpen(true);
    if (track === 'local') {
      void handleScanLocal(current.baseUrl);
    }
  }, []);

  const updateAiPrefs = async (patch: Partial<AiConfig>) => {
    const next = { ...aiConfigRef.current, ...patch };
    aiConfigRef.current = next;
    setAiConfig(next);
    setDraftConfig(next);
    await saveAiConfig(next);
  };

  const handleNewChat = () => {
    soundEngine.playHover();
    stopChatDictationRef.current?.(false);
    resetStreamingAndVoice();
    stopCallResources();
    sessionPromptRef.current = null;
    activeSessionIdRef.current = null;
    messagesRef.current = [];
    chatPinnedRef.current = true;
    setChatUnpinned(false);
    callPinnedRef.current = true;
    setActiveSessionId(null);
    setMessages([]);
    setEditingMsgId(null);
    setEditingText('');
    setInputText('');
    setErrorMsg('');
    setPlusMenuOpen(false);
    setPlusSubmenuOpen(false);
    setModelMenuOpen(false);
    setThinkingSubmenuOpen(false);
    setSubTab('chat');
  };

  const handleOpenSession = (session: AiChatSession) => {
    soundEngine.playHover();
    stopChatDictationRef.current?.(false);
    resetStreamingAndVoice();
    stopCallResources();
    activeSessionIdRef.current = session.id;
    messagesRef.current = session.messages;
    chatPinnedRef.current = true;
    setChatUnpinned(false);
    callPinnedRef.current = true;
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setEditingMsgId(null);
    setEditingText('');
    setErrorMsg('');
    setSubTab('chat');
    if (session.deckId && session.deckId !== activeDeckId) {
      const deckExists =
        session.deckId === 'builtin' || customDecks.some((d) => d.id === session.deckId);
      if (deckExists) onChangeDeckId(session.deckId);
    }
  };

  const handleDeleteSession = (sessionId: string) => {
    soundEngine.playCancel();
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      void saveAiSessions(next, activeProfile?.id);
      return next;
    });
    if (activeSessionIdRef.current === sessionId) {
      stopChatDictationRef.current?.(false);
      resetStreamingAndVoice();
      if (callActiveRef.current) {
        stopCallResources();
        setSubTab('chat');
      }
      activeSessionIdRef.current = null;
      messagesRef.current = [];
      setActiveSessionId(null);
      setMessages([]);
      setEditingMsgId(null);
      setEditingText('');
    }
  };

  const applyStructuredAssistantReply = useCallback(
    async (
      rawReply: ReturnType<typeof parseAiTutorReply>,
      kind: 'chat' | 'call',
      isDemo = false,
      baseMessages?: AiChatMessageRecord[],
      webSources?: AiWebSource[],
      webSearchQuery?: string,
    ) => {
      const { matchedCards, newlyDiscoveredIds } = scanDeckWordsInText(
        rawReply.replyAnnotatedJa,
        sourceCards,
        activeProfile?.srsMap ?? {},
      );

      if (!isDemo && newlyDiscoveredIds.length > 0 && aiConfigRef.current.autoTeachUnknown) {
        await onDiscoverCards(newlyDiscoveredIds);
      }

      const item: AiChatMessageRecord = {
        id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        annotatedJa: rawReply.replyAnnotatedJa,
        translationEs: rawReply.translationEs,
        feedbackEs: rawReply.feedbackEs,
        heardJa: rawReply.heardJa,
        pronunciationScore: rawReply.pronunciationScore,
        pronunciationFeedbackEs: rawReply.pronunciationFeedbackEs,
        matchedCardIds: matchedCards.map((c) => c.id),
        newlyDiscoveredIds,
        isDemo,
        webSources: webSources && webSources.length > 0 ? webSources : undefined,
        webSearchQuery: webSearchQuery || undefined,
      };

      const nextList = [...(baseMessages ?? messagesRef.current), item];
      messagesRef.current = nextList;
      setMessages(nextList);
      if (!isDemo && (kind === 'chat' || kind === 'call')) {
        void persistMessagesToSession(nextList);
      }

      if (kind === 'call') {
        setCallPhase('ai_speaking');
        await speakTutorText(item.annotatedJa, item.translationEs);
      } else if (kind === 'chat' && aiConfigRef.current.autoSpeakChat) {
        void speakTutorText(item.annotatedJa, item.translationEs);
      }
    },
    [
      activeProfile?.srsMap,
      onDiscoverCards,
      persistMessagesToSession,
      sourceCards,
      speakTutorText,
    ],
  );

  const sendTurn = useCallback(
    async (params: {
      userText?: string;
      preTranscribedText?: string;
      kind: 'chat' | 'call';
      audioBlob?: Blob;
      demoMode?: boolean;
      baseMessages?: AiChatMessageRecord[];
      forceReplaceTurn?: boolean;
      overrideImages?: { base64: string; mimeType: string }[];
      observationMeta?: {
        goal: string;
        durationSec: number;
        timestamps: string[];
        gridCount: number;
      };
    }) => {
      if (!params.forceReplaceTurn && !params.observationMeta) {
        if (busyRef.current && !params.preTranscribedText && params.kind !== 'call') return;
        if (params.kind === 'call' && busyRef.current) return;
      } else {
        resetStreamingAndVoice();
      }
      const previewUserText = (params.preTranscribedText ?? params.userText ?? '').trim();
      let isWatchTogetherSideComment = false;
      // Interceptar comandos naturales de inicio/parada de observación continua en modo Llamada
      if (
        params.kind === 'call' &&
        callScreenOnRef.current &&
        !params.observationMeta &&
        previewUserText
      ) {
        if (screenObsActiveRef.current) {
          const stopIntent = detectObservationStopIntent(previewUserText);
          if (stopIntent === 'cancel') {
            cancelScreenObservation();
            const baseMsgs = params.baseMessages ?? messagesRef.current;
            const uMsg: AiChatMessageRecord = {
              id: `u_${Date.now()}`,
              role: 'user',
              annotatedJa: previewUserText,
            };
            const aMsg: AiChatMessageRecord = {
              id: `ai_${Date.now()}_obs_cancel`,
              role: 'assistant',
              annotatedJa: 'Entendido, cancelé la observación de pantalla.',
              isDemo: false,
            };
            const nextMsgs = [...baseMsgs, uMsg, aMsg];
            messagesRef.current = nextMsgs;
            setMessages(nextMsgs);
            void persistMessagesToSession(nextMsgs);
            void speakTutorText(aMsg.annotatedJa);
            return;
          }
          if (stopIntent === 'analyze') {
            void finishScreenObservationRef.current?.(previewUserText);
            return;
          }
          // Modo "Ver juntos": responder el comentario/pregunta SIN cortar la observación en curso
          isWatchTogetherSideComment = true;
        } else {
          const startIntent = detectObservationStartIntent(previewUserText);
          if (startIntent) {
            const started = startScreenObservation(startIntent.durationSec, startIntent.goalText);
            if (started) {
              const baseMsgs = params.baseMessages ?? messagesRef.current;
              const uMsg: AiChatMessageRecord = {
                id: `u_${Date.now()}`,
                role: 'user',
                annotatedJa: previewUserText,
              };
              const ackText =
                startIntent.mode === 'timed' && startIntent.durationSec
                  ? `Entendido, observo tu pantalla durante ${formatElapsedClock(startIntent.durationSec)}. Cuando termine analizo todo paso a paso.`
                  : 'Perfecto, ya estoy observando tu pantalla. Haz lo que quieras y dime «para» o «¿cómo me salió?» cuando termines.';
              const aMsg: AiChatMessageRecord = {
                id: `ai_${Date.now()}_obs_start`,
                role: 'assistant',
                annotatedJa: ackText,
                isDemo: false,
              };
              const nextMsgs = [...baseMsgs, uMsg, aMsg];
              messagesRef.current = nextMsgs;
              setMessages(nextMsgs);
              void persistMessagesToSession(nextMsgs);
              void speakTutorText(ackText);
              return;
            }
          }
        }
      }
      const myTurnId = ++activeTurnSeqRef.current;
      // Re-anclar al fondo cuando el usuario envía un nuevo mensaje
      if (params.kind === 'call') {
        callPinnedRef.current = true;
      } else if (params.kind === 'chat') {
        chatPinnedRef.current = true;
        setChatUnpinned(false);
      }
      // Prioridad absoluta a la voz/chat del usuario: abortar cualquier refinamiento visual en curso
      abortSubtitleRefiner();
      const isStale = () =>
        myTurnId !== activeTurnSeqRef.current ||
        (params.kind === 'call' && !callActiveRef.current);
      const cfg = aiConfigRef.current;
      setErrorMsg('');
      setPlusMenuOpen(false);
      setPlusSubmenuOpen(false);
      setModelMenuOpen(false);
      setThinkingSubmenuOpen(false);
      busyRef.current = true;
      setBusy(true);
      if (params.kind === 'call') {
        setCallPhase('thinking');
        setLiveHeardPreview('');
        setMicLevel(0);
      }

      try {
        const currentMessages = params.baseMessages ?? messagesRef.current;
        const preText = (params.preTranscribedText ?? '').trim();
        let spokenText = preText || (params.userText ?? '').trim();
        let sttTranscript = preText;
        let audioBase64: string | undefined;
        let audioMimeType: string | undefined;

        if (!preText && params.audioBlob && params.audioBlob.size > 0) {
          const wav = await encodeBlobToWav16kBase64(params.audioBlob);
          if (isStale()) return;
          const sttRes = await transcribeSpokenAudio(
            cfg,
            wav.base64,
            wav.mimeType,
            cfg.languageMode,
            sttDeckWordsJa,
          );
          if (isStale()) return;
          if (sttRes?.ignored) {
            if (params.kind === 'call') {
              // Silencioso en llamada: simplemente volvemos a espera sin molestar
              if (callActiveRef.current) {
                setCallPhase(
                  callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
                );
              }
            } else {
              setErrorMsg('No se detectaron palabras claras en español o japonés.');
            }
            return;
          }
          if (sttRes?.ok && sttRes.text) {
            sttTranscript = sttRes.text.trim();
            spokenText = spokenText ? `${spokenText}\n${sttTranscript}` : sttTranscript;
            // En Gemini (llamada japonesa) conservamos audio para evaluar pronunciación acústica
            if (cfg.provider === 'gemini' && params.kind === 'call' && cfg.languageMode !== 'es_only') {
              audioBase64 = wav.base64;
              audioMimeType = wav.mimeType;
            }
          } else if (cfg.provider === 'gemini') {
            audioBase64 = wav.base64;
            audioMimeType = wav.mimeType;
          } else {
            setErrorMsg(
              'No se detectó el motor de voz local (faster-whisper). Para hablar usa Google Gemini, OpenAI o Groq, o instala faster-whisper.',
            );
            if (params.kind === 'call' && callActiveRef.current) {
              setCallPhase(
                callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
              );
            }
            return;
          }
        }

        const userText = spokenText;
        const callInputWasTyped =
          params.kind === 'call' && Boolean(userText) && !params.audioBlob && !preText;

        let webSources: AiWebSource[] = [];
        let activeWebQuery = '';
        let researchContextBlock = '';
        let researchOutline = '';
        let researchTrace: AiResearchTrace | undefined;
        skipResearchToAnswerRef.current = false;

        if (
          !params.observationMeta &&
          userText &&
          (cfg.webSearchEnabled || cfg.thinkingLevel === 'ultra')
        ) {
          const researchCtrl = new AbortController();
          activeStreamAbortRef.current = researchCtrl;
          const recentForPlanner: AiChatTurn[] = currentMessages.slice(-4).map((m) => ({
            role: m.role,
            text: m.role === 'assistant' ? annotatedToPlainKanji(m.annotatedJa) : m.annotatedJa,
          }));
          try {
            const res = await runSmartWebResearch({
              cfg,
              userText,
              recentTurns: recentForPlanner,
              webEnabled: cfg.webSearchEnabled,
              isAiReady: !params.demoMode && isAiConfigReady(cfg),
              abortSignal: researchCtrl.signal,
              skipToAnswerRef: skipResearchToAnswerRef,
              onProgress: (evt) => {
                if (myTurnId === activeTurnSeqRef.current) {
                  setResearchProgress(evt);
                  setWebSearchingQuery(cfg.webSearchEnabled ? evt.stageLabel : null);
                }
              },
            });
            webSources = cfg.webSearchEnabled ? res.sources : [];
            activeWebQuery = cfg.webSearchEnabled ? res.primaryQuery : '';
            researchContextBlock = cfg.webSearchEnabled ? res.contextBlock : '';
            researchOutline = res.reasoningOutline;
            researchTrace = cfg.webSearchEnabled ? (res.trace ?? undefined) : undefined;
          } finally {
            if (myTurnId === activeTurnSeqRef.current) {
              setWebSearchingQuery(null);
              setResearchProgress(null);
              if (activeStreamAbortRef.current === researchCtrl) {
                activeStreamAbortRef.current = null;
              }
            }
          }
          if (isStale()) return;
        }

        if (params.demoMode || !isAiConfigReady(cfg)) {
          if (!params.demoMode) {
            setErrorMsg(
              'Configura tu API Key o una IA local en ⚙ Conectar IA, o elige «Vista previa demostrativa» en [ + ].',
            );
            if (params.kind === 'call') {
              setCallPhase(
                callActiveRef.current && callMicLiveRef.current && !callMicMutedRef.current
                  ? 'listening'
                  : 'idle',
              );
            }
            return;
          }
          const demo = buildDemoTutorReply(
            deckContext,
            params.kind,
            cfg.languageMode,
            callInputWasTyped,
          );
          if (webSources.length > 0) {
            const top = webSources[0];
            demo.replyAnnotatedJa = `${top.title}${top.snippet ? ` — ${top.snippet}` : ''}`;
            demo.translationEs = `Resultados encontrados en internet para «${activeWebQuery}». Conecta una IA para que analice las ${webSources.length} fuentes y te responda en japonés o español.`;
          }
          await applyStructuredAssistantReply(
            demo,
            params.kind,
            true,
            currentMessages,
            webSources,
            activeWebQuery,
          );
          return;
        }

        let updatedMessages = currentMessages;
        if (userText) {
          const userMsg: AiChatMessageRecord = {
            id: `u_${Date.now()}`,
            role: 'user',
            annotatedJa: userText,
          };
          updatedMessages = [...currentMessages, userMsg];
          messagesRef.current = updatedMessages;
          setMessages(updatedMessages);
        }

        const historyTurns: AiChatTurn[] = [];
        for (const m of currentMessages.slice(-8)) {
          if (cfg.languageMode === 'es_only' && m.role === 'assistant') {
            const plainPrev = annotatedToPlainKanji(m.annotatedJa);
            const jaN = (plainPrev.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
            const latN = (plainPrev.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
            if (jaN >= 4 && latN < jaN) {
              if (m.translationEs?.trim()) {
                historyTurns.push({ role: 'assistant', text: m.translationEs.trim() });
              } else {
                // Descartar también el turno previo del usuario si quedó huérfano para evitar que Gemma imite japonés
                if (historyTurns.length > 0 && historyTurns[historyTurns.length - 1].role === 'user') {
                  historyTurns.pop();
                }
              }
              continue;
            }
          }
          historyTurns.push({
            role: m.role,
            text:
              m.role === 'assistant'
                ? getAnnotatedDisplayText(m.annotatedJa, 'furigana')
                : m.annotatedJa,
          });
        }

        let turnTextForModel =
          userText ||
          (params.audioBlob
            ? 'Escucha este audio. Si hay palabras en español o japonés, respóndeme según el modo de idioma; si solo hay ruido o sonidos sin palabras, responde exactamente SILENCIO.'
            : cfg.languageMode === 'es_only'
              ? 'Hola'
              : 'こんにちは');

        const isSubDeckIntent =
          params.kind === 'chat' &&
          !params.observationMeta &&
          detectSubtitleDeckChatIntent(userText);
        const latestSubSession = isSubDeckIntent
          ? subtitleSessionsRef.current.find((s) => s.lines.length > 0) ?? null
          : null;
        const useSubtitleDeckMode = Boolean(isSubDeckIntent && latestSubSession);

        if (useSubtitleDeckMode && latestSubSession) {
          const { masteredLabels } = collectKnownVocabularyKeys(
            allVocabCardsForSub,
            activeProfile?.srsMap,
          );
          turnTextForModel = buildSubtitleDeckPrompt(latestSubSession.lines, {
            deckNameHint: latestSubSession.title,
            excludeMastered: true,
            masteredLabels,
            includeGrammar: true,
            maxWords: 20,
          });
        } else {
          if (researchContextBlock) {
            turnTextForModel += `\n\n${researchContextBlock}`;
          } else if (webSources.length > 0) {
            turnTextForModel += `\n${formatWebSearchContextBlock(activeWebQuery, webSources)}`;
          }
          if (researchOutline) {
            turnTextForModel += `\n\n[ESQUEMA DE ANÁLISIS INTERNO VERIFICADO (Úsalo para dar una respuesta más precisa y completa, sin copiar esta etiqueta)]:\n${researchOutline}`;
          }
        }

        // Inyección dinámica del estado real del mazo si pregunta por En proceso / Desconocidas / palabra concreta
        const onDemandProg = userText
          ? buildOnDemandProgressContext(userText, sourceCards, activeProfile?.srsMap ?? {})
          : '';
        if (onDemandProg) {
          turnTextForModel += `\n\n${onDemandProg}`;
        }

        if (isWatchTogetherSideComment) {
          turnTextForModel += `\n\n[MODO VER JUNTOS ACTIVO: Estás acompañando al usuario viendo su pantalla/video (${formatElapsedClock(screenObsElapsedSec)} grabados hasta ahora). Responde brevemente a su comentario o pregunta actual sobre lo que está viendo. NO cierres ni analices todavía toda la grabación completa.]`;
        }

        if (params.kind === 'call' && callScreenOnRef.current && callScreenSubsOnRef.current) {
          const recentSubs = [...screenSubHistoryRef.current.slice(-3)];
          const currSub = screenSubCurrentRef.current?.text?.trim();
          if (currSub && recentSubs[recentSubs.length - 1] !== currSub) {
            recentSubs.push(currSub);
          }
          const compactSubs = recentSubs.slice(-3).filter(Boolean);
          if (compactSubs.length > 0) {
            turnTextForModel += `\n[Últimos subtítulos escuchados del video en pantalla: ${compactSubs.join(' / ')}]`;
          }
        }

        if (params.observationMeta) {
          const obsDur = params.observationMeta.durationSec;
          turnTextForModel += `\n\n[SECUENCIA VISUAL DE PANTALLA COMPLETA: Te adjunto ${params.observationMeta.gridCount} cuadrícula(s) 2×2 en orden cronológico (izquierda→derecha, arriba→abajo) grabadas durante ${formatElapsedClock(obsDur)}. Marcas de tiempo exactas: ${params.observationMeta.timestamps.join(', ')}. Objetivo del usuario: «${params.observationMeta.goal}». Elabora un análisis PROFUNDO y estructurado por tramos de tiempo (citando los momentos exactos mm:ss), qué salió bien, errores o oportunidades perdidas y recomendaciones concretas para mejorar. NO resumas en 1–2 frases: desarrolla cada segmento observado con detalle.]`;
        }

        if (cfg.languageMode === 'es_only' && !params.observationMeta) {
          turnTextForModel +=
            '\n\n[Modo Full Español activo: responde ÚNICAMENTE en español, no en japonés.]';
        }

        historyTurns.push({
          role: 'user',
          text: turnTextForModel,
        });

        const baseSystemPrompt = getFrozenSystemPrompt(params.kind, callInputWasTyped);
        const isCallKindEarly = params.kind === 'call';
        const lengthPlan = evaluateAutoResponseLength(
          userText,
          cfg.targetResponseWords || 0,
          {
            isCall: isCallKindEarly,
            hasWebResearch: Boolean(researchContextBlock),
            thinkingLevel: cfg.thinkingLevel,
            isObservation: Boolean(params.observationMeta),
            isWatchTogetherSideComment,
          },
        );
        if (lengthPlan.shortHintWords) {
          turnTextForModel += `\n\n[Extensión solicitada: aproximadamente ${lengthPlan.shortHintWords} palabras.]`;
        }
        const systemPrompt = useSubtitleDeckMode
          ? 'Eres un generador preciso de mazos de japonés para SUMIKOTO. Devuelve únicamente el bloque JSON solicitado sin texto extra.'
          : params.observationMeta
            ? `${baseSystemPrompt}\n\n[MODO ANÁLISIS EXTENSO DE PANTALLA]: El usuario grabó ${formatElapsedClock(params.observationMeta.durationSec)}. Ignora la regla de 1–2 frases cortas y entrega un análisis completo, profundo y estructurado cronológicamente (mm:ss).`
            : researchContextBlock
              ? `${baseSystemPrompt}\n\n[MODO CON INFORMACIÓN WEB]: Ignora el límite de 1–2 frases cortas cuando sea necesario explicar bien los datos reales de internet aportados en el mensaje del usuario.`
              : lengthPlan.reason === 'implicit_medium'
                ? `${baseSystemPrompt}\n\n[MODO EXPLICACIÓN COMPLETA]: Ignora el límite de 1–2 frases cortas y responde con una explicación clara, completa y bien estructurada.`
                : baseSystemPrompt;
        const turnStartedAt = performance.now();
        const estPromptTokens =
          estimateJapaneseMixTokens(systemPrompt) +
          historyTurns.reduce((acc, t) => acc + estimateJapaneseMixTokens(t.text), 0);
        let reportedUsage: AiUsageReport | null = null;

        // Chat y Llamada: streaming en vivo token a token + cola de voz bilingüe frase a frase
        if (isStale()) return;
        speechSessionSeqRef.current += 1;
        if (activeStreamAbortRef.current) {
          activeStreamAbortRef.current.abort();
          activeStreamAbortRef.current = null;
        }
        speechQueueRef.current = [];
        speechDrainingRef.current = false;
        soundEngine.stopVoice();
        const mySpeechSeq = speechSessionSeqRef.current;
        const streamAbort = new AbortController();
        activeStreamAbortRef.current = streamAbort;
        const streamId = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const isCallKind = params.kind === 'call';
        const shouldAutoSpeak = !useSubtitleDeckMode && (isCallKind || cfg.autoSpeakChat);
        const langMode = cfg.languageMode;

        setStreamingMsgId(streamId);
        setMessages([
          ...updatedMessages,
          {
            id: streamId,
            role: 'assistant',
            annotatedJa: '',
            heardJa: isCallKind && sttTranscript ? sttTranscript : undefined,
          },
        ]);

        let spokenCursorLen = 0;
        let lastEnqueuedPlain = '';
        let esEnqueued = false;
        const flushCompleteSentences = (
          safeAnnotatedMain: string,
          translationEs: string,
          forceTail: boolean,
          isEsComplete: boolean,
        ) => {
          if (!shouldAutoSpeak) return;
          const mainOnly = safeAnnotatedMain.replace(
            /(?:^|\n|\s+|(?<=[。！？!?\.）)」』]))(?:ES|NOTA|OIDO|PUNTOS|VOZ)\s*:[\s\S]*$/i,
            '',
          );
          if (/^\s*SILENCIO\s*$/i.test(mainOnly)) return;
          const plainNow = annotatedToPlainKanji(mainOnly).trim();
          const mainLang: 'auto' | TtsLang = langMode === 'es_only' ? 'es' : 'ja';
          const mainDefaultLang: TtsLang = langMode === 'es_only' ? 'es' : 'ja';

          if (plainNow.length > spokenCursorLen) {
            const pending = plainNow.slice(spokenCursorLen);
            // En modo Full Español, si el streaming soltó japonés puro, esperar al reescritor español
            if (langMode === 'es_only' && !forceTail) {
              const jaChk = (pending.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
              const latChk = (pending.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
              if (jaChk >= 4 && latChk < 4) return;
            }
            if (forceTail) {
              if (pending && pending !== lastEnqueuedPlain) {
                spokenCursorLen = plainNow.length;
                lastEnqueuedPlain = pending;
                enqueueSpeechSentence(pending, isCallKind, mySpeechSeq, {
                  lang: mainLang,
                  defaultLang: mainDefaultLang,
                });
              }
            } else {
              const endRe = /[。！？!?]|\.(?=\s|$)/g;
              let match: RegExpExecArray | null = null;
              let lastEnd = -1;
              while ((match = endRe.exec(pending)) !== null) {
                lastEnd = match.index + match[0].length;
              }
              if (lastEnd > 0) {
                const sentence = pending.slice(0, lastEnd).trim();
                spokenCursorLen += lastEnd;
                if (sentence && sentence !== lastEnqueuedPlain) {
                  lastEnqueuedPlain = sentence;
                  enqueueSpeechSentence(sentence, isCallKind, mySpeechSeq, {
                    lang: mainLang,
                    defaultLang: mainDefaultLang,
                  });
                }
              }
            }
          }

          // En modo Combinado también hablamos la traducción/explicación en español
          if (
            langMode === 'mixed' &&
            !esEnqueued &&
            (isEsComplete || forceTail) &&
            translationEs.trim()
          ) {
            esEnqueued = true;
            enqueueSpeechSentence(translationEs.trim(), isCallKind, mySpeechSeq, {
              lang: 'es',
              defaultLang: 'es',
            });
          }
        };

        const callImages: { base64: string; mimeType: string }[] = [];
        if (params.overrideImages && params.overrideImages.length > 0) {
          callImages.push(...params.overrideImages);
        } else if (params.kind === 'call') {
          if (callScreenOnRef.current) {
            const sf = await captureScreenFrame();
            if (sf) callImages.push(sf);
          }
          if (callCameraOnRef.current) {
            const cf = await captureCameraFrame();
            if (cf) callImages.push(cf);
          }
        }
        const estInputWithMedia = estPromptTokens + callImages.length * 256;
        const targetWords = useSubtitleDeckMode ? 0 : lengthPlan.targetWords;
        const isLongForm = useSubtitleDeckMode ? false : lengthPlan.useLongForm;
        userStoppedLongGenRef.current = false;

        setLiveGenStats({
          msgId: streamId,
          startedAt: turnStartedAt,
          elapsedMs: 0,
          estInputTokens: estInputWithMedia,
          estOutputTokens: 0,
          firstTokenAt: null,
        });
        setGenProgress({
          msgId: streamId,
          pct: 0,
          currentWords: 0,
          targetWords,
          chunkIndex: 1,
          elapsedMs: 0,
          isLongForm,
          autoLabel: lengthPlan.autoLabel,
        });

        let rawText = '';
        let totalInTok = 0;
        let totalOutTok = 0;
        let totalTokSum = 0;
        let totalProviderCost = 0;
        let hasExactUsage = false;
        let hasAnyProviderCost = false;
        let longChunkWordCount = 0;

        if (isLongForm) {
          const bounds = computeLongFormWordBounds(targetWords);
          const longSystemPrompt = buildLongFormSystemPrompt(
            systemPrompt,
            cfg.languageMode,
            targetWords,
            isCallKind,
          );
          const baseHistory = historyTurns.slice(0, -1);
          const originalUserForLong = turnTextForModel;
          let accumulated = '';
          let chunkIdx = 1;
          let emptyStreak = 0;
          let maxChunkTokensCap = 8192;
          let liveTtsCursor = 0;
          let lastFinishReason: 'stop' | 'length' | 'other' = 'stop';
          const maxSafeChunks = Math.max(12, Math.ceil(targetWords / 250) + 6);
          if (shouldAutoSpeak) {
            startLiveTtsRef.current?.(streamId, cfg.languageMode);
          }

          const flushLongLiveSentences = (mergedText: string, forceTail = false) => {
            if (!shouldAutoSpeak || !mergedText) return;
            const plain = annotatedToPlainKanji(mergedText);
            if (plain.length <= liveTtsCursor) return;
            const pending = plain.slice(liveTtsCursor);
            if (forceTail) {
              if (pending.trim()) {
                liveTtsCursor = plain.length;
                appendLiveReadAloudSentence(pending.trim(), cfg.languageMode);
              }
              return;
            }
            const endRe = /[。！？!?\n]|\.(?=\s|$)/g;
            let m: RegExpExecArray | null = null;
            let lastEnd = -1;
            while ((m = endRe.exec(pending)) !== null) {
              lastEnd = m.index + m[0].length;
            }
            if (lastEnd > 0) {
              const ready = pending.slice(0, lastEnd).trim();
              liveTtsCursor += lastEnd;
              if (ready) appendLiveReadAloudSentence(ready, cfg.languageMode);
            }
          };

          while (
            !userStoppedLongGenRef.current &&
            !isStale() &&
            emptyStreak < 3 &&
            chunkIdx <= maxSafeChunks
          ) {
            const currentWords = countBilingualWords(accumulated);
            if (currentWords >= bounds.minWords) break;
            const plan = planNextLongFormChunk(
              currentWords,
              targetWords,
              chunkIdx,
              cfg.languageMode,
              maxChunkTokensCap,
            );
            const chunkPromptTurn =
              chunkIdx === 1
                ? buildLongFormInitialTurn(
                    originalUserForLong,
                    targetWords,
                    cfg.languageMode,
                    plan,
                  )
                : buildLongFormContinuationTurn(
                    originalUserForLong,
                    accumulated,
                    currentWords,
                    targetWords,
                    chunkIdx,
                    cfg.languageMode,
                    plan,
                  );

            const chunkMessages: AiChatTurn[] =
              chunkIdx === 1
                ? [...baseHistory, { role: 'user', text: chunkPromptTurn }]
                : [{ role: 'user', text: chunkPromptTurn }];

            let chunkUsage: AiUsageReport | null = null;
            let chunkFinishReason: 'stop' | 'length' | 'other' = 'stop';
            let chunkText = '';
            let gracefulCutText: string | null = null;
            const chunkCapsToTry =
              chunkIdx === 1
                ? [plan.maxTokens, 4096, 2048, 1024].filter(
                    (v, i, arr) => v <= plan.maxTokens && arr.indexOf(v) === i,
                  )
                : [plan.maxTokens];

            let succeeded = false;
            let lastChunkErr: unknown = null;
            for (const capTokens of chunkCapsToTry) {
              const chunkAbort = new AbortController();
              const onParentAbort = () => chunkAbort.abort();
              if (streamAbort.signal.aborted) chunkAbort.abort();
              else streamAbort.signal.addEventListener('abort', onParentAbort, { once: true });
              try {
                chunkUsage = null;
                chunkFinishReason = 'stop';
                gracefulCutText = null;
                chunkText = await callAiTutorModelStream(
                  cfg,
                  {
                    systemPrompt: longSystemPrompt,
                    messages: chunkMessages,
                    images: chunkIdx === 1 && callImages.length > 0 ? callImages : undefined,
                    maxTokensOverride: capTokens,
                    timeoutMsOverride: 0,
                    onVisionUnsupported: () => {
                      const msg =
                        'El modelo actual no admite visión · respondiendo solo con voz/texto.';
                      if (callScreenOnRef.current) showScreenNotice(msg);
                      else showCameraNotice(msg);
                    },
                    interactionKind: 'chat',
                  },
                  {
                    signal: chunkAbort.signal,
                    onUsage: (u) => {
                      chunkUsage = u;
                    },
                    onFinishReason: (r) => {
                      chunkFinishReason = r;
                    },
                    onToken: (_delta, partialChunk) => {
                      if (chunkAbort.signal.aborted || streamAbort.signal.aborted) return;
                      const safeChunk = sanitizeLongStreamingText(partialChunk);
                      const mergedLive = accumulated
                        ? stitchLongChunk(accumulated, safeChunk)
                        : safeChunk;
                      const liveWords = countBilingualWords(mergedLive);
                      const estOutLive =
                        totalOutTok + estimateJapaneseMixTokens(partialChunk);
                      const nowMs = performance.now();
                      const pctLive = Math.min(
                        99,
                        Math.max(1, Math.round((liveWords / targetWords) * 100)),
                      );
                      setLiveGenStats((prev) =>
                        prev && prev.msgId === streamId
                          ? {
                              ...prev,
                              elapsedMs: Math.max(0, Math.round(nowMs - prev.startedAt)),
                              estOutputTokens: estOutLive,
                              firstTokenAt: prev.firstTokenAt ?? nowMs,
                            }
                          : prev,
                      );
                      setGenProgress({
                        msgId: streamId,
                        pct: pctLive,
                        currentWords: liveWords,
                        targetWords,
                        chunkIndex: chunkIdx,
                        elapsedMs: Math.max(0, Math.round(nowMs - turnStartedAt)),
                        isLongForm: true,
                        autoLabel: lengthPlan.autoLabel,
                      });
                      if (!plan.isFinalPhase && liveWords >= plan.liveBoundaryStopWords) {
                        const cut = findCleanSentenceCutoff(
                          mergedLive,
                          currentWords + plan.chunkTargetWords,
                        );
                        if (cut) {
                          gracefulCutText = cut;
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === streamId ? { ...m, annotatedJa: cut } : m,
                            ),
                          );
                          flushLongLiveSentences(cut, false);
                          chunkAbort.abort();
                          return;
                        }
                      } else if (
                        plan.isFinalPhase &&
                        liveWords >= bounds.softMaxWords + 20
                      ) {
                        const cut = findCleanSentenceCutoff(mergedLive, bounds.minWords);
                        if (cut && countBilingualWords(cut) <= bounds.softMaxWords + 40) {
                          gracefulCutText = cut;
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === streamId ? { ...m, annotatedJa: cut } : m,
                            ),
                          );
                          flushLongLiveSentences(cut, false);
                          chunkAbort.abort();
                          return;
                        }
                      }
                      if (mergedLive) {
                        setMessages((prev) =>
                          prev.map((m) =>
                            m.id === streamId ? { ...m, annotatedJa: mergedLive } : m,
                          ),
                        );
                        flushLongLiveSentences(mergedLive, false);
                      }
                    },
                  },
                );
                if (capTokens < maxChunkTokensCap && chunkIdx === 1) {
                  maxChunkTokensCap = capTokens;
                }
                succeeded = true;
                break;
              } catch (err) {
                lastChunkErr = err;
                if (gracefulCutText) {
                  succeeded = true;
                  break;
                }
                if (userStoppedLongGenRef.current || streamAbort.signal.aborted) {
                  break;
                }
                const errMsg = err instanceof Error ? err.message : '';
                if (/400|422|max_tokens|context/i.test(errMsg) && capTokens > 1024) {
                  continue;
                }
                throw err;
              } finally {
                streamAbort.signal.removeEventListener('abort', onParentAbort);
              }
            }

            if (userStoppedLongGenRef.current) {
              if (chunkText.trim()) {
                accumulated = accumulated
                  ? stitchLongChunk(accumulated, chunkText)
                  : sanitizeLongStreamingText(chunkText);
              }
              break;
            }
            if (!succeeded) {
              if (accumulated.trim().length > 0) break;
              throw lastChunkErr ?? new Error('No se pudo generar la respuesta larga.');
            }

            const effectiveChunkText = gracefulCutText ?? chunkText;
            const uDone = chunkUsage as AiUsageReport | null;
            if (uDone) {
              hasExactUsage = true;
              totalInTok += uDone.inputTokens;
              totalOutTok += uDone.outputTokens;
              totalTokSum += uDone.totalTokens;
              if (typeof uDone.providerCostUsd === 'number') {
                hasAnyProviderCost = true;
                totalProviderCost += uDone.providerCostUsd;
              }
            } else {
              const estIn =
                estimateJapaneseMixTokens(longSystemPrompt) +
                chunkMessages.reduce((acc, t) => acc + estimateJapaneseMixTokens(t.text), 0);
              const estOut = estimateJapaneseMixTokens(effectiveChunkText);
              totalInTok += estIn;
              totalOutTok += estOut;
              totalTokSum += estIn + estOut;
            }

            const beforeWords = countBilingualWords(accumulated);
            const nextMerged = gracefulCutText
              ? gracefulCutText
              : accumulated
                ? stitchLongChunk(accumulated, chunkText)
                : sanitizeLongStreamingText(chunkText);
            const afterWords = countBilingualWords(nextMerged);
            if (afterWords <= beforeWords + 3) {
              emptyStreak += 1;
            } else {
              emptyStreak = 0;
              accumulated = nextMerged;
              lastFinishReason = gracefulCutText ? 'stop' : chunkFinishReason;
            }
            longChunkWordCount = afterWords;
            setMessages((prev) =>
              prev.map((m) => (m.id === streamId ? { ...m, annotatedJa: accumulated } : m)),
            );
            setGenProgress({
              msgId: streamId,
              pct: Math.min(100, Math.round((afterWords / targetWords) * 100)),
              currentWords: afterWords,
              targetWords,
              chunkIndex: chunkIdx,
              elapsedMs: Math.max(0, Math.round(performance.now() - turnStartedAt)),
              isLongForm: true,
              autoLabel: lengthPlan.autoLabel,
            });
            chunkIdx += 1;
          }

          // Micro-rescate si el último tramo terminó truncado por límite de tokens o a mitad de frase/escena
          let rescueCount = 0;
          while (
            !userStoppedLongGenRef.current &&
            !isStale() &&
            accumulated.trim().length > 0 &&
            rescueCount < 2 &&
            (lastFinishReason === 'length' || isAbruptEnding(accumulated))
          ) {
            rescueCount += 1;
            const rescuePrompt = buildRescueCloseTurn(
              originalUserForLong,
              accumulated,
              cfg.languageMode,
              110,
            );
            let rescueFinish = 'stop' as 'stop' | 'length' | 'other';
            let rescueUsage: AiUsageReport | null = null;
            try {
              const rescueChunk = await callAiTutorModelStream(
                cfg,
                {
                  systemPrompt: longSystemPrompt,
                  messages: [{ role: 'user', text: rescuePrompt }],
                  maxTokensOverride: 340,
                  timeoutMsOverride: 0,
                  interactionKind: 'chat',
                },
                {
                  signal: streamAbort.signal,
                  onUsage: (u) => {
                    rescueUsage = u;
                  },
                  onFinishReason: (r) => {
                    rescueFinish = r;
                  },
                  onToken: (_delta, partialRescue) => {
                    if (streamAbort.signal.aborted) return;
                    const mergedLive = stitchLongChunk(
                      accumulated,
                      sanitizeLongStreamingText(partialRescue),
                    );
                    if (mergedLive) {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === streamId ? { ...m, annotatedJa: mergedLive } : m,
                        ),
                      );
                    }
                  },
                },
              );
              const mergedRescue = stitchLongChunk(accumulated, rescueChunk);
              if (countBilingualWords(mergedRescue) > countBilingualWords(accumulated)) {
                accumulated = mergedRescue;
                longChunkWordCount = countBilingualWords(accumulated);
                const ru = rescueUsage as AiUsageReport | null;
                if (ru) {
                  hasExactUsage = true;
                  totalInTok += ru.inputTokens;
                  totalOutTok += ru.outputTokens;
                  totalTokSum += ru.totalTokens;
                }
                lastFinishReason = rescueFinish;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === streamId ? { ...m, annotatedJa: accumulated } : m,
                  ),
                );
              } else {
                break;
              }
            } catch {
              break;
            }
          }

          rawText = accumulated.trim();
          flushLongLiveSentences(rawText, true);
          finishLiveReadAloudStream();
        } else {
          const obsDur = params.observationMeta?.durationSec ?? 0;
          const obsMaxTokens = params.observationMeta
            ? obsDur <= 60
              ? 1400
              : obsDur <= 180
                ? 2400
                : obsDur <= 420
                  ? 3600
                  : 4096
            : lengthPlan.reason === 'implicit_medium'
              ? isCallKind
                ? 950
                : 1600
              : undefined;
          const estNormalWords = params.observationMeta
            ? Math.max(180, Math.round(obsDur * 1.4))
            : isCallKind
              ? 55
              : 95;
          let normalFinishReason = 'stop' as 'stop' | 'length' | 'other';
          rawText = await callAiTutorModelStream(
            cfg,
            {
              systemPrompt,
              messages: historyTurns,
              audioBase64,
              audioMimeType,
              images: callImages.length > 0 ? callImages : undefined,
              maxTokensOverride: useSubtitleDeckMode ? 4096 : obsMaxTokens,
              timeoutMsOverride: 0,
              onVisionUnsupported: () => {
                const msg =
                  'El modelo actual no admite visión · respondiendo solo con voz/texto.';
                if (callScreenOnRef.current) showScreenNotice(msg);
                else showCameraNotice(msg);
              },
              interactionKind: params.kind,
            },
            {
              signal: streamAbort.signal,
              onUsage: (u) => {
                reportedUsage = u;
              },
              onFinishReason: (r) => {
                normalFinishReason = r;
              },
              onToken: (_delta, fullText) => {
                if (streamAbort.signal.aborted) return;
                const estOutNow = estimateJapaneseMixTokens(fullText);
                const nowMs = performance.now();
                const wordsNow = countBilingualWords(fullText);
                const pctNow = Math.min(96, Math.max(4, Math.round((wordsNow / estNormalWords) * 90)));
                setLiveGenStats((prev) =>
                  prev && prev.msgId === streamId
                    ? {
                        ...prev,
                        elapsedMs: Math.max(0, Math.round(nowMs - prev.startedAt)),
                        estOutputTokens: estOutNow,
                        firstTokenAt: prev.firstTokenAt ?? nowMs,
                      }
                    : prev,
                );
                setGenProgress({
                  msgId: streamId,
                  pct: pctNow,
                  currentWords: wordsNow,
                  targetWords: 0,
                  chunkIndex: 1,
                  elapsedMs: Math.max(0, Math.round(nowMs - turnStartedAt)),
                  isLongForm: false,
                });
                if (/^\s*SILENCIO\s*$/i.test(fullText)) return;
                const preview = extractStreamingPreview(fullText);
                const safeJa = sanitizeStreamingAnnotatedJa(preview.annotatedJa);
                if (!safeJa) return;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === streamId
                      ? {
                          ...m,
                          annotatedJa: safeJa,
                          translationEs: preview.translationEs || m.translationEs,
                        }
                      : m,
                  ),
                );
                flushCompleteSentences(
                  safeJa,
                  preview.translationEs || '',
                  preview.isJaComplete,
                  preview.isEsComplete,
                );
              },
            },
          );

          // Micro-rescate en modo Auto / normal si se cortó a mitad de frase o escena
          if (
            !streamAbort.signal.aborted &&
            !isStale() &&
            !/^\s*SILENCIO\s*[.。!]?\s*$/i.test(rawText.trim()) &&
            (normalFinishReason === 'length' ||
              (isAbruptEnding(rawText) && rawText.trim().length >= 80))
          ) {
            try {
              const rescuePrompt = buildRescueCloseTurn(
                userText || turnTextForModel,
                rawText,
                cfg.languageMode,
                100,
              );
              const rescueTail = await callAiTutorModelStream(
                cfg,
                {
                  systemPrompt: buildLongFormSystemPrompt(
                    systemPrompt,
                    cfg.languageMode,
                    Math.max(120, countBilingualWords(rawText) + 60),
                    isCallKind,
                  ),
                  messages: [{ role: 'user', text: rescuePrompt }],
                  maxTokensOverride: 360,
                  timeoutMsOverride: 0,
                  interactionKind: 'chat',
                },
                {
                  signal: streamAbort.signal,
                  onToken: (_delta, partialRescue) => {
                    if (streamAbort.signal.aborted) return;
                    const mergedLive = stitchLongChunk(
                      rawText,
                      sanitizeLongStreamingText(partialRescue),
                    );
                    if (mergedLive) {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === streamId ? { ...m, annotatedJa: mergedLive } : m,
                        ),
                      );
                    }
                  },
                },
              );
              const stitched = stitchLongChunk(rawText, rescueTail);
              if (countBilingualWords(stitched) > countBilingualWords(rawText)) {
                rawText = stitched;
              }
            } catch {
              // Mantener la respuesta ya generada
            }
          }
        }

        if ((streamAbort.signal.aborted && !userStoppedLongGenRef.current) || isStale()) return;
        // Fallback de silencio cuando Gemini recibe audio directo sin STT local
        if (!isLongForm && params.audioBlob && /^\s*SILENCIO\s*[.。!]?\s*$/i.test(rawText.trim())) {
          messagesRef.current = currentMessages;
          setMessages(currentMessages);
          if (isCallKind) {
            flashCallNotice('Sonido sin palabras ignorado · escuchando…');
            if (callActiveRef.current) {
              setCallPhase(
                callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle',
              );
            }
          }
          return;
        }

        const parsed = useSubtitleDeckMode
          ? {
              replyAnnotatedJa: rawText || '',
              translationEs: undefined,
              feedbackEs: undefined,
              heardJa: undefined,
              pronunciationScore: undefined,
              pronunciationFeedbackEs: undefined,
            }
          : isLongForm
            ? {
                replyAnnotatedJa: rawText || 'Respuesta detenida antes de generar texto.',
                translationEs: undefined,
                feedbackEs: undefined,
                heardJa: undefined,
                pronunciationScore: undefined,
                pronunciationFeedbackEs: undefined,
              }
            : parseAiTutorReply(rawText);

        // Red de seguridad para modelos locales pequeños en Full Español si aún respondieron en japonés
        if (
          cfg.languageMode === 'es_only' &&
          !useSubtitleDeckMode &&
          !isLongForm &&
          !streamAbort.signal.aborted &&
          !isStale()
        ) {
          const userAskedJapanese =
            /\b(c[oó]mo\s+se\s+dice|en\s+japon[eé]s|escribe\s+en\s+japon[eé]s|dilo\s+en\s+japon[eé]s|traduce\s+al\s+japon[eé]s)\b/i.test(
              userText,
            );
          const replyPlainChk = annotatedToPlainKanji(parsed.replyAnnotatedJa);
          const jaOutN = (replyPlainChk.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
          const latOutN = (replyPlainChk.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
          if (!userAskedJapanese && jaOutN >= 4 && latOutN < 6) {
            try {
              const rewriteRaw = await callAiTutorModel(cfg, {
                systemPrompt:
                  'Responde ÚNICAMENTE en español natural y claro. PROHIBIDO escribir caracteres japoneses.',
                messages: [
                  {
                    role: 'user',
                    text: `El usuario dijo: "${userText || 'Hola'}".\nResponde o traduce esta respuesta al español natural en 1–2 frases cortas (sin japonés): "${replyPlainChk}"`,
                  },
                ],
                maxTokensOverride: 160,
                thinkingLevelOverride: 'low',
                temperatureOverride: 0.3,
                timeoutMsOverride: 0,
                interactionKind: 'chat',
              });
              const cleanRewrite = rewriteRaw
                .replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '')
                .replace(/^\s*(?:RESP|ES|JA)\s*:\s*/i, '')
                .replace(/^["'«»]+|["'«»]+$/g, '')
                .trim();
              const rwLatN = (cleanRewrite.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || []).length;
              if (rwLatN >= 4) {
                parsed.replyAnnotatedJa = cleanRewrite;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === streamId ? { ...m, annotatedJa: cleanRewrite } : m,
                  ),
                );
              }
            } catch {
              // Conservar respuesta original si falla la reescritura
            }
          }
        }
        const { matchedCards, newlyDiscoveredIds } = scanDeckWordsInText(
          parsed.replyAnnotatedJa,
          sourceCards,
          activeProfile?.srsMap ?? {},
        );
        if (newlyDiscoveredIds.length > 0 && aiConfigRef.current.autoTeachUnknown) {
          await onDiscoverCards(newlyDiscoveredIds);
        }

        const durationMs = Math.max(1, Math.round(performance.now() - turnStartedAt));
        const usageNow = reportedUsage as AiUsageReport | null;
        const inpTok = isLongForm ? totalInTok : (usageNow?.inputTokens ?? estInputWithMedia);
        const outTok = isLongForm
          ? totalOutTok
          : (usageNow?.outputTokens ?? estimateJapaneseMixTokens(rawText));
        const totTok = isLongForm ? totalTokSum : (usageNow?.totalTokens ?? inpTok + outTok);
        const provCost = isLongForm
          ? hasAnyProviderCost
            ? totalProviderCost
            : undefined
          : usageNow?.providerCostUsd;
        const finalWordCount = isLongForm
          ? longChunkWordCount || countBilingualWords(parsed.replyAnnotatedJa)
          : countBilingualWords(parsed.replyAnnotatedJa);
        const turnMetrics: AiTurnMetrics = {
          inputTokens: inpTok,
          outputTokens: outTok,
          totalTokens: totTok,
          durationMs,
          costUsd: computeAiTurnCostUsd(modelQuotaRef.current, inpTok, outTok, provCost),
          isLocal: modelQuotaRef.current.isLocal,
          isEstimated: isLongForm ? !hasExactUsage : !usageNow,
          modelId: cfg.model,
          provider: cfg.provider,
        };

        const finalItem: AiChatMessageRecord = {
          id: streamId,
          role: 'assistant',
          annotatedJa: parsed.replyAnnotatedJa,
          translationEs: parsed.translationEs,
          feedbackEs: parsed.feedbackEs,
          heardJa: parsed.heardJa || sttTranscript || undefined,
          pronunciationScore: parsed.pronunciationScore,
          pronunciationFeedbackEs: parsed.pronunciationFeedbackEs,
          matchedCardIds: matchedCards.map((c) => c.id),
          newlyDiscoveredIds,
          isDemo: false,
          metrics: turnMetrics,
          webSources: webSources.length > 0 ? webSources : undefined,
          webSearchQuery: activeWebQuery || undefined,
          wordCount: finalWordCount,
          targetWordCount: isLongForm ? targetWords : undefined,
          researchTrace,
        };

        if (!isLongForm && !useSubtitleDeckMode) {
          flushCompleteSentences(parsed.replyAnnotatedJa, parsed.translationEs || '', true, true);
        }

        const finalMessages = [...updatedMessages, finalItem];
        messagesRef.current = finalMessages;
        setMessages(finalMessages);
        void persistMessagesToSession(finalMessages);
        if (isCallKind) {
          if (
            !speechDrainingRef.current &&
            speechQueueRef.current.length === 0 &&
            !readAloudSessionRef.current &&
            callActiveRef.current
          ) {
            setCallPhase(callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle');
          }
        }
      } catch (err) {
        if (isStale()) return;
        const msg = err instanceof Error ? err.message : 'Error al comunicar con la IA.';
        setErrorMsg(msg);
        // Quitar cualquier burbuja o tarjeta placeholder vacía si falló antes del primer token
        if (messagesRef.current.some((m) => m.role === 'assistant' && !m.annotatedJa)) {
          const cleaned = messagesRef.current.filter(
            (m) => !(m.role === 'assistant' && !m.annotatedJa),
          );
          messagesRef.current = cleaned;
          setMessages(cleaned);
        }
        if (params.kind === 'call') {
          if (callActiveRef.current) {
            setCallPhase(callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle');
          }
        }
      } finally {
        if (myTurnId === activeTurnSeqRef.current) {
          activeStreamAbortRef.current = null;
          setStreamingMsgId(null);
          setLiveGenStats(null);
          setGenProgress(null);
          setWebSearchingQuery(null);
          setResearchProgress(null);
          skipResearchToAnswerRef.current = false;
          userStoppedLongGenRef.current = false;
          finishLiveReadAloudStream();
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [
      abortSubtitleRefiner,
      activeProfile?.srsMap,
      appendLiveReadAloudSentence,
      applyStructuredAssistantReply,
      cancelScreenObservation,
      deckContext,
      enqueueSpeechSentence,
      finishLiveReadAloudStream,
      flashCallNotice,
      getFrozenSystemPrompt,
      onDiscoverCards,
      persistMessagesToSession,
      resetStreamingAndVoice,
      sourceCards,
      speakTutorText,
      startScreenObservation,
      sttDeckWordsJa,
    ],
  );
  sendTurnRef.current = sendTurn;

  const startCallTurnRecording = useCallback(() => {
    const stream = recordStreamRef.current ?? streamRef.current;
    if (!stream || recorderRef.current) return;
    try {
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      recordingStartedAtRef.current = performance.now();
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        recorderRef.current = null;
        const durationMs = performance.now() - recordingStartedAtRef.current;
        const discard = discardNextRecordingRef.current;
        discardNextRecordingRef.current = false;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        chunksRef.current = [];
        if (discard || !callActiveRef.current || durationMs < 220 || blob.size < 900) return;
        void sendTurnRef.current?.({ kind: 'call', audioBlob: blob });
      };
      recorderRef.current = rec;
      rec.start();
      setCallPhase('speaking');
    } catch {
      setErrorMsg('No se pudo iniciar la grabación de audio para la llamada.');
    }
  }, []);

  const stopCallTurnRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    vadSpeakingRef.current = false;
    vadSilenceStartRef.current = null;
  }, []);

  const handleBargeIn = useCallback(() => {
    resetStreamingAndVoice();
    bumpSttStreamGen();
    echoCooldownUntilRef.current = performance.now() + 250;
    if (callActiveRef.current) {
      setCallPhase(callMicLiveRef.current && !callMicMutedRef.current ? 'listening' : 'idle');
    }
  }, [bumpSttStreamGen, resetStreamingAndVoice]);

  const startFallbackRmsLoop = useCallback(() => {
    if (fallbackLoopActiveRef.current || !analyserRef.current || !audioCtxRef.current) return;
    fallbackLoopActiveRef.current = true;
    const analyser = analyserRef.current;
    const samples = new Uint8Array(analyser.frequencyBinCount);
    const loop = () => {
      if (!callActiveRef.current || !analyserRef.current || !fallbackLoopActiveRef.current) return;
      const now = performance.now();
      if (
        callMicMutedRef.current ||
        callPhaseRef.current === 'ai_speaking' ||
        now < echoCooldownUntilRef.current
      ) {
        setMicLevel(0);
        vadOnsetStartRef.current = null;
        rafRef.current = requestAnimationFrame(loop);
        return;
      }
      analyser.getByteTimeDomainData(samples);
      let sumSq = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const v = (samples[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / samples.length);
      const nsOn = aiConfigRef.current.noiseSuppression;
      if (!vadSpeakingRef.current && rms < noiseFloorRef.current * 1.9 + 0.015) {
        noiseFloorRef.current = Math.max(
          0.006,
          Math.min(0.055, noiseFloorRef.current * 0.94 + rms * 0.06),
        );
      }
      const speechThreshold = nsOn
        ? Math.max(0.025, noiseFloorRef.current * 2.0 + 0.012)
        : 0.03;
      if (!busyRef.current && !editingMsgIdRef.current) {
        if (rms > speechThreshold) {
          vadSilenceStartRef.current = null;
          if (!vadSpeakingRef.current) {
            if (vadOnsetStartRef.current === null) vadOnsetStartRef.current = now;
            if (now - vadOnsetStartRef.current >= 140) {
              vadOnsetStartRef.current = null;
              vadSpeakingRef.current = true;
              startCallTurnRecording();
            }
          }
        } else {
          vadOnsetStartRef.current = null;
          if (vadSpeakingRef.current) {
            if (vadSilenceStartRef.current === null) {
              vadSilenceStartRef.current = now;
            } else if (now - vadSilenceStartRef.current > 1150) {
              stopCallTurnRecording();
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [startCallTurnRecording, stopCallTurnRecording]);

  const drainPcmStreamQueue = useCallback(async () => {
    if (pcmSendingRef.current) return;
    pcmSendingRef.current = true;
    try {
      while ((pcmQueueRef.current.length > 0 || muteFlushPendingRef.current) && callActiveRef.current) {
        if (
          sttModelSwitchingRef.current ||
          editingMsgIdRef.current !== null ||
          busyRef.current ||
          callPhaseRef.current === 'ai_speaking' ||
          (callMicMutedRef.current && !muteFlushPendingRef.current) ||
          (!muteFlushPendingRef.current && performance.now() < echoCooldownUntilRef.current)
        ) {
          muteFlushPendingRef.current = false;
          pcmQueueRef.current = [];
          break;
        }
        const isFlush = muteFlushPendingRef.current;
        muteFlushPendingRef.current = false;
        // Concatenar bloques pendientes para evitar retrasos si Whisper estuvo ocupado
        const pendingChunks = pcmQueueRef.current.splice(0, pcmQueueRef.current.length);
        const totalLen = pendingChunks.reduce((acc, c) => acc + c.length, 0);
        let b64 = '';
        if (totalLen > 0) {
          const merged = new Int16Array(totalLen);
          let offset = 0;
          for (const c of pendingChunks) {
            merged.set(c, offset);
            offset += c.length;
          }
          b64 = int16ToBase64(merged);
        }
        const myGen = sttStreamGenRef.current;
        const res = await pushSttStreamChunk(b64, aiConfigRef.current.languageMode, isFlush);
        if (
          myGen !== sttStreamGenRef.current ||
          editingMsgIdRef.current !== null ||
          !callActiveRef.current ||
          busyRef.current ||
          (callPhaseRef.current as string) === 'ai_speaking'
        ) {
          break;
        }

        if (!res) {
          // Worker local no disponible -> activar fallback clásico
          localSttFallbackRef.current = true;
          if (pcmProcessorRef.current) {
            try {
              pcmProcessorRef.current.onaudioprocess = null;
              pcmProcessorRef.current.disconnect();
            } catch {
              // Ignorar
            }
            pcmProcessorRef.current = null;
          }
          if (callMicMutedRef.current && !busyRef.current && (callPhaseRef.current as string) !== 'ai_speaking') {
            setLiveHeardPreview('');
            setMicLevel(0);
            setCallPhase('idle');
          } else {
            startFallbackRmsLoop();
          }
          break;
        }

        if (res.state === 'final' && res.word_detected && res.text) {
          if (isTextOverlapVideoEcho(res.text, recentScreenSubEntriesRef.current)) {
            pcmQueueRef.current = [];
            pcmAccumRef.current = [];
            muteFlushPendingRef.current = false;
            setLiveHeardPreview('');
            setMicLevel(0);
            if (callPhaseRef.current === 'speaking') {
              setCallPhase('listening');
            }
            flashCallNotice('Audio de video ignorado · escuchando solo tu voz');
            continue;
          }
          pcmQueueRef.current = [];
          pcmAccumRef.current = [];
          muteFlushPendingRef.current = false;
          setLiveHeardPreview('');
          setMicLevel(0);
          void sendTurnRef.current?.({ kind: 'call', preTranscribedText: res.text });
          break;
        }

        if (callMicMutedRef.current && !muteFlushPendingRef.current) {
          setLiveHeardPreview('');
          setMicLevel(0);
          if (!busyRef.current && (callPhaseRef.current as string) !== 'ai_speaking') {
            setCallPhase('idle');
          }
          break;
        }

        if (res.state === 'hearing_words' && res.word_detected) {
          if (
            res.partial_text &&
            isTextOverlapVideoEcho(res.partial_text, recentScreenSubEntriesRef.current)
          ) {
            setLiveHeardPreview('');
            setMicLevel(0);
            if (callPhaseRef.current === 'speaking') {
              setCallPhase('listening');
            }
            continue;
          }
          setCallPhase('speaking');
          setLiveHeardPreview(res.partial_text || '');
          setMicLevel(0.65);
        } else if (
          res.echo_blocked ||
          res.reason === 'pc_audio_echo' ||
          res.reason === 'video_subtitle_echo'
        ) {
          setLiveHeardPreview('');
          setMicLevel(0);
          if (callPhaseRef.current === 'speaking') {
            setCallPhase('listening');
          }
        } else {
          // Silencio, ruido, música o idioma distinto de ES/JA -> orbe completamente quieto
          setLiveHeardPreview('');
          setMicLevel(0);
          if (callPhaseRef.current === 'speaking') {
            setCallPhase('listening');
          }
        }
      }
    } finally {
      pcmSendingRef.current = false;
    }
  }, [flashCallNotice, startFallbackRmsLoop]);
  drainPcmStreamQueueRef.current = drainPcmStreamQueue;

  const startVoiceCall = useCallback(async (overrideNs?: boolean, keepMuted = false) => {
    const attemptSeq = ++callAttemptSeqRef.current;
    setErrorMsg('');
    setCallMicNotice('');
    setLiveHeardPreview('');
    const useNs =
      typeof overrideNs === 'boolean' ? overrideNs : aiConfigRef.current.noiseSuppression;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    fallbackLoopActiveRef.current = false;
    pcmSendingRef.current = false;
    if (pcmProcessorRef.current) {
      try {
        pcmProcessorRef.current.onaudioprocess = null;
        pcmProcessorRef.current.disconnect();
      } catch {
        // Ignorar
      }
      pcmProcessorRef.current = null;
    }
    if (pcmMuteGainRef.current) {
      try {
        pcmMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      pcmMuteGainRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      discardNextRecordingRef.current = true;
      try {
        recorderRef.current.stop();
      } catch {
        // Ignorar
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    recordStreamRef.current = null;
    analyserRef.current = null;
    vadSpeakingRef.current = false;
    vadSilenceStartRef.current = null;
    vadOnsetStartRef.current = null;
    noiseFloorRef.current = 0.012;
    bumpSttStreamGen();

    // Silenciar suavemente la música de fondo para que nunca entre por el micrófono
    soundEngine.setCallDucking(true);
    callActiveRef.current = true;
    callMicMutedRef.current = keepMuted;
    setCallActive(true);
    setCallMicMuted(keepMuted);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      callMicLiveRef.current = false;
      setCallMicLive(false);
      setCallPhase('idle');
      setCallMicNotice(
        'Micrófono no disponible · puedes escribir abajo y la IA te responderá con voz.',
      );
      return;
    }

    try {
      const audioConstraints = await pickPhysicalMicConstraints(useNs);
      if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) return;
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });
      if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) {
        rawStream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (keepMuted) {
        rawStream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      const primaryTrack = rawStream.getAudioTracks()[0];
      if (primaryTrack) {
        primaryTrack.onended = () => {
          if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) return;
          callMicLiveRef.current = false;
          setCallMicLive(false);
          setMicLevel(0);
          setLiveHeardPreview('');
          if (pcmProcessorRef.current) {
            try {
              pcmProcessorRef.current.onaudioprocess = null;
              pcmProcessorRef.current.disconnect();
            } catch {
              // Ignorar
            }
            pcmProcessorRef.current = null;
          }
          fallbackLoopActiveRef.current = false;
          if (!busyRef.current && callPhaseRef.current !== 'ai_speaking') {
            setCallPhase('idle');
          }
          setCallMicNotice(
            'Se desconectó el micrófono · pulsa el icono de micrófono para reconectar o escribe abajo.',
          );
        };
      }
      streamRef.current = rawStream;
      const { audioCtx, outputNode, analyser, recordStream } = buildProcessedMicStream(
        rawStream,
        useNs,
      );
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) {
        rawStream.getTracks().forEach((t) => t.stop());
        audioCtx.close().catch(() => {});
        return;
      }
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      recordStreamRef.current = recordStream;

      callMicLiveRef.current = true;
      setCallMicLive(true);
      if (!busyRef.current && callPhaseRef.current !== 'ai_speaking') {
        setCallPhase(keepMuted ? 'idle' : 'listening');
      }

      if (localSttFallbackRef.current || typeof audioCtx.createScriptProcessor !== 'function') {
        startFallbackRmsLoop();
        return;
      }

      if (!callScreenSubsOnRef.current) {
        void startSystemEchoRefCapture(
          callScreenOnRef.current ? screenStreamRef.current : null,
        );
      }

      // Captura continua PCM16 16 kHz -> Silero VAD + faster-whisper (solo activa el orbe con palabras reales)
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;
      outputNode.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);
      pcmProcessorRef.current = processor;
      pcmMuteGainRef.current = muteGain;

      const TARGET_CHUNK = 4096; // 256 ms a 16 kHz
      processor.onaudioprocess = (ev) => {
        if (!callActiveRef.current || callMicMutedRef.current) return;
        if (
          busyRef.current ||
          callPhaseRef.current === 'ai_speaking' ||
          performance.now() < echoCooldownUntilRef.current
        ) {
          pcmAccumRef.current = [];
          return;
        }
        const channel = ev.inputBuffer.getChannelData(0);
        const resampled = downsampleFloat32ToInt16(channel, audioCtx.sampleRate, 16000);
        for (let i = 0; i < resampled.length; i += 1) {
          pcmAccumRef.current.push(resampled[i]);
        }
        if (pcmAccumRef.current.length >= TARGET_CHUNK) {
          const slice = Int16Array.from(pcmAccumRef.current.splice(0, TARGET_CHUNK));
          if (pcmQueueRef.current.length < 16) {
            pcmQueueRef.current.push(slice);
          }
          void drainPcmStreamQueueRef.current?.();
        }
      };
    } catch {
      if (attemptSeq !== callAttemptSeqRef.current || !callActiveRef.current) return;
      callMicLiveRef.current = false;
      setCallMicLive(false);
      setCallPhase('idle');
      setMicLevel(0);
      setCallMicNotice(
        'Micrófono no disponible · puedes escribir abajo y la IA te responderá con voz.',
      );
    }
  }, [bumpSttStreamGen, startFallbackRmsLoop, startSystemEchoRefCapture]);

  const toggleNoiseSuppression = useCallback(() => {
    soundEngine.playHover();
    const nextNs = !aiConfigRef.current.noiseSuppression;
    void updateAiPrefs({ noiseSuppression: nextNs });
    if (callActiveRef.current && callMicLiveRef.current) {
      void startVoiceCall(nextNs, callMicMutedRef.current);
    }
  }, [startVoiceCall]);

  const toggleCallMicMute = useCallback(() => {
    soundEngine.playHover();
    if (!callMicLiveRef.current) {
      void startVoiceCall();
      return;
    }
    const nextMuted = !callMicMutedRef.current;
    callMicMutedRef.current = nextMuted;
    setCallMicMuted(nextMuted);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted;
      });
    }
    if (nextMuted) {
      setMicLevel(0);
      // No descartar lo que el usuario ya dijo ni interrumpir una respuesta en curso:
      // simplemente dejamos de capturar audio nuevo y finalizamos cualquier frase ya en búfer.
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        discardNextRecordingRef.current = false;
        stopCallTurnRecording();
      } else if (
        !localSttFallbackRef.current &&
        !busyRef.current &&
        callPhaseRef.current !== 'ai_speaking' &&
        editingMsgIdRef.current === null
      ) {
        if (pcmAccumRef.current.length > 0) {
          const tail = pcmAccumRef.current.splice(0, pcmAccumRef.current.length);
          pcmQueueRef.current.push(Int16Array.from(tail));
        }
        muteFlushPendingRef.current = true;
        void drainPcmStreamQueueRef.current?.();
      } else if (!busyRef.current && callPhaseRef.current !== 'ai_speaking') {
        setLiveHeardPreview('');
        setCallPhase('idle');
      }
    } else if (!busyRef.current && callPhaseRef.current !== 'ai_speaking') {
      muteFlushPendingRef.current = false;
      bumpSttStreamGen();
      setCallPhase('listening');
    } else {
      muteFlushPendingRef.current = false;
    }
  }, [bumpSttStreamGen, startVoiceCall, stopCallTurnRecording]);

  const handleHangUp = useCallback(() => {
    soundEngine.playCancel();
    resetStreamingAndVoice();
    stopCallResources();
    setEditingMsgId(null);
    setEditingText('');
    setCallInputText('');
    setSubTab('chat');
  }, [resetStreamingAndVoice, stopCallResources]);

  const handleOpenLiveCall = useCallback(() => {
    soundEngine.playHover();
    setPlusMenuOpen(false);
    setPlusSubmenuOpen(false);
    setModelMenuOpen(false);
    setThinkingSubmenuOpen(false);
    stopChatDictationRef.current?.(false);
    setSubTab('call');
    void startVoiceCall();
  }, [startVoiceCall]);

  const handleSendCallText = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const text = callInputText.trim();
      if (!text) return;
      if (busyRef.current && callPhaseRef.current !== 'ai_speaking') return;
      resetStreamingAndVoice();
      setLiveHeardPreview('');
      bumpSttStreamGen();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        discardNextRecordingRef.current = true;
        stopCallTurnRecording();
      }
      setCallInputText('');
      void sendTurn({ kind: 'call', userText: text, demoMode: !aiReady });
    },
    [aiReady, bumpSttStreamGen, callInputText, resetStreamingAndVoice, sendTurn, stopCallTurnRecording],
  );

  const releaseChatMicHardware = useCallback(() => {
    if (chatPcmProcessorRef.current) {
      try {
        chatPcmProcessorRef.current.onaudioprocess = null;
        chatPcmProcessorRef.current.disconnect();
      } catch {
        // Ignorar
      }
      chatPcmProcessorRef.current = null;
    }
    if (chatPcmMuteGainRef.current) {
      try {
        chatPcmMuteGainRef.current.disconnect();
      } catch {
        // Ignorar
      }
      chatPcmMuteGainRef.current = null;
    }
    if (chatStreamRef.current) {
      chatStreamRef.current.getTracks().forEach((t) => t.stop());
      chatStreamRef.current = null;
    }
    if (chatAudioCtxRef.current) {
      chatAudioCtxRef.current.close().catch(() => {});
      chatAudioCtxRef.current = null;
    }
    if (!callActiveRef.current) {
      soundEngine.setCallDucking(false);
    }
  }, []);

  const startChatFallbackRecorder = useCallback(
    async (myGen: number) => {
      if (typeof MediaRecorder === 'undefined' || !chatStreamRef.current) return;
      try {
        const useNs = aiConfigRef.current.noiseSuppression;
        const { recordStream } = buildProcessedMicStream(chatStreamRef.current, useNs);
        const rec = new MediaRecorder(recordStream);
        const startedAt = performance.now();
        chatChunksRef.current = [];
        chatRecRef.current = rec;
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chatChunksRef.current.push(ev.data);
        };
        rec.onstop = () => {
          chatRecRef.current = null;
          const discard = discardChatRecRef.current;
          discardChatRecRef.current = false;
          const durMs = performance.now() - startedAt;
          const blob = new Blob(chatChunksRef.current, { type: rec.mimeType || 'audio/webm' });
          chatChunksRef.current = [];
          releaseChatMicHardware();
          if (discard || myGen !== chatDictateGenRef.current || durMs < 220 || blob.size < 600) {
            setChatTranscribing(false);
            return;
          }
          setChatTranscribing(true);
          void (async () => {
            try {
              const wav = await encodeBlobToWav16kBase64(blob);
              const sttRes = await transcribeSpokenAudio(
                aiConfigRef.current,
                wav.base64,
                wav.mimeType,
                aiConfigRef.current.languageMode,
                sttDeckWordsJa,
              );
              if (myGen !== chatDictateGenRef.current) return;
              if (sttRes?.ok && !sttRes.ignored && sttRes.text) {
                const combined = joinDictatedText(chatDictateBaseRef.current, sttRes.text);
                chatDictateBaseRef.current = combined;
                setInputText(combined);
                requestAnimationFrame(() => chatInputRef.current?.focus());
              } else if (!sttRes) {
                setErrorMsg(
                  'No se detectó el motor de voz local (faster-whisper) para dictar en el chat.',
                );
              }
            } catch {
              if (myGen === chatDictateGenRef.current) {
                setErrorMsg('No se pudo transcribir el dictado.');
              }
            } finally {
              if (myGen === chatDictateGenRef.current) {
                setChatTranscribing(false);
              }
            }
          })();
        };
        rec.start();
      } catch {
        setChatTranscribing(false);
        setErrorMsg('No se pudo iniciar la grabación de dictado.');
      }
    },
    [releaseChatMicHardware, sttDeckWordsJa],
  );

  const drainChatDictateQueue = useCallback(async () => {
    if (chatPcmSendingRef.current) return;
    chatPcmSendingRef.current = true;
    try {
      while (chatPcmQueueRef.current.length > 0 || chatFlushPendingRef.current) {
        if (!chatRecordingRef.current && !chatFlushPendingRef.current) {
          chatPcmQueueRef.current = [];
          break;
        }
        const isFlush = chatFlushPendingRef.current;
        chatFlushPendingRef.current = false;
        const pendingChunks = chatPcmQueueRef.current.splice(0, chatPcmQueueRef.current.length);
        const totalLen = pendingChunks.reduce((acc, c) => acc + c.length, 0);
        let b64 = '';
        if (totalLen > 0) {
          const merged = new Int16Array(totalLen);
          let offset = 0;
          for (const c of pendingChunks) {
            merged.set(c, offset);
            offset += c.length;
          }
          b64 = int16ToBase64(merged);
        }
        const myGen = chatDictateGenRef.current;
        const res = await pushSttStreamChunk(b64, aiConfigRef.current.languageMode, isFlush);
        if (myGen !== chatDictateGenRef.current) break;

        if (!res) {
          chatSttFallbackRef.current = true;
          if (chatPcmProcessorRef.current) {
            try {
              chatPcmProcessorRef.current.onaudioprocess = null;
              chatPcmProcessorRef.current.disconnect();
            } catch {
              // Ignorar
            }
            chatPcmProcessorRef.current = null;
          }
          if (chatRecordingRef.current) {
            void startChatFallbackRecorder(myGen);
          } else {
            setChatTranscribing(false);
          }
          break;
        }

        if (res.state === 'final' && res.word_detected && res.text) {
          const combined = joinDictatedText(chatDictateBaseRef.current, res.text);
          chatDictateBaseRef.current = combined;
          setInputText(combined);
          requestAnimationFrame(() => chatInputRef.current?.focus());
          if (isFlush || !chatRecordingRef.current) {
            setChatTranscribing(false);
            break;
          }
        } else if (
          res.state === 'hearing_words' &&
          res.word_detected &&
          res.partial_text &&
          chatRecordingRef.current
        ) {
          setInputText(joinDictatedText(chatDictateBaseRef.current, res.partial_text));
        } else if (isFlush || !chatRecordingRef.current) {
          setChatTranscribing(false);
          break;
        }
      }
    } finally {
      chatPcmSendingRef.current = false;
      if (!chatRecordingRef.current && !chatFlushPendingRef.current) {
        setChatTranscribing(false);
      }
    }
  }, [startChatFallbackRecorder]);

  const stopChatDictation = useCallback(
    (flushFinal: boolean) => {
      const wasFallbackActive = Boolean(
        chatRecRef.current && chatRecRef.current.state !== 'inactive',
      );
      chatRecordingRef.current = false;
      setChatRecording(false);

      if (!flushFinal) {
        chatDictateGenRef.current += 1;
        chatFlushPendingRef.current = false;
        chatPcmAccumRef.current = [];
        chatPcmQueueRef.current = [];
        setChatTranscribing(false);
        if (wasFallbackActive) {
          discardChatRecRef.current = true;
          try {
            chatRecRef.current?.stop();
          } catch {
            // Ignorar
          }
        }
        releaseChatMicHardware();
        if (!callActiveRef.current) {
          void resetSttStream();
        }
        return;
      }

      if (wasFallbackActive) {
        discardChatRecRef.current = false;
        setChatTranscribing(true);
        try {
          chatRecRef.current?.stop();
        } catch {
          releaseChatMicHardware();
          setChatTranscribing(false);
        }
        return;
      }

      releaseChatMicHardware();
      if (chatPcmAccumRef.current.length > 0) {
        const tail = chatPcmAccumRef.current.splice(0, chatPcmAccumRef.current.length);
        chatPcmQueueRef.current.push(Int16Array.from(tail));
      }
      chatFlushPendingRef.current = true;
      setChatTranscribing(true);
      void drainChatDictateQueue();
    },
    [drainChatDictateQueue, releaseChatMicHardware],
  );
  stopChatDictationRef.current = stopChatDictation;

  const toggleChatMic = async () => {
    soundEngine.playHover();
    if (chatRecordingRef.current) {
      stopChatDictation(true);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Este dispositivo no permite dictar por micrófono en el chat.');
      return;
    }
    const myGen = ++chatDictateGenRef.current;
    setErrorMsg('');
    chatSttFallbackRef.current = false;
    chatFlushPendingRef.current = false;
    chatPcmAccumRef.current = [];
    chatPcmQueueRef.current = [];
    chatDictateBaseRef.current = inputText;
    setChatTranscribing(false);
    try {
      await resetSttStream();
      if (myGen !== chatDictateGenRef.current) return;
      const useNs = aiConfigRef.current.noiseSuppression;
      soundEngine.setCallDucking(true);
      soundEngine.stopVoice();
      const audioConstraints = await pickPhysicalMicConstraints(useNs);
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });
      if (myGen !== chatDictateGenRef.current) {
        rawStream.getTracks().forEach((t) => t.stop());
        if (!callActiveRef.current) soundEngine.setCallDucking(false);
        return;
      }
      chatStreamRef.current = rawStream;
      rawStream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (chatRecordingRef.current && myGen === chatDictateGenRef.current) {
            stopChatDictation(false);
            setErrorMsg('Se desconectó el micrófono.');
          }
        };
      });

      const { audioCtx, outputNode } = buildProcessedMicStream(rawStream, useNs);
      chatAudioCtxRef.current = audioCtx;
      await audioCtx.resume().catch(() => {});
      if (myGen !== chatDictateGenRef.current) {
        releaseChatMicHardware();
        return;
      }

      const sourceRate = audioCtx.sampleRate;
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;
      outputNode.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);
      chatPcmProcessorRef.current = processor;
      chatPcmMuteGainRef.current = muteGain;

      processor.onaudioprocess = (ev) => {
        if (!chatRecordingRef.current || chatSttFallbackRef.current) return;
        const inputData = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleFloat32ToInt16(inputData, sourceRate, 16000);
        const acc = chatPcmAccumRef.current;
        for (let i = 0; i < pcm16.length; i += 1) acc.push(pcm16[i]);
        while (acc.length >= 4096) {
          const slice = Int16Array.from(acc.splice(0, 4096));
          chatPcmQueueRef.current.push(slice);
        }
        if (chatPcmQueueRef.current.length > 0) {
          void drainChatDictateQueue();
        }
      };

      chatRecordingRef.current = true;
      setChatRecording(true);
      requestAnimationFrame(() => chatInputRef.current?.focus());
    } catch {
      releaseChatMicHardware();
      setErrorMsg('No se pudo acceder al micrófono.');
    }
  };

  const handleScanLocal = async (overrideBaseUrl?: string) => {
    setScanningLocal(true);
    setConnStatus(null);
    setErrorMsg('');
    const targetBaseUrl = overrideBaseUrl ?? draftConfig.baseUrl;
    try {
      const found = await discoverLocalProviders(targetBaseUrl);
      setLocalServers(found);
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
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnStatus(null);
    try {
      const res = await testAiConnection(draftConfig);
      setConnStatus({ ok: res.ok, message: res.message });
      if (draftConfig.provider === aiConfigRef.current.provider && draftConfig.baseUrl === aiConfigRef.current.baseUrl) {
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
      const text = (await navigator.clipboard.readText()).trim();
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

  const handleSaveConfig = async () => {
    sessionPromptRef.current = null;
    aiConfigRef.current = draftConfig;
    setAiConfig(draftConfig);
    await saveAiConfig(draftConfig);
    void probeActiveLocalProvider(draftConfig);
    soundEngine.playConfirm();
    setConfigOpen(false);
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    if (!text) return;
    soundEngine.playHover();
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Ignorar si el portapapeles está bloqueado
      }
    }
    setCopiedMsgId(msgId);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      copiedTimerRef.current = null;
    }, 1400);
  };

  const showWordTooltip = (el: HTMLElement, seg: GlossedTextSegment) => {
    const rect = el.getBoundingClientRect();
    const x = Math.max(96, Math.min(window.innerWidth - 96, rect.left + rect.width / 2));
    const flipBelow = rect.top < 78;
    const y = flipBelow ? rect.bottom + 8 : rect.top - 8;
    const cachedHit = dynamicGlossMapRef.current[seg.text];
    const resolvedMeaning = seg.meaningEs ?? cachedHit?.meaningEs;
    const resolvedReading = seg.hasKanji ? seg.reading ?? cachedHit?.reading : undefined;
    const needsFetch = Boolean(seg.needsLookup && !resolvedMeaning && !resolvedReading);
    setHoveredWordTip({
      surface: seg.text,
      reading: resolvedReading,
      meaningEs: resolvedMeaning,
      hasKanji: seg.hasKanji,
      isParticle: Boolean(seg.isParticle),
      isGrammar: Boolean(seg.isGrammar),
      isLoading: needsFetch,
      x,
      y,
      flipBelow,
    });
    if (needsFetch) {
      void resolveUnresolvedWords([seg.text], true);
    }
  };

  const renderGlossedJapanese = (
    annotated: string,
    isStreaming = false,
  ): React.ReactNode[] => {
    if (isStreaming) {
      return [getAnnotatedDisplayText(annotated, 'kanji')];
    }
    return segmentAnnotatedJapanese(annotated, wordGlossDict, 'kanji').map((seg, idx) => {
      if (!seg.isWord || (!seg.meaningEs && !(seg.hasKanji && seg.reading) && !seg.needsLookup)) {
        return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
      }
      return (
        <span
          key={idx}
          className={`ai-gloss-word ${seg.isParticle ? 'is-particle' : seg.isGrammar ? 'is-grammar' : seg.hasKanji ? 'has-kanji' : ''}`}
          tabIndex={0}
          onMouseEnter={(e) => showWordTooltip(e.currentTarget, seg)}
          onMouseLeave={() => setHoveredWordTip(null)}
          onFocus={(e) => showWordTooltip(e.currentTarget, seg)}
          onBlur={() => setHoveredWordTip(null)}
        >
          {seg.text}
        </span>
      );
    });
  };

  const handleStartEditMessage = (msg: AiChatMessageRecord) => {
    soundEngine.playHover();
    setHoveredWordTip(null);
    setEditingMsgId(msg.id);
    setEditingText(msg.annotatedJa);
  };

  const handleCancelEditMessage = () => {
    soundEngine.playCancel();
    setEditingMsgId(null);
    setEditingText('');
  };

  const openExternalUrl = (url: string) => {
    if (!/^https?:\/\//i.test(url)) return;
    soundEngine.playHover();
    if (window.sumikotoAPI?.openExternal) {
      void window.sumikotoAPI.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const toggleWebSearch = () => {
    soundEngine.playHover();
    void updateAiPrefs({ webSearchEnabled: !aiConfigRef.current.webSearchEnabled });
  };

  const handleSaveEditMessage = (msgIdx: number) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    soundEngine.playConfirm();
    setEditingMsgId(null);
    setEditingText('');
    setHoveredWordTip(null);
    resetStreamingAndVoice();
    bumpSttStreamGen();
    if (!isAiConfigReady(aiConfigRef.current)) {
      const next = messagesRef.current.map((item, i) =>
        i === msgIdx ? { ...item, annotatedJa: trimmed } : item,
      );
      messagesRef.current = next;
      setMessages(next);
      if (next.some((item) => !item.isDemo)) {
        void persistMessagesToSession(next);
      }
      return;
    }
    const prefix = messagesRef.current.slice(0, msgIdx);
    messagesRef.current = prefix;
    setMessages(prefix);
    void sendTurn({
      kind: subTab === 'call' ? 'call' : 'chat',
      userText: trimmed,
      baseMessages: prefix,
      forceReplaceTurn: true,
    });
  };

  const renderConversationMessage = (m: AiChatMessageRecord, idx: number) => {
    if (m.role === 'assistant' && !m.annotatedJa && streamingMsgId === m.id) {
      return null;
    }
    if (m.role === 'user') {
      if (editingMsgId === m.id) {
        return (
          <div key={m.id} className="ai-msg-group is-user is-editing">
            <div className="ai-bubble is-user is-editing">
              <textarea
                className="ai-msg-edit-input"
                rows={2}
                autoFocus
                value={editingText}
                onChange={(e) => setEditingText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleCancelEditMessage();
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSaveEditMessage(idx);
                  }
                }}
              />
              <div className="ai-msg-edit-actions">
                <button
                  type="button"
                  className="ai-msg-edit-cancel"
                  onClick={handleCancelEditMessage}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="ai-msg-edit-save"
                  disabled={!editingText.trim()}
                  onClick={() => handleSaveEditMessage(idx)}
                >
                  Guardar y enviar
                </button>
              </div>
            </div>
          </div>
        );
      }
      return (
        <div key={m.id} className="ai-msg-group is-user">
          <article
            className="ai-bubble is-user"
            title="Doble clic para editar"
            onDoubleClick={() => handleStartEditMessage(m)}
          >
            <p className="ai-bubble-ja">{m.annotatedJa}</p>
          </article>
          <div className={`ai-msg-action-bar is-user ${copiedMsgId === m.id ? 'is-copied' : ''}`}>
            <button
              type="button"
              className={`ai-msg-action-btn ${copiedMsgId === m.id ? 'is-copied' : ''}`}
              title={copiedMsgId === m.id ? 'Copiado' : 'Copiar mensaje'}
              aria-label="Copiar mensaje"
              onClick={() => void handleCopyMessage(m.id, m.annotatedJa)}
            >
              {copiedMsgId === m.id ? <IconCheck /> : <IconCopy />}
            </button>
            <button
              type="button"
              className="ai-msg-action-btn ai-msg-edit-btn"
              title="Editar mensaje"
              aria-label="Editar mensaje"
              onClick={() => handleStartEditMessage(m)}
            >
              <IconEdit />
            </button>
          </div>
        </div>
      );
    }

    let parsedChatDeck: ParsedSubtitleDeckResult | null = null;
    if (
      streamingMsgId !== m.id &&
      m.annotatedJa.includes('"cards"') &&
      m.annotatedJa.includes('{')
    ) {
      const cacheKey = `${m.id}:${m.annotatedJa.length}`;
      if (parsedDeckCacheRef.current.has(cacheKey)) {
        parsedChatDeck = parsedDeckCacheRef.current.get(cacheKey) ?? null;
      } else {
        const { masteredKeys } = collectKnownVocabularyKeys(
          allVocabCardsForSub,
          activeProfile?.srsMap,
        );
        parsedChatDeck = parseGeneratedDeckFromAiText(m.annotatedJa, {
          fallbackTitle: 'Mazo de subtítulos',
          masteredKeys,
          excludeMastered: true,
          includeGrammar: true,
        });
        parsedDeckCacheRef.current.set(cacheKey, parsedChatDeck);
      }
    }

    return (
      <div key={m.id} className="ai-msg-group is-assistant">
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
              {renderGlossedJapanese(m.annotatedJa, streamingMsgId === m.id)}
              {streamingMsgId === m.id ? (
                <span className="ai-stream-cursor" aria-hidden="true" />
              ) : null}
            </p>
            {aiConfig.languageMode === 'mixed' && m.translationEs ? (
              <p className="ai-bubble-es">{m.translationEs}</p>
            ) : null}
          </article>
        )}
        {streamingMsgId === m.id && liveGenStats?.msgId === m.id ? (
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
                  onClick={stopGenerationGracefully}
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
                style={{ width: `${Math.max(3, genProgress?.msgId === m.id ? genProgress.pct : 6)}%` }}
              />
            </div>
          </div>
        ) : (
          <div className={`ai-msg-action-bar is-assistant ${copiedMsgId === m.id ? 'is-copied' : ''}`}>
            <button
              type="button"
              className={`ai-msg-action-btn ${readAloudProgress?.msgId === m.id ? 'is-speaking' : ''}`}
              title={
                readAloudProgress?.msgId === m.id
                  ? 'Detener lectura en voz alta'
                  : 'Escuchar en voz alta'
              }
              aria-label={
                readAloudProgress?.msgId === m.id
                  ? 'Detener lectura en voz alta'
                  : 'Escuchar en voz alta'
              }
              onClick={() => {
                if (readAloudProgress?.msgId === m.id) {
                  stopReadAloud();
                } else {
                  soundEngine.playHover();
                  void startMessageReadAloud(m);
                }
              }}
            >
              {readAloudProgress?.msgId === m.id ? <IconStop /> : <IconVolumeOn />}
            </button>
            <button
              type="button"
              className={`ai-msg-action-btn ${copiedMsgId === m.id ? 'is-copied' : ''}`}
              title={copiedMsgId === m.id ? 'Copiado' : 'Copiar respuesta'}
              aria-label="Copiar respuesta"
              onClick={() =>
                void handleCopyMessage(
                  m.id,
                  getAnnotatedDisplayText(m.annotatedJa, 'kanji'),
                )
              }
            >
              {copiedMsgId === m.id ? <IconCheck /> : <IconCopy />}
            </button>
            {m.wordCount ? (
              <span className="ai-msg-metrics">
                {m.wordCount.toLocaleString('es-ES')}
                {m.targetWordCount ? `/${m.targetWordCount.toLocaleString('es-ES')}` : ''} pal
              </span>
            ) : null}
            {m.metrics ? (
              <span
                className="ai-msg-metrics"
                title={`Tiempo: ${formatDurationSec(m.metrics.durationMs)} · Entrada: ${m.metrics.inputTokens} tok · Salida: ${m.metrics.outputTokens} tok · Total: ${m.metrics.totalTokens} tok${
                  m.metrics.durationMs > 0
                    ? ` · Velocidad: ${(m.metrics.outputTokens / (m.metrics.durationMs / 1000)).toFixed(1)} tok/s`
                    : ''
                } · Costo: ${m.metrics.isLocal ? '$0.00 (Local)' : formatUsdCost(m.metrics.costUsd)}${
                  m.metrics.isEstimated ? ' (estimado)' : ' (exacto)'
                }`}
              >
                {formatDurationSec(m.metrics.durationMs)} ·{' '}
                {m.metrics.isEstimated ? '~' : ''}
                {formatTokenCount(m.metrics.inputTokens)}→{formatTokenCount(m.metrics.outputTokens)} tok
                {' '}({formatTokenCount(m.metrics.totalTokens)}) ·{' '}
                {m.metrics.isLocal ? '$0.00' : formatUsdCost(m.metrics.costUsd)}
              </span>
            ) : null}
          </div>
        )}
        {readAloudProgress?.msgId === m.id ? (() => {
          const displayPct =
            ttsScrubHover?.msgId === m.id && ttsDraggingRef.current
              ? ttsScrubHover.pct
              : readAloudProgress.pct;
          const computeHoverFromPointer = (ev: React.PointerEvent<HTMLDivElement>) => {
            const rect = ev.currentTarget.getBoundingClientRect();
            if (rect.width <= 0) return null;
            const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
            return mapFractionToSegment(frac);
          };
          return (
            <div className="ai-tts-progress-card" aria-live="polite">
              {ttsScrubHover?.msgId === m.id ? (
                <div
                  className="ai-tts-scrub-tooltip"
                  style={{ left: `clamp(16%, ${ttsScrubHover.pct}%, 84%)` }}
                >
                  <strong>
                    {ttsScrubHover.pct}% · Tramo {ttsScrubHover.idx + 1}/{ttsScrubHover.totalChunks}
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
                      const cur = readAloudRateRef.current || 1.0;
                      const matchIdx = TTS_SPEED_OPTIONS.findIndex((s) => Math.abs(s - cur) < 0.05);
                      const nextIdx = (matchIdx + 1) % TTS_SPEED_OPTIONS.length;
                      const nextRate = TTS_SPEED_OPTIONS[nextIdx];
                      readAloudRateRef.current = nextRate;
                      setReadAloudRate(nextRate);
                      soundEngine.setActivePlaybackRate(nextRate);
                      const sess = readAloudSessionRef.current;
                      if (sess) {
                        const remSec = estimateSessionRemainingSec(
                          sess,
                          sess.currentIdx,
                          sess.lastSegFrac,
                          nextRate,
                        );
                        setReadAloudProgress((prev) =>
                          prev ? { ...prev, remainingSec: remSec } : prev,
                        );
                      }
                    }}
                  >
                    {readAloudRate.toFixed(1)}×
                  </button>
                  <button
                    type="button"
                    className="ai-progress-btn is-icon-only"
                    disabled={readAloudProgress.chunkIdx <= 1}
                    onClick={() => stepReadAloudChunk(-1)}
                    title="Atrasar al tramo anterior"
                    aria-label="Atrasar al tramo anterior"
                  >
                    <IconSkipBack />
                  </button>
                  <button
                    type="button"
                    className="ai-progress-btn"
                    onClick={togglePauseReadAloud}
                    title={readAloudProgress.paused ? 'Reanudar lectura' : 'Pausar lectura'}
                  >
                    {readAloudProgress.paused ? <IconPlay /> : <IconPause />}
                    <span>{readAloudProgress.paused ? 'Reanudar' : 'Pausar'}</span>
                  </button>
                  <button
                    type="button"
                    className="ai-progress-btn is-icon-only"
                    disabled={readAloudProgress.chunkIdx >= readAloudProgress.totalChunks}
                    onClick={() => stepReadAloudChunk(1)}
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
                      stopReadAloud();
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
                    setTtsScrubHover({
                      msgId: m.id,
                      pct: mapped.pct,
                      idx: mapped.idx,
                      totalChunks: mapped.totalChunks,
                      snippet: mapped.snippet,
                      remainingSec: mapped.remainingSec,
                    });
                    seekReadAloudTo(mapped.idx, mapped.localFrac);
                  }
                }}
                onPointerMove={(ev) => {
                  const mapped = computeHoverFromPointer(ev);
                  if (!mapped) return;
                  setTtsScrubHover({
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
                    seekReadAloudTo(mapped.idx, mapped.localFrac);
                  }
                }}
                onPointerCancel={(ev) => {
                  ttsDraggingRef.current = false;
                  try {
                    ev.currentTarget.releasePointerCapture(ev.pointerId);
                  } catch {
                    // Ignorar
                  }
                  setTtsScrubHover(null);
                }}
                onPointerLeave={() => {
                  if (!ttsDraggingRef.current) setTtsScrubHover(null);
                }}
                onKeyDown={(ev) => {
                  if (ev.key === 'ArrowLeft') {
                    ev.preventDefault();
                    stepReadAloudChunk(-1);
                  } else if (ev.key === 'ArrowRight') {
                    ev.preventDefault();
                    stepReadAloudChunk(1);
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
        })() : null}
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
              <span className="ai-web-sources-caret" aria-hidden="true">▸</span>
              <IconWifi online />
              <span>
                Fuentes web · {m.webSources.length}{' '}
                {m.webSources.length === 1 ? 'fuente' : 'fuentes'}
              </span>
            </summary>
            <div className="ai-web-sources">
              {m.webSources.map((src, sIdx) => (
                <button
                  key={`${m.id}_src_${sIdx}`}
                  type="button"
                  className="ai-web-source-chip"
                  title={`${src.title}${src.publishedAt ? ` · ${src.publishedAt}` : ''}\n${src.url}`}
                  onClick={() => openExternalUrl(src.url)}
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

  const renderModePills = () => {
    if (subTab === 'call' || aiReady) return null;
    return (
      <div className="ai-mode-pills-row" aria-label="Conexión de IA">
        <button
          type="button"
          className="ai-mode-pill ai-hero-connect-pill"
          onClick={openConnectModal}
        >
          Conectar IA →
        </button>
      </div>
    );
  };

  const renderModelSelector = (direction: 'up' | 'down') => (
    <div className="ai-model-wrap" ref={modelWrapRef}>
      <button
        type="button"
        className={`ai-model-pill-btn ${modelMenuOpen ? 'is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={modelMenuOpen}
        onClick={() => {
          soundEngine.playHover();
          setPlusMenuOpen(false);
          setPlusSubmenuOpen(false);
          setModelMenuOpen((v) => {
            if (v) setThinkingSubmenuOpen(false);
            return !v;
          });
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
                  void updateAiPrefs({ model: choice.id });
                  setThinkingSubmenuOpen(false);
                  setModelMenuOpen(false);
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
            onMouseEnter={openThinkingSubmenu}
            onMouseLeave={() => setThinkingSubmenuOpen(false)}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={thinkingSubmenuOpen}
              className={`ai-popover-item is-has-sub ai-thinking-trigger ${thinkingSubmenuOpen ? 'is-sub-open' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                if (thinkingSubmenuOpen) {
                  setThinkingSubmenuOpen(false);
                } else {
                  openThinkingSubmenu();
                }
              }}
            >
              <span className="ai-pop-ico" aria-hidden="true"><IconThinking /></span>
              <span>Nivel de pensamiento</span>
              <span className="ai-thinking-current-tag">
                {THINKING_LEVEL_LABELS[aiConfig.thinkingLevel]}
              </span>
              <span className="ai-sub-chevron" aria-hidden="true">▸</span>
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
                        sessionPromptRef.current = null;
                        void updateAiPrefs({ thinkingLevel: opt.id });
                        setThinkingSubmenuOpen(false);
                        setModelMenuOpen(false);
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
            className="ai-popover-item"
            onClick={openConnectModal}
          >
            <span className="ai-pop-ico" aria-hidden="true"><IconGear /></span>
            <span>Conectar IA y voz</span>
            <span className="ai-sub-chevron" aria-hidden="true">▸</span>
          </button>
        </div>
      ) : null}
    </div>
  );

  const renderPillComposer = (isDocked: boolean) => (
    <form
      className={`ai-pill-composer ${isDocked ? 'is-docked' : 'is-hero'} ${chatRecording || chatTranscribing ? 'is-dictating' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        const text = inputText.trim();
        if (!text || busy || chatTranscribing) return;
        if (chatRecordingRef.current) {
          stopChatDictation(false);
        }
        setInputText('');
        void sendTurn({ kind: 'chat', userText: text, demoMode: !aiReady });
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
            setModelMenuOpen(false);
            setThinkingSubmenuOpen(false);
            setPlusMenuOpen((v) => {
              if (v) setPlusSubmenuOpen(false);
              return !v;
            });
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
                void sendTurn({
                  kind: 'chat',
                  demoMode: !aiReady,
                  userText:
                    'Enséñame en japonés las próximas 5 palabras nuevas de mi mazo con ejemplos simples.',
                })
              }
            >
              <span className="ai-pop-ico" aria-hidden="true">冊</span>
              <span>Enseñar 5 palabras nuevas</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="ai-popover-item"
              onClick={() =>
                void sendTurn({
                  kind: 'chat',
                  demoMode: !aiReady,
                  userText: 'Repasemos mis palabras difíciles y en proceso en una minicharla.',
                })
              }
            >
              <span className="ai-pop-ico" aria-hidden="true">火</span>
              <span>Repasar difíciles</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className="ai-popover-item"
              onClick={() => {
                setPlusMenuOpen(false);
                if (subtitleSessionsRef.current.some((s) => s.lines.length > 0)) {
                  void sendTurn({
                    kind: 'chat',
                    demoMode: !aiReady,
                    userText: 'Crea un mazo con las palabras nuevas de los subtítulos que escuchaste.',
                  });
                } else {
                  setSubHistoryOpen(true);
                }
              }}
            >
              <span className="ai-pop-ico" aria-hidden="true">録</span>
              <span>Crear mazo desde subtítulos</span>
            </button>

            <div className="ai-popover-sep" />

            <button
              type="button"
              role="menuitem"
              className="ai-popover-item"
              onClick={() => void sendTurn({ kind: 'chat', demoMode: true })}
            >
              <span className="ai-pop-ico" aria-hidden="true">試</span>
              <span>Vista previa demostrativa</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="ai-popover-item"
              onClick={openConnectModal}
            >
              <span className="ai-pop-ico" aria-hidden="true"><IconGear /></span>
              <span>Conectar IA y voz</span>
            </button>

            <div
              className="ai-submenu-anchor"
              onMouseEnter={() => setPlusSubmenuOpen(true)}
              onMouseLeave={() => setPlusSubmenuOpen(false)}
            >
              <button
                type="button"
                role="menuitem"
                className={`ai-popover-item is-has-sub ${plusSubmenuOpen ? 'is-sub-open' : ''}`}
                onClick={() => setPlusSubmenuOpen((v) => !v)}
              >
                <span className="ai-pop-ico" aria-hidden="true">⋯</span>
                <span>Más opciones</span>
                <span className="ai-sub-chevron" aria-hidden="true">▸</span>
              </button>

              {plusSubmenuOpen ? (
                <div className="ai-plus-submenu" role="menu">
                  {([
                    ['jp_only', 'Full Japonés'],
                    ['mixed', 'Combinado (JP + ES)'],
                    ['es_only', 'Full Español'],
                  ] as [AiLanguageMode, string][]).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      role="menuitem"
                      className="ai-popover-item"
                      onClick={() => {
                        soundEngine.playHover();
                        sessionPromptRef.current = null;
                        void updateAiPrefs({ languageMode: mode });
                      }}
                    >
                      <span className="ai-pop-check">
                        {aiConfig.languageMode === mode ? '✓' : ''}
                      </span>
                      <span>{label}</span>
                    </button>
                  ))}
                  <button
              type="button"
              role="menuitem"
              className="ai-popover-item"
              onClick={() => {
                setPlusMenuOpen(false);
                if (subtitleSessionsRef.current.some((s) => s.lines.length > 0)) {
                  void sendTurn({
                    kind: 'chat',
                    demoMode: !aiReady,
                    userText: 'Crea un mazo con las palabras nuevas de los subtítulos que escuchaste.',
                  });
                } else {
                  setSubHistoryOpen(true);
                }
              }}
            >
              <span className="ai-pop-ico" aria-hidden="true">録</span>
              <span>Crear mazo desde subtítulos</span>
            </button>

            <div className="ai-popover-sep" />
                  {([
                    ['fast', 'Oído: Rápido (tiny)'],
                    ['medium', 'Oído: Medio (base)'],
                    ['deep', 'Oído: Profundo (small)'],
                  ] as [AiSttQuality, string][]).map(([q, label]) => (
                    <button
                      key={q}
                      type="button"
                      role="menuitem"
                      className="ai-popover-item"
                      onClick={() => {
                        soundEngine.playHover();
                        void updateAiPrefs({ sttQuality: q });
                      }}
                    >
                      <span className="ai-pop-check">
                        {aiConfig.sttQuality === q ? '✓' : ''}
                      </span>
                      <span>{label}</span>
                    </button>
                  ))}
                  <button
              type="button"
              role="menuitem"
              className="ai-popover-item"
              onClick={() => {
                setPlusMenuOpen(false);
                if (subtitleSessionsRef.current.some((s) => s.lines.length > 0)) {
                  void sendTurn({
                    kind: 'chat',
                    demoMode: !aiReady,
                    userText: 'Crea un mazo con las palabras nuevas de los subtítulos que escuchaste.',
                  });
                } else {
                  setSubHistoryOpen(true);
                }
              }}
            >
              <span className="ai-pop-ico" aria-hidden="true">録</span>
              <span>Crear mazo desde subtítulos</span>
            </button>

            <div className="ai-popover-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ai-popover-item"
                    onClick={toggleWebSearch}
                  >
                    <span className="ai-pop-check">
                      {aiConfig.webSearchEnabled ? '✓' : ''}
                    </span>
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
                      void updateAiPrefs({ autoTeachUnknown: !aiConfig.autoTeachUnknown });
                    }}
                  >
                    <span className="ai-pop-check">
                      {aiConfig.autoTeachUnknown ? '✓' : ''}
                    </span>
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
        onChange={(e) => {
          const val = e.target.value;
          setInputText(val);
          if (chatRecordingRef.current) {
            chatDictateBaseRef.current = val;
          }
        }}
      />

      {/* Selector de modelo tipo píldora [Modelo ▾] */}
      {renderModelSelector(isDocked ? 'up' : 'down')}

      {/* Botones redondos: primero Micrófono (dictado al campo), luego Llamada en vivo */}
      <div className="ai-pill-voice-actions">
        <button
          type="button"
          className={`ai-pill-circle-btn is-mic ${chatRecording ? 'is-recording' : ''}`}
          title={chatRecording ? 'Detener dictado' : 'Dictar por micrófono'}
          aria-label={chatRecording ? 'Detener dictado' : 'Dictar por micrófono'}
          aria-pressed={chatRecording}
          onClick={() => void toggleChatMic()}
        >
          {chatRecording ? <IconStop /> : <IconMic />}
        </button>

        <button
          type="button"
          className="ai-pill-circle-btn is-call-btn"
          title="Iniciar llamada en vivo"
          aria-label="Iniciar llamada en vivo"
          onClick={handleOpenLiveCall}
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

  const isHeroChat = subTab === 'chat' && messages.length === 0;

  return (
    <div
      className={`ai-studio-shell ${sidebarOpen ? '' : 'is-sidebar-collapsed'} ${
        isPixel ? 'is-pixel-ai' : 'is-sumie-ai'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Práctica IA en japonés"
    >
      {/* BARRA LATERAL IZQUIERDA SUMI-E */}
      {sidebarOpen ? (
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
                setSidebarOpen(false);
              }}
            >
              ◧
            </button>
          </div>

          <button type="button" className="ai-new-chat-btn" onClick={handleNewChat}>
            <span>✎</span>
            <span>Nuevo chat</span>
          </button>

          <div className="ai-sidebar-section">
            <span className="ai-sidebar-label">Estudio</span>

            <SumiSelect
              className="ai-side-select"
              value={activeDeckId}
              ariaLabel="Mazo activo"
              options={[
                { value: 'builtin', label: 'Mazo integrado', badge: String(builtinCards.length) },
                ...customDecks.map((d) => ({
                  value: d.id,
                  label: d.name,
                  badge: String(d.cards.length),
                })),
              ]}
              onChange={(val) => onChangeDeckId(val)}
            />

            <div
              className="ai-side-script-seg ai-side-lang-seg"
              role="group"
              aria-label="Idioma de respuesta de la IA"
            >
              {([
                ['jp_only', 'Full JP'],
                ['mixed', 'Combinado'],
                ['es_only', 'Full ES'],
              ] as [AiLanguageMode, string][]).map(([mode, label]) => (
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
                    sessionPromptRef.current = null;
                    void updateAiPrefs({ languageMode: mode });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              className="ai-side-script-seg ai-side-think-seg"
              role="group"
              aria-label="Nivel de pensamiento de la IA"
              title="Cuánto piensa e investiga la IA antes de responder"
            >
              {([
                ['low', 'Bajo', 'Rápido y directo'],
                ['medium', 'Medio', 'Equilibrado'],
                ['high', 'Alto', 'Muy minucioso'],
                ['ultra', 'Ultra', 'Análisis profundo + investigación web (2 rondas)'],
              ] as [AiThinkingLevel, string, string][]).map(([lvl, label, tip]) => (
                <button
                  key={lvl}
                  type="button"
                  className={`ai-seg-btn ${lvl === 'ultra' ? 'is-ultra' : ''} ${
                    aiConfig.thinkingLevel === lvl ? 'is-active' : ''
                  }`}
                  title={tip}
                  onClick={() => {
                    soundEngine.playHover();
                    sessionPromptRef.current = null;
                    void updateAiPrefs({ thinkingLevel: lvl });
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
                void updateAiPrefs({ autoSpeakChat: next });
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
              onClick={toggleWebSearch}
            >
              <span className="ai-side-btn-label">
                <IconWifi online={aiConfig.webSearchEnabled} />
                <span>{aiConfig.webSearchEnabled ? 'Online' : 'Offline'}</span>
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
                {([
                  [0, 'Auto'],
                  [500, '500'],
                  [1000, '1k'],
                  [5000, '5k'],
                  [10000, '10k'],
                ] as [number, string][]).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`ai-length-preset-btn ${
                      (aiConfig.targetResponseWords || 0) === val ? 'is-active' : ''
                    }`}
                    onClick={() => {
                      soundEngine.playHover();
                      void updateAiPrefs({ targetResponseWords: val });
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
                  void updateAiPrefs({ targetResponseWords: num });
                }}
              />
            </div>

            <button
              type="button"
              className="ai-side-action-btn is-connect-row"
              onClick={() => {
                soundEngine.playHover();
                setSubHistoryOpen(true);
              }}
              title="Ver historial guardado de subtítulos japoneses y crear mazos con IA"
            >
              <span className="ai-side-btn-label">
                <IconCaptions />
                <span>Subtítulos</span>
              </span>
              <small className="ai-side-provider-badge">
                {subtitleSessions.length > 0 ? `${subtitleSessions.length}` : '0'}
              </small>
            </button>

            <button
              type="button"
              className="ai-side-action-btn is-connect-row"
              onClick={openConnectModal}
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
              <summary className="ai-side-advanced-summary">Ajustes y uso</summary>
              <div className="ai-side-advanced-body">
                <div
                  className="ai-side-script-seg ai-side-stt-seg"
                  role="group"
                  aria-label="Precisión del oído (Whisper)"
                  title="Oído local (Whisper) para transcribir tu voz y subtítulos"
                >
                  {([
                    ['fast', 'Oído: Ráp', 'Whisper tiny · más rápido'],
                    ['medium', 'Med', 'Whisper base · equilibrado'],
                    ['deep', 'Prof', 'Whisper small · más preciso en ES/JA con tu mazo'],
                  ] as [AiSttQuality, string, string][]).map(([q, label, tip]) => (
                    <button
                      key={q}
                      type="button"
                      className={`ai-seg-btn ${aiConfig.sttQuality === q ? 'is-active' : ''}`}
                      title={tip}
                      onClick={() => {
                        soundEngine.playHover();
                        void updateAiPrefs({ sttQuality: q });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {sttLoadingLabel ? (
                  <div className="ai-side-stt-status">{sttLoadingLabel}</div>
                ) : null}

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
                      <span className="ai-usage-muted">/ {formatTokenCount(contextUsage.maxWin)}</span>
                    </strong>
                  </div>
                  <div className="ai-usage-bar" aria-hidden="true">
                    <div
                      className={`ai-usage-bar-fill ${
                        contextUsage.pct > 90 ? 'is-high' : contextUsage.pct > 75 ? 'is-warn' : ''
                      }`}
                      style={{ width: `${Math.max(contextUsage.used > 0 ? 2 : 0, contextUsage.pct)}%` }}
                    />
                  </div>
                  <div className="ai-usage-row">
                    <span>Usados en chat</span>
                    <strong
                      title={`Entrada acumulada: ${chatUsageSummary.inputTokens.toLocaleString()} tok · Salida acumulada: ${chatUsageSummary.outputTokens.toLocaleString()} tok`}
                    >
                      {chatUsageSummary.estimatedCount > 0 && !chatUsageSummary.lastMetrics ? '~' : ''}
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
                      onClick={() => handleOpenSession(s)}
                      title={s.title}
                    >
                      {s.title}
                    </button>
                    <button
                      type="button"
                      className="ai-session-del"
                      title="Eliminar sesión"
                      aria-label="Eliminar sesión"
                      onClick={() => handleDeleteSession(s.id)}
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      ) : null}

      {/* LIENZO CENTRAL AMPLIO SUMI-E */}
      <div className="ai-main-stage">
        <div className="ai-ink-halo" aria-hidden="true" />

        <header className="ai-topbar">
          <div className="ai-topbar-left">
            {!sidebarOpen ? (
              <button
                type="button"
                className="ai-rail-icon-btn"
                title="Mostrar barra lateral"
                aria-label="Mostrar barra lateral"
                onClick={() => {
                  soundEngine.playHover();
                  setSidebarOpen(true);
                }}
              >
                ◧
              </button>
            ) : null}
            <button
              type="button"
              className="ai-top-back-btn"
              onClick={() => {
                soundEngine.playCancel();
                stopChatDictationRef.current?.(false);
                stopCallResources();
                onClose();
              }}
            >
              ← Atrás
            </button>
          </div>

          <div className="ai-topbar-right">
            <span
              className={`ai-top-usage-pill ${busy && liveGenStats ? 'is-live' : ''}`}
              title={`Contexto disponible: ${contextUsage.available.toLocaleString()} / ${contextUsage.maxWin.toLocaleString()} tok · Usados en chat: ${chatUsageSummary.totalTokens.toLocaleString()} tok (entrada ${chatUsageSummary.inputTokens.toLocaleString()} / salida ${chatUsageSummary.outputTokens.toLocaleString()}) · Costo: ${
                modelQuota.isLocal ? '$0.00 (Local)' : formatUsdCost(chatUsageSummary.costUsd)
              }`}
            >
              {busy && liveGenStats ? (
                <>
                  <span className="ai-live-dot" aria-hidden="true" />
                  <span>
                    {formatDurationSec(liveGenStats.elapsedMs)} · ~{liveGenStats.estOutputTokens} tok
                  </span>
                </>
              ) : (
                <span>
                  {formatTokenCount(contextUsage.available)} disp ·{' '}
                  {formatTokenCount(chatUsageSummary.totalTokens)} tok ·{' '}
                  {modelQuota.isLocal ? '$0.00' : formatUsdCost(chatUsageSummary.costUsd)}
                </span>
              )}
            </span>
            <span className="ai-top-deck-pill">{activeDeckName}</span>
            <button
              type="button"
              className="ai-top-config-btn"
              onClick={openConnectModal}
              title={aiConnDotState === 'offline' && aiReady ? 'Servidor local apagado' : undefined}
            >
              {aiReady ? (
                <span
                  className={`ai-ready-dot ${
                    aiConnDotState === 'offline'
                      ? 'is-offline'
                      : aiConnDotState === 'checking'
                        ? 'is-checking'
                        : ''
                  }`}
                  aria-hidden="true"
                />
              ) : null}
              <span>
                {!aiReady
                  ? 'Conectar IA'
                  : aiConnDotState === 'offline'
                    ? `${shortModelLabel(aiConfig.model)} (off)`
                    : shortModelLabel(aiConfig.model)}
              </span>
            </button>
            <div className="ai-top-profile-pill">
              <HankoSeal seal={activeProfile?.seal ?? DEFAULT_SEAL} size={22} />
              <strong>{activeProfile?.name ?? 'Perfil'}</strong>
            </div>
          </div>
        </header>

        {errorMsg ? <div className="import-banner is-error ai-studio-err">{errorMsg}</div> : null}

        {/* CHAT HERO (¿Por dónde empezamos?) */}
        {isHeroChat ? (
          <main className="ai-hero-center">
            <div className="ai-hero-heading-group">
              <h2 className="ai-hero-title">¿Por dónde empezamos?</h2>
              <p className="ai-hero-sub-ja" lang="ja">
                {renderGlossedJapanese('{今日|きょう}は{何|なに}を{練習|れんしゅう}しましょうか？', false)}
              </p>
            </div>

            <div className="ai-composer-anchor is-hero">
              {renderPillComposer(false)}
              {renderModePills()}
            </div>
          </main>
        ) : null}

        {/* CHAT ACTIVO */}
        {subTab === 'chat' && !isHeroChat ? (
          <main className="ai-conversation-wrap">
            <div
              className="ai-chat-feed is-studio-feed"
              ref={chatFeedRef}
              onScroll={(e) =>
                handleFeedScroll(
                  e.currentTarget,
                  chatPinnedRef,
                  chatLastScrollTopRef,
                  chatProgrammaticScrollRef,
                  setChatUnpinned,
                )
              }
              onWheel={(e) => {
                if (e.deltaY < 0) {
                  chatPinnedRef.current = false;
                  setChatUnpinned(true);
                }
              }}
            >
              {messages.map((m, idx) => renderConversationMessage(m, idx))}
              {busy &&
              (!streamingMsgId || !messages.some((m) => m.id === streamingMsgId && m.annotatedJa)) ? (
                researchProgress ? (
                  <div className="ai-research-live-card" aria-live="polite">
                    <div className="ai-progress-head">
                      <span className="ai-progress-status">
                        {aiConfig.webSearchEnabled || researchProgress.queries.length > 0 ? (
                          <IconWifi online />
                        ) : (
                          <span className="ai-live-dot" aria-hidden="true" />
                        )}
                        <span>{researchProgress.stageLabel}</span>
                      </span>
                      <span className="ai-progress-right">
                        {aiConfig.thinkingLevel === 'ultra' ? (
                          <button
                            type="button"
                            className="ai-progress-btn"
                            onClick={() => {
                              soundEngine.playConfirm();
                              skipResearchToAnswerRef.current = true;
                            }}
                            title="Dejar de investigar y responder ya con lo leído"
                          >
                            Responder ya
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="ai-progress-btn is-stop"
                          onClick={stopGenerationGracefully}
                        >
                          <IconStop />
                          <span>Detener</span>
                        </button>
                      </span>
                    </div>
                    {researchProgress.queries.length > 0 ? (
                      <div className="ai-research-meta">
                        Ronda {researchProgress.round}/{researchProgress.totalRounds} ·{' '}
                        {researchProgress.queries.length} consultas ·{' '}
                        {researchProgress.pagesRead} fuente(s) leídas
                      </div>
                    ) : null}
                  </div>
                ) : aiConfig.webSearchEnabled && webSearchingQuery ? (
                  <div className="ai-thinking-pill is-web">
                    <IconWifi online />
                    <span>{webSearchingQuery}</span>
                  </div>
                ) : (
                  <div className="ai-thinking-pill">Pensando en japonés…</div>
                )
              ) : null}
            </div>

            <div className="ai-composer-anchor is-docked">
              {chatUnpinned && (busy || Boolean(streamingMsgId)) ? (
                <button
                  type="button"
                  className="ai-scroll-anchor-btn"
                  onClick={() => {
                    chatPinnedRef.current = true;
                    setChatUnpinned(false);
                    scrollFeedToBottom(
                      chatFeedRef.current,
                      chatLastScrollTopRef,
                      chatProgrammaticScrollRef,
                    );
                  }}
                >
                  ↓ Seguir respuesta
                </button>
              ) : null}
              {renderPillComposer(true)}
              {renderModePills()}
            </div>
          </main>
        ) : null}

        {/* MODO LLAMADA EN VIVO (Manos libres activo por defecto + historial + escritura) */}
        {subTab === 'call' ? (() => {
          const hasCallThread =
            messages.length > 0 || (callPhase === 'speaking' && Boolean(liveHeardPreview));
          const callStatusText =
            screenObsActive
              ? `Observando tu pantalla (${formatElapsedClock(screenObsElapsedSec)}${
                  screenObsTargetSec ? ` / ${formatElapsedClock(screenObsTargetSec)}` : ''
                } · ${screenObsFramesCount} capturas) · di «para» cuando quieras el análisis`
              : callPhase === 'idle'
              ? callMicMuted
                ? 'Micrófono silenciado · escribe abajo y te responderé por voz'
                : !callMicLive
                  ? 'Escribe abajo y te responderé por voz'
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
              ? screenSubHistory[screenSubHistory.length - 1 - screenSubViewOffset] ?? ''
              : screenSubCurrent?.text ?? '';
          const canStepSubBack =
            screenSubHistory.length > 1 && screenSubViewOffset < screenSubHistory.length - 1;
          const canStepSubForward = screenSubViewOffset > 0;

          const screenPreviewNode = callScreenOn ? (
            <div
              className={`ai-call-screen-card ${hasCallThread ? 'is-side-cam' : 'is-hero-screen'} ${callScreenExpanded ? 'is-expanded' : ''} ${busy || callPhase === 'thinking' ? 'is-analyzing' : ''}`}
            >
              <video
                ref={screenVideoRef}
                className="ai-call-screen-video"
                autoPlay
                playsInline
                muted
              />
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
                    onClick={cycleCallScreenSource}
                  >
                    <IconSwitchCamera />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ai-cam-mini-btn"
                  title={callScreenExpanded ? 'Reducir vista de pantalla' : 'Ampliar vista de pantalla'}
                  aria-label={callScreenExpanded ? 'Reducir vista de pantalla' : 'Ampliar vista de pantalla'}
                  onClick={() => {
                    soundEngine.playHover();
                    setCallScreenExpanded((v) => !v);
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
                    stopScreenShareResources();
                    sessionPromptRef.current = null;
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
                  onClick={toggleScreenSubtitles}
                >
                  <IconCaptions />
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
                    setSubHistoryOpen(true);
                  }}
                >
                  <span>Historial{subtitleSessions.length > 0 ? ` (${subtitleSessions.length})` : ''}</span>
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
                        void finishScreenObservationAndAnalyze();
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
                        cancelScreenObservation();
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
                        setScreenObsPickerOpen((v) => !v);
                      }}
                    >
                      <span>Observar</span>
                    </button>
                    {screenObsPickerOpen ? (
                      <div className="ai-screen-obs-presets" role="menu" aria-label="Duración de observación">
                        {([
                          [null, 'Ver juntos'],
                          [30, '30s'],
                          [60, '1m'],
                          [120, '2m'],
                          [300, '5m'],
                          [600, '10m'],
                        ] as Array<[number | null, string]>).map(([sec, label]) => (
                          <button
                            key={label}
                            type="button"
                            className="ai-screen-obs-preset-btn"
                            onClick={() => {
                              soundEngine.playConfirm();
                              startScreenObservation(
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
              <video
                ref={cameraVideoRef}
                className="ai-call-camera-video"
                autoPlay
                playsInline
                muted
              />
              <span className="ai-call-camera-badge" aria-live="polite">
                <span className="ai-live-dot" aria-hidden="true" />
                {busy || callPhase === 'thinking' ? 'IA mirando…' : 'Cámara · IA te ve'}
              </span>
              <div className="ai-call-camera-actions">
                {callCameraDevices.length > 1 ? (
                  <button
                    type="button"
                    className="ai-cam-mini-btn"
                    title="Cambiar cámara"
                    aria-label="Cambiar cámara"
                    onClick={cycleCallCamera}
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
                    setCallCameraExpanded((v) => !v);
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
                    stopCameraResources();
                    sessionPromptRef.current = null;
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
                    {screenSubListeningLive && screenSubViewOffset === 0 ? (
                      <>
                        <span className="ai-live-dot" aria-hidden="true" />
                        Escuchando audio JP…
                      </>
                    ) : screenSubRefining && screenSubViewOffset === 0 ? (
                      <>
                        <span className="ai-live-dot" aria-hidden="true" />
                        Refinando con vista…
                      </>
                    ) : displayedSubText ? (
                      <>
                        {screenSubViewOffset > 0
                          ? `Subtítulo anterior (${screenSubHistory.length - screenSubViewOffset}/${screenSubHistory.length})`
                          : screenSubRefined
                            ? 'Subtítulo fijado · IA + vista'
                            : 'Subtítulo fijado · pasa el cursor por cada palabra'}
                      </>
                    ) : (
                      'Esperando audio japonés del video…'
                    )}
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
                        setCallScreenReadEsSubsOn((v) => !v);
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
                          : callScreenAiContextOn
                            ? 'La IA analiza la pantalla y el diálogo para afinar lo que escucha Whisper (clic para desactivar)'
                            : 'Activar análisis visual y de contexto con IA para subtítulos más precisos'
                      }
                      onClick={() => {
                        soundEngine.playHover();
                        const next = !callScreenAiContextOn;
                        setCallScreenAiContextOn(next);
                        if (!next) {
                          abortSubtitleRefiner();
                        }
                      }}
                    >
                      Contexto IA
                    </button>
                    {window.sumikotoAPI?.setSubtitleOverlayVisible ? (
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
                          const next = !callSubOverlayOn;
                          setCallSubOverlayOn(next);
                          void window.sumikotoAPI?.setSubtitleOverlayVisible?.(next);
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
                          onClick={() =>
                            setScreenSubViewOffset((v) =>
                              Math.min(screenSubHistory.length - 1, v + 1),
                            )
                          }
                        >
                          ‹
                        </button>
                        <button
                          type="button"
                          className="ai-sub-nav-btn"
                          disabled={!canStepSubForward}
                          title="Subtítulo siguiente"
                          aria-label="Subtítulo siguiente"
                          onClick={() => setScreenSubViewOffset((v) => Math.max(0, v - 1))}
                        >
                          ›
                        </button>
                      </>
                    ) : null}
                    {displayedSubText ? (
                      <>
                        <button
                          type="button"
                          className="ai-sub-nav-btn"
                          title="Copiar subtítulo"
                          aria-label="Copiar subtítulo"
                          onClick={() => {
                            void navigator.clipboard?.writeText(displayedSubText);
                            setScreenSubCopied(true);
                            if (screenSubCopyTimerRef.current !== null) {
                              window.clearTimeout(screenSubCopyTimerRef.current);
                            }
                            screenSubCopyTimerRef.current = window.setTimeout(
                              () => setScreenSubCopied(false),
                              1500,
                            );
                          }}
                        >
                          {screenSubCopied ? <IconCheck /> : <IconCopy />}
                        </button>
                        <button
                          type="button"
                          className="ai-sub-ask-btn"
                          title="Preguntar a la IA por este subtítulo"
                          onClick={() => {
                            soundEngine.playHover();
                            setCallInputText(`¿Qué significa「${displayedSubText}」?`);
                            callInputRef.current?.focus();
                          }}
                        >
                          Preguntar
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
                {displayedSubText ? (
                  <p className="ai-call-subtitle-text" lang="ja">
                    {renderGlossedJapanese(displayedSubText, false)}
                  </p>
                ) : (
                  <p className="ai-call-subtitle-placeholder">
                    Reproduce un video en japonés: los subtítulos también se superponen sobre el
                    video en segundo plano y quedan fijos al pausar para ver furigana y significado.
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
                        {callScreenNotice ? (
                          <p className="ai-call-mic-notice">{callScreenNotice}</p>
                        ) : null}
                        {callCameraNotice ? (
                          <p className="ai-call-mic-notice">{callCameraNotice}</p>
                        ) : null}
                      </div>
                      {callPhase === 'ai_speaking' || !aiReady ? (
                        <div className="ai-call-header-actions">
                          {callPhase === 'ai_speaking' ? (
                            <button
                              type="button"
                              className="ai-btn-secondary"
                              onClick={handleBargeIn}
                            >
                              Interrumpir
                            </button>
                          ) : null}
                          {!aiReady ? (
                            <button
                              type="button"
                              className="ai-btn-secondary"
                              onClick={() => void sendTurn({ kind: 'call', demoMode: true })}
                            >
                              Probar demo oral
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div
                      className="ai-chat-feed is-studio-feed is-call-feed"
                      ref={callFeedRef}
                      onScroll={(e) =>
                        handleFeedScroll(
                          e.currentTarget,
                          callPinnedRef,
                          callLastScrollTopRef,
                          callProgrammaticScrollRef,
                        )
                      }
                      onWheel={(e) => {
                        if (e.deltaY < 0) {
                          callPinnedRef.current = false;
                        }
                      }}
                    >
                      {messages.map((m, idx) => renderConversationMessage(m, idx))}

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
                        <button
                          type="button"
                          className="ai-btn-secondary"
                          onClick={handleBargeIn}
                        >
                          Interrumpir
                        </button>
                      ) : null}

                      {!aiReady ? (
                        <button
                          type="button"
                          className="ai-btn-secondary"
                          onClick={() => void sendTurn({ kind: 'call', demoMode: true })}
                        >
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
                    ignora el ruido o el audio del PC. Comparte tu <strong>pantalla</strong> (con
                    subtítulos JP para videos) o tu <strong>cámara</strong> si quieres que la IA te vea.
                  </p>
                </div>
              )}

              <div className="ai-call-bottom-dock">
              {subtitleBarNode}
              <form className="ai-call-composer" onSubmit={handleSendCallText}>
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
                  onChange={(e) => setCallInputText(e.target.value)}
                />
                {renderModelSelector('up')}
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
                  onClick={toggleNoiseSuppression}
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
                    callScreenOn
                      ? 'Dejar de compartir pantalla'
                      : 'Compartir pantalla completa'
                  }
                  aria-pressed={callScreenOn}
                  onClick={toggleCallScreenShare}
                >
                  {callScreenOn ? <IconScreenShare /> : <IconScreenShareOff />}
                </button>

                <button
                  type="button"
                  className={`ai-call-icon-btn is-cam-btn ${callCameraOn ? 'is-cam-on' : ''}`}
                  title={callCameraOn ? 'Apagar cámara' : 'Compartir cámara con la IA'}
                  aria-label={callCameraOn ? 'Apagar cámara' : 'Compartir cámara con la IA'}
                  aria-pressed={callCameraOn}
                  onClick={toggleCallCamera}
                >
                  {callCameraOn ? <IconCamera /> : <IconCameraOff />}
                </button>

                <button
                  type="button"
                  className={`ai-call-icon-btn ${!callMicLive || callMicMuted ? 'is-muted' : ''}`}
                  title={!callMicLive || callMicMuted ? 'Activar micrófono' : 'Silenciar micrófono'}
                  aria-label={!callMicLive || callMicMuted ? 'Activar micrófono' : 'Silenciar micrófono'}
                  aria-pressed={!callMicLive || callMicMuted}
                  onClick={toggleCallMicMute}
                >
                  {!callMicLive || callMicMuted ? <IconMicOff /> : <IconMic />}
                </button>

                <button
                  type="button"
                  className="ai-call-icon-btn is-hangup"
                  title="Colgar llamada"
                  aria-label="Colgar llamada"
                  onClick={handleHangUp}
                >
                  <IconClose />
                </button>
              </div>
              </div>
            </main>
          );
        })() : null}
      </div>

      {/* ASISTENTE CONECTAR IA Y VOZ */}
      {configOpen ? (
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
                onClick={() => setConfigOpen(false)}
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
                  onClick={() => handleSelectSetupTrack('gemini')}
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
                  onClick={() => handleSelectSetupTrack('local')}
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
                  onClick={() => handleSelectSetupTrack('other')}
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
                            setDetectedProvider(auto);
                            setConnStatus(null);
                            if (auto && auto !== 'gemini') {
                              setSetupTrack(trackFromProvider(auto));
                              setDraftConfig((prev) => ({
                                ...prev,
                                apiKey: val,
                                provider: auto,
                                baseUrl: AI_PROVIDER_PRESETS[auto].baseUrl,
                                model: AI_PROVIDER_PRESETS[auto].defaultModel,
                              }));
                            } else {
                              setDraftConfig((prev) => ({ ...prev, apiKey: val }));
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="ai-key-action-btn"
                          onClick={() => void handlePasteApiKey()}
                        >
                          Pegar
                        </button>
                        <button
                          type="button"
                          className="ai-key-action-btn is-icon"
                          title={showApiKey ? 'Ocultar clave' : 'Mostrar clave'}
                          aria-label={showApiKey ? 'Ocultar clave' : 'Mostrar clave'}
                          onClick={() => setShowApiKey((v) => !v)}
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
                        onChange={(val) =>
                          setDraftConfig((prev) => ({ ...prev, model: val }))
                        }
                      />
                    </label>
                  </div>
                </div>
              ) : null}

              {setupTrack === 'local' ? (
                <div className="ai-setup-panel">
                  <div className="ai-guide-strip">
                    <span>
                      {AI_PROVIDER_PRESETS[
                        draftConfig.provider === 'lmstudio' ? 'lmstudio' : 'ollama'
                      ].quickGuideEs}
                    </span>
                    <button
                      type="button"
                      className="ai-btn-ink is-compact"
                      disabled={scanningLocal}
                      onClick={() => void handleScanLocal()}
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
                          setConnStatus(null);
                          setDraftConfig((prev) => ({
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
                          setConnStatus(null);
                          setDraftConfig((prev) => ({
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
                        onChange={(val) =>
                          setDraftConfig((prev) => ({ ...prev, model: val }))
                        }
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
                          setConnStatus(null);
                          setDraftConfig((prev) => ({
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
                        onChange={(val) =>
                          setDraftConfig((prev) => ({ ...prev, model: val }))
                        }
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
                          setDetectedProvider(auto);
                          setConnStatus(null);
                          setDraftConfig((prev) =>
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
                          if (auto) setSetupTrack(trackFromProvider(auto));
                        }}
                      />
                      <button
                        type="button"
                        className="ai-key-action-btn"
                        onClick={() => void handlePasteApiKey()}
                      >
                        Pegar
                      </button>
                      <button
                        type="button"
                        className="ai-key-action-btn is-icon"
                        title={showApiKey ? 'Ocultar clave' : 'Mostrar clave'}
                        aria-label={showApiKey ? 'Ocultar clave' : 'Mostrar clave'}
                        onClick={() => setShowApiKey((v) => !v)}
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
                      setDraftConfig((prev) => ({
                        ...prev,
                        voiceProvider: vp,
                        voiceName:
                          vp === 'openai_tts'
                            ? OPENAI_TTS_VOICES[0].id
                            : GEMINI_TTS_VOICES[0].id,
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
                      onChange={(val) =>
                        setDraftConfig((prev) => ({ ...prev, voiceName: val }))
                      }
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
                      setDraftConfig((prev) => ({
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
                  <strong>Precisión del oído (Whisper local)</strong>
                  <span>Usa las palabras de tu mazo activo para escuchar mejor español y japonés.</span>
                </div>
                <SumiSelect
                  className="ai-field-select ai-stt-select"
                  ariaLabel="Precisión del oído (Whisper local)"
                  value={draftConfig.sttQuality}
                  options={[
                    { value: 'fast', label: 'Rápido (tiny · más veloz)' },
                    { value: 'medium', label: 'Medio (base · equilibrado)' },
                    { value: 'deep', label: 'Profundo (small · máxima claridad)' },
                  ]}
                  onChange={(val) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      sttQuality: val as AiSttQuality,
                    }))
                  }
                />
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
                    setDraftConfig((prev) => ({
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
                onClick={() => setShowAdvanced((v) => !v)}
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
                          setDraftConfig((prev) => ({ ...prev, baseUrl: e.target.value }))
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
                            setDraftConfig((prev) => ({ ...prev, model: e.target.value }))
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
                          onClick={() => void handleLoadModels()}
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
                          setDraftConfig((prev) => ({ ...prev, kokoroUrl: e.target.value }))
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
                <span className="ai-config-note">
                  Sin claves en respaldos ni exportaciones.
                </span>
              )}
              <div className="ai-config-actions">
                <button
                  type="button"
                  className="ai-btn-soft"
                  disabled={testingConn}
                  onClick={() => void handleTestConnection()}
                >
                  {testingConn ? 'Probando…' : 'Probar conexión'}
                </button>
                <button
                  type="button"
                  className="ai-btn-secondary"
                  onClick={() => setConfigOpen(false)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="ai-btn-primary"
                  onClick={() => void handleSaveConfig()}
                >
                  Guardar
                </button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}

      {subHistoryOpen ? (
        <SubtitleHistoryModal
          sessions={subtitleSessions}
          aiConfig={aiConfig}
          allCards={allVocabCardsForSub}
          srsMap={activeProfile?.srsMap}
          renderJaLine={(text) => renderGlossedJapanese(text, false)}
          onRenameSession={(sessionId, newTitle) => {
            const next = subtitleSessionsRef.current.map((s) =>
              s.id === sessionId ? { ...s, title: newTitle } : s,
            );
            persistSubtitleSessionsDebounced(next);
          }}
          onDeleteSession={(sessionId) => {
            if (activeSubSessionIdRef.current === sessionId) {
              activeSubSessionIdRef.current = null;
            }
            const next = subtitleSessionsRef.current.filter((s) => s.id !== sessionId);
            persistSubtitleSessionsDebounced(next);
          }}
          onDeleteLine={(sessionId, lineId) => {
            const next = subtitleSessionsRef.current.map((s) =>
              s.id === sessionId
                ? { ...s, lines: s.lines.filter((l) => l.id !== lineId) }
                : s,
            );
            persistSubtitleSessionsDebounced(next);
          }}
          onSaveDeck={onSaveCustomDeck}
          onPracticeDeck={onPracticeCustomDeck}
          onOpenConnectAi={() => {
            setSubHistoryOpen(false);
            openConnectModal();
          }}
          onClose={() => setSubHistoryOpen(false)}
        />
      ) : null}

      {hoveredWordTip ? (
        <div
          className={`ai-word-floating-tip ${hoveredWordTip.flipBelow ? 'is-below' : ''} ${hoveredWordTip.isParticle ? 'is-particle-tip' : ''}`}
          style={{ left: `${hoveredWordTip.x}px`, top: `${hoveredWordTip.y}px` }}
          role="tooltip"
        >
          {hoveredWordTip.isParticle ? (
            <span className="ai-word-tip-tag">Partícula</span>
          ) : hoveredWordTip.isGrammar ? (
            <span className="ai-word-tip-tag is-grammar">Gramática</span>
          ) : hoveredWordTip.hasKanji && hoveredWordTip.reading ? (
            <span className="ai-word-tip-furi" lang="ja">
              {hoveredWordTip.reading}
            </span>
          ) : null}
          {hoveredWordTip.meaningEs ? (
            <span className="ai-word-tip-es">{hoveredWordTip.meaningEs}</span>
          ) : hoveredWordTip.isLoading ? (
            <span className="ai-word-tip-es">Buscando…</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
