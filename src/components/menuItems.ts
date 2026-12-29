export type MenuActionId =
  | 'practice'
  | 'srs_review'
  | 'kana'
  | 'kanji'
  | 'grammar'
  | 'ai_practice'
  | 'profiles'
  | 'options'
  | 'import'
  | 'exit';

export const MENU_ITEMS: { id: MenuActionId; label: string; kanji: string }[] = [
  { id: 'practice', label: 'COMENZAR', kanji: '始' },
  { id: 'srs_review', label: 'REPASO SRS', kanji: '復' },
  { id: 'kana', label: 'KANA', kanji: '仮' },
  { id: 'kanji', label: 'KANJI', kanji: '漢' },
  { id: 'grammar', label: 'GRAMÁTICA', kanji: '文' },
  { id: 'ai_practice', label: 'PRÁCTICA IA', kanji: '話' },
  { id: 'profiles', label: 'PERFILES', kanji: '名' },
  { id: 'options', label: 'OPCIONES', kanji: '書' },
  { id: 'import', label: 'IMPORTAR MAZO', kanji: '冊' },
  { id: 'exit', label: 'SALIR', kanji: '終' },
];
