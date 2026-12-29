import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import type { ParsedSubtitleDeckResult } from '../core/subtitleDeckGenerator';
import { GeneratedDeckCard } from './GeneratedDeckCard';

const PARSED_DECK: ParsedSubtitleDeckResult = {
  deckName: 'Mazo Inicial',
  deckIdSeed: 'sub_test_1',
  excludedMasteredCount: 1,
  cards: [
    {
      id: 'c1',
      rank: 1,
      sourceGroup: 'custom',
      kanji: '水',
      kana: 'みず',
      commonKanji: true,
      romajiHints: ['mizu'],
      meaningEs: 'agua',
      category: 'Básico',
      script: 'hiragana',
      wordKind: 'concrete',
      usualKana: false,
      contextBeforeJa: '',
      contextAfterJa: '',
      contextEs: 'Bebo agua.',
      fullSentenceJa: '{水|みず}を飲む。',
      fullSentenceEs: 'Bebo agua.',
    },
    {
      id: 'c2',
      rank: 2,
      sourceGroup: 'custom',
      kanji: '山',
      kana: 'やま',
      commonKanji: true,
      romajiHints: ['yama'],
      meaningEs: 'montaña',
      category: 'Naturaleza',
      script: 'hiragana',
      wordKind: 'concrete',
      usualKana: false,
      contextBeforeJa: '',
      contextAfterJa: '',
      contextEs: '',
    },
  ],
  grammarPoints: [
    {
      id: 'g1',
      category: 'particulas_basicas',
      badge: 'を',
      title: 'Objeto',
      summaryEs: 'Marca objeto directo.',
      formula: [{ text: 'を', highlight: true }],
      explanationEs: 'Explicación',
      examples: [],
      deckMatchRegex: 'を',
      isCustomDeckPoint: true,
    },
  ],
};

beforeEach(() => {
  vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
  vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
});

describe('GeneratedDeckCard', () => {
  it('renders empty notice when all words were excluded as mastered', () => {
    render(<GeneratedDeckCard parsed={{ ...PARSED_DECK, cards: [], excludedMasteredCount: 4 }} />);
    expect(screen.getByText(/Todas las palabras detectadas \(4\)/)).toBeInTheDocument();
  });

  it('renders ruby sentences, toggles selection, edits deck name, and disables save at 0 selected', () => {
    const onSaveDeck = vi.fn(async () => undefined);
    const { container } = render(
      <GeneratedDeckCard parsed={PARSED_DECK} onSaveDeck={onSaveDeck} />,
    );

    expect(container.querySelector('ruby')).toBeInTheDocument();
    expect(screen.getByText(/Se excluyeron/)).toBeInTheDocument();
    expect(screen.getByText(/Gramática incluida \(1\)/)).toBeInTheDocument();

    const nameInput = screen.getByRole('textbox', { name: 'Nombre del mazo generado' });
    fireEvent.change(nameInput, { target: { value: 'Mi Mazo Editado' } });
    expect(nameInput).toHaveValue('Mi Mazo Editado');

    // Toggle all off disables Save button
    fireEvent.click(screen.getByRole('button', { name: 'Quitar todas' }));
    expect(screen.getByText('0 / 2 seleccionadas')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar mazo' })).toBeDisabled();

    // Toggle all on, then uncheck first card
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas' }));
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]);
    expect(screen.getByText('1 / 2 seleccionadas')).toBeInTheDocument();
  });

  it('saves filtered deck, triggers practice callback, and shows error on rejection', async () => {
    const onSaveDeck = vi.fn(async () => undefined);
    const onPracticeDeck = vi.fn(async () => undefined);

    render(
      <GeneratedDeckCard
        parsed={PARSED_DECK}
        onSaveDeck={onSaveDeck}
        onPracticeDeck={onPracticeDeck}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'Nombre del mazo generado' }), {
      target: { value: 'Renombrado' },
    });
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar mazo' }));

    await waitFor(() => {
      expect(screen.getByText('Guardado ✓')).toBeInTheDocument();
    });
    expect(onSaveDeck).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'sub_test_1',
        name: 'Renombrado',
        cards: [expect.objectContaining({ id: 'c2', rank: 1 })],
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Guardar y practicar' }));
    await waitFor(() => {
      expect(onPracticeDeck).toHaveBeenCalledWith('sub_test_1');
    });

    // Error state
    const failingSave = vi.fn(async () => {
      throw new Error('Fallo de disco');
    });
    const { container } = render(
      <GeneratedDeckCard parsed={PARSED_DECK} onSaveDeck={failingSave} />,
    );
    const buttons = container.querySelectorAll('button.kotobako-ink-btn');
    fireEvent.click(buttons[0]);
    await waitFor(() => {
      expect(screen.getByText('Fallo de disco')).toBeInTheDocument();
    });
  });
});
