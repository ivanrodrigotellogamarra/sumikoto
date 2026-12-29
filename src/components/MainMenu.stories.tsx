import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { DEFAULT_OPTIONS } from '../core/storage';
import type { Profile } from '../types/app';
import { MainMenu } from './MainMenu';

const SAMPLE_PROFILES: Profile[] = [
  {
    id: 'p1',
    name: 'Aoi',
    seal: { glyph: '墨', color: '#9e2a20' },
    createdAt: '2026-01-01T00:00:00.000Z',
    lastStudiedAt: '2026-01-02T00:00:00.000Z',
    learnedWords: ['w1', 'w2'],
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

const meta: Meta<typeof MainMenu> = {
  title: 'Components/MainMenu',
  component: MainMenu,
  decorators: [
    (Story) => (
      <div
        className="viewport-shell theme-sumie"
        style={{ position: 'relative', minHeight: '680px', padding: '32px' }}
      >
        <div className="menu-stage" style={{ position: 'relative', minHeight: '620px' }}>
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    profiles: SAMPLE_PROFILES,
    activeProfile: SAMPLE_PROFILES[0],
    activeProfileId: 'p1',
    options: DEFAULT_OPTIONS,
    isKeyboardBlocked: false,
    onMenuAction: fn(),
    onSelectProfile: fn(),
    onOpenProgress: fn(),
    onOpenProfiles: fn(),
    onVisualThemeChange: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof MainMenu>;

export const Default: Story = {
  args: {
    timeSrsSummary: {
      totalInTimeSrs: 12,
      dueIds: ['w1', 'w2', 'w3', 'w4'],
      dueCount: 4,
      nextDueAtMs: Date.now() - 1000,
      countdownLabel: '4 pendientes',
    },
  },
};

export const NoDueReviews: Story = {
  args: {
    timeSrsSummary: {
      totalInTimeSrs: 8,
      dueIds: [],
      dueCount: 0,
      nextDueAtMs: Date.now() + 3600_000,
      countdownLabel: 'En 1 hora',
    },
  },
};
