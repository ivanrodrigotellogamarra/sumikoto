import React from 'react';
import { AudioSpeakerIcon } from '../../components/AudioIcon';
import { SumiCombobox } from '../../components/SumiCombobox';
import { soundEngine } from '../../core/audio';
import { convertAnkiFurigana } from '../../core/deckImporter';
import { extractKanjiChars } from '../../core/handwritingRecognizer';
import { renderFuriganaNodes } from '../../shared/japaneseMarkup';
import { stripAnnotationToKanji } from '../../shared/japaneseText';
import { SUGGESTED_CATEGORIES, type ManualCardDraft } from './manualBuilderUtils';

function renderRubyPreview(annotated: string): React.ReactNode[] {
  return renderFuriganaNodes(convertAnkiFurigana(annotated), {
    rubyClassName: 'manual-ruby-tok',
  });
}

export interface ManualCardEditorItemProps {
  draft: ManualCardDraft;
  idx: number;
  totalCards: number;
  isExpanded: boolean;
  recordingTarget: { uid: string; field: 'word' | 'sentence' } | null;
  sentenceInputRef: (el: HTMLInputElement | null) => void;
  imageInputRef: (el: HTMLInputElement | null) => void;
  audioInputRef: (el: HTMLInputElement | null) => void;
  sentenceAudioInputRef: (el: HTMLInputElement | null) => void;
  onFocusSentenceInput: () => void;
  onClickImageInput: () => void;
  onClickAudioInput: () => void;
  onClickSentenceAudioInput: () => void;
  onToggleExpand: () => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onUpdate: (patch: Partial<ManualCardDraft>) => void;
  onInsertFurigana: () => void;
  onOpenDrawing: () => void;
  onImageFile: (file: File | undefined) => void;
  onAudioFile: (file: File | undefined, field: 'word' | 'sentence') => void;
  onToggleRecordAudio: (field: 'word' | 'sentence') => void;
}

export const ManualCardEditorItem: React.FC<ManualCardEditorItemProps> = ({
  draft,
  idx,
  totalCards,
  isExpanded,
  recordingTarget,
  sentenceInputRef,
  imageInputRef,
  audioInputRef,
  sentenceAudioInputRef,
  onClickImageInput,
  onClickAudioInput,
  onClickSentenceAudioInput,
  onToggleExpand,
  onMove,
  onDuplicate,
  onRemove,
  onUpdate,
  onInsertFurigana,
  onOpenDrawing,
  onImageFile,
  onAudioFile,
  onToggleRecordAudio,
}) => {
  const kanjiChars = extractKanjiChars(draft.kanji);
  const hasKanji = kanjiChars.length > 0;
  const hasFurigana = Boolean(draft.kana.trim() || draft.kanji.includes('{'));
  const hasSentence = Boolean(draft.sentenceJa.trim() && draft.sentenceEs.trim());
  const hasGrammarNote = Boolean(draft.grammarNoteEs.trim());
  const hasDrawing = Boolean(draft.customImageDataUrl);
  const hasAudio = Boolean(draft.customAudioDataUrl);
  const hasSentenceAudio = Boolean(draft.customSentenceAudioDataUrl);
  const isRecording = recordingTarget?.uid === draft.uid && recordingTarget.field === 'word';
  const isRecordingSentence =
    recordingTarget?.uid === draft.uid && recordingTarget.field === 'sentence';
  const speakTarget = draft.kana.trim() || stripAnnotationToKanji(draft.kanji.trim()) || '';
  const sentenceSpeakTarget = draft.sentenceJa.trim()
    ? stripAnnotationToKanji(convertAnkiFurigana(draft.sentenceJa.trim()))
    : '';

  return (
    <article className={`manual-card-item ${isExpanded ? 'is-expanded' : ''}`}>
      <div className="manual-card-summary">
        <button
          type="button"
          className="manual-card-toggle"
          aria-expanded={isExpanded}
          onClick={onToggleExpand}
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
            <strong lang="ja">{draft.kanji || draft.kana || 'Nueva tarjeta'}</strong>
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
            onClick={() => onMove(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="manual-icon-btn"
            title="Bajar"
            disabled={idx === totalCards - 1}
            onClick={() => onMove(1)}
          >
            ↓
          </button>
          <button type="button" className="manual-icon-btn" title="Duplicar" onClick={onDuplicate}>
            ⧉
          </button>
          <button
            type="button"
            className="manual-icon-btn is-danger"
            title="Eliminar tarjeta"
            onClick={onRemove}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 6h18" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          </button>
        </div>
      </div>

      {isExpanded ? (
        <div className="manual-card-fields">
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
                  onChange={(e) => onUpdate({ kanji: e.target.value })}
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
                  onChange={(e) => onUpdate({ kana: e.target.value })}
                />
              </label>
              <label className="manual-field">
                <span>Significado (ES) *</span>
                <input
                  type="text"
                  className="kotobako-selector-input"
                  placeholder="Comer"
                  value={draft.meaningEs}
                  onChange={(e) => onUpdate({ meaningEs: e.target.value })}
                />
              </label>
              <label className="manual-field">
                <span>Categoría</span>
                <SumiCombobox
                  value={draft.category}
                  options={SUGGESTED_CATEGORIES}
                  placeholder="Verbos"
                  ariaLabel="Categoría"
                  inputClassName="kotobako-selector-input"
                  onChange={(val) => onUpdate({ category: val })}
                />
              </label>
            </div>
          </section>

          <section className="manual-row-band">
            <div className="manual-band-title">
              <span>Oración de ejemplo</span>
              <div className="manual-band-tools">
                <span className="manual-status-hint">
                  {hasSentence
                    ? 'Compatible con Frase y Oración completa'
                    : 'Opcional · usa {漢字|かな} para furigana'}
                </span>
                <button type="button" className="manual-mini-btn" onClick={onInsertFurigana}>
                  +{'{漢|か}'}
                </button>
              </div>
            </div>
            <div className="manual-grid-2">
              <label className="manual-field">
                <span>Oración en japonés</span>
                <input
                  ref={sentenceInputRef}
                  type="text"
                  className="kotobako-selector-input"
                  lang="ja"
                  placeholder="{毎日|まいにち}りんごを{食|た}べる。"
                  value={draft.sentenceJa}
                  onChange={(e) => onUpdate({ sentenceJa: e.target.value })}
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
                  onChange={(e) => onUpdate({ sentenceEs: e.target.value })}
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
                    soundEngine.playWordAudio(sentenceSpeakTarget, draft.customSentenceAudioDataUrl)
                  }
                >
                  <AudioSpeakerIcon className="audio-speaker-svg is-inline" /> Probar
                </button>
                <button
                  type="button"
                  className={`manual-mini-btn ${isRecordingSentence ? 'is-recording' : ''}`}
                  onClick={() => onToggleRecordAudio('sentence')}
                >
                  {isRecordingSentence ? '⏹ Parar' : '🎙 Grabar'}
                </button>
                <input
                  ref={sentenceAudioInputRef}
                  type="file"
                  accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    onAudioFile(f, 'sentence');
                  }}
                />
                <button
                  type="button"
                  className="manual-mini-btn"
                  onClick={onClickSentenceAudioInput}
                >
                  📁 Subir
                </button>
                {hasSentenceAudio ? (
                  <button
                    type="button"
                    className="manual-mini-btn is-danger"
                    title="Quitar audio de la oración"
                    onClick={() =>
                      onUpdate({ customSentenceAudioDataUrl: '', customSentenceAudioName: '' })
                    }
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </div>
          </section>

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
                <span className="manual-status-hint">Sin kanji detectado en la palabra</span>
              )}
            </div>
            <label className="manual-field">
              <span>Nota de gramática o uso (opcional)</span>
              <input
                type="text"
                className="kotobako-selector-input"
                placeholder="Ej.: Partícula を · objeto directo · verbo ichidan"
                value={draft.grammarNoteEs}
                onChange={(e) => onUpdate({ grammarNoteEs: e.target.value })}
              />
            </label>
          </section>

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
                    <img src={draft.customImageDataUrl} alt="Dibujo de tarjeta" draggable={false} />
                  ) : (
                    <span lang="ja">画</span>
                  )}
                </div>
                <div className="manual-media-btns">
                  <button
                    type="button"
                    className="manual-mini-btn is-accent-outline"
                    onClick={onOpenDrawing}
                  >
                    ✎ Dibujar
                  </button>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,.svg"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      onImageFile(f);
                    }}
                  />
                  <button type="button" className="manual-mini-btn" onClick={onClickImageInput}>
                    🖼 Imagen
                  </button>
                  {hasDrawing ? (
                    <button
                      type="button"
                      className="manual-mini-btn is-danger"
                      title="Quitar dibujo"
                      onClick={() => onUpdate({ customImageDataUrl: '' })}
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
                  {hasAudio ? draft.customAudioName || 'Audio propio' : 'Voz auto TTS'}
                </span>
              </div>
              <div className="manual-media-controls is-audio-controls">
                <button
                  type="button"
                  className="manual-mini-btn is-accent-outline"
                  disabled={!hasAudio && !speakTarget}
                  onClick={() => soundEngine.playWordAudio(speakTarget, draft.customAudioDataUrl)}
                >
                  <AudioSpeakerIcon className="audio-speaker-svg is-inline" /> Probar
                </button>
                <button
                  type="button"
                  className={`manual-mini-btn ${isRecording ? 'is-recording' : ''}`}
                  onClick={() => onToggleRecordAudio('word')}
                >
                  {isRecording ? '⏹ Parar' : '🎙 Grabar'}
                </button>
                <input
                  ref={audioInputRef}
                  type="file"
                  accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    onAudioFile(f, 'word');
                  }}
                />
                <button type="button" className="manual-mini-btn" onClick={onClickAudioInput}>
                  📁 Subir
                </button>
                {hasAudio ? (
                  <button
                    type="button"
                    className="manual-mini-btn is-danger"
                    title="Quitar audio propio"
                    onClick={() => onUpdate({ customAudioDataUrl: '', customAudioName: '' })}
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
};
