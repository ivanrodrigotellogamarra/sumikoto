import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS } from '../../core/storage';
import { createWebDevPlatformAdapter, resetPlatform, setPlatform } from '../../platform';
import type { PracticeCard } from '../../types/app';
import { KanjiModal } from './KanjiModal';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

const KANJI_CARDS: PracticeCard[] = [
  {
    id: 'k1',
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
  },
  {
    id: 'k2',
    rank: 2,
    sourceGroup: 'core200',
    kana: 'たべる',
    kanji: '食べる',
    commonKanji: true,
    romajiHints: ['taberu'],
    meaningEs: 'comer',
    category: 'Verbos',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
  },
  {
    id: 'kana-only',
    rank: 3,
    sourceGroup: 'core200',
    kana: 'ある',
    kanji: 'ある',
    commonKanji: false,
    romajiHints: ['aru'],
    meaningEs: 'haber',
    category: 'Verbos',
    script: 'hiragana',
    wordKind: 'abstract',
    usualKana: true,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
  },
];

describe('KanjiModal', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    setPlatform(createWebDevPlatformAdapter());
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
  });

  afterEach(() => {
    resetPlatform();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('filters to kanji cards, toggles a block, starts a session with slots, and closes via back', async () => {
    const onClose = vi.fn();
    render(
      <KanjiModal
        activeProfile={null}
        builtinCards={KANJI_CARDS}
        customDecks={[]}
        activeDeckId="builtin"
        options={{ ...DEFAULT_OPTIONS }}
        onChangeDeckId={vi.fn()}
        onClose={onClose}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/2 palabras con kanji/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Bloque 1/i }));
    expect(screen.getByRole('button', { name: /Trazar \(2 palabras/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Trazar \(2 palabras/ }));
    expect(screen.getByLabelText('Progreso de kanjis de la palabra')).toBeInTheDocument();
    expect(screen.getByText('agua')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← Atrás' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('switches to Palabra completa and completes 言う in one recognized stroke submission', async () => {
    const recogMock = vi.fn(async () => ['言う']);
    (
      window as unknown as {
        sumikotoAPI: { recognizeHandwriting: typeof recogMock };
      }
    ).sumikotoAPI = { recognizeHandwriting: recogMock };

    const cards: PracticeCard[] = [
      {
        id: 'iu',
        rank: 1,
        sourceGroup: 'core200',
        kana: 'いう',
        kanji: '言う',
        commonKanji: true,
        romajiHints: ['iu'],
        meaningEs: 'Decir',
        category: 'Verbos',
        script: 'hiragana',
        wordKind: 'concrete',
        usualKana: false,
        contextBeforeJa: '{友達|ともだち}に「ありがとう」と',
        contextAfterJa: '。',
        contextEs: 'Voy a [decir] "gracias" a mi amigo.',
      },
    ];

    render(
      <KanjiModal
        activeProfile={null}
        builtinCards={cards}
        customDecks={[]}
        activeDeckId="builtin"
        options={{ ...DEFAULT_OPTIONS, autoVoice: false }}
        onChangeDeckId={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Palabra completa' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Palabra completa' }));
    expect(screen.queryByRole('button', { name: 'Con kana' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /palabra completa\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /palabra completa\)/i }));

    expect(screen.getByLabelText('Progreso de la palabra completa')).toBeInTheDocument();
    expect(screen.queryByText('いう')).not.toBeInTheDocument();
    const canvas = screen.getByLabelText('Lienzo de trazo de palabra completa');
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 40, clientY: 60 });
    fireEvent.pointerMove(canvas, { pointerId: 1, button: 0, clientX: 120, clientY: 80 });
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 120, clientY: 80 });

    fireEvent.click(screen.getByRole('button', { name: /Comprobar \(OK\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/¡Excelente! Trazaste 言う/)).toBeInTheDocument();
    });
    expect(recogMock).toHaveBeenCalledTimes(1);
    delete (window as unknown as { sumikotoAPI?: unknown }).sumikotoAPI;
  });

  it('switches to Oración completa and completes a sentence progressively in 2 chunks', async () => {
    const recogMock = vi
      .fn()
      .mockResolvedValueOnce(['友達に'])
      .mockResolvedValueOnce(['ありがとうと言う']);
    (
      window as unknown as {
        sumikotoAPI: { recognizeHandwriting: typeof recogMock };
      }
    ).sumikotoAPI = { recognizeHandwriting: recogMock };

    const cards: PracticeCard[] = [
      {
        id: 'iu',
        rank: 1,
        sourceGroup: 'core200',
        kana: 'いう',
        kanji: '言う',
        commonKanji: true,
        romajiHints: ['iu'],
        meaningEs: 'Decir',
        category: 'Verbos',
        script: 'hiragana',
        wordKind: 'concrete',
        usualKana: false,
        contextBeforeJa: '{友達|ともだち}に「ありがとう」と',
        contextAfterJa: '。',
        contextEs: 'Voy a [decir] "gracias" a mi amigo.',
      },
    ];

    render(
      <KanjiModal
        activeProfile={null}
        builtinCards={cards}
        customDecks={[]}
        activeDeckId="builtin"
        options={{ ...DEFAULT_OPTIONS, autoVoice: false }}
        onChangeDeckId={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Oración completa' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Oración completa' }));
    expect(screen.queryByRole('button', { name: 'Con kana' })).not.toBeInTheDocument();
    expect(screen.getByText(/1 oraciones con kanji/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Trazar \(1 oración/i }));

    expect(screen.getByLabelText('Progreso de la oración')).toBeInTheDocument();
    expect(screen.getByText('Voy a decir "gracias" a mi amigo.')).toBeInTheDocument();
    expect(screen.queryByText('ともだちに「ありがとう」という。')).not.toBeInTheDocument();
    expect(screen.getByText('「')).toBeInTheDocument();

    const drawStrokeAndCheck = () => {
      const canvas = screen.getByLabelText('Lienzo de trazo de oración completa');
      fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 40, clientY: 60 });
      fireEvent.pointerMove(canvas, { pointerId: 1, button: 0, clientX: 160, clientY: 80 });
      fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 160, clientY: 80 });
      fireEvent.click(screen.getByRole('button', { name: /Comprobar \(OK\)/i }));
    };

    drawStrokeAndCheck();
    await waitFor(() => {
      expect(screen.getByText(/¡Bien! «友達に»/)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /↶ Tramo/ })).toBeInTheDocument();

    drawStrokeAndCheck();
    await waitFor(() => {
      expect(screen.getByText(/¡Excelente! Completaste la oración/)).toBeInTheDocument();
    });
    expect(recogMock).toHaveBeenCalledTimes(2);
    delete (window as unknown as { sumikotoAPI?: unknown }).sumikotoAPI;
  });
});
