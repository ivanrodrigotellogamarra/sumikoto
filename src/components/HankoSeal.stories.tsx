import type { Meta, StoryObj } from '@storybook/react';
import { HankoSeal } from './HankoSeal';

const meta = {
  title: 'Atomics/HankoSeal',
  component: HankoSeal,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: { type: 'range', min: 24, max: 96, step: 2 },
    },
  },
} satisfies Meta<typeof HankoSeal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    seal: { glyph: '墨', color: '#c43b2b' },
    size: 42,
  },
};

export const LargeIndigo: Story = {
  args: {
    seal: { glyph: '語', color: '#2b4c7e' },
    size: 64,
  },
};

export const CompactGold: Story = {
  args: {
    seal: { glyph: '漢', color: '#b58428' },
    size: 28,
  },
};
