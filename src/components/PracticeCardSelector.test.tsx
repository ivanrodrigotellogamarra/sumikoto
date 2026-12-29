import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import { DEFAULT_OPTIONS } from '../core/storage';
import type { PracticeCard, SrsProgressMap, WordSrsEntry } from '../types/app';
import { PracticeCardSelector } from './PracticeCardSelector';

const NOW_ISO = '2026-01-01T12:00:00.000Z';

function makeCard(rank: number, overrides: Partial<PracticeCard> = {}): PracticeCard {
  return {
    id: `w-${rank}`,
    rank,
    sourceGroup: 'core200',
    kana: 'みず',
    kanji: '水',
    commonKanji: true,
    romajiHints: ['mizu'],
    meaningEs: `agua ${rank}`,
    category: 'basico',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
    ...overrides,
  };
}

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

const CARDS: PracticeCard[] = [
  makeCard(1, { kanji: '水', kana: 'みず', meaningEs: 'agua fría' }),
  makeCard(2, { kanji: '山', kana: 'やま', meaningEs: 'montaña alta' }),
  makeCard(3, { kanji: '木', kana: 'き', meaningEs: 'árbol verde' }),
  makeCard(4, { kanji: '火', kana: 'ひ', meaningEs: 'fuego vivo' }),
];

const SRS_MAP: SrsProgressMap = {
  'w-1': makeEntry({ wordId: 'w-1', status: 'mastered' }),
  'w-2': makeEntry({ wordId: 'w-2', status: 'trouble' }),
};

beforeEach(() => {
  vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
  vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
});

describe('PracticeCardSelector', () => {
  it('renders card tiles with rank, kanji, kana, meaning, and learned/trouble badges', () => {
    const { container } = render(
      <PracticeCardSelector
        cards={CARDS}
        customDecks={[]}
        activeDeckId="builtin"
        selectedIds={[]}
        learnedWordIds={['w-1']}
        srsMap={SRS_MAP}
        options={DEFAULT_OPTIONS}
        defaultDeckCount={CARDS.length}
        onChangeDeckId={vi.fn()}
        onChangePracticeMode={vi.fn()}
        onChangeOrderMode={vi.fn()}
        onChangeSelectedIds={vi.fn()}
        onStartPractice={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(container.querySelectorAll('.kotobako-word-tile')).toHaveLength(4);
    expect(screen.getByTitle('Aprendida')).toBeInTheDocument();
    expect(screen.getByTitle('En refuerzo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Iniciar Bloques 5 \(4\)/ })).toBeInTheDocument();
  });

  it('filters cards by accent-insensitive text, single rank, and numeric range', () => {
    const { container } = render(
      <PracticeCardSelector
        cards={CARDS}
        customDecks={[]}
        activeDeckId="builtin"
        selectedIds={[]}
        learnedWordIds={[]}
        srsMap={SRS_MAP}
        options={DEFAULT_OPTIONS}
        defaultDeckCount={CARDS.length}
        onChangeDeckId={vi.fn()}
        onChangePracticeMode={vi.fn()}
        onChangeOrderMode={vi.fn()}
        onChangeSelectedIds={vi.fn()}
        onStartPractice={vi.fn()}
      />,
    );

    const search = screen.getByRole('textbox', {
      name: 'Buscar tarjetas por texto o rango numérico',
    });

    fireEvent.change(search, { target: { value: 'arbol' } });
    expect(container.querySelectorAll('.kotobako-word-tile')).toHaveLength(1);
    expect(screen.getByText('木')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '#2' } });
    expect(container.querySelectorAll('.kotobako-word-tile')).toHaveLength(1);
    expect(screen.getByText('山')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '1-3' } });
    expect(container.querySelectorAll('.kotobako-word-tile')).toHaveLength(3);
  });

  it('toggles tile selection and triggers onStartPractice with accurate footer label', () => {
    const onChangeSelectedIds = vi.fn();
    const onStartPractice = vi.fn();

    const { container, rerender } = render(
      <PracticeCardSelector
        cards={CARDS}
        customDecks={[]}
        activeDeckId="builtin"
        selectedIds={['w-1']}
        learnedWordIds={[]}
        srsMap={SRS_MAP}
        options={DEFAULT_OPTIONS}
        defaultDeckCount={CARDS.length}
        onChangeDeckId={vi.fn()}
        onChangePracticeMode={vi.fn()}
        onChangeOrderMode={vi.fn()}
        onChangeSelectedIds={onChangeSelectedIds}
        onStartPractice={onStartPractice}
      />,
    );

    const tiles = container.querySelectorAll('.kotobako-word-tile');
    fireEvent.click(tiles[1]);
    expect(onChangeSelectedIds).toHaveBeenCalledWith(['w-1', 'w-2']);

    fireEvent.click(tiles[0]);
    expect(onChangeSelectedIds).toHaveBeenCalledWith([]);

    const startBtn = screen.getByRole('button', { name: 'Comenzar práctica (1) →' });
    fireEvent.click(startBtn);
    expect(onStartPractice).toHaveBeenCalledTimes(1);

    rerender(
      <PracticeCardSelector
        cards={CARDS}
        customDecks={[]}
        activeDeckId="builtin"
        selectedIds={[]}
        learnedWordIds={[]}
        srsMap={SRS_MAP}
        options={{ ...DEFAULT_OPTIONS, orderMode: 'sequential' }}
        defaultDeckCount={CARDS.length}
        onChangeDeckId={vi.fn()}
        onChangePracticeMode={vi.fn()}
        onChangeOrderMode={vi.fn()}
        onChangeSelectedIds={onChangeSelectedIds}
        onStartPractice={onStartPractice}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Comenzar con mazo actual (4) →' }),
    ).toBeInTheDocument();
  });
});
