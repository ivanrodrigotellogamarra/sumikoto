import React, { useMemo, useState } from 'react';
import { soundEngine } from '../core/audio';
import { parseFuriganaTokens } from '../core/japaneseInput';
import {
  buildCustomDeckFromParsed,
  type ParsedSubtitleDeckResult,
} from '../core/subtitleDeckGenerator';
import type { CustomDeck } from '../types/app';

interface GeneratedDeckCardProps {
  parsed: ParsedSubtitleDeckResult;
  onSaveDeck?: (deck: CustomDeck) => Promise<void>;
  onPracticeDeck?: (deckId: string) => Promise<void>;
  compact?: boolean;
}

function renderAnnotatedJa(raw: string): React.ReactNode {
  const tokens = parseFuriganaTokens(raw);
  return tokens.map((tok, idx) =>
    tok.reading ? (
      <ruby key={idx} className="subdeck-ruby">
        {tok.text}
        <rt>{tok.reading}</rt>
      </ruby>
    ) : (
      <React.Fragment key={idx}>{tok.text}</React.Fragment>
    ),
  );
}

export const GeneratedDeckCard: React.FC<GeneratedDeckCardProps> = ({
  parsed,
  onSaveDeck,
  onPracticeDeck,
  compact = false,
}) => {
  const [deckName, setDeckName] = useState(parsed.deckName);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(parsed.cards.map((c) => c.id)),
  );
  const [saving, setSaving] = useState(false);
  const [savedDeckId, setSavedDeckId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState('');

  const selectedCount = useMemo(() => selectedIds.size, [selectedIds]);

  const toggleId = (id: string) => {
    soundEngine.playHover();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    soundEngine.playHover();
    if (selectedIds.size === parsed.cards.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(parsed.cards.map((c) => c.id)));
    }
  };

  const handleSave = async (practiceAfter: boolean) => {
    if (!onSaveDeck || selectedIds.size === 0 || saving) return;
    setSaving(true);
    setStatusNote('');
    try {
      const deck = buildCustomDeckFromParsed(
        parsed,
        Array.from(selectedIds),
        deckName,
      );
      await onSaveDeck(deck);
      setSavedDeckId(deck.id);
      soundEngine.playConfirm();
      if (practiceAfter && onPracticeDeck) {
        await onPracticeDeck(deck.id);
      } else {
        setStatusNote(`Mazo «${deck.name}» guardado (${deck.cards.length} tarjetas).`);
      }
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'No se pudo guardar el mazo.');
    } finally {
      setSaving(false);
    }
  };

  if (parsed.cards.length === 0) {
    return (
      <div className={`subdeck-card ${compact ? 'is-compact' : ''}`}>
        <div className="subdeck-empty-notice">
          Todas las palabras detectadas ({parsed.excludedMasteredCount}) ya estaban dominadas en tu
          perfil. Desactiva «Excluir palabras ya dominadas» si quieres crear el mazo de todas
          formas.
        </div>
      </div>
    );
  }

  return (
    <div className={`subdeck-card ${compact ? 'is-compact' : ''}`}>
      <div className="subdeck-head">
        <div className="subdeck-head-left">
          <span className="subdeck-badge" lang="ja">
            冊 Mazo generado
          </span>
          <input
            type="text"
            className="subdeck-name-input"
            aria-label="Nombre del mazo generado"
            value={deckName}
            onChange={(e) => setDeckName(e.target.value)}
            placeholder="Nombre del mazo"
          />
        </div>
        <button
          type="button"
          className="subdeck-mini-btn"
          onClick={toggleAll}
        >
          {selectedCount === parsed.cards.length ? 'Quitar todas' : 'Marcar todas'}
        </button>
      </div>

      {parsed.excludedMasteredCount > 0 ? (
        <div className="subdeck-excluded-pill">
          Se excluyeron <strong>{parsed.excludedMasteredCount}</strong>{' '}
          {parsed.excludedMasteredCount === 1
            ? 'palabra que ya dominas'
            : 'palabras que ya dominas'}
          .
        </div>
      ) : null}

      <div className="subdeck-cards-list">
        {parsed.cards.map((card) => {
          const checked = selectedIds.has(card.id);
          return (
            <label
              key={card.id}
              className={`subdeck-card-row ${checked ? 'is-checked' : ''}`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleId(card.id)}
              />
              <div className="subdeck-card-content">
                <div className="subdeck-card-main">
                  <strong className="subdeck-kanji" lang="ja">
                    {card.kanji}
                  </strong>
                  {card.kana && card.kana !== card.kanji ? (
                    <span className="subdeck-kana" lang="ja">
                      {card.kana}
                    </span>
                  ) : null}
                  <span className="subdeck-meaning">{card.meaningEs}</span>
                  <span className="subdeck-cat">{card.category}</span>
                </div>
                {card.fullSentenceJa ? (
                  <div className="subdeck-sentence">
                    <span className="subdeck-sent-ja" lang="ja">
                      {renderAnnotatedJa(card.fullSentenceJa)}
                    </span>
                    {card.fullSentenceEs ? (
                      <span className="subdeck-sent-es">{card.fullSentenceEs}</span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </label>
          );
        })}
      </div>

      {parsed.grammarPoints.length > 0 ? (
        <div className="subdeck-grammar-summary">
          <strong>Gramática incluida ({parsed.grammarPoints.length}):</strong>{' '}
          {parsed.grammarPoints.map((g) => g.badge || g.title).join(' · ')}
        </div>
      ) : null}

      <div className="subdeck-actions">
        <span className="subdeck-count-label">
          {selectedCount} / {parsed.cards.length} seleccionadas
        </span>
        <div className="subdeck-btn-row">
          {savedDeckId ? (
            <span className="subdeck-saved-tag">Guardado ✓</span>
          ) : null}
          <button
            type="button"
            className="kotobako-ink-btn is-mini"
            disabled={!onSaveDeck || selectedCount === 0 || saving}
            onClick={() => void handleSave(false)}
          >
            {saving ? 'Guardando…' : 'Guardar mazo'}
          </button>
          {onPracticeDeck ? (
            <button
              type="button"
              className="kotobako-ink-btn is-mini is-primary-ink"
              disabled={!onSaveDeck || selectedCount === 0 || saving}
              onClick={() => void handleSave(true)}
            >
              Guardar y practicar
            </button>
          ) : null}
        </div>
      </div>

      {statusNote ? <div className="subdeck-status-note">{statusNote}</div> : null}
    </div>
  );
};
