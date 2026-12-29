import type { StoragePort } from '../platform/ports';
import type { CustomDeck } from '../types/deck';

export interface DeckRepository {
  loadSelection(profileId?: string | null, deckId?: string): Promise<string[]>;
  saveSelection(selectedIds: string[], profileId?: string | null, deckId?: string): Promise<void>;
  loadCustomDecks(profileId?: string | null): Promise<CustomDeck[]>;
  saveCustomDeck(profileId: string, deck: CustomDeck): Promise<CustomDeck[]>;
  deleteCustomDeck(profileId: string, deckId: string): Promise<CustomDeck[]>;
}

export function createDeckRepository(getStorage: () => StoragePort): DeckRepository {
  const selectionKey = (profileId: string | null | undefined, deckId = 'builtin') => {
    const safeDeck = deckId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return profileId ? `selection_${profileId}_${safeDeck}` : `selection_${safeDeck}`;
  };

  const loadCustomDecks = async (profileId?: string | null): Promise<CustomDeck[]> => {
    if (!profileId) return [];
    const saved = await getStorage().read<unknown>(`decks_${profileId}`);
    if (!Array.isArray(saved)) return [];
    return saved.filter((d): d is CustomDeck =>
      Boolean(
        d &&
        typeof d === 'object' &&
        typeof (d as CustomDeck).id === 'string' &&
        Array.isArray((d as CustomDeck).cards),
      ),
    );
  };

  return {
    async loadSelection(profileId, deckId = 'builtin') {
      const saved = await getStorage().read<unknown>(selectionKey(profileId, deckId));
      if (!Array.isArray(saved)) return [];
      return saved.filter((item): item is string => typeof item === 'string');
    },

    async saveSelection(selectedIds, profileId, deckId = 'builtin') {
      await getStorage().write(selectionKey(profileId, deckId), selectedIds);
    },

    loadCustomDecks,

    async saveCustomDeck(profileId, deck) {
      const current = await loadCustomDecks(profileId);
      const existingIdx = current.findIndex((d) => d.id === deck.id);
      const next =
        existingIdx >= 0
          ? current.map((d, idx) => (idx === existingIdx ? deck : d))
          : [deck, ...current];
      await getStorage().write(`decks_${profileId}`, next);
      return next;
    },

    async deleteCustomDeck(profileId, deckId) {
      const current = await loadCustomDecks(profileId);
      const next = current.filter((d) => d.id !== deckId);
      await getStorage().write(`decks_${profileId}`, next);
      return next;
    },
  };
}
