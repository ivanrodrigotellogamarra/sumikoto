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
});
