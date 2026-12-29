import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import type { MasteryStats, TimeSrsSummary } from '../../core/srs';
import { ProgressPiePanel } from './ProgressPiePanel';
import { computeProgressPieSegments } from './progressUtils';

const BALANCED_STATS: MasteryStats = {
  mastered: 64,
  learning: 42,
  trouble: 18,
  unknown: 76,
  learnedTotal: 124,
  totalPoolSize: 200,
  dueNow: 2,
  dueWordIds: ['w1', 'w2'],
  practiceWordIds: ['w3'],
};

const ALL_MASTERED_STATS: MasteryStats = {
  mastered: 200,
  learning: 0,
  trouble: 0,
  unknown: 0,
  learnedTotal: 200,
  totalPoolSize: 200,
  dueNow: 0,
  dueWordIds: [],
  practiceWordIds: [],
};

const EMPTY_STATS: MasteryStats = {
  mastered: 0,
  learning: 0,
  trouble: 0,
  unknown: 200,
  learnedTotal: 0,
  totalPoolSize: 200,
  dueNow: 0,
  dueWordIds: [],
  practiceWordIds: [],
};

const IDLE_TIME_SRS: TimeSrsSummary = {
  dueCount: 0,
  dueIds: [],
  totalInTimeSrs: 0,
  nextDueAtMs: null,
  countdownLabel: '',
};

const meta: Meta<typeof ProgressPiePanel> = {
  title: 'Features/Progress/ProgressPiePanel',
  component: ProgressPiePanel,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ padding: '24px', maxWidth: '420px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    filter: 'all_learned',
    dailyReviewWords: 20,
    onSelectFilter: fn(),
    onStartTimeSrsReview: fn(),
    onPracticeBlockPending: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof ProgressPiePanel>;

export const BalancedProgress: Story = {
  args: {
    stats: BALANCED_STATS,
    segments: computeProgressPieSegments(BALANCED_STATS),
    kanaSessionsCount: 5,
    kanaAvgAccuracy: 92,
    timeSrsSummary: {
      ...IDLE_TIME_SRS,
      dueCount: 3,
      dueIds: ['w1', 'w2', 'w3'],
      totalInTimeSrs: 24,
    },
    reviewQueue: ['w1', 'w2'],
  },
};

export const AllMastered: Story = {
  args: {
    stats: ALL_MASTERED_STATS,
    segments: computeProgressPieSegments(ALL_MASTERED_STATS),
    kanaSessionsCount: 12,
    kanaAvgAccuracy: 99,
    timeSrsSummary: { ...IDLE_TIME_SRS, totalInTimeSrs: 200, countdownLabel: 'en 2d' },
    reviewQueue: [],
  },
};

export const EmptyProfile: Story = {
  args: {
    stats: EMPTY_STATS,
    segments: computeProgressPieSegments(EMPTY_STATS),
    kanaSessionsCount: 0,
    kanaAvgAccuracy: null,
    timeSrsSummary: IDLE_TIME_SRS,
    reviewQueue: [],
  },
};
