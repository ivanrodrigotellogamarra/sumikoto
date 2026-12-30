import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import type { PracticeCard, SubtitleHistorySession } from '../../types/app';
import { SubtitleHistoryModal } from './SubtitleHistoryModal';

const SAMPLE_SESSIONS: SubtitleHistorySession[] = [
  {
    id: 'subsess_anime_1',
    title: 'kanawanai OP · 30 dic 18:40',
    createdAt: '2026-12-30T18:40:00.000Z',
    updatedAt: '2026-12-30T18:44:00.000Z',
    sourceLabel: 'YouTube — Doumo, Suki na Hito',
    lines: [
      {
        id: 'sl_1',
        textJa: '恋は嘘をつけない',
        capturedAt: '2026-12-30T18:40:18.000Z',
      },
      {
        id: 'sl_2',
        textJa: 'この心に何もかも書いてある',
        capturedAt: '2026-12-30T18:40:25.000Z',
        refined: true,
      },
      {
        id: 'sl_3',
        textJa: 'どんなに平気な振りしても',
        capturedAt: '2026-12-30T18:40:31.000Z',
      },
    ],
  },
  {
    id: 'subsess_vlog_2',
    title: 'Easy Japanese · 29 dic 21:10',
    createdAt: '2026-12-29T21:10:00.000Z',
    updatedAt: '2026-12-29T21:15:00.000Z',
    sourceLabel: 'Entrevista en Tokio',
    lines: [
      {
        id: 'sl_4',
        textJa: 'なんか高齢者にすごい優しいです。',
        capturedAt: '2026-12-29T21:11:02.000Z',
        refined: true,
      },
      {
        id: 'sl_5',
        textJa: '駅で道を教えてくれました。',
        capturedAt: '2026-12-29T21:12:40.000Z',
      },
    ],
  },
];

const SAMPLE_CARDS: PracticeCard[] = [];

const meta = {
  title: 'Modals/SubtitleHistoryModal',
  component: SubtitleHistoryModal,
  tags: ['autodocs'],
  args: {
    allCards: SAMPLE_CARDS,
    srsMap: {},
    renderJaLine: (text: string) => <span>{text}</span>,
    onRenameSession: fn(),
    onDeleteSession: fn(),
    onDeleteLine: fn(),
    onSaveDeck: fn(async () => undefined),
    onPracticeDeck: fn(async () => undefined),
    onToggleHistoryRecord: fn(),
    onOpenConnectAi: fn(),
    onClose: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ position: 'relative', minHeight: 640, overflow: 'hidden', borderRadius: 12 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SubtitleHistoryModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithSessionsAiReady: Story = {
  args: {
    sessions: SAMPLE_SESSIONS,
    historyRecordEnabled: true,
    aiConfig: {
      ...DEFAULT_AI_CONFIG,
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'gemma-4-e2b',
    },
  },
};

export const RecordingPausedNoAi: Story = {
  args: {
    sessions: SAMPLE_SESSIONS,
    historyRecordEnabled: false,
    aiConfig: {
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-2.5-flash',
    },
  },
};

export const EmptyHistory: Story = {
  args: {
    sessions: [],
    historyRecordEnabled: true,
    aiConfig: {
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-2.5-flash',
    },
  },
};
