import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import type { PracticeCard } from '../../types/app';
import { PracticeSummaryView, type PracticeSummaryViewProps } from './PracticeSummaryView';

const SKIPPED_CARD: PracticeCard = {
  id: 'w1',
  rank: 1,
  sourceGroup: 'core200',
  kana: 'みず',
  kanji: '水',
  commonKanji: true,
  romajiHints: ['mizu'],
  meaningEs: 'agua',
  category: 'Naturaleza',
  script: 'hiragana',
  wordKind: 'concrete',
  usualKana: false,
  contextBeforeJa: '',
  contextAfterJa: '',
  contextEs: '',
};

function makeProps(overrides: Partial<PracticeSummaryViewProps> = {}): PracticeSummaryViewProps {
  return {
    variant: 'round_done',
    isClozeMode: false,
    isSentenceMode: false,
    isPixel: false,
    activeDeckName: 'Mazo integrado',
    isAdaptiveMode: false,
    correctCount: 4,
    sessionStepsDone: 5,
    deckLength: 5,
    bestStreak: 3,
    skippedCards: [],
    onSwitchToWordMode: vi.fn(),
    onOpenSelector: vi.fn(),
    onPracticeSequential: vi.fn(),
    onClose: vi.fn(),
    onPracticeAgain: vi.fn(),
    ...overrides,
  };
}

describe('PracticeSummaryView', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
  });

  it('renders empty state and triggers mode switch / selector callbacks', async () => {
    const user = userEvent.setup();
    const props = makeProps({ variant: 'empty', isClozeMode: true });
    render(<PracticeSummaryView {...props} />);

    expect(screen.getByText('Sin tarjetas disponibles para este modo')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cambiar a 1 Palabra' }));
    expect(props.onSwitchToWordMode).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Abrir Lista' }));
    expect(props.onOpenSelector).toHaveBeenCalledTimes(1);
  });

  it('renders adaptive_complete state and handles actions', async () => {
    const user = userEvent.setup();
    const props = makeProps({ variant: 'adaptive_complete' });
    render(<PracticeSummaryView {...props} />);

    expect(screen.getByText('¡Bloques completados!')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Elegir otros bloques' }));
    expect(props.onOpenSelector).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Practicar libremente (sin SRS)' }));
    expect(props.onPracticeSequential).toHaveBeenCalledTimes(1);
  });

  it('renders round_done with skipped cards and perfect round message', async () => {
    const user = userEvent.setup();
    const props = makeProps({ skippedCards: [SKIPPED_CARD] });
    const { rerender } = render(<PracticeSummaryView {...props} />);

    expect(screen.getByText('¡Sesión completada!')).toBeInTheDocument();
    expect(screen.getByText('Tarjetas para repasar (1)')).toBeInTheDocument();
    expect(screen.getAllByText('水').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'Practicar otra vez' }));
    expect(props.onPracticeAgain).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Volver al Menú' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    rerender(<PracticeSummaryView {...makeProps({ correctCount: 5, skippedCards: [] })} />);
    expect(screen.getByText(/¡Impecable!/)).toBeInTheDocument();
  });
});
