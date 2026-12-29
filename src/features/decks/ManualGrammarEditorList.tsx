import React from 'react';
import { AudioSpeakerIcon } from '../../components/AudioIcon';
import { SumiSelect } from '../../components/SumiSelect';
import { soundEngine } from '../../core/audio';
import { convertAnkiFurigana } from '../../core/deckImporter';
import { GRAMMAR_CATEGORIES } from '../../data/grammarGuide';
import { renderFuriganaNodes } from '../../shared/japaneseMarkup';
import { stripAnnotationToKanji } from '../../shared/japaneseText';
import type { GrammarCategoryId } from '../../types/app';
import type { ManualGrammarDraft } from './manualBuilderUtils';

function renderRubyPreview(annotated: string): React.ReactNode[] {
  return renderFuriganaNodes(convertAnkiFurigana(annotated), {
    rubyClassName: 'manual-ruby-tok',
  });
}

export interface ManualGrammarEditorListProps {
  grammarDrafts: ManualGrammarDraft[];
  deckDescription: string;
  onAddGrammar: () => void;
  onUpdateGrammar: (uid: string, patch: Partial<ManualGrammarDraft>) => void;
  onRemoveGrammar: (uid: string) => void;
  onChangeDeckDescription: (val: string) => void;
}

export const ManualGrammarEditorList: React.FC<ManualGrammarEditorListProps> = ({
  grammarDrafts,
  deckDescription,
  onAddGrammar,
  onUpdateGrammar,
  onRemoveGrammar,
  onChangeDeckDescription,
}) => (
  <div className="manual-grammar-list">
    <p className="manual-grammar-intro">
      Los puntos que añadas aquí aparecerán automáticamente dentro de <strong>文 GRAMÁTICA</strong>{' '}
      cuando selecciones este mazo. Usa <code>[texto]</code> en la estructura para resaltarlo en
      bermellón y <code>{'{漢字|かな}'}</code> en el ejemplo para furigana.
    </p>

    {grammarDrafts.length === 0 ? (
      <div className="manual-grammar-empty">
        <span lang="ja">文</span>
        <p>Aún no añadiste puntos de gramática propios para este mazo.</p>
        <button
          type="button"
          className="kotobako-ink-btn is-mini is-primary-ink"
          onClick={onAddGrammar}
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
              onClick={() => onRemoveGrammar(g.uid)}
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

          <div className="manual-grammar-grid">
            <label className="manual-field">
              <span>Partícula / Insignia *</span>
              <input
                type="text"
                className="kotobako-selector-input"
                lang="ja"
                placeholder="〜たい"
                value={g.badge}
                onChange={(e) => onUpdateGrammar(g.uid, { badge: e.target.value })}
              />
            </label>
            <label className="manual-field">
              <span>Título *</span>
              <input
                type="text"
                className="kotobako-selector-input"
                placeholder="Querer hacer (〜たい)"
                value={g.title}
                onChange={(e) => onUpdateGrammar(g.uid, { title: e.target.value })}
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
                  onUpdateGrammar(g.uid, {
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
                onChange={(e) => onUpdateGrammar(g.uid, { summaryEs: e.target.value })}
              />
            </label>
            <label className="manual-field">
              <span>Estructura / Fórmula</span>
              <input
                type="text"
                className="kotobako-selector-input"
                placeholder="Raíz verbo + [たい]"
                value={g.formulaText}
                onChange={(e) => onUpdateGrammar(g.uid, { formulaText: e.target.value })}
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
                onChange={(e) => onUpdateGrammar(g.uid, { explanationEs: e.target.value })}
              />
            </label>
            <label className="manual-field">
              <span>Consejo (opcional)</span>
              <textarea
                rows={2}
                className="kotobako-selector-input manual-textarea"
                placeholder="Se conjuga igual que un adjetivo -い."
                value={g.tipEs}
                onChange={(e) => onUpdateGrammar(g.uid, { tipEs: e.target.value })}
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
                  onChange={(e) => onUpdateGrammar(g.uid, { exampleJa: e.target.value })}
                />
                <button
                  type="button"
                  className="manual-mini-btn has-inline-audio-icon"
                  title="Escuchar ejemplo"
                  disabled={!g.exampleJa.trim()}
                  onClick={() =>
                    soundEngine.speakKana(stripAnnotationToKanji(convertAnkiFurigana(g.exampleJa)))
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
                onChange={(e) => onUpdateGrammar(g.uid, { exampleEs: e.target.value })}
              />
            </label>
          </div>

          <div className="manual-quiz-box">
            <div className="manual-band-title">
              <span>Práctica rápida (mini-quiz opcional)</span>
              <span className="manual-status-hint">Aparece dentro de 文 GRAMÁTICA</span>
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
                  onChange={(e) => onUpdateGrammar(g.uid, { quizBeforeJa: e.target.value })}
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
                  onChange={(e) => onUpdateGrammar(g.uid, { quizAfterJa: e.target.value })}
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
                  onChange={(e) => onUpdateGrammar(g.uid, { quizOptionsText: e.target.value })}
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
                  onChange={(e) => onUpdateGrammar(g.uid, { quizAnswer: e.target.value })}
                />
              </label>
              <label className="manual-field">
                <span>Explicación breve</span>
                <input
                  type="text"
                  className="kotobako-selector-input"
                  placeholder="Indica deseo de comer."
                  value={g.quizExplanationEs}
                  onChange={(e) => onUpdateGrammar(g.uid, { quizExplanationEs: e.target.value })}
                />
              </label>
            </div>
          </div>
        </article>
      ))
    )}

    {grammarDrafts.length > 0 ? (
      <button type="button" className="manual-add-bottom-btn" onClick={onAddGrammar}>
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
        onChange={(e) => onChangeDeckDescription(e.target.value)}
      />
    </label>
  </div>
);
