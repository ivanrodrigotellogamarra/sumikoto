import React from 'react';
import { SumiSelect } from '../../components/SumiSelect';
import { soundEngine } from '../../core/audio';
import { extractKanjiChars } from '../../core/handwritingRecognizer';
import type {
  CustomDeck,
  KanjiOrderMode,
  KanjiPracticeSettings,
  PracticeCard,
} from '../../types/app';
import type { KanjiBlockGroup, KanjiScope } from './kanjiUtils';

export interface KanjiSetupViewProps {
  activeDeckId: string;
  customDecks: CustomDeck[];
  deckKanjiCounts: Map<string, number>;
  sourceKanjiCards: PracticeCard[];
  filteredCards: PracticeCard[];
  groupedBlocks: KanjiBlockGroup[];
  selectedIds: string[];
  selectedSet: Set<string>;
  masteredSet: Set<string>;
  nextIncompleteBlock: KanjiBlockGroup | null;
  targetStartCards: PracticeCard[];
  targetStartKanjiCount: number;
  settings: KanjiPracticeSettings;
  searchQuery: string;
  rangeFrom: string;
  rangeTo: string;
  scope: KanjiScope;
  onChangeDeckId: (deckId: string) => void;
  onSetScope: (scope: KanjiScope) => void;
  onSetSearchQuery: (q: string) => void;
  onSetRangeFrom: (val: string) => void;
  onSetRangeTo: (val: string) => void;
  onUpdateSettings: (patch: Partial<KanjiPracticeSettings>) => void;
  onUpdateSelection: (nextIds: string[]) => void;
  onToggleCard: (id: string) => void;
  onToggleBlock: (cards: PracticeCard[]) => void;
  onSelectNextBlock: () => void;
  onStartSession: (cards: PracticeCard[]) => void;
}

export const KanjiSetupView: React.FC<KanjiSetupViewProps> = ({
  activeDeckId,
  customDecks,
  deckKanjiCounts,
  sourceKanjiCards,
  filteredCards,
  groupedBlocks,
  selectedIds,
  selectedSet,
  masteredSet,
  nextIncompleteBlock,
  targetStartCards,
  targetStartKanjiCount,
  settings,
  searchQuery,
  rangeFrom,
  rangeTo,
  scope,
  onChangeDeckId,
  onSetScope,
  onSetSearchQuery,
  onSetRangeFrom,
  onSetRangeTo,
  onUpdateSettings,
  onUpdateSelection,
  onToggleCard,
  onToggleBlock,
  onSelectNextBlock,
  onStartSession,
}) => (
  <section className="kotobako-selector" aria-label="Selector de palabras con kanji">
    <div className="selector-deck-mode-bar">
      <div className="selector-deck-picker">
        <span className="selector-bar-label">Mazo</span>
        <SumiSelect
          className="kotobako-selector-select is-deck-select"
          value={activeDeckId}
          ariaLabel="Seleccionar mazo de estudio"
          options={[
            {
              value: 'builtin',
              label: 'Mazo integrado',
              badge: `${deckKanjiCounts.get('builtin') ?? 0} kanji`,
            },
            ...customDecks.map((d) => ({
              value: d.id,
              label: d.name,
              badge: `${deckKanjiCounts.get(d.id) ?? 0} kanji`,
            })),
          ]}
          onChange={(val) => {
            onSetScope('all');
            onChangeDeckId(val);
          }}
        />
      </div>

      <div className="selector-mode-pills" role="group" aria-label="Orden de práctica">
        {(
          [
            ['sequential', 'En orden'],
            ['shuffle', 'Aleatorio'],
          ] as [KanjiOrderMode, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`mode-pill-btn ${settings.orderMode === id ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playHover();
              onUpdateSettings({ orderMode: id });
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="selector-mode-pills" role="group" aria-label="Mostrar lectura">
        <button
          type="button"
          className={`mode-pill-btn ${settings.showKanaReading ? 'is-active' : ''}`}
          onClick={() => {
            soundEngine.playHover();
            onUpdateSettings({ showKanaReading: true });
          }}
        >
          Con kana
        </button>
        <button
          type="button"
          className={`mode-pill-btn ${!settings.showKanaReading ? 'is-active' : ''}`}
          onClick={() => {
            soundEngine.playHover();
            onUpdateSettings({ showKanaReading: false });
          }}
        >
          Solo significado
        </button>
      </div>
    </div>

    {sourceKanjiCards.length === 0 ? (
      <div className="kotobako-selector-empty">
        <p>Este mazo no contiene palabras con kanji. Elige otro mazo o importa uno con kanji.</p>
      </div>
    ) : (
      <>
        <div className="kotobako-selector-toolbar">
          <div className="kotobako-selector-filters">
            <div className="kotobako-search-wrap">
              <input
                type="text"
                className="kotobako-selector-input is-search"
                value={searchQuery}
                onChange={(e) => onSetSearchQuery(e.target.value)}
                placeholder="Buscar kanji, lectura, significado o rango (ej. 1-50)..."
                aria-label="Buscar palabras con kanji"
              />
            </div>

            <div className="kotobako-range-group">
              <label className="kotobako-range-field">
                <span>Del #</span>
                <input
                  type="number"
                  min={1}
                  className="kotobako-selector-input is-num"
                  value={rangeFrom}
                  onChange={(e) => onSetRangeFrom(e.target.value)}
                  placeholder="1"
                />
              </label>
              <label className="kotobako-range-field">
                <span>al #</span>
                <input
                  type="number"
                  min={1}
                  className="kotobako-selector-input is-num"
                  value={rangeTo}
                  onChange={(e) => onSetRangeTo(e.target.value)}
                  placeholder={String(sourceKanjiCards[sourceKanjiCards.length - 1]?.rank ?? 456)}
                />
              </label>
            </div>

            <SumiSelect
              className="kotobako-selector-select"
              value={scope}
              ariaLabel="Filtrar palabras con kanji"
              options={[
                { value: 'all', label: 'Todas', badge: String(sourceKanjiCards.length) },
                { value: 'unlearned', label: 'Sin trazar' },
                { value: 'learned', label: 'Trazadas' },
                {
                  value: 'selected',
                  label: 'Solo seleccionadas',
                  badge: String(selectedIds.length),
                },
              ]}
              onChange={(val) => onSetScope(val as KanjiScope)}
            />
          </div>

          <div className="kotobako-selector-bulk">
            <div className="kotobako-bulk-btns">
              <button
                type="button"
                className="kotobako-ink-btn is-mini"
                disabled={!nextIncompleteBlock}
                onClick={onSelectNextBlock}
              >
                +1 bloque (5)
              </button>
              <button
                type="button"
                className="kotobako-ink-btn is-mini"
                disabled={filteredCards.length === 0}
                onClick={() => {
                  soundEngine.playConfirm();
                  const next = new Set(selectedIds);
                  for (const c of filteredCards) next.add(c.id);
                  onUpdateSelection(Array.from(next));
                }}
              >
                ✓ Seleccionar visibles ({filteredCards.length})
              </button>
              <button
                type="button"
                className="kotobako-ink-btn is-mini"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  soundEngine.playCancel();
                  const visibleSet = new Set(filteredCards.map((c) => c.id));
                  onUpdateSelection(selectedIds.filter((id) => !visibleSet.has(id)));
                }}
              >
                Quitar visibles
              </button>
              <button
                type="button"
                className="kotobako-ink-btn is-mini"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  soundEngine.playCancel();
                  onUpdateSelection([]);
                }}
              >
                Limpiar
              </button>
            </div>

            <span className="kotobako-selector-count">
              Mostrando {filteredCards.length} · Seleccionadas:{' '}
              <strong>{selectedIds.length}</strong> / {sourceKanjiCards.length}
            </span>
          </div>
        </div>

        <div className="kotobako-word-grid-scroll">
          {filteredCards.length === 0 ? (
            <div className="kotobako-selector-empty">
              <p>No hay palabras con kanji que coincidan con tu búsqueda.</p>
            </div>
          ) : (
            <div
              className="selector-blocks-list"
              role="list"
              aria-label="Bloques de 5 palabras con kanji"
            >
              {groupedBlocks.map((group) => {
                const selectedInBlock = group.cards.reduce(
                  (acc, c) => acc + (selectedSet.has(c.id) ? 1 : 0),
                  0,
                );
                const allSelected = selectedInBlock === group.cards.length;
                const isPartial = selectedInBlock > 0 && !allSelected;
                const rangeLabel =
                  group.rangeStart === group.rangeEnd
                    ? `#${group.rangeStart}`
                    : `#${group.rangeStart}–#${group.rangeEnd}`;
                return (
                  <div
                    key={group.blockIndex}
                    role="listitem"
                    className={`selector-block-group ${allSelected ? 'is-full' : isPartial ? 'is-partial' : ''}`}
                  >
                    <button
                      type="button"
                      className="selector-block-header"
                      aria-pressed={allSelected}
                      onClick={() => onToggleBlock(group.cards)}
                    >
                      <span className="selector-block-check" aria-hidden="true">
                        {allSelected ? '✓' : isPartial ? '−' : ''}
                      </span>
                      <strong className="selector-block-title">Bloque {group.blockNumber}</strong>
                      <span className="selector-block-range">{rangeLabel}</span>
                      <span className="selector-block-count">
                        {selectedInBlock}/{group.cards.length}
                      </span>
                    </button>

                    <div className="selector-block-cards">
                      {group.cards.map((w) => {
                        const isSelected = selectedSet.has(w.id);
                        const isDone = masteredSet.has(w.id);
                        const kCount = extractKanjiChars(w.kanji).length;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            aria-pressed={isSelected}
                            title={`#${w.rank} ${w.kanji} (${w.kana}) — ${w.meaningEs} · ${kCount} kanji`}
                            className={`kotobako-word-tile is-block-tile ${isSelected ? 'is-selected' : ''} ${isDone ? 'is-learned' : ''}`}
                            onClick={() => onToggleCard(w.id)}
                          >
                            <span className="kotobako-word-check" aria-hidden="true">
                              {isSelected ? '✓' : ''}
                            </span>
                            <div className="kotobako-word-tile-body">
                              <div className="kotobako-word-tile-top">
                                <span className="kotobako-word-rank">#{w.rank}</span>
                                <strong className="kotobako-word-kanji">{w.kanji}</strong>
                                <span className="kanji-count-chip">{kCount}</span>
                                {isDone ? (
                                  <span className="kotobako-word-learned" title="Trazada">
                                    ★
                                  </span>
                                ) : null}
                              </div>
                              <span className="kotobako-word-kana">{w.kana}</span>
                              <span className="kotobako-word-meaning">{w.meaningEs}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </>
    )}

    <footer className="kotobako-selector-footer">
      <span className="kotobako-selector-prefs-note">
        Solo se trazan los <strong>kanji</strong> (el kana aparece escrito)
      </span>
      <button
        type="button"
        className="kotobako-ink-btn is-accent"
        disabled={targetStartCards.length === 0}
        onClick={() => {
          soundEngine.playConfirm();
          onStartSession(targetStartCards);
        }}
      >
        Trazar ({targetStartCards.length} {targetStartCards.length === 1 ? 'palabra' : 'palabras'} ·{' '}
        {targetStartKanjiCount} {targetStartKanjiCount === 1 ? 'kanji' : 'kanjis'}) →
      </button>
    </footer>
  </section>
);
