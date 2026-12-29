import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import type { PracticeCard } from '../../types/app';
import { PracticeSummaryView } from './PracticeSummaryView';

const SKIPPED_CARDS: PracticeCard[] = [
  {
    id: 'w1',
    rank: 1,
    sourceGroup: 'core200',
    kana: 'みず',
    kanji: '水',
    commonKanji: true,
    romajiHints: ['mizu'],
    meaningEs: 'agua',
    category: 'Naturaleza',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
  },
  {
    id: 'w2',
    rank: 2,
    sourceGroup: 'core200',
    kana: 'ひ',
    kanji: '火',
    commonKanji: true,
    romajiHints: ['hi'],
    meaningEs: 'fuego',
    category: 'Naturaleza',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
  },
];

const meta: Meta<typeof PracticeSummaryView> = {
  title: 'Features/Practice/PracticeSummaryView',
  component: PracticeSummaryView,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ padding: '24px' }}>
        <div className="kotobako-scroll-safe">
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    isClozeMode: false,
    isSentenceMode: false,
    isPixel: false,
    activeDeckName: 'Mazo integrado',
    isAdaptiveMode: false,
    correctCount: 8,
    sessionStepsDone: 10,
    deckLength: 10,
    bestStreak: 5,
    skippedCards: [],
    onSwitchToWordMode: fn(),
    onOpenSelector: fn(),
    onPracticeSequential: fn(),
    onClose: fn(),
    onPracticeAgain: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof PracticeSummaryView>;

export const RoundDoneWithSkipped: Story = {
  args: {
    variant: 'round_done',
    skippedCards: SKIPPED_CARDS,
  },
};

export const PerfectRound: Story = {
  args: {
    variant: 'round_done',
    correctCount: 10,
    bestStreak: 10,
    skippedCards: [],
  },
};

export const AdaptiveComplete: Story = {
  args: {
    variant: 'adaptive_complete',
    isAdaptiveMode: true,
  },
};

export const EmptyDeck: Story = {
  args: {
    variant: 'empty',
    isClozeMode: true,
    deckLength: 0,
  },
};
