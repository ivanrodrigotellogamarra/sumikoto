import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { AiChatHero } from './AiChatHero';

const meta: Meta<typeof AiChatHero> = {
  title: 'Features/AiPractice/AiChatHero',
  component: AiChatHero,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ minHeight: '420px', padding: '24px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    subtitleNode: '今日は何を練習しましょうか？',
    composer: (
      <div
        className="ai-pill-composer"
        style={{ padding: '12px 18px', borderRadius: '999px', border: '1px solid currentColor' }}
      >
        Escribe en japonés o español…
      </div>
    ),
    onOpenConnectModal: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof AiChatHero>;

export const Disconnected: Story = {
  args: {
    showConnectPill: true,
  },
};

export const Connected: Story = {
  args: {
    showConnectPill: false,
  },
};
