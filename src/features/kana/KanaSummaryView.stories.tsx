import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import type { KanaQuizItem } from '../../data/kanaData';
import { KanaSummaryView } from './KanaSummaryView';
import { computeKanaSummaryStats, type SessionSnapshot } from './kanaUtils';

const ITEM_A: KanaQuizItem = {
  itemKey: 'hiragana:a',
  char: 'あ',
  script: 'hiragana',
  def: { id: 'a', hiragana: 'あ', katakana: 'ア', romaji: 'a', accepted: ['a'] },
};

const ITEM_KI: KanaQuizItem = {
  itemKey: 'hiragana:ki',
  char: 'き',
  script: 'hiragana',
  def: { id: 'ki', hiragana: 'き', katakana: 'キ', romaji: 'ki', accepted: ['ki'] },
};

const ITEM_SU: KanaQuizItem = {
  itemKey: 'katakana:su',
  char: 'ス',
  script: 'katakana',
  def: { id: 'su', hiragana: 'す', katakana: 'ス', romaji: 'su', accepted: ['su'] },
};

const COMPLETED_SESSION: SessionSnapshot = {
  initialItems: [ITEM_A, ITEM_KI, ITEM_SU],
  queue: [ITEM_A, ITEM_KI, ITEM_SU],
  cursor: 3,
  trail: [],
  answeredKeys: ['hiragana:a', 'hiragana:ki', 'katakana:su'],
  masteredKeys: ['hiragana:a', 'hiragana:ki'],
  wrongKeys: ['katakana:su'],
  responseTimesMs: { 'hiragana:a': 750, 'hiragana:ki': 1200, 'katakana:su': 2800 },
  elapsedMs: 14_200,
  script: 'both',
  isRetrySubset: false,
};

const PERFECT_SESSION: SessionSnapshot = {
  ...COMPLETED_SESSION,
  masteredKeys: ['hiragana:a', 'hiragana:ki', 'katakana:su'],
  wrongKeys: [],
};

const UNFINISHED_SESSION: SessionSnapshot = {
  ...COMPLETED_SESSION,
  cursor: 1,
  answeredKeys: ['hiragana:a'],
  masteredKeys: ['hiragana:a'],
  wrongKeys: [],
  responseTimesMs: { 'hiragana:a': 900 },
  elapsedMs: 5_000,
};

const meta: Meta<typeof KanaSummaryView> = {
  title: 'Features/Kana/KanaSummaryView',
  component: KanaSummaryView,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ minHeight: '600px', padding: '24px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    showAllTimes: false,
    onToggleShowAllTimes: fn(),
    onRestart: fn(),
    onRetryWrong: fn(),
    onKeepGoing: fn(),
    onBackToSetup: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof KanaSummaryView>;

export const CompletedWithMistakes: Story = {
  args: {
    session: COMPLETED_SESSION,
    summaryMode: 'completed',
    summaryStats: computeKanaSummaryStats(COMPLETED_SESSION, 'completed'),
  },
};

export const PerfectSession: Story = {
  args: {
    session: PERFECT_SESSION,
    summaryMode: 'completed',
    summaryStats: computeKanaSummaryStats(PERFECT_SESSION, 'completed'),
  },
};

export const UnfinishedPaused: Story = {
  args: {
    session: UNFINISHED_SESSION,
    summaryMode: 'unfinished',
    summaryStats: computeKanaSummaryStats(UNFINISHED_SESSION, 'unfinished'),
  },
};
