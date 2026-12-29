import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS } from '../../core/storage';
import type { Profile, WordSrsEntry } from '../../types/app';
import { SrsStatusModal } from './SrsStatusModal';

const NOW_ISO = '2026-01-01T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

function makeEntry(overrides: Partial<WordSrsEntry> & { wordId: string }): WordSrsEntry {
  return {
    status: 'learning',
    box: 1,
    streak: 1,
    correctCount: 1,
    wrongCount: 0,
    discoveredInGame: true,
    lastReviewedAt: NOW_ISO,
    nextReviewAt: NOW_ISO,
    cardInterval: 3,
    dueAtStep: 3,
    difficulty: 0.5,
    lapses: 0,
    cleanStreak: 1,
    srsLevel: 1,
    wordModeLevel: 1,
    sentenceModeLevel: 0,
    wordInterval: 3,
    wordDueAtStep: 3,
    wordZeroFails: 0,
    sentenceZeroFails: 0,
    masteredFailCount: 0,
    wordMaxClears: 0,
    sentenceMaxClears: 0,
    wordTimeSrs: false,
    sentenceTimeSrs: false,
    timeSrsStage: 0,
    timeSrsFailCount: 0,
    wordIntroSeen: true,
    sentenceIntroSeen: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
  vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
  vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
});

describe('SrsStatusModal', () => {
  it('renders empty Time-SRS state with in-blocks count subnote', () => {
    const profile: Profile = {
      id: 'p1',
      name: 'Ken',
      seal: { glyph: '墨', color: '#c43b2b' },
      createdAt: NOW_ISO,
      lastStudiedAt: NOW_ISO,
      learnedWords: [],
      activeDeckId: 'builtin',
      srsMap: {
        w1: makeEntry({ wordId: 'w1', status: 'learning' }),
        w2: makeEntry({ wordId: 'w2', status: 'trouble' }),
        ignored: makeEntry({ wordId: 'ignored', status: 'learning' }),
      },
    };

    render(
      <SrsStatusModal
        activeProfile={profile}
        allProfileCardIds={new Set(['w1', 'w2'])}
        nowTick={NOW_MS}
        options={DEFAULT_OPTIONS}
        onGoPractice={vi.fn()}
        onGoProgress={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Estado de Repaso SRS' })).toBeInTheDocument();
    expect(screen.getByText('Aún no hay tarjetas en Repaso SRS')).toBeInTheDocument();
    expect(screen.getByText('2 en bloques')).toBeInTheDocument();
    expect(screen.getByText('Ken')).toBeInTheDocument();
  });

  it('renders graduated up-to-date countdown and triggers navigation and keyboard close callbacks', () => {
    const profile: Profile = {
      id: 'p1',
      name: 'Sora',
      seal: { glyph: '風', color: '#2b4c7e' },
      createdAt: NOW_ISO,
      lastStudiedAt: NOW_ISO,
      learnedWords: ['w1', 'w2'],
      activeDeckId: 'builtin',
      srsMap: {
        w1: makeEntry({
          wordId: 'w1',
          status: 'mastered',
          wordTimeSrs: true,
          timeSrsDueAt: new Date(NOW_MS + 4 * 3_600_000).toISOString(),
        }),
        w2: makeEntry({
          wordId: 'w2',
          status: 'mastered',
          wordTimeSrs: true,
          timeSrsDueAt: new Date(NOW_MS + 24 * 3_600_000).toISOString(),
        }),
      },
    };

    const onGoPractice = vi.fn();
    const onGoProgress = vi.fn();
    const onClose = vi.fn();

    render(
      <SrsStatusModal
        activeProfile={profile}
        allProfileCardIds={new Set(['w1', 'w2'])}
        nowTick={NOW_MS}
        options={{
          ...DEFAULT_OPTIONS,
          keyBindings: { ...DEFAULT_OPTIONS.keyBindings, back: 'Backspace' },
        }}
        onGoPractice={onGoPractice}
        onGoProgress={onGoProgress}
        onClose={onClose}
      />,
    );

    expect(screen.getByText('¡Al día con tu Repaso SRS!')).toBeInTheDocument();
    expect(screen.getByText('2 graduadas en SRS')).toBeInTheDocument();
    expect(screen.getByText('En 4 h')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ir a COMENZAR' }));
    expect(onGoPractice).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Ver progreso' }));
    expect(onGoProgress).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '← Atrás' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
