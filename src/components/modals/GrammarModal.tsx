import React, { useEffect, useMemo, useState } from 'react';
import { soundEngine } from '../../core/audio';
import {
  buildFullSentenceTarget,
  parseFuriganaTokens,
  type FuriganaToken,
} from '../../core/japaneseInput';
import {
  buildWordGlossDictionary,
  segmentAnnotatedJapanese,
} from '../../core/japaneseWordGloss';
import { loadGrammarProgress, toggleGrammarStudied } from '../../core/storage';
import { GRAMMAR_CATEGORIES, GRAMMAR_POINTS } from '../../data/grammarGuide';
import { AudioSpeakButton } from '../AudioIcon';
import { SumiSelect } from '../SumiSelect';
import type {
  AppOptions,
  CustomDeck,
  GrammarCategoryId,
  GrammarProgressState,
  PracticeCard,
  Profile,
} from '../../types/app';

interface GrammarModalProps {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  onChangeDeckId: (deckId: string) => void;
  onClose: () => void;
}

type CategoryFilter = 'all' | 'custom_deck' | GrammarCategoryId;

function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function tokensToPlainJa(tokens: FuriganaToken[]): string {
  return tokens.map((t) => t.text).join('');
}

function renderTextWithHighlights(text: string, targets: string[]): React.ReactNode {
  if (!text || targets.length === 0) return text;
  const escaped = targets
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return text;
  const re = new RegExp(`(${escaped.join('|')})`, 'g');
  const parts = text.split(re);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="grammar-hl">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

const PARTICLE_GRAMMAR_TARGETS: Record<string, string[]> = {
  p_wa: ['は'],
  p_ga: ['が'],
  p_wo: ['を'],
  p_no: ['の'],
  p_ni: ['に'],
  p_de: ['で'],
  p_he: ['へ'],
  p_to: ['と'],
  p_mo: ['も'],
  p_ya: ['や'],
  p_ka: ['か'],
  p_ne_yo: ['ね', 'よ'],
};

function renderAnnotatedGrammarJa(
  annotated: string,
  showFurigana: boolean,
  highlightTargets: string[] = [],
  highlightRanges?: Array<[number, number]>,
): React.ReactNode[] {
  const tokens = parseFuriganaTokens(annotated);
  const fullPlain = tokens.map((t) => t.text).join('');

  // Si hay rangos exactos (ej. partículas verificadas por segmentación morfológica), usarlos directamente.
  const isHighlightedChar = new Array<boolean>(fullPlain.length).fill(false);
  if (highlightRanges && highlightRanges.length > 0) {
    for (const [start, end] of highlightRanges) {
      const safeStart = Math.max(0, Math.min(fullPlain.length, start));
      const safeEnd = Math.max(safeStart, Math.min(fullPlain.length, end));
      for (let i = safeStart; i < safeEnd; i += 1) {
        isHighlightedChar[i] = true;
      }
    }
  } else {
    // Si algún objetivo de resaltado cruza una frontera de token (ej. "ことが出来ます" o "開けてください"),
    // marcamos rangos de caracteres en el texto plano y los proyectamos sobre los tokens.
    for (const target of highlightTargets) {
      if (!target) continue;
      let from = 0;
      while (from < fullPlain.length) {
        const idx = fullPlain.indexOf(target, from);
        if (idx < 0) break;
        for (let i = idx; i < idx + target.length; i += 1) {
          isHighlightedChar[i] = true;
        }
        from = idx + Math.max(1, target.length);
      }
    }
  }

  let cursor = 0;
  return tokens.map((tok, idx) => {
    const start = cursor;
    const end = cursor + tok.text.length;
    cursor = end;

    const allHl =
      tok.text.length > 0 &&
      isHighlightedChar.slice(start, end).every(Boolean);

    if (tok.reading && showFurigana) {
      const rubyEl = (
        <ruby key={idx} className="grammar-ruby">
          {tok.text}
          <rt>{tok.reading}</rt>
        </ruby>
      );
      return allHl ? (
        <mark key={idx} className="grammar-hl">
          {rubyEl}
        </mark>
      ) : (
        rubyEl
      );
    }

    if (allHl) {
      return (
        <mark key={idx} className="grammar-hl">
          {tok.text}
        </mark>
      );
    }

    // Resaltado parcial dentro de un token de texto plano
    const nodes: React.ReactNode[] = [];
    let runStart = 0;
    let runHl = isHighlightedChar[start] ?? false;
    for (let i = 1; i <= tok.text.length; i += 1) {
      const nextHl = i < tok.text.length ? isHighlightedChar[start + i] : !runHl;
      if (nextHl !== runHl) {
        const piece = tok.text.slice(runStart, i);
        nodes.push(
          runHl ? (
            <mark key={`${idx}-${runStart}`} className="grammar-hl">
              {piece}
            </mark>
          ) : (
            <React.Fragment key={`${idx}-${runStart}`}>{piece}</React.Fragment>
          ),
        );
        runStart = i;
        runHl = nextHl;
      }
    }
    return <React.Fragment key={idx}>{nodes}</React.Fragment>;
  });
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
  const scrollBg = isPixel
    ? './assets/pixel/bg_kotobako.png'
    : './assets/sumie/bg_kana_sumie.png';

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
      activeDeckId !== 'builtin'
        ? customDecks.find((d) => d.id === activeDeckId) ?? null
        : null,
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

  const activePoint = useMemo(() => {
    return (
      filteredPoints.find((p) => p.id === selectedId) ??
      allGrammarPoints.find((p) => p.id === selectedId) ??
      filteredPoints[0] ??
      allGrammarPoints[0]
    );
  }, [allGrammarPoints, filteredPoints, selectedId]);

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

  const liveDeckExamples = useMemo(() => {
    if (!activePoint) return [];
    const targetParticles = PARTICLE_GRAMMAR_TARGETS[activePoint.id];
    let re: RegExp | null = null;
    if (!targetParticles) {
      try {
        re = new RegExp(activePoint.deckMatchRegex);
      } catch {
        return [];
      }
    }
    const matches: {
      card: PracticeCard;
      annotatedJa: string;
      kanjiPlain: string;
      cleanEs: string;
      matchedTokens: string[];
      matchedRanges?: Array<[number, number]>;
    }[] = [];

    for (const card of sourceCards) {
      if (matches.length >= 4) break;
      const target = buildFullSentenceTarget(card);
      if (!target) continue;

      if (targetParticles) {
        const segs = segmentAnnotatedJapanese(target.annotatedJa, wordGlossDict, 'kanji');
        const ranges: Array<[number, number]> = [];
        let cursor = 0;
        for (const seg of segs) {
          const nextCursor = cursor + seg.text.length;
          if (seg.isParticle && targetParticles.includes(seg.text)) {
            ranges.push([cursor, nextCursor]);
          }
          cursor = nextCursor;
        }
        if (ranges.length === 0) continue;
        matches.push({
          card,
          annotatedJa: target.annotatedJa,
          kanjiPlain: target.kanjiSentence,
          cleanEs: target.cleanEs,
          matchedTokens: [],
          matchedRanges: ranges,
        });
      } else if (re) {
        const m = target.kanjiSentence.match(re);
        if (!m) continue;
        matches.push({
          card,
          annotatedJa: target.annotatedJa,
          kanjiPlain: target.kanjiSentence,
          cleanEs: target.cleanEs,
          matchedTokens: [m[0]],
        });
      }
    }
    return matches;
  }, [activePoint, sourceCards, wordGlossDict]);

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
            {/* Barra lateral izquierda: búsqueda, categorías y lista de temas */}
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

            {/* Panel derecho: explicación, fórmula, ejemplos del mazo y práctica rápida */}
            {activePoint ? (
              <section className="grammar-detail" aria-label={activePoint.title}>
                <div className="grammar-detail-scroll">
                  <div className="grammar-detail-head">
                    <span className="grammar-hero-badge" lang="ja">
                      {activePoint.badge}
                    </span>
                    <div className="grammar-detail-title-wrap">
                      <div className="grammar-detail-kicker-row">
                        <span className="grammar-cat-tag">
                          {activeCategoryMeta?.label ?? ''}
                        </span>
                        {activePoint.isCustomDeckPoint ? (
                          <span className="grammar-custom-badge is-detail">
                            Del mazo ({activeDeckName})
                          </span>
                        ) : null}
                      </div>
                      <h3 className="grammar-detail-title">{activePoint.title}</h3>
                      <p className="grammar-detail-summary">{activePoint.summaryEs}</p>
                    </div>
                    <button
                      type="button"
                      className={`kotobako-ink-btn is-mini grammar-study-btn ${isStudied ? 'is-studied' : 'is-primary-ink'}`}
                      onClick={() => void handleToggleStudied()}
                    >
                      {isStudied ? 'Estudiado ✓' : '✓ Marcar estudiado'}
                    </button>
                  </div>

                  {/* Fórmula visual estilo Wagotabi */}
                  <div className="grammar-formula-bar" aria-label="Estructura gramatical">
                    <span className="grammar-formula-label">Estructura</span>
                    <div className="grammar-formula-tokens">
                      {activePoint.formula.map((part, idx) => (
                        <span
                          key={idx}
                          className={`grammar-formula-token ${part.highlight ? 'is-hl' : ''}`}
                        >
                          {part.text}
                        </span>
                      ))}
                    </div>
                  </div>

                  <p className="grammar-explanation">{activePoint.explanationEs}</p>

                  {activePoint.tipEs ? (
                    <div className="grammar-tip-box">
                      <strong>Consejo:</strong> {activePoint.tipEs}
                    </div>
                  ) : null}

                  {/* Ejemplos curados con vocabulario exclusivo del mazo */}
                  <div className="grammar-section-block">
                    <h4 className="grammar-section-title">
                      Ejemplos con palabras del mazo
                    </h4>
                    <div className="grammar-examples-list">
                      {activePoint.examples.map((ex, idx) => {
                        const plainJa = tokensToPlainJa(parseFuriganaTokens(ex.annotatedJa));
                        return (
                          <article key={idx} className="grammar-example-card">
                            <div className="grammar-example-top">
                              <p className="grammar-example-ja" lang="ja">
                                {renderAnnotatedGrammarJa(
                                  ex.annotatedJa,
                                  showFurigana,
                                  ex.highlightTargets,
                                )}
                              </p>
                              <AudioSpeakButton
                                className="srs-audio-btn"
                                title="Escuchar pronunciación"
                                ariaLabel="Escuchar pronunciación"
                                onClick={() => soundEngine.speakKana(plainJa)}
                              />
                            </div>
                            <p className="grammar-example-es">{ex.meaningEs}</p>
                            {ex.deckWordIds.length > 0 ? (
                              <div className="grammar-word-chips">
                                {ex.deckWordIds.map((wid) => {
                                  const w = cardById.get(wid);
                                  if (!w) return null;
                                  const status = getWordChipStatus(wid);
                                  return (
                                    <span
                                      key={wid}
                                      className={`grammar-word-chip is-${status}`}
                                      title={`#${w.rank} ${w.kanji} (${w.kana}) — ${w.meaningEs}`}
                                    >
                                      <strong lang="ja">{w.kanji}</strong>
                                      <span>{w.meaningEs.split('/')[0].trim()}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            ) : null}
                          </article>
                        );
                      })}
                    </div>
                  </div>

                  {/* Ejemplos reales detectados dinámicamente en el mazo activo */}
                  {liveDeckExamples.length > 0 ? (
                    <div className="grammar-section-block">
                      <h4 className="grammar-section-title">
                        Ejemplos encontrados en tu mazo actual ({activeDeckName})
                      </h4>
                      <div className="grammar-deck-examples">
                        {liveDeckExamples.map((ex) => (
                          <article key={ex.card.id} className="grammar-example-card is-deck-live">
                            <div className="grammar-example-top">
                              <div className="grammar-deck-live-head">
                                <span className="grammar-rank-pill">#{ex.card.rank}</span>
                                <p className="grammar-example-ja is-compact" lang="ja">
                                  {renderAnnotatedGrammarJa(
                                    ex.annotatedJa,
                                    showFurigana,
                                    ex.matchedTokens,
                                    ex.matchedRanges,
                                  )}
                                </p>
                              </div>
                              <AudioSpeakButton
                                className="srs-audio-btn"
                                title="Escuchar pronunciación"
                                ariaLabel="Escuchar pronunciación"
                                onClick={() =>
                                  soundEngine.playWordAudio(
                                    ex.kanjiPlain,
                                    ex.card.customSentenceAudioDataUrl ||
                                      ex.card.customAudioDataUrl,
                                  )
                                }
                              />
                            </div>
                            <p className="grammar-example-es">{ex.cleanEs}</p>
                          </article>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Mini-práctica interactiva estilo Wagotabi (sin PISTA) */}
                  {activePoint.quiz ? (
                    <div className="grammar-section-block">
                      <h4 className="grammar-section-title">Práctica rápida</h4>
                      <div className="grammar-quiz-card">
                        <p className="grammar-quiz-ja" lang="ja">
                          <span>
                            {renderAnnotatedGrammarJa(
                              activePoint.quiz.promptBeforeJa,
                              showFurigana,
                            )}
                          </span>
                          <span
                            className={`grammar-quiz-blank ${
                              quizChoice === null
                                ? ''
                                : quizChoice === activePoint.quiz.answer
                                  ? 'is-ok'
                                  : 'is-wrong'
                            }`}
                          >
                            {quizChoice ?? '＿＿'}
                          </span>
                          <span>
                            {renderAnnotatedGrammarJa(
                              activePoint.quiz.promptAfterJa,
                              showFurigana,
                            )}
                          </span>
                        </p>
                        <p className="grammar-quiz-es">{activePoint.quiz.meaningEs}</p>

                        <div className="grammar-quiz-options">
                          {activePoint.quiz.options.map((opt) => {
                            const isPicked = quizChoice === opt;
                            const isAnswer = opt === activePoint.quiz?.answer;
                            const stateCls =
                              quizChoice === null
                                ? ''
                                : isPicked
                                  ? isAnswer
                                    ? 'is-ok'
                                    : 'is-wrong'
                                  : isAnswer
                                    ? 'is-hint-ok'
                                    : '';
                            return (
                              <button
                                key={opt}
                                type="button"
                                className={`grammar-quiz-opt ${stateCls}`}
                                onClick={() => {
                                  setQuizChoice(opt);
                                  if (opt === activePoint.quiz?.answer) {
                                    soundEngine.playConfirm();
                                  } else {
                                    soundEngine.playWrong(false);
                                  }
                                }}
                              >
                                {renderTextWithHighlights(opt, [])}
                              </button>
                            );
                          })}
                        </div>

                        {quizChoice !== null ? (
                          <div className="grammar-quiz-feedback">
                            <p
                              className={
                                quizChoice === activePoint.quiz.answer
                                  ? 'is-ok'
                                  : 'is-wrong'
                              }
                            >
                              {quizChoice === activePoint.quiz.answer
                                ? '¡Correcto! '
                                : `Respuesta correcta: ${activePoint.quiz.answer}. `}
                              {activePoint.quiz.explanationEs}
                            </p>
                            <button
                              type="button"
                              className="kotobako-ink-btn is-mini"
                              onClick={() => setQuizChoice(null)}
                            >
                              Reintentar
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>

                <footer className="grammar-detail-footer">
                  <button
                    type="button"
                    className="kotobako-ink-btn is-mini"
                    disabled={activeIndexInAll <= 0}
                    onClick={() => {
                      if (activeIndexInAll <= 0) return;
                      soundEngine.playHover();
                      setSelectedId(allGrammarPoints[activeIndexInAll - 1].id);
                    }}
                  >
                    ← Anterior
                  </button>
                  <span className="grammar-footer-index">
                    {activeIndexInAll + 1} / {allGrammarPoints.length}
                  </span>
                  <button
                    type="button"
                    className="kotobako-ink-btn is-mini"
                    disabled={activeIndexInAll >= allGrammarPoints.length - 1}
                    onClick={() => {
                      if (activeIndexInAll >= allGrammarPoints.length - 1) return;
                      soundEngine.playHover();
                      setSelectedId(allGrammarPoints[activeIndexInAll + 1].id);
                    }}
                  >
                    Siguiente →
                  </button>
                </footer>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
