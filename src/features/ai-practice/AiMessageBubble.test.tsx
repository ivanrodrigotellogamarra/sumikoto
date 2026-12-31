import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import type { AiChatMessageRecord } from '../../types/app';
import { AiMessageBubble, type AiMessageBubbleProps } from './AiMessageBubble';

const USER_MSG: AiChatMessageRecord = {
  id: 'u1',
  role: 'user',
  annotatedJa: 'こんにちは',
};

const ASSISTANT_MSG: AiChatMessageRecord = {
  id: 'a1',
  role: 'assistant',
  annotatedJa: 'こんにちは！',
  translationEs: '¡Hola!',
  metrics: {
    inputTokens: 120,
    outputTokens: 80,
    totalTokens: 200,
    durationMs: 1200,
    costUsd: 0.001,
    isLocal: false,
    isEstimated: false,
    modelId: 'gemma-4-26b-a4b-it',
  },
  researchTrace: {
    rounds: 2,
    queries: ['jlpt n5'],
    pagesRead: 3,
  },
  webSources: [
    {
      title: 'JLPT Official',
      url: 'https://www.jlpt.jp',
      domain: 'jlpt.jp',
    },
  ],
};

function makeProps(overrides: Partial<AiMessageBubbleProps> = {}): AiMessageBubbleProps {
  return {
    message: ASSISTANT_MSG,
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
    onEditingTextChange: vi.fn(),
    onCancelEdit: vi.fn(),
    onSaveEdit: vi.fn(),
    onStartEdit: vi.fn(),
    onCopyMessage: vi.fn(),
    onStopGeneration: vi.fn(),
    onToggleReadAloud: vi.fn(),
    onCycleReadAloudRate: vi.fn(),
    onStepReadAloudChunk: vi.fn(),
    onTogglePauseReadAloud: vi.fn(),
    onStopReadAloud: vi.fn(),
    onMapFractionToSegment: vi.fn().mockReturnValue(null),
    onSetTtsScrubHover: vi.fn(),
    onSeekReadAloudTo: vi.fn(),
    onOpenExternalUrl: vi.fn(),
    ...overrides,
  };
}

describe('AiMessageBubble', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
  });

  it('handles user bubble copy, double-click edit, Enter save, and Escape cancel', async () => {
    const user = userEvent.setup();
    const onStartEdit = vi.fn();
    const onCopyMessage = vi.fn();
    const { rerender } = render(
      <AiMessageBubble {...makeProps({ message: USER_MSG, onStartEdit, onCopyMessage })} />,
    );

    await user.dblClick(screen.getByText('こんにちは'));
    expect(onStartEdit).toHaveBeenCalledWith(USER_MSG);

    await user.click(screen.getByRole('button', { name: 'Copiar mensaje' }));
    expect(onCopyMessage).toHaveBeenCalledWith('u1', 'こんにちは');

    const onSaveEdit = vi.fn();
    const onCancelEdit = vi.fn();
    rerender(
      <AiMessageBubble
        {...makeProps({
          message: USER_MSG,
          isEditing: true,
          editingText: 'editado',
          onSaveEdit,
          onCancelEdit,
        })}
      />,
    );

    const textarea = screen.getByDisplayValue('editado');
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSaveEdit).toHaveBeenCalledWith(1);
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(onCancelEdit).toHaveBeenCalledTimes(1);
  });

  it('renders assistant message with translation, metrics, research trace, and web sources', async () => {
    const user = userEvent.setup();
    const onToggleReadAloud = vi.fn();
    const onOpenExternalUrl = vi.fn();
    render(<AiMessageBubble {...makeProps({ onToggleReadAloud, onOpenExternalUrl })} />);

    expect(screen.getByText('¡Hola!')).toBeInTheDocument();
    expect(screen.queryByText('gemma-4-26b-a4b-it')).not.toBeInTheDocument();
    const metricsEl = screen.getByText(/120→80 tok/);
    expect(metricsEl).toHaveAttribute('title', expect.stringContaining('Modelo: gemma-4-26b-a4b-it'));
    expect(screen.getByText(/Investigación Ultra/)).toBeInTheDocument();
    expect(screen.getByText(/Fuentes web · 1 fuente/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Escuchar en voz alta' }));
    expect(onToggleReadAloud).toHaveBeenCalledWith(ASSISTANT_MSG);

    await user.click(screen.getByRole('button', { name: /JLPT Official/ }));
    expect(onOpenExternalUrl).toHaveBeenCalledWith('https://www.jlpt.jp');
  });

  it('returns null for empty streaming assistant message and renders stop button when streaming', async () => {
    const user = userEvent.setup();
    const onStopGeneration = vi.fn();
    const { container, rerender } = render(
      <AiMessageBubble
        {...makeProps({
          message: { id: 'a2', role: 'assistant', annotatedJa: '' },
          isStreaming: true,
        })}
      />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <AiMessageBubble
        {...makeProps({
          message: { id: 'a2', role: 'assistant', annotatedJa: '生成中' },
          isStreaming: true,
          liveGenStats: {
            msgId: 'a2',
            startedAt: 0,
            elapsedMs: 1000,
            estInputTokens: 50,
            estOutputTokens: 20,
            firstTokenAt: 200,
            modelId: 'google/gemini-2.5-flash',
          },
          onStopGeneration,
        })}
      />,
    );
    expect(screen.getByText(/gemini-2.5-flash ·/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Detener' }));
    expect(onStopGeneration).toHaveBeenCalledTimes(1);
  });
});
