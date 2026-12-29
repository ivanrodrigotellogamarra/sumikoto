import type { SceneMotif } from '../data/kotobakoWords';
import type { GrammarPoint } from './grammar';

export interface PracticeCard {
  id: string;
  rank: number;
  sourceGroup: 'core200' | 'context_extra' | 'custom';
  kana: string;
  acceptedKana?: string[];
  kanji: string;
  commonKanji: boolean;
  romajiHints: string[];
  meaningEs: string;
  category: string;
  script: 'hiragana' | 'katakana';
  wordKind: 'concrete' | 'abstract';
  usualKana: boolean;
  homophoneGroup?: string;
  nuanceEs?: string;
  contextBeforeJa: string;
  contextAfterJa: string;
  contextEs: string;
  fullSentenceJa?: string;
  fullSentenceEs?: string;
  customImageDataUrl?: string;
  customAudioDataUrl?: string;
  customAudioName?: string;
  customSentenceAudioDataUrl?: string;
  customSentenceAudioName?: string;
  grammarNoteEs?: string;
  sceneMotif?: SceneMotif;
  sceneVariant?: string;
}

export interface CustomDeck {
  id: string;
  name: string;
  description?: string;
  sourceFormat: 'apkg' | 'csv' | 'tsv' | 'json' | 'txt' | 'manual';
  createdAt: string;
  cards: PracticeCard[];
  grammarPoints?: GrammarPoint[];
}

export interface ApkgModelData {
  id: string;
  name: string;
  fields: string[];
  rows: string[][];
}

export interface ApkgParseResult {
  deckName: string;
  models: ApkgModelData[];
}

export interface DeckFileOpenResult {
  filePath: string;
  fileName: string;
  ext: string;
  base64?: string;
  text?: string;
}
