import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import { DEFAULT_OPTIONS } from '../core/storage';
import type { Profile } from '../types/app';
import { MainMenu, type MainMenuProps } from './MainMenu';
import { MENU_ITEMS } from './menuItems';

const PROFILES: Profile[] = [
  {
    id: 'p1',
    name: 'Aoi',
    seal: { glyph: '墨', color: '#9e2a20' },
    createdAt: '2026-01-01T00:00:00.000Z',
    lastStudiedAt: '2026-01-02T00:00:00.000Z',
    learnedWords: [],
    srsMap: {},
    activeDeckId: 'builtin',
  },
  {
    id: 'p2',
    name: 'Ren',
    seal: { glyph: '風', color: '#284f5c' },
    createdAt: '2026-01-01T00:00:00.000Z',
    lastStudiedAt: '2026-01-02T00:00:00.000Z',
    learnedWords: [],
    srsMap: {},
    activeDeckId: 'builtin',
  },
];

function makeProps(overrides: Partial<MainMenuProps> = {}): MainMenuProps {
  return {
    profiles: PROFILES,
    activeProfile: PROFILES[0],
    activeProfileId: 'p1',
    options: DEFAULT_OPTIONS,
    timeSrsSummary: {
      totalInTimeSrs: 5,
      dueIds: ['w1', 'w2'],
      dueCount: 2,
      nextDueAtMs: Date.now() - 1000,
      countdownLabel: '2 pendientes',
    },
    isKeyboardBlocked: false,
    onMenuAction: vi.fn(),
    onSelectProfile: vi.fn(),
    onOpenProgress: vi.fn(),
    onOpenProfiles: vi.fn(),
    onVisualThemeChange: vi.fn(),
    ...overrides,
  };
}

describe('MainMenu', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
  });

  it('renders all 10 menu items and reflects SRS badge states', () => {
    const { rerender } = render(<MainMenu {...makeProps()} />);
    for (const item of MENU_ITEMS) {
      expect(screen.getByRole('button', { name: new RegExp(item.label) })).toBeInTheDocument();
    }
    expect(screen.getByText('2 pendientes')).toHaveClass('is-due');

    rerender(
      <MainMenu
        {...makeProps({
          timeSrsSummary: {
            totalInTimeSrs: 3,
            dueIds: [],
            dueCount: 0,
            nextDueAtMs: Date.now() + 60_000,
            countdownLabel: 'En 1 min',
          },
        })}
      />,
    );
    expect(screen.getByText('En 1 min')).toHaveClass('is-waiting');

    rerender(
      <MainMenu
        {...makeProps({
          timeSrsSummary: {
            totalInTimeSrs: 0,
            dueIds: [],
            dueCount: 0,
            nextDueAtMs: null,
            countdownLabel: 'Sin repasos',
          },
        })}
      />,
    );
    expect(screen.getByText('Sin repasos')).toHaveClass('is-empty');
  });

  it('supports keyboard navigation and blocks it when isKeyboardBlocked is true', () => {
    const onMenuAction = vi.fn();
    const { rerender } = render(<MainMenu {...makeProps({ onMenuAction })} />);

    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onMenuAction).toHaveBeenCalledWith('practice');

    onMenuAction.mockClear();
    rerender(<MainMenu {...makeProps({ onMenuAction, isKeyboardBlocked: true })} />);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onMenuAction).not.toHaveBeenCalled();
  });

  it('triggers onMenuAction and confirm SFX on click', async () => {
    const user = userEvent.setup();
    const onMenuAction = vi.fn();
    render(<MainMenu {...makeProps({ onMenuAction })} />);

    await user.click(screen.getByRole('button', { name: /KANA/ }));
    expect(onMenuAction).toHaveBeenCalledWith('kana');
    expect(soundEngine.playConfirm).toHaveBeenCalled();
  });

  it('opens profile dropdown, switches profile, navigates to progress/profiles, and closes on Escape', async () => {
    const user = userEvent.setup();
    const onSelectProfile = vi.fn();
    const onOpenProgress = vi.fn();
    const onOpenProfiles = vi.fn();
    render(<MainMenu {...makeProps({ onSelectProfile, onOpenProgress, onOpenProfiles })} />);

    const profileBtn = screen.getByRole('button', { name: /Aoi/ });
    await user.click(profileBtn);
    expect(screen.getByRole('menu', { name: 'Cambiar perfil' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitemradio', { name: /Ren/ }));
    expect(onSelectProfile).toHaveBeenCalledWith('p2');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(profileBtn);
    await user.click(screen.getByRole('menuitem', { name: 'Ver progreso' }));
    expect(onOpenProgress).toHaveBeenCalled();

    await user.click(profileBtn);
    await user.click(screen.getByRole('menuitem', { name: 'Gestionar perfiles' }));
    expect(onOpenProfiles).toHaveBeenCalled();

    await user.click(profileBtn);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('calls onVisualThemeChange when choosing a visual theme', async () => {
    const user = userEvent.setup();
    const onVisualThemeChange = vi.fn();
    render(<MainMenu {...makeProps({ onVisualThemeChange })} />);

    await user.click(screen.getByRole('button', { name: 'Estilo visual' }));
    await user.click(screen.getByRole('option', { name: /Pixel/i }));
    expect(onVisualThemeChange).toHaveBeenCalledWith('pixel');
  });
});
