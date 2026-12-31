"""Text normalization, prompt construction, and hallucination filtering helpers."""

from collections import deque
import re

def normalize_model_lang(raw_lang, text: str = "") -> str:
    """Normaliza etiquetas de idioma de modelos MLX Audio/ONNX a códigos ISO cortos."""
    s = str(raw_lang or "").strip().lower()
    if s in ("ja", "jp", "jpn", "japanese"):
        return "ja"
    if s in ("es", "spa", "spanish"):
        return "es"
    if s in ("en", "eng", "english"):
        return "en"
    if s in ("zh", "zho", "cmn", "yue", "chinese", "cantonese", "mandarin"):
        return "zh"
    if s in ("ko", "kor", "korean"):
        return "ko"
    if s in ("fr", "fra", "french"):
        return "fr"
    if s in ("de", "deu", "german"):
        return "de"
    if s in ("pt", "por", "portuguese"):
        return "pt"
    if s in ("it", "ita", "italian"):
        return "it"
    if s and s != "none" and s != "auto":
        return s[:2]
    if text and re.search(r"[\u3040-\u30ff\u4e00-\u9faf]", text):
        return "ja"
    return "es"


def _longest_common_prefix(a: str, b: str) -> str:
    n = min(len(a), len(b))
    i = 0
    while i < n and a[i] == b[i]:
        i += 1
    return a[:i]


class LocalAgreementBuffer:
    """Confirmación incremental por prefijo estable en 2 pasadas (LocalAgreement-2)."""

    def __init__(self):
        self.prev_hypothesis = ""
        self.committed = ""

    def reset(self):
        self.prev_hypothesis = ""
        self.committed = ""

    def update(self, hypothesis: str):
        hyp = str(hypothesis or "").strip()
        if not hyp:
            return self.committed, self.committed

        if not self.prev_hypothesis:
            self.prev_hypothesis = hyp
            if self.committed and not hyp.startswith(self.committed):
                return self.committed, self.committed + hyp
            return self.committed, hyp

        lcp = _longest_common_prefix(self.prev_hypothesis, hyp).rstrip("、,，・ ")
        if len(lcp) >= len(self.committed) + 2 and (
            not self.committed or lcp.startswith(self.committed)
        ):
            self.committed = lcp

        self.prev_hypothesis = hyp
        if self.committed and not hyp.startswith(self.committed):
            return self.committed, self.committed
        return self.committed, hyp

    def has_confirmed_sentence(self) -> bool:
        c = self.committed.rstrip()
        if len(c) >= 4 and c.endswith(("。", "！", "？", "!", "?")):
            return True
        if len(c) >= 20:
            return True
        return False


BRACKET_TAG_RE = re.compile(
    r"\[[^\]]*\]|\([^\)]*\)|（[^）]*）|【[^】]*】|[♪♫🎵🎶]+|\*[^*]*\*"
)
HAS_WORD_CHAR_RE = re.compile(r"[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9\u3040-\u30ff\u4e00-\u9faf]")
ONLY_PUNCT_RE = re.compile(r"^[\s.,;:!?¡¿…\-—_。、！？・「」『』（）\(\)\[\]♪♫\"']+$")
PROLONGED_SOKUON_ONLY_RE = re.compile(r"^[ー〜っッ…・\s!！?？。、]+$")

# Alucinaciones típicas de Whisper cuando solo hay silencio/ruido
HALLUCINATION_ALWAYS_EXACT = {
    "subtítulos",
    "subtitulos",
    "amara.org",
    "gracias por ver",
    "gracias por ver el video",
    "gracias por su atención",
    "suscríbete",
    "suscribete",
    "dale like",
    "música",
    "musica",
    "aplausos",
    "risas",
    "silencio",
    "thank you for watching",
    "thanks for watching",
    "subscribe",
    "you",
    "oh",
    "uh",
    "um",
    "ah",
    "hmm",
    "字幕",
    "ご視聴ありがとうございました",
    "ご視聴ありがとうございます",
    "チャンネル登録",
}

# Frases válidas si el usuario realmente las dice, pero alucinaciones frecuentes en ruido
HALLUCINATION_LOW_CONF_EXACT = {
    "gracias",
    "thank you",
    "bye",
    "ありがとうございました",
    "ありがとうございます",
    "ん",
    "あ",
    "えー",
}

HALLUCINATION_SUBSTRINGS = (
    "subtítulos por",
    "subtitulos por",
    "subtítulos realizados",
    "amara.org",
    "gracias por ver el",
    "gracias por suscribirte",
    "no olvides suscribirte",
    "ご視聴ありがとう",
    "チャンネル登録よろしく",
    "字幕作成",
    "thanks for watching",
    "thank you for watching",
    "please subscribe",
    "transcribed by",
    "copyright",
)

# Cabeceras de initial_prompt para evitar cualquier fuga literal sobre ruido/silencio
PROMPT_LEAK_SUBSTRINGS = (
    "conversación en español sobre aprender japonés",
    "conversacion en espanol sobre aprender japones",
    "hola, gracias, palabra, frase, mazo, kanji",
    "日本語の会話練習。こんにちは、ありがとうございます",
    "日本語の動画字幕",
    "動画の文脈：",
    "単語：",
)


ANIME_MUSIC_ONLY_SUBSTRINGS = (
    "音楽",
    "オープニング",
    "エンディング",
    "提供",
    "次回予告",
    "ご視聴",
    "チャンネル登録",
    "字幕",
    "翻訳",
    "お疲れ様でした",
    "歌詞",
    "bgm",
)

ANIME_EXPRESSIVE_RE = re.compile(
    r"^(?:あ{2,}|ア{2,}|え{2,}|エ{2,}|お{2,}|オ{2,}|う{2,}|わあ+|きゃあ+|うわあ+|はっ|えっ|あっ|おっ|うっ|ぎゃあ+|"
    r"(?:あ?は){2,}|(?:ア?ハ){2,}|は{3,}|ふ{3,}|フ{3,}|へ{3,}|わは{2,}|きゃは{2,}|くすくす|ふふっ?|はぁ|はあ+)"
    r"[!！?？…ー〜っッ。、]*$"
)

PURE_KATAKANA_PEEK_RE = re.compile(r"^[0-9０-９\u30a0-\u30ffー・\s!！?？…]+$")
MUSIC_VOWEL_STUB_PEEK_RE = re.compile(r"^[あいうえおアイウエオんンー〜っッ!！?？…]+$")

NON_JA_GARBAGE_RE = re.compile(r"[\u0400-\u04ff\uac00-\ud7af\u0e00-\u0e7f\u0600-\u06ff]")
PROMPT_LIST_SPLIT_RE = re.compile(r"[、,，・\s]+")


def is_prompt_word_list_hallucination(text: str, prompt_words=None) -> bool:
    """Detecta listas de palabras separadas por comas/espacios (fuga de initial_prompt en música)."""
    if not text:
        return False
    s = str(text).strip()
    if not s:
        return False
    tokens = [t for t in PROMPT_LIST_SPLIT_RE.split(s.strip("、,，・。！？!? ")) if t]
    if len(tokens) < 3:
        return False
    prompt_set = {str(w).strip() for w in (prompt_words or []) if str(w).strip()}
    if prompt_set:
        matches = sum(1 for t in tokens if t in prompt_set)
        if matches >= max(3, int(len(tokens) * 0.6)) or (len(tokens) == 3 and matches == 3):
            return True
    if (
        len(tokens) >= 4
        and max(len(t) for t in tokens) <= 4
        and (sum(len(t) for t in tokens) / float(len(tokens))) <= 2.5
        and not s.rstrip().endswith(("。", "！", "？", "!", "?"))
    ):
        return True
    return False


def normalize_anime_subtitle_ja(
    raw_text: str,
    avg_logprob: float = 0.0,
    no_speech_prob: float = 0.0,
) -> str:
    """
    Convierte eventos de anime (risa, asombro, grito, suspiro) en expresiones kana naturales
    y descarta alucinaciones/palabras inexistentes provocadas por música o efectos.
    """
    if not raw_text:
        return ""
    s = raw_text.strip()
    if not s:
        return ""

    # Descartar de inmediato líneas musicales/cantadas marcadas con ♪ o ♫
    if "♪" in s or "♫" in s:
        return ""

    # Mapear etiquetas acústicas de Whisper a expresiones anime en kana ANTES de limpiar corchetes
    tag_replacements = [
        (r"[\(\[（【]\s*(?:音楽|歌|ミュージック|bgm|music|singing|song|applause|拍手|無音|silence)\s*[\)\]）】]", " "),
        (r"[\(\[（【]\s*(?:くすくす|chuckle|giggle)\s*[\)\]）】]", " ふふっ "),
        (r"[\(\[（【]\s*(?:笑い|笑|大笑い|laughter|laughing|laughs?)\s*[\)\]）】]", " あはは！ "),
        (r"[\(\[（【]\s*(?:驚き|叫び声|悲鳴|叫び|gasp|scream|screaming|shout)\s*[\)\]）】]", " ああああ！ "),
        (r"[\(\[（【]\s*(?:ため息|溜め息|sigh|sighs?)\s*[\)\]）】]", " はぁ… "),
    ]
    had_mapped_expr = False
    for pat, repl in tag_replacements:
        if re.search(pat, s, flags=re.IGNORECASE):
            if repl.strip():
                had_mapped_expr = True
            s = re.sub(pat, repl, s, flags=re.IGNORECASE)

    # Limpiar cualquier otro corchete residual o símbolo musical
    s = BRACKET_TAG_RE.sub(" ", s)
    s = re.sub(r"[♪♫🎵🎶]+", " ", s)
    s = re.sub(r"\s+", "", s).strip("、。,.・")
    if not s or ONLY_PUNCT_RE.match(s):
        return ""
    if PROLONGED_SOKUON_ONLY_RE.match(s):
        return ""

    # Rechazar idiomas extraños (cirílico, hangul, tailandés, árabe o latin suelto en anime JP)
    if NON_JA_GARBAGE_RE.search(s):
        return ""
    if re.search(r"[A-Za-z]{2,}", s):
        return ""
    if not re.search(r"[\u3040-\u30ff\u4e00-\u9faf]", s):
        return ""

    low_s = s.lower()
    for bad in ANIME_MUSIC_ONLY_SUBSTRINGS:
        if bad in low_s:
            return ""
    for sub in HALLUCINATION_SUBSTRINGS:
        if sub in low_s:
            return ""
    for leak in PROMPT_LEAK_SUBSTRINGS:
        if leak in low_s:
            return ""

    # Normalizar expresiones anime en kana (topes naturales, sin bucles infinitos)
    s = re.sub(r"あ{3,}|ア{3,}", "ああああ！", s)
    s = re.sub(r"え{3,}|エ{3,}", "えええ！？", s)
    s = re.sub(r"お{3,}|オ{3,}", "おおお！", s)
    s = re.sub(r"うわあ+|ウワア+", "うわああ！", s)
    s = re.sub(r"わあ{2,}|ワア{2,}", "わああ！", s)
    s = re.sub(r"きゃあ+|キャア+", "きゃああ！", s)
    s = re.sub(r"ぎゃあ+|ギャア+", "ぎゃああ！", s)
    s = re.sub(r"あは{2,}|(?:あは){2,}|アハ{2,}|(?:アハ){2,}", "あはは！", s)
    s = re.sub(r"は{3,}|ハ{3,}", "ははは！", s)
    s = re.sub(r"ふ{3,}|フ{3,}", "ふふふ", s)
    s = re.sub(r"へ{3,}|ヘ{3,}", "へへへ", s)
    s = re.sub(r"(?:わは){2,}", "わはは！", s)
    s = re.sub(r"(?:きゃは){2,}", "きゃはは！", s)
    if s == "はっ":
        s = "はっ！"
    elif s == "えっ":
        s = "えっ！？"
    elif s == "あっ":
        s = "あっ！"

    # Normalizar signos repetidos
    s = re.sub(r"！{2,}", "！", s)
    s = re.sub(r"？{2,}", "？", s)
    s = re.sub(r"！？+", "！？", s)

    is_expr = had_mapped_expr or bool(ANIME_EXPRESSIVE_RE.match(s))

    # Rechazar bucles de alucinación (misma secuencia de 2+ chars repetida 3+ veces seguidas)
    if not is_expr and re.search(r"(.{2,6}?)\1{2,}", s):
        return ""
    # Rechazar un mismo kana no expresivo repetido 5+ veces (ej. ててててて / ののののの)
    if not is_expr and re.search(r"([^あえおアエオはふへハフヘ!！?？ー])\1{4,}", s):
        return ""

    # Rechazar alucinación tipo ensalada de kanji/katakana sin gramática hiragana a baja confianza
    has_hiragana = bool(re.search(r"[\u3040-\u309f]", s))
    if not is_expr:
        if avg_logprob < -0.78 and not has_hiragana:
            return ""
        if avg_logprob < -0.65 and re.search(r"[\u4e00-\u9faf]{6,}", s):
            return ""
        if len(s) == 1 and avg_logprob < -0.55:
            return ""
        if no_speech_prob >= 0.55:
            return ""

    return s


def clean_transcript(text: str, max_no_speech_prob: float = 0.0) -> str:
    if not text:
        return ""
    cleaned = BRACKET_TAG_RE.sub(" ", text)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned or ONLY_PUNCT_RE.match(cleaned):
        return ""
    if not HAS_WORD_CHAR_RE.search(cleaned):
        return ""

    low = cleaned.lower().strip(" .!?,;:¡¿。、！？…")
    if not low or low in HALLUCINATION_ALWAYS_EXACT:
        return ""
    if max_no_speech_prob >= 0.45 and low in HALLUCINATION_LOW_CONF_EXACT:
        return ""
    for sub in HALLUCINATION_SUBSTRINGS:
        if sub in low:
            return ""
    for leak in PROMPT_LEAK_SUBSTRINGS:
        if leak in low:
            return ""
    return cleaned


def build_initial_prompt(lang: str, deck_words_ja) -> str:
    if lang == "ja":
        base = "日本語の会話練習。こんにちは、ありがとうございます、はい、いいえ。"
        words = [
            str(w).strip()
            for w in (deck_words_ja or [])
            if str(w).strip() and len(str(w).strip()) <= 16
        ][:35]
        if words:
            return base + "単語：" + "、".join(words)
        return base
    return (
        "Conversación en español sobre aprender japonés: "
        "hola, gracias, palabra, frase, mazo, kanji, hiragana, katakana, pronunciación."
    )


def build_subtitle_prompt(deck_words_ja, context_words=None, recent_lines=None) -> str:
    """
    Construye un initial_prompt compacto (<= 190 chars) específico para subtítulos de video JP:
    prioriza palabras clave visuales de la pantalla (título, personajes, texto visible),
    últimas 1-2 líneas confirmadas del diálogo y palabras prioritarias del mazo.
    """
    header = "日本語の動画字幕。"
    parts = [header]
    used_len = len(header)

    seen_words = set()
    ctx_words = []
    for raw_w in (context_words or []):
        w = str(raw_w or "").strip()
        if not w or len(w) > 20 or w in seen_words:
            continue
        seen_words.add(w)
        ctx_words.append(w)
        if len(ctx_words) >= 20:
            break

    if ctx_words:
        prefix = "動画の文脈："
        chunk = prefix + "、".join(ctx_words)
        if used_len + len(chunk) + 1 <= 190:
            parts.append(chunk + "。")
            used_len += len(chunk) + 1
        else:
            fitted = []
            cur = len(prefix) + 1
            for w in ctx_words:
                if used_len + cur + len(w) + 1 > 160:
                    break
                fitted.append(w)
                cur += len(w) + 1
            if fitted:
                piece = prefix + "、".join(fitted) + "。"
                parts.append(piece)
                used_len += len(piece)

    tail_lines = []
    for raw_l in (recent_lines or [])[-2:]:
        line_s = str(raw_l or "").strip().replace("\n", " ")[:40]
        if line_s:
            tail_lines.append(line_s)
    if tail_lines:
        for ln in tail_lines:
            ln_clean = ln if ln.endswith(("。", "！", "？", "!", "?")) else ln + "。"
            if used_len + len(ln_clean) <= 188:
                parts.append(ln_clean)
                used_len += len(ln_clean)

    deck_fitted = []
    deck_prefix = "単語："
    for raw_w in (deck_words_ja or [])[:15]:
        w = str(raw_w or "").strip()
        if not w or len(w) > 16 or w in seen_words:
            continue
        add_len = len(w) + (1 if deck_fitted else len(deck_prefix))
        if used_len + add_len > 190:
            break
        seen_words.add(w)
        deck_fitted.append(w)
        used_len += add_len
    if deck_fitted:
        parts.append(deck_prefix + "、".join(deck_fitted))

    return "".join(parts)[:190]


KANA_LIVE_PROMPT = ""

