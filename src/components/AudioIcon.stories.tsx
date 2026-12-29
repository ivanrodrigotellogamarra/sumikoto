import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { AudioSpeakButton } from './AudioIcon';

const meta = {
  title: 'Atomics/AudioSpeakButton',
  component: AudioSpeakButton,
  tags: ['autodocs'],
  args: {
    onClick: fn(),
  },
} satisfies Meta<typeof AudioSpeakButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    title: 'Escuchar pronunciación',
  },
};

export const WithTextLabel: Story = {
  args: {
    title: 'Reproducir ejemplo',
    children: <span style={{ marginLeft: 6 }}>Escuchar</span>,
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
    title: 'Audio no disponible',
  },
};
