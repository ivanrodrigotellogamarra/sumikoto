import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_OPTIONS } from '../core/storage';
import { KOTOBAKO_WORDS } from '../data/kotobakoWords';
import type { AppOptions, PracticeCard, SrsProgressMap, WordSrsEntry } from '../types/app';
import { PracticeCardSelector } from './PracticeCardSelector';

const SAMPLE_CARDS = KOTOBAKO_WORDS.slice(0, 12) as PracticeCard[];
const NOW_ISO = '2026-01-01T12:00:00.000Z';

function makeEntry(overrides: Partial<WordSrsEntry> & { wordId: string }): WordSrsEntry {
  return {
    status: 'learning',
    box: 2,
    streak: 1,
    correctCount: 2,
    wrongCount: 0,
    discoveredInGame: true,
    lastReviewedAt: NOW_ISO,
    nextReviewAt: NOW_ISO,
    cardInterval: 6,
    dueAtStep: 6,
    difficulty: 0.45,
    lapses: 0,
    cleanStreak: 1,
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

const SAMPLE_SRS_MAP: SrsProgressMap = {
  [SAMPLE_CARDS[0].id]: makeEntry({ wordId: SAMPLE_CARDS[0].id, status: 'mastered' }),
  [SAMPLE_CARDS[1].id]: makeEntry({ wordId: SAMPLE_CARDS[1].id, status: 'trouble' }),
  [SAMPLE_CARDS[2].id]: makeEntry({ wordId: SAMPLE_CARDS[2].id, status: 'learning' }),
};

const meta = {
  title: 'Interactive/PracticeCardSelector',
  component: PracticeCardSelector,
  tags: ['autodocs'],
  args: {
    cards: SAMPLE_CARDS,
    customDecks: [],
    activeDeckId: 'builtin',
    selectedIds: [],
    learnedWordIds: [SAMPLE_CARDS[0].id, SAMPLE_CARDS[2].id],
    srsMap: SAMPLE_SRS_MAP,
    options: DEFAULT_OPTIONS,
    defaultDeckCount: SAMPLE_CARDS.length,
    onChangeDeckId: fn(),
    onChangePracticeMode: fn(),
    onChangeOrderMode: fn(),
    onChangeSelectedIds: fn(),
    onStartPractice: fn(),
  },
  render: function RenderSelector(args) {
    const [selectedIds, setSelectedIds] = useState<string[]>(args.selectedIds);
    const [activeDeckId, setActiveDeckId] = useState<string>(args.activeDeckId);
    const [options, setOptions] = useState<AppOptions>(args.options);

    return (
      <PracticeCardSelector
        {...args}
        selectedIds={selectedIds}
        activeDeckId={activeDeckId}
        options={options}
        onChangeDeckId={(id) => {
          setActiveDeckId(id);
          args.onChangeDeckId(id);
        }}
        onChangePracticeMode={(mode) => {
          setOptions((prev) => ({ ...prev, practiceMode: mode }));
          args.onChangePracticeMode(mode);
        }}
        onChangeOrderMode={(order) => {
          setOptions((prev) => ({ ...prev, orderMode: order }));
          args.onChangeOrderMode(order);
        }}
        onChangeSelectedIds={(next) => {
          setSelectedIds(next);
          args.onChangeSelectedIds(next);
        }}
      />
    );
  },
} satisfies Meta<typeof PracticeCardSelector>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DefaultAdaptive: Story = {};

export const WithPreselectedCards: Story = {
  args: {
    selectedIds: [SAMPLE_CARDS[0].id, SAMPLE_CARDS[1].id, SAMPLE_CARDS[3].id],
  },
};

export const SentenceMode: Story = {
  args: {
    options: {
      ...DEFAULT_OPTIONS,
      practiceMode: 'sentence',
      orderMode: 'sequential',
    },
  },
};
