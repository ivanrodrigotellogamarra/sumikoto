import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KOTOBAKO_WORDS } from '../data/kotobakoWords';
import { KotobakoSceneArtwork } from './KotobakoSceneArtwork';

const sampleWord = KOTOBAKO_WORDS.find((w) => Boolean(w.sceneMotif)) ?? KOTOBAKO_WORDS[0];

describe('KotobakoSceneArtwork', () => {
  it('lazy-loads Sumi-e scene artwork when isPixel is false', async () => {
    const { container, rerender } = render(
      <KotobakoSceneArtwork word={sampleWord} isPixel={false} />,
    );
    await waitFor(() => {
      expect(container.querySelector('svg')).not.toBeNull();
    });

    rerender(<KotobakoSceneArtwork word={sampleWord} isPixel={false} compact />);
    await waitFor(() => {
      expect(container.querySelector('svg')).not.toBeNull();
    });
  });

  it('lazy-loads Pixel RPG artwork when isPixel is true', async () => {
    const { container, rerender } = render(
      <KotobakoSceneArtwork word={sampleWord} isPixel={true} />,
    );
    await waitFor(() => {
      expect(container.querySelector('canvas.kotobako-rpg-canvas')).not.toBeNull();
    });

    rerender(<KotobakoSceneArtwork word={sampleWord} isPixel={true} compact />);
    await waitFor(() => {
      expect(container.querySelector('canvas.kotobako-rpg-canvas')).not.toBeNull();
    });
  });
});
