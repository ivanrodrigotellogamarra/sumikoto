import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_OPTIONS } from '../core/storage';
import { TabletPad } from './TabletPad';

const meta = {
  title: 'Interactive/TabletPad',
  component: TabletPad,
  tags: ['autodocs'],
  args: {
    targetScript: 'hiragana',
    hasAnswerText: false,
    disabled: false,
    tabletUsePressure: true,
    tabletPressureSensitivity: 5,
    tabletStrokeWidth: 5,
    tabletSmoothing: 4,
    tabletBindings: DEFAULT_OPTIONS.tabletBindings,
    onConfirmText: fn(),
    onSubmitAnswer: fn(),
    onBackspaceChar: fn(),
    onClearAnswer: fn(),
    onSkip: fn(),
    resetKey: 'story-pad-1',
    placeholder: 'Escribe en hiragana aquí',
    chalkMode: false,
  },
} satisfies Meta<typeof TabletPad>;

export default meta;
type Story = StoryObj<typeof meta>;

export const HiraganaDefault: Story = {};

export const ChalkMode: Story = {
  args: {
    chalkMode: true,
    hasAnswerText: true,
    resetKey: 'story-pad-chalk',
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
    resetKey: 'story-pad-disabled',
  },
};
