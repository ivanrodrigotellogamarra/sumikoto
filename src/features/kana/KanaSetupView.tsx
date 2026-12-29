import React, { useEffect, useRef } from 'react';
import { soundEngine } from '../../core/audio';
import {
  ALL_KANA_CELLS,
  KANA_CATEGORIES,
  getCategoryIds,
  getRowIds,
  type KanaCategoryDef,
} from '../../data/kanaData';
import type { KanaScriptMode } from '../../types/app';
import { formatScriptLabel, getGroupTriState, type TriState } from './kanaUtils';

interface TriCheckboxProps {
  state: TriState;
  label: string;
  onToggle: () => void;
}

const TriCheckbox: React.FC<TriCheckboxProps> = ({ state, label, onToggle }) => {
  const ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = state === 'mixed';
    }
  }, [state]);

  return (
    <input
      ref={ref}
      type="checkbox"
      className="kana-tri-check"
      aria-label={label}
      checked={state === 'checked'}
      onChange={onToggle}
    />
  );
};

interface KanaCategoryBlockProps {
  category: KanaCategoryDef;
  script: KanaScriptMode;
  selectedSet: Set<string>;
  hideRomaji: boolean;
  isDigraph?: boolean;
  allowWide?: boolean;
  onToggleSingleId: (id: string) => void;
  onToggleGroupIds: (ids: string[]) => void;
}

const KanaCategoryBlock: React.FC<KanaCategoryBlockProps> = ({
  category: cat,
  script,
  selectedSet,
  hideRomaji,
  isDigraph = false,
  allowWide = false,
  onToggleSingleId,
  onToggleGroupIds,
}) => {
  const catIds = getCategoryIds(cat);
  const catState = getGroupTriState(catIds, selectedSet);
  return (
    <section className="kana-cat-block">
      <label className="kana-cat-head">
        <TriCheckbox
          state={catState}
          label={`Seleccionar todo ${cat.title}`}
          onToggle={() => onToggleGroupIds(catIds)}
        />
        <span className="kana-cat-title">{cat.title}</span>
        <span className="kana-cat-sub">{cat.subtitle}</span>
      </label>
      <div className="kana-rows-list">
        {cat.rows.map((row) => {
          const rowIds = getRowIds(row);
          const rowState = getGroupTriState(rowIds, selectedSet);
          const isWideRow = allowWide && Boolean(row.isWide);
          return (
            <div key={row.rowId} className="kana-row-line">
              <TriCheckbox
                state={rowState}
                label={`Seleccionar fila ${row.label}`}
                onToggle={() => onToggleGroupIds(rowIds)}
              />
              <div
                className={`kana-row-cells is-cols-${cat.columns} ${
                  isDigraph ? 'is-digraphs' : ''
                } ${isWideRow ? 'is-wide-row' : ''}`}
              >
                {row.cells.map((cell, ci) => {
                  if (!cell) {
                    return (
                      <span
                        key={`blank-${row.rowId}-${ci}`}
                        className="kana-tile-blank"
                        aria-hidden="true"
                      />
                    );
                  }
                  const active = selectedSet.has(cell.id);
                  const displayChar = script === 'katakana' ? cell.katakana : cell.hiragana;
                  return (
                    <button
                      key={cell.id}
                      type="button"
                      aria-pressed={active}
                      title={
                        hideRomaji ? displayChar : `${displayChar} (${cell.accepted.join(' / ')})`
                      }
                      className={`kana-tile ${isDigraph ? 'is-digraph' : ''} is-mode-${script} ${
                        active ? 'is-selected' : 'is-unselected'
                      } ${isWideRow ? 'is-wide' : ''}`}
                      onClick={() => onToggleSingleId(cell.id)}
                    >
                      <span className="kana-tile-char">{displayChar}</span>
                      {script === 'both' ? (
                        <span className="kana-tile-sub">{cell.katakana}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export interface KanaSetupViewProps {
  script: KanaScriptMode;
  selectedIds: string[];
  selectedSet: Set<string>;
  hideRomaji: boolean;
  onUpdateSelection: (nextScript: KanaScriptMode, nextIds: string[]) => void;
  onToggleSingleId: (id: string) => void;
  onToggleGroupIds: (ids: string[]) => void;
  onStartQuiz: () => void;
}

export const KanaSetupView: React.FC<KanaSetupViewProps> = ({
  script,
  selectedIds,
  selectedSet,
  hideRomaji,
  onUpdateSelection,
  onToggleSingleId,
  onToggleGroupIds,
  onStartQuiz,
}) => (
  <div className="kana-setup-wrap">
    <div className="kana-setup-toolbar">
      <div className="kana-script-group" role="radiogroup" aria-label="Quiero practicar">
        <span className="kana-toolbar-label">Quiero practicar:</span>
        {(['hiragana', 'katakana', 'both'] as KanaScriptMode[]).map((mode) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={script === mode}
            className={`kana-script-pill is-${mode} ${script === mode ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playConfirm();
              onUpdateSelection(mode, selectedIds);
            }}
          >
            {formatScriptLabel(mode)}
          </button>
        ))}
      </div>

      <div className="kana-quick-actions">
        <button
          type="button"
          className="kana-mini-ink-btn"
          onClick={() => {
            soundEngine.playHover();
            onUpdateSelection(
              script,
              ALL_KANA_CELLS.map((c) => c.id),
            );
          }}
        >
          Todo
        </button>
        <button
          type="button"
          className="kana-mini-ink-btn"
          onClick={() => {
            soundEngine.playHover();
            onUpdateSelection(script, []);
          }}
        >
          Ninguno
        </button>
      </div>
    </div>

    <div className="kana-matrix-grid">
      <div className="kana-matrix-col">
        {KANA_CATEGORIES.filter((c) => c.id === 'gojuon').map((cat) => (
          <KanaCategoryBlock
            key={cat.id}
            category={cat}
            script={script}
            selectedSet={selectedSet}
            hideRomaji={hideRomaji}
            allowWide
            onToggleSingleId={onToggleSingleId}
            onToggleGroupIds={onToggleGroupIds}
          />
        ))}
      </div>

      <div className="kana-matrix-col">
        {KANA_CATEGORIES.filter((c) => c.id === 'dakuon').map((cat) => (
          <KanaCategoryBlock
            key={cat.id}
            category={cat}
            script={script}
            selectedSet={selectedSet}
            hideRomaji={hideRomaji}
            onToggleSingleId={onToggleSingleId}
            onToggleGroupIds={onToggleGroupIds}
          />
        ))}
      </div>

      <div className="kana-matrix-col is-digraphs-col">
        {KANA_CATEGORIES.filter((c) => c.id === 'yoon' || c.id === 'dakuon_yoon').map((cat) => (
          <KanaCategoryBlock
            key={cat.id}
            category={cat}
            script={script}
            selectedSet={selectedSet}
            hideRomaji={hideRomaji}
            isDigraph
            onToggleSingleId={onToggleSingleId}
            onToggleGroupIds={onToggleGroupIds}
          />
        ))}
      </div>
    </div>

    <footer className="kana-setup-footer">
      <button
        type="button"
        className="kotobako-ink-btn is-primary-ink"
        disabled={selectedIds.length === 0}
        onClick={onStartQuiz}
      >
        Comenzar práctica →
      </button>
    </footer>
  </div>
);
