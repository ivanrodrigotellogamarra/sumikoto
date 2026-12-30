import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioSpeakerIcon } from '../../components/AudioIcon';
import { CardDrawingModal } from '../../components/CardDrawingModal';
import { soundEngine } from '../../core/audio';
import type { CustomDeck } from '../../types/app';
import { ManualCardEditorItem } from './ManualCardEditorItem';
import { ManualGrammarEditorList } from './ManualGrammarEditorList';
import {
  MAX_AUDIO_BYTES,
  SUGGESTED_CATEGORIES,
  buildFinalizedCustomDeck,
  cardToDraft,
  emptyCardDraft,
  emptyGrammarDraft,
  grammarPointToDraft,
  isCardDraftValid,
  isGrammarDraftValid,
  makeUid,
  readAudioFileToDataUrl,
  resizeImageFileToDataUrl,
  type ManualCardDraft,
  type ManualGrammarDraft,
} from './manualBuilderUtils';

export interface DeckManualBuilderProps {
  activeProfileName: string;
  initialDeck?: CustomDeck | null;
  onSaveDeck: (deck: CustomDeck) => Promise<void>;
  onCancel: () => void;
  onDrawingOpenChange?: (open: boolean) => void;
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

  const [expandedCardUid, setExpandedCardUid] = useState<string | null>(
    () => cardDrafts[0]?.uid ?? null,
  );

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

  const validCardsCount = useMemo(() => cardDrafts.filter(isCardDraftValid).length, [cardDrafts]);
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
      cardDrafts.filter((c) => Boolean(c.customAudioDataUrl || c.customSentenceAudioDataUrl))
        .length,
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
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg(
        'Este dispositivo no permite grabar audio directo. Usa «Subir» o la voz TTS automática.',
      );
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
    if (validCardsCount === 0) {
      setErrorMsg(
        'Añade al menos 1 tarjeta válida (palabra o frase en japonés + significado en español).',
      );
      soundEngine.playWrong(false);
      setSubTab('cards');
      return;
    }

    const deck = buildFinalizedCustomDeck({
      initialDeck,
      deckName,
      deckDescription,
      cardDrafts,
      grammarDrafts,
    });

    setSaving(true);
    try {
      await onSaveDeck(deck);
    } finally {
      setSaving(false);
    }
  };

  const drawingDraft = drawingCardUid
    ? (cardDrafts.find((c) => c.uid === drawingCardUid) ?? null)
    : null;

  return (
    <div className="manual-builder-shell">
      <datalist id="sumikoto-manual-categories">
        {SUGGESTED_CATEGORIES.map((cat) => (
          <option key={cat} value={cat} />
        ))}
      </datalist>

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

      {errorMsg ? (
        <div className="import-banner is-error manual-builder-err">{errorMsg}</div>
      ) : null}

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

            {cardDrafts.map((draft, idx) => (
              <ManualCardEditorItem
                key={draft.uid}
                draft={draft}
                idx={idx}
                totalCards={cardDrafts.length}
                isExpanded={expandedCardUid === draft.uid}
                recordingTarget={recordingTarget}
                sentenceInputRef={(el) => {
                  sentenceInputRefs.current[draft.uid] = el;
                }}
                imageInputRef={(el) => {
                  imageInputRefs.current[draft.uid] = el;
                }}
                audioInputRef={(el) => {
                  audioInputRefs.current[draft.uid] = el;
                }}
                sentenceAudioInputRef={(el) => {
                  sentenceAudioInputRefs.current[draft.uid] = el;
                }}
                onFocusSentenceInput={() => sentenceInputRefs.current[draft.uid]?.focus()}
                onClickImageInput={() => imageInputRefs.current[draft.uid]?.click()}
                onClickAudioInput={() => audioInputRefs.current[draft.uid]?.click()}
                onClickSentenceAudioInput={() => sentenceAudioInputRefs.current[draft.uid]?.click()}
                onToggleExpand={() => {
                  soundEngine.playHover();
                  setExpandedCardUid(expandedCardUid === draft.uid ? null : draft.uid);
                }}
                onMove={(dir) => moveCard(draft.uid, dir)}
                onDuplicate={() => duplicateCard(draft.uid)}
                onRemove={() => removeCard(draft.uid)}
                onUpdate={(patch) => updateCard(draft.uid, patch)}
                onInsertFurigana={() => insertFuriganaSnippet(draft.uid)}
                onOpenDrawing={() => {
                  soundEngine.playHover();
                  setDrawingCardUid(draft.uid);
                }}
                onImageFile={(f) => void handleImageFile(draft.uid, f)}
                onAudioFile={(f, field) => void handleAudioFile(draft.uid, f, field)}
                onToggleRecordAudio={(field) => void toggleRecordAudio(draft.uid, field)}
              />
            ))}

            <button type="button" className="manual-add-bottom-btn" onClick={addCard}>
              + Añadir otra tarjeta
            </button>
          </div>
        ) : (
          <ManualGrammarEditorList
            grammarDrafts={grammarDrafts}
            deckDescription={deckDescription}
            onAddGrammar={addGrammar}
            onUpdateGrammar={updateGrammar}
            onRemoveGrammar={removeGrammar}
            onChangeDeckDescription={setDeckDescription}
          />
        )}
      </div>

      <footer className="manual-builder-footer">
        <div className="manual-summary-stats">
          <span>
            <strong>{validCardsCount}</strong> {validCardsCount === 1 ? 'válida' : 'válidas'}
          </span>
          <span>
            · {sentencesCount} {sentencesCount === 1 ? 'oración' : 'oraciones'}
          </span>
          <span>
            · {drawingsCount} {drawingsCount === 1 ? 'dibujo' : 'dibujos'}
          </span>
          <span>
            · {audiosCount} {audiosCount === 1 ? 'audio' : 'audios'}
          </span>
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
