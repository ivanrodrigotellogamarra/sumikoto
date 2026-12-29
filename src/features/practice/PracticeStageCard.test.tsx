import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { buildFullSentenceTarget } from '../../core/japaneseInput';
import { DEFAULT_OPTIONS } from '../../core/storage';
import type { PracticeCard } from '../../types/app';
import { PracticeStageCard, type PracticeStageCardProps } from './PracticeStageCard';
import { sanitizePromptNote } from './practiceUtils';

const CARD: PracticeCard = {
  id: 'w1',
  rank: 1,
  sourceGroup: 'core200',
  kana: 'みず',
  kanji: '水',
  commonKanji: true,
  romajiHints: ['mizu'],
  meaningEs: 'agua',
  nuanceEs: 'agua fría (水 / mizu)',
  category: 'Naturaleza',
  script: 'hiragana',
  wordKind: 'concrete',
  usualKana: false,
  contextBeforeJa: '{冷|つめ}たい',
  contextAfterJa: 'を{飲|の}む。',
  contextEs: 'Bebo [agua] fría.',
  fullSentenceJa: '{冷|つめ}たい{水|みず}を{飲|の}む。',
  fullSentenceEs: 'Bebo agua fría.',
};

function makeProps(overrides: Partial<PracticeStageCardProps> = {}): PracticeStageCardProps {
  return {
    currentCard: CARD,
    options: { ...DEFAULT_OPTIONS, showNuance: true, hideRomaji: false },
    isPixel: false,
    phase: 'typing',
    isRevealed: false,
    isWordMode: true,
    isClozeMode: false,
    isSentenceMode: false,
    isListeningMode: false,
    listeningScope: 'word',
    canListenSentence: true,
    activeListeningSentence: false,
    sentenceTarget: buildFullSentenceTarget(CARD),
    hasKanji: true,
    shouldShowFurigana: true,
    isFirstEncounter: false,
    visibleNuanceEs: sanitizePromptNote(CARD.nuanceEs, CARD),
    visibleGrammarNoteEs: '',
    clozeBlankText: '＿＿',
    onChangeListeningScope: vi.fn(),
    onPlayListeningAudio: vi.fn(),
    onPlayFirstEncounterAudio: vi.fn(),
    ...overrides,
  };
}

describe('PracticeStageCard', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
  });

  it('renders word mode with sanitized nuance before reveal and full nuance after reveal', () => {
    const { rerender } = render(<PracticeStageCard {...makeProps()} />);
    expect(screen.getByText('agua')).toBeInTheDocument();
    expect(screen.getByText('(agua fría)')).toBeInTheDocument();

    rerender(
      <PracticeStageCard
        {...makeProps({ phase: 'transformed', isRevealed: true, visibleNuanceEs: CARD.nuanceEs! })}
      />,
    );
    expect(screen.getByText('(agua fría (水 / mizu))')).toBeInTheDocument();
  });

  it('renders cloze blank before reveal and reveals kanji/kana afterwards', () => {
    const { rerender } = render(
      <PracticeStageCard {...makeProps({ isWordMode: false, isClozeMode: true })} />,
    );
    expect(screen.getByText('＿＿')).toBeInTheDocument();

    rerender(
      <PracticeStageCard
        {...makeProps({
          isWordMode: false,
          isClozeMode: true,
          phase: 'transformed',
          isRevealed: true,
        })}
      />,
    );
    expect(screen.getByText('水')).toBeInTheDocument();
  });

  it('renders listening mode toggles and audio buttons, plus first encounter card', async () => {
    const user = userEvent.setup();
    const onChangeListeningScope = vi.fn();
    const onPlayListeningAudio = vi.fn();
    const onPlayFirstEncounterAudio = vi.fn();

    const { rerender } = render(
      <PracticeStageCard
        {...makeProps({
          isWordMode: false,
          isListeningMode: true,
          onChangeListeningScope,
          onPlayListeningAudio,
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Oración' }));
    expect(onChangeListeningScope).toHaveBeenCalledWith('sentence');
    await user.click(screen.getByRole('button', { name: /Escuchar/ }));
    expect(onPlayListeningAudio).toHaveBeenCalledWith(0.95);
    await user.click(screen.getByRole('button', { name: /Lento/ }));
    expect(onPlayListeningAudio).toHaveBeenCalledWith(0.7);

    rerender(
      <PracticeStageCard
        {...makeProps({
          isFirstEncounter: true,
          onPlayFirstEncounterAudio,
        })}
      />,
    );
    expect(screen.getByText('Primera vez')).toBeInTheDocument();
    expect(screen.getByText('mizu')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Escuchar pronunciación' }));
    expect(onPlayFirstEncounterAudio).toHaveBeenCalledWith(0.95);
  });
});
