export type GrammarCategoryId =
  | 'particulas_basicas'
  | 'particulas_alcance'
  | 'copula_base'
  | 'adjetivos'
  | 'verbos_tiempos'
  | 'conectores'
  | 'condicionales_mas';

export interface GrammarFormulaPart {
  text: string;
  highlight?: boolean;
}

export interface GrammarExample {
  annotatedJa: string;
  highlightTargets: string[];
  meaningEs: string;
  deckWordIds: string[];
}

export interface GrammarQuizItem {
  promptBeforeJa: string;
  promptAfterJa: string;
  meaningEs: string;
  options: string[];
  answer: string;
  explanationEs: string;
  deckWordIds: string[];
}

export interface GrammarPoint {
  id: string;
  category: GrammarCategoryId;
  badge: string;
  title: string;
  summaryEs: string;
  formula: GrammarFormulaPart[];
  explanationEs: string;
  tipEs?: string;
  examples: GrammarExample[];
  deckMatchRegex: string;
  quiz?: GrammarQuizItem;
  isCustomDeckPoint?: boolean;
}

export interface GrammarProgressState {
  studiedIds: string[];
}
