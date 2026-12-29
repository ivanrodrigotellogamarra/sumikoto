import type { KanaCategoryId, KanaScriptMode } from '../types/game';

export interface KanaCellDef {
  id: string;
  hiragana: string;
  katakana: string;
  romaji: string;
  accepted: string[];
}

export interface KanaRowDef {
  rowId: string;
  label: string;
  isWide?: boolean;
  cells: (KanaCellDef | null)[];
}

export interface KanaCategoryDef {
  id: KanaCategoryId;
  title: string;
  subtitle: string;
  defaultSelected: boolean;
  columns: 5 | 3;
  rows: KanaRowDef[];
}

export interface KanaQuizItem {
  itemKey: string;
  char: string;
  script: 'hiragana' | 'katakana';
  def: KanaCellDef;
}

function k(
  id: string,
  hiragana: string,
  katakana: string,
  romaji: string,
  extraAccepted: string[] = [],
): KanaCellDef {
  return {
    id,
    hiragana,
    katakana,
    romaji,
    accepted: Array.from(new Set([romaji, ...extraAccepted])),
  };
}

export const KANA_CATEGORIES: KanaCategoryDef[] = [
  {
    id: 'gojuon',
    title: 'Gojūon',
    subtitle: 'Básicos (46)',
    defaultSelected: true,
    columns: 5,
    rows: [
      {
        rowId: 'a',
        label: 'a-',
        cells: [
          k('a', 'あ', 'ア', 'a'),
          k('i', 'い', 'イ', 'i'),
          k('u', 'う', 'ウ', 'u'),
          k('e', 'え', 'エ', 'e'),
          k('o', 'お', 'オ', 'o'),
        ],
      },
      {
        rowId: 'k',
        label: 'k-',
        cells: [
          k('ka', 'か', 'カ', 'ka'),
          k('ki', 'き', 'キ', 'ki'),
          k('ku', 'く', 'ク', 'ku'),
          k('ke', 'け', 'ケ', 'ke'),
          k('ko', 'こ', 'コ', 'ko'),
        ],
      },
      {
        rowId: 's',
        label: 's-',
        cells: [
          k('sa', 'さ', 'サ', 'sa'),
          k('shi', 'し', 'シ', 'shi', ['si']),
          k('su', 'す', 'ス', 'su'),
          k('se', 'せ', 'セ', 'se'),
          k('so', 'そ', 'ソ', 'so'),
        ],
      },
      {
        rowId: 't',
        label: 't-',
        cells: [
          k('ta', 'た', 'タ', 'ta'),
          k('chi', 'ち', 'チ', 'chi', ['ti']),
          k('tsu', 'つ', 'ツ', 'tsu', ['tu']),
          k('te', 'て', 'テ', 'te'),
          k('to', 'と', 'ト', 'to'),
        ],
      },
      {
        rowId: 'n',
        label: 'n-',
        cells: [
          k('na', 'な', 'ナ', 'na'),
          k('ni', 'に', 'ニ', 'ni'),
          k('nu', 'ぬ', 'ヌ', 'nu'),
          k('ne', 'ね', 'ネ', 'ne'),
          k('no', 'の', 'ノ', 'no'),
        ],
      },
      {
        rowId: 'h',
        label: 'h-',
        cells: [
          k('ha', 'は', 'ハ', 'ha'),
          k('hi', 'ひ', 'ヒ', 'hi'),
          k('fu', 'ふ', 'フ', 'fu', ['hu']),
          k('he', 'へ', 'ヘ', 'he'),
          k('ho', 'ほ', 'ホ', 'ho'),
        ],
      },
      {
        rowId: 'm',
        label: 'm-',
        cells: [
          k('ma', 'ま', 'マ', 'ma'),
          k('mi', 'み', 'ミ', 'mi'),
          k('mu', 'む', 'ム', 'mu'),
          k('me', 'め', 'メ', 'me'),
          k('mo', 'も', 'モ', 'mo'),
        ],
      },
      {
        rowId: 'y',
        label: 'y-',
        cells: [
          k('ya', 'や', 'ヤ', 'ya'),
          null,
          k('yu', 'ゆ', 'ユ', 'yu'),
          null,
          k('yo', 'よ', 'ヨ', 'yo'),
        ],
      },
      {
        rowId: 'r',
        label: 'r-',
        cells: [
          k('ra', 'ら', 'ラ', 'ra'),
          k('ri', 'り', 'リ', 'ri'),
          k('ru', 'る', 'ル', 'ru'),
          k('re', 'れ', 'レ', 're'),
          k('ro', 'ろ', 'ロ', 'ro'),
        ],
      },
      {
        rowId: 'w',
        label: 'w-',
        cells: [
          k('wa', 'わ', 'ワ', 'wa'),
          null,
          null,
          null,
          k('wo', 'を', 'ヲ', 'wo'),
        ],
      },
      {
        rowId: 'nn',
        label: 'n',
        isWide: true,
        cells: [k('n', 'ん', 'ン', 'n', ['nn'])],
      },
    ],
  },
  {
    id: 'dakuon',
    title: 'Dakuon',
    subtitle: 'Dakuten y Handakuten (25)',
    defaultSelected: true,
    columns: 5,
    rows: [
      {
        rowId: 'g',
        label: 'g-',
        cells: [
          k('ga', 'が', 'ガ', 'ga'),
          k('gi', 'ぎ', 'ギ', 'gi'),
          k('gu', 'ぐ', 'グ', 'gu'),
          k('ge', 'げ', 'ゲ', 'ge'),
          k('go', 'ご', 'ゴ', 'go'),
        ],
      },
      {
        rowId: 'z',
        label: 'z-',
        cells: [
          k('za', 'ざ', 'ザ', 'za'),
          k('ji', 'じ', 'ジ', 'ji', ['zi']),
          k('zu', 'ず', 'ズ', 'zu'),
          k('ze', 'ぜ', 'ゼ', 'ze'),
          k('zo', 'ぞ', 'ゾ', 'zo'),
        ],
      },
      {
        rowId: 'd',
        label: 'd-',
        cells: [
          k('da', 'だ', 'ダ', 'da'),
          k('di', 'ぢ', 'ヂ', 'di', ['ji', 'dji']),
          k('du', 'づ', 'ヅ', 'du', ['zu', 'dzu']),
          k('de', 'で', 'デ', 'de'),
          k('do', 'ど', 'ド', 'do'),
        ],
      },
      {
        rowId: 'b',
        label: 'b-',
        cells: [
          k('ba', 'ば', 'バ', 'ba'),
          k('bi', 'び', 'ビ', 'bi'),
          k('bu', 'ぶ', 'ブ', 'bu'),
          k('be', 'べ', 'ベ', 'be'),
          k('bo', 'ぼ', 'ボ', 'bo'),
        ],
      },
      {
        rowId: 'p',
        label: 'p-',
        cells: [
          k('pa', 'ぱ', 'パ', 'pa'),
          k('pi', 'ぴ', 'ピ', 'pi'),
          k('pu', 'ぷ', 'プ', 'pu'),
          k('pe', 'ぺ', 'ペ', 'pe'),
          k('po', 'ぽ', 'ポ', 'po'),
        ],
      },
    ],
  },
  {
    id: 'yoon',
    title: 'Yōon',
    subtitle: 'Dígrafos (21)',
    defaultSelected: false,
    columns: 3,
    rows: [
      {
        rowId: 'ky',
        label: 'ky-',
        cells: [
          k('kya', 'きゃ', 'キャ', 'kya'),
          k('kyu', 'きゅ', 'キュ', 'kyu'),
          k('kyo', 'きょ', 'キョ', 'kyo'),
        ],
      },
      {
        rowId: 'sh',
        label: 'sh-',
        cells: [
          k('sha', 'しゃ', 'シャ', 'sha', ['sya']),
          k('shu', 'しゅ', 'シュ', 'shu', ['syu']),
          k('sho', 'しょ', 'ショ', 'sho', ['syo']),
        ],
      },
      {
        rowId: 'ch',
        label: 'ch-',
        cells: [
          k('cha', 'ちゃ', 'チャ', 'cha', ['tya', 'cya']),
          k('chu', 'ちゅ', 'チュ', 'chu', ['tyu', 'cyu']),
          k('cho', 'ちょ', 'チョ', 'cho', ['tyo', 'cyo']),
        ],
      },
      {
        rowId: 'ny',
        label: 'ny-',
        cells: [
          k('nya', 'にゃ', 'ニャ', 'nya'),
          k('nyu', 'にゅ', 'ニュ', 'nyu'),
          k('nyo', 'にょ', 'ニョ', 'nyo'),
        ],
      },
      {
        rowId: 'hy',
        label: 'hy-',
        cells: [
          k('hya', 'ひゃ', 'ヒャ', 'hya'),
          k('hyu', 'ひゅ', 'ヒュ', 'hyu'),
          k('hyo', 'ひょ', 'ヒョ', 'hyo'),
        ],
      },
      {
        rowId: 'my',
        label: 'my-',
        cells: [
          k('mya', 'みゃ', 'ミャ', 'mya'),
          k('myu', 'みゅ', 'ミュ', 'myu'),
          k('myo', 'みょ', 'ミョ', 'myo'),
        ],
      },
      {
        rowId: 'ry',
        label: 'ry-',
        cells: [
          k('rya', 'りゃ', 'リャ', 'rya'),
          k('ryu', 'りゅ', 'リュ', 'ryu'),
          k('ryo', 'りょ', 'リョ', 'ryo'),
        ],
      },
    ],
  },
  {
    id: 'dakuon_yoon',
    title: 'Dakuon Yōon',
    subtitle: 'Dígrafos con dakuten (12)',
    defaultSelected: false,
    columns: 3,
    rows: [
      {
        rowId: 'gy',
        label: 'gy-',
        cells: [
          k('gya', 'ぎゃ', 'ギャ', 'gya'),
          k('gyu', 'ぎゅ', 'ギュ', 'gyu'),
          k('gyo', 'ぎょ', 'ギョ', 'gyo'),
        ],
      },
      {
        rowId: 'jy',
        label: 'j-',
        cells: [
          k('ja', 'じゃ', 'ジャ', 'ja', ['jya', 'zya']),
          k('ju', 'じゅ', 'ジュ', 'ju', ['jyu', 'zyu']),
          k('jo', 'じょ', 'ジョ', 'jo', ['jyo', 'zyo']),
        ],
      },
      {
        rowId: 'by',
        label: 'by-',
        cells: [
          k('bya', 'びゃ', 'ビャ', 'bya'),
          k('byu', 'びゅ', 'ビュ', 'byu'),
          k('byo', 'びょ', 'ビョ', 'byo'),
        ],
      },
      {
        rowId: 'py',
        label: 'py-',
        cells: [
          k('pya', 'ぴゃ', 'ピャ', 'pya'),
          k('pyu', 'ぴゅ', 'ピュ', 'pyu'),
          k('pyo', 'ぴょ', 'ピョ', 'pyo'),
        ],
      },
    ],
  },
];

export const ALL_KANA_CELLS: KanaCellDef[] = KANA_CATEGORIES.flatMap((cat) =>
  cat.rows.flatMap((row) => row.cells.filter((cell): cell is KanaCellDef => cell !== null)),
);

export const KANA_BY_ID: Record<string, KanaCellDef> = Object.fromEntries(
  ALL_KANA_CELLS.map((cell) => [cell.id, cell]),
);

export const DEFAULT_SELECTED_KANA_IDS: string[] = KANA_CATEGORIES.filter(
  (cat) => cat.defaultSelected,
).flatMap((cat) =>
  cat.rows.flatMap((row) => row.cells.filter((c): c is KanaCellDef => c !== null).map((c) => c.id)),
);

export function getCategoryIds(cat: KanaCategoryDef): string[] {
  return cat.rows.flatMap((row) =>
    row.cells.filter((c): c is KanaCellDef => c !== null).map((c) => c.id),
  );
}

export function getRowIds(row: KanaRowDef): string[] {
  return row.cells.filter((c): c is KanaCellDef => c !== null).map((c) => c.id);
}

export function buildQuizItems(selectedIds: string[], script: KanaScriptMode): KanaQuizItem[] {
  const items: KanaQuizItem[] = [];
  for (const id of selectedIds) {
    const def = KANA_BY_ID[id];
    if (!def) continue;
    if (script === 'hiragana' || script === 'both') {
      items.push({
        itemKey: `hiragana:${def.id}`,
        char: def.hiragana,
        script: 'hiragana',
        def,
      });
    }
    if (script === 'katakana' || script === 'both') {
      items.push({
        itemKey: `katakana:${def.id}`,
        char: def.katakana,
        script: 'katakana',
        def,
      });
    }
  }
  return items;
}

export function matchesKanaInput(input: string, def: KanaCellDef): boolean {
  const norm = input.trim().toLowerCase();
  if (!norm) return false;
  return def.accepted.includes(norm);
}

export function isValidKanaPrefix(input: string, def: KanaCellDef): boolean {
  const norm = input.trim().toLowerCase();
  if (!norm) return true;
  return def.accepted.some((ans) => ans.startsWith(norm));
}

export function shuffleArray<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
