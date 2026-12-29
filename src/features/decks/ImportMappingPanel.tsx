import React from 'react';
import { SumiSelect } from '../../components/SumiSelect';
import type { ColumnMapping } from '../../core/deckImporter';
import type { ApkgModelData, PracticeCard } from '../../types/app';
import { IMPORT_FIELD_META } from './manualBuilderUtils';

export interface ImportMappingPanelProps {
  deckName: string;
  fileName: string;
  activeProfileName: string;
  apkgModels: ApkgModelData[];
  selectedModelIdx: number;
  activeModel: ApkgModelData | null;
  jsonCards: PracticeCard[] | null;
  firstRowHeader: boolean;
  headers: string[];
  mapping: ColumnMapping;
  previewCards: PracticeCard[];
  previewWithSentences: number;
  onDeckNameChange: (name: string) => void;
  onResetStaging: () => void;
  onSelectModelIdx: (idx: number) => void;
  onToggleFirstRowHeader: (checked: boolean) => void;
  onChangeMapping: (next: ColumnMapping) => void;
  onCommitDeck: () => void;
}

export const ImportMappingPanel: React.FC<ImportMappingPanelProps> = ({
  deckName,
  fileName,
  activeProfileName,
  apkgModels,
  selectedModelIdx,
  activeModel,
  jsonCards,
  firstRowHeader,
  headers,
  mapping,
  previewCards,
  previewWithSentences,
  onDeckNameChange,
  onResetStaging,
  onSelectModelIdx,
  onToggleFirstRowHeader,
  onChangeMapping,
  onCommitDeck,
}) => (
  <div className="import-mapper-panel">
    <div className="import-top-row">
      <label className="import-name-field">
        <span>Nombre del mazo</span>
        <input
          type="text"
          className="kotobako-selector-input"
          value={deckName}
          onChange={(e) => onDeckNameChange(e.target.value)}
        />
      </label>

      <span className="import-file-pill">{fileName}</span>

      <button type="button" className="kotobako-ink-btn is-mini" onClick={onResetStaging}>
        Cambiar archivo
      </button>
    </div>

    {apkgModels.length > 1 ? (
      <div className="import-model-row">
        <span>Tipo de nota Anki:</span>
        <SumiSelect
          className="kotobako-selector-select"
          ariaLabel="Tipo de nota Anki"
          value={String(selectedModelIdx)}
          options={apkgModels.map((m, idx) => ({
            value: String(idx),
            label: m.name,
            badge: `${m.rows.length} notas`,
          }))}
          onChange={(val) => onSelectModelIdx(Number(val))}
        />
      </div>
    ) : null}

    {jsonCards === null ? (
      <div className="import-mapping-section">
        <div className="import-mapping-head">
          <strong>Asignar columnas</strong>
          {!activeModel ? (
            <label className="import-header-toggle">
              <input
                type="checkbox"
                checked={firstRowHeader}
                onChange={(e) => onToggleFirstRowHeader(e.target.checked)}
              />
              <span>Primera fila es encabezado</span>
            </label>
          ) : null}
        </div>

        <div className="import-mapping-grid">
          {IMPORT_FIELD_META.map((fm) => (
            <div key={fm.key} className="import-map-item">
              <span>
                {fm.label}
                {fm.required ? ' *' : ''}
              </span>
              <SumiSelect
                className="kotobako-selector-select is-compact-sel"
                ariaLabel={fm.label}
                value={String(mapping[fm.key])}
                options={[
                  { value: '-1', label: '— No usar —' },
                  ...headers.map((h, idx) => ({
                    value: String(idx),
                    label: h || `Columna ${idx + 1}`,
                  })),
                ]}
                onChange={(val) =>
                  onChangeMapping({
                    ...mapping,
                    [fm.key]: Number(val),
                  })
                }
              />
            </div>
          ))}
        </div>
      </div>
    ) : null}

    <div className="import-preview-wrap">
      <div className="import-preview-head">
        <strong>
          Vista previa ({Math.min(5, previewCards.length)} de {previewCards.length} tarjetas
          válidas)
        </strong>
        <span>{previewWithSentences} con oración completa</span>
      </div>
      <div className="import-preview-table-scroll">
        <table className="import-preview-table">
          <thead>
            <tr>
              <th>Kanji</th>
              <th>Kana</th>
              <th>Significado</th>
              <th>Oración ES / JA</th>
            </tr>
          </thead>
          <tbody>
            {previewCards.slice(0, 5).map((c) => (
              <tr key={c.id}>
                <td lang="ja">{c.kanji}</td>
                <td lang="ja">{c.kana}</td>
                <td>{c.meaningEs}</td>
                <td>
                  {c.fullSentenceEs || c.contextEs || '—'}
                  {c.fullSentenceJa ? (
                    <span className="import-prev-ja" lang="ja">
                      {' · '}
                      {c.fullSentenceJa.replace(/\{([^|{}]+)\|[^|{}]+\}/g, '$1')}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>

    <footer className="import-footer">
      <button type="button" className="kotobako-ink-btn" onClick={onResetStaging}>
        Cancelar
      </button>
      <button
        type="button"
        className="kotobako-ink-btn is-primary-ink"
        disabled={previewCards.length === 0}
        onClick={onCommitDeck}
      >
        Guardar mazo en {activeProfileName} ({previewCards.length}) →
      </button>
    </footer>
  </div>
);
