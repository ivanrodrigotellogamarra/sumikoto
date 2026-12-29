import type { GrammarCategoryId, GrammarPoint } from '../types/app';

export const GRAMMAR_CATEGORIES: { id: GrammarCategoryId; label: string; short: string }[] = [
  { id: 'particulas_basicas', label: 'Partículas básicas', short: 'Básicas' },
  { id: 'particulas_alcance', label: 'Alcance y cierre', short: 'Alcance' },
  { id: 'copula_base', label: 'Base y cópula', short: 'Base' },
  { id: 'adjetivos', label: 'Adjetivos', short: 'Adjetivos' },
  { id: 'verbos_tiempos', label: 'Verbos y tiempos', short: 'Verbos' },
  { id: 'conectores', label: 'Conectores y tiempo', short: 'Conectores' },
  { id: 'condicionales_mas', label: 'Condicionales y más', short: 'Condic.' },
];

/**
 * Guía de gramática estilo Wagotabi con 38 temas esenciales (JLPT N5 -> N4).
 * Regla estricta: TODAS las palabras de contenido en ejemplos y mini-pruebas
 * provienen exclusivamente del mazo integrado (`KOTOBAKO_WORDS`).
 * Solo se usan partículas, conectores, cópulas y flexiones gramaticales.
 */
export const GRAMMAR_POINTS: GrammarPoint[] = [
  // ============================================================
  // 1. PARTÍCULAS BÁSICAS (10)
  // ============================================================
  {
    id: 'p_wa',
    category: 'particulas_basicas',
    badge: 'は',
    title: 'は — Tema de la oración',
    summaryEs: 'Presenta de qué o de quién se va a hablar ("en cuanto a…").',
    formula: [
      { text: 'Tema' },
      { text: 'は', highlight: true },
      { text: 'descripción / acción' },
    ],
    explanationEs:
      'Se escribe con el kana は pero como partícula siempre se pronuncia «wa». Marca el tema general sobre el que se dice algo, o contrasta dos elementos.',
    tipEs: 'No confundas は con が: は presenta el tema conocido ("en cuanto a…"); が señala el sujeto específico o información nueva.',
    examples: [
      {
        annotatedJa: '{今日|きょう}は{桜|さくら}が{綺麗|きれい}です。',
        highlightTargets: ['は'],
        meaningEs: 'Hoy las flores de cerezo están hermosas.',
        deckWordIds: ['kyou', 'ex_sakura', 'ex_kirei'],
      },
      {
        annotatedJa: '{私|わたし}は{毎日|まいにち}{日本語|にほんご}を{勉強|べんきょう}します。',
        highlightTargets: ['は'],
        meaningEs: 'Yo estudio japonés todos los días.',
        deckWordIds: ['watashi', 'ex_mainichi', 'ex_nihongo', 'ex_benkyou'],
      },
    ],
    deckMatchRegex: 'は',
    quiz: {
      promptBeforeJa: '{今日|きょう}',
      promptAfterJa: '{天気|てんき}が{良|よ}いです。',
      meaningEs: 'Hoy el clima está bueno.',
      options: ['は', 'を', 'に', 'へ'],
      answer: 'は',
      explanationEs: 'は marca el tema temporal sobre el que comentas ("en cuanto a hoy").',
      deckWordIds: ['kyou', 'ex_tenki', 'yoi'],
    },
  },
  {
    id: 'p_ga',
    category: 'particulas_basicas',
    badge: 'が',
    title: 'が — Sujeto e identificador',
    summaryEs: 'Marca quién realiza la acción o qué existe/gusta/se entiende.',
    formula: [
      { text: 'Sujeto' },
      { text: 'が', highlight: true },
      { text: '有る / 居る / 好き / 分かる / 動詞' },
    ],
    explanationEs:
      'が identifica al sujeto exacto. Es obligatoria con verbos de existencia (有る, 居る), capacidad (出来る, 分かる), gusto (好き) y deseo (欲しい), así como con preguntas de sujeto (誰が, 何が).',
    tipEs: 'Con preguntas como 誰 (quién) o 何 (qué) cuando son sujeto, usa siempre が, nunca は.',
    examples: [
      {
        annotatedJa: '{庭|にわ}に{小|ちい}さい{猫|ねこ}が{居|い}ます。',
        highlightTargets: ['が'],
        meaningEs: 'Hay un gato pequeño en el jardín.',
        deckWordIds: ['ex_niwa', 'ex_chiisai', 'ex_neko', 'iru'],
      },
      {
        annotatedJa: '{私|わたし}は{音楽|おんがく}が{好|す}きです。',
        highlightTargets: ['が'],
        meaningEs: 'Me gusta la música.',
        deckWordIds: ['watashi', 'ex_ongaku', 'suki'],
      },
    ],
    deckMatchRegex: 'が',
    quiz: {
      promptBeforeJa: '{机|つくえ}の{上|うえ}に{本|ほん}',
      promptAfterJa: '{有|あ}ります。',
      meaningEs: 'Hay un libro sobre el escritorio.',
      options: ['が', 'を', 'で', 'と'],
      answer: 'が',
      explanationEs: 'Con 有る / 居る, el elemento que existe siempre lleva la partícula が.',
      deckWordIds: ['ex_tsukue', 'ue', 'ex_hon', 'aru'],
    },
  },
  {
    id: 'p_wo',
    category: 'particulas_basicas',
    badge: 'を',
    title: 'を — Objeto directo',
    summaryEs: 'Señala sobre qué recae la acción de un verbo transitivo.',
    formula: [
      { text: 'Objeto' },
      { text: 'を', highlight: true },
      { text: 'verbo de acción' },
    ],
    explanationEs:
      'Se escribe を y se pronuncia «o». Indica el elemento afectado directamente por verbos como 食べる, 飲む, 読む, 書く, 見る, 撮る o する.',
    tipEs: 'También marca el lugar que atraviesas con verbos de movimiento como 歩く (caminar por el parque).',
    examples: [
      {
        annotatedJa: '{部屋|へや}でお{茶|ちゃ}を{飲|の}みます。',
        highlightTargets: ['を'],
        meaningEs: 'Bebo té verde en la habitación.',
        deckWordIds: ['heya', 'ex_ocha', 'ex_nomu'],
      },
      {
        annotatedJa: '{毎日|まいにち}{日本語|にほんご}の{本|ほん}を{読|よ}みます。',
        highlightTargets: ['を'],
        meaningEs: 'Leo un libro de japonés todos los días.',
        deckWordIds: ['ex_mainichi', 'ex_nihongo', 'ex_hon', 'ex_yomu'],
      },
    ],
    deckMatchRegex: 'を',
    quiz: {
      promptBeforeJa: '{朝|あさ}、ご{飯|はん}',
      promptAfterJa: '{食|た}べます。',
      meaningEs: 'Por la mañana como arroz.',
      options: ['を', 'が', 'に', 'の'],
      answer: 'を',
      explanationEs: 'ご飯 recibe directamente la acción de 食べる, por eso lleva を.',
      deckWordIds: ['ex_asa', 'ex_gohan', 'taberu'],
    },
  },
  {
    id: 'p_no',
    category: 'particulas_basicas',
    badge: 'の',
    title: 'の — Posesión y relación',
    summaryEs: 'Une dos sustantivos ("de…", pertenencia, origen o categoría).',
    formula: [
      { text: 'Sustantivo A' },
      { text: 'の', highlight: true },
      { text: 'Sustantivo B' },
    ],
    explanationEs:
      'Funciona al revés que el español: el dueño o descriptor va primero y el objeto principal va después (私の本 = "de mí, libro" = mi libro).',
    examples: [
      {
        annotatedJa: 'これは{先生|せんせい}の{辞書|じしょ}です。',
        highlightTargets: ['の'],
        meaningEs: 'Este es el diccionario del profesor.',
        deckWordIds: ['kore', 'ex_sensei', 'ex_jisho'],
      },
      {
        annotatedJa: '{日本|にほん}の{歴史|れきし}を{勉強|べんきょう}します。',
        highlightTargets: ['の'],
        meaningEs: 'Estudio la historia de Japón.',
        deckWordIds: ['ex_nihon', 'ex_rekishi', 'ex_benkyou'],
      },
    ],
    deckMatchRegex: 'の',
    quiz: {
      promptBeforeJa: '{友達|ともだち}',
      promptAfterJa: '{家|いえ}へ{行|い}きます。',
      meaningEs: 'Voy a la casa de mi amigo.',
      options: ['の', 'を', 'で', 'へ'],
      answer: 'の',
      explanationEs: 'の conecta dos sustantivos para indicar pertenencia: "la casa de mi amigo".',
      deckWordIds: ['ex_tomodachi', 'ie', 'iku'],
    },
  },
  {
    id: 'p_ni',
    category: 'particulas_basicas',
    badge: 'に',
    title: 'に — Destino, tiempo y lugar estático',
    summaryEs: 'Marca el momento exacto, el destino o dónde está algo sin moverse.',
    formula: [
      { text: 'Tiempo / Destino / Receptor' },
      { text: 'に', highlight: true },
      { text: 'verbo' },
    ],
    explanationEs:
      'Tiene tres usos principales: (1) destino de verbos de movimiento (学校に行く), (2) hora o momento específico (五時に起きる), y (3) ubicación estática con 有る/居る o receptor de una acción (友達に送る).',
    tipEs: 'Las palabras temporales relativas como 今日, 明日, 昨日 y 毎日 NO llevan に.',
    examples: [
      {
        annotatedJa: '{朝|あさ}{五時|ごじ}に{起|お}きます。',
        highlightTargets: ['に'],
        meaningEs: 'Me despierto a las cinco de la mañana.',
        deckWordIds: ['ex_asa', 'ex_goji', 'ex_okiru'],
      },
      {
        annotatedJa: '{友達|ともだち}に{手紙|てがみ}を{送|おく}ります。',
        highlightTargets: ['に'],
        meaningEs: 'Envío una carta a mi amigo.',
        deckWordIds: ['ex_tomodachi', 'ex_tegami', 'ex_okuru'],
      },
    ],
    deckMatchRegex: 'に',
    quiz: {
      promptBeforeJa: '{夕方|ゆうがた}の{五時|ごじ}',
      promptAfterJa: '{駅|えき}に{着|つ}きます。',
      meaningEs: 'Llego a la estación a las cinco de la tarde.',
      options: ['に', 'で', 'を', 'の'],
      answer: 'に',
      explanationEs: 'Con horas exactas como 五時 siempre usamos に.',
      deckWordIds: ['ex_yuugata', 'ex_goji', 'ex_eki', 'ex_tsuku_arrive'],
    },
  },
  {
    id: 'p_de',
    category: 'particulas_basicas',
    badge: 'で',
    title: 'で — Lugar de acción y medio',
    summaryEs: 'Indica dónde ocurre una acción activa o con qué herramienta/idioma/transporte.',
    formula: [
      { text: 'Lugar activo / Medio' },
      { text: 'で', highlight: true },
      { text: 'acción' },
    ],
    explanationEs:
      'Usa で cuando alguien *hace* algo en un lugar (公園で遊ぶ, 教室で勉強する) o para marcar el medio o herramienta (電車で行く, はさみで切る, 日本語で話す).',
    tipEs: 'Diferencia clave: 部屋**に**居る (solo estar, sin acción) vs 部屋**で**読む (leer dentro de la habitación).',
    examples: [
      {
        annotatedJa: '{電車|でんしゃ}で{京都|きょうと}に{行|い}きます。',
        highlightTargets: ['で'],
        meaningEs: 'Voy a Kioto en tren.',
        deckWordIds: ['ex_densha', 'ex_kyouto', 'iku'],
      },
      {
        annotatedJa: 'はさみで{紐|ひも}を{切|き}ります。',
        highlightTargets: ['で'],
        meaningEs: 'Corto el cordón con las tijeras.',
        deckWordIds: ['ex_hasami', 'ex_himo', 'kiru'],
      },
    ],
    deckMatchRegex: 'で',
    quiz: {
      promptBeforeJa: '{公園|こうえん}',
      promptAfterJa: '{写真|しゃしん}を{撮|と}ります。',
      meaningEs: 'Tomo fotos en el parque.',
      options: ['で', 'に', 'へ', 'が'],
      answer: 'で',
      explanationEs: '写真を撮る es una acción activa, por lo que el lugar lleva で.',
      deckWordIds: ['ex_kouen', 'ex_shashin', 'toru_photo'],
    },
  },
  {
    id: 'p_he',
    category: 'particulas_basicas',
    badge: 'へ',
    title: 'へ — Dirección',
    summaryEs: 'Indica dirección general hacia un lugar (se pronuncia «e»).',
    formula: [
      { text: 'Lugar' },
      { text: 'へ', highlight: true },
      { text: '行く / 来る / 帰る' },
    ],
    explanationEs:
      'Se escribe へ pero como partícula se pronuncia «e». Enfatiza la dirección o trayectoria del movimiento ("hacia…"). En muchos contextos es intercambiable con に.',
    examples: [
      {
        annotatedJa: '{明日|あした}{学校|がっこう}へ{行|い}きます。',
        highlightTargets: ['へ'],
        meaningEs: 'Mañana voy hacia la escuela.',
        deckWordIds: ['ex_ashita', 'ex_gakkou', 'iku'],
      },
      {
        annotatedJa: '{家|いえ}へ{帰|かえ}ります。',
        highlightTargets: ['へ'],
        meaningEs: 'Regreso a casa.',
        deckWordIds: ['ie', 'kaeru_home'],
      },
    ],
    deckMatchRegex: 'へ',
    quiz: {
      promptBeforeJa: '{日本|にほん}',
      promptAfterJa: '{行|い}きます。',
      meaningEs: 'Voy hacia Japón.',
      options: ['へ', 'で', 'を', 'の'],
      answer: 'へ',
      explanationEs: 'Con verbos de dirección como 行く, へ (pronunciado «e») señala el rumbo.',
      deckWordIds: ['ex_nihon', 'iku'],
    },
  },
  {
    id: 'p_to',
    category: 'particulas_basicas',
    badge: 'と',
    title: 'と — "Y" completo / "Con" / Cita',
    summaryEs: 'Une una lista cerrada ("A y B"), indica compañía o cita lo dicho/pensado.',
    formula: [
      { text: 'A' },
      { text: 'と', highlight: true },
      { text: 'B / verbo（言う・思う）' },
    ],
    explanationEs:
      'Tiene tres funciones esenciales: (1) enumerar todos los elementos (お茶と団子), (2) compañía (友達と歩く), y (3) introducir una cita o pensamiento antes de 言う o 思う.',
    examples: [
      {
        annotatedJa: '{友達|ともだち}と{一緒|いっしょ}に{歩|ある}きます。',
        highlightTargets: ['と'],
        meaningEs: 'Camino junto con mi amigo.',
        deckWordIds: ['ex_tomodachi', 'issho', 'ex_aruku'],
      },
      {
        annotatedJa: '{明日|あした}は{雨|あめ}だと{思|おも}います。',
        highlightTargets: ['と'],
        meaningEs: 'Creo que mañana lloverá.',
        deckWordIds: ['ex_ashita', 'ex_ame', 'omou'],
      },
    ],
    deckMatchRegex: 'と',
    quiz: {
      promptBeforeJa: '{先生|せんせい}',
      promptAfterJa: '{日本語|にほんご}で{話|はな}します。',
      meaningEs: 'Hablo en japonés con el profesor.',
      options: ['と', 'を', 'の', 'で'],
      answer: 'と',
      explanationEs: 'と indica la persona que te acompaña o con quien conversas.',
      deckWordIds: ['ex_sensei', 'ex_nihongo', 'hanasu'],
    },
  },
  {
    id: 'p_mo',
    category: 'particulas_basicas',
    badge: 'も',
    title: 'も — "También" / "Tampoco"',
    summaryEs: 'Reemplaza a は, が o を para indicar adición ("también").',
    formula: [
      { text: 'Sustantivo' },
      { text: 'も', highlight: true },
      { text: 'afirmación / negación' },
    ],
    explanationEs:
      'Sustituye completamente a は, が y を (no se dice はも ni がも). En oraciones negativas equivale a "tampoco", y con interrogativos (何も, 誰も) significa "nada / nadie".',
    examples: [
      {
        annotatedJa: '{私|わたし}も{日本|にほん}の{お茶|おちゃ}が{好|す}きです。',
        highlightTargets: ['も'],
        meaningEs: 'A mí también me gusta el té japonés.',
        deckWordIds: ['watashi', 'ex_nihon', 'ex_ocha', 'suki'],
      },
      {
        annotatedJa: '{机|つくえ}の{上|うえ}には{何|なに}も{無|な}いです。',
        highlightTargets: ['も'],
        meaningEs: 'No hay nada sobre el escritorio.',
        deckWordIds: ['ex_tsukue', 'ue', 'nani', 'nai'],
      },
    ],
    deckMatchRegex: 'も',
    quiz: {
      promptBeforeJa: '{彼|かれ}',
      promptAfterJa: '{公園|こうえん}へ{行|い}きます。',
      meaningEs: 'Él también va al parque.',
      options: ['も', 'は', 'を', 'の'],
      answer: 'も',
      explanationEs: 'も reemplaza a は/が para expresar "también".',
      deckWordIds: ['kare', 'ex_kouen', 'iku'],
    },
  },
  {
    id: 'p_ya',
    category: 'particulas_basicas',
    badge: 'や',
    title: 'や — "Y" parcial (entre otros)',
    summaryEs: 'Enumera ejemplos dejando claro que hay más elementos (suele ir con など).',
    formula: [
      { text: 'A' },
      { text: 'や', highlight: true },
      { text: 'B（など）' },
    ],
    explanationEs:
      'A diferencia de と (lista cerrada de todos los elementos), や da ejemplos representativos ("A, B y cosas así").',
    examples: [
      {
        annotatedJa: 'かばんに{本|ほん}やノートなどが入っています。'.replace('入', '{入|はい}'),
        highlightTargets: ['や', 'など'],
        meaningEs: 'En el bolso hay libros, cuadernos y otras cosas.',
        deckWordIds: ['ex_kaban', 'ex_hon', 'ex_nooto', 'hairu'],
      },
      {
        annotatedJa: '{庭|にわ}に{桜|さくら}や{花|はな}が{咲|さ}きます。',
        highlightTargets: ['や'],
        meaningEs: 'En el jardín florecen cerezos y otras flores.',
        deckWordIds: ['ex_niwa', 'ex_sakura', 'ex_hana', 'ex_saku'],
      },
    ],
    deckMatchRegex: 'や',
    quiz: {
      promptBeforeJa: '{机|つくえ}に{辞書|じしょ}',
      promptAfterJa: '{本|ほん}などがあります。',
      meaningEs: 'En el escritorio hay diccionarios, libros y cosas así.',
      options: ['や', 'を', 'に', 'か'],
      answer: 'や',
      explanationEs: 'や enumera ejemplos no exhaustivos y encaja con など.',
      deckWordIds: ['ex_tsukue', 'ex_jisho', 'ex_hon', 'aru'],
    },
  },

  // ============================================================
  // 2. ALCANCE Y CIERRE (7)
  // ============================================================
  {
    id: 'p_ka',
    category: 'particulas_alcance',
    badge: 'か',
    title: 'か — Pregunta y elección ("o")',
    summaryEs: 'Al final convierte la frase en pregunta; entre sustantivos significa "o".',
    formula: [
      { text: 'Oración' },
      { text: 'か', highlight: true },
      { text: ' /  A ' },
      { text: 'か', highlight: true },
      { text: ' B' },
    ],
    explanationEs:
      'En japonés formal o cortés no hace falta signo de interrogación: basta añadir か al final. Entre dos sustantivos expresa alternativa ("esto o aquello").',
    examples: [
      {
        annotatedJa: 'これは{あなた}の{傘|かさ}ですか。'.replace('{あなた}', 'あなた'),
        highlightTargets: ['か'],
        meaningEs: '¿Este es tu paraguas?',
        deckWordIds: ['kore', 'anata', 'ex_kasa'],
      },
      {
        annotatedJa: 'お{茶|ちゃ}か{水|みず}を{飲|の}みますか。',
        highlightTargets: ['か'],
        meaningEs: '¿Tomas té verde o agua?',
        deckWordIds: ['ex_ocha', 'ex_mizu', 'ex_nomu'],
      },
    ],
    deckMatchRegex: 'か[。？?]?$',
    quiz: {
      promptBeforeJa: '{明日|あした}は{学校|がっこう}へ{行|い}きます',
      promptAfterJa: '。',
      meaningEs: '¿Vas a la escuela mañana?',
      options: ['か', 'よ', 'ね', 'が'],
      answer: 'か',
      explanationEs: 'か al final de la oración transforma la afirmación en pregunta.',
      deckWordIds: ['ex_ashita', 'ex_gakkou', 'iku'],
    },
  },
  {
    id: 'p_yone',
    category: 'particulas_alcance',
    badge: 'よ・ね',
    title: 'よ y ね — Énfasis y acuerdo',
    summaryEs: 'よ comparte información nueva; ね busca confirmación o empatía ("¿verdad?").',
    formula: [
      { text: 'Oración' },
      { text: 'よ / ね', highlight: true },
    ],
    explanationEs:
      'Ambas suavizan o dan naturalidad al habla. Usa よ cuando informas algo que el oyente no sabe, y ね cuando ambos comparten la experiencia o buscas acuerdo.',
    examples: [
      {
        annotatedJa: 'このお{菓子|かし}はとてもおいしいですよ。',
        highlightTargets: ['よ'],
        meaningEs: '¡Estos dulces están muy ricos! (te lo digo yo).',
        deckWordIds: ['ex_okashi', 'ex_totemo', 'ex_oishii'],
      },
      {
        annotatedJa: '{今日|きょう}は{暖|あたた}かいですね。',
        highlightTargets: ['ね'],
        meaningEs: 'Hoy está cálido, ¿verdad?',
        deckWordIds: ['kyou', 'ex_atatakai_warm'],
      },
    ],
    deckMatchRegex: '(?:ですね|ですよ|だよ|だね|ますね|ますよ)',
    quiz: {
      promptBeforeJa: '{桜|さくら}が{綺麗|きれい}です',
      promptAfterJa: '。',
      meaningEs: 'Las flores de cerezo son hermosas, ¿verdad?',
      options: ['ね', 'を', 'から', 'まで'],
      answer: 'ね',
      explanationEs: 'ね busca compartir una impresión o pedir acuerdo.',
      deckWordIds: ['ex_sakura', 'ex_kirei'],
    },
  },
  {
    id: 'p_karamade',
    category: 'particulas_alcance',
    badge: 'から・まで',
    title: 'から y まで — Desde / Hasta',
    summaryEs: 'Marcan el punto de partida (から) y el límite final (まで) en tiempo o espacio.',
    formula: [
      { text: 'Inicio' },
      { text: 'から', highlight: true },
      { text: 'Fin' },
      { text: 'まで', highlight: true },
    ],
    explanationEs:
      'Pueden usarse juntos o por separado, tanto para horarios (desde la mañana hasta la tarde) como para trayectos (desde la casa hasta la estación).',
    examples: [
      {
        annotatedJa: '{家|いえ}から{駅|えき}まで{歩|ある}きます。',
        highlightTargets: ['から', 'まで'],
        meaningEs: 'Camino desde casa hasta la estación.',
        deckWordIds: ['ie', 'ex_eki', 'ex_aruku'],
      },
      {
        annotatedJa: '{朝|あさ}から{夕方|ゆうがた}まで{勉強|べんきょう}します。',
        highlightTargets: ['から', 'まで'],
        meaningEs: 'Estudio desde la mañana hasta la tarde.',
        deckWordIds: ['ex_asa', 'ex_yuugata', 'ex_benkyou'],
      },
    ],
    deckMatchRegex: '(?:から|まで)',
    quiz: {
      promptBeforeJa: '{学校|がっこう}から{公園|こうえん}',
      promptAfterJa: '{走|はし}ります。',
      meaningEs: 'Corro desde la escuela hasta el parque.',
      options: ['まで', 'から', 'で', 'に'],
      answer: 'まで',
      explanationEs: 'まで indica el destino o límite final ("hasta el parque").',
      deckWordIds: ['ex_gakkou', 'ex_kouen', 'ex_hashiru'],
    },
  },
  {
    id: 'p_yori_hou',
    category: 'particulas_alcance',
    badge: 'より・方',
    title: 'より y 方 — Comparaciones',
    summaryEs: 'Compara dos elementos ("más que…" / "el lado de…").',
    formula: [
      { text: 'A の' },
      { text: '方(ほう)', highlight: true },
      { text: 'が B' },
      { text: 'より', highlight: true },
      { text: 'adjetivo' },
    ],
    explanationEs:
      'より marca el punto de comparación ("que B"). の方(ほう) señala la opción elegida o superior. También puedes decir solo «Bより + adjetivo».',
    examples: [
      {
        annotatedJa: '{列車|れっしゃ}は{電車|でんしゃ}より{速|はや}いです。',
        highlightTargets: ['より'],
        meaningEs: 'El tren (convoy) es más rápido que el tren eléctrico.',
        deckWordIds: ['ex_ressha', 'ex_densha', 'hayai_fast'],
      },
      {
        annotatedJa: 'お{茶|ちゃ}の{方|ほう}が{水|みず}より{好|す}きです。',
        highlightTargets: ['方', 'より'],
        meaningEs: 'Me gusta más el té verde que el agua.',
        deckWordIds: ['ex_ocha', 'hou', 'ex_mizu', 'suki'],
      },
    ],
    deckMatchRegex: '(?:より|方|ほう)',
    quiz: {
      promptBeforeJa: '{春|はる}は{冬|ふゆ}',
      promptAfterJa: '{暖|あたた}かいです。',
      meaningEs: 'La primavera es más cálida que el invierno.',
      options: ['より', 'まで', 'を', 'と'],
      answer: 'より',
      explanationEs: 'より significa "que" en una comparación.',
      deckWordIds: ['ex_haru', 'ex_fuyu', 'ex_atatakai_warm'],
    },
  },
  {
    id: 'p_dake_shika',
    category: 'particulas_alcance',
    badge: 'だけ・しか',
    title: 'だけ y しか…ない — "Solo / Nada más que"',
    summaryEs: 'だけ es neutro ("solamente"); しか siempre exige negación ("solo… y no más").',
    formula: [
      { text: 'Sustantivo' },
      { text: 'だけ', highlight: true },
      { text: ' /  Sustantivo' },
      { text: 'しか', highlight: true },
      { text: 'negativo' },
    ],
    explanationEs:
      'Ambas se traducen por "solo", pero しか enfatiza que es poco o insuficiente y obliga a que el verbo termine en negativo.',
    examples: [
      {
        annotatedJa: '{水|みず}だけ{飲|の}みます。',
        highlightTargets: ['だけ'],
        meaningEs: 'Bebo solamente agua.',
        deckWordIds: ['ex_mizu', 'ex_nomu'],
      },
      {
        annotatedJa: '{時間|じかん}が{少|すこ}ししかありません。',
        highlightTargets: ['しか'],
        meaningEs: 'No tengo más que un poco de tiempo.',
        deckWordIds: ['jikan', 'sukoshi', 'aru'],
      },
    ],
    deckMatchRegex: '(?:だけ|しか)',
    quiz: {
      promptBeforeJa: '{今日|きょう}は{一|いち}ページ',
      promptAfterJa: '{読|よ}みません。',
      meaningEs: 'Hoy no leo más que una página.',
      options: ['しか', 'だけ', 'も', 'を'],
      answer: 'しか',
      explanationEs: 'しか acompaña siempre a un verbo negativo (読みません) para enfatizar "solo".',
      deckWordIds: ['kyou', 'ichi', 'ex_peeji', 'ex_yomu'],
    },
  },
  {
    id: 'p_compound',
    category: 'particulas_alcance',
    badge: 'には・では',
    title: 'には / では / にも — Partículas compuestas',
    summaryEs: 'Combinan una partícula de lugar/tiempo con は (tema/contraste) o も (también).',
    formula: [
      { text: 'Lugar / Tiempo' },
      { text: 'に / で', highlight: true },
      { text: 'は / も', highlight: true },
    ],
    explanationEs:
      'Permiten señalar un lugar o momento y además convertirlo en tema o contraste. Recuerda: は y も nunca van delante de に/で, sino detrás.',
    examples: [
      {
        annotatedJa: '{机|つくえ}の{上|うえ}には{何|なに}も{無|な}いです。',
        highlightTargets: ['には'],
        meaningEs: 'Sobre el escritorio no hay nada.',
        deckWordIds: ['ex_tsukue', 'ue', 'nani', 'nai'],
      },
      {
        annotatedJa: '{教室|きょうしつ}では{日本語|にほんご}で{話|はな}します。',
        highlightTargets: ['では'],
        meaningEs: 'En el aula hablamos en japonés.',
        deckWordIds: ['ex_kyoushitsu', 'ex_nihongo', 'hanasu'],
      },
    ],
    deckMatchRegex: '(?:には|では|にも|でも)',
    quiz: {
      promptBeforeJa: '{公園|こうえん}',
      promptAfterJa: '{桜|さくら}が{有|あ}ります。',
      meaningEs: 'En cuanto al parque, hay cerezos allí.',
      options: ['には', 'はに', 'をに', 'のに'],
      answer: 'には',
      explanationEs: 'は siempre se añade detrás de に, nunca antes.',
      deckWordIds: ['ex_kouen', 'ex_sakura', 'aru'],
    },
  },
  {
    id: 'p_nominalizer',
    category: 'particulas_alcance',
    badge: 'こと・の',
    title: 'こと / の — Convertir verbos en sustantivo',
    summaryEs: 'Permite tratar una acción completa como si fuera una cosa ("el leer…", "hacer…").',
    formula: [
      { text: 'Verbo (diccionario)' },
      { text: 'こと / の', highlight: true },
      { text: 'が 好き / 出来る / 大切' },
    ],
    explanationEs:
      'En español usamos el infinitivo ("leer es divertido"). En japonés añades こと o の al verbo en forma diccionario para poder conectarlo con が, は o を.',
    tipEs: 'Con 出来る usa siempre こと (読むことが出来る); con 好き/見る/聞く suelen funcionar の y こと.',
    examples: [
      {
        annotatedJa: '{本|ほん}を{読|よ}むことが{好|す}きです。',
        highlightTargets: ['こと'],
        meaningEs: 'Me gusta leer libros.',
        deckWordIds: ['ex_hon', 'ex_yomu', 'koto', 'suki'],
      },
      {
        annotatedJa: '{毎日|まいにち}{歩|ある}くのは{大切|たいせつ}です。',
        highlightTargets: ['の'],
        meaningEs: 'Caminar todos los días es importante.',
        deckWordIds: ['ex_mainichi', 'ex_aruku', 'ex_taisetsu'],
      },
    ],
    deckMatchRegex: '(?:ことが|ことは|ことを|のが|のは)',
    quiz: {
      promptBeforeJa: '{写真|しゃしん}を{撮|と}る',
      promptAfterJa: 'が{好|す}きです。',
      meaningEs: 'Me gusta tomar fotografías.',
      options: ['こと', 'に', 'で', 'へ'],
      answer: 'こと',
      explanationEs: 'こと nominaliza el verbo 撮る para poder usar が 好きです.',
      deckWordIds: ['ex_shashin', 'toru_photo', 'koto', 'suki'],
    },
  },

  // ============================================================
  // 3. BASE Y CÓPULA (4)
  // ============================================================
  {
    id: 'b_sov',
    category: 'copula_base',
    badge: 'SOV',
    title: 'Orden básico SOV',
    summaryEs: 'En japonés el verbo principal o cópula siempre cierra la oración.',
    formula: [
      { text: 'Tema/Sujeto + は/が' },
      { text: 'Tiempo/Lugar/Objeto', highlight: true },
      { text: 'Verbo final' },
    ],
    explanationEs:
      'Gracias a las partículas, el orden de los complementos intermedios es flexible, pero el verbo o です/だ siempre va al final de la frase.',
    examples: [
      {
        annotatedJa: '{私|わたし}は{毎日|まいにち}{公園|こうえん}で{走|はし}ります。',
        highlightTargets: ['走ります'],
        meaningEs: 'Yo corro en el parque todos los días.',
        deckWordIds: ['watashi', 'ex_mainichi', 'ex_kouen', 'ex_hashiru'],
      },
      {
        annotatedJa: '{彼女|かのじょ}は{部屋|へや}で{手紙|てがみ}を{書|か}きます。',
        highlightTargets: ['書きます'],
        meaningEs: 'Ella escribe una carta en su habitación.',
        deckWordIds: ['kanojo', 'heya', 'ex_tegami', 'ex_kaku'],
      },
    ],
    deckMatchRegex: 'は.+を',
  },
  {
    id: 'b_desu',
    category: 'copula_base',
    badge: 'です・だ',
    title: 'です y だ — Cópula ("ser / estar")',
    summaryEs: 'Equipara "A es B". です es cortés; だ es informal/plano.',
    formula: [
      { text: 'A は B' },
      { text: 'です / だ', highlight: true },
    ],
    explanationEs:
      'Cierra oraciones formadas por sustantivo o adjetivo -な. Su negativo cortés es ではありません (o じゃないです), y su pasado cortés es でした.',
    examples: [
      {
        annotatedJa: '{彼女|かのじょ}は{先生|せんせい}です。',
        highlightTargets: ['です'],
        meaningEs: 'Ella es profesora.',
        deckWordIds: ['kanojo', 'ex_sensei'],
      },
      {
        annotatedJa: '{今日|きょう}は{春|はる}だ。',
        highlightTargets: ['だ'],
        meaningEs: 'Hoy es primavera. (tono informal)',
        deckWordIds: ['kyou', 'ex_haru'],
      },
    ],
    deckMatchRegex: '(?:です|だ[。！!]?$)',
    quiz: {
      promptBeforeJa: '{彼|かれ}は{私|わたし}の{友達|ともだち}',
      promptAfterJa: '。',
      meaningEs: 'Él es mi amigo. (cortés)',
      options: ['です', 'を', 'ます', 'に'],
      answer: 'です',
      explanationEs: 'Después de un sustantivo (友達) usamos です para la forma cortés de "ser".',
      deckWordIds: ['kare', 'watashi', 'ex_tomodachi'],
    },
  },
  {
    id: 'b_aru_iru',
    category: 'copula_base',
    badge: '有る・居る',
    title: '有る vs 居る — Haber / Estar',
    summaryEs: '有る para objetos y plantas; 居る para personas y animales.',
    formula: [
      { text: 'Lugar に ' },
      { text: '物 が 有る / 人・猫 が 居る', highlight: true },
    ],
    explanationEs:
      'Aunque ambos se traducen por "haber / estar", el japonés distingue seres animados (居る/います) de cosas inanimadas (有る/あります). En uso cotidiano suelen escribirse en kana.',
    examples: [
      {
        annotatedJa: '{机|つくえ}の{上|うえ}に{辞書|じしょ}が{有|あ}ります。',
        highlightTargets: ['有ります'],
        meaningEs: 'Hay un diccionario sobre el escritorio.',
        deckWordIds: ['ex_tsukue', 'ue', 'ex_jisho', 'aru'],
      },
      {
        annotatedJa: '{家|いえ}に{家族|かぞく}が{居|い}ます。',
        highlightTargets: ['居ます'],
        meaningEs: 'Mi familia está en casa.',
        deckWordIds: ['ie', 'ex_kazoku', 'iru'],
      },
    ],
    deckMatchRegex: '(?:有る|ある|あります|居る|いる|います)',
    quiz: {
      promptBeforeJa: '{公園|こうえん}に{鳥|とり}が',
      promptAfterJa: '。',
      meaningEs: 'Hay un pájaro en el parque.',
      options: ['います', 'あります', 'します', 'いきます'],
      answer: 'います',
      explanationEs: '鳥 (pájaro) es un ser animado, por eso corresponde 居る / います.',
      deckWordIds: ['ex_kouen', 'ex_tori', 'iru'],
    },
  },
  {
    id: 'b_kosoado',
    category: 'copula_base',
    badge: 'こ・そ・あ・ど',
    title: 'こ・そ・あ・ど — Demostrativos',
    summaryEs: 'Sistema de distancia: cerca de mí (こ), cerca de ti (そ), lejos (あ), pregunta (ど).',
    formula: [
      { text: 'こ', highlight: true },
      { text: 'れ/こ · ' },
      { text: 'そ', highlight: true },
      { text: 'れ/こ · ' },
      { text: 'あ', highlight: true },
      { text: 'れ · ' },
      { text: 'ど', highlight: true },
      { text: 'こ/う' },
    ],
    explanationEs:
      'Una sola raíz controla todo: これ/それ/あれ (esto/eso/aquello), ここ/そこ/どこ (aquí/ahí/dónde), どう (cómo).',
    examples: [
      {
        annotatedJa: 'ここは{静|しず}かな{部屋|へや}です。',
        highlightTargets: ['ここ'],
        meaningEs: 'Aquí es una habitación tranquila.',
        deckWordIds: ['koko', 'ex_shizuka', 'heya'],
      },
      {
        annotatedJa: 'あれは{富士山|ふじさん}です。',
        highlightTargets: ['あれ'],
        meaningEs: 'Aquello es el Monte Fuji.',
        deckWordIds: ['are', 'ex_fujisan'],
      },
    ],
    deckMatchRegex: '(?:これ|それ|あれ|ここ|そこ|どこ|こちら)',
  },

  // ============================================================
  // 4. ADJETIVOS (3)
  // ============================================================
  {
    id: 'a_i',
    category: 'adjetivos',
    badge: '〜い',
    title: 'Adjetivos -い',
    summaryEs: 'Modifican directamente al sustantivo y se conjugan solos (ない, かった).',
    formula: [
      { text: 'Adjetivo' },
      { text: 'い', highlight: true },
      { text: ' + sustantivo  /  ' },
      { text: '〜くない・〜かった', highlight: true },
    ],
    explanationEs:
      'Terminan en い (大きい, 小さい, 新しい, 冷たい, 楽しい). Para negar cambia い por くない (難しくない). Para pasado cambia い por かった (楽しかった). 良い usa la raíz よ- (良くない / 良かった).',
    examples: [
      {
        annotatedJa: '{冷|つめ}たい{水|みず}を{飲|の}みます。',
        highlightTargets: ['冷たい'],
        meaningEs: 'Bebo agua fría.',
        deckWordIds: ['ex_tsumetai', 'ex_mizu', 'ex_nomu'],
      },
      {
        annotatedJa: '{昨日|きのう}は{楽|たの}しかったです。',
        highlightTargets: ['楽しかった'],
        meaningEs: 'Ayer fue divertido.',
        deckWordIds: ['ex_kinou', 'ex_tanoshii'],
      },
    ],
    deckMatchRegex: '(?:大きい|小さい|新しい|古い|冷たい|暖かい|楽しい|難しい|おいしい|速い|早い)',
    quiz: {
      promptBeforeJa: 'この{本|ほん}は',
      promptAfterJa: 'です。',
      meaningEs: 'Este libro no es difícil.',
      options: ['難しくない', '難しいな', '難しくだ', '難しいじゃない'],
      answer: '難しくない',
      explanationEs: 'Los adjetivos -い se niegan cambiando la い final por くない.',
      deckWordIds: ['ex_hon', 'ex_muzukashii'],
    },
  },
  {
    id: 'a_na',
    category: 'adjetivos',
    badge: '〜な',
    title: 'Adjetivos -な',
    summaryEs: 'Necesitan な delante de un sustantivo y usan です/だ al final.',
    formula: [
      { text: 'Adjetivo' },
      { text: 'な', highlight: true },
      { text: ' + sustantivo  /  ' },
      { text: 'です・だ', highlight: true },
    ],
    explanationEs:
      'Incluye palabras como 静か, 綺麗, 元気, 好き, 大切 y 丁寧. ¡Ojo! 綺麗 termina en い pero gramaticalmente es adjetivo -な (綺麗な花).',
    examples: [
      {
        annotatedJa: '{綺麗|きれい}な{桜|さくら}の{花|はな}です。',
        highlightTargets: ['な'],
        meaningEs: 'Es una hermosa flor de cerezo.',
        deckWordIds: ['ex_kirei', 'ex_sakura', 'ex_hana'],
      },
      {
        annotatedJa: '{静|しず}かな{公園|こうえん}で{休|やす}みます。',
        highlightTargets: ['な'],
        meaningEs: 'Descanso en un parque tranquilo.',
        deckWordIds: ['ex_shizuka', 'ex_kouen', 'ex_yasumu'],
      },
    ],
    deckMatchRegex: '(?:綺麗な|静かな|好きな|大切な|元気な|丁寧な)',
    quiz: {
      promptBeforeJa: '{大切|たいせつ}',
      promptAfterJa: '{友達|ともだち}です。',
      meaningEs: 'Es un amigo importante.',
      options: ['な', 'の', 'い', 'に'],
      answer: 'な',
      explanationEs: '大切 es adjetivo -な: requiere な antes de un sustantivo.',
      deckWordIds: ['ex_taisetsu', 'ex_tomodachi'],
    },
  },
  {
    id: 'a_degree',
    category: 'adjetivos',
    badge: '程度',
    title: 'Adverbios de grado',
    summaryEs: 'Intensifican o atenúan adjetivos y verbos: とても, 少し, 余り…ない, よく.',
    formula: [
      { text: 'とても / 少し / よく', highlight: true },
      { text: ' /  余り + ' },
      { text: 'negativo', highlight: true },
    ],
    explanationEs:
      'とても ("muy") y 少し ("un poco") se colocan delante de la palabra que modifican. 余り ("no muy / no mucho") pide siempre una terminación negativa.',
    examples: [
      {
        annotatedJa: '{今日|きょう}の{仕事|しごと}はとても{難|むずか}しいです。',
        highlightTargets: ['とても'],
        meaningEs: 'El trabajo de hoy es muy difícil.',
        deckWordIds: ['kyou', 'shigoto', 'ex_totemo', 'ex_muzukashii'],
      },
      {
        annotatedJa: 'このお{茶|ちゃ}は{余|あま}り{苦|にが}くないです。',
        highlightTargets: ['余り', 'ない'],
        meaningEs: 'Este té verde no es muy amargo.',
        deckWordIds: ['ex_ocha', 'amari_not_very', 'ex_nigai'],
      },
    ],
    deckMatchRegex: '(?:とても|少し|余り|あまり|よく)',
  },

  // ============================================================
  // 5. VERBOS Y TIEMPOS (6)
  // ============================================================
  {
    id: 'v_dict_masu',
    category: 'verbos_tiempos',
    badge: '〜ます',
    title: 'Forma diccionario y ます',
    summaryEs: 'Misma acción en presente/futuro: plano (食べる/読む) vs cortés (食べます/読みます).',
    formula: [
      { text: 'Raíz verbal +' },
      { text: 'ます / ません / ました', highlight: true },
    ],
    explanationEs:
      'El japonés no separa presente de futuro: 明日行きます ("mañana voy") y 毎日行きます ("voy cada día") usan la misma forma. La forma diccionario aparece en listas y antes de こと/時/前.',
    examples: [
      {
        annotatedJa: '{明日|あした}{学校|がっこう}へ{行|い}きます。',
        highlightTargets: ['行きます'],
        meaningEs: 'Mañana iré a la escuela.',
        deckWordIds: ['ex_ashita', 'ex_gakkou', 'iku'],
      },
      {
        annotatedJa: '{毎日|まいにち}{日本語|にほんご}の{本|ほん}を{読|よ}みます。',
        highlightTargets: ['読みます'],
        meaningEs: 'Todos los días leo un libro de japonés.',
        deckWordIds: ['ex_mainichi', 'ex_nihongo', 'ex_hon', 'ex_yomu'],
      },
    ],
    deckMatchRegex: '(?:ます|ません|ました)',
  },
  {
    id: 'v_neg_past',
    category: 'verbos_tiempos',
    badge: '〜ない・〜た',
    title: 'Negativo (ない) y Pasado (た)',
    summaryEs: 'Bases del habla informal y de estructuras compuestas.',
    formula: [
      { text: 'Verbo +' },
      { text: 'ない', highlight: true },
      { text: ' (no)  /  ' },
      { text: 'た', highlight: true },
      { text: ' (pasado)' },
    ],
    explanationEs:
      'La forma -ない niega (食べない, 読まない) y la forma -た expresa pasado (食べた, 読んだ). Conocerlas te desbloquea decenas de construcciones más.',
    examples: [
      {
        annotatedJa: '{今日|きょう}はお{菓子|かし}を{食|た}べません。',
        highlightTargets: ['食べません'],
        meaningEs: 'Hoy no como dulces.',
        deckWordIds: ['kyou', 'ex_okashi', 'taberu'],
      },
      {
        annotatedJa: '{昨日|きのう}{写真|しゃしん}を{撮|と}りました。',
        highlightTargets: ['撮りました'],
        meaningEs: 'Ayer tomé fotografías.',
        deckWordIds: ['ex_kinou', 'ex_shashin', 'toru_photo'],
      },
    ],
    deckMatchRegex: '(?:ない|なかった|ました|ません)',
  },
  {
    id: 'v_te_kudasai',
    category: 'verbos_tiempos',
    badge: '〜て',
    title: 'Forma て y 〜てください',
    summaryEs: 'Encadena acciones ("y luego…") y forma peticiones amables ("por favor…").',
    formula: [
      { text: 'Verbo' },
      { text: 'て', highlight: true },
      { text: ' + siguiente acción  /  ' },
      { text: '〜てください', highlight: true },
    ],
    explanationEs:
      'La forma -て es el puente multiusos del japonés: conecta verbos en secuencia (朝起きてご飯を食べる) y con ください expresa una petición cortés.',
    examples: [
      {
        annotatedJa: '{窓|まど}を{開|あ}けてください。',
        highlightTargets: ['開けてください'],
        meaningEs: 'Abre la ventana, por favor.',
        deckWordIds: ['ex_mado', 'ex_akeru'],
      },
      {
        annotatedJa: '{朝|あさ}{起|お}きて、お{茶|ちゃ}を{飲|の}みます。',
        highlightTargets: ['起きて'],
        meaningEs: 'Me despierto por la mañana y bebo té verde.',
        deckWordIds: ['ex_asa', 'ex_okiru', 'ex_ocha', 'ex_nomu'],
      },
    ],
    deckMatchRegex: '(?:てください|てから|って|んで)',
    quiz: {
      promptBeforeJa: '{少|すこ}し',
      promptAfterJa: 'ください。',
      meaningEs: 'Espera un poco, por favor.',
      options: ['待って', '待ち', '待つ', '待た'],
      answer: '待って',
      explanationEs: 'ください se une siempre a la forma -て del verbo (待つ → 待って).',
      deckWordIds: ['sukoshi', 'matsu'],
    },
  },
  {
    id: 'v_teiru',
    category: 'verbos_tiempos',
    badge: '〜ている',
    title: '〜ている — Acción en curso o estado',
    summaryEs: 'Expresa lo que está pasando ahora ("estar haciendo") o un estado resultante.',
    formula: [
      { text: 'Verbo' },
      { text: 'て', highlight: true },
      { text: 'いる / います', highlight: true },
    ],
    explanationEs:
      'Con acciones continuas equivale a "estar + gerundio" (勉強している = estoy estudiando). Con verbos de cambio puntual describe el estado resultante (桜が咲いている = los cerezos están florecidos).',
    examples: [
      {
        annotatedJa: '{今|いま}{日本語|にほんご}を{勉強|べんきょう}しています。',
        highlightTargets: ['しています'],
        meaningEs: 'Ahora estoy estudiando japonés.',
        deckWordIds: ['ima', 'ex_nihongo', 'ex_benkyou', 'suru'],
      },
      {
        annotatedJa: '{庭|にわ}に{桜|さくら}が{咲|さ}いています。',
        highlightTargets: ['咲いています'],
        meaningEs: 'En el jardín los cerezos están florecidos.',
        deckWordIds: ['ex_niwa', 'ex_sakura', 'ex_saku'],
      },
    ],
    deckMatchRegex: '(?:ている|ています|ていた|でいる|でいます)',
    quiz: {
      promptBeforeJa: '{雨|あめ}が',
      promptAfterJa: '。',
      meaningEs: 'Está lloviendo.',
      options: ['降っています', '降るです', '降ったます', '降りて'],
      answer: '降っています',
      explanationEs: 'Forma -て + います indica la acción en progreso en este momento.',
      deckWordIds: ['ex_ame', 'ex_furu', 'iru'],
    },
  },
  {
    id: 'v_tai_hoshii',
    category: 'verbos_tiempos',
    badge: '〜たい・欲しい',
    title: '〜たい y 欲しい — Expresar deseos',
    summaryEs: '〜たい para querer *hacer* una acción; 欲しい para querer *una cosa*.',
    formula: [
      { text: 'Raíz verbal +' },
      { text: 'たい', highlight: true },
      { text: ' /  Sustantivo が ' },
      { text: '欲しい', highlight: true },
    ],
    explanationEs:
      'Tanto 〜たい como 欲しい se conjugan como adjetivos -い (たくない, たかった). Se usan principalmente para hablar de los propios deseos o hacer preguntas directas.',
    examples: [
      {
        annotatedJa: '{京都|きょうと}へ{行|い}きたいです。',
        highlightTargets: ['行きたい'],
        meaningEs: 'Quiero ir a Kioto.',
        deckWordIds: ['ex_kyouto', 'iku'],
      },
      {
        annotatedJa: '{新|あたら}しい{辞書|じしょ}が{欲|ほ}しいです。',
        highlightTargets: ['欲しい'],
        meaningEs: 'Quiero un diccionario nuevo.',
        deckWordIds: ['ex_atarashii', 'ex_jisho', 'hoshii'],
      },
    ],
    deckMatchRegex: '(?:たいです|たい[。！]?$|欲しい|ほしい)',
  },
  {
    id: 'v_dekiru_miru_shimau',
    category: 'verbos_tiempos',
    badge: '〜てみる・〜出来る',
    title: '〜ことが出来る / 〜てみる / 〜てしまう',
    summaryEs: 'Tres auxiliares clave: poder hacer, intentar hacer y terminar/lamentar hacer.',
    formula: [
      { text: '辞書形 + ' },
      { text: 'ことが出来る', highlight: true },
      { text: '  /  て + ' },
      { text: 'みる・しまう', highlight: true },
    ],
    explanationEs:
      '〜ことが出来る expresa habilidad o posibilidad. 〜てみる significa "probar a hacer algo". 〜てしまう indica que la acción se completó del todo (a menudo con matiz de descuido o pesar).',
    examples: [
      {
        annotatedJa: '{私|わたし}は{日本語|にほんご}を{話|はな}すことが{出来|でき}ます。',
        highlightTargets: ['ことが出来ます'],
        meaningEs: 'Puedo hablar japonés.',
        deckWordIds: ['watashi', 'ex_nihongo', 'hanasu', 'dekiru'],
      },
      {
        annotatedJa: '{大切|たいせつ}な{事|こと}を{忘|わす}れてしまいました。',
        highlightTargets: ['てしまいました'],
        meaningEs: 'Se me olvidó por completo algo importante.',
        deckWordIds: ['ex_taisetsu', 'koto', 'ex_wasureru'],
      },
    ],
    deckMatchRegex: '(?:ことが出来|ことができ|てみ|てしま|でしま)',
  },

  // ============================================================
  // 6. CONECTORES Y TIEMPO (4)
  // ============================================================
  {
    id: 'c_kara_node',
    category: 'conectores',
    badge: 'から・ので',
    title: 'から y ので — Causa ("porque")',
    summaryEs: 'Une motivo y consecuencia; ので suena más suave y objetivo que から.',
    formula: [
      { text: 'Motivo' },
      { text: 'から / ので', highlight: true },
      { text: 'consecuencia' },
    ],
    explanationEs:
      'En ambos casos la causa va PRIMERO y el resultado DESPUÉS ("porque llueve, llevo paraguas"). Con sustantivos o adjetivos -な se usa なので / だから.',
    examples: [
      {
        annotatedJa: '{雨|あめ}が{降|ふ}るので、{傘|かさ}を{持|も}ちます。',
        highlightTargets: ['ので'],
        meaningEs: 'Como está lloviendo, llevo paraguas.',
        deckWordIds: ['ex_ame', 'ex_furu', 'ex_kasa', 'motsu'],
      },
      {
        annotatedJa: '{明日|あした}{試験|しけん}がありますから、{勉強|べんきょう}します。',
        highlightTargets: ['から'],
        meaningEs: 'Estudio porque mañana hay examen.',
        deckWordIds: ['ex_ashita', 'ex_shiken', 'aru', 'ex_benkyou'],
      },
    ],
    deckMatchRegex: '(?:ので|から[、,])',
    quiz: {
      promptBeforeJa: '{風|かぜ}が{強|つよ}い',
      promptAfterJa: '、{窓|まど}を{開|あ}けません。',
      meaningEs: 'Como el viento es fuerte, no abro la ventana.',
      options: ['ので', 'のに', 'より', 'まで'],
      answer: 'ので',
      explanationEs: 'ので introduce una razón objetiva de forma suave ("como / dado que").',
      deckWordIds: ['ex_kaze', 'tsuyoi', 'ex_mado', 'ex_akeru'],
    },
  },
  {
    id: 'c_kedo_noni',
    category: 'conectores',
    badge: 'けど・のに',
    title: 'けど y のに — Contraste ("pero / aunque")',
    summaryEs: 'けど conecta ideas opuestas ("pero"); のに expresa sorpresa ("a pesar de que…").',
    formula: [
      { text: 'Oración A' },
      { text: 'けど / のに', highlight: true },
      { text: 'Oración B' },
    ],
    explanationEs:
      'Usa けど (o けれど) para un contraste neutro. Usa のに cuando el resultado te parece inesperado o frustrante.',
    examples: [
      {
        annotatedJa: '{日本語|にほんご}は{難|むずか}しいけど、{楽|たの}しいです。',
        highlightTargets: ['けど'],
        meaningEs: 'El japonés es difícil, pero divertido.',
        deckWordIds: ['ex_nihongo', 'ex_muzukashii', 'ex_tanoshii'],
      },
      {
        annotatedJa: '{薬|くすり}を{飲|の}んだのに、まだ{痛|いた}いです。',
        highlightTargets: ['のに'],
        meaningEs: 'A pesar de haber tomado medicina, todavía me duele.',
        deckWordIds: ['ex_kusuri', 'ex_nomu', 'mada', 'ex_itai'],
      },
    ],
    deckMatchRegex: '(?:けど|けれど|のに)',
  },
  {
    id: 'c_nagara',
    category: 'conectores',
    badge: '〜ながら',
    title: '〜ながら — Dos acciones a la vez',
    summaryEs: 'Equivale a "mientras…" haciendo dos cosas simultáneamente.',
    formula: [
      { text: 'Raíz verbal A +' },
      { text: 'ながら', highlight: true },
      { text: 'acción principal B' },
    ],
    explanationEs:
      'La acción principal va al final de la frase y la secundaria lleva 〜ながら.',
    examples: [
      {
        annotatedJa: '{音楽|おんがく}を{聞|き}きながら{勉強|べんきょう}します。',
        highlightTargets: ['ながら'],
        meaningEs: 'Estudio mientras escucho música.',
        deckWordIds: ['ex_ongaku', 'kiku_listen', 'ex_benkyou'],
      },
      {
        annotatedJa: 'お{茶|ちゃ}を{飲|の}みながら{友達|ともだち}と{話|はな}します。',
        highlightTargets: ['ながら'],
        meaningEs: 'Hablo con mi amigo mientras bebo té.',
        deckWordIds: ['ex_ocha', 'ex_nomu', 'ex_tomodachi', 'hanasu'],
      },
    ],
    deckMatchRegex: 'ながら',
  },
  {
    id: 'c_time_words',
    category: 'conectores',
    badge: '前・後・時',
    title: '前に / 後で / 時 — Secuencia temporal',
    summaryEs: 'Ordena cuándo sucede una acción respecto a otra ("antes de", "después de", "cuando").',
    formula: [
      { text: '辞書形 + ' },
      { text: '前に', highlight: true },
      { text: ' /  た形 + ' },
      { text: '後で', highlight: true },
      { text: ' /  ' },
      { text: '時', highlight: true },
    ],
    explanationEs:
      'Regla fácil: 前に siempre usa forma diccionario (食べる前に = antes de comer). 後で siempre usa forma -た (食べた後で = después de comer). 時 ("cuando") cambia según si la acción ya ocurrió o no.',
    examples: [
      {
        annotatedJa: '{寝|ね}る{前|まえ}に、{本|ほん}を{読|よ}みます。',
        highlightTargets: ['前に'],
        meaningEs: 'Antes de dormir leo un libro.',
        deckWordIds: ['ex_neru', 'mae', 'ex_hon', 'ex_yomu'],
      },
      {
        annotatedJa: '{学校|がっこう}の{後|あと}で、{公園|こうえん}で{遊|あそ}びます。',
        highlightTargets: ['後で'],
        meaningEs: 'Después de la escuela juego en el parque.',
        deckWordIds: ['ex_gakkou', 'ato', 'ex_kouen', 'ex_asobu'],
      },
    ],
    deckMatchRegex: '(?:前に|後で|時[、にには])',
    quiz: {
      promptBeforeJa: 'ご{飯|はん}を',
      promptAfterJa: '、お{茶|ちゃ}を{飲|の}みます。',
      meaningEs: 'Después de comer arroz, bebo té verde.',
      options: ['食べた後で', '食べる前に', '食べ時', '食べながら'],
      answer: '食べた後で',
      explanationEs: '後で ("después de") va siempre con el verbo en forma -た.',
      deckWordIds: ['ex_gohan', 'taberu', 'ato', 'ex_ocha', 'ex_nomu'],
    },
  },

  // ============================================================
  // 7. CONDICIONALES Y EXPRESIONES (4)
  // ============================================================
  {
    id: 'm_conditionals',
    category: 'condicionales_mas',
    badge: 'と・たら・なら',
    title: 'と / たら / なら — Condicionales ("si…")',
    summaryEs: 'Tres formas de expresar condición según si es automática, puntual o contextual.',
    formula: [
      { text: 'A ' },
      { text: 'と / たら / なら', highlight: true },
      { text: ' B' },
    ],
    explanationEs:
      'と marca consecuencias naturales o inevitables (春になると咲く). たら ("cuando / si") es el más versátil y admite peticiones/deseos. なら parte de un tema o suposición que menciona el oyente.',
    examples: [
      {
        annotatedJa: '{春|はる}になると、{桜|さくら}が{咲|さ}きます。',
        highlightTargets: ['と'],
        meaningEs: 'Cuando llega la primavera, florecen los cerezos.',
        deckWordIds: ['ex_haru', 'naru', 'ex_sakura', 'ex_saku'],
      },
      {
        annotatedJa: 'もし{雨|あめ}が{降|ふ}ったら、{家|いえ}で{休|やす}みます。',
        highlightTargets: ['たら'],
        meaningEs: 'Si llueve, descansaré en casa.',
        deckWordIds: ['moshi', 'ex_ame', 'ex_furu', 'ie', 'ex_yasumu'],
      },
    ],
    deckMatchRegex: '(?:なると|ったら|いたら|なら)',
  },
  {
    id: 'm_permission',
    category: 'condicionales_mas',
    badge: 'てもいい・いけない',
    title: '〜てもいい y 〜てはいけない',
    summaryEs: 'Permiso ("puedes…") y prohibición ("no debes…").',
    formula: [
      { text: 'て形 + ' },
      { text: 'もいい / はいけない', highlight: true },
    ],
    explanationEs:
      '〜てもいいです pide o da permiso ("está bien si…"). 〜てはいけない marca una prohibición o regla ("no se debe…").',
    examples: [
      {
        annotatedJa: 'ここで{写真|しゃしん}を{撮|と}ってもいいですか。',
        highlightTargets: ['てもいい'],
        meaningEs: '¿Puedo tomar fotos aquí?',
        deckWordIds: ['koko', 'ex_shashin', 'toru_photo'],
      },
      {
        annotatedJa: '{教室|きょうしつ}で{走|はし}ってはいけません。',
        highlightTargets: ['てはいけません'],
        meaningEs: 'No debes correr en el aula.',
        deckWordIds: ['ex_kyoushitsu', 'ex_hashiru'],
      },
    ],
    deckMatchRegex: '(?:てもいい|てはいけ|ではいけ|いけない)',
  },
  {
    id: 'm_giving',
    category: 'condicionales_mas',
    badge: 'あげる・くれる・貰う',
    title: 'あげる / くれる / 貰う — Dar y recibir',
    summaryEs: 'Dependen de hacia quién fluye el favor o regalo.',
    formula: [
      { text: 'Yo → Otro: ' },
      { text: 'あげる', highlight: true },
      { text: '  ·  Otro → Yo: ' },
      { text: 'くれる', highlight: true },
      { text: '  ·  Yo ← Otro: ' },
      { text: '貰う', highlight: true },
    ],
    explanationEs:
      'あげる cuando das hacia afuera. くれる cuando alguien te da a ti (o a tu familia). 貰う cuando recibes algo de alguien (marcado con に o から).',
    examples: [
      {
        annotatedJa: '{友達|ともだち}に{本|ほん}をあげます。',
        highlightTargets: ['あげます'],
        meaningEs: 'Le doy un libro a mi amigo.',
        deckWordIds: ['ex_tomodachi', 'ex_hon', 'ageru_give'],
      },
      {
        annotatedJa: '{先生|せんせい}から{辞書|じしょ}を{貰|もら}いました。',
        highlightTargets: ['貰いました'],
        meaningEs: 'Recibí un diccionario del profesor.',
        deckWordIds: ['ex_sensei', 'ex_jisho', 'morau'],
      },
    ],
    deckMatchRegex: '(?:あげる|あげます|くれる|くれます|貰う|貰いました|もらう)',
    quiz: {
      promptBeforeJa: '{友達|ともだち}が{私|わたし}にお{菓子|かし}を',
      promptAfterJa: '。',
      meaningEs: 'Mi amigo me dio dulces (a mí).',
      options: ['くれました', 'あげました', '貰いました', '行きました'],
      answer: 'くれました',
      explanationEs: 'Cuando otra persona te da algo a ti (o a tu círculo cercano), el verbo correcto es くれる.',
      deckWordIds: ['ex_tomodachi', 'watashi', 'ex_okashi', 'kureru'],
    },
  },
  {
    id: 'm_purpose_must',
    category: 'condicionales_mas',
    badge: '為に・ないと駄目',
    title: '為に / ように / 〜ないと駄目',
    summaryEs: 'Expresa propósito ("para…") y obligación ("hay que…").',
    formula: [
      { text: '辞書形/Nの + ' },
      { text: '為に', highlight: true },
      { text: '  ·  ない形 + ' },
      { text: 'と駄目', highlight: true },
    ],
    explanationEs:
      '為に se usa para metas conscientes ("para aprender japonés"). ないと駄目 (literal: "si no…, no sirve") es la forma natural y cotidiana de decir "tengo que…".',
    examples: [
      {
        annotatedJa: '{日本|にほん}へ{行|い}く{為|ため}に{日本語|にほんご}を{覚|おぼ}えます。',
        highlightTargets: ['為に'],
        meaningEs: 'Memorizo japonés para ir a Japón.',
        deckWordIds: ['ex_nihon', 'iku', 'tame', 'ex_nihongo', 'ex_oboeru'],
      },
      {
        annotatedJa: '{毎日|まいにち}{勉強|べんきょう}しないと{駄目|だめ}です。',
        highlightTargets: ['ないと駄目'],
        meaningEs: 'Hay que estudiar todos los días.',
        deckWordIds: ['ex_mainichi', 'ex_benkyou', 'dame'],
      },
    ],
    deckMatchRegex: '(?:為に|ために|ように|ないと駄目|ないとだめ)',
  },
];
