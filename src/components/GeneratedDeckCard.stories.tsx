import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import type { ParsedSubtitleDeckResult } from '../core/subtitleDeckGenerator';
import { GeneratedDeckCard } from './GeneratedDeckCard';

const SAMPLE_PARSED: ParsedSubtitleDeckResult = {
  deckName: 'Anime Ep. 1 — Café de la mañana',
  deckIdSeed: 'story_sub_1',
  excludedMasteredCount: 2,
  cards: [
    {
      id: 'sc-1',
      rank: 1,
      sourceGroup: 'custom',
      kanji: '朝ご飯',
      kana: 'あさごはん',
      commonKanji: true,
      romajiHints: ['asagohan'],
      meaningEs: 'desayuno',
      category: 'Comida',
      script: 'hiragana',
      wordKind: 'concrete',
      usualKana: false,
      contextBeforeJa: '',
      contextAfterJa: '',
      contextEs: 'Hoy comí un desayuno delicioso.',
      fullSentenceJa: '{今日|きょう}はおいしい{朝ご飯|あさごはん}を{食|た}べた。',
      fullSentenceEs: 'Hoy comí un desayuno delicioso.',
    },
    {
      id: 'sc-2',
      rank: 2,
      sourceGroup: 'custom',
      kanji: '駅',
      kana: 'えき',
      commonKanji: true,
      romajiHints: ['eki'],
      meaningEs: 'estación',
      category: 'Lugares',
      script: 'hiragana',
      wordKind: 'concrete',
      usualKana: false,
      contextBeforeJa: '',
      contextAfterJa: '',
      contextEs: 'Vamos hacia la estación.',
      fullSentenceJa: '{駅|えき}へ{行|い}きましょう。',
      fullSentenceEs: 'Vamos hacia la estación.',
    },
  ],
  grammarPoints: [
    {
      id: 'sg-1',
      category: 'verbos_tiempos',
      badge: '〜ましょう',
      title: 'Propuesta cortés',
      summaryEs: 'Invita a hacer algo juntos.',
      formula: [{ text: 'V-ます → 〜ましょう', highlight: true }],
      explanationEs: 'Se usa para proponer una acción al interlocutor.',
      examples: [],
      deckMatchRegex: 'ましょう',
      isCustomDeckPoint: true,
    },
  ],
};

const ALL_MASTERED_PARSED: ParsedSubtitleDeckResult = {
  deckName: 'Sin palabras nuevas',
  deckIdSeed: 'story_sub_empty',
  excludedMasteredCount: 5,
  cards: [],
  grammarPoints: [],
};

const meta = {
  title: 'Atomics/GeneratedDeckCard',
  component: GeneratedDeckCard,
  tags: ['autodocs'],
  args: {
    parsed: SAMPLE_PARSED,
    onSaveDeck: fn(async () => undefined),
    onPracticeDeck: fn(async () => undefined),
  },
} satisfies Meta<typeof GeneratedDeckCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DefaultWithGrammar: Story = {};

export const CompactMode: Story = {
  args: {
    compact: true,
  },
};

export const AllMasteredEmptyState: Story = {
  args: {
    parsed: ALL_MASTERED_PARSED,
  },
};
