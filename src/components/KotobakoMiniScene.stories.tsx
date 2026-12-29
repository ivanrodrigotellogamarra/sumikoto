import type { Meta, StoryObj } from '@storybook/react';
import { KOTOBAKO_WORDS } from '../data/kotobakoWords';
import { KotobakoMiniScene } from './KotobakoMiniScene';

const SAMPLE_WORDS = [KOTOBAKO_WORDS[0], KOTOBAKO_WORDS[1], KOTOBAKO_WORDS[2], KOTOBAKO_WORDS[3]];

const meta = {
  title: 'Visuals/KotobakoMiniScene',
  component: KotobakoMiniScene,
  tags: ['autodocs'],
  args: {
    word: KOTOBAKO_WORDS[0],
    compact: false,
  },
} satisfies Meta<typeof KotobakoMiniScene>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Compact: Story = {
  args: {
    compact: true,
  },
};

export const Gallery: Story = {
  render: () => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(180px, 240px))',
        gap: 16,
      }}
    >
      {SAMPLE_WORDS.map((word) => (
        <div key={word.id} style={{ textAlign: 'center' }}>
          <KotobakoMiniScene word={word} compact />
          <div style={{ fontSize: 13, marginTop: 4 }}>
            <strong lang="ja">{word.kanji}</strong> · {word.meaningEs}
          </div>
        </div>
      ))}
    </div>
  ),
};
