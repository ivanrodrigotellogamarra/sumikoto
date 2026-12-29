import { useEffect, useMemo, useState } from 'react';
import { computeTimeSrsSummary, type TimeSrsSummary } from '../core/srs';
import type { CustomDeck, PracticeCard, Profile } from '../types/app';

export function useSrsClock(
  activeProfile: Profile | null,
  builtinCards: readonly PracticeCard[],
  customDecks: readonly CustomDeck[],
): {
  srsNowTick: number;
  allProfileCardIds: Set<string>;
  timeSrsSummary: TimeSrsSummary;
} {
  const [srsNowTick, setSrsNowTick] = useState(() => Date.now());

  // Reloj en vivo para la cuenta regresiva del botón REPASO SRS (estilo Wagotabi)
  useEffect(() => {
    const id = window.setInterval(() => setSrsNowTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const allProfileCardIds = useMemo(() => {
    const s = new Set<string>();
    for (const c of builtinCards) s.add(c.id);
    for (const d of customDecks) {
      for (const c of d.cards) s.add(c.id);
    }
    return s;
  }, [builtinCards, customDecks]);

  const timeSrsSummary = useMemo(
    () => computeTimeSrsSummary(activeProfile?.srsMap, allProfileCardIds, srsNowTick),
    [activeProfile?.srsMap, allProfileCardIds, srsNowTick],
  );

  return { srsNowTick, allProfileCardIds, timeSrsSummary };
}
