import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import { AiSetupWizard } from './AiSetupWizard';

const meta: Meta<typeof AiSetupWizard> = {
  title: 'Features/AiPractice/AiSetupWizard',
  component: AiSetupWizard,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ minHeight: '720px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    showApiKey: false,
    availableModels: [],
    scanningLocal: false,
    localServers: [],
    detectedProvider: null,
    showAdvanced: false,
    loadingModels: false,
    testingConn: false,
    connStatus: null,
    onClose: fn(),
    onSelectSetupTrack: fn(),
    onDraftConfigChange: fn(),
    onSetSetupTrack: fn(),
    onSetDetectedProvider: fn(),
    onSetConnStatus: fn(),
    onToggleShowApiKey: fn(),
    onPasteApiKey: fn(),
    onScanLocal: fn(),
    onToggleShowAdvanced: fn(),
    onLoadModels: fn(),
    onTestConnection: fn(),
    onSaveConfig: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof AiSetupWizard>;

export const GeminiTrack: Story = {
  args: {
    setupTrack: 'gemini',
    draftConfig: { ...DEFAULT_AI_CONFIG, provider: 'gemini', model: 'gemini-2.5-flash' },
  },
};

export const LocalTrack: Story = {
  args: {
    setupTrack: 'local',
    draftConfig: {
      ...DEFAULT_AI_CONFIG,
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5:7b',
    },
  },
};

export const OtherTrackWithStatus: Story = {
  args: {
    setupTrack: 'other',
    draftConfig: {
      ...DEFAULT_AI_CONFIG,
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    },
    detectedProvider: 'openai',
    connStatus: { ok: true, message: 'Conectado a OpenAI (3 modelos disponibles).' },
  },
};
