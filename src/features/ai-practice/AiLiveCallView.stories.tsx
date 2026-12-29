import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { createRef } from 'react';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import { AiLiveCallView } from './AiLiveCallView';

const meta: Meta<typeof AiLiveCallView> = {
  title: 'Features/AiPractice/AiLiveCallView',
  component: AiLiveCallView,
  decorators: [
    (Story) => (
      <div className="viewport-shell theme-sumie" style={{ minHeight: '640px', display: 'flex' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    renderMessage: (m) => (
      <article key={m.id} className={`ai-bubble is-${m.role}`}>
        <p className="ai-bubble-ja">{m.annotatedJa}</p>
      </article>
    ),
    micLevel: 0.25,
    busy: false,
    streamingMsgId: null,
    aiReady: true,
    aiConfig: { ...DEFAULT_AI_CONFIG, provider: 'gemini', noiseSuppression: true },
    researchProgress: null,
    webSearchingQuery: null,
    liveHeardPreview: '',
    callMicLive: true,
    callMicMuted: false,
    callMicNotice: '',
    callScreenExpanded: false,
    callScreenHasAudio: true,
    callScreenSources: [],
    callScreenNotice: '',
    callCameraOn: false,
    callCameraExpanded: false,
    callCameraDevices: [],
    callCameraNotice: '',
    callScreenAiContextOn: true,
    callScreenReadEsSubsOn: true,
    callSubOverlayOn: false,
    screenSubViewOffset: 0,
    screenSubListeningLive: false,
    screenSubRefining: false,
    screenSubRefined: true,
    screenSubCopied: false,
    subtitleSessionsCount: 1,
    screenObsActive: false,
    screenObsElapsedSec: 0,
    screenObsTargetSec: null,
    screenObsPickerOpen: false,
    callInputText: '',
    screenVideoRef: createRef<HTMLVideoElement>(),
    cameraVideoRef: createRef<HTMLVideoElement>(),
    callFeedRef: createRef<HTMLDivElement>(),
    callInputRef: createRef<HTMLInputElement>(),
    modelSelectorNode: (
      <button type="button" className="ai-model-pill-btn">
        gemini-2.5-flash ▾
      </button>
    ),
    renderGlossedJapanese: (t) => <span>{t}</span>,
    onFeedScroll: fn(),
    onFeedWheelUp: fn(),
    onBargeIn: fn(),
    onDemoOral: fn(),
    onCycleScreenSource: fn(),
    onToggleScreenExpanded: fn(),
    onStopScreenShare: fn(),
    onToggleScreenSubtitles: fn(),
    onOpenSubtitleHistory: fn(),
    onFinishScreenObservation: fn(),
    onCancelScreenObservation: fn(),
    onToggleScreenObsPicker: fn(),
    onStartScreenObservation: fn(),
    onCycleCamera: fn(),
    onToggleCameraExpanded: fn(),
    onStopCamera: fn(),
    onToggleReadEsSubs: fn(),
    onToggleAiContextSubs: fn(),
    onToggleSubOverlay: fn(),
    onStepSubBack: fn(),
    onStepSubForward: fn(),
    onCopySubtitle: fn(),
    onAskSubtitle: fn(),
    onCallInputChange: fn(),
    onSendCallText: (e) => e.preventDefault(),
    onToggleNoiseSuppression: fn(),
    onToggleScreenShare: fn(),
    onToggleCamera: fn(),
    onToggleMicMute: fn(),
    onHangUp: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof AiLiveCallView>;

export const HeroListening: Story = {
  args: {
    messages: [],
    callPhase: 'listening',
    callScreenOn: false,
    callScreenSubsOn: false,
    screenSubCurrent: null,
    screenSubHistory: [],
  },
};

export const ActiveThreadWithSubtitles: Story = {
  args: {
    messages: [
      { id: 'u1', role: 'user', annotatedJa: '¿Qué dijo el personaje?' },
      { id: 'a1', role: 'assistant', annotatedJa: '「大丈夫だよ」 significa "todo estará bien".' },
    ],
    callPhase: 'listening',
    callScreenOn: true,
    callScreenSubsOn: true,
    screenSubCurrent: { text: '大丈夫だよ', isFinal: true },
    screenSubHistory: ['大丈夫だよ'],
  },
};
