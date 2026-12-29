import React, { useMemo, useState } from 'react';
import { ADAPTIVE_BLOCK_SIZE } from '../core/adaptiveScheduler';
import { soundEngine } from '../core/audio';
import { SumiSelect } from './SumiSelect';
import { hasSentenceContext } from '../core/japaneseInput';
import type {
  AppOptions,
  CustomDeck,
  OrderMode,
  PracticeCard,
  PracticeMode,
  SrsProgressMap,
} from '../types/app';

interface PracticeCardSelectorProps {
  cards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  selectedIds: string[];
  learnedWordIds: string[];
  srsMap?: SrsProgressMap;
  options: AppOptions;
  defaultDeckCount: number;
  onChangeDeckId: (deckId: string) => void;
  onChangePracticeMode: (mode: PracticeMode) => void;
  onChangeOrderMode: (mode: OrderMode) => void;
  onChangeSelectedIds: (nextIds: string[]) => void;
  onStartPractice: () => void;
}

type SelectorScope =
  | 'all'
  | 'core200'
  | 'extras'
  | 'concrete'
  | 'abstract'
  | 'homophones'
  | 'with_sentence'
  | 'selected'
  | 'unlearned'
  | 'learned';

function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function parseSearchQuery(raw: string):
  | { kind: 'empty' }
  | { kind: 'range'; min: number; max: number }
  | { kind: 'rank'; rank: number }
  | { kind: 'text'; q: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'empty' };

  const rangeMatch = trimmed.match(
    /^#?\s*(\d+)\s*(?:-|–|—|\.\.|a|hasta|al)\s*#?\s*(\d+)$/i,
  );
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      return { kind: 'range', min: Math.min(a, b), max: Math.max(a, b) };
    }
  }

  const singleMatch = trimmed.match(/^#?\s*(\d+)$/);
  if (singleMatch) {
    const rank = Number(singleMatch[1]);
    if (Number.isFinite(rank)) {
      return { kind: 'rank', rank };
    }
  }

  return { kind: 'text', q: foldText(trimmed) };
}

export const PracticeCardSelector: React.FC<PracticeCardSelectorProps> = ({
  cards,
  customDecks,
  activeDeckId,
  selectedIds,
  learnedWordIds,
  srsMap,
  options,
  defaultDeckCount,
  onChangeDeckId,
  onChangePracticeMode,
  onChangeOrderMode,
  onChangeSelectedIds,
  onStartPractice,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [scope, setScope] = useState<SelectorScope>('all');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const learnedSet = useMemo(() => new Set(learnedWordIds), [learnedWordIds]);
  const isBuiltinDeck = activeDeckId === 'builtin';
  const isAdaptive = options.orderMode === 'adaptive';
  const requiresSentence = options.practiceMode === 'cloze' || options.practiceMode === 'sentence';

  const sentenceReadyCount = useMemo(
    () => cards.filter((c) => hasSentenceContext(c)).length,
    [cards],
  );

  const parsedSearch = useMemo(() => parseSearchQuery(searchQuery), [searchQuery]);

  const numericBounds = useMemo(() => {
    const rawFrom = rangeFrom.trim() !== '' ? Number(rangeFrom) : null;
    const rawTo = rangeTo.trim() !== '' ? Number(rangeTo) : null;
    const fromVal = rawFrom !== null && Number.isFinite(rawFrom) ? rawFrom : null;
    const toVal = rawTo !== null && Number.isFinite(rawTo) ? rawTo : null;
    if (fromVal !== null && toVal !== null) {
      return { min: Math.min(fromVal, toVal), max: Math.max(fromVal, toVal) };
    }
    return { min: fromVal, max: toVal };
  }, [rangeFrom, rangeTo]);

  const filteredCards = useMemo(() => {
    return cards.filter((w) => {
      if (requiresSentence && !hasSentenceContext(w)) return false;

      if (scope === 'core200' && w.sourceGroup !== 'core200') return false;
      if (scope === 'extras' && w.sourceGroup !== 'context_extra') return false;
      if (scope === 'concrete' && w.wordKind !== 'concrete') return false;
      if (scope === 'abstract' && w.wordKind !== 'abstract') return false;
      if (scope === 'homophones' && !w.homophoneGroup) return false;
      if (scope === 'with_sentence' && !hasSentenceContext(w)) return false;
      if (scope === 'selected' && !selectedSet.has(w.id)) return false;
      if (scope === 'unlearned' && learnedSet.has(w.id)) return false;
      if (scope === 'learned' && !learnedSet.has(w.id)) return false;

      if (numericBounds.min !== null && w.rank < numericBounds.min) return false;
      if (numericBounds.max !== null && w.rank > numericBounds.max) return false;

      if (parsedSearch.kind === 'range') {
        if (w.rank < parsedSearch.min || w.rank > parsedSearch.max) return false;
      } else if (parsedSearch.kind === 'rank') {
        if (w.rank !== parsedSearch.rank) return false;
      } else if (parsedSearch.kind === 'text') {
        const q = parsedSearch.q;
        const hit =
          foldText(w.meaningEs).includes(q) ||
          w.kanji.toLowerCase().includes(q) ||
          w.kana.toLowerCase().includes(q) ||
          Boolean(w.acceptedKana?.some((ak) => ak.toLowerCase().includes(q))) ||
          w.romajiHints.some((r) => r.toLowerCase().includes(q)) ||
          foldText(w.category).includes(q) ||
          foldText(w.contextEs || '').includes(q) ||
          (w.nuanceEs ? foldText(w.nuanceEs).includes(q) : false);
        if (!hit) return false;
      }

      return true;
    });
  }, [cards, learnedSet, numericBounds, parsedSearch, requiresSentence, scope, selectedSet]);

  const visibleSelectedCount = useMemo(() => {
    let count = 0;
    for (const w of filteredCards) {
      if (selectedSet.has(w.id)) count += 1;
    }
    return count;
  }, [filteredCards, selectedSet]);

  const groupedBlocks = useMemo(() => {
    if (!isAdaptive) return [];
    const sorted = [...filteredCards].sort((a, b) => a.rank - b.rank);
    const map = new Map<number, PracticeCard[]>();
    for (const card of sorted) {
      const blockIndex = Math.floor((Math.max(1, card.rank) - 1) / ADAPTIVE_BLOCK_SIZE);
      const bucket = map.get(blockIndex);
      if (bucket) bucket.push(card);
      else map.set(blockIndex, [card]);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([blockIndex, blockCards]) => ({
        blockIndex,
        blockNumber: blockIndex + 1,
        rangeStart: blockCards[0].rank,
        rangeEnd: blockCards[blockCards.length - 1].rank,
        cards: blockCards,
      }));
  }, [filteredCards, isAdaptive]);

  const nextIncompleteBlock = useMemo(() => {
    if (!isAdaptive) return null;
    for (const group of groupedBlocks) {
      if (group.cards.some((c) => !selectedSet.has(c.id))) {
        return group;
      }
    }
    return null;
  }, [groupedBlocks, isAdaptive, selectedSet]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    rangeFrom.trim() !== '' ||
    rangeTo.trim() !== '' ||
    scope !== 'all';

  const toggleCard = (id: string) => {
    soundEngine.playHover();
    if (selectedSet.has(id)) {
      onChangeSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      onChangeSelectedIds([...selectedIds, id]);
    }
  };

  const toggleBlock = (blockCards: PracticeCard[]) => {
    if (blockCards.length === 0) return;
    const allSelected = blockCards.every((c) => selectedSet.has(c.id));
    if (allSelected) {
      soundEngine.playCancel();
      const removeSet = new Set(blockCards.map((c) => c.id));
      onChangeSelectedIds(selectedIds.filter((id) => !removeSet.has(id)));
    } else {
      soundEngine.playConfirm();
      const next = new Set(selectedIds);
      for (const c of blockCards) next.add(c.id);
      onChangeSelectedIds(Array.from(next));
    }
  };

  const selectNextBlock = () => {
    if (!nextIncompleteBlock) return;
    soundEngine.playConfirm();
    const next = new Set(selectedIds);
    for (const c of nextIncompleteBlock.cards) next.add(c.id);
    onChangeSelectedIds(Array.from(next));
  };

  const selectAllVisible = () => {
    if (filteredCards.length === 0) return;
    soundEngine.playConfirm();
    const next = new Set(selectedIds);
    for (const w of filteredCards) next.add(w.id);
    onChangeSelectedIds(Array.from(next));
  };

  const deselectVisible = () => {
    if (visibleSelectedCount === 0) return;
    soundEngine.playCancel();
    const visibleSet = new Set(filteredCards.map((w) => w.id));
    onChangeSelectedIds(selectedIds.filter((id) => !visibleSet.has(id)));
  };

  const clearSelection = () => {
    if (selectedIds.length === 0) return;
    soundEngine.playCancel();
    onChangeSelectedIds([]);
  };

  const resetFilters = () => {
    soundEngine.playHover();
    setSearchQuery('');
    setRangeFrom('');
    setRangeTo('');
    setScope('all');
  };

  return (
    <section className="kotobako-selector" aria-label="Selector de mazo y tarjetas">
      {/* Barra superior: selector de mazo + 3 modos de práctica */}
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
                badge: String(cards.length > 0 && isBuiltinDeck ? cards.length : 456),
              },
              ...customDecks.map((d) => ({
                value: d.id,
                label: d.name,
                badge: String(d.cards.length),
              })),
            ]}
            onChange={(val) => {
              setScope('all');
              onChangeDeckId(val);
            }}
          />
        </div>

        <div className="selector-mode-pills" role="group" aria-label="Modo de práctica">
          <button
            type="button"
            className={`mode-pill-btn ${options.practiceMode === 'word' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playHover();
              onChangePracticeMode('word');
            }}
          >
            1 Palabra
          </button>
          <button
            type="button"
            className={`mode-pill-btn ${options.practiceMode === 'cloze' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playHover();
              onChangePracticeMode('cloze');
            }}
          >
            Frase · 1 palabra
          </button>
          <button
            type="button"
            className={`mode-pill-btn ${options.practiceMode === 'sentence' ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playHover();
              onChangePracticeMode('sentence');
            }}
          >
            Oración completa
          </button>
        </div>
      </div>

      <div className="selector-order-strip" role="group" aria-label="Sistema de orden y repaso">
        <span className="selector-bar-label">Orden</span>
        <div className="selector-mode-pills">
          {(
            [
              ['adaptive', 'Bloques 5 · SRS'],
              ['sequential', 'En orden'],
              ['shuffle', 'Aleatorio'],
            ] as [OrderMode, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`mode-pill-btn is-small ${options.orderMode === id ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                onChangeOrderMode(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {options.orderMode === 'adaptive' ? (
          <span className="selector-adaptive-hint">
            Bloques de 5 · difíciles sin tope · escalera 3→15 (o lista−1)
          </span>
        ) : null}
      </div>

      {requiresSentence && sentenceReadyCount === 0 ? (
        <div className="selector-warning-note" role="alert">
          Este mazo no incluye oraciones en japonés y español. Cambia al modo <strong>1 Palabra</strong> o importa un mazo con columnas de oración.
        </div>
      ) : null}

      <div className="kotobako-selector-toolbar">
        <div className="kotobako-selector-filters">
          <div className="kotobako-search-wrap">
            <input
              type="text"
              className="kotobako-selector-input is-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar kanji, lectura, significado o rango (ej. 1-50)..."
              aria-label="Buscar tarjetas por texto o rango numérico"
            />
          </div>

          <div className="kotobako-range-group" aria-label="Rango por número">
            <label className="kotobako-range-field">
              <span>Del #</span>
              <input
                type="number"
                min={1}
                max={Math.max(1, cards.length)}
                className="kotobako-selector-input is-num"
                value={rangeFrom}
                onChange={(e) => setRangeFrom(e.target.value)}
                placeholder="1"
              />
            </label>
            <label className="kotobako-range-field">
              <span>al #</span>
              <input
                type="number"
                min={1}
                max={Math.max(1, cards.length)}
                className="kotobako-selector-input is-num"
                value={rangeTo}
                onChange={(e) => setRangeTo(e.target.value)}
                placeholder={String(cards.length)}
              />
            </label>
          </div>

          <SumiSelect
            className="kotobako-selector-select"
            value={scope}
            ariaLabel="Filtrar tarjetas"
            options={[
              { value: 'all', label: 'Todas', badge: String(cards.length) },
              ...(isBuiltinDeck
                ? [
                    { value: 'core200', label: 'Base (1–200)' },
                    { value: 'extras', label: `Oraciones (201–${cards.length})` },
                    { value: 'concrete', label: 'Concretas' },
                    { value: 'abstract', label: 'Abstractas' },
                    { value: 'homophones', label: 'Homófonos' },
                  ]
                : [{ value: 'with_sentence', label: 'Con oración', badge: String(sentenceReadyCount) }]),
              { value: 'selected', label: 'Solo seleccionadas', badge: String(selectedIds.length) },
              { value: 'unlearned', label: 'Sin aprender' },
              { value: 'learned', label: 'Aprendidas' },
            ]}
            onChange={(val) => setScope(val as SelectorScope)}
          />

          {hasActiveFilters ? (
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              title="Restablecer filtros"
              onClick={resetFilters}
            >
              ✕
            </button>
          ) : null}
        </div>

        <div className="kotobako-selector-bulk">
          <div className="kotobako-bulk-btns">
            {isAdaptive ? (
              <button
                type="button"
                className="kotobako-ink-btn is-mini is-add-block-btn"
                disabled={!nextIncompleteBlock}
                onClick={selectNextBlock}
                title={
                  nextIncompleteBlock
                    ? `Agregar Bloque ${nextIncompleteBlock.blockNumber} (#${nextIncompleteBlock.rangeStart}${nextIncompleteBlock.rangeEnd !== nextIncompleteBlock.rangeStart ? `–#${nextIncompleteBlock.rangeEnd}` : ''})`
                    : 'Todos los bloques visibles ya están seleccionados'
                }
              >
                +1 bloque (5)
              </button>
            ) : null}
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              disabled={filteredCards.length === 0}
              onClick={selectAllVisible}
            >
              ✓ Seleccionar visibles ({filteredCards.length})
            </button>
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              disabled={visibleSelectedCount === 0}
              onClick={deselectVisible}
            >
              Quitar visibles
            </button>
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              disabled={selectedIds.length === 0}
              onClick={clearSelection}
            >
              Limpiar
            </button>
          </div>

          <span className="kotobako-selector-count">
            Mostrando {filteredCards.length} · Seleccionadas: <strong>{selectedIds.length}</strong> / {cards.length}
          </span>
        </div>
      </div>

      <div className="kotobako-word-grid-scroll">
        {filteredCards.length === 0 ? (
          <div className="kotobako-selector-empty">
            <p>No hay tarjetas que coincidan con tu búsqueda o modo actual.</p>
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              onClick={resetFilters}
            >
              Restablecer filtros
            </button>
          </div>
        ) : isAdaptive ? (
          <div className="selector-blocks-list" role="list" aria-label="Bloques de 5 palabras">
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
                    title={
                      allSelected
                        ? `Quitar las ${group.cards.length} palabras del Bloque ${group.blockNumber}`
                        : `Seleccionar las ${group.cards.length} palabras del Bloque ${group.blockNumber}`
                    }
                    onClick={() => toggleBlock(group.cards)}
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
                      const isLearned = learnedSet.has(w.id);
                      const isTrouble = srsMap?.[w.id]?.status === 'trouble';
                      const meaningText =
                        options.practiceMode === 'sentence' && (w.fullSentenceEs || w.contextEs)
                          ? (w.fullSentenceEs || w.contextEs).replace(/\[([^\]]+)\]/g, '$1')
                          : w.meaningEs;
                      const fullTooltip = `#${w.rank} ${w.kanji}${w.kana !== w.kanji ? ` (${w.kana})` : ''} — ${meaningText}`;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          aria-pressed={isSelected}
                          title={fullTooltip}
                          className={`kotobako-word-tile is-block-tile ${isSelected ? 'is-selected' : ''} ${isLearned ? 'is-learned' : ''} ${isTrouble ? 'is-trouble' : ''}`}
                          onClick={() => toggleCard(w.id)}
                        >
                          <span className="kotobako-word-check" aria-hidden="true">
                            {isSelected ? '✓' : ''}
                          </span>
                          <div className="kotobako-word-tile-body">
                            <div className="kotobako-word-tile-top">
                              <span className="kotobako-word-rank">#{w.rank}</span>
                              <strong className="kotobako-word-kanji">{w.kanji}</strong>
                              {isTrouble ? (
                                <span className="kotobako-word-trouble" title="En refuerzo">
                                  ●
                                </span>
                              ) : isLearned ? (
                                <span className="kotobako-word-learned" title="Aprendida">
                                  ★
                                </span>
                              ) : null}
                            </div>
                            {w.kana !== w.kanji ? (
                              <span className="kotobako-word-kana">{w.kana}</span>
                            ) : null}
                            <span className="kotobako-word-meaning">{meaningText}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="kotobako-word-grid" role="list">
            {filteredCards.map((w) => {
              const isSelected = selectedSet.has(w.id);
              const isLearned = learnedSet.has(w.id);
              const isTrouble = srsMap?.[w.id]?.status === 'trouble';
              return (
                <button
                  key={w.id}
                  type="button"
                  role="listitem"
                  aria-pressed={isSelected}
                  className={`kotobako-word-tile ${isSelected ? 'is-selected' : ''} ${isLearned ? 'is-learned' : ''} ${isTrouble ? 'is-trouble' : ''}`}
                  onClick={() => toggleCard(w.id)}
                >
                  <span className="kotobako-word-check" aria-hidden="true">
                    {isSelected ? '✓' : ''}
                  </span>
                  <div className="kotobako-word-tile-body">
                    <div className="kotobako-word-tile-top">
                      <span className="kotobako-word-rank">#{w.rank}</span>
                      <strong className="kotobako-word-kanji">{w.kanji}</strong>
                      {w.kana !== w.kanji ? (
                        <span className="kotobako-word-kana">{w.kana}</span>
                      ) : null}
                      {isTrouble ? (
                        <span className="kotobako-word-trouble" title="En refuerzo">
                          ●
                        </span>
                      ) : isLearned ? (
                        <span className="kotobako-word-learned" title="Aprendida">
                          ★
                        </span>
                      ) : null}
                    </div>
                    <span className="kotobako-word-meaning">
                      {options.practiceMode === 'sentence' && (w.fullSentenceEs || w.contextEs)
                        ? (w.fullSentenceEs || w.contextEs).replace(/\[([^\]]+)\]/g, '$1')
                        : w.meaningEs}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <footer className="kotobako-selector-footer">
        <span className="kotobako-selector-prefs-note">
          Orden:{' '}
          <strong>
            {options.orderMode === 'adaptive'
              ? 'Bloques 5 · SRS'
              : options.orderMode === 'shuffle'
                ? 'Aleatorio'
                : 'En orden'}
          </strong>
          {' · '}
          Entrada: <strong>{options.inputMode === 'tablet' ? 'Tableta gráfica' : 'Teclado'}</strong>
        </span>

        <button
          type="button"
          className="kotobako-ink-btn is-accent"
          disabled={filteredCards.length === 0 && selectedIds.length === 0}
          onClick={() => {
            soundEngine.playConfirm();
            onStartPractice();
          }}
        >
          {selectedIds.length > 0
            ? `Comenzar práctica (${selectedIds.length}) →`
            : options.orderMode === 'adaptive'
              ? `Iniciar Bloques 5 (${filteredCards.length}) →`
              : `Comenzar con mazo actual (${defaultDeckCount}) →`}
        </button>
      </footer>
    </section>
  );
};
