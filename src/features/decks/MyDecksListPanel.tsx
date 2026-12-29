import React from 'react';
import { soundEngine } from '../../core/audio';
import { hasSentenceContext } from '../../core/japaneseInput';
import type { CustomDeck } from '../../types/app';

export interface MyDecksListPanelProps {
  builtinCount: number;
  customDecks: CustomDeck[];
  onPracticeDeck: (deckId: string) => void;
  onEditDeck: (deck: CustomDeck) => void;
  onExportDeck: (deck: CustomDeck) => void;
  onDeleteDeck: (deckId: string) => Promise<void>;
}

export const MyDecksListPanel: React.FC<MyDecksListPanelProps> = ({
  builtinCount,
  customDecks,
  onPracticeDeck,
  onEditDeck,
  onExportDeck,
  onDeleteDeck,
}) => (
  <div className="decks-list-panel">
    <div className="deck-card-row is-builtin">
      <div className="deck-card-info">
        <div className="deck-card-top">
          <strong>Mazo integrado SUMIKOTO</strong>
          <span className="kotobako-ink-tag is-category">Base</span>
        </div>
        <span>{builtinCount} palabras y oraciones · Compatible con los 3 modos</span>
      </div>
      <div className="deck-card-actions">
        <button
          type="button"
          className="kotobako-ink-btn is-accent"
          onClick={() => {
            soundEngine.playConfirm();
            onPracticeDeck('builtin');
          }}
        >
          Practicar ahora →
        </button>
      </div>
    </div>

    {customDecks.length === 0 ? (
      <p className="decks-empty-msg">
        Todavía no importaste ni creaste mazos propios en este perfil.
      </p>
    ) : (
      customDecks.map((d) => {
        const sCount = d.cards.filter((c) => hasSentenceContext(c)).length;
        const imgCount = d.cards.filter((c) => Boolean(c.customImageDataUrl)).length;
        const audioCount = d.cards.filter((c) => Boolean(c.customAudioDataUrl)).length;
        const gramCount = d.grammarPoints?.length ?? 0;
        const details = [
          `${d.cards.length} ${d.cards.length === 1 ? 'tarjeta' : 'tarjetas'}`,
          `${sCount} ${sCount === 1 ? 'oración' : 'oraciones'}`,
        ];
        if (imgCount > 0) details.push(`${imgCount} ${imgCount === 1 ? 'dibujo' : 'dibujos'}`);
        if (audioCount > 0) details.push(`${audioCount} ${audioCount === 1 ? 'audio' : 'audios'}`);
        if (gramCount > 0) details.push(`${gramCount} gramática`);

        return (
          <div key={d.id} className="deck-card-row">
            <div className="deck-card-info">
              <div className="deck-card-top">
                <strong>{d.name}</strong>
                <span className="kotobako-ink-tag is-user">{d.sourceFormat.toUpperCase()}</span>
              </div>
              <span>{details.join(' · ')}</span>
            </div>
            <div className="deck-card-actions">
              <button
                type="button"
                className="kotobako-ink-btn is-accent is-mini"
                onClick={() => {
                  soundEngine.playConfirm();
                  onPracticeDeck(d.id);
                }}
              >
                Practicar
              </button>
              <button
                type="button"
                className="kotobako-ink-btn is-mini"
                onClick={() => onEditDeck(d)}
              >
                Editar
              </button>
              <button
                type="button"
                className="kotobako-ink-btn is-mini"
                onClick={() => onExportDeck(d)}
              >
                Exportar
              </button>
              <button
                type="button"
                className="kotobako-ink-btn is-mini is-danger-outline"
                onClick={() => {
                  soundEngine.playCancel();
                  void onDeleteDeck(d.id);
                }}
              >
                Eliminar
              </button>
            </div>
          </div>
        );
      })
    )}
  </div>
);
