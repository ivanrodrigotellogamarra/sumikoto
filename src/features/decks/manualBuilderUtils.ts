import {
  convertAnkiFurigana,
  detectScript,
  splitSentenceForCloze,
  type DeckFieldKey,
} from '../../core/deckImporter';
import { stripAnnotationToKana, stripAnnotationToKanji } from '../../shared/japaneseText';
import type {
  CustomDeck,
  GrammarCategoryId,
  GrammarFormulaPart,
  GrammarPoint,
  PracticeCard,
} from '../../types/app';

export interface ManualCardDraft {
  uid: string;
  existingId?: string;
  kanji: string;
  kana: string;
  meaningEs: string;
  category: string;
  sentenceJa: string;
  sentenceEs: string;
  grammarNoteEs: string;
  customImageDataUrl: string;
  customAudioDataUrl: string;
  customAudioName: string;
  customSentenceAudioDataUrl: string;
  customSentenceAudioName: string;
}

export interface ManualGrammarDraft {
  uid: string;
  existingId?: string;
  badge: string;
  title: string;
  category: GrammarCategoryId;
  summaryEs: string;
  formulaText: string;
  explanationEs: string;
  tipEs: string;
  exampleJa: string;
  exampleEs: string;
  quizBeforeJa: string;
  quizAfterJa: string;
  quizOptionsText: string;
  quizAnswer: string;
  quizExplanationEs: string;
}

export const MAX_AUDIO_BYTES = Math.round(1.5 * 1024 * 1024);

export const SUGGESTED_CATEGORIES = [
  'Sustantivos',
  'Verbos',
  'Adjetivos',
  'Expresiones',
  'Partículas',
  'Personalizado',
];

export const IMPORT_FIELD_META: { key: DeckFieldKey; label: string; required?: boolean }[] = [
  { key: 'kanji', label: 'Palabra / Kanji', required: true },
  { key: 'kana', label: 'Lectura / Kana' },
  { key: 'meaningEs', label: 'Significado (ES)', required: true },
  { key: 'sentenceJa', label: 'Oración japonesa' },
  { key: 'sentenceEs', label: 'Oración español' },
  { key: 'category', label: 'Categoría' },
  { key: 'nuanceEs', label: 'Matiz / nota' },
  { key: 'romaji', label: 'Romaji (opcional)' },
];

export function triggerBrowserDownload(
  filename: string,
  content: string,
  mime = 'text/plain;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function makeUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function emptyCardDraft(): ManualCardDraft {
  return {
    uid: makeUid('card'),
    kanji: '',
    kana: '',
    meaningEs: '',
    category: 'Sustantivos',
    sentenceJa: '',
    sentenceEs: '',
    grammarNoteEs: '',
    customImageDataUrl: '',
    customAudioDataUrl: '',
    customAudioName: '',
    customSentenceAudioDataUrl: '',
    customSentenceAudioName: '',
  };
}

export function emptyGrammarDraft(): ManualGrammarDraft {
  return {
    uid: makeUid('gram'),
    badge: '',
    title: '',
    category: 'particulas_basicas',
    summaryEs: '',
    formulaText: '',
    explanationEs: '',
    tipEs: '',
    exampleJa: '',
    exampleEs: '',
    quizBeforeJa: '',
    quizAfterJa: '',
    quizOptionsText: '',
    quizAnswer: '',
    quizExplanationEs: '',
  };
}

export function cardToDraft(card: PracticeCard): ManualCardDraft {
  return {
    uid: makeUid('card'),
    existingId: card.id,
    kanji: card.kanji,
    kana: card.kana,
    meaningEs: card.meaningEs,
    category: card.category || 'Personalizado',
    sentenceJa: card.fullSentenceJa ?? '',
    sentenceEs: card.fullSentenceEs ?? card.contextEs ?? '',
    grammarNoteEs: card.grammarNoteEs ?? card.nuanceEs ?? '',
    customImageDataUrl: card.customImageDataUrl ?? '',
    customAudioDataUrl: card.customAudioDataUrl ?? '',
    customAudioName: card.customAudioName ?? '',
    customSentenceAudioDataUrl: card.customSentenceAudioDataUrl ?? '',
    customSentenceAudioName: card.customSentenceAudioName ?? '',
  };
}

export function formulaPartsToText(parts: GrammarFormulaPart[]): string {
  return parts.map((p) => (p.highlight ? `[${p.text}]` : p.text)).join(' ');
}

export function parseFormulaText(raw: string): GrammarFormulaPart[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  const parts: GrammarFormulaPart[] = [];
  const tokens = cleaned.split(/(\[[^\]]+\])/g);
  for (const tok of tokens) {
    if (!tok) continue;
    if (tok.startsWith('[') && tok.endsWith(']')) {
      const inner = tok.slice(1, -1).trim();
      if (inner) parts.push({ text: inner, highlight: true });
    } else {
      const text = tok.trim();
      if (text) parts.push({ text });
    }
  }
  return parts;
}

export function grammarPointToDraft(pt: GrammarPoint): ManualGrammarDraft {
  return {
    uid: makeUid('gram'),
    existingId: pt.id,
    badge: pt.badge,
    title: pt.title,
    category: pt.category,
    summaryEs: pt.summaryEs,
    formulaText: formulaPartsToText(pt.formula),
    explanationEs: pt.explanationEs,
    tipEs: pt.tipEs ?? '',
    exampleJa: pt.examples[0]?.annotatedJa ?? '',
    exampleEs: pt.examples[0]?.meaningEs ?? '',
    quizBeforeJa: pt.quiz?.promptBeforeJa ?? '',
    quizAfterJa: pt.quiz?.promptAfterJa ?? '',
    quizOptionsText: pt.quiz?.options ? pt.quiz.options.join(', ') : '',
    quizAnswer: pt.quiz?.answer ?? '',
    quizExplanationEs: pt.quiz?.explanationEs ?? '',
  };
}

export function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildSafeMatchRegex(badge: string): string {
  const cleaned = badge.replace(/[〜～・\s]+/g, '').trim();
  if (!cleaned) return '(?!x)x';
  return escapeRegexLiteral(cleaned);
}

export function isCardDraftValid(d: ManualCardDraft): boolean {
  const hasJa = Boolean(d.kanji.trim() || d.kana.trim() || d.sentenceJa.trim());
  const hasEs = Boolean(d.meaningEs.trim() || d.sentenceEs.trim());
  return hasJa && hasEs;
}

export function isGrammarDraftValid(g: ManualGrammarDraft): boolean {
  return Boolean((g.badge.trim() || g.title.trim()) && g.explanationEs.trim());
}

export function buildFinalizedCustomDeck(params: {
  initialDeck?: CustomDeck | null;
  deckName: string;
  deckDescription: string;
  cardDrafts: ManualCardDraft[];
  grammarDrafts: ManualGrammarDraft[];
}): CustomDeck {
  const { initialDeck, deckName, deckDescription, cardDrafts, grammarDrafts } = params;
  const validDrafts = cardDrafts.filter(isCardDraftValid);
  const finalDeckId = initialDeck?.id ?? `deck_${Date.now().toString(36)}`;
  const finalName = deckName.trim() || 'Mazo manual';

  const finalizedCards: PracticeCard[] = validDrafts.map((d, idx) => {
    const rawKanji = convertAnkiFurigana(d.kanji.trim());
    const rawKana = d.kana.trim();
    const rawSentenceJa = convertAnkiFurigana(d.sentenceJa.trim());
    const rawSentenceEs = d.sentenceEs.trim();

    const derivedKanji = stripAnnotationToKanji(rawKanji) || stripAnnotationToKanji(rawSentenceJa);
    const derivedKana = rawKana
      ? stripAnnotationToKana(rawKana)
      : rawKanji.includes('{')
        ? stripAnnotationToKana(rawKanji)
        : derivedKanji || stripAnnotationToKana(rawSentenceJa);

    const meaningEs = d.meaningEs.trim() || rawSentenceEs;
    const cleanSentenceEs = rawSentenceEs || (rawSentenceJa ? meaningEs : '');
    const clozeSplit = rawSentenceJa
      ? splitSentenceForCloze(rawSentenceJa, derivedKanji, derivedKana)
      : null;

    const grammarNote = d.grammarNoteEs.trim() || undefined;

    return {
      id: d.existingId || `${finalDeckId}_${idx + 1}`,
      rank: idx + 1,
      sourceGroup: 'custom',
      kanji: derivedKanji,
      kana: derivedKana,
      commonKanji: derivedKanji !== derivedKana,
      romajiHints: [],
      meaningEs,
      category: d.category.trim() || 'Personalizado',
      script: detectScript(derivedKana),
      wordKind: rawSentenceJa ? 'abstract' : 'concrete',
      usualKana: false,
      nuanceEs: grammarNote,
      grammarNoteEs: grammarNote,
      contextBeforeJa: clozeSplit?.before ?? '',
      contextAfterJa: clozeSplit?.after ?? '',
      contextEs: clozeSplit ? cleanSentenceEs : rawSentenceEs,
      fullSentenceJa: rawSentenceJa || undefined,
      fullSentenceEs: cleanSentenceEs || undefined,
      customImageDataUrl: d.customImageDataUrl || undefined,
      customAudioDataUrl: d.customAudioDataUrl || undefined,
      customAudioName: d.customAudioName || undefined,
      customSentenceAudioDataUrl: d.customSentenceAudioDataUrl || undefined,
      customSentenceAudioName: d.customSentenceAudioName || undefined,
    };
  });

  const finalizedGrammar: GrammarPoint[] = grammarDrafts
    .filter(isGrammarDraftValid)
    .map((g, idx) => {
      const badge = g.badge.trim() || g.title.trim().slice(0, 8);
      const title = g.title.trim() || badge;
      const formulaParts = parseFormulaText(g.formulaText);
      const annotatedExample = convertAnkiFurigana(g.exampleJa.trim());
      const targetToken = badge.replace(/[〜～]/g, '').trim();
      const quizOptions = g.quizOptionsText
        .split(/[,、;]+/)
        .map((o) => o.trim())
        .filter(Boolean);
      const quizAnswer = g.quizAnswer.trim();
      const hasValidQuiz =
        Boolean(quizAnswer) &&
        quizOptions.length >= 2 &&
        (g.quizBeforeJa.trim() || g.quizAfterJa.trim());
      const finalQuizOptions = hasValidQuiz
        ? quizOptions.includes(quizAnswer)
          ? quizOptions
          : [quizAnswer, ...quizOptions]
        : [];

      return {
        id: g.existingId || `${finalDeckId}_g_${idx + 1}`,
        category: g.category,
        badge,
        title,
        summaryEs: g.summaryEs.trim() || g.explanationEs.trim().slice(0, 68),
        formula: formulaParts.length > 0 ? formulaParts : [{ text: badge, highlight: true }],
        explanationEs: g.explanationEs.trim(),
        tipEs: g.tipEs.trim() || undefined,
        examples: annotatedExample
          ? [
              {
                annotatedJa: annotatedExample,
                highlightTargets: targetToken ? [targetToken] : [],
                meaningEs: g.exampleEs.trim(),
                deckWordIds: [],
              },
            ]
          : [],
        quiz: hasValidQuiz
          ? {
              promptBeforeJa: convertAnkiFurigana(g.quizBeforeJa.trim()),
              promptAfterJa: convertAnkiFurigana(g.quizAfterJa.trim()),
              meaningEs: g.exampleEs.trim(),
              options: finalQuizOptions.slice(0, 5),
              answer: quizAnswer,
              explanationEs: g.quizExplanationEs.trim() || g.explanationEs.trim(),
              deckWordIds: [],
            }
          : undefined,
        deckMatchRegex: buildSafeMatchRegex(badge),
        isCustomDeckPoint: true,
      };
    });

  return {
    id: finalDeckId,
    name: finalName,
    description: deckDescription.trim() || undefined,
    sourceFormat: initialDeck?.sourceFormat ?? 'manual',
    createdAt: initialDeck?.createdAt ?? new Date().toISOString(),
    cards: finalizedCards,
    grammarPoints: finalizedGrammar.length > 0 ? finalizedGrammar : undefined,
  };
}

export async function resizeImageFileToDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('No se pudo leer la imagen.'));
    reader.onerror = () => reject(new Error('Error al leer la imagen.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Formato de imagen no válido.'));
    el.src = rawUrl;
  });

  const MAX_W = 360;
  const MAX_H = 230;
  const scale = Math.min(1, MAX_W / Math.max(1, img.width), MAX_H / Math.max(1, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = MAX_W;
  canvas.height = MAX_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.clearRect(0, 0, MAX_W, MAX_H);
  ctx.drawImage(img, (MAX_W - w) / 2, (MAX_H - h) / 2, w, h);
  const preserveAlpha = file.type === 'image/png' || file.type === 'image/svg+xml';
  return preserveAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/webp', 0.85);
}

export async function readAudioFileToDataUrl(file: File): Promise<string> {
  if (file.size > MAX_AUDIO_BYTES) {
    throw new Error('El audio supera 1,5 MB. Usa un clip corto en .mp3, .wav, .ogg o .m4a.');
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('No se pudo leer el archivo de audio.'));
    reader.onerror = () => reject(new Error('Error al leer el audio.'));
    reader.readAsDataURL(file);
  });
}
