import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AiChatHero } from './AiChatHero';

describe('AiChatHero', () => {
  it('renders heading, subtitle, composer slot, and connect pill when disconnected', async () => {
    const user = userEvent.setup();
    const onOpenConnectModal = vi.fn();
    render(
      <AiChatHero
        subtitleNode={<span>今日は何を練習しましょうか？</span>}
        composer={<div data-testid="composer">Composer</div>}
        showConnectPill
        onOpenConnectModal={onOpenConnectModal}
      />,
    );

    expect(screen.getByText('¿Por dónde empezamos?')).toBeInTheDocument();
    expect(screen.getByText('今日は何を練習しましょうか？')).toBeInTheDocument();
    expect(screen.getByTestId('composer')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Conectar IA →' }));
    expect(onOpenConnectModal).toHaveBeenCalledTimes(1);
  });

  it('hides connect pill when showConnectPill is false', () => {
    render(
      <AiChatHero
        subtitleNode={<span>Subtítulo</span>}
        composer={<div>Composer</div>}
        showConnectPill={false}
        onOpenConnectModal={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Conectar IA →' })).not.toBeInTheDocument();
  });
});
