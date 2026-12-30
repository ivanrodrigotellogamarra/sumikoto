import type { AiScriptDisplay, PracticeCard } from '../types/app';
import { parseFuriganaTokens } from './japaneseInput';
import { getJaWordSegmenter } from '../shared/japaneseText';

export interface WordGlossEntry {
  surface: string;
  reading: string;
  meaningEs: string;
  hasKanji: boolean;
}

export interface WordGlossDictionary {
  bySurface: Map<string, WordGlossEntry>;
  kanjiByKana?: Map<string, WordGlossEntry | null>;
  maxKeyLen: number;
}

export interface DynamicWordGloss {
  reading?: string;
  meaningEs: string;
}

export interface GlossedTextSegment {
  text: string;
  reading?: string;
  meaningEs?: string;
  hasKanji: boolean;
  isWord: boolean;
  isParticle?: boolean;
  isGrammar?: boolean;
  needsLookup?: boolean;
  isLiveKana?: boolean;
  isLiveDraft?: boolean;
}

/** Cópulas y terminaciones gramaticales frecuentes (ordenadas de mayor a menor longitud). */
const GRAMMAR_GLOSSES: ReadonlyArray<[string, string]> = [
  ['ませんでした', 'Terminación verbal en pasado negativo cortés («no …»)'],
  ['ではありません', 'Negación formal de です («no es / no está»)'],
  ['じゃないです', 'Negación cortés cotidiana de です («no es / no está»)'],
  ['かもしれない', 'Expresa posibilidad («tal vez / puede que»)'],
  ['てしまった', 'Acción completada o lamentada («terminé / se me …»)'],
  ['てしまう', 'Acción total o involuntaria («terminar …ndo / acabar …»)'],
  ['てください', 'Petición cortés («por favor, haz…»)'],
  ['ていました', 'Acción continua o estado en pasado cortés («estaba …ndo»)'],
  ['ています', 'Acción en curso o estado resultante cortés («está …ndo»)'],
  ['てくれる', 'Alguien hace algo por mí/nosotros («hacer el favor de …»)'],
  ['てくれた', 'Alguien hizo algo por mí/nosotros'],
  ['てるんだ', 'Acción en curso con énfasis explicativo («es que está …ndo»)'],
  ['ているんだ', 'Acción en curso con énfasis explicativo («es que está …ndo»)'],
  ['てたんだ', 'Estado o acción continua en pasado con explicación («es que estaba …ndo»)'],
  ['じゃないか', 'Confirmación enfática o sorpresa («¿no es acaso…? / ¡si es…!»)'],
  ['じゃないの', 'Pregunta/afirmación coloquial («¿no es…? / ¡si es…!»)'],
  ['なければ', 'Obligación condicional («si no … / hay que …»)'],
  ['ましょう', 'Invitación o propuesta cortés («hagamos…»)'],
  ['んですよ', 'Explicación o énfasis cercano («es que… / la verdad es que…»)'],
  ['んですね', 'Confirmación empática («con razón / entonces es que…»)'],
  ['んですか', 'Pregunta pidiendo explicación («¿es que…? / ¿por qué…?»)'],
  ['ちゃった', 'Forma coloquial de てしまった («ya se / me … sin querer»)'],
  ['じゃない', 'Negación coloquial de だ («no es / no está»)'],
  ['ではない', 'Negación formal/escrita («no es / no está»)'],
  ['なかった', 'Terminación negativa en pasado informal («no …»)'],
  ['でしょう', 'Probabilidad o confirmación cortés («seguramente / ¿verdad?»)'],
  ['なくちゃ', 'Obligación coloquial («tengo que / hay que …»)'],
  ['てくれ', 'Petición informal/directa («hazme el favor de …»)'],
  ['てみる', 'Intentar o probar hacer algo («probar a …»)'],
  ['てみた', 'Probé / intenté hacer algo'],
  ['ておく', 'Hacer algo de antemano («dejar … hecho»)'],
  ['てくる', 'Acción que viene/empieza hacia acá («ir …ndo / venir a …»)'],
  ['てきた', 'Llegó / empezó a ocurrir («vino …ndo / se ha vuelto …»)'],
  ['ていく', 'Acción que continúa hacia el futuro («seguir …ndo»)'],
  ['ていった', 'Se alejó o fue ocurriendo («fue …ndo»)'],
  ['ました', 'Terminación verbal en pasado cortés'],
  ['ません', 'Terminación verbal en negativo cortés («no …»)'],
  ['でした', 'Pasado cortés de です («era / fue / estuvo»)'],
  ['んです', 'Da contexto o explicación cortés («es que…»)'],
  ['んだよ', 'Explicación o énfasis informal («es que…»)'],
  ['んだね', 'Confirmación informal («ya veo / entonces…»)'],
  ['ている', 'Acción en curso o estado resultante («estar …ndo»)'],
  ['ちゃう', 'Forma coloquial de てしまう («acabar / terminar …»)'],
  ['てない', 'Forma coloquial de ていない («no está …ndo / no ha …»)'],
  ['ないで', 'Indica petición negativa o estado («sin … / no …»)'],
  ['なきゃ', 'Obligación coloquial («tengo que / hay que …»)'],
  ['ように', 'Indica objetivo o comparación («para que / como…»)'],
  ['ために', 'Indica propósito o causa («para / con el fin de / por»)'],
  ['ながら', 'Acciones simultáneas («mientras …»)'],
  ['すぎる', 'Indica exceso («demasiado …»)'],
  ['やすい', 'Fácil de hacer («fácil de …»)'],
  ['にくい', 'Difícil de hacer («difícil de …»)'],
  ['みたい', 'Parecido o suposición coloquial («parece / como…»)'],
  ['らしい', 'Información oída o apariencia («al parecer / típico de»)'],
  ['ほしい', 'Expresa deseo de algo o de una acción («querer …»)'],
  ['だった', 'Pasado informal de だ («era / fue»)'],
  ['だろう', 'Probabilidad o suposición informal («probablemente»)'],
  ['じゃん', 'Confirmación coloquial («¿no? / ¡claro que sí!»)'],
  ['でしょ', 'Forma coloquial de でしょう («¿verdad? / seguro»)'],
  ['てた', 'Forma coloquial de ていた («estaba …ndo»)'],
  ['てる', 'Forma coloquial de ている («está …ndo»)'],
  ['とく', 'Forma coloquial de ておく («dejar … hecho»)'],
  ['んだ', 'Explicación o énfasis informal («es que…»)'],
  ['はず', 'Expectativa lógica («debería / se supone que»)'],
  ['わけ', 'Razón, conclusión o explicación («el motivo es / significa que»)'],
  ['です', 'Cópula cortés («ser / estar» en registro formal)'],
  ['ます', 'Terminación verbal en forma cortés (presente/futuro)'],
  ['だよ', 'Afirmación informal enfática («es …»)'],
  ['だね', 'Acuerdo informal («¿verdad? / sí que es …»)'],
  ['だな', 'Reflexión informal («qué … / así es…»)'],
  ['だろ', 'Probabilidad o pregunta informal («seguro / ¿no?»)'],
  ['のか', 'Pregunta enfática o reflexión («¿acaso…? / ¿será que…?»)'],
  ['のね', 'Confirmación suave/explicativa («ah, es que…»)'],
  ['のよ', 'Explicación enfática suave («es que…»)'],
  ['よな', 'Busca complicidad («¿a que sí? / ¿verdad?»)'],
  ['よね', 'Busca confirmación amable («¿verdad que sí?»)'],
  ['べき', 'Recomendación o deber («debería …»)'],
  ['かも', 'Forma corta de かもしれない («tal vez / quizá»)'],
  ['かな', 'Duda o pregunta al aire («me pregunto si… / ¿será?»)'],
  ['っけ', 'Intento de recordar algo («¿cómo era…? / ¿verdad que…?»)'],
  ['たい', 'Expresa deseo («querer hacer…»)'],
  ['ない', 'Negación informal («no … / no hay»)'],
  ['だ', 'Cópula informal («ser / estar» en tono casual)'],
];

/** Partículas japonesas y su explicación breve de uso (ordenadas de mayor a menor longitud). */
const PARTICLE_GLOSSES: ReadonlyArray<[string, string]> = [
  ['けれども', 'Conecta ideas con contraste suave («pero / aunque»)'],
  ['けれど', 'Conecta ideas con contraste suave («pero / aunque»)'],
  ['ばかり', 'Indica exceso o acción repetida («solo / puro / recién»)'],
  ['くらい', 'Indica aproximación o grado («aproximadamente / tanto como»)'],
  ['ぐらい', 'Indica aproximación o grado («aproximadamente / tanto como»)'],
  ['なんて', 'Matiz de sorpresa o desdén («cosas como / nada menos que»)'],
  ['なんか', 'Ejemplifica o resta importancia («algo como / cosas así»)'],
  ['から', 'Indica origen («desde») o motivo/causa («porque»)'],
  ['まで', 'Indica límite de tiempo o lugar («hasta»)'],
  ['より', 'Indica comparación («más que…»)'],
  ['だけ', 'Indica límite o exclusividad («solo / solamente»)'],
  ['など', 'Indica ejemplos abiertos («etcétera / como…»)'],
  ['しか', 'Exclusividad con negativo («nada más que / solo …»)'],
  ['こそ', 'Énfasis fuerte («precisamente / exactamente»)'],
  ['さえ', 'Incluso / basta con («ni siquiera / hasta»)'],
  ['すら', 'Énfasis extremo («ni siquiera»)'],
  ['ほど', 'Indica grado o medida («tanto como / hasta el punto de»)'],
  ['ずつ', 'Reparto igualitario («de … en … / cada»)'],
  ['とか', 'Enumera ejemplos coloquialmente («como … o …»)'],
  ['たり', 'Enumera acciones representativas («hacer cosas como … y …»)'],
  ['けど', 'Conecta ideas con contraste suave («pero / aunque»)'],
  ['ので', 'Explica una causa o razón de forma suave («porque / ya que»)'],
  ['のに', 'Expresa contraste inesperado («a pesar de que»)'],
  ['なら', 'Introduce una condición según el contexto («si es así / en caso de»)'],
  ['って', 'Cita coloquial o tema informal («que / en cuanto a»)'],
  ['は', 'Marca el tema principal de la oración (se lee «wa»)'],
  ['が', 'Marca el sujeto específico o información nueva'],
  ['を', 'Marca el objeto directo de la acción (se lee «o»)'],
  ['に', 'Indica destino, tiempo puntual, objetivo o lugar de existencia'],
  ['で', 'Indica el lugar de la acción, medio o herramienta'],
  ['と', 'Une sustantivos («y»), compañía («con») o cita («que»)'],
  ['へ', 'Indica dirección hacia un lugar (se lee «e»)'],
  ['も', 'Significa «también» o «tampoco»'],
  ['の', 'Indica posesión o relación entre sustantivos («de»)'],
  ['か', 'Indica pregunta («¿…?») o alternativa («o»)'],
  ['よ', 'Añade énfasis o información nueva con seguridad'],
  ['ね', 'Busca acuerdo o confirmación («¿verdad?»)'],
  ['や', 'Enumera ejemplos de forma abierta («… y …, entre otros»)'],
  ['な', 'Conecta adjetivos -na con sustantivos (o expresa reflexión al final)'],
  ['て', 'Conecta acciones en secuencia («… y …»)'],
  ['ぞ', 'Énfasis fuerte al final de frase (coloquial/anime)'],
  ['ぜ', 'Énfasis cercano/masculino al final de frase (coloquial/anime)'],
  ['さ', 'Énfasis ligero o pausa coloquial'],
  ['わ', 'Énfasis suave al final de la oración'],
];

const KANJI_RE = /[\u4e00-\u9faf々]/;
const HIRAGANA_RE = /[\u3041-\u3096ー]/;
const KATAKANA_RE = /[\u30a1-\u30faー]/;
const SKIP_CHAR_RE = /[\s、。！？!?.,，．・「」『』（）()：:;；…\-—–_~〜"'`]/;

/** Partículas sueltas y terminaciones gramaticales puras que NO deben resaltarse como palabras. */
const EXCLUDED_STANDALONE = new Set<string>([
  'は',
  'が',
  'を',
  'に',
  'で',
  'と',
  'へ',
  'も',
  'の',
  'か',
  'よ',
  'ね',
  'や',
  'て',
  'だ',
  'さ',
  'ぞ',
  'わ',
  'な',
  'です',
  'でした',
  'ですか',
  'でしょう',
  'ます',
  'ました',
  'ません',
  'ませんでした',
  'ましょう',
  'ない',
  'た',
  'から',
  'けど',
  'けれど',
  'けれども',
  'ので',
  'のに',
  'なら',
  'まで',
  'だけ',
  'など',
  'より',
]);

/** Partículas / puntuación / sufijos coloquiales que permiten un límite válido después de una palabra corta en kana. */
const BOUNDARY_NEXT_RE =
  /^(?:$|[はがをにでとへものかよねやださぞわぜしくいうるん]|です|でした|ですか|ます|ました|ません|ましょう|から|けど|ので|のに|なら|まで|だけ|しか|こそ|ばかり|って|てる|てた|てない|じゃ|ない|[\s、。！？!?.,，．・「」『』（）()：:;；…\u4e00-\u9faf\u30a1-\u30fa])/;

type VerbKind = 'ichidan' | 'godan';

interface CommonWordSeed {
  kanji: string;
  kana: string;
  meaningEs: string;
  verb?: VerbKind;
  iAdj?: boolean;
}

const GODAN_CONJUGATIONS: Record<
  string,
  {
    i: string;
    e: string;
    o: string;
    te: string;
    ta: string;
    nai: string;
    chau: string;
    chatta: string;
  }
> = {
  う: { i: 'い', e: 'え', o: 'お', te: 'って', ta: 'った', nai: 'わない', chau: 'っちゃう', chatta: 'っちゃった' },
  く: { i: 'き', e: 'け', o: 'こ', te: 'いて', ta: 'いた', nai: 'かない', chau: 'いちゃう', chatta: 'いちゃった' },
  ぐ: { i: 'ぎ', e: 'げ', o: 'ご', te: 'いで', ta: 'いだ', nai: 'がない', chau: 'いじゃう', chatta: 'いじゃった' },
  す: { i: 'し', e: 'せ', o: 'そ', te: 'して', ta: 'した', nai: 'さない', chau: 'しちゃう', chatta: 'しちゃった' },
  つ: { i: 'ち', e: 'て', o: 'と', te: 'って', ta: 'った', nai: 'たない', chau: 'っちゃう', chatta: 'っちゃった' },
  ぬ: { i: 'に', e: 'ね', o: 'の', te: 'んで', ta: 'んだ', nai: 'なない', chau: 'んじゃう', chatta: 'んじゃった' },
  ぶ: { i: 'び', e: 'べ', o: 'ぼ', te: 'んで', ta: 'んだ', nai: 'ばない', chau: 'んじゃう', chatta: 'んじゃった' },
  む: { i: 'み', e: 'め', o: 'も', te: 'んで', ta: 'んだ', nai: 'まない', chau: 'んじゃう', chatta: 'んじゃった' },
  る: { i: 'り', e: 'れ', o: 'ろ', te: 'って', ta: 'った', nai: 'らない', chau: 'っちゃう', chatta: 'っちゃった' },
};

const COMMON_CONVERSATIONAL_WORDS: readonly CommonWordSeed[] = [
  // Saludos y cortesía
  { kanji: 'はい', kana: 'はい', meaningEs: 'sí' },
  { kanji: 'いいえ', kana: 'いいえ', meaningEs: 'no' },
  { kanji: 'おはよう', kana: 'おはよう', meaningEs: 'buenos días' },
  { kanji: 'おはようございます', kana: 'おはようございます', meaningEs: 'buenos días (formal)' },
  { kanji: 'こんにちは', kana: 'こんにちは', meaningEs: 'hola / buenas tardes' },
  { kanji: 'こんばんは', kana: 'こんばんは', meaningEs: 'buenas noches' },
  { kanji: 'おやすみなさい', kana: 'おやすみなさい', meaningEs: 'buenas noches (al dormir)' },
  { kanji: 'ありがとう', kana: 'ありがとう', meaningEs: 'gracias' },
  { kanji: 'ありがとうございます', kana: 'ありがとうございます', meaningEs: 'muchas gracias' },
  { kanji: 'ありがとうございました', kana: 'ありがとうございました', meaningEs: 'muchas gracias (pasado)' },
  { kanji: 'すみません', kana: 'すみません', meaningEs: 'disculpa / gracias' },
  { kanji: 'ごめんなさい', kana: 'ごめんなさい', meaningEs: 'lo siento' },
  { kanji: 'はじめまして', kana: 'はじめまして', meaningEs: 'mucho gusto' },
  { kanji: 'よろしく', kana: 'よろしく', meaningEs: 'encantado / cuento contigo' },
  { kanji: 'よろしくお願いします', kana: 'よろしくおねがいします', meaningEs: 'mucho gusto / por favor' },
  { kanji: 'よろしくおねがいします', kana: 'よろしくおねがいします', meaningEs: 'mucho gusto / por favor' },
  { kanji: 'さようなら', kana: 'さようなら', meaningEs: 'adiós' },
  { kanji: 'また', kana: 'また', meaningEs: 'otra vez / hasta luego' },
  { kanji: 'またね', kana: 'またね', meaningEs: 'nos vemos' },
  { kanji: 'どうぞ', kana: 'どうぞ', meaningEs: 'adelante / por favor' },
  { kanji: 'どういたしまして', kana: 'どういたしまして', meaningEs: 'de nada' },
  { kanji: 'ください', kana: 'ください', meaningEs: 'por favor' },
  { kanji: '下さい', kana: 'ください', meaningEs: 'por favor' },
  { kanji: 'お元気', kana: 'おげんき', meaningEs: 'bien / con salud' },
  { kanji: '元気', kana: 'げんき', meaningEs: 'bien / con energía' },
  { kanji: '大丈夫', kana: 'だいじょうぶ', meaningEs: 'está bien / sin problema' },
  { kanji: '失礼します', kana: 'しつれいします', meaningEs: 'con permiso' },
  { kanji: 'お疲れ様です', kana: 'おつかれさまです', meaningEs: 'buen trabajo' },

  // Verbos irregulares y auxiliares frecuentes
  { kanji: 'します', kana: 'します', meaningEs: 'hacer' },
  { kanji: 'しました', kana: 'しました', meaningEs: 'hice / hizo' },
  { kanji: 'しません', kana: 'しません', meaningEs: 'no hacer' },
  { kanji: 'しましょう', kana: 'しましょう', meaningEs: 'hagamos' },
  { kanji: 'してください', kana: 'してください', meaningEs: 'por favor haz' },
  { kanji: 'しています', kana: 'しています', meaningEs: 'está haciendo' },
  { kanji: 'している', kana: 'している', meaningEs: 'estar haciendo' },
  { kanji: 'して', kana: 'して', meaningEs: 'haciendo' },
  { kanji: 'した', kana: 'した', meaningEs: 'hizo' },
  { kanji: 'する', kana: 'する', meaningEs: 'hacer' },
  { kanji: 'できる', kana: 'できる', meaningEs: 'poder', verb: 'ichidan' },
  { kanji: '出来る', kana: 'できる', meaningEs: 'poder', verb: 'ichidan' },
  { kanji: 'いく', kana: 'いく', meaningEs: 'ir' },
  { kanji: '行く', kana: 'いく', meaningEs: 'ir' },
  { kanji: 'いきます', kana: 'いきます', meaningEs: 'ir' },
  { kanji: 'いきました', kana: 'いきました', meaningEs: 'fui / fue' },
  { kanji: '行きます', kana: 'いきます', meaningEs: 'ir' },
  { kanji: '行きました', kana: 'いきました', meaningEs: 'fui / fue' },
  { kanji: 'いって', kana: 'いって', meaningEs: 'yendo' },
  { kanji: '行って', kana: 'いって', meaningEs: 'yendo' },
  { kanji: 'くる', kana: 'くる', meaningEs: 'venir' },
  { kanji: '来る', kana: 'くる', meaningEs: 'venir' },
  { kanji: 'きます', kana: 'きます', meaningEs: 'venir' },
  { kanji: '来ます', kana: 'きます', meaningEs: 'venir' },
  { kanji: 'きました', kana: 'きました', meaningEs: 'vine / vino' },
  { kanji: '来ました', kana: 'きました', meaningEs: 'vine / vino' },
  { kanji: 'きて', kana: 'きて', meaningEs: 'viniendo' },
  { kanji: '来て', kana: 'きて', meaningEs: 'viniendo' },
  { kanji: 'ある', kana: 'ある', meaningEs: 'haber / existir', verb: 'godan' },
  { kanji: 'いる', kana: 'いる', meaningEs: 'estar / existir', verb: 'ichidan' },
  { kanji: 'なる', kana: 'なる', meaningEs: 'llegar a ser', verb: 'godan' },

  // Verbos comunes de conversación y estudio
  { kanji: '分かる', kana: 'わかる', meaningEs: 'entender / comprender', verb: 'godan' },
  { kanji: '話す', kana: 'はなす', meaningEs: 'hablar', verb: 'godan' },
  { kanji: 'お話し', kana: 'おはなし', meaningEs: 'hablar / conversación' },
  { kanji: '話', kana: 'はなし', meaningEs: 'historia / charla' },
  { kanji: '言う', kana: 'いう', meaningEs: 'decir', verb: 'godan' },
  { kanji: '聞く', kana: 'きく', meaningEs: 'escuchar / preguntar', verb: 'godan' },
  { kanji: '読む', kana: 'よむ', meaningEs: 'leer', verb: 'godan' },
  { kanji: '書く', kana: 'かく', meaningEs: 'escribir', verb: 'godan' },
  { kanji: '見る', kana: 'みる', meaningEs: 'ver / mirar', verb: 'ichidan' },
  { kanji: '教える', kana: 'おしえる', meaningEs: 'enseñar / decir', verb: 'ichidan' },
  { kanji: '覚える', kana: 'おぼえる', meaningEs: 'memorizar / recordar', verb: 'ichidan' },
  { kanji: '忘れる', kana: 'わすれる', meaningEs: 'olvidar', verb: 'ichidan' },
  { kanji: '学ぶ', kana: 'まなぶ', meaningEs: 'aprender', verb: 'godan' },
  { kanji: '習う', kana: 'ならう', meaningEs: 'aprender / estudiar', verb: 'godan' },
  { kanji: '使う', kana: 'つかう', meaningEs: 'usar', verb: 'godan' },
  { kanji: '作る', kana: 'つくる', meaningEs: 'crear / hacer', verb: 'godan' },
  { kanji: '帰る', kana: 'かえる', meaningEs: 'volver / regresar', verb: 'godan' },
  { kanji: '食べる', kana: 'たべる', meaningEs: 'comer', verb: 'ichidan' },
  { kanji: '飲む', kana: 'のむ', meaningEs: 'beber', verb: 'godan' },
  { kanji: '買う', kana: 'かう', meaningEs: 'comprar', verb: 'godan' },
  { kanji: '待つ', kana: 'まつ', meaningEs: 'esperar', verb: 'godan' },
  { kanji: '思う', kana: 'おもう', meaningEs: 'pensar / creer', verb: 'godan' },
  { kanji: '知る', kana: 'しる', meaningEs: 'saber / conocer', verb: 'godan' },
  { kanji: '始める', kana: 'はじめる', meaningEs: 'empezar / comenzar', verb: 'ichidan' },
  { kanji: '終わる', kana: 'おわる', meaningEs: 'terminar', verb: 'godan' },
  { kanji: '続ける', kana: 'つづける', meaningEs: 'continuar', verb: 'ichidan' },
  { kanji: '試す', kana: 'ためす', meaningEs: 'probar / intentar', verb: 'godan' },
  { kanji: '頑張る', kana: 'がんばる', meaningEs: 'esforzarse', verb: 'godan' },
  { kanji: '頑張ってください', kana: 'がんばってください', meaningEs: '¡ánimo! / ¡sigue así!' },
  { kanji: '楽しむ', kana: 'たのしむ', meaningEs: 'disfrutar', verb: 'godan' },
  { kanji: '答える', kana: 'こたえる', meaningEs: 'responder', verb: 'ichidan' },
  { kanji: '選ぶ', kana: 'えらぶ', meaningEs: 'elegir', verb: 'godan' },
  { kanji: '持つ', kana: 'もつ', meaningEs: 'tener / llevar', verb: 'godan' },
  { kanji: '会う', kana: 'あう', meaningEs: 'encontrarse / ver', verb: 'godan' },
  { kanji: '住む', kana: 'すむ', meaningEs: 'vivir / residir', verb: 'godan' },
  { kanji: '働く', kana: 'はたらく', meaningEs: 'trabajar', verb: 'godan' },
  { kanji: '休む', kana: 'やすむ', meaningEs: 'descansar', verb: 'godan' },
  { kanji: '寝る', kana: 'ねる', meaningEs: 'dormir', verb: 'ichidan' },
  { kanji: '起きる', kana: 'おきる', meaningEs: 'levantarse / despertar', verb: 'ichidan' },
  { kanji: '開ける', kana: 'あける', meaningEs: 'abrir', verb: 'ichidan' },
  { kanji: '閉める', kana: 'しめる', meaningEs: 'cerrar', verb: 'ichidan' },
  { kanji: '出る', kana: 'でる', meaningEs: 'salir', verb: 'ichidan' },
  { kanji: '入る', kana: 'はいる', meaningEs: 'entrar', verb: 'godan' },
  { kanji: '歩く', kana: 'あるく', meaningEs: 'caminar', verb: 'godan' },
  { kanji: '走る', kana: 'はしる', meaningEs: 'correr', verb: 'godan' },
  { kanji: '遊ぶ', kana: 'あそぶ', meaningEs: 'jugar / divertirse', verb: 'godan' },

  // Sustantivos de estudio, personas, idiomas y tiempo
  { kanji: '勉強', kana: 'べんきょう', meaningEs: 'estudio / estudiar' },
  { kanji: '練習', kana: 'れんしゅう', meaningEs: 'práctica / practicar' },
  { kanji: '質問', kana: 'しつもん', meaningEs: 'pregunta' },
  { kanji: '答え', kana: 'こたえ', meaningEs: 'respuesta' },
  { kanji: '意味', kana: 'いみ', meaningEs: 'significado' },
  { kanji: '発音', kana: 'はつおん', meaningEs: 'pronunciación' },
  { kanji: '言葉', kana: 'ことば', meaningEs: 'palabra / idioma' },
  { kanji: '単語', kana: 'たんご', meaningEs: 'vocabulario / palabra' },
  { kanji: '漢字', kana: 'かんじ', meaningEs: 'kanji' },
  { kanji: '文法', kana: 'ぶんぽう', meaningEs: 'gramática' },
  { kanji: '会話', kana: 'かいわ', meaningEs: 'conversación' },
  { kanji: '文章', kana: 'ぶんしょう', meaningEs: 'oración / texto' },
  { kanji: '文', kana: 'ぶん', meaningEs: 'frase / oración' },
  { kanji: '例', kana: 'れい', meaningEs: 'ejemplo' },
  { kanji: '声', kana: 'こえ', meaningEs: 'voz' },
  { kanji: '名前', kana: 'なまえ', meaningEs: 'nombre' },
  { kanji: 'お名前', kana: 'おなまえ', meaningEs: 'nombre (cortés)' },
  { kanji: '先生', kana: 'せんせい', meaningEs: 'profesor / maestro' },
  { kanji: '学生', kana: 'がくせい', meaningEs: 'estudiante' },
  { kanji: '友達', kana: 'ともだち', meaningEs: 'amigo' },
  { kanji: '家族', kana: 'かぞく', meaningEs: 'familia' },
  { kanji: '人', kana: 'ひと', meaningEs: 'persona' },
  { kanji: '日本語', kana: 'にほんご', meaningEs: 'idioma japonés' },
  { kanji: '日本', kana: 'にほん', meaningEs: 'Japón' },
  { kanji: 'スペイン語', kana: 'すぺいんご', meaningEs: 'idioma español' },
  { kanji: '英語', kana: 'えいご', meaningEs: 'idioma inglés' },
  { kanji: '今日', kana: 'きょう', meaningEs: 'hoy' },
  { kanji: '明日', kana: 'あした', meaningEs: 'mañana' },
  { kanji: '昨日', kana: 'きのう', meaningEs: 'ayer' },
  { kanji: '毎日', kana: 'まいにち', meaningEs: 'todos los días' },
  { kanji: '今', kana: 'いま', meaningEs: 'ahora' },
  { kanji: '朝', kana: 'あさ', meaningEs: 'mañana (del día)' },
  { kanji: '昼', kana: 'ひる', meaningEs: 'mediodía / tarde' },
  { kanji: '夜', kana: 'よる', meaningEs: 'noche' },
  { kanji: '時間', kana: 'じかん', meaningEs: 'tiempo / hora' },
  { kanji: '年', kana: 'とし', meaningEs: 'año' },
  { kanji: '月', kana: 'つき', meaningEs: 'mes / luna' },
  { kanji: '水', kana: 'みず', meaningEs: 'agua' },
  { kanji: '本', kana: 'ほん', meaningEs: 'libro' },
  { kanji: '学校', kana: 'がっこう', meaningEs: 'escuela' },
  { kanji: '仕事', kana: 'しごと', meaningEs: 'trabajo' },
  { kanji: '家', kana: 'いえ', meaningEs: 'casa' },
  { kanji: '食事', kana: 'しょくじ', meaningEs: 'comida' },
  { kanji: '天気', kana: 'てんき', meaningEs: 'clima / tiempo' },
  { kanji: '音楽', kana: 'おんがく', meaningEs: 'música' },
  { kanji: '映画', kana: 'えいが', meaningEs: 'película' },
  { kanji: '写真', kana: 'しゃしん', meaningEs: 'foto' },
  { kanji: '旅行', kana: 'りょこう', meaningEs: 'viaje' },
  { kanji: '電車', kana: 'でんしゃ', meaningEs: 'tren' },
  { kanji: '国', kana: 'くに', meaningEs: 'país' },
  { kanji: '場所', kana: 'ばしょ', meaningEs: 'lugar' },
  { kanji: '問題', kana: 'もんだい', meaningEs: 'problema / pregunta' },
  { kanji: '気持', kana: 'きもち', meaningEs: 'sentimiento' },
  { kanji: '気持ち', kana: 'きもち', meaningEs: 'sentimiento / ánimo' },
  { kanji: '心', kana: 'こころ', meaningEs: 'corazón / mente' },

  // Pronombres, demostrativos e interrogativos
  { kanji: '私', kana: 'わたし', meaningEs: 'yo' },
  { kanji: '僕', kana: 'ぼく', meaningEs: 'yo (masc.)' },
  { kanji: 'あなた', kana: 'あなた', meaningEs: 'tú / usted' },
  { kanji: 'みんな', kana: 'みんな', meaningEs: 'todos' },
  { kanji: '皆さん', kana: 'みなさん', meaningEs: 'todos (cortés)' },
  { kanji: 'これ', kana: 'これ', meaningEs: 'esto' },
  { kanji: 'それ', kana: 'それ', meaningEs: 'eso' },
  { kanji: 'あれ', kana: 'あれ', meaningEs: 'aquello' },
  { kanji: 'ここ', kana: 'ここ', meaningEs: 'aquí' },
  { kanji: 'そこ', kana: 'そこ', meaningEs: 'ahí' },
  { kanji: 'あそこ', kana: 'あそこ', meaningEs: 'allí' },
  { kanji: 'どこ', kana: 'どこ', meaningEs: 'dónde' },
  { kanji: 'いつ', kana: 'いつ', meaningEs: 'cuándo' },
  { kanji: 'だれ', kana: 'だれ', meaningEs: 'quién' },
  { kanji: '誰', kana: 'だれ', meaningEs: 'quién' },
  { kanji: '何', kana: 'なに', meaningEs: 'qué' },
  { kanji: 'どう', kana: 'どう', meaningEs: 'cómo / qué tal' },
  { kanji: 'どうして', kana: 'どうして', meaningEs: 'por qué' },
  { kanji: 'なぜ', kana: 'なぜ', meaningEs: 'por qué' },
  { kanji: 'どんな', kana: 'どんな', meaningEs: 'qué tipo de' },
  { kanji: 'どれ', kana: 'どれ', meaningEs: 'cuál' },
  { kanji: 'どの', kana: 'どの', meaningEs: 'qué / cuál' },

  // Adverbios, conectores y expresiones útiles
  { kanji: 'これから', kana: 'これから', meaningEs: 'a partir de ahora' },
  { kanji: '一緒', kana: 'いっしょ', meaningEs: 'juntos' },
  { kanji: 'とても', kana: 'とても', meaningEs: 'muy' },
  { kanji: 'すごく', kana: 'すごく', meaningEs: 'muy / increíblemente' },
  { kanji: 'ちょっと', kana: 'ちょっと', meaningEs: 'un poco' },
  { kanji: '少し', kana: 'すこし', meaningEs: 'un poco' },
  { kanji: 'たくさん', kana: 'たくさん', meaningEs: 'mucho / muchos' },
  { kanji: 'もっと', kana: 'もっと', meaningEs: 'más' },
  { kanji: 'もう', kana: 'もう', meaningEs: 'ya / más' },
  { kanji: 'まだ', kana: 'まだ', meaningEs: 'todavía / aún' },
  { kanji: 'すぐ', kana: 'すぐ', meaningEs: 'enseguida / pronto' },
  { kanji: 'いつも', kana: 'いつも', meaningEs: 'siempre' },
  { kanji: '時々', kana: 'ときどき', meaningEs: 'a veces' },
  { kanji: 'よく', kana: 'よく', meaningEs: 'bien / a menudo' },
  { kanji: '本当', kana: 'ほんとう', meaningEs: 'verdad / real' },
  { kanji: '本当に', kana: 'ほんとうに', meaningEs: 'de verdad / realmente' },
  { kanji: 'ゆっくり', kana: 'ゆっくり', meaningEs: 'despacio' },
  { kanji: 'はっきり', kana: 'はっきり', meaningEs: 'claramente' },
  { kanji: 'まず', kana: 'まず', meaningEs: 'primero' },
  { kanji: '次', kana: 'つぎ', meaningEs: 'siguiente' },
  { kanji: '最後', kana: 'さいご', meaningEs: 'último / final' },
  { kanji: '全部', kana: 'ぜんぶ', meaningEs: 'todo' },
  { kanji: '特別', kana: 'とくべつ', meaningEs: 'especial' },
  { kanji: '例えば', kana: 'たとえば', meaningEs: 'por ejemplo' },
  { kanji: 'もちろん', kana: 'もちろん', meaningEs: 'por supuesto' },
  { kanji: 'たぶん', kana: 'たぶん', meaningEs: 'tal vez / probablemente' },
  { kanji: 'きっと', kana: 'きっと', meaningEs: 'seguramente' },
  { kanji: 'ぜひ', kana: 'ぜひ', meaningEs: 'sin falta / por supuesto' },
  { kanji: '一回', kana: 'いっかい', meaningEs: 'una vez' },
  { kanji: 'もう一度', kana: 'もういちど', meaningEs: 'una vez más' },
  { kanji: 'そう', kana: 'そう', meaningEs: 'así / es verdad' },
  { kanji: 'そして', kana: 'そして', meaningEs: 'y / luego' },
  { kanji: 'でも', kana: 'でも', meaningEs: 'pero' },
  { kanji: 'しかし', kana: 'しかし', meaningEs: 'sin embargo' },
  { kanji: 'だから', kana: 'だから', meaningEs: 'por eso' },
  { kanji: 'この', kana: 'この', meaningEs: 'este / esta' },
  { kanji: 'その', kana: 'その', meaningEs: 'ese / esa' },
  { kanji: 'あの', kana: 'あの', meaningEs: 'aquel / aquella' },
  { kanji: 'こちら', kana: 'こちら', meaningEs: 'por aquí / este lado' },
  { kanji: 'そちら', kana: 'そちら', meaningEs: 'por ahí / ese lado' },
  { kanji: 'あちら', kana: 'あちら', meaningEs: 'por allí / aquel lado' },
  { kanji: 'どちら', kana: 'どちら', meaningEs: 'cuál / dónde (cortés)' },
  { kanji: '素晴らしい', kana: 'すばらしい', meaningEs: 'maravilloso / excelente', iAdj: true },
  { kanji: '素敵', kana: 'すてき', meaningEs: 'genial / encantador' },
  { kanji: '完璧', kana: 'かんぺき', meaningEs: 'perfecto' },
  { kanji: '正確', kana: 'せいかく', meaningEs: 'exacto / preciso' },
  { kanji: '自然', kana: 'しぜん', meaningEs: 'natural' },
  { kanji: '丁寧', kana: 'ていねい', meaningEs: 'cortés / cuidadoso' },
  { kanji: '普通', kana: 'ふつう', meaningEs: 'normal / común' },
  { kanji: '一番', kana: 'いちばん', meaningEs: 'el más / número uno' },
  { kanji: '最初', kana: 'さいしょ', meaningEs: 'principio / primero' },
  { kanji: '前', kana: 'まえ', meaningEs: 'antes / delante' },
  { kanji: '後', kana: 'あと', meaningEs: 'después / detrás' },
  { kanji: '今度', kana: 'こんど', meaningEs: 'esta vez / próxima vez' },
  { kanji: '最近', kana: 'さいきん', meaningEs: 'recientemente' },
  { kanji: '今週', kana: 'こんしゅう', meaningEs: 'esta semana' },
  { kanji: '先週', kana: 'せんしゅう', meaningEs: 'la semana pasada' },
  { kanji: '来週', kana: 'らいしゅう', meaningEs: 'la próxima semana' },
  { kanji: '毎週', kana: 'まいしゅう', meaningEs: 'cada semana' },
  { kanji: '今年', kana: 'ことし', meaningEs: 'este año' },
  { kanji: '去年', kana: 'きょねん', meaningEs: 'el año pasado' },
  { kanji: '来年', kana: 'らいねん', meaningEs: 'el próximo año' },
  { kanji: 'もし', kana: 'もし', meaningEs: 'si (hipotético)' },
  { kanji: 'もうすぐ', kana: 'もうすぐ', meaningEs: 'pronto / en breve' },
  { kanji: 'ずっと', kana: 'ずっと', meaningEs: 'todo el tiempo / mucho más' },
  { kanji: 'だいたい', kana: 'だいたい', meaningEs: 'más o menos' },
  { kanji: 'ほとんど', kana: 'ほとんど', meaningEs: 'casi / la mayoría' },
  { kanji: 'あまり', kana: 'あまり', meaningEs: 'no mucho (con negativo)' },
  { kanji: '全然', kana: 'ぜんぜん', meaningEs: 'para nada' },
  { kanji: '絶対', kana: 'ぜったい', meaningEs: 'absolutamente / seguro' },
  { kanji: '特に', kana: 'とくに', meaningEs: 'especialmente' },
  { kanji: '他', kana: 'ほか', meaningEs: 'otro / demás' },
  { kanji: '同じ', kana: 'おなじ', meaningEs: 'igual / mismo' },
  { kanji: '違う', kana: 'ちがう', meaningEs: 'ser diferente / equivocarse', verb: 'godan' },
  { kanji: '合う', kana: 'あう', meaningEs: 'coincidir / encajar', verb: 'godan' },
  { kanji: '使い方', kana: 'つかいかた', meaningEs: 'cómo usar / modo de uso' },
  { kanji: '読み方', kana: 'よみかた', meaningEs: 'cómo leer / lectura' },
  { kanji: '書き方', kana: 'かきかた', meaningEs: 'cómo escribir' },
  { kanji: '言い方', kana: 'いいかた', meaningEs: 'cómo decir / expresión' },
  { kanji: 'ひらがな', kana: 'ひらがな', meaningEs: 'hiragana' },
  { kanji: 'カタカナ', kana: 'かたかな', meaningEs: 'katakana' },
  { kanji: '挨拶', kana: 'あいさつ', meaningEs: 'saludo' },
  { kanji: '自己紹介', kana: 'じこしょうかい', meaningEs: 'presentación personal' },
  { kanji: '趣味', kana: 'しゅみ', meaningEs: 'pasatiempo / hobby' },
  { kanji: '食べ物', kana: 'たべもの', meaningEs: 'comida' },
  { kanji: '飲み物', kana: 'のみもの', meaningEs: 'bebida' },
  { kanji: '動物', kana: 'どうぶつ', meaningEs: 'animal' },
  { kanji: '季節', kana: 'きせつ', meaningEs: 'estación del año' },
  { kanji: '春', kana: 'はる', meaningEs: 'primavera' },
  { kanji: '夏', kana: 'なつ', meaningEs: 'verano' },
  { kanji: '秋', kana: 'あき', meaningEs: 'otoño' },
  { kanji: '冬', kana: 'ふゆ', meaningEs: 'invierno' },
  { kanji: '理由', kana: 'りゆう', meaningEs: 'razón / motivo' },
  { kanji: '方法', kana: 'ほうほう', meaningEs: 'método / manera' },
  { kanji: '目標', kana: 'もくひょう', meaningEs: 'meta / objetivo' },
  { kanji: '経験', kana: 'けいけん', meaningEs: 'experiencia' },
  { kanji: '文化', kana: 'ぶんか', meaningEs: 'cultura' },
  { kanji: '歴史', kana: 'れきし', meaningEs: 'historia' },
  { kanji: '料理', kana: 'りょうり', meaningEs: 'cocina / plato' },
  { kanji: '運動', kana: 'うんどう', meaningEs: 'ejercicio / deporte' },
  { kanji: '準備', kana: 'じゅんび', meaningEs: 'preparación' },
  { kanji: '説明', kana: 'せつめい', meaningEs: 'explicación' },
  { kanji: '確認', kana: 'かくにん', meaningEs: 'confirmación' },
  { kanji: '復習', kana: 'ふくしゅう', meaningEs: 'repaso' },
  { kanji: '表現', kana: 'ひょうげん', meaningEs: 'expresión' },
  { kanji: '例文', kana: 'れいぶん', meaningEs: 'frase de ejemplo' },
  { kanji: '話題', kana: 'わだい', meaningEs: 'tema de conversación' },
  { kanji: '興味', kana: 'きょうみ', meaningEs: 'interés' },
  { kanji: '得意', kana: 'とくい', meaningEs: 'bueno en / punto fuerte' },
  { kanji: '苦手', kana: 'にがて', meaningEs: 'no se le da bien' },
  { kanji: '安心', kana: 'あんしん', meaningEs: 'alivio / tranquilidad' },
  { kanji: '心配', kana: 'しんぱい', meaningEs: 'preocupación' },
  { kanji: '注意', kana: 'ちゅうい', meaningEs: 'atención / cuidado' },
  { kanji: '応援', kana: 'おうえん', meaningEs: 'apoyo / ánimo' },
  { kanji: 'お願い', kana: 'おねがい', meaningEs: 'petición / favor' },
  { kanji: 'お願いします', kana: 'おねがいします', meaningEs: 'por favor' },
  { kanji: 'お水', kana: 'おみず', meaningEs: 'agua (cortés)' },
  { kanji: 'お茶', kana: 'おちゃ', meaningEs: 'té' },
  { kanji: 'お金', kana: 'おかね', meaningEs: 'dinero' },
  { kanji: 'お仕事', kana: 'おしごと', meaningEs: 'trabajo (cortés)' },
  { kanji: 'お天気', kana: 'おてんき', meaningEs: 'clima / tiempo (cortés)' },
  { kanji: 'お疲れ様', kana: 'おつかれさま', meaningEs: 'buen trabajo / gracias por tu esfuerzo' },
  { kanji: 'できません', kana: 'できません', meaningEs: 'no poder' },
  { kanji: 'できない', kana: 'できない', meaningEs: 'no poder (informal)' },
  { kanji: 'できます', kana: 'できます', meaningEs: 'poder' },
  { kanji: 'できました', kana: 'できました', meaningEs: 'pude / pudo / salió bien' },
  { kanji: 'しませんでした', kana: 'しませんでした', meaningEs: 'no hice / no hizo' },
  { kanji: 'しない', kana: 'しない', meaningEs: 'no hacer (informal)' },
  { kanji: 'しなかった', kana: 'しなかった', meaningEs: 'no hice / no hizo (informal)' },

  // Adjetivos comunes
  { kanji: '好き', kana: 'すき', meaningEs: 'gustar / favorito' },
  { kanji: '大好き', kana: 'だいすき', meaningEs: 'encantar' },
  { kanji: '嫌い', kana: 'きらい', meaningEs: 'no gustar / odiar' },
  { kanji: '上手', kana: 'じょうず', meaningEs: 'hábil / se le da bien' },
  { kanji: '下手', kana: 'へた', meaningEs: 'torpe / poco hábil' },
  { kanji: '簡単', kana: 'かんたん', meaningEs: 'fácil / sencillo' },
  { kanji: '大切', kana: 'たいせつ', meaningEs: 'importante / valioso' },
  { kanji: '必要', kana: 'ひつよう', meaningEs: 'necesario' },
  { kanji: '便利', kana: 'べんり', meaningEs: 'práctico / útil' },
  { kanji: 'きれい', kana: 'きれい', meaningEs: 'bonito / limpio' },
  { kanji: '綺麗', kana: 'きれい', meaningEs: 'bonito / limpio' },
  { kanji: '静か', kana: 'しずか', meaningEs: 'tranquilo / silencioso' },
  { kanji: '有名', kana: 'ゆうめい', meaningEs: 'famoso' },
  { kanji: '難しい', kana: 'むずかしい', meaningEs: 'difícil', iAdj: true },
  { kanji: '優しい', kana: 'やさしい', meaningEs: 'amable / sencillo', iAdj: true },
  { kanji: '面白い', kana: 'おもしろい', meaningEs: 'interesante / divertido', iAdj: true },
  { kanji: '楽しい', kana: 'たのしい', meaningEs: 'divertido / alegre', iAdj: true },
  { kanji: '嬉しい', kana: 'うれしい', meaningEs: 'contento / feliz', iAdj: true },
  { kanji: '新しい', kana: 'あたらしい', meaningEs: 'nuevo', iAdj: true },
  { kanji: '古い', kana: 'ふるい', meaningEs: 'viejo / antiguo', iAdj: true },
  { kanji: '大きい', kana: 'おおきい', meaningEs: 'grande', iAdj: true },
  { kanji: '小さい', kana: 'ちいさい', meaningEs: 'pequeño', iAdj: true },
  { kanji: '多い', kana: 'おおい', meaningEs: 'mucho / numeroso', iAdj: true },
  { kanji: '少ない', kana: 'すくない', meaningEs: 'poco / escaso', iAdj: true },
  { kanji: '良い', kana: 'いい', meaningEs: 'bueno / bien' },
  { kanji: 'いい', kana: 'いい', meaningEs: 'bueno / bien' },
  { kanji: '悪い', kana: 'わるい', meaningEs: 'malo', iAdj: true },
  { kanji: '早い', kana: 'はやい', meaningEs: 'temprano / rápido', iAdj: true },
  { kanji: '速い', kana: 'はやい', meaningEs: 'rápido', iAdj: true },
  { kanji: '遅い', kana: 'おそい', meaningEs: 'tarde / lento', iAdj: true },
  { kanji: '高い', kana: 'たかい', meaningEs: 'alto / caro', iAdj: true },
  { kanji: '安い', kana: 'やすい', meaningEs: 'barato', iAdj: true },
  { kanji: '長い', kana: 'ながい', meaningEs: 'largo', iAdj: true },
  { kanji: '短い', kana: 'みじかい', meaningEs: 'corto', iAdj: true },
  { kanji: '美味しい', kana: 'おいしい', meaningEs: 'delicioso', iAdj: true },
  { kanji: 'おいしい', kana: 'おいしい', meaningEs: 'delicioso', iAdj: true },
  { kanji: '暑い', kana: 'あつい', meaningEs: 'caluroso', iAdj: true },
  { kanji: '寒い', kana: 'さむい', meaningEs: 'frío', iAdj: true },
  { kanji: '近い', kana: 'ちかい', meaningEs: 'cerca', iAdj: true },
  { kanji: '遠い', kana: 'とおい', meaningEs: 'lejos', iAdj: true },
  { kanji: '忙しい', kana: 'いそがしい', meaningEs: 'ocupado', iAdj: true },
  { kanji: 'すごい', kana: 'すごい', meaningEs: 'increíble / genial', iAdj: true },

  // Vocabulario coloquial frecuente en videos, YouTube y anime
  { kanji: '動画', kana: 'どうが', meaningEs: 'video' },
  { kanji: '画面', kana: 'がめん', meaningEs: 'pantalla' },
  { kanji: '音声', kana: 'おんせい', meaningEs: 'audio / voz' },
  { kanji: '字幕', kana: 'じまく', meaningEs: 'subtítulos' },
  { kanji: '本当', kana: 'ほんとう', meaningEs: 'verdad / de verdad' },
  { kanji: '絶対', kana: 'ぜったい', meaningEs: 'absolutamente / seguro' },
  { kanji: '最初', kana: 'さいしょ', meaningEs: 'al principio / primero' },
  { kanji: '最後', kana: 'さいご', meaningEs: 'final / último' },
  { kanji: '意味', kana: 'いみ', meaningEs: 'significado' },
  { kanji: '理由', kana: 'りゆう', meaningEs: 'razón / motivo' },
  { kanji: '気持ち', kana: 'きもち', meaningEs: 'sentimiento / sensación' },
  { kanji: '世界', kana: 'せかい', meaningEs: 'mundo' },
  { kanji: '場所', kana: 'ばしょ', meaningEs: 'lugar' },
  { kanji: '方法', kana: 'ほうほう', meaningEs: 'método / manera' },
  { kanji: '問題', kana: 'もんだい', meaningEs: 'problema / pregunta' },
  { kanji: '答え', kana: 'こたえ', meaningEs: 'respuesta' },
  { kanji: '質問', kana: 'しつもん', meaningEs: 'pregunta' },
  { kanji: '説明', kana: 'せつめい', meaningEs: 'explicación' },
  { kanji: '紹介', kana: 'しょうかい', meaningEs: 'presentación / recomendación' },
  { kanji: '確認', kana: 'かくにん', meaningEs: 'confirmación / revisión' },
  { kanji: '注意', kana: 'ちゅうい', meaningEs: 'cuidado / atención' },
  { kanji: '普通', kana: 'ふつう', meaningEs: 'normal / común' },
  { kanji: '特別', kana: 'とくべつ', meaningEs: 'especial' },
  { kanji: '悲しい', kana: 'かなしい', meaningEs: 'triste', iAdj: true },
  { kanji: '怖い', kana: 'こわい', meaningEs: 'miedoso / da miedo', iAdj: true },
  { kanji: 'やばい', kana: 'やばい', meaningEs: 'brutal / increíble / qué lío', iAdj: true },
  { kanji: 'やっぱり', kana: 'やっぱり', meaningEs: 'como esperaba / después de todo' },
  { kanji: 'なるほど', kana: 'なるほど', meaningEs: 'ya veo / tiene sentido' },
  { kanji: 'たぶん', kana: 'たぶん', meaningEs: 'quizás / probablemente' },
  { kanji: 'みんな', kana: 'みんな', meaningEs: 'todos' },
  { kanji: '自分', kana: 'じぶん', meaningEs: 'uno mismo / yo' },
  { kanji: '相手', kana: 'あいて', meaningEs: 'la otra persona / interlocutor' },

  // Formas coloquiales de する, 来る, 行く
  { kanji: 'してる', kana: 'してる', meaningEs: 'está haciendo' },
  { kanji: 'してた', kana: 'してた', meaningEs: 'estaba haciendo' },
  { kanji: 'してない', kana: 'してない', meaningEs: 'no está haciendo / no hizo' },
  { kanji: 'しちゃう', kana: 'しちゃう', meaningEs: 'terminar haciendo' },
  { kanji: 'しちゃった', kana: 'しちゃった', meaningEs: 'terminó haciendo (sin querer)' },
  { kanji: 'しよう', kana: 'しよう', meaningEs: 'hagamos / voy a hacer' },
  { kanji: '来てる', kana: 'きてる', meaningEs: 'está viniendo / ha llegado' },
  { kanji: '来ない', kana: 'こない', meaningEs: 'no viene / no vendrá' },
  { kanji: '来なかった', kana: 'こなかった', meaningEs: 'no vino' },
  { kanji: '行ってる', kana: 'いってる', meaningEs: 'está yendo / ha ido' },
  { kanji: '行かない', kana: 'いかない', meaningEs: 'no va / no irá' },
  { kanji: '行った', kana: 'いった', meaningEs: 'fue / fui' },
  { kanji: '行ってた', kana: 'いってた', meaningEs: 'estaba yendo / solía ir' },

  // Verbos y contadores de alta frecuencia en anime/videos/conversación
  { kanji: '繰り返す', kana: 'くりかえす', meaningEs: 'repetir', verb: 'godan' },
  { kanji: '何回目', kana: 'なんかいめ', meaningEs: '¿qué vez número…? / cuántas veces' },
  { kanji: '回目', kana: 'かいめ', meaningEs: 'vez número…' },
  { kanji: '何回', kana: 'なんかい', meaningEs: 'cuántas veces' },
  { kanji: '何度', kana: 'なんど', meaningEs: 'cuántas veces' },
  { kanji: '何度目', kana: 'なんどめ', meaningEs: '¿qué vez número…?' },
  { kanji: '止める', kana: 'とめる', meaningEs: 'detener / parar', verb: 'ichidan' },
  { kanji: '止まる', kana: 'とまる', meaningEs: 'detenerse / pararse', verb: 'godan' },
  { kanji: '助ける', kana: 'たすける', meaningEs: 'ayudar / salvar', verb: 'ichidan' },
  { kanji: '守る', kana: 'まもる', meaningEs: 'proteger / defender', verb: 'godan' },
  { kanji: '信じる', kana: 'しんじる', meaningEs: 'creer / confiar', verb: 'ichidan' },
  { kanji: '戦う', kana: 'たたかう', meaningEs: 'luchar / pelear', verb: 'godan' },
  { kanji: '死ぬ', kana: 'しぬ', meaningEs: 'morir', verb: 'godan' },
  { kanji: '生きる', kana: 'いきる', meaningEs: 'vivir', verb: 'ichidan' },
  { kanji: '殺す', kana: 'ころす', meaningEs: 'matar', verb: 'godan' },
  { kanji: '逃げる', kana: 'にげる', meaningEs: 'huir / escapar', verb: 'ichidan' },
  { kanji: '勝つ', kana: 'かつ', meaningEs: 'ganar', verb: 'godan' },
  { kanji: '負ける', kana: 'まける', meaningEs: 'perder', verb: 'ichidan' },
  { kanji: '変わる', kana: 'かわる', meaningEs: 'cambiar (intransitivo)', verb: 'godan' },
  { kanji: '変える', kana: 'かえる', meaningEs: 'cambiar (algo)', verb: 'ichidan' },
  { kanji: '見つける', kana: 'みつける', meaningEs: 'encontrar', verb: 'ichidan' },
  { kanji: '見つかる', kana: 'みつかる', meaningEs: 'encontrarse / aparecer', verb: 'godan' },
  { kanji: '探す', kana: 'さがす', meaningEs: 'buscar', verb: 'godan' },
  { kanji: '決める', kana: 'きめる', meaningEs: 'decidir', verb: 'ichidan' },
  { kanji: '決まる', kana: 'きまる', meaningEs: 'decidirse / quedar fijado', verb: 'godan' },
  { kanji: '動く', kana: 'うごく', meaningEs: 'moverse', verb: 'godan' },
  { kanji: '落ちる', kana: 'おちる', meaningEs: 'caer / desplomarse', verb: 'ichidan' },
  { kanji: '消える', kana: 'きえる', meaningEs: 'desaparecer / apagarse', verb: 'ichidan' },
  { kanji: '消す', kana: 'けす', meaningEs: 'borrar / apagar', verb: 'godan' },
  { kanji: '残る', kana: 'のこる', meaningEs: 'quedar / permanecer', verb: 'godan' },
  { kanji: '戻る', kana: 'もどる', meaningEs: 'volver / regresar', verb: 'godan' },
  { kanji: '進む', kana: 'すすむ', meaningEs: 'avanzar / progresar', verb: 'godan' },
  { kanji: '呼ぶ', kana: 'よぶ', meaningEs: 'llamar', verb: 'godan' },
  { kanji: '叫ぶ', kana: 'さけぶ', meaningEs: 'gritar', verb: 'godan' },
  { kanji: '笑う', kana: 'わらう', meaningEs: 'reír / sonreír', verb: 'godan' },
  { kanji: '泣く', kana: 'なく', meaningEs: 'llorar', verb: 'godan' },
  { kanji: '怒る', kana: 'おこる', meaningEs: 'enojarse', verb: 'godan' },
  { kanji: '驚く', kana: 'おどろく', meaningEs: 'sorprenderse', verb: 'godan' },
  { kanji: '困る', kana: 'こまる', meaningEs: 'estar en apuros / preocuparse', verb: 'godan' },
  { kanji: '迷う', kana: 'まよう', meaningEs: 'perderse / dudar', verb: 'godan' },
  { kanji: '許す', kana: 'ゆるす', meaningEs: 'perdonar / permitir', verb: 'godan' },
  { kanji: '謝る', kana: 'あやまる', meaningEs: 'disculparse', verb: 'godan' },
  { kanji: '頼む', kana: 'たのむ', meaningEs: 'pedir / suplicar', verb: 'godan' },
  { kanji: '祈る', kana: 'いのる', meaningEs: 'rezar / desear', verb: 'godan' },
  { kanji: '願う', kana: 'ねがう', meaningEs: 'desear / anhelar', verb: 'godan' },
  { kanji: '諦める', kana: 'あきらめる', meaningEs: 'rendirse / darse por vencido', verb: 'ichidan' },
  { kanji: '気付く', kana: 'きづく', meaningEs: 'darse cuenta / notar', verb: 'godan' },
  { kanji: '気づく', kana: 'きづく', meaningEs: 'darse cuenta / notar', verb: 'godan' },
  { kanji: '思い出す', kana: 'おもいだす', meaningEs: 'recordar / evocar', verb: 'godan' },
  { kanji: '考える', kana: 'かんがえる', meaningEs: 'pensar / reflexionar', verb: 'ichidan' },
  { kanji: '調べる', kana: 'しらべる', meaningEs: 'investigar / buscar', verb: 'ichidan' },
  { kanji: '確かめる', kana: 'たしかめる', meaningEs: 'comprobar / verificar', verb: 'ichidan' },
  { kanji: '伝える', kana: 'つたえる', meaningEs: 'transmitir / comunicar', verb: 'ichidan' },
  { kanji: '倒す', kana: 'たおす', meaningEs: 'derrotar / derribar', verb: 'godan' },
  { kanji: '倒れる', kana: 'たおれる', meaningEs: 'caerse / desplomarse', verb: 'ichidan' },
  { kanji: '壊す', kana: 'こわす', meaningEs: 'romper / destruir', verb: 'godan' },
  { kanji: '壊れる', kana: 'こわれる', meaningEs: 'romperse / estropearse', verb: 'ichidan' },
  { kanji: '直す', kana: 'なおす', meaningEs: 'arreglar / corregir', verb: 'godan' },
  { kanji: '治す', kana: 'なおす', meaningEs: 'curar / sanar', verb: 'godan' },
  { kanji: '増える', kana: 'ふえる', meaningEs: 'aumentar / crecer', verb: 'ichidan' },
  { kanji: '減る', kana: 'へる', meaningEs: 'disminuir / bajar', verb: 'godan' },
  { kanji: '集める', kana: 'あつめる', meaningEs: 'reunir / coleccionar', verb: 'ichidan' },
  { kanji: '集まる', kana: 'あつまる', meaningEs: 'reunirse / juntarse', verb: 'godan' },
  { kanji: '分ける', kana: 'わける', meaningEs: 'dividir / repartir', verb: 'ichidan' },
  { kanji: '比べる', kana: 'くらべる', meaningEs: 'comparar', verb: 'ichidan' },
  { kanji: '間に合う', kana: 'まにあう', meaningEs: 'llegar a tiempo', verb: 'godan' },
  { kanji: '足りる', kana: 'たりる', meaningEs: 'ser suficiente / bastar', verb: 'ichidan' },
  { kanji: '慣れる', kana: 'なれる', meaningEs: 'acostumbrarse', verb: 'ichidan' },
  { kanji: '触る', kana: 'さわる', meaningEs: 'tocar', verb: 'godan' },
  { kanji: '押す', kana: 'おす', meaningEs: 'empujar / pulsar', verb: 'godan' },
  { kanji: '引く', kana: 'ひく', meaningEs: 'tirar / jalar', verb: 'godan' },
  { kanji: '取る', kana: 'とる', meaningEs: 'tomar / coger', verb: 'godan' },
  { kanji: '置く', kana: 'おく', meaningEs: 'poner / dejar', verb: 'godan' },
  { kanji: '立つ', kana: 'たつ', meaningEs: 'ponerse de pie / levantarse', verb: 'godan' },
  { kanji: '座る', kana: 'すわる', meaningEs: 'sentarse', verb: 'godan' },
  { kanji: '飛ぶ', kana: 'とぶ', meaningEs: 'volar / saltar', verb: 'godan' },
  { kanji: '泳ぐ', kana: 'およぐ', meaningEs: 'nadar', verb: 'godan' },
  { kanji: '登る', kana: 'のぼる', meaningEs: 'subir / escalar', verb: 'godan' },
  { kanji: '降りる', kana: 'おりる', meaningEs: 'bajar / descender', verb: 'ichidan' },
  { kanji: '乗る', kana: 'のる', meaningEs: 'subir / montar', verb: 'godan' },
  { kanji: '通る', kana: 'とおる', meaningEs: 'pasar / atravesar', verb: 'godan' },
  { kanji: '渡る', kana: 'わたる', meaningEs: 'cruzar', verb: 'godan' },
  { kanji: '着く', kana: 'つく', meaningEs: 'llegar', verb: 'godan' },
  { kanji: '着る', kana: 'きる', meaningEs: 'vestir / ponerse', verb: 'ichidan' },

  // Sustantivos de ficción, fantasía, vida diaria y anime
  { kanji: '魔法', kana: 'まほう', meaningEs: 'magia' },
  { kanji: '魔力', kana: 'まりょく', meaningEs: 'poder mágico / maná' },
  { kanji: '力', kana: 'ちから', meaningEs: 'fuerza / poder' },
  { kanji: '能力', kana: 'のうりょく', meaningEs: 'habilidad / poder' },
  { kanji: '技', kana: 'わざ', meaningEs: 'técnica / movimiento' },
  { kanji: '剣', kana: 'けん', meaningEs: 'espada' },
  { kanji: '武器', kana: 'ぶき', meaningEs: 'arma' },
  { kanji: '光', kana: 'ひかり', meaningEs: 'luz' },
  { kanji: '闇', kana: 'やみ', meaningEs: 'oscuridad / tinieblas' },
  { kanji: '火', kana: 'ひ', meaningEs: 'fuego' },
  { kanji: '炎', kana: 'ほのお', meaningEs: 'llama / fuego intenso' },
  { kanji: '風', kana: 'かぜ', meaningEs: 'viento' },
  { kanji: '雷', kana: 'かみなり', meaningEs: 'trueno / rayo' },
  { kanji: '雪', kana: 'ゆき', meaningEs: 'nieve' },
  { kanji: '雨', kana: 'あめ', meaningEs: 'lluvia' },
  { kanji: '空', kana: 'そら', meaningEs: 'cielo' },
  { kanji: '海', kana: 'うみ', meaningEs: 'mar / océano' },
  { kanji: '山', kana: 'やま', meaningEs: 'montaña' },
  { kanji: '森', kana: 'もり', meaningEs: 'bosque' },
  { kanji: '星', kana: 'ほし', meaningEs: 'estrella' },
  { kanji: '太陽', kana: 'たいよう', meaningEs: 'sol' },
  { kanji: '花', kana: 'はな', meaningEs: 'flor' },
  { kanji: '桜', kana: 'さくら', meaningEs: 'flor de cerezo / sakura' },
  { kanji: '血', kana: 'ち', meaningEs: 'sangre' },
  { kanji: '涙', kana: 'なみだ', meaningEs: 'lágrima' },
  { kanji: '笑顔', kana: 'えがお', meaningEs: 'sonrisa' },
  { kanji: '音', kana: 'おと', meaningEs: 'sonido' },
  { kanji: '影', kana: 'かげ', meaningEs: 'sombra' },
  { kanji: '夢', kana: 'ゆめ', meaningEs: 'sueño' },
  { kanji: '仲間', kana: 'なかま', meaningEs: 'compañero / camarada' },
  { kanji: '味方', kana: 'みかた', meaningEs: 'aliado / de tu lado' },
  { kanji: '敵', kana: 'てき', meaningEs: 'enemigo' },
  { kanji: '親', kana: 'おや', meaningEs: 'padre / madre' },
  { kanji: '父', kana: 'ちち', meaningEs: 'padre' },
  { kanji: '母', kana: 'はは', meaningEs: 'madre' },
  { kanji: '兄', kana: 'あに', meaningEs: 'hermano mayor' },
  { kanji: '姉', kana: 'あね', meaningEs: 'hermana mayor' },
  { kanji: '弟', kana: 'おとうと', meaningEs: 'hermano menor' },
  { kanji: '妹', kana: 'いもうと', meaningEs: 'hermana menor' },
  { kanji: '子供', kana: 'こども', meaningEs: 'niño / hijo' },
  { kanji: '大人', kana: 'おとな', meaningEs: 'adulto' },
  { kanji: '男', kana: 'おとこ', meaningEs: 'hombre' },
  { kanji: '女', kana: 'おんな', meaningEs: 'mujer' },
  { kanji: '少年', kana: 'しょうねん', meaningEs: 'chico / joven' },
  { kanji: '少女', kana: 'しょうじょ', meaningEs: 'chica / jovencita' },
  { kanji: '王', kana: 'おう', meaningEs: 'rey' },
  { kanji: '姫', kana: 'ひめ', meaningEs: 'princesa' },
  { kanji: '神', kana: 'かみ', meaningEs: 'dios / deidad' },
  { kanji: '悪魔', kana: 'あくま', meaningEs: 'demonio' },
  { kanji: '人間', kana: 'にんげん', meaningEs: 'ser humano' },
  { kanji: '怪物', kana: 'かいぶつ', meaningEs: 'monstruo' },
  { kanji: '学園', kana: 'がくえん', meaningEs: 'academia / colegio' },
  { kanji: '教室', kana: 'きょうしつ', meaningEs: 'aula / salón de clases' },
  { kanji: '試合', kana: 'しあい', meaningEs: 'partido / combate' },
  { kanji: '勝負', kana: 'しょうぶ', meaningEs: 'duelo / resultado' },
  { kanji: '計画', kana: 'けいかく', meaningEs: 'plan' },
  { kanji: '作戦', kana: 'さくせん', meaningEs: 'estrategia / operación' },
  { kanji: '目的', kana: 'もくてき', meaningEs: 'objetivo / propósito' },
  { kanji: '結果', kana: 'けっか', meaningEs: 'resultado' },
  { kanji: '原因', kana: 'げんいん', meaningEs: 'causa / origen' },
  { kanji: '関係', kana: 'かんけい', meaningEs: 'relación' },
  { kanji: '状況', kana: 'じょうきょう', meaningEs: 'situación / circunstancia' },
  { kanji: '状態', kana: 'じょうたい', meaningEs: 'estado / condición' },
  { kanji: '情報', kana: 'じょうほう', meaningEs: 'información' },
  { kanji: '証拠', kana: 'しょうこ', meaningEs: 'prueba / evidencia' },
  { kanji: '事件', kana: 'じけん', meaningEs: 'incidente / caso' },
  { kanji: '戦争', kana: 'せんそう', meaningEs: 'guerra' },
  { kanji: '戦い', kana: 'たたかい', meaningEs: 'batalla / lucha' },
  { kanji: '攻撃', kana: 'こうげき', meaningEs: 'ataque' },
  { kanji: '防御', kana: 'ぼうぎょ', meaningEs: 'defensa' },
  { kanji: '回復', kana: 'かいふく', meaningEs: 'recuperación / curación' },
  { kanji: '成長', kana: 'せいちょう', meaningEs: 'crecimiento / desarrollo' },
  { kanji: '変化', kana: 'へんか', meaningEs: 'cambio / transformación' },
  { kanji: '選択', kana: 'せんたく', meaningEs: 'elección / opción' },
  { kanji: '覚悟', kana: 'かくご', meaningEs: 'determinación / resolución' },
  { kanji: '限界', kana: 'げんかい', meaningEs: 'límite' },
  { kanji: '最強', kana: 'さいきょう', meaningEs: 'el más fuerte' },
  { kanji: '最高', kana: 'さいこう', meaningEs: 'lo mejor / increíble' },
  { kanji: '最低', kana: 'さいてい', meaningEs: 'lo peor / mínimo' },
  { kanji: '最悪', kana: 'さいあく', meaningEs: 'lo peor / terrible' },
  { kanji: '主人公', kana: 'しゅじんこう', meaningEs: 'protagonista' },
  { kanji: '圧倒的', kana: 'あっとうてき', meaningEs: 'abrumador / aplastante' },
  { kanji: '考え方', kana: 'かんがえかた', meaningEs: 'forma de pensar' },
  { kanji: '線', kana: 'せん', meaningEs: 'línea' },

  // Adjetivos, adverbios, pronombres y conectores muy frecuentes
  { kanji: '不思議', kana: 'ふしぎ', meaningEs: 'misterioso / extraño' },
  { kanji: 'おかしい', kana: 'おかしい', meaningEs: 'extraño / gracioso', iAdj: true },
  { kanji: '痛い', kana: 'いたい', meaningEs: 'doloroso / duele', iAdj: true },
  { kanji: '苦しい', kana: 'くるしい', meaningEs: 'doloroso / difícil / agobiante', iAdj: true },
  { kanji: '辛い', kana: 'つらい', meaningEs: 'duro / penoso', iAdj: true },
  { kanji: '寂しい', kana: 'さびしい', meaningEs: 'solitario / triste', iAdj: true },
  { kanji: '恥ずかしい', kana: 'はずかしい', meaningEs: 'vergonzoso / tímido', iAdj: true },
  { kanji: '懐かしい', kana: 'なつかしい', meaningEs: 'nostálgico', iAdj: true },
  { kanji: '可愛い', kana: 'かわいい', meaningEs: 'lindo / tierno', iAdj: true },
  { kanji: 'かっこいい', kana: 'かっこいい', meaningEs: 'genial / atractivo', iAdj: true },
  { kanji: '美しい', kana: 'うつくしい', meaningEs: 'hermoso / bello', iAdj: true },
  { kanji: '強い', kana: 'つよい', meaningEs: 'fuerte', iAdj: true },
  { kanji: '弱い', kana: 'よわい', meaningEs: 'débil', iAdj: true },
  { kanji: '重い', kana: 'おもい', meaningEs: 'pesado / grave', iAdj: true },
  { kanji: '軽い', kana: 'かるい', meaningEs: 'ligero / leve', iAdj: true },
  { kanji: '暗い', kana: 'くらい', meaningEs: 'oscuro', iAdj: true },
  { kanji: '明るい', kana: 'あかるい', meaningEs: 'brillante / alegre', iAdj: true },
  { kanji: '広い', kana: 'ひろい', meaningEs: 'amplio / espacioso', iAdj: true },
  { kanji: '狭い', kana: 'せまい', meaningEs: 'estrecho / pequeño', iAdj: true },
  { kanji: '深い', kana: 'ふかい', meaningEs: 'profundo', iAdj: true },
  { kanji: '危ない', kana: 'あぶない', meaningEs: 'peligroso', iAdj: true },
  { kanji: '正しい', kana: 'ただしい', meaningEs: 'correcto / justo', iAdj: true },
  { kanji: '間違い', kana: 'まちがい', meaningEs: 'error / equivocación' },
  { kanji: '大事', kana: 'だいじ', meaningEs: 'importante / preciado' },
  { kanji: '重要', kana: 'じゅうよう', meaningEs: 'importante / clave' },
  { kanji: '無駄', kana: 'むだ', meaningEs: 'inútil / desperdicio' },
  { kanji: '無理', kana: 'むり', meaningEs: 'imposible / exagerado' },
  { kanji: '平気', kana: 'へいき', meaningEs: 'bien / tranquilo / sin problema' },
  { kanji: '本気', kana: 'ほんき', meaningEs: 'en serio' },
  { kanji: '冗談', kana: 'じょうだん', meaningEs: 'broma' },
  { kanji: 'まさか', kana: 'まさか', meaningEs: 'no puede ser / ¿de verdad?' },
  { kanji: '一体', kana: 'いったい', meaningEs: 'diablos / exactamente qué' },
  { kanji: 'やはり', kana: 'やはり', meaningEs: 'después de todo / como esperaba' },
  { kanji: 'とにかく', kana: 'とにかく', meaningEs: 'de todos modos / en fin' },
  { kanji: 'とりあえず', kana: 'とりあえず', meaningEs: 'por ahora / de momento' },
  { kanji: 'つまり', kana: 'つまり', meaningEs: 'en otras palabras / es decir' },
  { kanji: 'まるで', kana: 'まるで', meaningEs: 'como si / completamente' },
  { kanji: 'まさに', kana: 'まさに', meaningEs: 'precisamente / justo' },
  { kanji: 'ついに', kana: 'ついに', meaningEs: 'por fin / finalmente' },
  { kanji: 'やっと', kana: 'やっと', meaningEs: 'por fin / al fin' },
  { kanji: 'ようやく', kana: 'ようやく', meaningEs: 'finalmente / por fin' },
  { kanji: 'いきなり', kana: 'いきなり', meaningEs: 'de repente / de golpe' },
  { kanji: '突然', kana: 'とつぜん', meaningEs: 'de repente / repentinamente' },
  { kanji: '急に', kana: 'きゅうに', meaningEs: 'de pronto / bruscamente' },
  { kanji: 'すでに', kana: 'すでに', meaningEs: 'ya' },
  { kanji: 'もはや', kana: 'もはや', meaningEs: 'ya / a estas alturas' },
  { kanji: '二度と', kana: 'にどと', meaningEs: 'nunca más' },
  { kanji: '俺', kana: 'おれ', meaningEs: 'yo (informal/masc.)' },
  { kanji: 'お前', kana: 'おまえ', meaningEs: 'tú (muy informal/brusco)' },
  { kanji: '君', kana: 'きみ', meaningEs: 'tú (cercano)' },
  { kanji: '彼', kana: 'かれ', meaningEs: 'él' },
  { kanji: '彼女', kana: 'かのじょ', meaningEs: 'ella / novia' },
  { kanji: '奴', kana: 'やつ', meaningEs: 'tipo / ese sujeto' },
  { kanji: 'こいつ', kana: 'こいつ', meaningEs: 'este tipo / este' },
  { kanji: 'そいつ', kana: 'そいつ', meaningEs: 'ese tipo / ese' },
  { kanji: 'あいつ', kana: 'あいつ', meaningEs: 'aquel tipo / aquel' },
  { kanji: 'お互い', kana: 'おたがい', meaningEs: 'mutuamente / ambos' },
  { kanji: '誰か', kana: 'だれか', meaningEs: 'alguien' },
  { kanji: '誰も', kana: 'だれも', meaningEs: 'nadie / todos' },
  { kanji: '何か', kana: 'なにか', meaningEs: 'algo' },
  { kanji: '何も', kana: 'なにも', meaningEs: 'nada' },
  { kanji: 'どこか', kana: 'どこか', meaningEs: 'en algún lugar' },
  { kanji: 'なんで', kana: 'なんで', meaningEs: 'por qué (coloquial)' },
  { kanji: 'どうせ', kana: 'どうせ', meaningEs: 'de todas formas / al fin y al cabo' },
  { kanji: 'せめて', kana: 'せめて', meaningEs: 'al menos / por lo menos' },
  { kanji: 'ちゃんと', kana: 'ちゃんと', meaningEs: 'bien / debidamente' },
  { kanji: 'しっかり', kana: 'しっかり', meaningEs: 'con firmeza / bien hecho' },
  { kanji: 'びっくり', kana: 'びっくり', meaningEs: 'sorprendido / susto' },
  { kanji: 'がっかり', kana: 'がっかり', meaningEs: 'decepcionado' },
  { kanji: 'めっちゃ', kana: 'めっちゃ', meaningEs: 'súper / muchísimo (coloquial)' },
  { kanji: '結構', kana: 'けっこう', meaningEs: 'bastante / suficiente' },
  { kanji: '割と', kana: 'わりと', meaningEs: 'relativamente / bastante' },
  { kanji: '意外と', kana: 'いがいと', meaningEs: 'sorprendentemente' },
  { kanji: '実は', kana: 'じつは', meaningEs: 'en realidad / la verdad es que' },
  { kanji: 'ちなみに', kana: 'ちなみに', meaningEs: 'por cierto' },
  { kanji: 'しかも', kana: 'しかも', meaningEs: 'además / y encima' },
  { kanji: 'それに', kana: 'それに', meaningEs: 'además / por otro lado' },
  { kanji: 'それでも', kana: 'それでも', meaningEs: 'aun así / sin embargo' },
];

function cleanMeaningEs(raw: string): string {
  const parts = raw
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.slice(0, 2).join(' / ');
}

function addEntry(
  dict: Map<string, WordGlossEntry>,
  maxLenRef: { val: number },
  surface: string,
  reading: string,
  meaningEs: string,
): void {
  const s = surface.trim();
  const r = reading.trim() || s;
  const m = cleanMeaningEs(meaningEs);
  if (!s || (!m && (!KANJI_RE.test(s) || r === s))) return;
  if (EXCLUDED_STANDALONE.has(s)) return;
  if (s.length === 1 && !KANJI_RE.test(s) && !KATAKANA_RE.test(s)) return;
  if (!dict.has(s)) {
    dict.set(s, {
      surface: s,
      reading: r,
      meaningEs: m,
      hasKanji: KANJI_RE.test(s),
    });
    if (s.length > maxLenRef.val) maxLenRef.val = s.length;
  }
}

interface KanaToKanjiState {
  map: Map<string, WordGlossEntry | null>;
  priorities: Map<string, number>;
}

function registerKanaToKanji(
  state: KanaToKanjiState | undefined,
  kanjiSurface: string,
  kanaReading: string,
  meaningEs: string,
  priority: number,
): void {
  if (!state) return;
  const s = kanjiSurface.trim();
  const r = kanaReading.trim();
  const m = cleanMeaningEs(meaningEs);
  if (!r || r.length < 2 || !KANJI_RE.test(s) || !m || EXCLUDED_STANDALONE.has(r)) return;
  if (!state.map.has(r)) {
    state.map.set(r, { surface: s, reading: r, meaningEs: m, hasKanji: true });
    state.priorities.set(r, priority);
    return;
  }
  const prevPrio = state.priorities.get(r) ?? 99;
  if (priority < prevPrio) {
    state.map.set(r, { surface: s, reading: r, meaningEs: m, hasKanji: true });
    state.priorities.set(r, priority);
    return;
  }
  if (priority === prevPrio) {
    const existing = state.map.get(r);
    if (existing && existing.surface !== s) {
      // Homófono ambiguo en el mismo nivel de prioridad: no adivinar kanji
      state.map.set(r, null);
    }
  }
}

function registerVerbForms(
  dict: Map<string, WordGlossEntry>,
  maxLenRef: { val: number },
  surface: string,
  reading: string,
  meaningEs: string,
  kind: VerbKind,
  k2k?: KanaToKanjiState,
  priority = 2,
): void {
  if (!surface || !reading) return;
  const last = surface[surface.length - 1];
  const lastR = reading[reading.length - 1];
  if (kind === 'ichidan') {
    if (last !== 'る' || lastR !== 'る') return;
    const stemS = surface.slice(0, -1);
    const stemR = reading.slice(0, -1);
    const suffixes: Array<[string, string]> = [
      ['ます', meaningEs],
      ['ました', meaningEs],
      ['ません', meaningEs],
      ['ませんでした', meaningEs],
      ['ましょう', meaningEs],
      ['て', meaningEs],
      ['た', meaningEs],
      ['ている', meaningEs],
      ['ています', meaningEs],
      ['ていました', meaningEs],
      ['てください', meaningEs],
      ['てる', meaningEs],
      ['てた', meaningEs],
      ['てない', meaningEs],
      ['てなかった', meaningEs],
      ['てます', meaningEs],
      ['てました', meaningEs],
      ['てしまう', meaningEs],
      ['てしまった', meaningEs],
      ['ちゃう', meaningEs],
      ['ちゃった', meaningEs],
      ['たら', meaningEs],
      ['れば', meaningEs],
      ['よう', meaningEs],
      ['てくれ', meaningEs],
      ['てくれる', meaningEs],
      ['てくれた', meaningEs],
      ['てみる', meaningEs],
      ['てみた', meaningEs],
      ['ておく', meaningEs],
      ['とく', meaningEs],
      ['てくる', meaningEs],
      ['てきた', meaningEs],
      ['ていく', meaningEs],
      ['ていった', meaningEs],
      ['ないで', meaningEs],
      ['なきゃ', meaningEs],
      ['なくちゃ', meaningEs],
      ['られる', meaningEs],
      ['られた', meaningEs],
      ['られない', meaningEs],
      ['させる', meaningEs],
      ['させた', meaningEs],
      ['ろ', meaningEs],
      ['ない', meaningEs],
      ['なかった', meaningEs],
      ['たい', meaningEs],
      ['たくない', meaningEs],
    ];
    for (const [suf, m] of suffixes) {
      addEntry(dict, maxLenRef, `${stemS}${suf}`, `${stemR}${suf}`, m);
      if (surface !== reading) {
        addEntry(dict, maxLenRef, `${stemR}${suf}`, `${stemR}${suf}`, m);
        registerKanaToKanji(k2k, `${stemS}${suf}`, `${stemR}${suf}`, m, priority);
      }
    }
    return;
  }

  const conj = GODAN_CONJUGATIONS[last];
  const conjR = GODAN_CONJUGATIONS[lastR];
  if (!conj || !conjR) return;
  const stemS = surface.slice(0, -1);
  const stemR = reading.slice(0, -1);
  const naiStemS = conj.nai.slice(0, -1);
  const naiStemR = conjR.nai.slice(0, -1);
  const variants: Array<[string, string]> = [
    [`${conj.i}ます`, `${conjR.i}ます`],
    [`${conj.i}ました`, `${conjR.i}ました`],
    [`${conj.i}ません`, `${conjR.i}ません`],
    [`${conj.i}ませんでした`, `${conjR.i}ませんでした`],
    [`${conj.i}ましょう`, `${conjR.i}ましょう`],
    [`${conj.i}たい`, `${conjR.i}たい`],
    [`${conj.i}たくない`, `${conjR.i}たくない`],
    [conj.te, conjR.te],
    [conj.ta, conjR.ta],
    [`${conj.ta}ら`, `${conjR.ta}ら`],
    [`${conj.te}いる`, `${conjR.te}いる`],
    [`${conj.te}います`, `${conjR.te}います`],
    [`${conj.te}いました`, `${conjR.te}いました`],
    [`${conj.te}ください`, `${conjR.te}ください`],
    [`${conj.te}る`, `${conjR.te}る`],
    [`${conj.te}た`, `${conjR.te}た`],
    [`${conj.te}ない`, `${conjR.te}ない`],
    [`${conj.te}なかった`, `${conjR.te}なかった`],
    [`${conj.te}ます`, `${conjR.te}ます`],
    [`${conj.te}ました`, `${conjR.te}ました`],
    [`${conj.te}しまう`, `${conjR.te}しまう`],
    [`${conj.te}しまった`, `${conjR.te}しまった`],
    [`${conj.te}くれ`, `${conjR.te}くれ`],
    [`${conj.te}くれる`, `${conjR.te}くれる`],
    [`${conj.te}くれた`, `${conjR.te}くれた`],
    [`${conj.te}みる`, `${conjR.te}みる`],
    [`${conj.te}みた`, `${conjR.te}みた`],
    [`${conj.te}おく`, `${conjR.te}おく`],
    [`${conj.te}くる`, `${conjR.te}くる`],
    [`${conj.te}きた`, `${conjR.te}きた`],
    [`${conj.te}いく`, `${conjR.te}いく`],
    [`${conj.te}いった`, `${conjR.te}いった`],
    [conj.chau, conjR.chau],
    [conj.chatta, conjR.chatta],
    [conj.nai, conjR.nai],
    [`${conj.nai}で`, `${conjR.nai}で`],
    [`${naiStemS}かった`, `${naiStemR}かった`],
    [`${naiStemS}きゃ`, `${naiStemR}きゃ`],
    [`${conj.e}ば`, `${conjR.e}ば`],
    [`${conj.e}る`, `${conjR.e}る`],
    [`${conj.e}ない`, `${conjR.e}ない`],
    [`${conj.e}た`, `${conjR.e}た`],
    [`${conj.o}う`, `${conjR.o}う`],
  ];
  for (const [vs, vr] of variants) {
    addEntry(dict, maxLenRef, `${stemS}${vs}`, `${stemR}${vr}`, meaningEs);
    if (surface !== reading) {
      addEntry(dict, maxLenRef, `${stemR}${vr}`, `${stemR}${vr}`, meaningEs);
      registerKanaToKanji(k2k, `${stemS}${vs}`, `${stemR}${vr}`, meaningEs, priority);
    }
  }
}

function registerIAdjForms(
  dict: Map<string, WordGlossEntry>,
  maxLenRef: { val: number },
  surface: string,
  reading: string,
  meaningEs: string,
  k2k?: KanaToKanjiState,
  priority = 2,
): void {
  if (!surface.endsWith('い') || !reading.endsWith('い') || reading.length < 2) return;
  const stemS = surface.slice(0, -1);
  const stemR = reading.slice(0, -1);
  for (const suf of ['かった', 'くない', 'くなかった', 'く', 'くて', 'ければ', 'そう', 'すぎる', 'すぎた', 'さ']) {
    addEntry(dict, maxLenRef, `${stemS}${suf}`, `${stemR}${suf}`, meaningEs);
    if (surface !== reading) {
      addEntry(dict, maxLenRef, `${stemR}${suf}`, `${stemR}${suf}`, meaningEs);
      registerKanaToKanji(k2k, `${stemS}${suf}`, `${stemR}${suf}`, meaningEs, priority);
    }
  }
}

function inferVerbOrAdjKind(card: PracticeCard): { verb?: VerbKind; iAdj?: boolean } {
  const meaning = card.meaningEs.toLowerCase();
  const firstSense = meaning.split('/')[0].replace(/\([^)]*\)/g, '').trim();
  const isVerbMeaning = /(?:ar|er|ir|arse|erse|irse)\b/.test(firstSense);
  const r = card.kana.trim();
  const s = card.kanji.trim();
  if (isVerbMeaning && s.length >= 2 && r.length >= 2) {
    if (s === 'する' || s === 'くる' || s === '来る' || s === 'いく' || s === '行く') {
      return {};
    }
    if (r.endsWith('る')) {
      const prev = r[r.length - 2];
      const isIE = /[いきぎしじちぢにひびぴみりえけげせぜてでねへべぺめれ]/.test(prev);
      return { verb: isIE ? 'ichidan' : 'godan' };
    }
    if (GODAN_CONJUGATIONS[s[s.length - 1]]) {
      return { verb: 'godan' };
    }
  }
  if (s.endsWith('い') && r.endsWith('い') && r.length >= 2 && !isVerbMeaning) {
    return { iAdj: true };
  }
  return {};
}

function registerCard(
  dict: Map<string, WordGlossEntry>,
  maxLenRef: { val: number },
  card: PracticeCard,
  k2k?: KanaToKanjiState,
  priority = 0,
): void {
  const s = card.kanji.trim();
  const r = card.kana.trim() || s;
  const m = cleanMeaningEs(card.meaningEs);
  if (!s || !m) return;
  addEntry(dict, maxLenRef, s, r, m);
  if (r !== s) {
    addEntry(dict, maxLenRef, r, r, m);
    if (!card.usualKana) {
      registerKanaToKanji(k2k, s, r, m, priority);
    }
  }
  const kind = inferVerbOrAdjKind(card);
  const passK2k = !card.usualKana ? k2k : undefined;
  if (kind.verb) {
    registerVerbForms(dict, maxLenRef, s, r, m, kind.verb, passK2k, priority);
  } else if (kind.iAdj) {
    registerIAdjForms(dict, maxLenRef, s, r, m, passK2k, priority);
  }
}

export function buildWordGlossDictionary(
  activeDeckCards: PracticeCard[],
  builtinCards: PracticeCard[],
  dynamicGlosses?: Record<string, DynamicWordGloss>,
): WordGlossDictionary {
  const bySurface = new Map<string, WordGlossEntry>();
  const k2k: KanaToKanjiState = { map: new Map(), priorities: new Map() };
  const maxLenRef = { val: 0 };

  // 1. Mazo activo (máxima prioridad)
  for (const c of activeDeckCards) {
    registerCard(bySurface, maxLenRef, c, k2k, 0);
  }

  // 2. Vocabulario integrado del sistema
  for (const c of builtinCards) {
    registerCard(bySurface, maxLenRef, c, k2k, 1);
  }

  // 3. Glosario conversacional frecuente y anime (+ conjugaciones)
  for (const w of COMMON_CONVERSATIONAL_WORDS) {
    addEntry(bySurface, maxLenRef, w.kanji, w.kana, w.meaningEs);
    if (w.kana !== w.kanji) {
      addEntry(bySurface, maxLenRef, w.kana, w.kana, w.meaningEs);
      registerKanaToKanji(k2k, w.kanji, w.kana, w.meaningEs, 2);
    }
    if (w.verb) {
      registerVerbForms(bySurface, maxLenRef, w.kanji, w.kana, w.meaningEs, w.verb, k2k, 2);
    } else if (w.iAdj) {
      registerIAdjForms(bySurface, maxLenRef, w.kanji, w.kana, w.meaningEs, k2k, 2);
    }
  }

  // 4. Caché dinámico resuelto automáticamente (Jisho / Translate / IA offline)
  if (dynamicGlosses) {
    for (const [surface, entry] of Object.entries(dynamicGlosses)) {
      if (!entry || (!entry.meaningEs && !entry.reading)) continue;
      const reading = entry.reading || surface;
      addEntry(bySurface, maxLenRef, surface, reading, entry.meaningEs || '');
      if (entry.meaningEs && reading !== surface && KANJI_RE.test(surface)) {
        registerKanaToKanji(k2k, surface, reading, entry.meaningEs, 3);
      }
    }
  }

  return { bySurface, kanjiByKana: k2k.map, maxKeyLen: maxLenRef.val };
}

const INFLECTION_ATTACH_SET = new Set([
  'した',
  'して',
  'してる',
  'しない',
  'された',
  'される',
  'いた',
  'いて',
  'った',
  'って',
  'んだ',
  'んで',
  'た',
  'て',
  'ない',
  'る',
]);

const PURE_KANJI_RE = /^[\u4e00-\u9faf々]+$/;
const ONLY_KATA_RE = /^[\u30a1-\u30faー]+$/;
const ONLY_HIRA_RE = /^[\u3041-\u3096ー]+$/;

function isBoundaryOk(chunk: string, start: number, len: number, needle: string): boolean {
  const hasKanji = KANJI_RE.test(needle);
  if (hasKanji) return true;
  const prev = start > 0 ? chunk[start - 1] : undefined;
  const next = start + len < chunk.length ? chunk[start + len] : undefined;
  const isKata = KATAKANA_RE.test(needle) && !HIRAGANA_RE.test(needle);
  if (isKata) {
    return !(prev && KATAKANA_RE.test(prev)) && !(next && KATAKANA_RE.test(next));
  }
  if (needle.length >= 4) return true;
  if (prev && HIRAGANA_RE.test(prev)) {
    // Permitir solo si antes venía una partícula o puntuación implícita (en el flujo real prevMatched se controla fuera)
    return false;
  }
  if (!next || !HIRAGANA_RE.test(next)) return true;
  return BOUNDARY_NEXT_RE.test(chunk.slice(start + len));
}

function pushPlain(out: GlossedTextSegment[], text: string): void {
  if (!text) return;
  const prev = out[out.length - 1];
  if (prev && !prev.isWord) {
    prev.text += text;
  } else {
    out.push({ text, hasKanji: false, isWord: false });
  }
}

function segmentPlainChunk(
  chunk: string,
  dict: WordGlossDictionary,
  scriptMode: AiScriptDisplay,
  out: GlossedTextSegment[],
): void {
  const segmenter = getJaWordSegmenter();
  const boundarySet = new Set<number>([0, chunk.length]);
  const icuWordAt = new Map<number, { text: string; isWordLike: boolean; end: number }>();
  if (segmenter && chunk.length > 0) {
    try {
      for (const s of segmenter.segment(chunk)) {
        const start = s.index;
        const end = start + s.segment.length;
        boundarySet.add(start);
        boundarySet.add(end);
        icuWordAt.set(start, { text: s.segment, isWordLike: Boolean(s.isWordLike), end });
      }
    } catch {
      // Continuar sin límites ICU
    }
  }

  let i = 0;
  let afterWordOrBoundary = true;
  while (i < chunk.length) {
    const ch = chunk[i];
    if (SKIP_CHAR_RE.test(ch) || /[A-Za-z0-9]/.test(ch)) {
      pushPlain(out, ch);
      i += 1;
      afterWordOrBoundary = true;
      continue;
    }

    // Buscar primero coincidencia más larga en el diccionario para no romper palabras que
    // empiezan por sílabas que también son partículas (p. ej. はい, わかりました, にほんご, ともだち).
    let matched: WordGlossEntry | null = null;
    let matchedLen = 0;
    const upper = Math.min(dict.maxKeyLen, chunk.length - i);
    for (let len = upper; len >= 1; len -= 1) {
      const sub = chunk.slice(i, i + len);
      const entry = dict.bySurface.get(sub);
      if (!entry) continue;
      if (EXCLUDED_STANDALONE.has(sub)) continue;
      const icuAligned = boundarySet.has(i) && boundarySet.has(i + len);
      const boundaryPass =
        KANJI_RE.test(sub) ||
        sub.length >= 4 ||
        icuAligned ||
        afterWordOrBoundary ||
        isBoundaryOk(chunk, i, len, sub);
      if (!boundaryPass) continue;
      if (!KANJI_RE.test(sub) && sub.length <= 3 && !icuAligned) {
        const tail = chunk.slice(i + len);
        if (tail && HIRAGANA_RE.test(tail[0]) && !BOUNDARY_NEXT_RE.test(tail)) {
          continue;
        }
      }
      matched = entry;
      matchedLen = len;
      break;
    }

    if (matched && matchedLen > 0) {
      const visible =
        scriptMode === 'kana' && matched.reading ? matched.reading : matched.surface;
      const hasKanji = KANJI_RE.test(visible);
      out.push({
        text: visible,
        reading: hasKanji ? matched.reading : undefined,
        meaningEs: matched.meaningEs,
        hasKanji,
        isWord: true,
      });
      i += matchedLen;
      afterWordOrBoundary = true;
      continue;
    }

    // Verificar si es una cópula o terminación gramatical frecuente (p. ej. です, ます, ました, てるんだ)
    let matchedGrammar = false;
    for (const [gSurface, gDesc] of GRAMMAR_GLOSSES) {
      if (gSurface.length === 1 && !afterWordOrBoundary) continue;
      if (chunk.startsWith(gSurface, i)) {
        out.push({
          text: gSurface,
          meaningEs: gDesc,
          hasKanji: false,
          isWord: true,
          isGrammar: true,
        });
        i += gSurface.length;
        afterWordOrBoundary = true;
        matchedGrammar = true;
        break;
      }
    }
    if (matchedGrammar) continue;

    // Verificar si es una partícula japonesa conocida tras una palabra o límite
    if (afterWordOrBoundary) {
      let matchedParticle = false;
      for (const [pSurface, pDesc] of PARTICLE_GLOSSES) {
        if (chunk.startsWith(pSurface, i)) {
          out.push({
            text: pSurface,
            meaningEs: pDesc,
            hasKanji: false,
            isWord: true,
            isParticle: true,
          });
          i += pSurface.length;
          afterWordOrBoundary = true;
          matchedParticle = true;
          break;
        }
      }
      if (matchedParticle) continue;
    }

    // Palabra fuera del diccionario offline: usar ICU Word Segmenter para marcarla como
    // interactiva (`needsLookup: true`) y resolver automáticamente furigana + español.
    const icu = icuWordAt.get(i);
    if (icu && icu.isWordLike && icu.text.length > 0 && !EXCLUDED_STANDALONE.has(icu.text)) {
      const candidate = icu.text;
      const isLookupWorthy =
        KANJI_RE.test(candidate) ||
        (ONLY_KATA_RE.test(candidate) && candidate.length >= 2) ||
        (ONLY_HIRA_RE.test(candidate) && candidate.length >= 2);
      if (isLookupWorthy) {
        let wordText = candidate;
        let nextIndex = icu.end;
        // Agrupar kanjis contiguos desconocidos (p. ej. 鬼|殺|隊 -> 鬼殺隊) para consultar compuestos reales
        if (PURE_KANJI_RE.test(candidate)) {
          while (nextIndex < chunk.length) {
            const nxt = icuWordAt.get(nextIndex);
            if (
              !nxt ||
              !nxt.isWordLike ||
              !PURE_KANJI_RE.test(nxt.text) ||
              dict.bySurface.has(nxt.text) ||
              wordText.length + nxt.text.length > 8
            ) {
              break;
            }
            // Detener si a partir de `nextIndex` empieza un compuesto ya conocido en el diccionario
            let knownStartsHere = false;
            const maxProbe = Math.min(dict.maxKeyLen, chunk.length - nextIndex);
            for (let pl = maxProbe; pl >= 2; pl -= 1) {
              if (dict.bySurface.has(chunk.slice(nextIndex, nextIndex + pl))) {
                knownStartsHere = true;
                break;
              }
            }
            if (knownStartsHere) break;
            wordText += nxt.text;
            nextIndex = nxt.end;
          }
          // Si sigue una inflexión corta, unirla para traducir mejor (p. ej. 発動|した -> 発動した)
          const tailIcu = icuWordAt.get(nextIndex);
          if (
            tailIcu &&
            tailIcu.isWordLike &&
            INFLECTION_ATTACH_SET.has(tailIcu.text) &&
            !dict.bySurface.has(tailIcu.text)
          ) {
            wordText += tailIcu.text;
            nextIndex = tailIcu.end;
          }
        }
        out.push({
          text: wordText,
          hasKanji: KANJI_RE.test(wordText),
          isWord: true,
          needsLookup: true,
        });
        i = nextIndex;
        afterWordOrBoundary = true;
        continue;
      }
    }

    pushPlain(out, ch);
    i += 1;
    afterWordOrBoundary = !HIRAGANA_RE.test(ch);
  }
}

/** Extrae hasta 16 palabras japonesas únicas marcadas con `needsLookup` para consulta rápida. */
export function collectUnresolvedJapaneseWords(segments: GlossedTextSegment[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const seg of segments) {
    if (!seg.needsLookup) continue;
    const w = seg.text.trim();
    if (!w || seen.has(w)) continue;
    if (!KANJI_RE.test(w) && w.length < 2) continue;
    seen.add(w);
    out.push(w);
    if (out.length >= 16) break;
  }
  return out;
}

export function segmentAnnotatedJapanese(
  annotated: string,
  dict: WordGlossDictionary,
  scriptMode: AiScriptDisplay,
): GlossedTextSegment[] {
  const out: GlossedTextSegment[] = [];
  const tokens = parseFuriganaTokens(annotated);
  for (let t = 0; t < tokens.length; t += 1) {
    const tok = tokens[t];
    if (tok.reading && tok.reading !== tok.text) {
      // Intentar unir okurigana siguiente (p. ej. {言|い} + う → 言う, {分|わ} + かりました → 分かりました)
      let mergedSurface = '';
      let mergedReading = '';
      let mergedEntry: WordGlossEntry | null = null;
      let consumedFromNext = 0;
      const nextTok = tokens[t + 1];
      if (nextTok && (!nextTok.reading || nextTok.reading === nextTok.text)) {
        const nextPlain = nextTok.text;
        const maxOku = Math.min(nextPlain.length, dict.maxKeyLen - tok.text.length);
        for (let k = maxOku; k >= 1; k -= 1) {
          const oku = nextPlain.slice(0, k);
          if (!/^[\u3041-\u3096ー]+$/.test(oku)) continue;
          const candSurface = `${tok.text}${oku}`;
          const candEntry = dict.bySurface.get(candSurface);
          if (candEntry) {
            mergedSurface = candSurface;
            mergedReading = `${tok.reading}${oku}`;
            mergedEntry = candEntry;
            consumedFromNext = k;
            break;
          }
        }
      }

      if (mergedEntry && consumedFromNext > 0) {
        const visible = scriptMode === 'kana' ? mergedReading : mergedSurface;
        const hasKanji = KANJI_RE.test(visible);
        out.push({
          text: visible,
          reading: hasKanji ? mergedReading || mergedEntry.reading : undefined,
          meaningEs: mergedEntry.meaningEs,
          hasKanji,
          isWord: true,
        });
        const rest = nextTok.text.slice(consumedFromNext);
        if (rest) {
          segmentPlainChunk(rest, dict, scriptMode, out);
        }
        t += 1;
        continue;
      }

      const byKanji = dict.bySurface.get(tok.text);
      const byKana = dict.bySurface.get(tok.reading);
      const entry = byKanji ?? byKana;
      const visible = scriptMode === 'kana' ? tok.reading : tok.text;
      const hasKanji = KANJI_RE.test(visible);
      const reading = hasKanji ? tok.reading || entry?.reading : undefined;
      const meaningEs = entry?.meaningEs;
      out.push({
        text: visible,
        reading,
        meaningEs,
        hasKanji,
        isWord: Boolean(meaningEs || (hasKanji && reading)),
      });
    } else {
      segmentPlainChunk(tok.text, dict, scriptMode, out);
    }
  }
  return out;
}

const PURE_KANA_NORM_RE = /^[\u3041-\u3096\u30a1-\u30faー]+$/;
const END_SENTENCE_PUNCT_RE = /[。！？!?]\s*$/;

function toNormHiragana(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else if (HIRAGANA_RE.test(ch)) {
      out += ch;
    }
  }
  return out;
}

/**
 * Alinea segmentos con kanji desconocido frente al preview en kana (`kanaHint`) usando
 * anclas conocidas a izquierda y derecha para mostrar lectura kana real en vez de un kanji sin resolver.
 */
export function alignUnknownKanjiToKana(
  segments: GlossedTextSegment[],
  kanaHint: string,
  dict?: WordGlossDictionary,
): Map<number, string> {
  const result = new Map<number, string>();
  const rawHint = (kanaHint || '').trim();
  if (!rawHint) return result;
  const expandedHint =
    dict && KANJI_RE.test(rawHint)
      ? segmentAnnotatedJapanese(rawHint, dict, 'kana')
          .map((s) => s.text)
          .join('')
      : rawHint;
  const hintKana = toNormHiragana(expandedHint);
  if (!hintKana) return result;

  const unknowns: number[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    if (s.hasKanji && s.needsLookup && !s.reading) {
      unknowns.push(i);
    }
  }
  if (unknowns.length === 0) return result;

  if (
    unknowns.length === 1 &&
    segments.filter((s) => s.text.replace(SKIP_CHAR_RE, '').length > 0).length === 1
  ) {
    if (PURE_KANA_NORM_RE.test(hintKana) && hintKana.length <= 14) {
      result.set(unknowns[0], hintKana);
    }
    return result;
  }

  for (const idx of unknowns) {
    let leftAnchor = '';
    for (let l = idx - 1; l >= 0; l -= 1) {
      const ls = segments[l];
      if (ls.hasKanji && !ls.reading) break;
      const chunk = toNormHiragana(ls.reading || ls.text);
      if (chunk) leftAnchor = chunk + leftAnchor;
    }
    let rightAnchor = '';
    for (let r = idx + 1; r < segments.length; r += 1) {
      const rs = segments[r];
      if (rs.hasKanji && !rs.reading) break;
      const chunk = toNormHiragana(rs.reading || rs.text);
      if (chunk) rightAnchor += chunk;
    }
    if (!leftAnchor && !rightAnchor) continue;

    let slice = '';
    if (leftAnchor && rightAnchor) {
      const li = hintKana.indexOf(leftAnchor);
      if (li >= 0) {
        const afterLeft = li + leftAnchor.length;
        const ri = hintKana.indexOf(rightAnchor, afterLeft);
        if (ri > afterLeft) {
          slice = hintKana.slice(afterLeft, ri);
        }
      }
    } else if (leftAnchor) {
      const li = hintKana.indexOf(leftAnchor);
      if (li >= 0) {
        slice = hintKana.slice(li + leftAnchor.length);
      }
    } else if (rightAnchor) {
      const ri = hintKana.indexOf(rightAnchor);
      if (ri > 0) {
        slice = hintKana.slice(0, ri);
      }
    }

    if (slice && slice.length >= 1 && slice.length <= 14 && PURE_KANA_NORM_RE.test(slice)) {
      result.set(idx, slice);
    }
  }
  return result;
}

export interface ProgressiveSubtitleOptions {
  isLive: boolean;
  kanaHint?: string;
  allowOnlineLookup?: boolean;
  unresolvedWords?: ReadonlySet<string>;
}

/**
 * Construye segmentos progresivos para subtítulos en vivo:
 * - Mientras `isLive=true`: mantiene la cola activa en kana (`isLiveKana: true`) y solo
 *   promueve a kanji las palabras ya completadas con coincidencia única en `kanjiByKana`.
 * - Cuando `isLive=false`: reemplaza kanji desconocido por su kana alineado si existe `kanaHint`
 *   y nunca deja `needsLookup: true` activo cuando no hay búsqueda online o ya falló.
 */
export function buildProgressiveSubtitleSegments(
  text: string,
  dict: WordGlossDictionary,
  options: ProgressiveSubtitleOptions,
): GlossedTextSegment[] {
  if (!text) return [];
  if (options.isLive) {
    const segs = segmentAnnotatedJapanese(text, dict, 'kana');
    let lastContentIdx = -1;
    for (let i = segs.length - 1; i >= 0; i -= 1) {
      if (segs[i].text.replace(SKIP_CHAR_RE, '').length > 0) {
        lastContentIdx = i;
        break;
      }
    }
    const endedSentence = END_SENTENCE_PUNCT_RE.test(text);
    return segs.map((seg, idx) => {
      if (!endedSentence && idx === lastContentIdx) {
        return { ...seg, needsLookup: false, isLiveKana: true, isLiveDraft: true };
      }
      if (
        idx < lastContentIdx &&
        !seg.hasKanji &&
        !seg.isParticle &&
        !seg.isGrammar &&
        dict.kanjiByKana
      ) {
        const entry = dict.kanjiByKana.get(seg.text);
        if (entry) {
          return {
            text: entry.surface,
            reading: entry.reading,
            meaningEs: entry.meaningEs,
            hasKanji: true,
            isWord: true,
            isLiveDraft: true,
          };
        }
      }
      if (seg.hasKanji && seg.needsLookup && !seg.reading) {
        return { ...seg, needsLookup: false, isLiveDraft: true };
      }
      if (seg.text.trim().length > 0) {
        return { ...seg, isLiveDraft: true };
      }
      return seg;
    });
  }

  const segs = segmentAnnotatedJapanese(text, dict, 'kanji');
  const kanaMap = options.kanaHint
    ? alignUnknownKanjiToKana(segs, options.kanaHint, dict)
    : new Map<number, string>();
  return segs.map((seg, idx) => {
    if (seg.hasKanji && seg.reading && !seg.meaningEs) {
      return {
        text: seg.reading,
        hasKanji: false,
        isWord: false,
        needsLookup: false,
        isLiveKana: false,
      };
    }
    if (seg.hasKanji && seg.needsLookup && !seg.reading && !seg.meaningEs) {
      const fallbackKana = kanaMap.get(idx);
      if (fallbackKana) {
        return {
          text: fallbackKana,
          hasKanji: false,
          isWord: false,
          needsLookup: false,
          isLiveKana: false,
        };
      }
      if (!options.allowOnlineLookup || options.unresolvedWords?.has(seg.text)) {
        return { ...seg, needsLookup: false };
      }
    }
    return seg;
  });
}

export interface CombinedRollingSubtitleParams {
  lockedPrefix: string;
  liveStablePrefix?: string;
  liveTail: string;
  lockedKanaHint?: string;
  dict: WordGlossDictionary;
  allowOnlineLookup?: boolean;
  unresolvedWords?: ReadonlySet<string>;
}

/** Combina palabras ya congeladas en blanco (`lockedPrefix` + `liveStablePrefix`) con la cola viva en crema-amarillo (`liveTail`). */
export function buildCombinedRollingSubtitleSegments({
  lockedPrefix,
  liveStablePrefix,
  liveTail,
  lockedKanaHint,
  dict,
  allowOnlineLookup,
  unresolvedWords,
}: CombinedRollingSubtitleParams): GlossedTextSegment[] {
  const lockedSegs = lockedPrefix
    ? buildProgressiveSubtitleSegments(lockedPrefix, dict, {
        isLive: false,
        kanaHint: lockedKanaHint,
        allowOnlineLookup,
        unresolvedWords,
      })
    : [];
  const stableSegs = liveStablePrefix
    ? buildProgressiveSubtitleSegments(liveStablePrefix, dict, {
        isLive: false,
        allowOnlineLookup: false,
      })
    : [];
  const liveSegs = liveTail
    ? buildProgressiveSubtitleSegments(liveTail, dict, {
        isLive: true,
      })
    : [];

  const needsSepBetween = (left: GlossedTextSegment[], right: GlossedTextSegment[]): boolean => {
    const a = left[left.length - 1]?.text ?? '';
    const b = right[0]?.text ?? '';
    return (
      Boolean(a) &&
      Boolean(b) &&
      !/[、。！？!?,\s]$/.test(a) &&
      !/^[、。！？!?,\s]/.test(b)
    );
  };

  const out: GlossedTextSegment[] = [...lockedSegs];
  if (stableSegs.length > 0) {
    if (out.length > 0 && needsSepBetween(out, stableSegs)) {
      out.push({ text: ' ', hasKanji: false, isWord: false });
    }
    out.push(...stableSegs);
  }
  if (liveSegs.length > 0) {
    // Separar con espacio solo en frontera entre cláusula cerrada y nueva voz; sin espacio dentro de la misma voz.
    if (
      lockedSegs.length > 0 &&
      stableSegs.length === 0 &&
      needsSepBetween(out, liveSegs)
    ) {
      out.push({ text: ' ', hasKanji: false, isWord: false });
    }
    out.push(...liveSegs);
  }
  return out;
}
