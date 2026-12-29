import React from 'react';
import type { HankoSealConfig } from '../types/app';

interface HankoSealProps {
  seal: HankoSealConfig;
  size?: number;
  className?: string;
}

export const HankoSeal: React.FC<HankoSealProps> = ({
  seal,
  size = 42,
  className = '',
}) => {
  return (
    <span
      className={`hanko-seal ${className}`}
      style={{
        width: size,
        height: size,
        borderColor: seal.color,
        color: seal.color,
        fontSize: Math.round(size * 0.56),
      }}
      aria-hidden="true"
    >
      <span className="hanko-seal-glyph" lang="ja">
        {seal.glyph}
      </span>
    </span>
  );
};
