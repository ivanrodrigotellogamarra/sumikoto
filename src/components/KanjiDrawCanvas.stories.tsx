import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_OPTIONS } from '../core/storage';
import { KanjiDrawCanvas } from './KanjiDrawCanvas';

const meta = {
  title: 'Interactive/KanjiDrawCanvas',
  component: KanjiDrawCanvas,
  tags: ['autodocs'],
  args: {
    expectedKanji: '水',
    disabled: false,
    resetKey: 'story-1',
    isPixel: false,
    tabletUsePressure: true,
    tabletPressureSensitivity: 5,
    tabletStrokeWidth: 5,
    tabletSmoothing: 4,
    tabletBindings: DEFAULT_OPTIONS.tabletBindings,
    onRecognized: fn(),
    onSkip: fn(),
    statusHint: '4 trazos · agua',
  },
} satisfies Meta<typeof KanjiDrawCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const PixelMode: Story = {
  args: {
    isPixel: true,
    resetKey: 'story-pixel',
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
    resetKey: 'story-disabled',
  },
};
