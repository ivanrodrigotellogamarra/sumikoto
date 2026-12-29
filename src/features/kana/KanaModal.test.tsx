import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS } from '../../core/storage';
import { createWebDevPlatformAdapter, resetPlatform, setPlatform } from '../../platform';
import { KanaModal } from './KanaModal';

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

describe('KanaModal', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    setPlatform(createWebDevPlatformAdapter());
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playKanaCorrect').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playKanjiTransform').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playWrong').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'speakKana').mockImplementation(() => {});
  });

  afterEach(() => {
    resetPlatform();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads setup, completes a single-kana session into summary, and opens/closes settings', async () => {
    render(
      <KanaModal
        activeProfile={null}
        options={{ ...DEFAULT_OPTIONS, disableScreenShake: true, disableFlashingEffects: true }}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Ninguno' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Ninguno' }));
    const startBtn = screen.getByRole('button', { name: 'Comenzar práctica →' });
    expect(startBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'あ' }));
    expect(startBtn).not.toBeDisabled();
    fireEvent.click(startBtn);

    expect(screen.getByLabelText('Escribe la lectura en romaji')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ajustes del modo Kana' }));
    expect(screen.getByRole('dialog', { name: 'Ajustes de práctica KANA' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Listo' })[0]);
    expect(
      screen.queryByRole('dialog', { name: 'Ajustes de práctica KANA' }),
    ).not.toBeInTheDocument();

    const input = screen.getByLabelText('Escribe la lectura en romaji');
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('¡Sesión completada!')).toBeInTheDocument();
    });
    expect(screen.getByText(/100% de precisión/)).toBeInTheDocument();
  });
});
