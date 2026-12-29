import React from 'react';
import { parseFuriganaTokens } from '../../core/japaneseInput';

export function renderTextWithHighlights(text: string, targets: string[]): React.ReactNode {
  if (!text || targets.length === 0) return text;
  const escaped = targets
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return text;
  const re = new RegExp(`(${escaped.join('|')})`, 'g');
  const parts = text.split(re);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="grammar-hl">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export function renderAnnotatedGrammarJa(
  annotated: string,
  showFurigana: boolean,
  highlightTargets: string[] = [],
  highlightRanges?: Array<[number, number]>,
): React.ReactNode[] {
  const tokens = parseFuriganaTokens(annotated);
  const fullPlain = tokens.map((t) => t.text).join('');

  const isHighlightedChar = new Array<boolean>(fullPlain.length).fill(false);
  if (highlightRanges && highlightRanges.length > 0) {
    for (const [start, end] of highlightRanges) {
      const safeStart = Math.max(0, Math.min(fullPlain.length, start));
      const safeEnd = Math.max(safeStart, Math.min(fullPlain.length, end));
      for (let i = safeStart; i < safeEnd; i += 1) {
        isHighlightedChar[i] = true;
      }
    }
  } else {
    for (const target of highlightTargets) {
      if (!target) continue;
      let from = 0;
      while (from < fullPlain.length) {
        const idx = fullPlain.indexOf(target, from);
        if (idx < 0) break;
        for (let i = idx; i < idx + target.length; i += 1) {
          isHighlightedChar[i] = true;
        }
        from = idx + Math.max(1, target.length);
      }
    }
  }

  let cursor = 0;
  return tokens.map((tok, idx) => {
    const start = cursor;
    const end = cursor + tok.text.length;
    cursor = end;

    const allHl = tok.text.length > 0 && isHighlightedChar.slice(start, end).every(Boolean);

    if (tok.reading && showFurigana) {
      const rubyEl = (
        <ruby key={idx} className="grammar-ruby">
          {tok.text}
          <rt>{tok.reading}</rt>
        </ruby>
      );
      return allHl ? (
        <mark key={idx} className="grammar-hl">
          {rubyEl}
        </mark>
      ) : (
        rubyEl
      );
    }

    if (allHl) {
      return (
        <mark key={idx} className="grammar-hl">
          {tok.text}
        </mark>
      );
    }

    const nodes: React.ReactNode[] = [];
    let runStart = 0;
    let runHl = isHighlightedChar[start] ?? false;
    for (let i = 1; i <= tok.text.length; i += 1) {
      const nextHl = i < tok.text.length ? isHighlightedChar[start + i] : !runHl;
      if (nextHl !== runHl) {
        const piece = tok.text.slice(runStart, i);
        nodes.push(
          runHl ? (
            <mark key={`${idx}-${runStart}`} className="grammar-hl">
              {piece}
            </mark>
          ) : (
            <React.Fragment key={`${idx}-${runStart}`}>{piece}</React.Fragment>
          ),
        );
        runStart = i;
        runHl = nextHl;
      }
    }
    return <React.Fragment key={idx}>{nodes}</React.Fragment>;
  });
}
