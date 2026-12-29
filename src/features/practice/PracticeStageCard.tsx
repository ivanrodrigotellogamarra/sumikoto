import React from 'react';
import { AudioSpeakerIcon } from '../../components/AudioIcon';
import { KotobakoMiniScene } from '../../components/KotobakoMiniScene';
import { KotobakoRpgArt } from '../../components/KotobakoRpgArt';
import { soundEngine } from '../../core/audio';
import type { FullSentenceTarget } from '../../core/japaneseInput';
import type { KotobakoWord } from '../../data/kotobakoWords';
import type { AppOptions, PracticeCard } from '../../types/app';
import { renderAnnotatedJa, renderContextSpanish, renderTokensReveal } from './practiceMarkup';
import type { CardPhase } from './practiceUtils';

export interface PracticeStageCardProps {
  currentCard: PracticeCard;
  options: AppOptions;
  isPixel: boolean;
  phase: CardPhase;
  isRevealed: boolean;
  isWordMode: boolean;
  isClozeMode: boolean;
  isSentenceMode: boolean;
  isListeningMode: boolean;
  listeningScope: 'word' | 'sentence';
  canListenSentence: boolean;
  activeListeningSentence: boolean;
  sentenceTarget: FullSentenceTarget | null;
  hasKanji: boolean;
  shouldShowFurigana: boolean;
  isFirstEncounter: boolean;
  visibleNuanceEs: string;
  visibleGrammarNoteEs: string;
  clozeBlankText: string;
  onChangeListeningScope: (scope: 'word' | 'sentence') => void;
  onPlayListeningAudio: (rate: number) => void;
  onPlayFirstEncounterAudio: (rate: number) => void;
}

export const PracticeStageCard: React.FC<PracticeStageCardProps> = ({
  currentCard,
  options,
  isPixel,
  phase,
  isRevealed,
  isWordMode,
  isClozeMode,
  isSentenceMode,
  isListeningMode,
  listeningScope,
  canListenSentence,
  activeListeningSentence,
  sentenceTarget,
  hasKanji,
  shouldShowFurigana,
  isFirstEncounter,
  visibleNuanceEs,
  visibleGrammarNoteEs,
  clozeBlankText,
  onChangeListeningScope,
  onPlayListeningAudio,
  onPlayFirstEncounterAudio,
}) => {
  return (
    <>
      <div
        className={`kotobako-stage ${
          isWordMode ? 'is-scene-only' : isSentenceMode ? 'is-sentence-mode' : 'is-context-only'
        }`}
      >
        {isListeningMode ? (
          <div className="kotobako-listening-card">
            <div className="listening-top-row">
              <span className="sentence-prompt-kicker">
                {phase === 'typing'
                  ? 'Escucha con atención y escribe en japonés'
                  : 'Audio y transcripción'}
              </span>
              {canListenSentence ? (
                <div
                  className="listening-scope-toggle"
                  role="group"
                  aria-label="Alcance de escucha"
                >
                  <button
                    type="button"
                    className={`listening-scope-btn ${listeningScope === 'word' ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      onChangeListeningScope('word');
                    }}
                  >
                    Palabra
                  </button>
                  <button
                    type="button"
                    className={`listening-scope-btn ${listeningScope === 'sentence' ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playHover();
                      onChangeListeningScope('sentence');
                    }}
                  >
                    Oración
                  </button>
                </div>
              ) : null}
            </div>

            <div className="listening-wave-seal" aria-hidden="true">
              <span lang="ja">聴</span>
              <i className="listening-bar b1" />
              <i className="listening-bar b2" />
              <i className="listening-bar b3" />
              <i className="listening-bar b4" />
              <i className="listening-bar b5" />
            </div>

            <div className="listening-actions-row">
              <button
                type="button"
                className="kotobako-ink-btn is-mini is-accent has-inline-audio-icon"
                onClick={() => onPlayListeningAudio(0.95)}
              >
                <AudioSpeakerIcon className="audio-speaker-svg is-inline" />
                <span>Escuchar</span>
              </button>
              <button
                type="button"
                className="kotobako-ink-btn is-mini"
                onClick={() => onPlayListeningAudio(0.7)}
              >
                🐢 Lento (0.7×)
              </button>
            </div>

            {phase !== 'typing' ? (
              <div className="listening-reveal-box">
                <strong lang="ja">
                  {activeListeningSentence && sentenceTarget ? (
                    renderTokensReveal(sentenceTarget.tokens, shouldShowFurigana)
                  ) : hasKanji && shouldShowFurigana ? (
                    <ruby>
                      {currentCard.kanji}
                      <rt>{currentCard.kana}</rt>
                    </ruby>
                  ) : (
                    currentCard.kanji
                  )}
                </strong>
                <span>
                  {activeListeningSentence && sentenceTarget
                    ? sentenceTarget.cleanEs
                    : currentCard.meaningEs}
                </span>
              </div>
            ) : null}
          </div>
        ) : isWordMode ? (
          <div className="kotobako-scene-pane">
            <div className="kotobako-scene-frame">
              <svg
                className="kotobako-art-frame-svg"
                viewBox="0 0 180 116"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <polygon
                  points="9,2 171,2 171,9 178,9 178,107 171,107 171,114 9,114 9,107 2,107 2,9 9,9"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                />
                <polygon
                  points="12.5,5.5 167.5,5.5 167.5,12.5 174.5,12.5 174.5,103.5 167.5,103.5 167.5,110.5 12.5,110.5 12.5,103.5 5.5,103.5 5.5,12.5 12.5,12.5"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.58"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              {currentCard.customImageDataUrl ? (
                <img
                  src={currentCard.customImageDataUrl}
                  alt={currentCard.meaningEs}
                  className="custom-word-drawing-img"
                  draggable={false}
                />
              ) : currentCard.sceneMotif ? (
                isPixel ? (
                  <KotobakoRpgArt word={currentCard as KotobakoWord} />
                ) : (
                  <KotobakoMiniScene word={currentCard as KotobakoWord} />
                )
              ) : (
                <div className="custom-word-emblem">
                  <span className="custom-word-seal" lang="ja">
                    言
                  </span>
                  <span className="custom-word-cat">{currentCard.category}</span>
                </div>
              )}
            </div>
            <div className="kotobako-scene-caption">
              <span className="kotobako-scene-meaning">{currentCard.meaningEs}</span>
              {options.showNuance && visibleNuanceEs ? (
                <span className="kotobako-scene-nuance">({visibleNuanceEs})</span>
              ) : null}
              {options.showNuance &&
              visibleGrammarNoteEs &&
              visibleGrammarNoteEs !== visibleNuanceEs ? (
                <span className="kotobako-grammar-chip">
                  <span lang="ja">文</span> {visibleGrammarNoteEs}
                </span>
              ) : null}
            </div>
          </div>
        ) : isClozeMode ? (
          <div className="kotobako-context-card">
            <svg
              className="kotobako-context-frame-svg"
              viewBox="0 0 360 116"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <rect
                x="1.5"
                y="1.5"
                width="357"
                height="113"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 1.5 9 H 9 V 1.5 M 358.5 9 H 351 V 1.5 M 1.5 107 H 9 V 114.5 M 358.5 107 H 351 V 114.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.25"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            <p className="kotobako-context-ja" lang="ja">
              <span>{renderAnnotatedJa(currentCard.contextBeforeJa, options.contextFurigana)}</span>
              <span
                className={`kotobako-context-slot ${
                  phase === 'transformed'
                    ? 'is-transformed'
                    : isRevealed
                      ? 'is-reveal'
                      : 'is-typing'
                }`}
              >
                {isRevealed ? (
                  <ruby>
                    {currentCard.kanji}
                    {hasKanji && (phase !== 'transformed' || shouldShowFurigana) ? (
                      <rt>{currentCard.kana}</rt>
                    ) : null}
                  </ruby>
                ) : (
                  clozeBlankText
                )}
              </span>
              <span>{renderAnnotatedJa(currentCard.contextAfterJa, options.contextFurigana)}</span>
            </p>

            <p className="kotobako-context-es">{renderContextSpanish(currentCard.contextEs)}</p>
          </div>
        ) : (
          <div className="kotobako-context-card is-full-sentence-prompt">
            <svg
              className="kotobako-context-frame-svg"
              viewBox="0 0 360 116"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <rect
                x="1.5"
                y="1.5"
                width="357"
                height="113"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 1.5 9 H 9 V 1.5 M 358.5 9 H 351 V 1.5 M 1.5 107 H 9 V 114.5 M 358.5 107 H 351 V 114.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.25"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            <span className="sentence-prompt-kicker">Traduce la oración completa al japonés</span>
            <p className="sentence-prompt-es">{sentenceTarget?.cleanEs ?? currentCard.meaningEs}</p>
          </div>
        )}
      </div>

      {/* Sellos discretos en tinta */}
      {(options.showKanaNote && currentCard.usualKana && !isSentenceMode) ||
      (options.showNuance && visibleNuanceEs && isClozeMode) ? (
        <div className="kotobako-ink-badges">
          {options.showKanaNote && currentCard.usualKana && !isSentenceMode ? (
            <span className="kotobako-kana-note">Uso común en kana</span>
          ) : null}
          {options.showNuance && visibleNuanceEs && isClozeMode ? (
            <span className="kotobako-kana-note">Matiz: {visibleNuanceEs}</span>
          ) : null}
        </div>
      ) : null}

      {/* Primera vez: mostrar cómo se dice antes de exigir recordarla */}
      {isFirstEncounter && phase === 'typing' ? (
        <div
          className="kotobako-first-seen-card"
          role="note"
          aria-label="Primera vez con esta palabra: cómo se dice"
        >
          <span className="kotobako-first-seen-badge">Primera vez</span>
          <div className="kotobako-first-seen-main">
            {isSentenceMode && sentenceTarget ? (
              <span className="kotobako-first-seen-ja is-sentence" lang="ja">
                {renderTokensReveal(sentenceTarget.tokens, true)}
              </span>
            ) : (
              <>
                {hasKanji ? (
                  <ruby className="kotobako-first-seen-ja" lang="ja">
                    {currentCard.kanji}
                    <rt>{currentCard.kana}</rt>
                  </ruby>
                ) : (
                  <span className="kotobako-first-seen-ja" lang="ja">
                    {currentCard.kana}
                  </span>
                )}
                {!options.hideRomaji && currentCard.romajiHints[0] ? (
                  <span className="kotobako-first-seen-romaji">{currentCard.romajiHints[0]}</span>
                ) : null}
              </>
            )}
          </div>
          <button
            type="button"
            className="kotobako-first-seen-audio-btn"
            title="Escuchar pronunciación"
            aria-label="Escuchar pronunciación"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPlayFirstEncounterAudio(0.95)}
          >
            <AudioSpeakerIcon className="audio-speaker-svg is-inline" />
          </button>
        </div>
      ) : null}
    </>
  );
};
