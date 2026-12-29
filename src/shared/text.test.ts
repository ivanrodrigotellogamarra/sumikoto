import { describe, expect, it } from 'vitest';
import { foldText } from './text';

describe('foldText', () => {
  it('strips Spanish accents/diacritics and lowercases text', () => {
    expect(foldText('Árbol')).toBe('arbol');
    expect(foldText('pingüino')).toBe('pinguino');
    expect(foldText('Español')).toBe('espanol');
    expect(foldText('CANCIONERO ÉXITO')).toBe('cancionero exito');
  });

  it('preserves Japanese characters unchanged', () => {
    expect(foldText('日本語とかな')).toBe('日本語とかな');
    expect(foldText('カタカナ')).toBe('カタカナ');
  });
});
