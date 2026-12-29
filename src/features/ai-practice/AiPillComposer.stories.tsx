import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { createRef } from 'react';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import { AiPillComposer } from './AiPillComposer';

const meta: Meta<typeof AiPillComposer> = {
  title: 'Features/AiPractice/AiPillComposer',
  component: AiPillComposer,
  decorators: [
    (Story) => (
      <div
        className="viewport-shell theme-sumie"
        style={{ padding: '48px 24px', maxWidth: '720px' }}
      >
        <Story />
      </div>
    ),
  ],
  args: {
    busy: false,
    aiReady: true,
    aiConfig: { ...DEFAULT_AI_CONFIG, provider: 'gemini', model: 'gemini-2.5-flash' },
    chatRecording: false,
    chatTranscribing: false,
    plusMenuOpen: false,
    plusSubmenuOpen: false,
    hasSubtitleLines: false,
    plusWrapRef: createRef<HTMLDivElement>(),
    chatInputRef: createRef<HTMLInputElement>(),
    modelSelectorNode: (
      <button type="button" className="ai-model-pill-btn">
        gemini-2.5-flash ▾
      </button>
    ),
    onInputChange: fn(),
    onSubmit: fn(),
    onTogglePlusMenu: fn(),
    onSetPlusSubmenuOpen: fn(),
    onQuickPrompt: fn(),
    onCreateDeckFromSubtitles: fn(),
    onDemoPreview: fn(),
    onOpenConnectModal: fn(),
    onSelectLanguageMode: fn(),
    onSelectSttQuality: fn(),
    onToggleWebSearch: fn(),
    onToggleAutoTeachUnknown: fn(),
    onToggleChatMic: fn(),
    onOpenLiveCall: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof AiPillComposer>;

export const HeroComposer: Story = {
  args: {
    isDocked: false,
    inputText: '',
  },
};

export const DockedWithText: Story = {
  args: {
    isDocked: true,
    inputText: '¿Cómo uso は y が?',
  },
};

export const Dictating: Story = {
  args: {
    isDocked: true,
    inputText: 'こんにちは',
    chatRecording: true,
  },
};
