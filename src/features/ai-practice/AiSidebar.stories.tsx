import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_AI_CONFIG, DEFAULT_OPTIONS } from '../../core/storage';
import { AiSidebar } from './AiSidebar';

const meta: Meta<typeof AiSidebar> = {
  title: 'Features/AiPractice/AiSidebar',
  component: AiSidebar,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ minHeight: '720px', display: 'flex' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    activeDeckId: 'builtin',
    builtinCardsCount: 200,
    customDecks: [],
    options: DEFAULT_OPTIONS,
    subtitleSessionsCount: 2,
    sttLoadingLabel: '',
    contextUsage: { used: 1800, available: 30968, maxWin: 32768, pct: 6 },
    chatUsageSummary: {
      inputTokens: 800,
      outputTokens: 1000,
      totalTokens: 1800,
      costUsd: 0.002,
      estimatedCount: 0,
      lastMetrics: null,
    },
    busy: false,
    liveGenStats: null,
    sessions: [
      {
        id: 's1',
        title: 'Pedido en restaurante',
        deckId: 'builtin',
        updatedAt: '2026-01-01T00:00:00.000Z',
        messages: [],
      },
    ],
    activeSessionId: 's1',
    onCollapse: fn(),
    onNewChat: fn(),
    onChangeDeckId: fn(),
    onUpdateAiPrefs: fn(),
    onToggleWebSearch: fn(),
    onOpenSubtitleHistory: fn(),
    onOpenConnectModal: fn(),
    onUpdateOptions: fn(),
    onOpenSession: fn(),
    onDeleteSession: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof AiSidebar>;

export const ConnectedLocal: Story = {
  args: {
    aiConfig: { ...DEFAULT_AI_CONFIG, provider: 'ollama', model: 'qwen2.5:7b' },
    aiReady: true,
    aiConnDotState: 'online',
    aiConnSidebarLabel: 'Ollama',
    aiConnSidebarBadge: 'Local',
    modelQuota: {
      contextWindow: 32768,
      inputPricePer1M: 0,
      outputPricePer1M: 0,
      isLocal: true,
      source: 'catalog',
    },
  },
};

export const DisconnectedCloud: Story = {
  args: {
    aiConfig: { ...DEFAULT_AI_CONFIG, provider: 'gemini', apiKey: '', webSearchEnabled: false },
    aiReady: false,
    aiConnDotState: 'offline',
    aiConnSidebarLabel: 'Conectar IA',
    aiConnSidebarBadge: 'Sin clave',
    modelQuota: {
      contextWindow: 1048576,
      inputPricePer1M: 0.3,
      outputPricePer1M: 2.5,
      isLocal: false,
      source: 'catalog',
    },
  },
};
