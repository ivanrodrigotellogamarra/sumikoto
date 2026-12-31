import React from 'react';
import { soundEngine } from '../../core/audio';
import type { AppOptions, CustomDeck, PracticeCard, Profile } from '../../types/app';
import { KanjiSessionView } from './KanjiSessionView';
import { KanjiSetupView } from './KanjiSetupView';
import { KanjiSummaryView } from './KanjiSummaryView';
import { useKanjiSession } from './useKanjiSession';

export interface KanjiModalProps {
  activeProfile: Profile | null;
  builtinCards: PracticeCard[];
  customDecks: CustomDeck[];
  activeDeckId: string;
  options: AppOptions;
  onChangeDeckId: (deckId: string) => void;
  onClose: () => void;
}

export const KanjiModal: React.FC<KanjiModalProps> = ({
  activeProfile,
  builtinCards,
  customDecks,
  activeDeckId,
  options,
  onChangeDeckId,
  onClose,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel ? './assets/pixel/bg_kotobako.png' : './assets/sumie/bg_kana_sumie.png';

  const k = useKanjiSession({
    activeProfile,
    builtinCards,
    customDecks,
    activeDeckId,
    options,
    onClose,
  });

  const modePillLabel =
    k.practiceMode === 'word'
      ? '✎ Palabra completa'
      : k.practiceMode === 'sentence'
        ? '✎ Oración completa'
        : '✎ 1 kanji';

  return (
    <div
      className={`kotobako-screen is-kanji-screen ${isPixel ? 'is-pixel-kanji' : 'is-sumie-kanji'}`}
      role="dialog"
      aria-modal="true"
      aria-label="Práctica de Kanji con tableta gráfica"
    >
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        <header className="kotobako-ink-header">
          <button
            type="button"
            className="kotobako-ink-btn is-back"
            onClick={() => {
              k.clearTimers();
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">KANJI</h2>
            {k.view === 'setup' ? (
              <div className="kotobako-ink-meta">
                <span>
                  {k.activeDeckName} · {k.sourceKanjiCards.length}{' '}
                  {k.practiceMode === 'sentence' ? 'oraciones con kanji' : 'palabras con kanji'} ·
                  Solo tableta
                </span>
              </div>
            ) : (
              <div className="kotobako-ink-meta">
                <span>
                  {k.view === 'summary' ? k.deck.length : Math.min(k.deck.length, k.index + 1)} /{' '}
                  {k.deck.length}
                </span>
                <span>·</span>
                <span>Kanjis: {k.kanjisDrawnCount}</span>
                <span>·</span>
                <span>Aciertos: {k.wordsCompletedCount}</span>
                <span>·</span>
                <span>Racha: {k.streak}</span>
              </div>
            )}
          </div>

          <div className="kotobako-ink-tags">
            {k.view === 'session' ? (
              <button
                type="button"
                className="kotobako-ink-btn is-header-action"
                onClick={() => {
                  k.clearTimers();
                  soundEngine.playHover();
                  k.setView('setup');
                }}
              >
                Lista
              </button>
            ) : null}
            <span className="kotobako-ink-tag is-category">{modePillLabel}</span>
            {activeProfile ? (
              <span className="kotobako-ink-tag is-user">{activeProfile.name}</span>
            ) : null}
          </div>
        </header>

        <div
          className={`kotobako-scroll-body ${k.view === 'setup' ? 'is-selector' : 'is-kanji-body'}`}
        >
          {k.view === 'setup' ? (
            <KanjiSetupView
              activeDeckId={activeDeckId}
              customDecks={customDecks}
              deckKanjiCounts={k.deckKanjiCounts}
              sourceKanjiCards={k.sourceKanjiCards}
              filteredCards={k.filteredCards}
              groupedBlocks={k.groupedBlocks}
              selectedIds={k.selectedIds}
              selectedSet={k.selectedSet}
              masteredSet={k.masteredSet}
              nextIncompleteBlock={k.nextIncompleteBlock}
              targetStartCards={k.targetStartCards}
              targetStartKanjiCount={k.targetStartKanjiCount}
              settings={k.settings}
              searchQuery={k.searchQuery}
              rangeFrom={k.rangeFrom}
              rangeTo={k.rangeTo}
              scope={k.scope}
              onChangeDeckId={onChangeDeckId}
              onSetScope={k.setScope}
              onSetSearchQuery={k.setSearchQuery}
              onSetRangeFrom={k.setRangeFrom}
              onSetRangeTo={k.setRangeTo}
              onUpdateSettings={k.updateSettings}
              onUpdateSelection={k.updateSelection}
              onToggleCard={k.toggleCard}
              onToggleBlock={k.toggleBlock}
              onSelectNextBlock={k.selectNextBlock}
              onStartSession={k.startSessionWithCards}
            />
          ) : k.view === 'summary' ? (
            <KanjiSummaryView
              practiceMode={k.practiceMode}
              activeDeckName={k.activeDeckName}
              deck={k.deck}
              wordsCompletedCount={k.wordsCompletedCount}
              kanjisDrawnCount={k.kanjisDrawnCount}
              bestStreak={k.bestStreak}
              missedCards={k.missedCards}
              onClose={onClose}
              onBackToSetup={() => k.setView('setup')}
              onRetry={() => k.startSessionWithCards(k.deck)}
            />
          ) : k.currentCard ? (
            <KanjiSessionView
              practiceMode={k.practiceMode}
              currentCard={k.currentCard}
              exerciseTarget={k.exerciseTarget}
              index={k.index}
              wordChars={k.wordChars}
              kanjiIndices={k.kanjiIndices}
              activeKanjiPos={k.activeKanjiPos}
              completedPositions={k.completedPositions}
              committedText={k.committedText}
              committedCharCount={k.committedCharCount}
              canUndoCommitted={k.committedChunks.length > 0}
              expectedKanji={k.expectedKanji}
              extraKanjiChars={k.extraKanjiChars}
              wordPhase={k.wordPhase}
              isRevealed={k.isRevealed}
              feedbackMsg={k.feedbackMsg}
              feedbackTone={k.feedbackTone}
              wrongShake={k.wrongShake}
              isPixel={isPixel}
              settings={k.settings}
              options={options}
              onRecognized={k.handleKanjiRecognized}
              onSequenceRecognized={k.handleSequenceRecognized}
              onUndoCommitted={k.handleUndoCommittedChunk}
              onClearCommitted={k.handleClearCommitted}
              onSkip={k.handleSkipWord}
              onAdvance={k.advanceToNextWord}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
};
