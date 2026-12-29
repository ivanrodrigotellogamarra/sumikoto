import React from 'react';
import type { FuriganaToken } from '../../core/japaneseInput';
import { renderFuriganaNodes } from '../../shared/japaneseMarkup';
import type { ContextFuriganaMode } from '../../types/app';

export function renderContextSpanish(text: string): React.ReactNode[] {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']')) {
      return (
        <span key={idx} className="kotobako-context-hl">
          {part.slice(1, -1)}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function renderAnnotatedJa(annotated: string, mode: ContextFuriganaMode): React.ReactNode[] {
  return renderFuriganaNodes(annotated, {
    mode,
    rubyClassName: `kotobako-ja-ruby ${mode === 'always' ? 'is-furi-always' : 'is-furi-hover'}`,
    rtClassName: 'kotobako-ja-rt',
    interactiveHover: true,
  });
}

export function renderTokensReveal(
  tokens: FuriganaToken[],
  showFurigana: boolean,
): React.ReactNode[] {
  return tokens.map((tok, idx) => {
    if (!tok.reading || !showFurigana) {
      return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
    }
    return (
      <ruby key={idx} className="sentence-reveal-ruby">
        {tok.text}
        <rt>{tok.reading}</rt>
      </ruby>
    );
  });
}
