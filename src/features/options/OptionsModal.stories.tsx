import React, { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_OPTIONS } from '../../core/storage';
import type { AppOptions } from '../../types/app';
import { OptionsModal, type OptionsModalProps } from './OptionsModal';

const InteractiveOptionsModal: React.FC<OptionsModalProps> = (props) => {
  const [opts, setOpts] = useState<AppOptions>(props.options);
  return (
    <OptionsModal
      {...props}
      options={opts}
      onChange={(next) => {
        setOpts(next);
        props.onChange(next);
      }}
    />
  );
};

const meta: Meta<typeof OptionsModal> = {
  title: 'Features/Options/OptionsModal',
  component: InteractiveOptionsModal,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ minHeight: '720px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    options: { ...DEFAULT_OPTIONS },
    onChange: fn(),
    onClose: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof OptionsModal>;

export const AudioChapter: Story = {
  args: {
    initialChapter: 'audio',
  },
};

export const ControlsChapter: Story = {
  args: {
    initialChapter: 'controls',
  },
};

export const DifficultyChapter: Story = {
  args: {
    initialChapter: 'difficulty',
  },
};

export const ScreenChapter: Story = {
  args: {
    initialChapter: 'screen',
  },
};

export const PreferencesChapter: Story = {
  args: {
    initialChapter: 'preferences',
  },
};

export const PixelTheme: Story = {
  args: {
    initialChapter: 'preferences',
    options: { ...DEFAULT_OPTIONS, visualTheme: 'pixel' },
  },
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-pixel" style={{ minHeight: '720px' }}>
        <Story />
      </div>
    ),
  ],
};
