import type { Meta, StoryObj } from '@storybook/react';
import { SakuraCanvas } from './SakuraCanvas';

const meta = {
  title: 'Atomics/SakuraCanvas',
  component: SakuraCanvas,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div
        style={{
          position: 'relative',
          height: 240,
          overflow: 'hidden',
          borderRadius: 10,
          background: '#1a2035',
        }}
      >
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SakuraCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {
  args: {
    intensity: 'normal',
    targetFps: 60,
    lightEffects: true,
  },
};

export const Soft: Story = {
  args: {
    intensity: 'soft',
  },
};

export const Off: Story = {
  args: {
    intensity: 'off',
  },
};

export const LowLightEffects: Story = {
  args: {
    intensity: 'normal',
    lightEffects: false,
  },
};
