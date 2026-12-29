import React from 'react';
import { parseFuriganaTokens } from '../core/japaneseInput';
import type { ContextFuriganaMode } from '../types/app';

export interface RenderFuriganaOptions {
  rubyClassName?: string;
  rtClassName?: string;
  mode?: ContextFuriganaMode;
  interactiveHover?: boolean;
}

export function renderFuriganaNodes(
  annotated: string,
  options: RenderFuriganaOptions = {},
): React.ReactNode[] {
  const { rubyClassName, rtClassName, mode = 'always', interactiveHover = false } = options;
  return parseFuriganaTokens(annotated).map((tok, idx) => {
    if (!tok.reading || mode === 'off') {
      return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
    }
    return (
      <ruby
        key={idx}
        className={rubyClassName}
        tabIndex={interactiveHover && mode === 'hover' ? 0 : undefined}
      >
        {tok.text}
        <rt className={rtClassName}>{tok.reading}</rt>
      </ruby>
    );
  });
}
