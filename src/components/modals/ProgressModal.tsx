import React, { useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import { hasSentenceContext } from '../../core/japaneseInput';
import { computeMasteryStats, computeTimeSrsSummary, formatReviewDueLabel } from '../../core/srs';
import { loadKanaHistory } from '../../core/storage';
import type {
  AppOptions,
  CustomDeck,
  KanaHistoryState,
  PracticeCard,
  Profile,
  WordMasteryStatus,
} from '../../types/app';
import { HankoSeal } from '../HankoSeal';
import { AudioSpeakButton } from '../AudioIcon';

interface ProgressModalProps {
  activeProfile: Profile | null;
  profiles: Profile[];
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  options: AppOptions;
  onClose: () => void;
  onSelectProfile: (profileId: string) => void | Promise<void>;
  onStartTimeSrsReview: (dueWordIds: string[]) => void;
  onPracticeBlockPending: (wordIds: string[]) => void;
}

type FilterTab = 'all_learned' | 'mastered' | 'learning' | 'trouble';

const STATUS_META: Record<
  Exclude<WordMasteryStatus, 'unknown'>,
  { label: string; color: string; cls: string }
> = {
  mastered: { label: 'Dominado', color: '#599924', cls: 'is-mastered' },
  learning: { label: 'Aprendiendo', color: '#bfa928', cls: 'is-learning' },
  trouble: { label: 'Difícil', color: '#cf7429', cls: 'is-trouble' },
};

const PIE_CX = 110;
const PIE_CY = 110;
const PIE_R = 96;

export const ProgressModal: React.FC<ProgressModalProps> = ({
  activeProfile,
  profiles,
  builtinCards,
  customDecks,
  options,
  onClose,
  onSelectProfile,
  onStartTimeSrsReview,
  onPracticeBlockPending,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel
    ? './assets/pixel/bg_progress_pixel.png'
    : './assets/sumie/bg_progress_sumie.png';

  const [filter, setFilter] = useState<FilterTab>('all_learned');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const [kanaHistory, setKanaHistory] = useState<KanaHistoryState>({
    sessions: [],
    errorCounts: {},
  });

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [profileMenuOpen]);

  useEffect(() => {
    let cancelled = false;
    loadKanaHistory(activeProfile?.id)
      .then((h) => {
        if (!cancelled) setKanaHistory(h);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeProfile?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === options.keyBindings.back) {
        e.stopPropagation();
        soundEngine.playCancel();
        if (profileMenuOpen) {
          setProfileMenuOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, options.keyBindings.back, profileMenuOpen]);

  const cardMap = useMemo(() => {
    const map = new Map<string, PracticeCard>();
    for (const c of builtinCards) map.set(c.id, c);
    for (const d of customDecks) {
      for (const c of d.cards) map.set(c.id, c);
    }
    return map;
  }, [builtinCards, customDecks]);

  const totalPoolSize = useMemo(() => {
    const customCount = customDecks.reduce((acc, d) => acc + d.cards.length, 0);
    return builtinCards.length + customCount;
  }, [builtinCards.length, customDecks]);

  const srsMap = activeProfile?.srsMap ?? {};
  const activeSrsMap = useMemo(() => {
    const filtered: typeof srsMap = {};
    for (const [key, entry] of Object.entries(srsMap)) {
      if (cardMap.has(entry.wordId)) {
        filtered[key] = entry;
      }
    }
    return filtered;
  }, [cardMap, srsMap]);

  const currentStudyStep = activeProfile?.studyStep ?? 0;

  const cardIdsSet = useMemo(() => new Set(cardMap.keys()), [cardMap]);

  const timeSrsSummary = useMemo(
    () => computeTimeSrsSummary(activeSrsMap, cardIdsSet),
    [activeSrsMap, cardIdsSet],
  );

  const stats = useMemo(
    () =>
      computeMasteryStats(
        activeSrsMap,
        totalPoolSize,
        options.dailyReviewWords,
        Date.now(),
        currentStudyStep,
      ),
    [activeSrsMap, currentStudyStep, options.dailyReviewWords, totalPoolSize],
  );

  const segments = useMemo(() => {
    const total = Math.max(1, stats.totalPoolSize);
    const items: {
      key: WordMasteryStatus;
      label: string;
      count: number;
      color: string;
      filterId: FilterTab | null;
    }[] = [
      { key: 'mastered', label: 'Dominado', count: stats.mastered, color: '#66ab2b', filterId: 'mastered' },
      {
        key: 'learning',
        label: 'En proceso de aprendizaje',
        count: stats.learning,
        color: '#d9cf53',
        filterId: 'learning',
      },
      { key: 'trouble', label: 'Difícil', count: stats.trouble, color: '#cf7429', filterId: 'trouble' },
      { key: 'unknown', label: 'Desconocido', count: stats.unknown, color: '#777468', filterId: null },
    ];

    // Clamping visual mínimo (4°) solo para porciones distintas de cero cuando hay 2+ porciones,
    // evitando agujas de 1px sin alterar los conteos ni porcentajes reales.
    const nonZeroCount = items.filter((it) => it.count > 0).length;
    const rawDegs = items.map((it) => (it.count / total) * 360);
    const visualDegs = [...rawDegs];
    if (nonZeroCount >= 2) {
      const MIN_DEG = 4;
      let borrowed = 0;
      let maxIdx = 0;
      for (let i = 0; i < visualDegs.length; i += 1) {
        if (visualDegs[i] > visualDegs[maxIdx]) maxIdx = i;
        if (items[i].count > 0 && visualDegs[i] < MIN_DEG) {
          borrowed += MIN_DEG - visualDegs[i];
          visualDegs[i] = MIN_DEG;
        }
      }
      if (borrowed > 0 && visualDegs[maxIdx] > borrowed + MIN_DEG) {
        visualDegs[maxIdx] -= borrowed;
      }
    }

    let startAngle = -Math.PI / 2;
    return items.map((it, idx) => {
      const frac = it.count / total;
      const drawDeg = visualDegs[idx];
      const sweepRad = (drawDeg * Math.PI) / 180;
      const endAngle = startAngle + sweepRad;
      const midAngle = startAngle + sweepRad / 2;
      const isFull = nonZeroCount === 1 && it.count > 0;

      const x1 = PIE_CX + PIE_R * Math.cos(startAngle);
      const y1 = PIE_CY + PIE_R * Math.sin(startAngle);
      const x2 = PIE_CX + PIE_R * Math.cos(endAngle);
      const y2 = PIE_CY + PIE_R * Math.sin(endAngle);
      const largeArc = drawDeg > 180 ? 1 : 0;
      const pathD = `M ${PIE_CX} ${PIE_CY} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${PIE_R} ${PIE_R} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

      const showLabel = it.count > 0 && (isFull || drawDeg >= 14);
      const rLabel = isFull ? 0 : drawDeg < 28 ? PIE_R * 0.69 : PIE_R * 0.58;
      const labelX = isFull ? PIE_CX : PIE_CX + rLabel * Math.cos(midAngle);
      const labelY = isFull ? PIE_CY : PIE_CY + rLabel * Math.sin(midAngle);
      const labelSize = isFull ? 22 : drawDeg < 24 ? 14 : drawDeg < 40 ? 17 : 20;

      const pctExact = frac * 100;
      const pctLabel =
        it.count === 0
          ? '0%'
          : it.count === stats.totalPoolSize
            ? '100%'
            : pctExact < 1
              ? '<1%'
              : pctExact > 99
                ? '99%'
                : `${Math.round(pctExact)}%`;

      startAngle = endAngle;
      return {
        ...it,
        pctLabel,
        isFull,
        pathD,
        showLabel,
        labelX,
        labelY,
        labelSize,
      };
    });
  }, [stats]);

  const pctTotal =
    stats.totalPoolSize > 0
      ? Math.round((stats.learnedTotal / stats.totalPoolSize) * 100)
      : 0;

  const kanaAvgAccuracy = useMemo(() => {
    if (kanaHistory.sessions.length === 0) return null;
    const sum = kanaHistory.sessions.reduce((acc, s) => acc + s.accuracy, 0);
    return Math.round(sum / kanaHistory.sessions.length);
  }, [kanaHistory.sessions]);

  const filteredEntries = useMemo(() => {
    const list = Object.values(activeSrsMap).filter((entry) => {
      if (filter === 'all_learned') return true;
      return entry.status === filter;
    });
    const priority: Record<Exclude<WordMasteryStatus, 'unknown'>, number> = {
      trouble: 0,
      learning: 1,
      mastered: 2,
    };
    list.sort((a, b) => {
      if (priority[a.status] !== priority[b.status]) {
        return priority[a.status] - priority[b.status];
      }
      return (a.dueAtStep ?? 0) - (b.dueAtStep ?? 0);
    });
    return list;
  }, [activeSrsMap, filter]);

  const reviewQueue =
    stats.dueWordIds.length > 0 ? stats.dueWordIds : stats.practiceWordIds;

  return (
    <div className="kotobako-screen" role="dialog" aria-modal="true" aria-label="Progreso de estudio">
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        <header className="kotobako-ink-header is-progress-header">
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
            <h2 className="kotobako-ink-title">PROGRESO</h2>
            <div className="kotobako-ink-meta">
              <span>
                {stats.learnedTotal} / {stats.totalPoolSize} tarjetas vistas ({pctTotal}%)
              </span>
              <span>·</span>
              <span>Repaso SRS: {timeSrsSummary.dueCount}</span>
              <span>·</span>
              <span>En bloques: {stats.learning + stats.trouble}</span>
            </div>
          </div>

          <div className="kotobako-ink-tags">
            {activeProfile ? (
              <div className="progress-profile-switcher" ref={switcherRef}>
                <button
                  type="button"
                  className={`progress-profile-pill ${profileMenuOpen ? 'is-open' : ''}`}
                  aria-haspopup="listbox"
                  aria-expanded={profileMenuOpen}
                  title="Cambiar perfil"
                  onMouseEnter={() => soundEngine.playHover()}
                  onClick={() => {
                    soundEngine.playHover();
                    setProfileMenuOpen((prev) => !prev);
                  }}
                >
                  <HankoSeal seal={activeProfile.seal} size={26} />
                  <strong className="progress-profile-pill-name">{activeProfile.name}</strong>
                </button>

                {profileMenuOpen ? (
                  <div
                    className="progress-profile-dropdown"
                    role="listbox"
                    aria-label="Seleccionar perfil"
                  >
                    {profiles.map((profile) => {
                      const isCurrent = profile.id === activeProfile.id;
                      return (
                        <button
                          key={profile.id}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          className={`progress-profile-option ${isCurrent ? 'is-active' : ''}`}
                          onMouseEnter={() => soundEngine.playHover()}
                          onClick={() => {
                            if (!isCurrent) {
                              soundEngine.playConfirm();
                              setFilter('all_learned');
                              void onSelectProfile(profile.id);
                            } else {
                              soundEngine.playHover();
                            }
                            setProfileMenuOpen(false);
                          }}
                        >
                          <HankoSeal seal={profile.seal} size={24} />
                          <span className="progress-profile-option-name">{profile.name}</span>
                          {isCurrent ? (
                            <span className="progress-profile-option-check" aria-hidden="true">
                              ✓
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                    {profiles.length <= 1 ? (
                      <div className="progress-profile-dropdown-hint">
                        Crea más perfiles en PERFILES
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </header>

        <div className="progress-srs-layout">
          {/* Izquierda: gráfico circular sólido con conteos internos */}
          <aside className="srs-pie-card">
            <div className="srs-pie-wrap">
              <svg
                viewBox="0 0 220 220"
                className="srs-pie-svg"
                role="img"
                aria-label={`Progreso: ${stats.mastered} dominado, ${stats.learning} en proceso de aprendizaje, ${stats.trouble} difícil, ${stats.unknown} desconocido`}
              >
                {segments.map((seg) => {
                  if (seg.count <= 0) return null;
                  const onSliceClick = seg.filterId
                    ? () => {
                        soundEngine.playHover();
                        setFilter(seg.filterId!);
                      }
                    : undefined;
                  return seg.isFull ? (
                    <circle
                      key={seg.key}
                      cx={PIE_CX}
                      cy={PIE_CY}
                      r={PIE_R}
                      fill={seg.color}
                      className={seg.filterId ? 'srs-pie-wedge is-clickable' : 'srs-pie-wedge'}
                      onClick={onSliceClick}
                    >
                      <title>{`${seg.label}: ${seg.count} (${seg.pctLabel})`}</title>
                    </circle>
                  ) : (
                    <path
                      key={seg.key}
                      d={seg.pathD}
                      fill={seg.color}
                      className={seg.filterId ? 'srs-pie-wedge is-clickable' : 'srs-pie-wedge'}
                      onClick={onSliceClick}
                    >
                      <title>{`${seg.label}: ${seg.count} (${seg.pctLabel})`}</title>
                    </path>
                  );
                })}
                <circle
                  cx={PIE_CX}
                  cy={PIE_CY}
                  r={PIE_R}
                  fill="none"
                  stroke="#16191d"
                  strokeWidth="2.6"
                  pointerEvents="none"
                />
                {segments.map((seg) =>
                  seg.showLabel ? (
                    <text
                      key={`${seg.key}-label`}
                      x={seg.labelX}
                      y={seg.labelY}
                      fill="#0f1215"
                      fontSize={seg.labelSize}
                      fontWeight="800"
                      textAnchor="middle"
                      dominantBaseline="central"
                      pointerEvents="none"
                      className="srs-pie-value"
                    >
                      {seg.count}
                    </text>
                  ) : null,
                )}
              </svg>
            </div>

            <div className="srs-legend-grid">
              {segments.map((seg) =>
                seg.filterId ? (
                  <button
                    key={seg.key}
                    type="button"
                    className={`srs-legend-item is-clickable ${filter === seg.filterId ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      setFilter(seg.filterId!);
                    }}
                  >
                    <span className="srs-legend-swatch" style={{ background: seg.color }} />
                    <span className="srs-legend-label">{seg.label}</span>
                    <strong>{seg.count}</strong>
                    <small>({seg.pctLabel})</small>
                  </button>
                ) : (
                  <div key={seg.key} className="srs-legend-item">
                    <span className="srs-legend-swatch" style={{ background: seg.color }} />
                    <span className="srs-legend-label">{seg.label}</span>
                    <strong>{seg.count}</strong>
                    <small>({seg.pctLabel})</small>
                  </div>
                ),
              )}
            </div>

            <div className="srs-kana-summary">
              <span>Kana</span>
              <strong>
                {kanaHistory.sessions.length} ses.
                {kanaAvgAccuracy !== null ? ` · ${kanaAvgAccuracy}%` : ''}
              </strong>
            </div>

            <button
              type="button"
              className="kotobako-ink-btn is-primary-ink srs-launch-btn"
              disabled={timeSrsSummary.dueCount === 0 && reviewQueue.length === 0}
              onClick={() => {
                soundEngine.playConfirm();
                if (timeSrsSummary.dueCount > 0) {
                  onStartTimeSrsReview(timeSrsSummary.dueIds);
                } else {
                  onPracticeBlockPending(reviewQueue);
                }
              }}
            >
              {timeSrsSummary.dueCount > 0
                ? `Repasar SRS (${timeSrsSummary.dueCount})`
                : reviewQueue.length > 0
                  ? `Practicar en bloques (${reviewQueue.length})`
                  : 'Sin repasos pendientes'}
            </button>
            <small className="srs-cap-note">
              {stats.learnedTotal === 0
                ? 'Practica en Comenzar para iniciar tus bloques y Repaso SRS'
                : timeSrsSummary.dueCount > 0
                  ? `Próximos repasos por tiempo listos · Meta diaria: ${options.dailyReviewWords}`
                  : timeSrsSummary.totalInTimeSrs > 0
                    ? `SRS al día (${timeSrsSummary.countdownLabel}) · ${stats.learning + stats.trouble} en bloques`
                    : `0 en Repaso SRS · ${stats.learning + stats.trouble} en bloques (meta ${options.dailyReviewWords})`}
            </small>
          </aside>

          {/* Derecha: lista filtrable */}
          <section className="srs-list-panel">
            <div className="srs-filter-tabs" role="tablist" aria-label="Filtrar tarjetas por dominio">
              {(
                [
                  ['all_learned', `Todas (${stats.learnedTotal})`],
                  ['trouble', `Difícil (${stats.trouble})`],
                  ['learning', `Aprendiendo (${stats.learning})`],
                  ['mastered', `Dominado (${stats.mastered})`],
                ] as [FilterTab, string][]
              ).map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  className={`srs-filter-btn ${filter === id ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.playHover();
                    setFilter(id);
                  }}
                >
                  {text}
                </button>
              ))}
            </div>

            <div className="srs-word-list">
              {filteredEntries.length === 0 ? (
                <div className="srs-empty-list">
                  <p>
                    {stats.learnedTotal === 0
                      ? 'Todavía no practicaste tarjetas con este perfil. Entra en «COMENZAR» para llenar tu gráfico de progreso y activar el repaso espaciado.'
                      : 'No hay tarjetas en esta categoría por ahora.'}
                  </p>
                </div>
              ) : (
                filteredEntries.map((entry) => {
                  const w = cardMap.get(entry.wordId);
                  if (!w) return null;
                  const meta = STATUS_META[entry.status];
                  return (
                    <div key={entry.wordId} className="srs-word-row">
                      <div className="srs-word-main">
                        <span className="srs-word-kanji" lang="ja">
                          {w.kanji}
                        </span>
                        <div className="srs-word-text">
                          <strong>
                            {w.kana} · {w.meaningEs}
                          </strong>
                          <small>
                            Palabra {entry.wordModeLevel ?? 0}/5
                            {hasSentenceContext(w) ? ` · Oración ${entry.sentenceModeLevel ?? 0}/5` : ''}
                            {' · '}
                            {formatReviewDueLabel(entry, currentStudyStep, true)}
                            {entry.status === 'mastered' && (entry.masteredFailCount ?? 0) > 0
                              ? ` (fallos: ${entry.masteredFailCount}/3)`
                              : ''}
                          </small>
                        </div>
                      </div>
                      <div className="srs-word-right">
                        <span className={`srs-status-badge ${meta.cls}`}>{meta.label}</span>
                        <AudioSpeakButton
                          className="srs-audio-btn"
                          title="Escuchar pronunciación"
                          onClick={() =>
                            soundEngine.playWordAudio(w.kana, w.customAudioDataUrl)
                          }
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
