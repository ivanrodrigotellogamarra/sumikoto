import type { CustomDeck, PracticeCard } from '../types/app';

export interface KanjiLexiconEntry {
  /** Candidatos ordenados y sin duplicados (la lectura kana se incluye al final o al inicio según corresponda). */
  candidates: string[];
  /** Si convierte automáticamente a kanji en modos de 1 palabra / frase con hueco. */
  autoWord: boolean;
  /** Si convierte automáticamente a kanji en el modo Oración completa. */
  autoSentence: boolean;
  /** True si la lectura en hiragana tiene un solo carácter (ej. て, き, に). */
  isSingleKana: boolean;
  /** True si coincide con una partícula japonesa de 1 carácter (ej. は, に, わ). */
  isParticleHomophone: boolean;
  /** True si es una palabra estrictamente protegida en kana (saludos, gramática pura). */
  isKanaPreserve: boolean;
}

export interface KanjiLexicon {
  entries: Map<string, KanjiLexiconEntry>;
  maxKeyLen: number;
}

/**
 * Palabras estrictamente en kana (saludos, gramática, partículas y demostrativos)
 * que NO corresponden a una tarjeta con kanji del mazo integrado.
 * Se excluyen intencionadamente こと, もの, ほんとう, だれ, いっしょ, きれい,
 * すごい, あまり, ため, いる, ある, なる, できる, みんな, いちばん, はじめて
 * para que sus tarjetas con kanji conviertan como un IME real.
 */
const KANA_PRESERVE_ONLY: readonly string[] = [
  // Saludos y expresiones cotidianas
  'ありがとう',
  'ありがとうございます',
  'ありがとうございました',
  'おはよう',
  'おはようございます',
  'こんにちは',
  'こんばんは',
  'すみません',
  'すいません',
  'ごめんなさい',
  'ください',
  'さようなら',
  'よろしく',
  'おねがい',
  'おねがいします',
  'いただきます',
  'ごちそうさま',
  'ただいま',
  'おかえり',
  'いってきます',
  'いってらっしゃい',
  // Verbos auxiliares / uso exclusivamente en kana
  'する',
  'します',
  'した',
  'して',
  'しない',
  'している',
  'しています',
  'しました',
  'しません',
  'います',
  'いた',
  'いて',
  'いない',
  'いました',
  'いません',
  'あります',
  'あった',
  'あって',
  'ありました',
  'ありません',
  'なります',
  'なった',
  'なって',
  'できます',
  'できた',
  'できない',
  'できました',
  'できません',
  'です',
  'でした',
  'でしょう',
  'ます',
  'ました',
  'ません',
  'ませんでした',
  // Demostrativos e interrogativos
  'これ',
  'それ',
  'あれ',
  'どれ',
  'この',
  'その',
  'あの',
  'どの',
  'ここ',
  'そこ',
  'あそこ',
  'どこ',
  'こちら',
  'そちら',
  'あちら',
  'どちら',
  'いつ',
  'どう',
  'どうして',
  'どんな',
  'いくら',
  // Adverbios, conjunciones y partículas compuestas
  'とても',
  'ちょっと',
  'たくさん',
  'もう',
  'まだ',
  'また',
  'から',
  'まで',
  'だけ',
  'ほど',
  'より',
  'ので',
  'のに',
  'なら',
  'たら',
  'でも',
  'けど',
  'けれど',
  'けれども',
  'そして',
  'しかし',
  'だから',
  'それで',
  'それから',
  'それに',
  'いつも',
  'よく',
  'すぐ',
  'ずっと',
  'ぜんぜん',
  'もし',
  'ぜひ',
  'たぶん',
  'きっと',
  'など',
  'ばかり',
  'ながら',
  'ゆっくり',
  'はっきり',
  'ちゃんと',
  'いろいろ',
  'おいしい',
  'かわいい',
  'やっぱり',
  'もちろん',
  'ちょうど',
  'ときどき',
  'だいたい',
  'ほとんど',
  // Palabras puramente en kana del mazo y partículas compuestas
  'はい',
  'ひらがな',
  'おいしく',
  'そっと',
  'やっと',
  'しっかり',
  'じっくり',
  'まず',
  'どうぞ',
  'いつか',
  'こっち',
  'こぼれる',
  'やる',
  'くれる',
  'しまう',
  'まま',
  'まあ',
  'こう',
  'そう',
  'これまで',
  'やはり',
  'いけない',
  'なぜ',
  'もっと',
  'そば',
  'はさみ',
  'らしい',
  'しまった',
  'てしまった',
  'には',
  'では',
  'とは',
  'にも',
  'でも',
  'とも',
  'へは',
  'からは',
  'までは',
  'として',
  'について',
  'ては',
];

/**
 * Palabras auxiliares propensas a aparecer como sufijos verbales dentro de una oración.
 * En modo 1 palabra / frase convierten automáticamente a kanji (`autoWord: true`),
 * pero en Oración completa arrancan en kana (`autoSentence: false`) y ofrecen el kanji
 * como candidato en la barra IME (Tab / clic).
 */
const SENTENCE_AUXILIARY_KANA_FIRST = new Set<string>([
  'ない',
  'いる',
  'ある',
  'なる',
  'よう',
]);

/**
 * Partículas japonesas de 1 carácter que también son lectura de un kanji del mazo
 * (ej. に → 二, は → 葉, わ → 羽).
 * En modo 1 palabra / frase convierten automáticamente; en oración quedan como
 * partícula kana por defecto y exponen el kanji vía Tab / barra IME.
 */
const PARTICLE_SINGLE_KANA = new Set<string>([
  'は',
  'が',
  'を',
  'に',
  'で',
  'と',
  'も',
  'の',
  'へ',
  'か',
  'や',
  'よ',
  'ね',
  'わ',
]);

/**
 * Tarjetas del mazo cuya forma principal es kana, pero que opcionalmente tienen kanji.
 * Se mantienen en kana por defecto y ofrecen el kanji como segundo candidato en el IME.
 */
const KANA_FIRST_OPTIONAL: Record<string, string[]> = {
  あなた: ['貴方'],
  かばん: ['鞄'],
};

/**
 * Diccionario general japonés kana -> kanji (ciego a la respuesta).
 * Soporta múltiples candidatos homófonos ordenados por uso común.
 */
const CORE_GENERAL_KANJI_DICT: Record<string, string | string[]> = {
  // Pronombres y personas
  わたし: '私',
  わたくし: '私',
  ぼく: '僕',
  かれ: '彼',
  かのじょ: '彼女',
  ひと: '人',
  ひとびと: '人々',
  おとこ: '男',
  おんな: '女',
  おとこのこ: '男の子',
  おんなのこ: '女の子',
  こども: '子供',
  あかちゃん: '赤ちゃん',
  かぞく: '家族',
  ちち: '父',
  はは: '母',
  おとうさん: 'お父さん',
  おかあさん: 'お母さん',
  あに: '兄',
  あね: '姉',
  おとうと: '弟',
  いもうと: '妹',
  ともだち: '友達',
  せんせい: '先生',
  がくせい: '学生',
  だいがくせい: '大学生',
  かいしゃいん: '会社員',
  いしゃ: '医者',
  いぬ: '犬',
  ねこ: '猫',
  とり: '鳥',
  さかな: '魚',
  だれ: '誰',
  みな: '皆',
  みんな: '皆',

  // Tiempo y calendario
  まいにち: '毎日',
  まいあさ: '毎朝',
  まいばん: '毎晩',
  まいしゅう: '毎週',
  まいつき: '毎月',
  まいとし: '毎年',
  まいねん: '毎年',
  きょう: '今日',
  あした: '明日',
  あさって: '明後日',
  きのう: '昨日',
  おととい: '一昨日',
  ことし: '今年',
  らいねん: '来年',
  きょねん: '去年',
  こんしゅう: '今週',
  らいしゅう: '来週',
  せんしゅう: '先週',
  こんげつ: '今月',
  らいげつ: '来月',
  せんげつ: '先月',
  いま: '今',
  あさ: '朝',
  ひる: '昼',
  よる: ['夜', '拠る', '因る'],
  ばん: '晩',
  じかん: '時間',
  とけい: '時計',
  はる: '春',
  なつ: '夏',
  あき: '秋',
  ふゆ: '冬',
  きせつ: '季節',
  やすみ: '休み',
  たんじょうび: '誕生日',

  // Idiomas y estudio
  にほん: '日本',
  にほんご: '日本語',
  にほんじん: '日本人',
  えいご: '英語',
  すぺいんご: 'スペイン語',
  ちゅうごくご: '中国語',
  かんこくご: '韓国語',
  べんきょう: '勉強',
  れんしゅう: '練習',
  しゅくだい: '宿題',
  しけん: '試験',
  もんじ: '文字',
  かんじ: ['漢字', '感じ'],
  ことば: '言葉',
  いみ: '意味',
  ぶんぽう: '文法',
  しつもん: '質問',
  こたえ: '答え',
  れいぶん: '例文',
  じしょ: '辞書',
  ほん: '本',
  こと: '事',
  もの: ['物', '者'],
  ほんとう: '本当',
  いっしょ: '一緒',
  いちばん: '一番',
  はじめて: '初めて',

  // Lugares y transporte
  がっこう: '学校',
  しょうがっこう: '小学校',
  ちゅうがっこう: '中学校',
  こうこう: '高校',
  だいがく: '大学',
  きょうしつ: '教室',
  としょかん: '図書館',
  かいしゃ: '会社',
  しごと: '仕事',
  ぎんこう: '銀行',
  びょういん: '病院',
  ゆうびんきょく: '郵便局',
  こうえん: '公園',
  えき: '駅',
  くうこう: '空港',
  みせ: '店',
  いえ: '家',
  うち: '家',
  へや: '部屋',
  だいどころ: '台所',
  まど: '窓',
  いりぐち: '入口',
  でぐち: '出口',
  みち: '道',
  まち: '町',
  くに: '国',
  せかい: '世界',
  でんしゃ: '電車',
  ちかてつ: '地下鉄',
  くるま: '車',
  じてんしゃ: '自転車',
  ひこうき: '飛行機',
  ふね: '船',
  りょこう: '旅行',

  // Comida y bebida
  みず: '水',
  おちゃ: 'お茶',
  ぎゅうにゅう: '牛乳',
  おさけ: 'お酒',
  ごはん: 'ご飯',
  あさごはん: '朝ご飯',
  ひるごはん: '昼ご飯',
  ばんごはん: '晩ご飯',
  りょうり: '料理',
  たべもの: '食べ物',
  のみもの: '飲み物',
  やさい: '野菜',
  くだもの: '果物',
  にく: '肉',
  たまご: '卵',
  さとう: '砂糖',
  しお: '塩',
  りんご: '林檎',

  // Objetos, cultura y vida diaria
  えいが: '映画',
  おんがく: '音楽',
  うた: '歌',
  てがみ: '手紙',
  しんぶん: '新聞',
  ざっし: '雑誌',
  しゃしん: '写真',
  でんわ: '電話',
  おかね: 'お金',
  なまえ: '名前',
  くつ: '靴',
  ふく: ['服', '吹く'],
  かさ: '傘',
  かぎ: '鍵',
  て: '手',
  あし: '足',
  あたま: '頭',
  かお: '顔',
  め: '目',
  みみ: '耳',
  くち: '口',
  こころ: '心',
  からだ: '体',
  き: ['気', '木'],

  // Naturaleza y clima
  てんき: '天気',
  あめ: '雨',
  ゆき: '雪',
  かぜ: '風',
  くも: '雲',
  たいよう: '太陽',
  つき: '月',
  ほし: '星',
  やま: '山',
  かわ: '川',
  うみ: '海',
  そら: '空',
  はな: '花',
  さくら: '桜',
  もり: '森',
  いけ: '池',
  しま: '島',

  // Verbos comunes (incluye homófonos frecuentes)
  いう: '言う',
  いいます: '言います',
  いった: '言った',
  いって: '言って',
  たべる: '食べる',
  たべます: '食べます',
  たべた: '食べた',
  たべて: '食べて',
  のむ: '飲む',
  のみます: '飲みます',
  のんだ: '飲んだ',
  のんで: '飲んで',
  いく: '行く',
  いきます: '行きます',
  いったこと: '行ったこと',
  くる: '来る',
  きます: '来ます',
  きた: '来た',
  きて: '来て',
  かえる: ['帰る', '変える', '代える', '替える', '返る'],
  かえります: '帰ります',
  かえること: '帰ること',
  みる: ['見る', '観る'],
  みます: '見ます',
  みた: '見た',
  みて: '見て',
  きく: ['聞く', '聴く', '効く'],
  ききます: '聞きます',
  きいた: '聞いた',
  きいて: '聞いて',
  よむ: '読む',
  よみます: '読みます',
  よんだ: '読んだ',
  よんで: '読んで',
  かく: ['書く', '描く'],
  かきます: '書きます',
  かいた: '書いた',
  かいて: '書いて',
  はなす: '話す',
  はなします: '話します',
  はなした: '話した',
  はなして: '話して',
  かう: '買う',
  かいます: '買います',
  かった: '買った',
  かって: '買って',
  うる: '売る',
  つくる: '作る',
  つくります: '作ります',
  つかう: '使う',
  つかいます: '使います',
  まつ: '待つ',
  まちます: '待ちます',
  もつ: '持つ',
  もちます: '持ちます',
  しる: '知る',
  しっています: '知っています',
  おもう: '思う',
  おもいます: '思います',
  わかる: '分かる',
  わかります: '分かります',
  あう: ['会う', '合う'],
  あいます: '会います',
  ねる: '寝る',
  ねます: '寝ます',
  おきる: '起きる',
  おきます: '起きます',
  あるく: '歩く',
  はしる: '走る',
  およぐ: '泳ぐ',
  あそぶ: '遊ぶ',
  やすむ: '休む',
  はたらく: '働く',
  べんきょうする: '勉強する',
  べんきょうします: '勉強します',
  れんしゅうする: '練習する',
  おしえる: '教える',
  ならう: '習う',
  わすれる: '忘れる',
  おぼえる: '覚える',
  はじめる: '始める',
  おわる: '終わる',
  あける: '開ける',
  しめる: '閉める',
  はいる: '入る',
  でる: '出る',
  のる: '乗る',
  おりる: '降りる',
  とる: ['取る', '撮る', '採る'],
  まちますか: '待ちますか',
  おく: '置く',
  あげる: '上げる',
  だす: '出す',
  いれる: '入れる',
  たつ: ['立つ', '建つ'],
  すわる: '座る',
  けす: '消す',
  すむ: '住む',
  まつこと: '待つこと',
  わらう: '笑う',
  なく: '泣く',
  うたう: '歌う',
  つく: ['付く', '着く', '点く'],
  つける: ['付ける', '点ける'],
  かわる: ['変わる', '代わる'],
  かける: ['掛ける', '賭ける'],

  // Adjetivos frecuentes
  あたらしい: '新しい',
  ふるい: '古い',
  おおきい: '大きい',
  ちいさい: '小さい',
  たかい: '高い',
  やすい: '安い',
  ひくい: '低い',
  ながい: '長い',
  みじかい: '短い',
  おおい: '多い',
  すくない: '少ない',
  はやい: ['早い', '速い'],
  おそい: '遅い',
  ちかい: '近い',
  とおい: '遠い',
  つよい: '強い',
  よわい: '弱い',
  ひろい: '広い',
  せまい: '狭い',
  あつい: ['暑い', '熱い', '厚い'],
  さむい: '寒い',
  あたたかい: ['暖かい', '温かい'],
  すずしい: '涼しい',
  つめたい: '冷たい',
  あかるい: '明るい',
  くらい: '暗い',
  たのしい: '楽しい',
  うれしい: '嬉しい',
  かなしい: '悲しい',
  むずかしい: '難しい',
  やさしい: ['優しい', '易しい'],
  なにも: '何も',
  だれも: '誰も',
  なにか: '何か',
  だれか: '誰か',
  なん: '何',
  なに: '何',
  ふる: '降る',
  とった: ['取った', '撮った'],
  おもしろい: '面白い',
  うつくしい: '美しい',
  いそがしい: '忙しい',
  たいへん: '大変',
  げんき: '元気',
  しずか: '静か',
  にぎやか: '賑やか',
  ゆうめい: '有名',
  たいせつ: '大切',
  だいじ: '大事',
  すき: '好き',
  きらい: '嫌い',
  じょうず: '上手',
  へた: '下手',
  だいじょうぶ: '大丈夫',
  べんり: '便利',
  ふべん: '不便',
  あんぜん: '安全',
  あぶない: '危ない',
  きれい: '綺麗',

  // Colores y números básicos
  しろい: '白い',
  くろい: '黒い',
  あかい: '赤い',
  あおい: '青い',
  きいろい: '黄色い',
  みどり: '緑',
  ひとつ: '一つ',
  ふたつ: '二つ',
  みっつ: '三つ',
  よっつ: '四つ',
  いつつ: '五つ',
  むっつ: '六つ',
  ななつ: '七つ',
  やっつ: '八つ',
  ここのつ: '九つ',
  とお: '十',
  ひとり: '一人',
  ふたり: '二人',
};

const HAS_CJK_RE = /[\u4e00-\u9faf]/;
const HAS_KATA_RE = /[\u30a1-\u30f6\u30fc]/;
const FURIGANA_WITH_AFTER_RE = /\{([^|{}]+)\|([^|{}]+)\}([\u3041-\u3096]*)/g;
const POST_NOUN_PARTICLE_START_RE = /^[はがをにへやのでともだ]/;
const OKURI_STOP_PARTICLE_RE =
  /(?:は|が|を|に|へ|や|から|まで|だけ|ほど|より|ので|のに|こと|もの|です|でした|ですか|ますか)/;
const OKURI_TAIL_SINGLE_RE = /[はがをにのへやよとも]$/;

function normalizeKanaKey(str: string): string {
  return str
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .trim();
}

function cleanOkurigana(rawOkuri: string): string {
  let clean = rawOkuri.split(OKURI_STOP_PARTICLE_RE)[0] ?? '';
  while (clean.length > 0 && OKURI_TAIL_SINGLE_RE.test(clean)) {
    clean = clean.slice(0, -1);
  }
  return clean;
}

/**
 * Construye un léxico IME global 100% ciego a la respuesta combinando:
 * 1. CORE_GENERAL_KANJI_DICT (vocabulario general + homófonos frecuentes)
 * 2. TODAS las tarjetas con kanji de TODOS los mazos (sin omitir usualKana ni
 *    lecturas de 1 carácter), plus lecturas en acceptedKana y tarjetas katakana.
 * 3. Todas las anotaciones `{kanji|lectura}` y sus secuencias con okurigana seguro.
 * 4. Entradas especiales: auxiliares de oración, partículas de 1 carácter,
 *    tarjetas kana-primero opcionales y KANA_PRESERVE_ONLY.
 */
export function buildAnswerBlindKanjiLexicon(
  builtinCards: PracticeCard[],
  customDecks: CustomDeck[],
): KanjiLexicon {
  const preserveSet = new Set<string>(KANA_PRESERVE_ONLY.map(normalizeKanaKey));
  const candidateBuckets = new Map<string, string[]>();
  const deckKanjiReadings = new Set<string>();
  let maxKeyLen = 2;

  const pushCandidate = (
    readingRaw: string,
    surfaceRaw: string,
    allowSingleKana = false,
    fromDeckCard = false,
  ) => {
    const reading = normalizeKanaKey(readingRaw);
    const surface = surfaceRaw.trim();
    if (!reading || !surface) return;
    if (!allowSingleKana && reading.length < 2) return;
    if (reading === surface) return;
    if (!fromDeckCard && preserveSet.has(reading)) return;
    if (!HAS_CJK_RE.test(surface) && !HAS_KATA_RE.test(surface)) return;

    let list = candidateBuckets.get(reading);
    if (!list) {
      list = [];
      candidateBuckets.set(reading, list);
    }
    if (!list.includes(surface)) {
      list.push(surface);
    }
    if (fromDeckCard && HAS_CJK_RE.test(surface)) {
      deckKanjiReadings.add(reading);
    }
    if (reading.length > maxKeyLen) {
      maxKeyLen = reading.length;
    }
  };

  // 1. Vocabulario general primero (alta calidad y orden natural de candidatos)
  for (const [reading, value] of Object.entries(CORE_GENERAL_KANJI_DICT)) {
    const items = Array.isArray(value) ? value : [value];
    for (const surface of items) {
      pushCandidate(reading, surface, reading.length === 1, false);
    }
  }

  // 2. Recolectar TODAS las tarjetas y anotaciones de TODOS los mazos (ciego a la tarjeta actual)
  const allCards: PracticeCard[] = [
    ...builtinCards,
    ...customDecks.flatMap((d) => d.cards),
  ];

  const harvestAnnotated = (annotated?: string) => {
    if (!annotated) return;

    FURIGANA_WITH_AFTER_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = FURIGANA_WITH_AFTER_RE.exec(annotated)) !== null) {
      const kanji = m[1];
      const baseReading = normalizeKanaKey(m[2]);
      const rawAfter = m[3] ?? '';
      if (!HAS_CJK_RE.test(kanji) || !baseReading) continue;

      if (rawAfter === '' || POST_NOUN_PARTICLE_START_RE.test(rawAfter)) {
        // Palabra independiente / sustantivo antes de partícula o límite
        if (baseReading.length >= 2 && !preserveSet.has(baseReading)) {
          pushCandidate(baseReading, kanji, false, false);
        }
      } else {
        // Verbo / adjetivo con okurigana: recolectar SOLO la forma completa,
        // nunca la raíz truncada (ej. evitar はい->入, ひら->開, にが->苦, しず->静)
        const okuri = cleanOkurigana(rawAfter);
        if (!okuri) continue;
        const fullReading = normalizeKanaKey(`${baseReading}${okuri}`);
        const fullSurface = `${kanji}${okuri}`;
        if (fullReading.length >= 2 && !preserveSet.has(fullReading)) {
          pushCandidate(fullReading, fullSurface, false, false);
        }
      }
    }
  };

  for (const card of allCards) {
    if (card.kanji && HAS_CJK_RE.test(card.kanji) && card.kana) {
      // Incluir TODAS las tarjetas con kanji (sin omitir usualKana ni lecturas de 1 carácter)
      pushCandidate(card.kana, card.kanji, true, true);
      if (card.acceptedKana) {
        for (const acc of card.acceptedKana) {
          const normAcc = normalizeKanaKey(acc);
          if (normAcc.length >= 2) {
            pushCandidate(normAcc, card.kanji, false, true);
          }
        }
      }
    } else if (
      card.script === 'katakana' &&
      card.kanji &&
      HAS_KATA_RE.test(card.kanji) &&
      card.kana
    ) {
      // Permitir que palabras katakana del mazo conviertan en Oración completa
      pushCandidate(card.kana, card.kanji, false, false);
    }

    harvestAnnotated(card.contextBeforeJa);
    harvestAnnotated(card.contextAfterJa);
    harvestAnnotated(card.fullSentenceJa);
  }

  // 3. Finalizar entradas con candidatos + lectura kana al final y metadatos IME
  const entries = new Map<string, KanjiLexiconEntry>();

  for (const [reading, rawList] of candidateBuckets.entries()) {
    // Excluir palabras estrictamente preservadas en kana salvo que sean kanji explícito de mazo
    if (preserveSet.has(reading) && !deckKanjiReadings.has(reading)) continue;

    const candidates = rawList.filter((c) => c !== reading);
    if (!candidates.includes(reading)) {
      candidates.push(reading);
    }
    const isSingleKana = reading.length === 1;
    const isParticleHomophone = isSingleKana && PARTICLE_SINGLE_KANA.has(reading);
    const isSentenceAux = SENTENCE_AUXILIARY_KANA_FIRST.has(reading);
    const hasKanjiCandidate = candidates.some((c) => HAS_CJK_RE.test(c));

    entries.set(reading, {
      candidates,
      autoWord: hasKanjiCandidate,
      autoSentence: !isSentenceAux && !isParticleHomophone,
      isSingleKana,
      isParticleHomophone,
      isKanaPreserve: false,
    });
  }

  // 4. Tarjetas kana-primero opcionales (ej. あなた → [あなた, 貴方], かばん → [かばん, 鞄])
  for (const [readingRaw, optionalKanji] of Object.entries(KANA_FIRST_OPTIONAL)) {
    const reading = normalizeKanaKey(readingRaw);
    const dedup = [reading];
    for (const k of optionalKanji) {
      if (k && !dedup.includes(k)) dedup.push(k);
    }
    entries.set(reading, {
      candidates: dedup,
      autoWord: false,
      autoSentence: false,
      isSingleKana: reading.length === 1,
      isParticleHomophone: false,
      isKanaPreserve: false,
    });
    if (reading.length > maxKeyLen) maxKeyLen = reading.length;
  }

  // 5. Garantizar que saludos/gramática pura permanezcan en kana sin corromperse
  for (const word of KANA_PRESERVE_ONLY) {
    const norm = normalizeKanaKey(word);
    if (!norm || deckKanjiReadings.has(norm)) continue;
    entries.set(norm, {
      candidates: [word],
      autoWord: false,
      autoSentence: false,
      isSingleKana: norm.length === 1,
      isParticleHomophone: false,
      isKanaPreserve: true,
    });
    if (norm.length > maxKeyLen) maxKeyLen = norm.length;
  }

  return { entries, maxKeyLen };
}
