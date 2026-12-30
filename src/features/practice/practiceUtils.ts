import type { getBlockContextForCard } from '../../core/adaptiveScheduler';
import { hasSentenceContext, katakanaToHiragana } from '../../core/japaneseInput';
import {
  formatShortWaitDuration,
  isCardMaxReady,
  MAX_LEVEL_CLEARS_TO_TIME_SRS,
  MAX_SRS_LEVEL,
} from '../../core/srs';
import { shuffleArray } from '../../shared/array';
import type {
  AppOptions,
  PracticeCard,
  Profile,
  SrsProgressMap,
  WordSrsEntry,
} from '../../types/app';

export type CardPhase = 'typing' | 'transformed' | 'skipped' | 'failed';
export type PracticeView = 'selector' | 'session';

export interface VoiceFeedback {
  kind: 'ok' | 'noise' | 'wrong';
  text: string;
}

export function buildEligiblePool(
  sourceCards: PracticeCard[],
  options: AppOptions,
  activeDeckId: string,
  customSelectedIds?: string[],
): PracticeCard[] {
  const requiresSentence = options.practiceMode === 'cloze' || options.practiceMode === 'sentence';
  const eligible = requiresSentence
    ? sourceCards.filter((c) => hasSentenceContext(c))
    : sourceCards;

  if (customSelectedIds && customSelectedIds.length > 0) {
    const idSet = new Set(customSelectedIds);
    const chosen = eligible.filter((c) => idSet.has(c.id));
    if (chosen.length > 0) {
      return [...chosen].sort((a, b) => a.rank - b.rank);
    }
  }

  let pool = eligible;
  if (activeDeckId === 'builtin') {
    if (options.deckScope === 'core200') {
      pool = eligible.filter((w) => w.sourceGroup === 'core200');
    } else if (options.deckScope === 'extras') {
      pool = eligible.filter((w) => w.sourceGroup === 'context_extra');
    } else if (options.deckScope === 'concrete') {
      pool = eligible.filter((w) => w.wordKind === 'concrete');
    } else if (options.deckScope === 'abstract') {
      pool = eligible.filter((w) => w.wordKind === 'abstract');
    } else if (options.deckScope === 'homophones') {
      pool = eligible.filter((w) => Boolean(w.homophoneGroup));
    }
  }

  return [...pool].sort((a, b) => a.rank - b.rank);
}

export function buildDeck(
  sourceCards: PracticeCard[],
  options: AppOptions,
  activeDeckId: string,
  forceShuffle = false,
  customSelectedIds?: string[],
): PracticeCard[] {
  const pool = buildEligiblePool(sourceCards, options, activeDeckId, customSelectedIds);
  const ordered = forceShuffle || options.orderMode === 'shuffle' ? shuffleArray(pool) : pool;
  const limit =
    options.roundSize <= 0 ? ordered.length : Math.min(ordered.length, options.roundSize);
  return ordered.slice(0, limit);
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const PROMPT_NOTE_JA_RE = /[\u3040-\u30ff\u4e00-\u9faf々]+/g;

export function normalizePromptCompare(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Filtro defensivo anti-spoiler para `nuanceEs` y `grammarNoteEs` mientras el usuario escribe:
 * oculta cualquier lectura en kana/kanji y coincidencias con el romaji de la respuesta
 * (protege también mazos importados de Anki/CSV).
 */
export function sanitizePromptNote(text: string | undefined, card: PracticeCard): string {
  if (!text) return '';
  let out = text.replace(PROMPT_NOTE_JA_RE, ' ');
  // Quitar la palabra "lectura" cuando solo precedía al kana eliminado
  out = out.replace(/\blectura\s*(?=$|[(),.;:/-])/gi, ' ');
  const hints = Array.from(
    new Set(
      (card.romajiHints ?? [])
        .map((r) => normalizePromptCompare(String(r || '').trim()))
        .filter((r) => r.length >= 3),
    ),
  );
  for (const hint of hints) {
    const esc = hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${esc}(?=[^a-z0-9]|$)`, 'gi');
    // Preservar los índices comparando en copia sin diacríticos si hubiera coincidencias
    const plain = normalizePromptCompare(out);
    if (re.test(plain)) {
      re.lastIndex = 0;
      const chars = Array.from(out);
      const plainChars = Array.from(plain);
      if (chars.length === plainChars.length) {
        let m: RegExpExecArray | null;
        while ((m = re.exec(plain)) !== null) {
          const start = m.index + m[1].length;
          for (let i = start; i < start + hint.length; i += 1) {
            chars[i] = '';
          }
        }
        out = chars.join('');
      }
    }
  }
  // Limpiar paréntesis vacíos, comas/barras sueltas y espacios dobles
  let prev = '';
  while (prev !== out) {
    prev = out;
    out = out.replace(/\(\s*[,.;:/-]*\s*\)/g, ' ');
  }
  out = out
    .replace(/\s*\/\s*(?=[,.)]|$)/g, '')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;:/\-·]+|[\s,;:/\-·]+$/g, '')
    .trim();
  return out;
}

export function shouldShowCardFurigana(
  options: Pick<AppOptions, 'furigana'>,
  activeProfile: Pick<Profile, 'learnedWords'> | null,
  currentCard: Pick<PracticeCard, 'id'> | undefined,
  phase: CardPhase,
): boolean {
  if (!currentCard) return false;
  if (options.furigana === 'always') return true;
  if (options.furigana === 'never') return false;
  if (options.furigana === 'unmastered') {
    return !activeProfile?.learnedWords.includes(currentCard.id);
  }
  return phase === 'transformed' || phase === 'failed' || phase === 'skipped';
}

export function computeClozeBlankText(
  currentCard: Pick<PracticeCard, 'kana'> | undefined,
  hideAnswerCharCount: boolean,
): string {
  if (hideAnswerCharCount || !currentCard) return '＿＿';
  const len = Math.max(1, Math.min(6, Array.from(currentCard.kana).length));
  return '＿'.repeat(len);
}

export function pruneSentenceImeOverrides(
  prev: Record<string, number>,
  nextKana: string,
): Record<string, number> {
  const keys = Object.keys(prev);
  if (keys.length === 0) return prev;
  let changed = false;
  const next: Record<string, number> = {};
  for (const key of keys) {
    const colonIdx = key.indexOf(':');
    if (colonIdx <= 0) {
      changed = true;
      continue;
    }
    const start = Number(key.slice(0, colonIdx));
    const reading = key.slice(colonIdx + 1);
    const sliceHira = katakanaToHiragana(nextKana.slice(start, start + reading.length));
    if (
      Number.isFinite(start) &&
      start >= 0 &&
      start + reading.length <= nextKana.length &&
      sliceHira === reading
    ) {
      next[key] = prev[key];
    } else {
      changed = true;
    }
  }
  return changed ? next : prev;
}

export interface IntervalFeedbackParams {
  isFirstEncounter: boolean;
  isTimeSrsSession: boolean;
  isAdaptiveMode: boolean;
  isSentenceMode: boolean;
  isCorrect: boolean;
  attemptsUsed: number;
  wasMastered: boolean;
  wasInTimeSrs: boolean;
  hasSentence: boolean;
  updated: WordSrsEntry | undefined;
  nextSrs: SrsProgressMap;
  blockCtx: ReturnType<typeof getBlockContextForCard>;
  nowMs?: number;
}

export function formatIntervalFeedbackHint(params: IntervalFeedbackParams): {
  hint: string | null;
  shouldRequeueCard: boolean;
} {
  const {
    isFirstEncounter,
    isTimeSrsSession,
    isAdaptiveMode,
    isSentenceMode,
    isCorrect,
    attemptsUsed,
    wasMastered,
    wasInTimeSrs,
    hasSentence,
    updated,
    nextSrs,
    blockCtx,
    nowMs = Date.now(),
  } = params;

  const hasError = !isCorrect || attemptsUsed > 0;

  if (isFirstEncounter && !hasError && updated) {
    const interval = updated.cardInterval ?? 4;
    const unit = interval === 1 ? 'palabra' : 'palabras';
    return {
      hint: isAdaptiveMode
        ? `Primera vez aprendida · En ${interval} ${unit} la recordarás sin ayuda`
        : 'Primera vez registrada · La próxima vez la recordarás sin ayuda',
      shouldRequeueCard: false,
    };
  }

  if (isFirstEncounter && hasError && updated) {
    const interval = updated.cardInterval ?? 3;
    const unit = interval === 1 ? 'palabra' : 'palabras';
    return {
      hint: `Primera vez marcada como difícil · vuelve en ${interval} ${unit}`,
      shouldRequeueCard: false,
    };
  }

  if (isTimeSrsSession && updated) {
    const stillInTimeSrs = Boolean(updated.wordTimeSrs || updated.sentenceTimeSrs);
    if (!stillInTimeSrs) {
      return {
        hint: '3 fallos seguidos → vuelve a bloques cortos (Nivel 4 · 12 palabras)',
        shouldRequeueCard: false,
      };
    }
    if (hasError) {
      const dueMs = Date.parse(updated.timeSrsDueAt || '');
      const waitStr = Number.isFinite(dueMs) ? formatShortWaitDuration(dueMs - nowMs) : 'pronto';
      return {
        hint: `Repaso SRS (${updated.timeSrsFailCount ?? 0}/3 fallos) · vuelve ${waitStr}`,
        shouldRequeueCard: true,
      };
    }
    const dueMs = Date.parse(updated.timeSrsDueAt || '');
    const waitStr = Number.isFinite(dueMs)
      ? formatShortWaitDuration(dueMs - nowMs)
      : 'más adelante';
    return {
      hint: `¡Aprobada en Repaso SRS! · Próximo repaso ${waitStr}`,
      shouldRequeueCard: false,
    };
  }

  if (isAdaptiveMode && updated?.cardInterval) {
    const interval = updated.cardInterval;
    const unit = interval === 1 ? 'palabra' : 'palabras';
    const bucketLevel = isSentenceMode
      ? (updated.sentenceModeLevel ?? 0)
      : (updated.wordModeLevel ?? 0);
    const bucketMaxClears = isSentenceMode
      ? (updated.sentenceMaxClears ?? 0)
      : (updated.wordMaxClears ?? 0);
    const nowInTimeSrs = Boolean(isSentenceMode ? updated.sentenceTimeSrs : updated.wordTimeSrs);

    if (!wasInTimeSrs && nowInTimeSrs) {
      return {
        hint: '¡3/3 en Nivel 5! Graduada a REPASO SRS (vuelve en 1 día)',
        shouldRequeueCard: false,
      };
    }
    if (!wasMastered && updated.status === 'mastered' && blockCtx) {
      return {
        hint: `¡Bloque ${blockCtx.blockNumber} dominado! · Próximo repaso en ${interval} ${unit}`,
        shouldRequeueCard: false,
      };
    }
    if (wasMastered && hasError && updated.status === 'mastered') {
      return {
        hint: `Conserva Dominado (${updated.masteredFailCount ?? 0}/3 fallos) · vuelve en ${interval} ${unit}`,
        shouldRequeueCard: false,
      };
    }
    if (wasMastered && updated.status === 'trouble') {
      return {
        hint: `Pierde Dominado → Difícil · vuelve en ${interval} ${unit}`,
        shouldRequeueCard: false,
      };
    }
    if (hasError) {
      return {
        hint: `Prioritaria · vuelve en ${interval} ${unit}`,
        shouldRequeueCard: false,
      };
    }
    if (bucketLevel >= MAX_SRS_LEVEL && !nowInTimeSrs && bucketMaxClears > 0) {
      return {
        hint: `Nivel 5 · ${bucketMaxClears}/${MAX_LEVEL_CLEARS_TO_TIME_SRS} para pasar a Repaso SRS · vuelve en ${interval} ${unit}`,
        shouldRequeueCard: false,
      };
    }
    if (isCardMaxReady(updated, hasSentence) && blockCtx) {
      const readyInBlock = blockCtx.blockCardIds.filter((bid) => {
        const e = nextSrs[bid];
        return (
          Boolean(e) &&
          (e.status === 'mastered' || isCardMaxReady(e, blockCtx.blockHasSentenceMap[bid] ?? true))
        );
      }).length;
      return {
        hint: `Al máximo (${interval}) · Completa el Bloque ${blockCtx.blockNumber} (${readyInBlock}/${blockCtx.blockCardIds.length}) para dominar`,
        shouldRequeueCard: false,
      };
    }
    if (bucketLevel >= MAX_SRS_LEVEL && hasSentence) {
      return {
        hint: isSentenceMode
          ? `Oración al máximo (${interval}) · Falta 1 Palabra para dominar`
          : `Palabra al máximo (${interval}) · Falta Oración completa para dominar`,
        shouldRequeueCard: false,
      };
    }
    return {
      hint: `Nivel ${bucketLevel}/5 · Próximo repaso en ${interval} ${unit}`,
      shouldRequeueCard: false,
    };
  }

  return { hint: null, shouldRequeueCard: false };
}
