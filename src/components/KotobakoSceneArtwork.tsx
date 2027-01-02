import React, { Suspense, lazy } from 'react';
import type { KotobakoWord } from '../data/kotobakoWords';

const KotobakoRpgArt = lazy(() =>
  import('./KotobakoRpgArt').then((m) => ({ default: m.KotobakoRpgArt })),
);
const KotobakoMiniScene = lazy(() =>
  import('./KotobakoMiniScene').then((m) => ({ default: m.KotobakoMiniScene })),
);

export interface KotobakoSceneArtworkProps {
  word: KotobakoWord;
  isPixel: boolean;
  compact?: boolean;
}

export const KotobakoSceneArtwork: React.FC<KotobakoSceneArtworkProps> = ({
  word,
  isPixel,
  compact,
}) => (
  <Suspense fallback={null}>
    {isPixel ? (
      <KotobakoRpgArt word={word} compact={compact} />
    ) : (
      <KotobakoMiniScene word={word} compact={compact} />
    )}
  </Suspense>
);
