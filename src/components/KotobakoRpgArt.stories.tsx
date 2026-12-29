import type { Meta, StoryObj } from '@storybook/react';
import { KOTOBAKO_WORDS } from '../data/kotobakoWords';
import { KotobakoRpgArt } from './KotobakoRpgArt';

const PROCEDURAL_WORD = KOTOBAKO_WORDS[0];
const STATIC_MIZU_WORD = {
  ...KOTOBAKO_WORDS[0],
  id: 'ex_mizu',
  kanji: '水',
  kana: 'みず',
  meaningEs: 'agua',
};

const meta = {
  title: 'Visuals/KotobakoRpgArt',
  component: KotobakoRpgArt,
  tags: ['autodocs'],
  args: {
    word: PROCEDURAL_WORD,
    compact: false,
  },
} satisfies Meta<typeof KotobakoRpgArt>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ProceduralPixelArt: Story = {};

export const CompactPixelArt: Story = {
  args: {
    compact: true,
  },
};

export const StaticPngAsset: Story = {
  args: {
    word: STATIC_MIZU_WORD,
  },
};
