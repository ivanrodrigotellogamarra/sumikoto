import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import { AiLiveCallView, type AiLiveCallViewProps } from './AiLiveCallView';

function makeProps(overrides: Partial<AiLiveCallViewProps> = {}): AiLiveCallViewProps {
  return {
    messages: [],
    renderMessage: (m) => <div key={m.id}>{m.annotatedJa}</div>,
    callPhase: 'listening',
    micLevel: 0.2,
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
    callScreenOn: false,
    callScreenExpanded: false,
    callScreenHasAudio: true,
    callScreenSources: [],
    callScreenNotice: '',
    callCameraOn: false,
    callCameraExpanded: false,
    callCameraDevices: [],
    callCameraNotice: '',
    callScreenSubsOn: false,
    callScreenAiContextOn: true,
    callScreenReadEsSubsOn: true,
    callSubOverlayOn: false,
    screenSubCurrent: null,
    screenSubHistory: [],
    screenSubViewOffset: 0,
    screenSubListeningLive: false,
    screenSubRefining: false,
    screenSubRefined: false,
    screenSubCopied: false,
    subtitleSessionsCount: 0,
    screenObsActive: false,
    screenObsElapsedSec: 0,
    screenObsTargetSec: null,
    screenObsPickerOpen: false,
    callInputText: '',
    screenVideoRef: createRef<HTMLVideoElement>(),
    cameraVideoRef: createRef<HTMLVideoElement>(),
    callFeedRef: createRef<HTMLDivElement>(),
    callInputRef: createRef<HTMLInputElement>(),
    modelSelectorNode: <button type="button">Modelo</button>,
    renderGlossedJapanese: (t) => <span>{t}</span>,
    onFeedScroll: vi.fn(),
    onFeedWheelUp: vi.fn(),
    onBargeIn: vi.fn(),
    onDemoOral: vi.fn(),
    onCycleScreenSource: vi.fn(),
    onToggleScreenExpanded: vi.fn(),
    onStopScreenShare: vi.fn(),
    onToggleScreenSubtitles: vi.fn(),
    onOpenSubtitleHistory: vi.fn(),
    onFinishScreenObservation: vi.fn(),
    onCancelScreenObservation: vi.fn(),
    onToggleScreenObsPicker: vi.fn(),
    onStartScreenObservation: vi.fn(),
    onCycleCamera: vi.fn(),
    onToggleCameraExpanded: vi.fn(),
    onStopCamera: vi.fn(),
    onToggleReadEsSubs: vi.fn(),
    onToggleAiContextSubs: vi.fn(),
    onToggleSubOverlay: vi.fn(),
    onStepSubBack: vi.fn(),
    onStepSubForward: vi.fn(),
    onCopySubtitle: vi.fn(),
    onAskSubtitle: vi.fn(),
    onCallInputChange: vi.fn(),
    onSendCallText: vi.fn((e) => e.preventDefault()),
    onToggleNoiseSuppression: vi.fn(),
    onToggleScreenShare: vi.fn(),
    onToggleCamera: vi.fn(),
    onToggleMicMute: vi.fn(),
    onHangUp: vi.fn(),
    ...overrides,
  };
}

describe('AiLiveCallView', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
  });

  it('renders hero listening state and triggers the 5 bottom call controls', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AiLiveCallView {...props} />);

    expect(screen.getByText(/En espera · habla en español o japonés/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Supresión de ruido activa' }));
    expect(props.onToggleNoiseSuppression).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Compartir pantalla completa' }));
    expect(props.onToggleScreenShare).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Compartir cámara con la IA' }));
    expect(props.onToggleCamera).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Silenciar micrófono' }));
    expect(props.onToggleMicMute).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Colgar llamada' }));
    expect(props.onHangUp).toHaveBeenCalledTimes(1);
  });

  it('renders active thread, subtitle bar controls, and observation pill actions', async () => {
    const user = userEvent.setup();
    const props = makeProps({
      messages: [{ id: 'm1', role: 'assistant', annotatedJa: 'こんにちは' }],
      callScreenOn: true,
      callScreenSubsOn: true,
      screenSubCurrent: { text: '今日はいい天気', isFinal: true },
      screenSubHistory: ['おはよう', '今日はいい天気'],
      screenObsActive: true,
      screenObsElapsedSec: 12,
      screenObsTargetSec: 60,
    });
    render(<AiLiveCallView {...props} />);

    expect(screen.getByText('こんにちは')).toBeInTheDocument();
    expect(screen.getByText('今日はいい天気')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Subs ES' }));
    expect(props.onToggleReadEsSubs).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Contexto IA' }));
    expect(props.onToggleAiContextSubs).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Subtítulo anterior' }));
    expect(props.onStepSubBack).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Copiar subtítulo' }));
    expect(props.onCopySubtitle).toHaveBeenCalledWith('今日はいい天気');
    await user.click(screen.getByRole('button', { name: 'Preguntar' }));
    expect(props.onAskSubtitle).toHaveBeenCalledWith('今日はいい天気');
    await user.click(screen.getByRole('button', { name: 'Analizar' }));
    expect(props.onFinishScreenObservation).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Cancelar observación' }));
    expect(props.onCancelScreenObservation).toHaveBeenCalledTimes(1);
  });

  it('renders always-visible round audio lamp states (idle, audio, running)', () => {
    const { container, rerender } = render(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          screenSubAudioActive: false,
          screenSubListeningLive: false,
        })}
      />,
    );
    expect(
      container.querySelector('.ai-call-subtitle-status .ai-sub-audio-lamp'),
    ).toHaveAttribute('data-audio-state', 'idle');

    rerender(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          screenSubAudioActive: true,
          screenSubListeningLive: false,
        })}
      />,
    );
    expect(
      container.querySelector('.ai-call-subtitle-status .ai-sub-audio-lamp'),
    ).toHaveAttribute('data-audio-state', 'audio');

    rerender(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          screenSubAudioActive: true,
          screenSubListeningLive: true,
        })}
      />,
    );
    expect(
      container.querySelector('.ai-call-subtitle-status .ai-sub-audio-lamp'),
    ).toHaveAttribute('data-audio-state', 'running');
  });

  it('renders musical note badge (♪) only when screenSubMusicActive is true', () => {
    const { container, rerender } = render(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          screenSubAudioActive: true,
          screenSubMusicActive: false,
        })}
      />,
    );
    expect(container.querySelector('.ai-sub-music-badge')).toBeNull();

    rerender(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          screenSubAudioActive: true,
          screenSubMusicActive: true,
        })}
      />,
    );
    const badge = container.querySelector('.ai-sub-music-badge');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveTextContent('♪');
    expect(badge).toHaveAttribute('data-music-active', 'true');
    // Badge sits at the trailing end of .ai-call-subtitle-status so it never shifts text
    const statusEl = container.querySelector('.ai-call-subtitle-status');
    expect(statusEl?.lastElementChild).toBe(badge);
  });

  it('shows live Contexto IA verification status and error tooltip', () => {
    const { rerender } = render(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          callScreenAiContextOn: true,
          screenSubAiStatus: { state: 'ok', ms: 240 },
        })}
      />,
    );
    expect(screen.getByRole('button', { name: 'Contexto IA · ✓ 240ms' })).toBeInTheDocument();

    rerender(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          callScreenAiContextOn: true,
          screenSubAiStatus: { state: 'corrected', ms: 310 },
        })}
      />,
    );
    expect(screen.getByRole('button', { name: 'Contexto IA · ✦ 310ms' })).toBeInTheDocument();

    rerender(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          callScreenAiContextOn: true,
          screenSubAiStatus: { state: 'error', note: 'Sin conexión con LM Studio' },
        })}
      />,
    );
    const errBtn = screen.getByRole('button', { name: 'Contexto IA · ⚠' });
    expect(errBtn).toHaveAttribute('title', expect.stringContaining('Sin conexión con LM Studio'));
  });

  it('renders previous sentence above the active real-time line', () => {
    const { container } = render(
      <AiLiveCallView
        {...makeProps({
          callScreenOn: true,
          callScreenSubsOn: true,
          screenSubCurrent: {
            previousLine: '彼女の恋は',
            text: 'いいえ、変わらない君が好きだ',
            isFinal: true,
          },
          screenSubHistory: ['彼女の恋は', 'いいえ、変わらない君が好きだ'],
        })}
      />,
    );
    const prevEl = container.querySelector('.ai-call-subtitle-prev');
    const curEl = container.querySelector('.ai-call-subtitle-text');
    expect(prevEl).toBeInTheDocument();
    expect(prevEl).toHaveTextContent('彼女の恋は');
    expect(curEl).toBeInTheDocument();
    expect(curEl).toHaveTextContent('いいえ、変わらない君が好きだ');
    expect(prevEl!.compareDocumentPosition(curEl!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps copy and ask actions targeting previousLine after promotion clears bottom line', async () => {
    const user = userEvent.setup();
    const props = makeProps({
      callScreenOn: true,
      callScreenSubsOn: true,
      screenSubRefined: true,
      screenSubCurrent: {
        previousLine: '恋は嘘をつけない',
        text: '',
        isFinal: true,
      },
      screenSubHistory: ['恋は嘘をつけない'],
    });
    const { container } = render(<AiLiveCallView {...props} />);
    expect(container.querySelector('.ai-call-subtitle-prev')).toHaveTextContent('恋は嘘をつけない');
    expect(screen.getByText('Esperando siguiente oración…')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copiar subtítulo' }));
    expect(props.onCopySubtitle).toHaveBeenCalledWith('恋は嘘をつけない');
    await user.click(screen.getByRole('button', { name: 'Preguntar' }));
    expect(props.onAskSubtitle).toHaveBeenCalledWith('恋は嘘をつけない');
  });
});
