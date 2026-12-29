import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_OPTIONS } from '../../core/storage';
import type { Profile, WordSrsEntry } from '../../types/app';
import { SrsStatusModal } from './SrsStatusModal';

const NOW_ISO = '2026-01-01T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

function makeEntry(overrides: Partial<WordSrsEntry> & { wordId: string }): WordSrsEntry {
  return {
    status: 'learning',
    box: 2,
    streak: 2,
    correctCount: 2,
    wrongCount: 0,
    discoveredInGame: true,
    lastReviewedAt: NOW_ISO,
    nextReviewAt: NOW_ISO,
    cardInterval: 6,
    dueAtStep: 6,
    difficulty: 0.45,
    lapses: 0,
    cleanStreak: 2,
    srsLevel: 2,
    wordModeLevel: 2,
    sentenceModeLevel: 0,
    wordInterval: 6,
    wordDueAtStep: 6,
    wordZeroFails: 0,
    sentenceZeroFails: 0,
    masteredFailCount: 0,
    wordMaxClears: 0,
    sentenceMaxClears: 0,
    wordTimeSrs: false,
    sentenceTimeSrs: false,
    timeSrsStage: 0,
    timeSrsFailCount: 0,
    wordIntroSeen: true,
    sentenceIntroSeen: false,
    ...overrides,
  };
}

const PROFILE_IN_BLOCKS: Profile = {
  id: 'p-1',
  name: 'Akira',
  seal: { glyph: '墨', color: '#c43b2b' },
  createdAt: NOW_ISO,
  lastStudiedAt: NOW_ISO,
  learnedWords: ['w1', 'w2'],
  activeDeckId: 'builtin',
  srsMap: {
    w1: makeEntry({ wordId: 'w1', status: 'learning' }),
    w2: makeEntry({ wordId: 'w2', status: 'trouble' }),
  },
};

const PROFILE_GRADUATED: Profile = {
  ...PROFILE_IN_BLOCKS,
  srsMap: {
    w1: makeEntry({
      wordId: 'w1',
      status: 'mastered',
      wordTimeSrs: true,
      timeSrsDueAt: new Date(NOW_MS + 6 * 3_600_000).toISOString(),
    }),
    w2: makeEntry({
      wordId: 'w2',
      status: 'mastered',
      wordTimeSrs: true,
      timeSrsDueAt: new Date(NOW_MS + 24 * 3_600_000).toISOString(),
    }),
    w3: makeEntry({ wordId: 'w3', status: 'learning' }),
  },
};

const CARD_IDS = new Set(['w1', 'w2', 'w3']);

const meta = {
  title: 'Modals/SrsStatusModal',
  component: SrsStatusModal,
  tags: ['autodocs'],
  args: {
    allProfileCardIds: CARD_IDS,
    nowTick: NOW_MS,
    options: DEFAULT_OPTIONS,
    onGoPractice: fn(),
    onGoProgress: fn(),
    onClose: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ position: 'relative', height: 620, overflow: 'hidden', borderRadius: 12 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SrsStatusModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoGraduatedCards: Story = {
  args: {
    activeProfile: PROFILE_IN_BLOCKS,
  },
};

export const UpToDateWithCountdown: Story = {
  args: {
    activeProfile: PROFILE_GRADUATED,
  },
};

export const PixelTheme: Story = {
  args: {
    activeProfile: PROFILE_GRADUATED,
    options: {
      ...DEFAULT_OPTIONS,
      visualTheme: 'pixel',
    },
  },
};
