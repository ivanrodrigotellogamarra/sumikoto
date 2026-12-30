import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_AI_CONFIG, DEFAULT_OPTIONS } from '../../core/storage';
import { AiSidebar, type AiSidebarProps } from './AiSidebar';

function makeProps(overrides: Partial<AiSidebarProps> = {}): AiSidebarProps {
  return {
    activeDeckId: 'builtin',
    builtinCardsCount: 200,
    customDecks: [],
    aiConfig: {
      ...DEFAULT_AI_CONFIG,
      languageMode: 'mixed',
      thinkingLevel: 'low',
      autoSpeakChat: false,
      webSearchEnabled: true,
      targetResponseWords: 0,
    },
    options: DEFAULT_OPTIONS,
    subtitleSessionsCount: 3,
    aiReady: true,
    aiConnDotState: 'online',
    aiConnSidebarLabel: 'Ollama',
    aiConnSidebarBadge: 'qwen2.5:7b',
    sttLoadingLabel: '',
    modelQuota: {
      contextWindow: 32768,
      inputPricePer1M: 0,
      outputPricePer1M: 0,
      isLocal: true,
      source: 'catalog',
    },
    contextUsage: { used: 1000, available: 31768, maxWin: 32768, pct: 3 },
    chatUsageSummary: {
      inputTokens: 400,
      outputTokens: 600,
      totalTokens: 1000,
      costUsd: 0,
      estimatedCount: 0,
      lastMetrics: null,
    },
    busy: false,
    liveGenStats: null,
    sessions: [
      {
        id: 's1',
        title: 'Café en Tokio',
        deckId: 'builtin',
        updatedAt: '2026-01-01T00:00:00.000Z',
        messages: [],
      },
    ],
    activeSessionId: 's1',
    onCollapse: vi.fn(),
    onNewChat: vi.fn(),
    onChangeDeckId: vi.fn(),
    onUpdateAiPrefs: vi.fn(),
    onToggleWebSearch: vi.fn(),
    onOpenSubtitleHistory: vi.fn(),
    onOpenConnectModal: vi.fn(),
    onUpdateOptions: vi.fn(),
    onOpenSession: vi.fn(),
    onDeleteSession: vi.fn(),
    ...overrides,
  };
}

describe('AiSidebar', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'stopVoice').mockImplementation(() => {});
  });

  it('triggers core sidebar controls and preference updates', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AiSidebar {...props} />);

    await user.click(screen.getByRole('button', { name: 'Contraer barra lateral' }));
    expect(props.onCollapse).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Nuevo chat/ }));
    expect(props.onNewChat).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Full JP' }));
    expect(props.onUpdateAiPrefs).toHaveBeenCalledWith(
      { languageMode: 'jp_only' },
      { resetSessionPrompt: true },
    );

    await user.click(screen.getByText('Respuesta y voz'));

    await user.click(screen.getByRole('button', { name: 'Ultra' }));
    expect(props.onUpdateAiPrefs).toHaveBeenCalledWith(
      { thinkingLevel: 'ultra' },
      { resetSessionPrompt: true },
    );

    await user.click(screen.getByRole('button', { name: /Voz auto/ }));
    expect(props.onUpdateAiPrefs).toHaveBeenCalledWith({ autoSpeakChat: true });

    await user.click(screen.getByRole('button', { name: /Buscar web/ }));
    expect(props.onToggleWebSearch).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '1k' }));
    expect(props.onUpdateAiPrefs).toHaveBeenCalledWith({ targetResponseWords: 1000 });

    await user.click(screen.getByRole('button', { name: /Subtítulos/ }));
    expect(props.onOpenSubtitleHistory).toHaveBeenCalledTimes(1);
    expect(screen.getByText('3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Ollama/ }));
    expect(props.onOpenConnectModal).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Café en Tokio' }));
    expect(props.onOpenSession).toHaveBeenCalledWith(props.sessions[0]);

    await user.click(screen.getByRole('button', { name: 'Eliminar sesión' }));
    expect(props.onDeleteSession).toHaveBeenCalledWith('s1');
  });

  it('shows Whisper tier buttons and hides them for single-variant Auto mode', async () => {
    const user = userEvent.setup();
    const whisperProps = makeProps({
      aiConfig: {
        ...DEFAULT_AI_CONFIG,
        sttQuality: 'medium',
      },
    });
    const { rerender } = render(<AiSidebar {...whisperProps} />);

    // Both accordions start collapsed cleanly
    const respDetails = screen.getByText('Respuesta y voz').closest('details');
    const adjDetails = screen.getByText('Ajustes y uso').closest('details');
    expect(respDetails).not.toHaveAttribute('open');
    expect(adjDetails).not.toHaveAttribute('open');

    await user.click(screen.getByText('Ajustes y uso'));
    const tierGroup = screen.getByRole('group', { name: /Nivel de Whisper/i });
    expect(within(tierGroup).getByRole('button', { name: 'Rápido' })).toBeInTheDocument();
    expect(within(tierGroup).getByRole('button', { name: 'Medio' })).toBeInTheDocument();
    expect(within(tierGroup).getByRole('button', { name: 'Alto' })).toBeInTheDocument();

    await user.click(within(tierGroup).getByRole('button', { name: 'Alto' }));
    expect(whisperProps.onUpdateAiPrefs).toHaveBeenCalledWith({ sttQuality: 'turbo' });

    await user.click(within(tierGroup).getByRole('button', { name: 'Rápido' }));
    expect(whisperProps.onUpdateAiPrefs).toHaveBeenCalledWith({ sttQuality: 'fast' });

    rerender(
      <AiSidebar
        {...makeProps({
          aiConfig: {
            ...DEFAULT_AI_CONFIG,
            sttQuality: 'auto',
          },
        })}
      />,
    );
    expect(screen.queryByRole('group', { name: /Nivel de Whisper/i })).not.toBeInTheDocument();
  });
});
