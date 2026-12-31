import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioSpeakButton } from '../../components/AudioIcon';
import { HankoSeal } from '../../components/HankoSeal';
import { soundEngine } from '../../core/audio';
import { hasSentenceContext } from '../../core/japaneseInput';
import { computeMasteryStats, computeTimeSrsSummary, formatReviewDueLabel } from '../../core/srs';
import { loadKanaHistory, loadKanjiProgress } from '../../core/storage';
import type {
  AppOptions,
  CustomDeck,
  KanaHistoryState,
  KanjiProgressState,
  PracticeCard,
  Profile,
  SrsProgressMap,
} from '../../types/app';
import { ProgressPiePanel } from './ProgressPiePanel';
import {
  STATUS_META,
  computeProgressPieSegments,
  filterAndSortSrsEntries,
  type FilterTab,
} from './progressUtils';

export interface ProgressModalProps {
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
  const [kanjiProgress, setKanjiProgress] = useState<KanjiProgressState | null>(null);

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
    loadKanjiProgress(activeProfile?.id)
      .then((kp) => {
        if (!cancelled) setKanjiProgress(kp);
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

  const activeSrsMap = useMemo(() => {
    const srsMap = activeProfile?.srsMap;
    if (!srsMap) return {} as SrsProgressMap;
    const filtered: SrsProgressMap = {};
    for (const [key, entry] of Object.entries(srsMap)) {
      if (cardMap.has(entry.wordId)) {
        filtered[key] = entry;
      }
    }
    return filtered;
  }, [activeProfile?.srsMap, cardMap]);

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

  const segments = useMemo(() => computeProgressPieSegments(stats), [stats]);

  const pctTotalLabel = (() => {
    if (stats.totalPoolSize <= 0 || stats.learnedTotal <= 0) return '0%';
    if (stats.learnedTotal >= stats.totalPoolSize) return '100%';
    const pctExact = (stats.learnedTotal / stats.totalPoolSize) * 100;
    if (pctExact < 1) return '<1%';
    if (pctExact > 99) return '99%';
    return `${Math.round(pctExact)}%`;
  })();

  const kanaAvgAccuracy = useMemo(() => {
    if (kanaHistory.sessions.length === 0) return null;
    const sum = kanaHistory.sessions.reduce((acc, s) => acc + s.accuracy, 0);
    return Math.round(sum / kanaHistory.sessions.length);
  }, [kanaHistory.sessions]);

  const filteredEntries = useMemo(
    () => filterAndSortSrsEntries(activeSrsMap, filter),
    [activeSrsMap, filter],
  );

  const reviewQueue = stats.dueWordIds.length > 0 ? stats.dueWordIds : stats.practiceWordIds;

  return (
    <div
      className="kotobako-screen is-framed-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Progreso de estudio"
    >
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
                {stats.learnedTotal} / {stats.totalPoolSize} tarjetas vistas ({pctTotalLabel})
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
          <ProgressPiePanel
            stats={stats}
            segments={segments}
            filter={filter}
            kanaSessionsCount={kanaHistory.sessions.length}
            kanaAvgAccuracy={kanaAvgAccuracy}
            kanjiProgress={kanjiProgress}
            timeSrsSummary={timeSrsSummary}
            reviewQueue={reviewQueue}
            dailyReviewWords={options.dailyReviewWords}
            onSelectFilter={setFilter}
            onStartTimeSrsReview={onStartTimeSrsReview}
            onPracticeBlockPending={onPracticeBlockPending}
          />

          <section className="srs-list-panel">
            <div
              className="srs-filter-tabs"
              role="tablist"
              aria-label="Filtrar tarjetas por dominio"
            >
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
                            {(entry.wordModeLevel ?? 0) === 0 && entry.wordIntroSeen
                              ? 'Intro vista (0/5)'
                              : `Palabra ${entry.wordModeLevel ?? 0}/5`}
                            {hasSentenceContext(w)
                              ? (entry.sentenceModeLevel ?? 0) === 0 && entry.sentenceIntroSeen
                                ? ' · Oración intro (0/5)'
                                : ` · Oración ${entry.sentenceModeLevel ?? 0}/5`
                              : ''}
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
                          onClick={() => soundEngine.playWordAudio(w.kana, w.customAudioDataUrl)}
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
