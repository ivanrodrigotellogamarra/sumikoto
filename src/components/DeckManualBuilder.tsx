import React, { useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../core/audio';
import {
  convertAnkiFurigana,
  detectScript,
  splitSentenceForCloze,
} from '../core/deckImporter';
import { extractKanjiChars } from '../core/handwritingRecognizer';
import { parseFuriganaTokens } from '../core/japaneseInput';
import { GRAMMAR_CATEGORIES } from '../data/grammarGuide';
import type {
  CustomDeck,
  GrammarCategoryId,
  GrammarFormulaPart,
  GrammarPoint,
  PracticeCard,
} from '../types/app';
import { CardDrawingModal } from './CardDrawingModal';
import { SumiSelect } from './SumiSelect';
import { AudioSpeakerIcon } from './AudioIcon';

interface DeckManualBuilderProps {
  activeProfileName: string;
  initialDeck?: CustomDeck | null;
  onSaveDeck: (deck: CustomDeck) => Promise<void>;
  onCancel: () => void;
  onDrawingOpenChange?: (open: boolean) => void;
}

interface ManualCardDraft {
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

interface ManualGrammarDraft {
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

const MAX_AUDIO_BYTES = Math.round(1.5 * 1024 * 1024);

const SUGGESTED_CATEGORIES = [
  'Sustantivos',
  'Verbos',
  'Adjetivos',
  'Expresiones',
  'Partículas',
  'Personalizado',
];

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function emptyCardDraft(): ManualCardDraft {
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

function emptyGrammarDraft(): ManualGrammarDraft {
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

function cardToDraft(card: PracticeCard): ManualCardDraft {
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

function formulaPartsToText(parts: GrammarFormulaPart[]): string {
  return parts
    .map((p) => (p.highlight ? `[${p.text}]` : p.text))
    .join(' ');
}

function parseFormulaText(raw: string): GrammarFormulaPart[] {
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

function grammarPointToDraft(pt: GrammarPoint): ManualGrammarDraft {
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

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSafeMatchRegex(badge: string): string {
  const cleaned = badge.replace(/[〜～・\s]+/g, '').trim();
  if (!cleaned) return '(?!x)x';
  return escapeRegexLiteral(cleaned);
}

function stripAnnotationToKanji(annotated: string): string {
  return parseFuriganaTokens(annotated)
    .map((t) => t.text)
    .join('');
}

function stripAnnotationToKana(annotated: string): string {
  return parseFuriganaTokens(annotated)
    .map((t) => t.reading ?? t.text)
    .join('');
}

function isCardDraftValid(d: ManualCardDraft): boolean {
  const hasJa = Boolean(d.kanji.trim() || d.kana.trim() || d.sentenceJa.trim());
  const hasEs = Boolean(d.meaningEs.trim() || d.sentenceEs.trim());
  return hasJa && hasEs;
}

function isGrammarDraftValid(g: ManualGrammarDraft): boolean {
  return Boolean((g.badge.trim() || g.title.trim()) && g.explanationEs.trim());
}

function renderRubyPreview(annotated: string): React.ReactNode[] {
  const normalized = convertAnkiFurigana(annotated);
  return parseFuriganaTokens(normalized).map((tok, idx) =>
    tok.reading ? (
      <ruby key={idx} className="manual-ruby-tok">
        {tok.text}
        <rt>{tok.reading}</rt>
      </ruby>
    ) : (
      <React.Fragment key={idx}>{tok.text}</React.Fragment>
    ),
  );
}

async function resizeImageFileToDataUrl(file: File): Promise<string> {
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
  return preserveAlpha
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/webp', 0.85);
}

async function readAudioFileToDataUrl(file: File): Promise<string> {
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

export const DeckManualBuilder: React.FC<DeckManualBuilderProps> = ({
  activeProfileName,
  initialDeck,
  onSaveDeck,
  onCancel,
  onDrawingOpenChange,
}) => {
  const isEditing = Boolean(initialDeck);

  const [deckName, setDeckName] = useState(initialDeck?.name ?? '');
  const [deckDescription, setDeckDescription] = useState(initialDeck?.description ?? '');
  const [subTab, setSubTab] = useState<'cards' | 'grammar'>('cards');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const [cardDrafts, setCardDrafts] = useState<ManualCardDraft[]>(() => {
    if (initialDeck && initialDeck.cards.length > 0) {
      return initialDeck.cards.map(cardToDraft);
    }
    return [emptyCardDraft()];
  });

  const [expandedCardUid, setExpandedCardUid] = useState<string | null>(() => {
    return null;
  });

  const [grammarDrafts, setGrammarDrafts] = useState<ManualGrammarDraft[]>(() => {
    if (initialDeck?.grammarPoints && initialDeck.grammarPoints.length > 0) {
      return initialDeck.grammarPoints.map(grammarPointToDraft);
    }
    return [];
  });

  const [drawingCardUid, setDrawingCardUid] = useState<string | null>(null);
  const [recordingTarget, setRecordingTarget] = useState<{
    uid: string;
    field: 'word' | 'sentence';
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const sentenceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const imageInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const audioInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const sentenceAudioInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Abrir la primera fila automáticamente al montar
  useEffect(() => {
    if (expandedCardUid === null && cardDrafts[0]) {
      setExpandedCardUid(cardDrafts[0].uid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onDrawingOpenChange?.(Boolean(drawingCardUid));
  }, [drawingCardUid, onDrawingOpenChange]);

  useEffect(() => {
    return () => {
      onDrawingOpenChange?.(false);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ya detenido
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onDrawingOpenChange]);

  const validCardsCount = useMemo(
    () => cardDrafts.filter(isCardDraftValid).length,
    [cardDrafts],
  );
  const sentencesCount = useMemo(
    () => cardDrafts.filter((c) => Boolean(c.sentenceJa.trim() && c.sentenceEs.trim())).length,
    [cardDrafts],
  );
  const drawingsCount = useMemo(
    () => cardDrafts.filter((c) => Boolean(c.customImageDataUrl)).length,
    [cardDrafts],
  );
  const audiosCount = useMemo(
    () =>
      cardDrafts.filter((c) =>
        Boolean(c.customAudioDataUrl || c.customSentenceAudioDataUrl),
      ).length,
    [cardDrafts],
  );
  const validGrammarCount = useMemo(
    () => grammarDrafts.filter(isGrammarDraftValid).length,
    [grammarDrafts],
  );

  const updateCard = (uid: string, patch: Partial<ManualCardDraft>) => {
    setCardDrafts((prev) => prev.map((c) => (c.uid === uid ? { ...c, ...patch } : c)));
    if (errorMsg) setErrorMsg('');
  };

  const addCard = () => {
    soundEngine.playHover();
    const fresh = emptyCardDraft();
    setCardDrafts((prev) => [...prev, fresh]);
    setExpandedCardUid(fresh.uid);
    setSubTab('cards');
  };

  const duplicateCard = (uid: string) => {
    soundEngine.playHover();
    const idx = cardDrafts.findIndex((c) => c.uid === uid);
    if (idx < 0) return;
    const copy: ManualCardDraft = {
      ...cardDrafts[idx],
      uid: makeUid('card'),
      existingId: undefined,
    };
    setCardDrafts((prev) => [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)]);
    setExpandedCardUid(copy.uid);
  };

  const moveCard = (uid: string, dir: -1 | 1) => {
    soundEngine.playHover();
    setCardDrafts((prev) => {
      const idx = prev.findIndex((c) => c.uid === uid);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const removeCard = (uid: string) => {
    soundEngine.playCancel();
    setCardDrafts((prev) => {
      if (prev.length <= 1) {
        const fresh = emptyCardDraft();
        setExpandedCardUid(fresh.uid);
        return [fresh];
      }
      const next = prev.filter((c) => c.uid !== uid);
      if (expandedCardUid === uid) {
        setExpandedCardUid(next[0]?.uid ?? null);
      }
      return next;
    });
  };

  const addGrammar = () => {
    soundEngine.playHover();
    setGrammarDrafts((prev) => [...prev, emptyGrammarDraft()]);
    setSubTab('grammar');
  };

  const updateGrammar = (uid: string, patch: Partial<ManualGrammarDraft>) => {
    setGrammarDrafts((prev) => prev.map((g) => (g.uid === uid ? { ...g, ...patch } : g)));
    if (errorMsg) setErrorMsg('');
  };

  const removeGrammar = (uid: string) => {
    soundEngine.playCancel();
    setGrammarDrafts((prev) => prev.filter((g) => g.uid !== uid));
  };

  const insertFuriganaSnippet = (uid: string) => {
    const input = sentenceInputRefs.current[uid];
    const draft = cardDrafts.find((c) => c.uid === uid);
    if (!draft) return;
    const current = draft.sentenceJa;
    if (!input) {
      updateCard(uid, { sentenceJa: `${current}{漢字|かな}` });
      return;
    }
    const start = input.selectionStart ?? current.length;
    const end = input.selectionEnd ?? current.length;
    const selected = current.slice(start, end);
    const snippet = selected ? `{${selected}|かな}` : '{漢字|かな}';
    const nextVal = current.slice(0, start) + snippet + current.slice(end);
    updateCard(uid, { sentenceJa: nextVal });
    window.requestAnimationFrame(() => {
      input.focus();
      const readingStart = start + (selected ? selected.length + 2 : 1);
      const readingEnd = selected ? readingStart + 2 : start + 3;
      input.setSelectionRange(readingStart, readingEnd);
    });
  };

  const handleImageFile = async (uid: string, file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      updateCard(uid, { customImageDataUrl: dataUrl });
      soundEngine.playConfirm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo cargar la imagen.');
    }
  };

  const handleAudioFile = async (
    uid: string,
    file: File | undefined,
    field: 'word' | 'sentence' = 'word',
  ) => {
    if (!file) return;
    try {
      const dataUrl = await readAudioFileToDataUrl(file);
      if (field === 'sentence') {
        updateCard(uid, {
          customSentenceAudioDataUrl: dataUrl,
          customSentenceAudioName: file.name,
        });
      } else {
        updateCard(uid, { customAudioDataUrl: dataUrl, customAudioName: file.name });
      }
      soundEngine.playConfirm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo cargar el audio.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecordingTarget(null);
  };

  const toggleRecordAudio = async (uid: string, field: 'word' | 'sentence' = 'word') => {
    if (recordingTarget?.uid === uid && recordingTarget.field === field) {
      stopRecording();
      return;
    }
    if (recordingTarget) {
      stopRecording();
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Este dispositivo no permite grabar audio directo. Usa «Subir» o la voz TTS automática.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size === 0) return;
        if (blob.size > MAX_AUDIO_BYTES) {
          setErrorMsg('La grabación supera 1,5 MB. Graba un clip más corto.');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            if (field === 'sentence') {
              updateCard(uid, {
                customSentenceAudioDataUrl: reader.result,
                customSentenceAudioName: 'Grabación oración',
              });
            } else {
              updateCard(uid, {
                customAudioDataUrl: reader.result,
                customAudioName: 'Grabación propia',
              });
            }
            soundEngine.playConfirm();
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setRecordingTarget({ uid, field });
      setErrorMsg('');
    } catch {
      setErrorMsg('No se pudo acceder al micrófono. Revisa el permiso o sube un archivo de audio.');
      setRecordingTarget(null);
    }
  };

  const handleSave = async () => {
    const validDrafts = cardDrafts.filter(isCardDraftValid);
    if (validDrafts.length === 0) {
      setErrorMsg('Añade al menos 1 tarjeta válida (palabra o frase en japonés + significado en español).');
      soundEngine.playWrong(false);
      setSubTab('cards');
      return;
    }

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

    const deck: CustomDeck = {
      id: finalDeckId,
      name: finalName,
      description: deckDescription.trim() || undefined,
      sourceFormat: initialDeck?.sourceFormat ?? 'manual',
      createdAt: initialDeck?.createdAt ?? new Date().toISOString(),
      cards: finalizedCards,
      grammarPoints: finalizedGrammar.length > 0 ? finalizedGrammar : undefined,
    };

    setSaving(true);
    try {
      await onSaveDeck(deck);
    } finally {
      setSaving(false);
    }
  };

  const drawingDraft = drawingCardUid
    ? cardDrafts.find((c) => c.uid === drawingCardUid) ?? null
    : null;

  return (
    <div className="manual-builder-shell">
      <datalist id="sumikoto-manual-categories">
        {SUGGESTED_CATEGORIES.map((cat) => (
          <option key={cat} value={cat} />
        ))}
      </datalist>

      {/* Barra superior fija */}
      <div className="manual-builder-topbar">
        <label className="manual-deck-name-field">
          <span>Mazo</span>
          <input
            type="text"
            className="kotobako-selector-input manual-name-input"
            placeholder="Ej.: Vocabulario viaje"
            value={deckName}
            onChange={(e) => setDeckName(e.target.value)}
            aria-label="Nombre del mazo"
          />
        </label>

        <div className="manual-subtabs" role="tablist" aria-label="Secciones del mazo">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'cards'}
            className={`manual-subtab-btn ${subTab === 'cards' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playHover();
              setSubTab('cards');
            }}
          >
            <span lang="ja">語</span> Tarjetas ({cardDrafts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'grammar'}
            className={`manual-subtab-btn ${subTab === 'grammar' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playHover();
              setSubTab('grammar');
            }}
          >
            <span lang="ja">文</span> Gramática ({grammarDrafts.length})
          </button>
        </div>

        <button
          type="button"
          className="kotobako-ink-btn is-mini"
          onClick={() => (subTab === 'cards' ? addCard() : addGrammar())}
        >
          + Añadir
        </button>
      </div>

      {errorMsg ? <div className="import-banner is-error manual-builder-err">{errorMsg}</div> : null}

      {/* Cuerpo desplazable */}
      <div className="manual-builder-scroll">
        {subTab === 'cards' ? (
          <div className="manual-cards-list">
            <div className="manual-legend-strip">
              <span>Cada tarjeta puede incluir:</span>
              <span className="manual-pill is-filled">漢 Kanji</span>
              <span className="manual-pill is-filled">ふ Furigana</span>
              <span className="manual-pill is-filled">文 Oración</span>
              <span className="manual-pill is-filled">法 Gramática</span>
              <span className="manual-pill is-filled">画 Dibujo</span>
              <span className="manual-pill is-filled">
                <AudioSpeakerIcon className="audio-speaker-svg is-pill" /> Audio
              </span>
            </div>

            {cardDrafts.map((draft, idx) => {
              const isExpanded = expandedCardUid === draft.uid;
              const kanjiChars = extractKanjiChars(draft.kanji);
              const hasKanji = kanjiChars.length > 0;
              const hasFurigana = Boolean(draft.kana.trim() || draft.kanji.includes('{'));
              const hasSentence = Boolean(draft.sentenceJa.trim() && draft.sentenceEs.trim());
              const hasGrammarNote = Boolean(draft.grammarNoteEs.trim());
              const hasDrawing = Boolean(draft.customImageDataUrl);
              const hasAudio = Boolean(draft.customAudioDataUrl);
              const hasSentenceAudio = Boolean(draft.customSentenceAudioDataUrl);
              const isRecording =
                recordingTarget?.uid === draft.uid && recordingTarget.field === 'word';
              const isRecordingSentence =
                recordingTarget?.uid === draft.uid && recordingTarget.field === 'sentence';
              const speakTarget =
                draft.kana.trim() || stripAnnotationToKanji(draft.kanji.trim()) || '';
              const sentenceSpeakTarget = draft.sentenceJa.trim()
                ? stripAnnotationToKanji(convertAnkiFurigana(draft.sentenceJa.trim()))
                : '';

              return (
                <article
                  key={draft.uid}
                  className={`manual-card-item ${isExpanded ? 'is-expanded' : ''}`}
                >
                  <div className="manual-card-summary">
                    <button
                      type="button"
                      className="manual-card-toggle"
                      aria-expanded={isExpanded}
                      onClick={() => {
                        soundEngine.playHover();
                        setExpandedCardUid(isExpanded ? null : draft.uid);
                      }}
                    >
                      <span className="manual-card-index">#{idx + 1}</span>
                      <span className="manual-card-mini-thumb">
                        {hasDrawing ? (
                          <img src={draft.customImageDataUrl} alt="" draggable={false} />
                        ) : (
                          <span lang="ja">{draft.kanji ? Array.from(draft.kanji)[0] : '言'}</span>
                        )}
                      </span>
                      <span className="manual-card-summary-text">
                        <strong lang="ja">
                          {draft.kanji || draft.kana || 'Nueva tarjeta'}
                        </strong>
                        {draft.meaningEs ? <span>— {draft.meaningEs}</span> : null}
                      </span>
                      <span className="manual-card-pills">
                        <span className={`manual-pill ${hasKanji ? 'is-filled' : ''}`} title="Kanji">
                          漢
                        </span>
                        <span className={`manual-pill ${hasFurigana ? 'is-filled' : ''}`} title="Furigana">
                          ふ
                        </span>
                        <span className={`manual-pill ${hasSentence ? 'is-filled' : ''}`} title="Oración">
                          文
                        </span>
                        <span className={`manual-pill ${hasGrammarNote ? 'is-filled' : ''}`} title="Gramática">
                          法
                        </span>
                        <span className={`manual-pill ${hasDrawing ? 'is-filled' : ''}`} title="Dibujo">
                          画
                        </span>
                        <span className={`manual-pill ${hasAudio ? 'is-filled' : ''}`} title="Audio">
                          <AudioSpeakerIcon className="audio-speaker-svg is-pill" />
                        </span>
                      </span>
                    </button>

                    <div className="manual-card-row-actions">
                      <button
                        type="button"
                        className="manual-icon-btn"
                        title="Subir"
                        disabled={idx === 0}
                        onClick={() => moveCard(draft.uid, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="manual-icon-btn"
                        title="Bajar"
                        disabled={idx === cardDrafts.length - 1}
                        onClick={() => moveCard(draft.uid, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="manual-icon-btn"
                        title="Duplicar"
                        onClick={() => duplicateCard(draft.uid)}
                      >
                        ⧉
                      </button>
                      <button
                        type="button"
                        className="manual-icon-btn is-danger"
                        title="Eliminar tarjeta"
                        onClick={() => removeCard(draft.uid)}
                      >
                        🗑
                      </button>
                    </div>
                  </div>

                  {isExpanded ? (
                    <div className="manual-card-fields">
                      {/* Banda 1: Palabra · Kanji · Furigana */}
                      <section className="manual-row-band">
                        <div className="manual-band-title">
                          <span>Palabra · Kanji · Furigana</span>
                          {draft.kanji.trim() && draft.kana.trim() ? (
                            <span className="manual-ruby-preview" lang="ja">
                              <ruby>
                                {stripAnnotationToKanji(convertAnkiFurigana(draft.kanji))}
                                <rt>{draft.kana}</rt>
                              </ruby>
                            </span>
                          ) : null}
                        </div>
                        <div className="manual-grid-word">
                          <label className="manual-field">
                            <span>Palabra / Kanji *</span>
                            <input
                              type="text"
                              className="kotobako-selector-input"
                              lang="ja"
                              placeholder="食べる"
                              value={draft.kanji}
                              onChange={(e) => updateCard(draft.uid, { kanji: e.target.value })}
                            />
                          </label>
                          <label className="manual-field">
                            <span>Furigana (kana)</span>
                            <input
                              type="text"
                              className="kotobako-selector-input"
                              lang="ja"
                              placeholder="たべる"
                              value={draft.kana}
                              onChange={(e) => updateCard(draft.uid, { kana: e.target.value })}
                            />
                          </label>
                          <label className="manual-field">
                            <span>Significado (ES) *</span>
                            <input
                              type="text"
                              className="kotobako-selector-input"
                              placeholder="Comer"
                              value={draft.meaningEs}
                              onChange={(e) => updateCard(draft.uid, { meaningEs: e.target.value })}
                            />
                          </label>
                          <label className="manual-field">
                            <span>Categoría</span>
                            <input
                              type="text"
                              list="sumikoto-manual-categories"
                              className="kotobako-selector-input"
                              placeholder="Verbos"
                              value={draft.category}
                              onChange={(e) => updateCard(draft.uid, { category: e.target.value })}
                            />
                          </label>
                        </div>
                      </section>

                      {/* Banda 2: Oración */}
                      <section className="manual-row-band">
                        <div className="manual-band-title">
                          <span>Oración de ejemplo</span>
                          <div className="manual-band-tools">
                            <span className="manual-status-hint">
                              {hasSentence
                                ? 'Compatible con Frase y Oración completa'
                                : 'Opcional · usa {漢字|かな} para furigana'}
                            </span>
                            <button
                              type="button"
                              className="manual-mini-btn"
                              onClick={() => insertFuriganaSnippet(draft.uid)}
                            >
                              +{'{漢|か}'}
                            </button>
                          </div>
                        </div>
                        <div className="manual-grid-2">
                          <label className="manual-field">
                            <span>Oración en japonés</span>
                            <input
                              ref={(el) => {
                                sentenceInputRefs.current[draft.uid] = el;
                              }}
                              type="text"
                              className="kotobako-selector-input"
                              lang="ja"
                              placeholder="{毎日|まいにち}りんごを{食|た}べる。"
                              value={draft.sentenceJa}
                              onChange={(e) =>
                                updateCard(draft.uid, { sentenceJa: e.target.value })
                              }
                            />
                            {draft.sentenceJa.trim() ? (
                              <span className="manual-ruby-inline-preview" lang="ja">
                                {renderRubyPreview(draft.sentenceJa)}
                              </span>
                            ) : null}
                          </label>
                          <label className="manual-field">
                            <span>Oración en español</span>
                            <input
                              type="text"
                              className="kotobako-selector-input"
                              placeholder="Todos los días como una manzana."
                              value={draft.sentenceEs}
                              onChange={(e) =>
                                updateCard(draft.uid, { sentenceEs: e.target.value })
                              }
                            />
                          </label>
                        </div>
                        <div className="manual-sentence-audio-row">
                          <span className="manual-status-hint">
                            Audio oración:{' '}
                            {hasSentenceAudio
                              ? draft.customSentenceAudioName || 'Audio propio'
                              : 'Voz auto TTS'}
                          </span>
                          <div className="manual-media-btns">
                            <button
                              type="button"
                              className="manual-mini-btn is-accent-outline"
                              disabled={!hasSentenceAudio && !sentenceSpeakTarget}
                              onClick={() =>
                                soundEngine.playWordAudio(
                                  sentenceSpeakTarget,
                                  draft.customSentenceAudioDataUrl,
                                )
                              }
                            >
                              <AudioSpeakerIcon className="audio-speaker-svg is-inline" /> Probar
                            </button>
                            <button
                              type="button"
                              className={`manual-mini-btn ${isRecordingSentence ? 'is-recording' : ''}`}
                              onClick={() => void toggleRecordAudio(draft.uid, 'sentence')}
                            >
                              {isRecordingSentence ? '⏹ Parar' : '🎙 Grabar'}
                            </button>
                            <input
                              ref={(el) => {
                                sentenceAudioInputRefs.current[draft.uid] = el;
                              }}
                              type="file"
                              accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*"
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                void handleAudioFile(draft.uid, f, 'sentence');
                              }}
                            />
                            <button
                              type="button"
                              className="manual-mini-btn"
                              onClick={() => sentenceAudioInputRefs.current[draft.uid]?.click()}
                            >
                              📁 Subir
                            </button>
                            {hasSentenceAudio ? (
                              <button
                                type="button"
                                className="manual-mini-btn is-danger"
                                title="Quitar audio de la oración"
                                onClick={() =>
                                  updateCard(draft.uid, {
                                    customSentenceAudioDataUrl: '',
                                    customSentenceAudioName: '',
                                  })
                                }
                              >
                                ×
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </section>

                      {/* Banda 3: Gramática y Kanjis detectados */}
                      <section className="manual-row-band">
                        <div className="manual-band-title">
                          <span>Gramática y Kanji</span>
                          {hasKanji ? (
                            <span className="manual-kanji-chips">
                              <small>Modo KANJI:</small>
                              {kanjiChars.map((ch) => (
                                <span key={ch} className="manual-kanji-chip" lang="ja">
                                  {ch}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="manual-status-hint">
                              Sin kanji detectado en la palabra
                            </span>
                          )}
                        </div>
                        <label className="manual-field">
                          <span>Nota de gramática o uso (opcional)</span>
                          <input
                            type="text"
                            className="kotobako-selector-input"
                            placeholder="Ej.: Partícula を · objeto directo · verbo ichidan"
                            value={draft.grammarNoteEs}
                            onChange={(e) =>
                              updateCard(draft.uid, { grammarNoteEs: e.target.value })
                            }
                          />
                        </label>
                      </section>

                      {/* Banda 4: Dibujo y Audio */}
                      <section className="manual-row-band is-media-band">
                        <div className="manual-media-box">
                          <div className="manual-band-title">
                            <span>Dibujo</span>
                            <span className="manual-status-hint">
                              {hasDrawing ? 'Dibujo listo' : 'Opcional'}
                            </span>
                          </div>
                          <div className="manual-media-controls">
                            <div className="manual-thumb-preview">
                              {hasDrawing ? (
                                <img
                                  src={draft.customImageDataUrl}
                                  alt="Dibujo de tarjeta"
                                  draggable={false}
                                />
                              ) : (
                                <span lang="ja">画</span>
                              )}
                            </div>
                            <div className="manual-media-btns">
                              <button
                                type="button"
                                className="manual-mini-btn is-accent-outline"
                                onClick={() => {
                                  soundEngine.playHover();
                                  setDrawingCardUid(draft.uid);
                                }}
                              >
                                ✎ Dibujar
                              </button>
                              <input
                                ref={(el) => {
                                  imageInputRefs.current[draft.uid] = el;
                                }}
                                type="file"
                                accept=".png,.jpg,.jpeg,.webp,.svg"
                                style={{ display: 'none' }}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  void handleImageFile(draft.uid, f);
                                }}
                              />
                              <button
                                type="button"
                                className="manual-mini-btn"
                                onClick={() => imageInputRefs.current[draft.uid]?.click()}
                              >
                                🖼 Imagen
                              </button>
                              {hasDrawing ? (
                                <button
                                  type="button"
                                  className="manual-mini-btn is-danger"
                                  title="Quitar dibujo"
                                  onClick={() => updateCard(draft.uid, { customImageDataUrl: '' })}
                                >
                                  ×
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="manual-media-box">
                          <div className="manual-band-title">
                            <span>Audio</span>
                            <span className="manual-status-hint">
                              {hasAudio
                                ? draft.customAudioName || 'Audio propio'
                                : 'Voz auto TTS'}
                            </span>
                          </div>
                          <div className="manual-media-controls is-audio-controls">
                            <button
                              type="button"
                              className="manual-mini-btn is-accent-outline"
                              disabled={!hasAudio && !speakTarget}
                              onClick={() =>
                                soundEngine.playWordAudio(speakTarget, draft.customAudioDataUrl)
                              }
                            >
                              <AudioSpeakerIcon className="audio-speaker-svg is-inline" /> Probar
                            </button>
                            <button
                              type="button"
                              className={`manual-mini-btn ${isRecording ? 'is-recording' : ''}`}
                              onClick={() => void toggleRecordAudio(draft.uid)}
                            >
                              {isRecording ? '⏹ Parar' : '🎙 Grabar'}
                            </button>
                            <input
                              ref={(el) => {
                                audioInputRefs.current[draft.uid] = el;
                              }}
                              type="file"
                              accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*"
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                void handleAudioFile(draft.uid, f);
                              }}
                            />
                            <button
                              type="button"
                              className="manual-mini-btn"
                              onClick={() => audioInputRefs.current[draft.uid]?.click()}
                            >
                              📁 Subir
                            </button>
                            {hasAudio ? (
                              <button
                                type="button"
                                className="manual-mini-btn is-danger"
                                title="Quitar audio propio"
                                onClick={() =>
                                  updateCard(draft.uid, {
                                    customAudioDataUrl: '',
                                    customAudioName: '',
                                  })
                                }
                              >
                                ×
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </section>
                    </div>
                  ) : null}
                </article>
              );
            })}

            <button
              type="button"
              className="manual-add-bottom-btn"
              onClick={addCard}
            >
              + Añadir otra tarjeta
            </button>
          </div>
        ) : (
          <div className="manual-grammar-list">
            <p className="manual-grammar-intro">
              Los puntos que añadas aquí aparecerán automáticamente dentro de{' '}
              <strong>文 GRAMÁTICA</strong> cuando selecciones este mazo. Usa{' '}
              <code>[texto]</code> en la estructura para resaltarlo en bermellón y{' '}
              <code>{'{漢字|かな}'}</code> en el ejemplo para furigana.
            </p>

            {grammarDrafts.length === 0 ? (
              <div className="manual-grammar-empty">
                <span lang="ja">文</span>
                <p>Aún no añadiste puntos de gramática propios para este mazo.</p>
                <button
                  type="button"
                  className="kotobako-ink-btn is-mini is-primary-ink"
                  onClick={addGrammar}
                >
                  + Añadir primer punto de gramática
                </button>
              </div>
            ) : (
              grammarDrafts.map((g, idx) => (
                <article key={g.uid} className="manual-grammar-item">
                  <div className="manual-grammar-head">
                    <strong>Punto #{idx + 1}</strong>
                    <button
                      type="button"
                      className="manual-icon-btn is-danger"
                      title="Eliminar punto de gramática"
                      onClick={() => removeGrammar(g.uid)}
                    >
                      🗑
                    </button>
                  </div>

                  <div className="manual-grammar-grid">
                    <label className="manual-field">
                      <span>Partícula / Insignia *</span>
                      <input
                        type="text"
                        className="kotobako-selector-input"
                        lang="ja"
                        placeholder="〜たい"
                        value={g.badge}
                        onChange={(e) => updateGrammar(g.uid, { badge: e.target.value })}
                      />
                    </label>
                    <label className="manual-field">
                      <span>Título *</span>
                      <input
                        type="text"
                        className="kotobako-selector-input"
                        placeholder="Querer hacer (〜たい)"
                        value={g.title}
                        onChange={(e) => updateGrammar(g.uid, { title: e.target.value })}
                      />
                    </label>
                    <div className="manual-field">
                      <span>Categoría</span>
                      <SumiSelect
                        className="kotobako-selector-select"
                        ariaLabel="Categoría"
                        value={g.category}
                        options={GRAMMAR_CATEGORIES.map((cat) => ({
                          value: cat.id,
                          label: cat.label,
                        }))}
                        onChange={(val) =>
                          updateGrammar(g.uid, {
                            category: val as GrammarCategoryId,
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="manual-grid-2">
                    <label className="manual-field">
                      <span>Resumen corto (ES)</span>
                      <input
                        type="text"
                        className="kotobako-selector-input"
                        placeholder="Expresa deseos personales del hablante"
                        value={g.summaryEs}
                        onChange={(e) => updateGrammar(g.uid, { summaryEs: e.target.value })}
                      />
                    </label>
                    <label className="manual-field">
                      <span>Estructura / Fórmula</span>
                      <input
                        type="text"
                        className="kotobako-selector-input"
                        placeholder="Raíz verbo + [たい]"
                        value={g.formulaText}
                        onChange={(e) => updateGrammar(g.uid, { formulaText: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="manual-grid-2">
                    <label className="manual-field">
                      <span>Explicación (ES) *</span>
                      <textarea
                        rows={2}
                        className="kotobako-selector-input manual-textarea"
                        placeholder="Se añade a la raíz ます del verbo para expresar ganas de hacer algo."
                        value={g.explanationEs}
                        onChange={(e) => updateGrammar(g.uid, { explanationEs: e.target.value })}
                      />
                    </label>
                    <label className="manual-field">
                      <span>Consejo (opcional)</span>
                      <textarea
                        rows={2}
                        className="kotobako-selector-input manual-textarea"
                        placeholder="Se conjuga igual que un adjetivo -い."
                        value={g.tipEs}
                        onChange={(e) => updateGrammar(g.uid, { tipEs: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="manual-grid-2">
                    <label className="manual-field">
                      <span>Ejemplo en japonés</span>
                      <div className="manual-inline-audio-row">
                        <input
                          type="text"
                          className="kotobako-selector-input"
                          lang="ja"
                          placeholder="{毎日|まいにち}りんごを{食|た}べたい。"
                          value={g.exampleJa}
                          onChange={(e) => updateGrammar(g.uid, { exampleJa: e.target.value })}
                        />
                        <button
                          type="button"
                          className="manual-mini-btn has-inline-audio-icon"
                          title="Escuchar ejemplo"
                          disabled={!g.exampleJa.trim()}
                          onClick={() =>
                            soundEngine.speakKana(
                              stripAnnotationToKanji(convertAnkiFurigana(g.exampleJa)),
                            )
                          }
                        >
                          <AudioSpeakerIcon className="audio-speaker-svg is-inline" />
                        </button>
                      </div>
                      {g.exampleJa.trim() ? (
                        <span className="manual-ruby-inline-preview" lang="ja">
                          {renderRubyPreview(g.exampleJa)}
                        </span>
                      ) : null}
                    </label>
                    <label className="manual-field">
                      <span>Traducción del ejemplo (ES)</span>
                      <input
                        type="text"
                        className="kotobako-selector-input"
                        placeholder="Quiero comer manzana todos los días."
                        value={g.exampleEs}
                        onChange={(e) => updateGrammar(g.uid, { exampleEs: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="manual-quiz-box">
                    <div className="manual-band-title">
                      <span>Práctica rápida (mini-quiz opcional)</span>
                      <span className="manual-status-hint">
                        Aparece dentro de 文 GRAMÁTICA
                      </span>
                    </div>
                    <div className="manual-grid-2">
                      <label className="manual-field">
                        <span>Antes del hueco (JA)</span>
                        <input
                          type="text"
                          className="kotobako-selector-input"
                          lang="ja"
                          placeholder="りんごを{食|た}べ"
                          value={g.quizBeforeJa}
                          onChange={(e) =>
                            updateGrammar(g.uid, { quizBeforeJa: e.target.value })
                          }
                        />
                      </label>
                      <label className="manual-field">
                        <span>Después del hueco (JA)</span>
                        <input
                          type="text"
                          className="kotobako-selector-input"
                          lang="ja"
                          placeholder="です。"
                          value={g.quizAfterJa}
                          onChange={(e) =>
                            updateGrammar(g.uid, { quizAfterJa: e.target.value })
                          }
                        />
                      </label>
                    </div>
                    <div className="manual-grammar-grid">
                      <label className="manual-field">
                        <span>Opciones (comas)</span>
                        <input
                          type="text"
                          className="kotobako-selector-input"
                          lang="ja"
                          placeholder="たい, て, ない"
                          value={g.quizOptionsText}
                          onChange={(e) =>
                            updateGrammar(g.uid, { quizOptionsText: e.target.value })
                          }
                        />
                      </label>
                      <label className="manual-field">
                        <span>Respuesta correcta</span>
                        <input
                          type="text"
                          className="kotobako-selector-input"
                          lang="ja"
                          placeholder="たい"
                          value={g.quizAnswer}
                          onChange={(e) =>
                            updateGrammar(g.uid, { quizAnswer: e.target.value })
                          }
                        />
                      </label>
                      <label className="manual-field">
                        <span>Explicación breve</span>
                        <input
                          type="text"
                          className="kotobako-selector-input"
                          placeholder="Indica deseo de comer."
                          value={g.quizExplanationEs}
                          onChange={(e) =>
                            updateGrammar(g.uid, { quizExplanationEs: e.target.value })
                          }
                        />
                      </label>
                    </div>
                  </div>
                </article>
              ))
            )}

            {grammarDrafts.length > 0 ? (
              <button
                type="button"
                className="manual-add-bottom-btn"
                onClick={addGrammar}
              >
                + Añadir otro punto de gramática
              </button>
            ) : null}

            <label className="manual-field manual-desc-field">
              <span>Descripción del mazo (opcional)</span>
              <input
                type="text"
                className="kotobako-selector-input"
                placeholder="Breve descripción de lo que practica este mazo"
                value={deckDescription}
                onChange={(e) => setDeckDescription(e.target.value)}
              />
            </label>
          </div>
        )}
      </div>

      {/* Pie fijo */}
      <footer className="manual-builder-footer">
        <div className="manual-summary-stats">
          <span>
            <strong>{validCardsCount}</strong> válidas
          </span>
          <span>· {sentencesCount} oraciones</span>
          <span>· {drawingsCount} dibujos</span>
          <span>· {audiosCount} audios</span>
          <span>· {validGrammarCount} gramática</span>
        </div>

        <div className="manual-footer-actions">
          <button
            type="button"
            className="kotobako-ink-btn is-mini"
            onClick={() => {
              soundEngine.playCancel();
              onCancel();
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="kotobako-ink-btn is-mini is-primary-ink"
            disabled={saving || validCardsCount === 0}
            onClick={() => void handleSave()}
          >
            {saving
              ? 'Guardando...'
              : isEditing
                ? `Guardar cambios (${validCardsCount}) →`
                : `Guardar mazo en ${activeProfileName} (${validCardsCount}) →`}
          </button>
        </div>
      </footer>

      {drawingDraft ? (
        <CardDrawingModal
          wordLabel={drawingDraft.kanji || drawingDraft.meaningEs || 'Tarjeta'}
          initialImageDataUrl={drawingDraft.customImageDataUrl || undefined}
          onSave={(dataUrl) => {
            updateCard(drawingDraft.uid, { customImageDataUrl: dataUrl });
            setDrawingCardUid(null);
          }}
          onClose={() => setDrawingCardUid(null)}
        />
      ) : null}
    </div>
  );
};
