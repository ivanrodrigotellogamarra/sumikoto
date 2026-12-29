import React, { useEffect, useMemo, useState } from 'react';
import { SumiSelect } from '../../components/SumiSelect';
import { soundEngine } from '../../core/audio';
import { buildWordGlossDictionary } from '../../core/japaneseWordGloss';
import { loadGrammarProgress, toggleGrammarStudied } from '../../core/storage';
import { GRAMMAR_CATEGORIES, GRAMMAR_POINTS } from '../../data/grammarGuide';
import { foldText } from '../../shared/text';
import type {
  AppOptions,
  CustomDeck,
  GrammarProgressState,
  PracticeCard,
  Profile,
} from '../../types/app';
import { GrammarDetailPanel } from './GrammarDetailPanel';
import { findLiveDeckExamples, type CategoryFilter } from './grammarUtils';

export interface GrammarModalProps {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  onChangeDeckId: (deckId: string) => void;
  onClose: () => void;
}

export const GrammarModal: React.FC<GrammarModalProps> = ({
  activeProfile,
  builtinCards,
  customDecks,
  activeDeckId,
  options,
  onChangeDeckId,
  onClose,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel ? './assets/pixel/bg_kotobako.png' : './assets/sumie/bg_kana_sumie.png';

  const [category, setCategory] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(GRAMMAR_POINTS[0]?.id ?? '');
  const [showFurigana, setShowFurigana] = useState(true);
  const [progress, setProgress] = useState<GrammarProgressState>({ studiedIds: [] });
  const [quizChoice, setQuizChoice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadGrammarProgress(activeProfile?.id)
      .then((p) => {
        if (!cancelled) setProgress(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeProfile?.id]);

  useEffect(() => {
    setQuizChoice(null);
  }, [selectedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        soundEngine.playCancel();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const cardById = useMemo(() => {
    const map = new Map<string, PracticeCard>();
    for (const c of builtinCards) map.set(c.id, c);
    for (const d of customDecks) {
      for (const c of d.cards) map.set(c.id, c);
    }
    return map;
  }, [builtinCards, customDecks]);

  const activeCustomDeck = useMemo(
    () =>
      activeDeckId !== 'builtin' ? (customDecks.find((d) => d.id === activeDeckId) ?? null) : null,
    [activeDeckId, customDecks],
  );

  const customDeckPoints = useMemo(
    () =>
      (activeCustomDeck?.grammarPoints ?? []).map((pt) => ({
        ...pt,
        isCustomDeckPoint: true,
      })),
    [activeCustomDeck],
  );

  const allGrammarPoints = useMemo(
    () => (customDeckPoints.length > 0 ? [...customDeckPoints, ...GRAMMAR_POINTS] : GRAMMAR_POINTS),
    [customDeckPoints],
  );

  const sourceCards = useMemo(() => {
    if (activeDeckId === 'builtin') return builtinCards;
    return activeCustomDeck?.cards ?? builtinCards;
  }, [activeCustomDeck, activeDeckId, builtinCards]);

  const activeDeckName = useMemo(() => {
    if (activeDeckId === 'builtin') return 'Mazo integrado';
    return activeCustomDeck?.name ?? 'Mazo integrado';
  }, [activeCustomDeck, activeDeckId]);

  const studiedSet = useMemo(() => new Set(progress.studiedIds), [progress.studiedIds]);

  const filteredPoints = useMemo(() => {
    const q = foldText(searchQuery.trim());
    return allGrammarPoints.filter((pt) => {
      if (category === 'custom_deck') {
        if (!pt.isCustomDeckPoint) return false;
      } else if (category !== 'all' && pt.category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        foldText(pt.title).includes(q) ||
        foldText(pt.summaryEs).includes(q) ||
        foldText(pt.badge).includes(q) ||
        foldText(pt.explanationEs).includes(q)
      );
    });
  }, [allGrammarPoints, category, searchQuery]);

  const activePoint = useMemo(
    () =>
      filteredPoints.find((p) => p.id === selectedId) ??
      allGrammarPoints.find((p) => p.id === selectedId) ??
      filteredPoints[0] ??
      allGrammarPoints[0],
    [allGrammarPoints, filteredPoints, selectedId],
  );

  const activeIndexInAll = useMemo(
    () => allGrammarPoints.findIndex((p) => p.id === activePoint?.id),
    [activePoint?.id, allGrammarPoints],
  );

  const activeCategoryMeta = useMemo(
    () => GRAMMAR_CATEGORIES.find((c) => c.id === activePoint?.category),
    [activePoint?.category],
  );

  const wordGlossDict = useMemo(
    () => buildWordGlossDictionary(sourceCards, builtinCards),
    [sourceCards, builtinCards],
  );

  const liveDeckExamples = useMemo(
    () => findLiveDeckExamples(activePoint, sourceCards, wordGlossDict),
    [activePoint, sourceCards, wordGlossDict],
  );

  const isStudied = activePoint ? studiedSet.has(activePoint.id) : false;

  const handleToggleStudied = async () => {
    if (!activePoint) return;
    soundEngine.playConfirm();
    const next = await toggleGrammarStudied(activePoint.id, activeProfile?.id);
    setProgress(next);
  };

  const getWordChipStatus = (wordId: string): 'mastered' | 'learning' | 'trouble' | 'new' => {
    const entry = activeProfile?.srsMap?.[wordId];
    if (!entry) return 'new';
    return entry.status;
  };

  return (
    <div
      className={`kotobako-screen is-grammar-screen ${isPixel ? 'is-pixel-grammar' : 'is-sumie-grammar'}`}
      role="dialog"
      aria-modal="true"
      aria-label="Guía de gramática japonesa"
    >
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        <header className="kotobako-ink-header">
          <button
            type="button"
            className="kotobako-ink-btn is-back"
            onClick={() => {
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">GRAMÁTICA</h2>
            <div className="kotobako-ink-meta">
              <span>
                {progress.studiedIds.length} / {allGrammarPoints.length} temas estudiados
              </span>
              <span>·</span>
              <span>Mazo: {activeDeckName}</span>
            </div>
          </div>

          <div className="kotobako-ink-tags">
            <SumiSelect
              className="kotobako-selector-select grammar-deck-select"
              value={activeDeckId}
              ariaLabel="Cambiar mazo para ejemplos"
              options={[
                { value: 'builtin', label: 'Integrado', badge: String(builtinCards.length) },
                ...customDecks.map((d) => ({
                  value: d.id,
                  label: d.name,
                  badge: String(d.cards.length),
                })),
              ]}
              onChange={(val) => onChangeDeckId(val)}
            />

            <button
              type="button"
              className={`kotobako-ink-btn is-header-action ${showFurigana ? 'is-active-toggle' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                setShowFurigana((v) => !v);
              }}
            >
              Furigana: {showFurigana ? 'Sí' : 'No'}
            </button>

            {activeProfile ? (
              <span className="kotobako-ink-tag is-user">{activeProfile.name}</span>
            ) : null}
          </div>
        </header>

        <div className="kotobako-scroll-body is-grammar-body">
          <div className="grammar-layout">
            <aside className="grammar-sidebar" aria-label="Temas de gramática">
              <input
                type="text"
                className="kotobako-selector-input grammar-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar partícula o tema..."
                aria-label="Buscar partícula o tema de gramática"
              />

              <div className="grammar-cat-pills" role="tablist" aria-label="Categorías">
                <button
                  type="button"
                  role="tab"
                  aria-selected={category === 'all'}
                  className={`grammar-cat-pill ${category === 'all' ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.playHover();
                    setCategory('all');
                  }}
                >
                  Todas
                </button>
                {customDeckPoints.length > 0 ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={category === 'custom_deck'}
                    className={`grammar-cat-pill is-custom-pill ${category === 'custom_deck' ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      setCategory('custom_deck');
                    }}
                  >
                    Del mazo ({customDeckPoints.length})
                  </button>
                ) : null}
                {GRAMMAR_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={category === cat.id}
                    className={`grammar-cat-pill ${category === cat.id ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      setCategory(cat.id);
                    }}
                  >
                    {cat.short}
                  </button>
                ))}
              </div>

              <div className="grammar-nav-list" role="list">
                {filteredPoints.length === 0 ? (
                  <p className="grammar-nav-empty">Sin temas que coincidan.</p>
                ) : (
                  filteredPoints.map((pt) => {
                    const isSelected = activePoint?.id === pt.id;
                    const done = studiedSet.has(pt.id);
                    return (
                      <button
                        key={pt.id}
                        type="button"
                        role="listitem"
                        className={`grammar-nav-item ${isSelected ? 'is-selected' : ''} ${done ? 'is-done' : ''}`}
                        onClick={() => {
                          soundEngine.playHover();
                          setSelectedId(pt.id);
                        }}
                      >
                        <span className="grammar-nav-badge" lang="ja">
                          {pt.badge}
                        </span>
                        <span className="grammar-nav-text">
                          <strong>
                            {pt.title}
                            {pt.isCustomDeckPoint ? (
                              <span className="grammar-custom-badge">Mazo</span>
                            ) : null}
                          </strong>
                          <small>{pt.summaryEs}</small>
                        </span>
                        {done ? (
                          <span className="grammar-nav-check" aria-label="Estudiado">
                            ✓
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {activePoint ? (
              <GrammarDetailPanel
                activePoint={activePoint}
                activeCategoryLabel={activeCategoryMeta?.label ?? ''}
                activeDeckName={activeDeckName}
                activeIndexInAll={activeIndexInAll}
                totalPointsCount={allGrammarPoints.length}
                isStudied={isStudied}
                showFurigana={showFurigana}
                cardById={cardById}
                liveDeckExamples={liveDeckExamples}
                quizChoice={quizChoice}
                getWordChipStatus={getWordChipStatus}
                onToggleStudied={() => void handleToggleStudied()}
                onSelectQuizChoice={setQuizChoice}
                onPrev={() => {
                  if (activeIndexInAll <= 0) return;
                  soundEngine.playHover();
                  setSelectedId(allGrammarPoints[activeIndexInAll - 1].id);
                }}
                onNext={() => {
                  if (activeIndexInAll >= allGrammarPoints.length - 1) return;
                  soundEngine.playHover();
                  setSelectedId(allGrammarPoints[activeIndexInAll + 1].id);
                }}
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
