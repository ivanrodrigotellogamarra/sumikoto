import type { CustomDeck } from './deck';
import type { GrammarProgressState } from './grammar';
import type { KanaHistoryState, KanaPracticeSettings, KanaSelectionState } from './kana';
import type { KanjiPracticeSettings, KanjiProgressState } from './kanji';
import type { StudyPreferences } from './options';
import type { SrsProgressMap } from './srs';

export interface HankoSealConfig {
  glyph: string;
  color: string;
}

export interface Profile {
  id: string;
  name: string;
  seal: HankoSealConfig;
  createdAt: string;
  lastStudiedAt: string;
  learnedWords: string[];
  srsMap: SrsProgressMap;
  activeDeckId: string;
  studyStep?: number;
  studyPrefs?: Partial<StudyPreferences>;
}

export interface ProfileBackupBundle {
  format: 'sumikoto-profile-backup';
  version: 1;
  exportedAt: string;
  profile: Profile;
  customDecks: CustomDeck[];
  kanaSettings: KanaPracticeSettings;
  kanaSelection: KanaSelectionState;
  kanaHistory: KanaHistoryState;
  kanjiSettings: KanjiPracticeSettings;
  kanjiProgress: KanjiProgressState;
  grammarProgress: GrammarProgressState;
  builtinSelection: string[];
}
