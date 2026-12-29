import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { AiMessageBubble } from './AiMessageBubble';

const meta: Meta<typeof AiMessageBubble> = {
  title: 'Features/AiPractice/AiMessageBubble',
  component: AiMessageBubble,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ padding: '24px', maxWidth: '720px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    idx: 1,
    isStreaming: false,
    isEditing: false,
    editingText: '',
    isCopied: false,
    languageMode: 'mixed',
    parsedChatDeck: null,
    liveGenStats: null,
    genProgress: null,
    readAloudProgress: null,
    readAloudRate: 1,
    ttsScrubHover: null,
    ttsDraggingRef: { current: false },
    renderGlossedJapanese: (text) => <span>{text}</span>,
    onEditingTextChange: fn(),
    onCancelEdit: fn(),
    onSaveEdit: fn(),
    onStartEdit: fn(),
    onCopyMessage: fn(),
    onStopGeneration: fn(),
    onToggleReadAloud: fn(),
    onCycleReadAloudRate: fn(),
    onStepReadAloudChunk: fn(),
    onTogglePauseReadAloud: fn(),
    onStopReadAloud: fn(),
    onMapFractionToSegment: () => null,
    onSetTtsScrubHover: fn(),
    onSeekReadAloudTo: fn(),
    onOpenExternalUrl: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof AiMessageBubble>;

export const UserMessage: Story = {
  args: {
    message: {
      id: 'u1',
      role: 'user',
      annotatedJa: '¿Cómo digo "agua fría" en japonés?',
    },
  },
};

export const AssistantWithSources: Story = {
  args: {
    message: {
      id: 'a1',
      role: 'assistant',
      annotatedJa: '冷たい水（つめたいみず）と言います。',
      translationEs: 'Se dice "tsumetai mizu".',
      metrics: {
        inputTokens: 120,
        outputTokens: 60,
        totalTokens: 180,
        durationMs: 1400,
        costUsd: 0.0005,
        isLocal: false,
      },
      researchTrace: {
        rounds: 1,
        queries: ['cold water japanese'],
        pagesRead: 2,
      },
      webSources: [
        {
          title: 'Jisho.org — 冷たい水',
          url: 'https://jisho.org',
          domain: 'jisho.org',
        },
      ],
    },
  },
};

export const AssistantStreaming: Story = {
  args: {
    isStreaming: true,
    message: {
      id: 'a2',
      role: 'assistant',
      annotatedJa: '説明を書いています…',
    },
    liveGenStats: {
      msgId: 'a2',
      startedAt: 0,
      elapsedMs: 2100,
      estInputTokens: 100,
      estOutputTokens: 42,
      firstTokenAt: 350,
    },
    genProgress: {
      msgId: 'a2',
      pct: 42,
      currentWords: 210,
      targetWords: 500,
      chunkIndex: 1,
      elapsedMs: 2100,
      isLongForm: true,
    },
  },
};

export const AssistantReadAloud: Story = {
  args: {
    message: {
      id: 'a3',
      role: 'assistant',
      annotatedJa: 'こんにちは、今日も一緒に練習しましょう。',
      translationEs: 'Hola, practiquemos juntos hoy también.',
    },
    readAloudProgress: {
      msgId: 'a3',
      pct: 50,
      chunkIdx: 1,
      totalChunks: 2,
      spokenWords: 5,
      totalWords: 10,
      paused: false,
      status: 'playing',
      currentSnippet: 'こんにちは、今日も一緒に練習しましょう。',
      remainingSec: 6,
    },
  },
};
