import { isSafeRegexPattern } from '../../core/deckImporter';
import { buildFullSentenceTarget, type FuriganaToken } from '../../core/japaneseInput';
import { segmentAnnotatedJapanese, type WordGlossDictionary } from '../../core/japaneseWordGloss';
import type { GrammarCategoryId, GrammarPoint, PracticeCard } from '../../types/app';

export type CategoryFilter = 'all' | 'custom_deck' | GrammarCategoryId;

export const PARTICLE_GRAMMAR_TARGETS: Record<string, string[]> = {
  p_wa: ['は'],
  p_ga: ['が'],
  p_wo: ['を'],
  p_no: ['の'],
  p_ni: ['に'],
  p_de: ['で'],
  p_he: ['へ'],
  p_to: ['と'],
  p_mo: ['も'],
  p_ya: ['や'],
  p_ka: ['か'],
  p_ne_yo: ['ね', 'よ'],
};

export interface LiveDeckExample {
  card: PracticeCard;
  annotatedJa: string;
  kanjiPlain: string;
  cleanEs: string;
  matchedTokens: string[];
  matchedRanges?: Array<[number, number]>;
}

export function tokensToPlainJa(tokens: FuriganaToken[]): string {
  return tokens.map((t) => t.text).join('');
}

export function findLiveDeckExamples(
  activePoint: GrammarPoint | undefined,
  sourceCards: PracticeCard[],
  wordGlossDict: WordGlossDictionary,
): LiveDeckExample[] {
  if (!activePoint) return [];
  const targetParticles = PARTICLE_GRAMMAR_TARGETS[activePoint.id];
  let re: RegExp | null = null;
  if (!targetParticles) {
    if (!isSafeRegexPattern(activePoint.deckMatchRegex)) return [];
    try {
      re = new RegExp(activePoint.deckMatchRegex);
    } catch {
      return [];
    }
  }
  const matches: LiveDeckExample[] = [];

  for (const card of sourceCards) {
    if (matches.length >= 4) break;
    const target = buildFullSentenceTarget(card);
    if (!target) continue;

    if (targetParticles) {
      const segs = segmentAnnotatedJapanese(target.annotatedJa, wordGlossDict, 'kanji');
      const ranges: Array<[number, number]> = [];
      let cursor = 0;
      for (const seg of segs) {
        const nextCursor = cursor + seg.text.length;
        if (seg.isParticle && targetParticles.includes(seg.text)) {
          ranges.push([cursor, nextCursor]);
        }
        cursor = nextCursor;
      }
      if (ranges.length === 0) continue;
      matches.push({
        card,
        annotatedJa: target.annotatedJa,
        kanjiPlain: target.kanjiSentence,
        cleanEs: target.cleanEs,
        matchedTokens: [],
        matchedRanges: ranges,
      });
    } else if (re) {
      const m = target.kanjiSentence.match(re);
      if (!m) continue;
      matches.push({
        card,
        annotatedJa: target.annotatedJa,
        kanjiPlain: target.kanjiSentence,
        cleanEs: target.cleanEs,
        matchedTokens: [m[0]],
      });
    }
  }
  return matches;
}
