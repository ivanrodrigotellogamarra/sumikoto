import React from 'react';
import { TabletPad } from '../../components/TabletPad';
import { soundEngine } from '../../core/audio';
import {
  katakanaToHiragana,
  type convertLiveRomaji,
  type FullSentenceTarget,
  type LiveImeResult,
} from '../../core/japaneseInput';
import type { KanjiLexicon } from '../../core/kanaKanjiDict';
import type { AppOptions, PracticeCard } from '../../types/app';
import { renderTokensReveal } from './practiceMarkup';
import type { CardPhase, VoiceFeedback } from './practiceUtils';

export interface PracticeAnswerBoxProps {
  currentCard: PracticeCard;
  index: number;
  options: AppOptions;
  isPixel: boolean;
  isSentenceMode: boolean;
  isListeningMode: boolean;
  activeListeningSentence: boolean;
  isTabletMode: boolean;
  isFirstEncounter: boolean;
  phase: CardPhase;
  rawInput: string;
  wrongAttempts: number;
  remainingAttempts: number | null;
  lastIntervalHint: string | null;
  isInputFocused: boolean;
  clickPulse: boolean;
  wrongShake: boolean;
  hasKanji: boolean;
  shouldShowFurigana: boolean;
  sentenceTarget: FullSentenceTarget | null;
  liveConverted: ReturnType<typeof convertLiveRomaji>;
  liveImeResult: LiveImeResult;
  kanjiLexicon: KanjiLexicon;
  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  voiceActive: boolean;
  voiceMuted: boolean;
  voiceState: string;
  voicePartialText: string;
  voiceLastHeardText: string;
  voiceError: string | null;
  voiceFeedback: VoiceFeedback | null;
  isCardAudioPlaying: boolean;
  onFocusChange: (focused: boolean) => void;
  onTriggerClickPulse: () => void;
  onSentenceRawChange: (nextVal: string) => void;
  onWordRawChange: (nextVal: string) => void;
  onBackspaceChar: () => void;
  onClearAnswer: () => void;
  onSubmitAnswer: () => void;
  onSkip: () => void;
  onCommitTrailingPendingN: () => boolean;
  onCycleImeCandidate: (delta: number) => void;
  onSelectImeCandidate: (idx: number) => void;
  onSetSingleKanaReady: (ready: boolean) => void;
  onToggleVoiceMute: () => void;
  onTabletConfirmText: (text: string) => void;
}

export const PracticeAnswerBox: React.FC<PracticeAnswerBoxProps> = ({
  currentCard,
  index,
  options,
  isPixel,
  isSentenceMode,
  isListeningMode,
  activeListeningSentence,
  isTabletMode,
  isFirstEncounter,
  phase,
  rawInput,
  wrongAttempts,
  remainingAttempts,
  lastIntervalHint,
  isInputFocused,
  clickPulse,
  wrongShake,
  hasKanji,
  shouldShowFurigana,
  sentenceTarget,
  liveConverted,
  liveImeResult,
  kanjiLexicon,
  inputRef,
  voiceActive,
  voiceMuted,
  voiceState,
  voicePartialText,
  voiceLastHeardText,
  voiceError,
  voiceFeedback,
  isCardAudioPlaying,
  onFocusChange,
  onTriggerClickPulse,
  onSentenceRawChange,
  onWordRawChange,
  onBackspaceChar,
  onClearAnswer,
  onSubmitAnswer,
  onSkip,
  onCommitTrailingPendingN,
  onCycleImeCandidate,
  onSelectImeCandidate,
  onSetSingleKanaReady,
  onToggleVoiceMute,
  onTabletConfirmText,
}) => {
  return (
    <>
      {/* Estado / intentos (sin PISTA) */}
      <div className="kotobako-status-stack">
        {lastIntervalHint && phase !== 'typing' ? (
          <p
            className={`adaptive-interval-note ${
              phase === 'transformed' ? 'is-ok' : 'is-reinforce'
            }`}
            role="status"
          >
            {lastIntervalHint}
          </p>
        ) : wrongAttempts > 0 && phase === 'typing' ? (
          <p className="kotobako-ink-prompt is-wrong" role="status">
            {remainingAttempts !== null
              ? `Incorrecto · Te ${remainingAttempts === 1 ? 'queda 1 intento' : `quedan ${remainingAttempts} intentos`}`
              : `Incorrecto · Intenta de nuevo (${wrongAttempts})`}
          </p>
        ) : isFirstEncounter && phase === 'typing' ? (
          <p className="kotobako-ink-prompt">
            {isSentenceMode
              ? isTabletMode
                ? 'Primera vez: lee la oración y trázala para practicarla (luego la recordarás sin ayuda)'
                : 'Primera vez: lee la oración y escríbela para practicarla (luego la recordarás sin ayuda)'
              : isTabletMode
                ? 'Primera vez: así se dice · trázala para practicarla (luego la recordarás sin ayuda)'
                : 'Primera vez: así se dice · escríbela para practicarla (luego la recordarás sin ayuda)'}
          </p>
        ) : (
          <p className="kotobako-ink-prompt">
            {isListeningMode
              ? activeListeningSentence
                ? isTabletMode
                  ? 'Traza la oración que escuchaste en japonés y pulsa OK'
                  : 'Escribe la oración que escuchaste en japonés y pulsa Enter'
                : isTabletMode
                  ? 'Traza la palabra que escuchaste en japonés y pulsa OK'
                  : 'Escribe la palabra que escuchaste en japonés y pulsa Enter'
              : isSentenceMode
                ? isTabletMode
                  ? 'Traza la oración completa en japonés y pulsa OK'
                  : 'Escribe la oración completa en japonés (los kanji se convierten al escribir) y pulsa Enter al terminar'
                : isTabletMode
                  ? 'Traza la palabra en japonés y pulsa OK'
                  : 'Escribe la palabra en japonés y pulsa Enter'}
          </p>
        )}
      </div>

      {/* Caja ornamental en tinta transparente (Kana -> Kanji) */}
      <div
        className={`kotobako-magic-box ${isSentenceMode ? 'is-sentence-mode' : ''} ${
          !isTabletMode && isInputFocused && phase === 'typing' ? 'is-focused' : ''
        } ${isTabletMode ? 'is-tablet-display' : ''} ${
          clickPulse && phase === 'typing' ? 'is-click-pulse' : ''
        } ${wrongShake ? 'is-wrong-shake' : ''} ${
          phase === 'transformed' ? 'is-transformed' : ''
        } ${phase === 'skipped' ? 'is-skipped' : ''} ${phase === 'failed' ? 'is-failed' : ''}`}
        onClick={() => {
          if (!isTabletMode) {
            inputRef.current?.focus();
          }
          if (phase === 'typing') {
            onTriggerClickPulse();
          }
        }}
      >
        <svg
          className="kotobako-input-frame-svg"
          viewBox="0 0 340 46"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect
            x="1.5"
            y="1.5"
            width="337"
            height="43"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M 1.5 8.5 H 8.5 V 1.5 M 338.5 8.5 H 331.5 V 1.5 M 1.5 37.5 H 8.5 V 44.5 M 338.5 37.5 H 331.5 V 44.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {phase === 'transformed' || phase === 'skipped' || phase === 'failed' ? (
          <div
            className={`kotobako-reveal ${phase !== 'transformed' ? 'is-skip-reveal' : ''} ${
              isSentenceMode ? 'is-sentence-reveal' : ''
            }`}
            lang="ja"
          >
            {isSentenceMode && sentenceTarget ? (
              <p className="sentence-kanji-big">
                {renderTokensReveal(
                  sentenceTarget.tokens,
                  phase !== 'transformed' || shouldShowFurigana,
                )}
              </p>
            ) : (
              <ruby className="kotobako-kanji-big">
                {currentCard.kanji}
                {hasKanji && (phase !== 'transformed' || shouldShowFurigana) ? (
                  <rt>{currentCard.kana}</rt>
                ) : null}
              </ruby>
            )}
          </div>
        ) : (
          <div
            className={`kotobako-live-kana ${isSentenceMode ? 'is-sentence-live' : ''}`}
            lang="ja"
          >
            {liveImeResult.segments.length > 0 ? (
              <>
                <span>
                  {liveImeResult.segments.map((seg, idx) =>
                    seg.isKanji ? (
                      <span
                        key={`${seg.spanKey ?? idx}-${seg.text}`}
                        className="sentence-live-kanji"
                      >
                        {seg.text}
                      </span>
                    ) : (
                      <React.Fragment key={`${seg.spanKey ?? idx}-${seg.text}`}>
                        {seg.text}
                      </React.Fragment>
                    ),
                  )}
                </span>
                {!isTabletMode && isInputFocused ? (
                  <span className="kotobako-caret" aria-hidden="true" />
                ) : null}
              </>
            ) : (
              <span className="kotobako-placeholder-wrap">
                {!isTabletMode && isInputFocused ? (
                  <span className="kotobako-caret is-idle-caret" aria-hidden="true" />
                ) : null}
                <span className="kotobako-placeholder">
                  {isTabletMode ? 'Traza abajo y pulsa OK...' : 'Escribe aquí...'}
                </span>
              </span>
            )}
          </div>
        )}

        {isTabletMode && phase === 'typing' && rawInput.length > 0 ? (
          <button
            type="button"
            className="kotobako-box-backspace"
            title="Borrar último carácter"
            aria-label="Borrar último carácter"
            onClick={(e) => {
              e.stopPropagation();
              soundEngine.playCancel();
              onBackspaceChar();
            }}
          >
            ⌫
          </button>
        ) : null}

        {!isTabletMode && isSentenceMode ? (
          <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement>}
            name="sumikoto-sentence-answer"
            value={rawInput}
            rows={2}
            onChange={(e) => {
              if (phase !== 'typing') return;
              onSentenceRawChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (phase !== 'typing') return;
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                onSubmitAnswer();
                return;
              }
              if (e.key === 'Tab') {
                if (onCommitTrailingPendingN()) {
                  e.preventDefault();
                  return;
                }
                if (liveImeResult.activeIme) {
                  e.preventDefault();
                  onCycleImeCandidate(e.shiftKey ? -1 : 1);
                }
                return;
              }
              if (e.key === 'ArrowDown' && liveImeResult.activeIme) {
                e.preventDefault();
                onCycleImeCandidate(1);
                return;
              }
              if (e.key === 'ArrowUp' && liveImeResult.activeIme) {
                e.preventDefault();
                onCycleImeCandidate(-1);
                return;
              }
              if (
                !e.ctrlKey &&
                !e.altKey &&
                !e.metaKey &&
                /^[1-9]$/.test(e.key) &&
                liveImeResult.activeIme
              ) {
                const idx = Number(e.key) - 1;
                if (idx < liveImeResult.activeIme.candidates.length) {
                  e.preventDefault();
                  onSelectImeCandidate(idx);
                }
              }
            }}
            onFocus={() => onFocusChange(true)}
            onBlur={() => onFocusChange(false)}
            className="kotobako-hidden-input"
            aria-label="Escribe la oración completa en japonés"
            readOnly={phase !== 'typing'}
            style={phase !== 'typing' ? { pointerEvents: 'none' } : undefined}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
          />
        ) : !isTabletMode ? (
          <input
            ref={inputRef as React.RefObject<HTMLInputElement>}
            type="text"
            name="sumikoto-word-answer"
            value={rawInput}
            onChange={(e) => {
              if (phase !== 'typing') return;
              onWordRawChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (phase !== 'typing') return;
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                onSubmitAnswer();
                return;
              }
              if (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space' || e.key === 'Tab') {
                if (onCommitTrailingPendingN()) {
                  e.preventDefault();
                  return;
                }
                if (
                  !liveImeResult.activeIme &&
                  liveConverted.pendingRomaji === '' &&
                  Array.from(liveConverted.kana).length === 1
                ) {
                  const entry = kanjiLexicon.entries.get(katakanaToHiragana(liveConverted.kana));
                  if (entry && !entry.isKanaPreserve && entry.candidates.length >= 2) {
                    e.preventDefault();
                    onSetSingleKanaReady(true);
                    return;
                  }
                }
                if (liveImeResult.activeIme) {
                  e.preventDefault();
                  onCycleImeCandidate(e.shiftKey && e.key === 'Tab' ? -1 : 1);
                }
                return;
              }
              if ((e.key === 'ArrowDown' || e.key === 'ArrowRight') && liveImeResult.activeIme) {
                e.preventDefault();
                onCycleImeCandidate(1);
                return;
              }
              if ((e.key === 'ArrowUp' || e.key === 'ArrowLeft') && liveImeResult.activeIme) {
                e.preventDefault();
                onCycleImeCandidate(-1);
                return;
              }
              if (
                !e.ctrlKey &&
                !e.altKey &&
                !e.metaKey &&
                /^[1-9]$/.test(e.key) &&
                liveImeResult.activeIme
              ) {
                const idx = Number(e.key) - 1;
                if (idx < liveImeResult.activeIme.candidates.length) {
                  e.preventDefault();
                  onSelectImeCandidate(idx);
                }
              }
            }}
            onFocus={() => onFocusChange(true)}
            onBlur={() => onFocusChange(false)}
            className="kotobako-hidden-input"
            aria-label="Escribe la palabra en japonés"
            readOnly={phase !== 'typing'}
            style={phase !== 'typing' ? { pointerEvents: 'none' } : undefined}
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
          />
        ) : null}
      </div>

      {!isTabletMode ? (
        <div className="ime-candidate-bar-slot" aria-live="polite">
          {phase === 'typing' && liveImeResult.activeIme ? (
            <div
              className="ime-candidate-bar"
              role="listbox"
              aria-label="Candidatos de kanji (IME)"
            >
              {liveImeResult.activeIme.candidates.map((cand, idx) => {
                const isAct = idx === liveImeResult.activeIme?.selectedIndex;
                return (
                  <button
                    key={`${cand}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isAct}
                    className={`ime-candidate-pill ${isAct ? 'is-active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onSelectImeCandidate(idx)}
                  >
                    <span className="ime-candidate-num">{idx + 1}</span>
                    <span className="ime-candidate-text" lang="ja">
                      {cand}
                    </span>
                  </button>
                );
              })}
              <span className="ime-candidate-hint">
                {isSentenceMode ? 'Tab / 1–9' : 'Espacio / Tab / 1–9'}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {voiceActive || voiceError ? (
        <div
          className={`kotobako-voice-bar ${
            voiceFeedback?.kind === 'ok'
              ? 'is-ok'
              : voiceFeedback?.kind === 'wrong'
                ? 'is-wrong'
                : voiceState === 'hearing'
                  ? 'is-hearing'
                  : ''
          }`}
          role="status"
          aria-live="polite"
        >
          <span className="kotobako-voice-dot" aria-hidden="true" />
          <span className="kotobako-voice-text">
            {voiceError
              ? voiceError
              : voiceFeedback
                ? voiceFeedback.text
                : voiceMuted
                  ? 'Micrófono en silencio'
                  : isCardAudioPlaying
                    ? 'Pausado mientras suena el audio…'
                    : voicePartialText
                      ? `Oído: 「${voicePartialText}」`
                      : voiceState === 'hearing'
                        ? 'Detectando voz japonesa…'
                        : voiceLastHeardText && phase !== 'typing'
                          ? `Último: 「${voiceLastHeardText}」`
                          : 'Escuchando en japonés (manos libres)…'}
          </span>
          {voiceActive ? (
            <button
              type="button"
              className={`kotobako-voice-mute-btn ${voiceMuted ? 'is-muted' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                onToggleVoiceMute();
              }}
            >
              {voiceMuted ? 'Reanudar mic' : 'Silenciar mic'}
            </button>
          ) : null}
        </div>
      ) : null}

      {isTabletMode ? (
        <TabletPad
          chalkMode={!isPixel}
          targetScript={isSentenceMode ? 'hiragana' : currentCard.script}
          existingPrefix={rawInput}
          expectedAnswers={
            isSentenceMode && sentenceTarget
              ? [sentenceTarget.kanjiSentence, sentenceTarget.kanaSentence]
              : [currentCard.kana, currentCard.kanji, ...(currentCard.acceptedKana ?? [])]
          }
          hasAnswerText={rawInput.trim() !== ''}
          disabled={phase !== 'typing'}
          tabletUsePressure={options.tabletUsePressure}
          tabletPressureSensitivity={options.tabletPressureSensitivity}
          tabletStrokeWidth={options.tabletStrokeWidth}
          tabletSmoothing={options.tabletSmoothing}
          tabletBindings={options.tabletBindings}
          onConfirmText={onTabletConfirmText}
          onSubmitAnswer={onSubmitAnswer}
          onBackspaceChar={() => {
            if (phase !== 'typing') return;
            onBackspaceChar();
          }}
          onClearAnswer={() => {
            if (phase !== 'typing') return;
            onClearAnswer();
          }}
          onSkip={onSkip}
          resetKey={`${currentCard.id}-${index}-${options.practiceMode}`}
          placeholder={
            isSentenceMode ? 'Traza la oración en japonés aquí' : 'Traza la palabra completa aquí'
          }
        />
      ) : (
        <div className="kotobako-action-bar">
          <button
            type="button"
            className="kotobako-ink-btn is-accent"
            disabled={phase !== 'typing' || rawInput.trim() === ''}
            onClick={onSubmitAnswer}
          >
            Comprobar ↵
          </button>

          <button
            type="button"
            className="kotobako-ink-btn is-skip"
            disabled={phase !== 'typing'}
            onClick={onSkip}
            aria-label="Saltar"
            title="Saltar y ver respuesta"
          >
            →
          </button>
        </div>
      )}
    </>
  );
};
