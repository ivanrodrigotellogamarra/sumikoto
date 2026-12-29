import { parseFuriganaTokens } from '../core/japaneseInput';

export interface JaSegmentLike {
  segment: string;
  index: number;
  isWordLike?: boolean;
}

export interface JaSegmenterLike {
  segment(input: string): Iterable<JaSegmentLike>;
}

let cachedJaSegmenter: JaSegmenterLike | null | undefined;

export function getJaWordSegmenter(): JaSegmenterLike | null {
  if (cachedJaSegmenter !== undefined) return cachedJaSegmenter;
  try {
    const intlAny = Intl as unknown as {
      Segmenter?: new (loc: string, opts: { granularity: 'word' }) => JaSegmenterLike;
    };
    if (typeof Intl !== 'undefined' && typeof intlAny.Segmenter === 'function') {
      cachedJaSegmenter = new intlAny.Segmenter('ja', { granularity: 'word' });
      return cachedJaSegmenter;
    }
  } catch {
    // Fallback a escaneo por diccionario si el runtime no soporta Intl.Segmenter
  }
  cachedJaSegmenter = null;
  return null;
}

export function detectScript(text: string): 'hiragana' | 'katakana' {
  const hasKata = /[\u30a1-\u30f6]/.test(text);
  const hasHira = /[\u3041-\u3096]/.test(text);
  return hasKata && !hasHira ? 'katakana' : 'hiragana';
}

export function stripAnnotationToKanji(annotated: string): string {
  return parseFuriganaTokens(annotated)
    .map((t) => t.text)
    .join('');
}

export function stripAnnotationToKana(annotated: string): string {
  return parseFuriganaTokens(annotated)
    .map((t) => t.reading ?? t.text)
    .join('');
}
