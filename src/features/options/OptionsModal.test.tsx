import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS } from '../../core/storage';
import { OptionsModal } from './OptionsModal';

describe('OptionsModal', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playPageTurn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('toggles mute and resets audio on the audio chapter', () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    render(
      <OptionsModal
        options={{ ...DEFAULT_OPTIONS, muted: false, voiceVolume: 0.4 }}
        initialChapter="audio"
        onChange={onChange}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ muted: true }));

    fireEvent.click(screen.getByRole('button', { name: 'Restablecer audio' }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        muted: DEFAULT_OPTIONS.muted,
        voiceVolume: DEFAULT_OPTIONS.voiceVolume,
        sfxVolume: DEFAULT_OPTIONS.sfxVolume,
        musicVolume: DEFAULT_OPTIONS.musicVolume,
      }),
    );
  });

  it('navigates via chapter tab click and closes via back button', () => {
    const onClose = vi.fn();
    render(
      <OptionsModal
        options={{ ...DEFAULT_OPTIONS }}
        initialChapter="audio"
        onChange={vi.fn()}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: /Preferencias/i }));
    expect(soundEngine.playPageTurn).toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: '← Atrás' })[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('switches between Generales and Tableta y lápiz subtabs on controls chapter', () => {
    render(
      <OptionsModal
        options={{ ...DEFAULT_OPTIONS }}
        initialChapter="controls"
        onChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('Teclas de navegación')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Tableta y lápiz' }));
    expect(screen.getByText('Botones de tableta, lápiz y teclado')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Lienzo de prueba para sensibilidad del lápiz'),
    ).toBeInTheDocument();
  });
});
