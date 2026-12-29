import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import type { PracticeCard } from '../../types/app';
import { KanjiSummaryView } from './KanjiSummaryView';

const SAMPLE_DECK: PracticeCard[] = [
  {
    id: 'k1',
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
    id: 'k2',
    rank: 2,
    sourceGroup: 'core200',
    kana: 'たべる',
    kanji: '食べる',
    commonKanji: true,
    romajiHints: ['taberu'],
    meaningEs: 'comer',
    category: 'Verbos',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
  },
];

const meta: Meta<typeof KanjiSummaryView> = {
  title: 'Features/Kanji/KanjiSummaryView',
  component: KanjiSummaryView,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ minHeight: '600px', padding: '24px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    activeDeckName: 'Mazo integrado',
    deck: SAMPLE_DECK,
    onClose: fn(),
    onBackToSetup: fn(),
    onRetry: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof KanjiSummaryView>;

export const PerfectSession: Story = {
  args: {
    wordsCompletedCount: 2,
    kanjisDrawnCount: 2,
    bestStreak: 2,
    missedCards: [],
  },
};

export const WithMissedCards: Story = {
  args: {
    wordsCompletedCount: 1,
    kanjisDrawnCount: 1,
    bestStreak: 1,
    missedCards: [SAMPLE_DECK[1]],
  },
};
