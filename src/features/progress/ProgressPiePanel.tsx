import React from 'react';
import { soundEngine } from '../../core/audio';
import type { MasteryStats, TimeSrsSummary } from '../../core/srs';
import type { DailyReviewCount, KanjiPracticeMode, KanjiProgressState } from '../../types/app';
import { PIE_CX, PIE_CY, PIE_R, type FilterTab, type ProgressPieSegment } from './progressUtils';

const KANJI_MODE_LABELS: Record<KanjiPracticeMode, string> = {
  single: '1 kanji',
  word: 'Palabra',
  sentence: 'Oración',
};

export interface ProgressPiePanelProps {
  stats: MasteryStats;
  segments: ProgressPieSegment[];
  filter: FilterTab;
  kanaSessionsCount: number;
  kanaAvgAccuracy: number | null;
  kanjiProgress?: KanjiProgressState | null;
  timeSrsSummary: TimeSrsSummary;
  reviewQueue: string[];
  dailyReviewWords: DailyReviewCount;
  onSelectFilter: (filter: FilterTab) => void;
  onStartTimeSrsReview: (dueWordIds: string[]) => void;
  onPracticeBlockPending: (wordIds: string[]) => void;
}

export const ProgressPiePanel: React.FC<ProgressPiePanelProps> = ({
  stats,
  segments,
  filter,
  kanaSessionsCount,
  kanaAvgAccuracy,
  kanjiProgress = null,
  timeSrsSummary,
  reviewQueue,
  dailyReviewWords,
  onSelectFilter,
  onStartTimeSrsReview,
  onPracticeBlockPending,
}) => {
  const kanjiModes = (['single', 'word', 'sentence'] as KanjiPracticeMode[])
    .map((mode) => ({ mode, data: kanjiProgress?.byMode?.[mode] }))
    .filter(
      (entry): entry is { mode: KanjiPracticeMode; data: NonNullable<typeof entry.data> } =>
        Boolean(entry.data && (entry.data.wordsCompleted > 0 || entry.data.sessionsCompleted > 0)),
    );

  return (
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
                onSelectFilter(seg.filterId!);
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
              onSelectFilter(seg.filterId!);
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
        {kanaSessionsCount} ses.
        {kanaAvgAccuracy !== null ? ` · ${kanaAvgAccuracy}%` : ''}
      </strong>
    </div>

    {kanjiProgress ? (
      <div className="srs-kanji-summary">
        <div className="srs-kanji-summary-head">
          <span>Kanji</span>
          <strong>
            {kanjiProgress.masteredWordIds.length} pal. · {kanjiProgress.sessionsCompleted} ses.
          </strong>
        </div>
        {kanjiModes.length > 0 ? (
          <div className="srs-kanji-mode-row">
            {kanjiModes.map(({ mode, data }) => (
              <span
                key={mode}
                className="srs-kanji-mode-chip"
                title={`${KANJI_MODE_LABELS[mode]}: ${data.kanjisDrawn} kanji trazados · mejor racha ${data.bestStreak}`}
              >
                {KANJI_MODE_LABELS[mode]}: {data.wordsCompleted}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    ) : null}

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
          ? `Próximos repasos por tiempo listos · Meta diaria: ${dailyReviewWords}`
          : timeSrsSummary.totalInTimeSrs > 0
            ? `SRS al día (${timeSrsSummary.countdownLabel}) · ${stats.learning + stats.trouble} en bloques`
            : `0 en Repaso SRS (suben tras Nivel 5 ×3) · ${stats.learning + stats.trouble} en bloques (meta ${dailyReviewWords})`}
    </small>
  </aside>
  );
};
