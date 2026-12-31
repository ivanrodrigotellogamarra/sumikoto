#!/usr/bin/env python3
"""
SUMIKOTO — Worker local persistente de voz con Silero VAD ONNX + MLX Audio / MLX Whisper / ONNX ASR / faster-whisper.
- Soporta 13 modos seleccionables en caliente (cmd: "set_config") enfocados en ES + JP:
    auto            -> selector automático según hardware, RAM, caché e idioma
    cohere_nano     -> Cohere Transcribe 2 Nano (JA + ES · ~540 MB · MLX Audio)
    cohere          -> Cohere Transcribe 2 2B (JA + ES · ~2.45 GB · MLX Audio)
    qwen3_asr       -> Qwen3-ASR 0.6B 8-bit (JA + ES · ~964 MB · MLX Audio)
    qwen3_asr_large -> Qwen3-ASR 1.7B 4-bit (JA + ES · ~1.53 GB · MLX Audio)
    voxtral         -> Voxtral Mini 4B Realtime 4-bit (JA + ES · ~3.0 GB RAM · MLX Audio)
    anime_whisper   -> Anime-Whisper (especialista JP anime/juegos + auxiliar ES)
    kotoba          -> kotoba-whisper-v2.0 (especialista JP + auxiliar ES/JP)
    parakeet_es     -> Parakeet TDT 0.6B v3 (ES ultrarrápido ONNX + auxiliar JP)
    turbo           -> large-v3-turbo (ES/JP · MLX GPU q4 en Apple Silicon)
    medium          -> small (ES/JP equilibrado)
    fast            -> base (ES/JP ligero)
    deep            -> medium / large-v3-turbo fp16 (ES/JP profunda)
- Recibe las palabras prioritarias del mazo activo para guiar a Whisper (initial_prompt).
- Ignora ruido de fondo, música, golpes e idiomas distintos de español o japonés.
- Confirmación de prefijo estable LocalAgreement-2 para subtítulos en vivo.
"""

import base64
from collections import deque
import contextlib
import gc
import importlib.util
import io
import json
import os
import platform
import re
import sys
import tempfile
import threading
import time
import wave

if sys.platform == "win32":
    # Evita bloqueos de hf_xet (huggingface_hub 2.x) y avisos de symlinks en Windows
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import numpy as np

# Forzar UTF-8 sin buffering en stdin/stdout

_WORKER_DIR = os.path.dirname(os.path.abspath(__file__))
if _WORKER_DIR not in sys.path:
    sys.path.insert(0, _WORKER_DIR)

from stt.adapters import (
    CustomOnnxAsrAdapter,
    MlxAudioAsrAdapter,
    MlxWhisperAdapter,
    OnnxAsrAdapter,
    SimpleSegment,
    TransformersAsrAdapter,
    _detect_ct2_device_and_compute,
    _detect_transformers_device,
    _get_onnx_preferred_providers,
)
from stt.audio_dsp import (
    ECHO_NORM_KEEP_RE,
    SAMPLE_RATE,
    SystemAudioRefBuffer,
    _compute_short_ct2_frames,
    _stft_log_and_vocal,
    compute_chunk_vad_prob,
    compute_max_new_tokens,
    compute_multiband_echo_score,
    compute_text_overlap_ratio,
    decode_any_audio_to_16k_float32,
    decode_pcm16_b64_to_float32,
    decode_wav_to_16k_float32,
    is_likely_music_audio,
    is_pc_audio_echo,
    matches_recent_sub_text,
    normalize_echo_text,
    prepare_clean_speech_audio,
    trim_audio_silence,
)
from stt.model_inspect import (
    _compute_local_path_size_bytes,
    _dir_has_ext,
    _looks_like_local_model_ref,
    _read_model_config_architecture,
    detect_custom_model_tier,
    inspect_custom_model_metadata,
    resolve_bundled_model_dir,
)
from stt.text_filters import (
    ANIME_EXPRESSIVE_RE,
    ANIME_MUSIC_ONLY_SUBSTRINGS,
    BRACKET_TAG_RE,
    HALLUCINATION_ALWAYS_EXACT,
    HALLUCINATION_LOW_CONF_EXACT,
    HALLUCINATION_SUBSTRINGS,
    HAS_WORD_CHAR_RE,
    KANA_LIVE_PROMPT,
    MUSIC_VOWEL_STUB_PEEK_RE,
    NON_JA_GARBAGE_RE,
    ONLY_PUNCT_RE,
    PROMPT_LEAK_SUBSTRINGS,
    PROMPT_LIST_SPLIT_RE,
    PURE_KATAKANA_PEEK_RE,
    LocalAgreementBuffer,
    _longest_common_prefix,
    build_initial_prompt,
    build_subtitle_prompt,
    clean_transcript,
    is_prompt_word_list_hallucination,
    normalize_anime_subtitle_ja,
    normalize_model_lang,
)
try:
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", write_through=True)
except Exception:
    pass

if sys.platform == "darwin" and platform.machine().lower() in ("arm64", "aarch64"):
    CPU_THREADS = min(4, max(2, (os.cpu_count() or 4) // 2))
else:
    CPU_THREADS = min(8, max(2, os.cpu_count() or 4))

QUALITY_TO_MODEL = {
    "fast": "base",
    "medium": "small",
    "turbo": "deepdml/faster-whisper-large-v3-turbo-ct2",
    "kotoba": "kotoba-tech/kotoba-whisper-v2.0-faster",
    "anime_whisper": "quantumcookie/anime-whisper-ct2-int8",
    "cohere_nano": "deepdml/faster-whisper-large-v3-turbo-ct2",
    "cohere": "medium",
    "qwen3_asr": "deepdml/faster-whisper-large-v3-turbo-ct2",
    "qwen3_asr_large": "medium",
    "voxtral": "deepdml/faster-whisper-large-v3-turbo-ct2",
    "parakeet_es": "small",
    "deep": "medium",
}

MLX_QUALITY_TO_MODEL = {
    "fast": "mlx-community/whisper-base-mlx",
    "medium": "mlx-community/whisper-small-mlx",
    "turbo": "mlx-community/whisper-large-v3-turbo-q4",
    "kotoba": "kaiinui/kotoba-whisper-v2.0-mlx",
    "anime_whisper": "imeipopo18/anime-whisper-mlx",
    "deep": "mlx-community/whisper-large-v3-turbo",
}

MLX_AUDIO_QUALITY_TO_SPEC = {
    "cohere_nano": {
        "repo": "mlx-community/cohere-transcribe-2.0-nano-8bit",
        "family": "cohere_asr_v2",
    },
    "cohere": {
        "repo": "mlx-community/cohere-transcribe-2.0-8bit",
        "family": "cohere_asr_v2",
    },
    "qwen3_asr": {
        "repo": "mlx-community/Qwen3-ASR-0.6B-8bit",
        "family": "qwen3_asr",
    },
    "qwen3_asr_large": {
        "repo": "mlx-community/Qwen3-ASR-1.7B-4bit",
        "family": "qwen3_asr",
    },
    "voxtral": {
        "repo": "mlx-community/Voxtral-Mini-4B-Realtime-2602-4bit",
        "family": "voxtral_realtime",
    },
}

ONNX_ASR_QUALITY_TO_SPEC = {
    "parakeet_es": {
        "model": "nemo-parakeet-tdt-0.6b-v3",
        "repo": "istupakov/parakeet-tdt-0.6b-v3-onnx",
        "quantization": "int8",
        "check_file": "encoder-model.int8.onnx",
        "spanish_only": True,
        "native_auto_lang": False,
        "family": "parakeet",
    },
    "cohere_nano": {
        "model": "istupakov/cohere-transcribe-2.0-nano-onnx",
        "repo": "istupakov/cohere-transcribe-2.0-nano-onnx",
        "quantization": "int8",
        "check_file": "encoder-model.int8.onnx",
        "spanish_only": False,
        "native_auto_lang": True,
        "family": "cohere_asr_v2",
        "requires_module": "onnx_asr.models.cohere",
    },
    "qwen3_asr": {
        "model": "istupakov/qwen3-asr-0.6b-onnx",
        "repo": "istupakov/qwen3-asr-0.6b-onnx",
        "quantization": "int8",
        "check_file": "encoder-model.int8.onnx",
        "spanish_only": False,
        "native_auto_lang": True,
        "family": "qwen3_asr",
        "requires_module": "onnx_asr.models.qwen",
    },
}

ALL_STT_QUALITIES = {"auto"} | set(QUALITY_TO_MODEL.keys())
JAPANESE_ONLY_QUALITIES = {"kotoba", "anime_whisper"}
SPANISH_ONLY_QUALITIES = {"parakeet_es"}
NATIVE_AUTO_LANG_QUALITIES = {
    "cohere_nano",
    "cohere",
    "qwen3_asr",
    "qwen3_asr_large",
    "voxtral",
}
HEAVY_ON_8GB_QUALITIES = {"voxtral", "cohere", "qwen3_asr_large"}

QUALITY_DISPLAY_LABELS = {
    "cohere_nano": "Cohere 2 Nano",
    "cohere": "Cohere 2 (2B)",
    "qwen3_asr": "Qwen3-ASR 0.6B",
    "qwen3_asr_large": "Qwen3-ASR 1.7B",
    "voxtral": "Voxtral 4B RT",
    "anime_whisper": "Anime-Whisper",
    "kotoba": "Kotoba v2.0",
    "parakeet_es": "Parakeet TDT 0.6B",
    "turbo": "Large v3 Turbo",
    "medium": "Whisper Small",
    "fast": "Whisper Base",
    "deep": "Whisper Medium",
}

_MLX_AVAILABLE_CACHE = None
_MLX_AUDIO_AVAILABLE_CACHE = None
_ONNX_ASR_AVAILABLE_CACHE = None
_ONNX_ASR_QUALITIES_CACHE = None
_TRANSFORMERS_ASR_AVAILABLE_CACHE = None


def _is_apple_silicon() -> bool:
    return sys.platform == "darwin" and platform.machine().lower() in ("arm64", "aarch64")


def has_mlx_whisper() -> bool:
    """Devuelve True solo en Apple Silicon (macOS arm64) cuando mlx-whisper está instalado."""
    global _MLX_AVAILABLE_CACHE
    if _MLX_AVAILABLE_CACHE is not None:
        return _MLX_AVAILABLE_CACHE
    if not _is_apple_silicon():
        _MLX_AVAILABLE_CACHE = False
        return False
    try:
        import mlx_whisper  # noqa: F401

        _MLX_AVAILABLE_CACHE = True
    except Exception:
        _MLX_AVAILABLE_CACHE = False
    return _MLX_AVAILABLE_CACHE


def has_mlx_audio() -> bool:
    """Devuelve True solo en Apple Silicon cuando mlx-audio STT está instalado."""
    global _MLX_AUDIO_AVAILABLE_CACHE
    if _MLX_AUDIO_AVAILABLE_CACHE is not None:
        return _MLX_AUDIO_AVAILABLE_CACHE
    if not _is_apple_silicon():
        _MLX_AUDIO_AVAILABLE_CACHE = False
        return False
    try:
        import mlx_audio.stt  # noqa: F401

        _MLX_AUDIO_AVAILABLE_CACHE = True
    except Exception:
        _MLX_AUDIO_AVAILABLE_CACHE = False
    return _MLX_AUDIO_AVAILABLE_CACHE


def has_onnx_asr() -> bool:
    """Devuelve True cuando onnx-asr está instalado (CPU rápido para Parakeet/Cohere/Qwen3)."""
    global _ONNX_ASR_AVAILABLE_CACHE
    if _ONNX_ASR_AVAILABLE_CACHE is not None:
        return _ONNX_ASR_AVAILABLE_CACHE
    try:
        import onnx_asr  # noqa: F401

        _ONNX_ASR_AVAILABLE_CACHE = True
    except Exception:
        _ONNX_ASR_AVAILABLE_CACHE = False
    return _ONNX_ASR_AVAILABLE_CACHE


def get_supported_onnx_qualities(has_onnx_asr_rt=None) -> set:
    """Devuelve el conjunto de modos ONNX ASR realmente soportados por la versión instalada de onnx-asr."""
    global _ONNX_ASR_QUALITIES_CACHE
    use_cache = has_onnx_asr_rt is None
    if use_cache and _ONNX_ASR_QUALITIES_CACHE is not None:
        return set(_ONNX_ASR_QUALITIES_CACHE)
    enabled = has_onnx_asr() if has_onnx_asr_rt is None else bool(has_onnx_asr_rt)
    if not enabled:
        if use_cache:
            _ONNX_ASR_QUALITIES_CACHE = set()
        return set()
    supported = set()
    for q, spec in ONNX_ASR_QUALITY_TO_SPEC.items():
        req_mod = spec.get("requires_module")
        if req_mod:
            try:
                if importlib.util.find_spec(req_mod) is not None:
                    supported.add(q)
            except Exception:
                continue
        else:
            supported.add(q)
    if use_cache:
        _ONNX_ASR_QUALITIES_CACHE = set(supported)
    return supported


def has_transformers_asr() -> bool:
    """Devuelve True cuando transformers + torch están disponibles para ASR genérico."""
    global _TRANSFORMERS_ASR_AVAILABLE_CACHE
    if _TRANSFORMERS_ASR_AVAILABLE_CACHE is not None:
        return _TRANSFORMERS_ASR_AVAILABLE_CACHE
    try:
        import torch  # noqa: F401
        import transformers  # noqa: F401

        _TRANSFORMERS_ASR_AVAILABLE_CACHE = True
    except Exception:
        _TRANSFORMERS_ASR_AVAILABLE_CACHE = False
    return _TRANSFORMERS_ASR_AVAILABLE_CACHE


def get_system_ram_gb() -> float:
    """Obtiene la RAM física total en GB de forma segura en Windows/macOS/Linux (fallback 8.0 GB)."""
    try:
        if sys.platform == "win32":
            import ctypes

            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
                if stat.ullTotalPhys > 0:
                    return round(float(stat.ullTotalPhys) / float(1024 ** 3), 2)
        elif hasattr(os, "sysconf"):
            pages = os.sysconf("SC_PHYS_PAGES")
            page_size = os.sysconf("SC_PAGE_SIZE")
            if pages > 0 and page_size > 0:
                return round((float(pages) * float(page_size)) / float(1024 ** 3), 2)
    except Exception:
        pass
    return 8.0


def clear_mlx_memory():
    """Libera caché de memoria unificada Metal si mlx.core ya fue importado."""
    mx = sys.modules.get("mlx.core")
    if mx is None:
        return
    try:
        if hasattr(mx, "clear_cache"):
            mx.clear_cache()
        elif hasattr(mx, "metal") and hasattr(mx.metal, "clear_cache"):
            mx.metal.clear_cache()
    except Exception:
        pass


def _hf_repo_cached(repo_id: str) -> bool:
    if not repo_id or "/" not in repo_id:
        return False
    hf_home = os.environ.get("HF_HOME", "").strip()
    if hf_home:
        hub_dir = os.path.join(hf_home, "hub")
    else:
        hub_dir = os.path.join(os.path.expanduser("~"), ".cache", "huggingface", "hub")
    cache_dir = os.path.join(hub_dir, "models--" + repo_id.replace("/", "--"), "snapshots")
    if not os.path.isdir(cache_dir):
        return False
    try:
        return any(os.path.isdir(os.path.join(cache_dir, d)) for d in os.listdir(cache_dir))
    except Exception:
        return False


def detect_cached_qualities() -> set:
    """Detecta qué modelos ya están descargados en la caché local de Hugging Face sin red."""
    cached = set()
    for q, spec in MLX_AUDIO_QUALITY_TO_SPEC.items():
        if _hf_repo_cached(spec["repo"]):
            cached.add(q)
    for q, repo in MLX_QUALITY_TO_MODEL.items():
        if _hf_repo_cached(repo):
            cached.add(q)
    for q, spec in ONNX_ASR_QUALITY_TO_SPEC.items():
        if _hf_repo_cached(spec["repo"]):
            cached.add(q)
    for q, model_name in QUALITY_TO_MODEL.items():
        if q in MLX_AUDIO_QUALITY_TO_SPEC or q in ONNX_ASR_QUALITY_TO_SPEC:
            continue
        if resolve_bundled_model_dir(model_name):
            cached.add(q)
        elif "/" in model_name and _hf_repo_cached(model_name):
            cached.add(q)
        elif "/" not in model_name:
            if _hf_repo_cached(f"Systran/faster-whisper-{model_name}"):
                cached.add(q)
    return cached


def resolve_effective_quality(
    quality: str,
    has_mlx_audio_rt: bool = False,
    has_onnx_asr_rt: bool = False,
    has_mlx: bool = False,
    onnx_qualities=None,
):
    """Mapea modelos exclusivos de MLX/ONNX a su fallback real en Windows/CPU sin engañar a la UI."""
    eff_onnx = (
        set(onnx_qualities)
        if onnx_qualities is not None
        else ({"parakeet_es"} if has_onnx_asr_rt else set())
    )
    if quality in MLX_AUDIO_QUALITY_TO_SPEC and not has_mlx_audio_rt:
        if quality in eff_onnx:
            return quality, ""
        if has_mlx:
            fallback_q = "deep" if quality in ("cohere", "qwen3_asr_large") else "turbo"
        else:
            # En Windows/Linux CPU, large-v3-turbo es ~5.6× más lento que tiempo real; usar small (medium)
            fallback_q = "medium"
        return fallback_q, "Solo Mac MLX"
    if quality == "parakeet_es" and ("parakeet_es" not in eff_onnx) and not has_mlx_audio_rt:
        return "medium", "Requiere onnx-asr"
    return quality, ""


def resolve_auto_quality(
    hint_lang: str = "mixed",
    has_mlx: bool = False,
    has_mlx_audio_rt: bool = False,
    has_onnx_asr_rt: bool = False,
    ram_gb: float = 8.0,
    cached_qualities=None,
    onnx_qualities=None,
):
    """Selector determinista para el modo 'auto': seguro en 8 GB RAM y enfocado en ES + JP."""
    cached = set(cached_qualities or ())
    allow_heavy = float(ram_gb) > 12.0
    mode = str(hint_lang or "mixed")
    eff_onnx = (
        set(onnx_qualities)
        if onnx_qualities is not None
        else ({"parakeet_es"} if has_onnx_asr_rt else set())
    )

    def _allowed(q: str) -> bool:
        if q in HEAVY_ON_8GB_QUALITIES and not allow_heavy:
            return False
        if q in MLX_AUDIO_QUALITY_TO_SPEC and not has_mlx_audio_rt and q not in eff_onnx:
            return False
        if (
            q in ONNX_ASR_QUALITY_TO_SPEC
            and q not in MLX_AUDIO_QUALITY_TO_SPEC
            and q not in eff_onnx
        ):
            return False
        # En CPU (Windows/Linux sin MLX), evitar turbo/deep en auto para mantener tiempo real
        if not has_mlx and q in ("turbo", "deep"):
            return False
        return True

    if mode == "jp_only":
        order = [
            "anime_whisper",
            "kotoba",
            "qwen3_asr_large",
            "cohere",
            "qwen3_asr",
            "cohere_nano",
            "turbo",
            "medium",
            "fast",
        ]
        default_pick = "kotoba" if has_mlx else ("anime_whisper" if "anime_whisper" in cached else "medium")
    elif mode == "es_only":
        order = [
            "parakeet_es",
            "cohere_nano",
            "cohere",
            "qwen3_asr_large",
            "turbo",
            "qwen3_asr",
            "medium",
            "fast",
        ]
        if has_onnx_asr_rt:
            default_pick = "parakeet_es"
        elif has_mlx_audio_rt:
            default_pick = "cohere_nano"
        elif has_mlx:
            default_pick = "turbo"
        else:
            default_pick = "medium"
    else:
        order = [
            "cohere_nano",
            "qwen3_asr_large",
            "cohere",
            "qwen3_asr",
            "turbo",
            "medium",
            "fast",
        ]
        if has_mlx_audio_rt:
            default_pick = "cohere_nano"
        elif has_mlx:
            default_pick = "turbo"
        else:
            default_pick = "medium"

    for cand in order:
        if cand in cached and _allowed(cand):
            label = QUALITY_DISPLAY_LABELS.get(cand, cand)
            return cand, f"Auto → {label} (en caché)"

    if _allowed(default_pick):
        label = QUALITY_DISPLAY_LABELS.get(default_pick, default_pick)
        return default_pick, f"Auto → {label}"
    return "medium", "Auto → Whisper Small"


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def _transcribe_short_ct2_fast(
    wm,
    audio_f32: np.ndarray,
    language: str,
    initial_prompt,
    is_peek: bool = False,
    max_new_tokens: int = 96,
    force_without_timestamps: bool = False,
):
    """Decodifica audio corto (<= 10 s) en CTranslate2 evitando el padding fijo de 30 s (~7x-12x más rápido)."""
    if audio_f32.size == 0 or audio_f32.size > SAMPLE_RATE * 10:
        return None
    if not (
        hasattr(wm, "feature_extractor")
        and hasattr(wm, "encode")
        and hasattr(wm, "model")
        and hasattr(wm, "hf_tokenizer")
        and hasattr(wm, "get_prompt")
    ):
        return None
    try:
        from faster_whisper.tokenizer import Tokenizer
        from faster_whisper.transcribe import pad_or_trim

        feat = wm.feature_extractor(audio_f32)
        if feat is None or getattr(feat, "ndim", 0) != 2:
            return None
        n_mels = int(feat.shape[0])
        nf = _compute_short_ct2_frames(int(feat.shape[-1]), n_mels)
        if nf >= 2950:
            return None

        f_pad = pad_or_trim(feat, nf)
        lang_code = language if language in ("ja", "es") else "ja"
        tok = Tokenizer(
            wm.hf_tokenizer,
            bool(wm.model.is_multilingual),
            task="transcribe",
            language=lang_code,
        )
        # En peeks de modelos 80-mel (tiny/base/small) sin timestamps evitamos bucles multi-segmento en el padding;
        # en finales (is_peek=False) conservamos timestamps salvo en modelos destilados (kotoba/anime).
        without_ts = bool(force_without_timestamps) or (bool(is_peek) and n_mels < 128)
        prev_tokens = (
            tok.encode(" " + str(initial_prompt).strip())
            if (initial_prompt and str(initial_prompt).strip())
            else []
        )
        prompt = wm.get_prompt(
            tok,
            prev_tokens,
            without_timestamps=without_ts,
            prefix=None,
        )
        enc = wm.encode(f_pad)
        max_len = min(448, len(prompt) + max(24, int(max_new_tokens)))
        res = wm.model.generate(
            enc,
            [prompt],
            beam_size=1 if is_peek else 2,
            max_length=max_len,
            repetition_penalty=1.08,
            no_repeat_ngram_size=4,
            suppress_blank=True,
            suppress_tokens=[-1],
            return_no_speech_prob=True,
            return_scores=True,
        )[0]
        raw_ids = list(res.sequences_ids[0]) if res.sequences_ids else []
        ts_begin = int(getattr(tok, "timestamp_begin", 50364))
        ids = [tid for tid in raw_ids if tid < ts_begin]
        txt = tok.decode(ids).strip()
        if "\ufffd" in txt:
            txt = txt.split("\ufffd", 1)[0].strip()
        nsp = float(getattr(res, "no_speech_prob", 0.0) or 0.0)
        scores = getattr(res, "scores", None)
        score = float(scores[0] or 0.0) if scores else 0.0
        avg_lp = score / float(max(1, len(raw_ids) + 1))
        segs = [SimpleSegment(txt, avg_logprob=avg_lp, no_speech_prob=nsp)] if txt else []
        return segs, {"language": lang_code, "engine": "faster-whisper"}
    except Exception:
        return None


def transcribe_es_ja(
    wm,
    fw_vad,
    audio_f32: np.ndarray,
    hint_lang: str = "mixed",
    deck_words_ja=None,
    is_peek: bool = False,
    force_lang: str = "",
    screen_context_words=None,
    screen_recent_lines=None,
    max_agc_gain: float = 8.0,
    es_helper_wm=None,
    jp_helper_wm=None,
    locked_lang: str = "",
    skip_vad: bool = False,
    fast_audio_clean: bool = False,
    allow_vocal_over_music: bool = False,
    session_music_active: bool = False,
):
    t0 = time.perf_counter()
    if audio_f32.size == 0:
        return {"ok": True, "text": "", "ignored": True, "reason": "empty_audio", "ms": 0}

    dur = float(audio_f32.size) / float(SAMPLE_RATE)
    rms = float(np.sqrt(np.mean(audio_f32 * audio_f32)))
    if dur < 0.20 or rms < 0.0010:
        return {
            "ok": True,
            "text": "",
            "ignored": True,
            "reason": "too_quiet",
            "ms": int((time.perf_counter() - t0) * 1000),
        }

    cleaned_audio = prepare_clean_speech_audio(
        audio_f32,
        SAMPLE_RATE,
        max_agc_gain=max_agc_gain,
        apply_preemphasis=(force_lang != "ja"),
        fast_mode=fast_audio_clean,
    )

    if (force_lang == "ja" and is_peek) or skip_vad:
        if cleaned_audio.size < 1600:
            return {
                "ok": True,
                "text": "",
                "ignored": True,
                "reason": "no_speech_vad",
                "ms": int((time.perf_counter() - t0) * 1000),
            }
        speech_audio = cleaned_audio
    else:
        if force_lang == "ja":
            if session_music_active:
                vad_opts = fw_vad.VadOptions(
                    threshold=0.54,
                    min_speech_duration_ms=240,
                    min_silence_duration_ms=300,
                    speech_pad_ms=300,
                )
            else:
                vad_opts = fw_vad.VadOptions(
                    threshold=0.28,
                    min_speech_duration_ms=130,
                    min_silence_duration_ms=300,
                    speech_pad_ms=300,
                )
        else:
            vad_opts = fw_vad.VadOptions(
                threshold=0.22,
                min_speech_duration_ms=95,
                min_silence_duration_ms=420,
                speech_pad_ms=300,
            )
        ts = fw_vad.get_speech_timestamps(cleaned_audio, vad_opts)
        if not ts:
            return {
                "ok": True,
                "text": "",
                "ignored": True,
                "reason": "no_speech_vad",
                "ms": int((time.perf_counter() - t0) * 1000),
            }

        if (
            force_lang == "ja"
            and cleaned_audio.size <= SAMPLE_RATE * 7
            and isinstance(ts[0], dict)
            and "start" in ts[0]
            and "end" in ts[-1]
        ):
            # StreamSession ya segmentó el turno con VAD; conservar el audio completo evita amputar la 1.ª sílaba.
            speech_audio = cleaned_audio
        else:
            collected = fw_vad.collect_chunks(cleaned_audio, ts)
            if isinstance(collected, tuple):
                collected = collected[0]
            if isinstance(collected, list):
                speech_audio = (
                    np.concatenate(collected).astype(np.float32)
                    if collected
                    else np.zeros((0,), dtype=np.float32)
                )
            else:
                speech_audio = np.asarray(collected, dtype=np.float32)

        if speech_audio.size < 1600:
            return {
                "ok": True,
                "text": "",
                "ignored": True,
                "reason": "no_speech_vad",
                "ms": int((time.perf_counter() - t0) * 1000),
            }

    speech_audio = trim_audio_silence(speech_audio, SAMPLE_RATE)

    native_auto_lang = bool(getattr(wm, "native_auto_lang", False))
    is_spanish_only = bool(getattr(wm, "spanish_only", False))
    is_japanese_only = bool(getattr(wm, "japanese_only", False))

    if force_lang == "ja" or is_japanese_only:
        chosen = "ja"
        p_ja = 1.0
        p_es = 0.0
        top_prob_f = 1.0
    elif is_spanish_only:
        chosen = "es"
        p_es = 1.0
        p_ja = 0.0
        top_prob_f = 1.0
    elif native_auto_lang:
        if locked_lang in ("es", "ja"):
            chosen = locked_lang
            p_es = 1.0 if locked_lang == "es" else 0.0
            p_ja = 1.0 if locked_lang == "ja" else 0.0
            top_prob_f = 1.0
        else:
            # Cohere 2 / Qwen3-ASR / Voxtral detectan ES/JA nativamente en la misma pasada.
            chosen = ""
            p_es = 0.5
            p_ja = 0.5
            top_prob_f = 0.5
    elif locked_lang in ("es", "ja"):
        chosen = locked_lang
        p_es = 1.0 if locked_lang == "es" else 0.0
        p_ja = 1.0 if locked_lang == "ja" else 0.0
        top_prob_f = 1.0
    elif is_peek and hint_lang in ("es_only", "jp_only"):
        chosen = "ja" if hint_lang == "jp_only" else "es"
        p_es = 1.0 if chosen == "es" else 0.0
        p_ja = 1.0 if chosen == "ja" else 0.0
        top_prob_f = 1.0
    else:
        detect_wm = wm
        top_lang, top_prob, all_probs = detect_wm.detect_language(speech_audio)
        prob_map = dict(all_probs) if all_probs else {}
        p_es = float(prob_map.get("es", 0.0))
        p_ja = float(prob_map.get("ja", 0.0))
        top_lang_s = str(top_lang or "").lower()
        top_prob_f = float(top_prob or 0.0)

        # Descartar únicamente si es con alta certeza otro idioma (p. ej. video/música en inglés).
        # En peek intermedio exigimos señal real de ES o JA para no encender el orbe con inglés.
        if top_lang_s not in ("es", "ja") and (
            (top_prob_f >= 0.72 and max(p_es, p_ja) < 0.10)
            or (is_peek and max(p_es, p_ja) < 0.22)
        ):
            return {
                "ok": True,
                "text": "",
                "language": top_lang_s,
                "prob": round(top_prob_f, 3),
                "ignored": True,
                "reason": "no_es_ja_words",
                "ms": int((time.perf_counter() - t0) * 1000),
            }

        # Sesgo suave según el modo activo sin impedir hablar en el otro idioma
        if hint_lang == "es_only":
            chosen = "ja" if (p_ja >= 0.25 and p_ja > p_es * 1.15) else "es"
        elif hint_lang == "jp_only":
            chosen = "es" if (p_es >= 0.25 and p_es > p_ja * 1.15) else "ja"
        else:
            if abs(p_es - p_ja) < 0.04:
                chosen = "es"
            else:
                chosen = "ja" if p_ja > p_es else "es"

    acoustic_music = (
        is_likely_music_audio(speech_audio, SAMPLE_RATE) if force_lang == "ja" else False
    )
    likely_music = (acoustic_music or bool(session_music_active)) if force_lang == "ja" else False
    if force_lang == "ja" and likely_music and is_peek and not allow_vocal_over_music:
        return {
            "ok": True,
            "text": "",
            "language": "ja",
            "prob": 1.0,
            "ignored": True,
            "reason": "music_peek",
            "music_detected": bool(acoustic_music),
            "ms": int((time.perf_counter() - t0) * 1000),
        }

    prompt_words = (
        [
            str(w).strip()
            for w in (list(deck_words_ja or []) + list(screen_context_words or []))
            if str(w).strip()
        ]
        if force_lang == "ja"
        else []
    )
    if force_lang == "ja":
        if is_spanish_only and jp_helper_wm is not None:
            active_wm = jp_helper_wm
        else:
            active_wm = wm
    else:
        # Los modelos exclusivos (JP o ES) nunca delegan el micrófono al idioma opuesto.
        active_wm = wm

    active_engine = str(getattr(active_wm, "engine_name", "faster-whisper"))
    active_is_ja_only = bool(getattr(active_wm, "japanese_only", False))
    active_is_native_auto = bool(getattr(active_wm, "native_auto_lang", False))

    if force_lang == "ja":
        # En peeks en vivo evitamos initial_prompt para no filtrar palabras durante música instrumental;
        # Kotoba v2.0 y Anime-Whisper tampoco usan prompt conditioning.
        if likely_music or is_peek or active_is_ja_only or active_is_native_auto:
            initial_prompt = None
        else:
            initial_prompt = build_subtitle_prompt(
                deck_words_ja,
                screen_context_words,
                screen_recent_lines,
            )
    elif active_is_native_auto or active_is_ja_only:
        initial_prompt = None
    else:
        initial_prompt = build_initial_prompt(chosen, deck_words_ja)

    max_new_toks = compute_max_new_tokens(speech_audio.size, is_peek=is_peek)
    fast_out = None
    if active_engine == "faster-whisper" and (is_peek or force_lang == "ja"):
        fast_out = _transcribe_short_ct2_fast(
            active_wm,
            speech_audio,
            chosen or "ja",
            initial_prompt,
            is_peek=is_peek,
            max_new_tokens=max_new_toks,
            force_without_timestamps=active_is_ja_only,
        )

    if fast_out is not None:
        segments_iter, tx_info = fast_out
    else:
        tx_kwargs = {
            "language": chosen if chosen else None,
            "initial_prompt": initial_prompt,
            "beam_size": 1 if (is_peek or (force_lang == "ja" and active_engine == "faster-whisper")) else (2 if force_lang == "ja" else 3),
            "best_of": 1,
            "temperature": 0.0,
            "repetition_penalty": 1.08,
            "no_repeat_ngram_size": 4,
            "without_timestamps": True,
            "vad_filter": False,
            "no_speech_threshold": 0.55 if force_lang == "ja" else 0.76,
            "log_prob_threshold": -1.05 if force_lang == "ja" else -1.8,
            "compression_ratio_threshold": 2.0 if force_lang == "ja" else 2.3,
            "condition_on_previous_text": False,
        }
        if active_is_native_auto or active_engine == "onnx-asr":
            tx_kwargs["is_peek"] = is_peek
        elif active_engine == "faster-whisper":
            tx_kwargs["max_new_tokens"] = max_new_toks
        try:
            segments_iter, tx_info = active_wm.transcribe(speech_audio, **tx_kwargs)
        except TypeError:
            if "max_new_tokens" in tx_kwargs:
                tx_kwargs.pop("max_new_tokens", None)
                segments_iter, tx_info = active_wm.transcribe(speech_audio, **tx_kwargs)
            else:
                raise
    tx_info = tx_info if isinstance(tx_info, dict) else {}

    def _collect_mic_segments(segs_iter):
        parts = []
        local_max_nsp = 0.0
        local_last_raw = ""
        for seg in segs_iter:
            nsp = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
            alp = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
            if nsp >= 0.76 or alp <= -1.8:
                continue
            if nsp > local_max_nsp:
                local_max_nsp = nsp
            raw_seg_txt = getattr(seg, "text", "") or ""
            part = clean_transcript(raw_seg_txt, max_no_speech_prob=nsp)
            if part:
                parts.append(part)
                local_last_raw = raw_seg_txt
        return " ".join(parts).strip(), local_max_nsp, local_last_raw

    kept_parts = []
    max_nsp = 0.0
    min_alp = 0.0
    last_raw_kept = ""
    if force_lang == "ja":
        has_whisper_logprobs = active_engine in ("faster-whisper", "mlx-whisper")
        for seg in segments_iter:
            nsp = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
            alp = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
            raw_seg_txt = getattr(seg, "text", "") or ""
            if is_prompt_word_list_hallucination(raw_seg_txt, prompt_words):
                continue
            norm_part = normalize_anime_subtitle_ja(raw_seg_txt, avg_logprob=alp, no_speech_prob=nsp)
            if not norm_part or is_prompt_word_list_hallucination(norm_part, prompt_words):
                continue
            is_expr = bool(ANIME_EXPRESSIVE_RE.match(norm_part))
            if is_peek:
                if PURE_KATAKANA_PEEK_RE.match(norm_part) and (
                    likely_music or nsp >= 0.14 or alp <= -0.18
                ):
                    continue
            if likely_music and not is_expr:
                if MUSIC_VOWEL_STUB_PEEK_RE.match(norm_part):
                    continue
                if not has_whisper_logprobs:
                    bare_ja = re.sub(r"[「」『』()（）!！?？。、…\s]+", "", norm_part)
                    if len(bare_ja) <= 1:
                        continue
            if likely_music:
                nsp_cap = 0.28 if is_peek else 0.42
                alp_floor = -0.50 if is_peek else -0.78
                if nsp >= nsp_cap or (alp <= alp_floor and not (is_expr and not is_peek and alp > -1.05)):
                    continue
            else:
                nsp_cap = 0.32 if is_peek else 0.55
                alp_floor = -0.55 if is_peek else -0.95
                if nsp >= nsp_cap or (alp <= alp_floor and not (is_expr and not is_peek and alp > -1.20)):
                    continue
            if nsp > max_nsp:
                max_nsp = nsp
            if alp < min_alp:
                min_alp = alp
            kept_parts.append(norm_part)
            last_raw_kept = raw_seg_txt
        raw_text = "".join(kept_parts).strip()
    else:
        raw_text, max_nsp, last_raw_kept = _collect_mic_segments(segments_iter)

    raw_ended_sentence = bool(last_raw_kept.rstrip().endswith(("。", "！", "？", "!", "?")))
    if active_is_native_auto and force_lang != "ja":
        raw_reported_lang = str(tx_info.get("raw_language") or "").strip().lower()
        norm_detected = normalize_model_lang(tx_info.get("language") or raw_reported_lang, raw_text)
        has_kana = bool(re.search(r"[\u3040-\u30ff]", raw_text))
        has_ja_chars = bool(re.search(r"[\u3040-\u30ff\u4e00-\u9faf]", raw_text))
        if (
            raw_reported_lang
            and norm_detected not in ("es", "ja")
            and not has_kana
        ):
            recovered_ja = False
            if (
                chosen == ""
                and norm_detected in ("zh", "ko")
                and not is_peek
                and fast_out is None
            ):
                retry_kwargs = dict(tx_kwargs)
                retry_kwargs["language"] = "ja"
                try:
                    retry_segs, _retry_info = active_wm.transcribe(speech_audio, **retry_kwargs)
                    retry_raw_text, retry_max_nsp, retry_last_raw = _collect_mic_segments(
                        retry_segs
                    )
                except Exception:
                    retry_raw_text, retry_max_nsp, retry_last_raw = "", 0.0, ""
                if retry_raw_text and re.search(r"[\u3040-\u30ff\u4e00-\u9faf]", retry_raw_text):
                    raw_text = retry_raw_text
                    max_nsp = retry_max_nsp
                    raw_ended_sentence = bool(
                        retry_last_raw.rstrip().endswith(("。", "！", "？", "!", "?"))
                    )
                    chosen = "ja"
                    recovered_ja = True
            if not recovered_ja:
                return {
                    "ok": True,
                    "text": "",
                    "language": norm_detected,
                    "prob": round(top_prob_f, 3),
                    "ignored": True,
                    "reason": "no_es_ja_words",
                    "engine": active_engine,
                    "ms": int((time.perf_counter() - t0) * 1000),
                }
        else:
            chosen = "ja" if (has_ja_chars or norm_detected == "ja") else "es"

    clean_text = (
        normalize_anime_subtitle_ja(raw_text, avg_logprob=min_alp, no_speech_prob=max_nsp)
        if force_lang == "ja"
        else clean_transcript(raw_text, max_no_speech_prob=max_nsp)
    )
    if force_lang == "ja" and is_prompt_word_list_hallucination(clean_text, prompt_words):
        clean_text = ""
    if (
        force_lang == "ja"
        and clean_text
        and not is_peek
        and max_nsp >= 0.35
        and screen_recent_lines
    ):
        norm_clean = normalize_echo_text(clean_text)
        if norm_clean and any(
            norm_clean == normalize_echo_text(str(ln or ""))
            for ln in screen_recent_lines
        ):
            clean_text = ""
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    if is_japanese_only and clean_text and not re.search(r"[\u3040-\u30ff\u4e00-\u9faf]", clean_text):
        return {
            "ok": True,
            "text": "",
            "language": "ja",
            "prob": 1.0,
            "ignored": True,
            "reason": "japanese_only_model",
            "engine": active_engine,
            "ms": elapsed_ms,
        }

    if (
        is_spanish_only
        and force_lang != "ja"
        and clean_text
        and re.search(r"[\u3040-\u30ff\u4e00-\u9faf]", clean_text)
        and not re.search(r"[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]", clean_text)
    ):
        return {
            "ok": True,
            "text": "",
            "language": "es",
            "prob": 1.0,
            "ignored": True,
            "reason": "spanish_only_model",
            "engine": active_engine,
            "ms": elapsed_ms,
        }

    if not clean_text:
        no_words_res = {
            "ok": True,
            "text": "",
            "language": chosen,
            "prob": round(max(p_es, p_ja, top_prob_f), 3),
            "ignored": True,
            "reason": "no_words",
            "ms": elapsed_ms,
        }
        if force_lang == "ja":
            no_words_res["music_detected"] = bool(acoustic_music)
        return no_words_res

    ok_res = {
        "ok": True,
        "text": clean_text,
        "language": chosen,
        "prob": round(max(p_es, p_ja, top_prob_f), 3),
        "ignored": False,
        "ended_sentence": raw_ended_sentence,
        "engine": active_engine,
        "ms": elapsed_ms,
    }
    if force_lang == "ja":
        ok_res["music_detected"] = bool(acoustic_music)
    return ok_res


class StreamSession:
    def __init__(self, subtitle_mode: bool = False, practice_mode: bool = False):
        self.subtitle_mode = subtitle_mode
        self.practice_mode = practice_mode
        self.preroll = deque(maxlen=3)  # ~768 ms para no cortar la primera sílaba
        self.speech_chunks = []
        self.total_samples = 0
        self.in_speech = False
        self.silence_ms = 0
        self.last_peek_samples = 0
        self.word_confirmed = False
        self.confirmed_preview = ""
        self.confirmed_lang = ""
        self.peek_used_fast_helper = False
        self.last_kana_preview = ""
        self.music_probe_chunks = deque(maxlen=24)
        self.music_probe_samples = 0
        self.music_active = False
        self.music_clear_probes = 0
        self.music_quiet_ms = 0
        self.music_vad_hold_ms = 0
        self.active_vad_chunks = 0
        self.total_utt_chunks = 0
        self.avg_tx_ms = 0.0
        self.agreement = LocalAgreementBuffer()
        if subtitle_mode:
            self.preroll = deque(maxlen=8)  # ~512 ms con bloques de 64 ms para no cortar la 1.ª sílaba
            self.vad_onset = 0.48
            self.vad_hold = 0.30
            self.end_silence_ms = 480
            self.max_samples = SAMPLE_RATE * 6
            self.first_peek_samples = 11200
            self.peek_interval = 14400
        elif practice_mode:
            self.preroll = deque(maxlen=3)
            self.vad_onset = 0.30
            self.vad_hold = 0.22
            self.end_silence_ms = 550
            self.max_samples = SAMPLE_RATE * 10
            self.first_peek_samples = 9500
            self.peek_interval = 7000
        else:
            self.preroll = deque(maxlen=4)  # ~1 s para no cortar inicios suaves o lejanos
            self.vad_onset = 0.28
            self.vad_hold = 0.20
            self.end_silence_ms = 1750  # tolera pausas naturales al hablar largo
            self.max_samples = SAMPLE_RATE * 45
            self.first_peek_samples = 12500
            self.peek_interval = 8000

    def reset(self, clear_music: bool = False):
        self.preroll.clear()
        self.speech_chunks = []
        self.total_samples = 0
        self.in_speech = False
        self.silence_ms = 0
        self.last_peek_samples = 0
        self.word_confirmed = False
        self.confirmed_preview = ""
        self.confirmed_lang = ""
        self.peek_used_fast_helper = False
        self.last_kana_preview = ""
        self.active_vad_chunks = 0
        self.total_utt_chunks = 0
        if clear_music:
            self.music_probe_chunks.clear()
            self.music_probe_samples = 0
            self.music_active = False
            self.music_clear_probes = 0
            self.music_quiet_ms = 0
            self.music_vad_hold_ms = 0
        self.agreement.reset()

    def _with_music(self, payload: dict) -> dict:
        if self.subtitle_mode:
            payload["music_detected"] = bool(self.music_active)
        return payload

    def _record_tx_ms(self, ms_val):
        ms_f = float(ms_val or 0.0)
        if ms_f > 0.0:
            self.avg_tx_ms = ms_f if self.avg_tx_ms <= 0.0 else (0.7 * self.avg_tx_ms + 0.3 * ms_f)

    def push_chunk(
        self,
        chunk_f32: np.ndarray,
        vad_model,
        wm,
        fw_vad,
        hint_lang: str,
        deck_words_ja,
        finalize: bool = False,
        screen_context_words=None,
        screen_recent_lines=None,
        sys_ref_buf=None,
        es_helper_wm=None,
        jp_helper_wm=None,
        fast_peek_wm=None,
    ):
        force_lang = "ja" if (self.subtitle_mode or self.practice_mode) else ""
        use_echo_cancel = (not self.subtitle_mode) and (not self.practice_mode)
        eff_deck_words = [] if self.practice_mode else deck_words_ja
        eff_recent_lines = ["日本語の単語と例文の発音練習。"] if self.practice_mode else screen_recent_lines
        pc_audio_active = (
            use_echo_cancel
            and (sys_ref_buf is not None)
            and sys_ref_buf.is_active(max_age=1.2, min_rms=0.005)
        )
        used_fast_peek = bool(
            self.subtitle_mode and force_lang == "ja" and fast_peek_wm is not None
        )
        sub_smooth_clause = bool(self.subtitle_mode and (used_fast_peek or self.music_active))
        eff_vad_onset = 0.46 if pc_audio_active else self.vad_onset
        eff_vad_hold = 0.30 if pc_audio_active else (0.24 if sub_smooth_clause else self.vad_hold)
        eff_end_silence_ms = 600 if sub_smooth_clause else self.end_silence_ms
        max_agc_gain = 3.0 if pc_audio_active else 8.0
        eff_first_peek = (
            min(self.first_peek_samples, 3840) if used_fast_peek else self.first_peek_samples
        )
        adaptive_gap = (
            int(SAMPLE_RATE * min(3.5, (self.avg_tx_ms / 1000.0) * 1.45))
            if (not used_fast_peek and self.avg_tx_ms > 800.0)
            else 0
        )
        if adaptive_gap > 0:
            eff_first_peek = max(eff_first_peek, adaptive_gap)

        if chunk_f32.size == 0:
            if not (finalize and self.in_speech and self.total_samples > 0):
                if finalize:
                    self.reset()
                return self._with_music({
                    "ok": True,
                    "state": "idle",
                    "word_detected": False,
                    "in_speech": self.in_speech,
                })
            vad_prob = 0.0
            chunk_ms = 0
        else:
            chunk_ms = int(round(chunk_f32.size * 1000.0 / float(SAMPLE_RATE)))
            chunk_rms = float(np.sqrt(np.mean(chunk_f32 * chunk_f32)))
            if self.subtitle_mode:
                self.music_probe_chunks.append(chunk_f32)
                self.music_probe_samples += chunk_f32.size
                if chunk_rms < 0.0025:
                    self.music_quiet_ms += chunk_ms
                    if self.music_quiet_ms >= 320:
                        self.music_active = False
                        self.music_clear_probes = 0
                        self.music_vad_hold_ms = 0
                else:
                    self.music_quiet_ms = 0
                    if self.music_probe_samples >= 8000:
                        self.music_probe_samples = 0
                        probe_arr = np.concatenate(list(self.music_probe_chunks)).astype(np.float32)
                        if probe_arr.size > int(SAMPLE_RATE * 1.5):
                            probe_arr = probe_arr[-int(SAMPLE_RATE * 1.5) :]
                        if is_likely_music_audio(probe_arr, SAMPLE_RATE):
                            self.music_active = True
                            self.music_clear_probes = 0
                            self.music_vad_hold_ms = 6500
                        elif self.music_active:
                            self.music_clear_probes += 1
                            if self.music_clear_probes >= 2:
                                self.music_active = False
                                self.music_clear_probes = 0
                    if not self.music_active and self.music_vad_hold_ms > 0:
                        self.music_vad_hold_ms = max(0, self.music_vad_hold_ms - chunk_ms)
            vad_prob = compute_chunk_vad_prob(vad_model, chunk_f32)

            if not self.in_speech:
                passes_onset = (
                    vad_prob >= eff_vad_onset
                    or (self.subtitle_mode and chunk_rms >= 0.0045 and vad_prob >= 0.38)
                ) and ((not pc_audio_active) or chunk_rms >= 0.0045)
                if passes_onset:
                    if pc_audio_active:
                        probe_parts = list(self.preroll)[-2:] + [chunk_f32]
                        probe_audio = np.concatenate(probe_parts).astype(np.float32)
                        if probe_audio.size >= int(0.45 * SAMPLE_RATE):
                            is_echo, _corr = is_pc_audio_echo(
                                probe_audio,
                                sys_ref_buf,
                                is_full_utterance=False,
                            )
                            if is_echo:
                                if not finalize:
                                    self.preroll.append(chunk_f32)
                                else:
                                    self.reset()
                                return self._with_music({
                                    "ok": True,
                                    "state": "idle",
                                    "word_detected": False,
                                    "in_speech": self.in_speech,
                                    "echo_blocked": True,
                                    "reason": "pc_audio_echo",
                                    "vad_prob": round(vad_prob, 3),
                                })
                    self.in_speech = True
                    self.speech_chunks = list(self.preroll) + [chunk_f32]
                    self.total_samples = sum(c.size for c in self.speech_chunks)
                    self.preroll.clear()
                    self.silence_ms = 0
                    self.last_peek_samples = 0
                    self.word_confirmed = False
                    self.confirmed_preview = ""
                    self.confirmed_lang = ""
                    self.active_vad_chunks = 1
                    self.total_utt_chunks = 1
                    if not finalize and (
                        not self.subtitle_mode or self.total_samples < eff_first_peek
                    ):
                        return self._with_music({
                            "ok": True,
                            "state": "idle",
                            "word_detected": False,
                            "in_speech": True,
                            "vad_prob": round(vad_prob, 3),
                        })
                else:
                    if finalize:
                        self.reset()
                    else:
                        self.preroll.append(chunk_f32)
                    return self._with_music({
                        "ok": True,
                        "state": "idle",
                        "word_detected": False,
                        "in_speech": False,
                        "vad_prob": round(vad_prob, 3),
                    })
            else:
                self.speech_chunks.append(chunk_f32)
                self.total_samples += chunk_f32.size
                self.total_utt_chunks += 1
                if vad_prob >= eff_vad_hold:
                    self.silence_ms = 0
                    self.active_vad_chunks += 1
                else:
                    self.silence_ms += chunk_ms

        early_cut_silence_ms = 380 if self.music_active else 300
        is_end = (
            finalize
            or self.silence_ms >= eff_end_silence_ms
            or self.total_samples >= self.max_samples
            or (
                self.subtitle_mode
                and fast_peek_wm is not None
                and self.total_samples >= SAMPLE_RATE * 3.5
                and self.silence_ms >= early_cut_silence_ms
            )
        )

        if is_end:
            committed_before_end = (
                self.agreement.committed
                if (self.subtitle_mode and not self.peek_used_fast_helper)
                else ""
            )
            kana_hint_before_end = self.last_kana_preview if self.subtitle_mode else ""
            was_music_active = bool(
                self.subtitle_mode and (self.music_active or self.music_vad_hold_ms > 0)
            )
            tail_preroll = (
                list(self.speech_chunks[-5:])
                if (self.subtitle_mode and not finalize)
                else []
            )
            full_audio = np.concatenate(self.speech_chunks).astype(np.float32)
            self.reset()
            if tail_preroll:
                for tail_chunk in tail_preroll:
                    self.preroll.append(tail_chunk)
            if use_echo_cancel and (sys_ref_buf is not None):
                is_echo, _corr = is_pc_audio_echo(
                    full_audio,
                    sys_ref_buf,
                    is_full_utterance=True,
                )
                if is_echo:
                    return {
                        "ok": True,
                        "state": "idle",
                        "word_detected": False,
                        "in_speech": False,
                        "ignored": True,
                        "echo_blocked": True,
                        "reason": "pc_audio_echo",
                        "ms": 0,
                    }
            res = transcribe_es_ja(
                wm,
                fw_vad,
                full_audio,
                hint_lang=hint_lang,
                deck_words_ja=eff_deck_words,
                is_peek=False,
                force_lang=force_lang,
                screen_context_words=[] if self.practice_mode else screen_context_words,
                screen_recent_lines=eff_recent_lines,
                max_agc_gain=max_agc_gain,
                es_helper_wm=es_helper_wm,
                jp_helper_wm=jp_helper_wm,
                session_music_active=was_music_active,
            )
            self._record_tx_ms(res.get("ms", 0))
            if self.subtitle_mode and res.get("music_detected"):
                self.music_active = True
                self.music_vad_hold_ms = 6500
            final_text = str(res.get("text") or "").strip()
            if (
                self.subtitle_mode
                and committed_before_end
                and len(committed_before_end) > len(final_text)
            ):
                final_text = committed_before_end
            if (not res.get("ignored") and final_text) or (
                self.subtitle_mode and committed_before_end
            ):
                if (
                    use_echo_cancel
                    and (sys_ref_buf is not None)
                    and matches_recent_sub_text(final_text, sys_ref_buf)
                ):
                    return {
                        "ok": True,
                        "state": "idle",
                        "word_detected": False,
                        "in_speech": False,
                        "ignored": True,
                        "echo_blocked": True,
                        "reason": "video_subtitle_echo",
                        "ms": res.get("ms", 0),
                    }
                final_payload = {
                    "ok": True,
                    "state": "final",
                    "word_detected": True,
                    "text": final_text,
                    "language": res.get("language", "ja"),
                    "prob": res.get("prob", 0.0),
                    "ended_sentence": bool(res.get("ended_sentence")),
                    "engine": res.get("engine", getattr(wm, "engine_name", "faster-whisper")),
                    "ms": res.get("ms", 0),
                }
                if kana_hint_before_end:
                    final_payload["kana_hint"] = kana_hint_before_end
                return self._with_music(final_payload)
            return self._with_music({
                "ok": True,
                "state": "idle",
                "word_detected": False,
                "in_speech": False,
                "ignored": True,
                "reason": res.get("reason", "no_words"),
                "ms": res.get("ms", 0),
            })

        is_call_mic = (not self.subtitle_mode) and (not self.practice_mode)
        eff_peek_interval = (
            max(self.peek_interval, SAMPLE_RATE * 2)
            if (is_call_mic and self.total_samples >= SAMPLE_RATE * 6)
            else self.peek_interval
        )
        if used_fast_peek:
            eff_peek_interval = min(eff_peek_interval, 4480)
        elif adaptive_gap > 0:
            eff_peek_interval = max(eff_peek_interval, adaptive_gap)
        ready_for_peek = (
            self.total_samples >= eff_first_peek
            if self.last_peek_samples == 0
            else (self.total_samples - self.last_peek_samples) >= eff_peek_interval
        )
        if ready_for_peek and self.subtitle_mode and used_fast_peek and not self.word_confirmed:
            speech_ratio = self.active_vad_chunks / float(max(1, self.total_utt_chunks))
            if vad_prob < eff_vad_hold or (self.total_utt_chunks >= 6 and speech_ratio < 0.35):
                ready_for_peek = False
        if ready_for_peek:
            self.last_peek_samples = self.total_samples
            full_audio = np.concatenate(self.speech_chunks).astype(np.float32)
            peek_audio = (
                full_audio[-SAMPLE_RATE * 6 :]
                if (is_call_mic and full_audio.size > SAMPLE_RATE * 6)
                else full_audio
            )
            if use_echo_cancel and (sys_ref_buf is not None):
                is_echo, _corr = is_pc_audio_echo(
                    peek_audio,
                    sys_ref_buf,
                    is_full_utterance=True,
                )
                if is_echo:
                    self.word_confirmed = False
                    self.confirmed_preview = ""
                    self.confirmed_lang = ""
                    return {
                        "ok": True,
                        "state": "idle",
                        "word_detected": False,
                        "in_speech": self.in_speech,
                        "echo_blocked": True,
                        "reason": "pc_audio_echo",
                        "vad_prob": round(vad_prob, 3),
                    }
            peek_wm = fast_peek_wm if used_fast_peek else wm
            peek_locked_lang = (
                "ja"
                if (force_lang == "ja" or hint_lang == "jp_only")
                else ("es" if hint_lang == "es_only" else "")
            )
            peek_music_active = bool(
                self.subtitle_mode and (self.music_active or self.music_vad_hold_ms > 0)
            )
            peek_speech_ratio = self.active_vad_chunks / float(max(1, self.total_utt_chunks))
            sustained_vocal_in_music = self.total_utt_chunks < 8 or peek_speech_ratio >= 0.50
            allow_vocal_over_music = bool(
                self.subtitle_mode
                and sustained_vocal_in_music
                and (
                    vad_prob >= 0.68
                    or (
                        self.total_utt_chunks >= 12
                        and peek_speech_ratio >= 0.65
                        and vad_prob >= 0.52
                    )
                )
            )
            peek = transcribe_es_ja(
                peek_wm,
                fw_vad,
                peek_audio,
                hint_lang=hint_lang,
                deck_words_ja=eff_deck_words,
                is_peek=True,
                force_lang=force_lang,
                screen_context_words=[] if self.practice_mode else screen_context_words,
                screen_recent_lines=eff_recent_lines,
                max_agc_gain=max_agc_gain,
                es_helper_wm=es_helper_wm,
                jp_helper_wm=jp_helper_wm,
                locked_lang=peek_locked_lang,
                skip_vad=True,
                fast_audio_clean=self.subtitle_mode,
                allow_vocal_over_music=allow_vocal_over_music,
                session_music_active=peek_music_active,
            )
            if self.subtitle_mode and peek.get("music_detected"):
                self.music_active = True
            if used_fast_peek:
                self.peek_used_fast_helper = True
            else:
                self._record_tx_ms(peek.get("ms", 0))
            if not peek.get("ignored") and peek.get("text"):
                if (
                    use_echo_cancel
                    and (sys_ref_buf is not None)
                    and matches_recent_sub_text(peek["text"], sys_ref_buf)
                ):
                    self.word_confirmed = False
                    self.confirmed_preview = ""
                    self.confirmed_lang = ""
                    return self._with_music({
                        "ok": True,
                        "state": "idle",
                        "word_detected": False,
                        "in_speech": self.in_speech,
                        "echo_blocked": True,
                        "reason": "video_subtitle_echo",
                        "vad_prob": round(vad_prob, 3),
                    })
                if self.subtitle_mode:
                    if used_fast_peek:
                        # En modo dual rápido no congelamos el borrador con LocalAgreementBuffer:
                        # permite corregir la primera sílaba y pasar kana -> kanji en vivo.
                        preview_txt = peek["text"]
                    else:
                        committed_txt, display_txt = self.agreement.update(peek["text"])
                        if (
                            self.total_samples >= SAMPLE_RATE * 2.0
                            and (
                                self.agreement.has_confirmed_sentence()
                                or (bool(peek.get("ended_sentence")) and len(committed_txt) >= 4)
                            )
                        ):
                            final_committed = committed_txt
                            final_lang = peek.get("language", "ja")
                            final_engine = peek.get("engine", getattr(wm, "engine_name", "faster-whisper"))
                            final_kana_hint = self.last_kana_preview
                            self.reset()
                            early_payload = {
                                "ok": True,
                                "state": "final",
                                "word_detected": True,
                                "text": final_committed,
                                "language": final_lang,
                                "prob": peek.get("prob", 1.0),
                                "ended_sentence": bool(
                                    peek.get("ended_sentence")
                                    or self.agreement.has_confirmed_sentence()
                                ),
                                "engine": final_engine,
                                "ms": peek.get("ms", 0),
                            }
                            if final_kana_hint:
                                early_payload["kana_hint"] = final_kana_hint
                            return self._with_music(early_payload)
                        preview_txt = display_txt
                    self.last_kana_preview = preview_txt
                else:
                    preview_txt = peek["text"]
                self.word_confirmed = True
                self.confirmed_preview = preview_txt
                self.confirmed_lang = peek.get("language", "")
                return self._with_music({
                    "ok": True,
                    "state": "hearing_words",
                    "word_detected": True,
                    "in_speech": self.in_speech,
                    "partial_text": self.confirmed_preview,
                    "language": self.confirmed_lang,
                    "vad_prob": round(vad_prob, 3),
                })

        if self.word_confirmed:
            return self._with_music({
                "ok": True,
                "state": "hearing_words",
                "word_detected": True,
                "in_speech": self.in_speech,
                "partial_text": self.confirmed_preview,
                "language": self.confirmed_lang,
                "vad_prob": round(vad_prob, 3),
            })

        return self._with_music({
            "ok": True,
            "state": "idle",
            "word_detected": False,
            "in_speech": self.in_speech,
            "vad_prob": round(vad_prob, 3),
        })


def load_custom_stt_model(model_ref: str, allow_download: bool = True):
    """Carga cualquier modelo ASR/STT propio (Qwen, Whisper, Cohere, Parakeet, SenseVoice, Moonshine, etc.)."""
    ref = os.path.expanduser(str(model_ref or "").strip())
    if not ref:
        raise ValueError("Ruta o repositorio de modelo vacío.")
    if re.match(r"^https?://", ref.lower()):
        # Los endpoints HTTP de transcripción se consumen desde sttClient.ts con respaldo local.
        return None

    meta = inspect_custom_model_metadata(ref)
    is_local = meta["is_local"]
    target = os.path.abspath(ref) if is_local else ref
    if is_local:
        if not os.path.exists(target):
            raise FileNotFoundError(f"Carpeta de modelo no encontrada: {target}")
        if os.path.isfile(target):
            target = os.path.dirname(target)

    family = meta["family"]
    fmt = meta["format"]
    if fmt == "ggml":
        raise ValueError("Formato GGML/whisper.cpp requiere servidor HTTP local (/audio/transcriptions).")

    tier_id, _tier_label, _size_mb = detect_custom_model_tier(target)
    is_ja_only = family in ("kotoba", "anime_whisper")
    is_es_only = family == "parakeet"
    errors = []

    def _try_onnx():
        if not has_onnx_asr():
            return None
        adapter = CustomOnnxAsrAdapter(
            target,
            is_local=is_local,
            spanish_only=is_es_only,
            japanese_only=is_ja_only,
        )
        adapter.custom_tier = tier_id
        return adapter

    def _try_mlx_audio():
        if not has_mlx_audio():
            return None
        mlx_family = "generic"
        if family == "cohere":
            mlx_family = "cohere_asr_v2"
        elif family == "qwen":
            mlx_family = "qwen3_asr"
        elif family == "voxtral":
            mlx_family = "voxtral_realtime"
        elif family == "parakeet":
            mlx_family = "parakeet"
        adapter = MlxAudioAsrAdapter(
            target,
            family=mlx_family,
            allow_download=allow_download and (not is_local),
            spanish_only=is_es_only,
        )
        adapter.custom_tier = tier_id
        return adapter

    def _try_mlx_whisper():
        if not has_mlx_whisper():
            return None
        adapter = MlxWhisperAdapter(
            target,
            japanese_only=is_ja_only,
            allow_download=allow_download and (not is_local),
        )
        adapter.custom_tier = tier_id
        return adapter

    def _try_ct2():
        from faster_whisper import WhisperModel

        dev, ctype = _detect_ct2_device_and_compute()
        with contextlib.redirect_stdout(sys.stderr):
            try:
                wm = WhisperModel(
                    target,
                    device=dev,
                    compute_type=ctype,
                    cpu_threads=CPU_THREADS if dev == "cpu" else 1,
                    local_files_only=is_local or (not allow_download),
                )
            except Exception:
                if dev == "cpu":
                    raise
                wm = WhisperModel(
                    target,
                    device="cpu",
                    compute_type="int8",
                    cpu_threads=CPU_THREADS,
                    local_files_only=is_local or (not allow_download),
                )
        wm.japanese_only = is_ja_only
        wm.spanish_only = False
        wm.native_auto_lang = False
        wm.engine_name = "faster-whisper"
        wm.custom_tier = tier_id
        return wm

    def _try_transformers():
        if not has_transformers_asr():
            return None
        adapter = TransformersAsrAdapter(
            target,
            japanese_only=is_ja_only,
            spanish_only=is_es_only,
            local_files_only=is_local or (not allow_download),
        )
        adapter.custom_tier = tier_id
        return adapter

    loaders = []
    if fmt == "onnx" or family == "parakeet":
        loaders.append(("onnx-asr", _try_onnx))
    if fmt == "mlx" or family in ("qwen", "cohere", "voxtral", "parakeet", "sensevoice", "moonshine", "generic_asr"):
        loaders.append(("mlx-audio", _try_mlx_audio))
    if fmt == "mlx" or family in ("whisper", "kotoba", "anime_whisper"):
        loaders.append(("mlx-whisper", _try_mlx_whisper))
    if fmt == "ct2" or family in ("whisper", "kotoba", "anime_whisper"):
        loaders.append(("faster-whisper", _try_ct2))
    if fmt == "transformers" or family in (
        "qwen",
        "cohere",
        "voxtral",
        "sensevoice",
        "moonshine",
        "wav2vec2",
        "generic_asr",
        "whisper",
    ):
        loaders.append(("transformers-asr", _try_transformers))
    if not any(name == "faster-whisper" for name, _ in loaders):
        loaders.append(("faster-whisper", _try_ct2))

    for engine_label, fn in loaders:
        try:
            loaded = fn()
            if loaded is not None:
                return loaded
        except Exception as exc:
            errors.append(f"{engine_label}: {exc}")

    detail = "; ".join(errors[:2]) if errors else "sin motor compatible instalado"
    raise RuntimeError(f"No se pudo cargar el modelo ASR ({detail})")


def load_whisper_model(
    model_name: str,
    allow_download: bool = True,
    quality=None,
    prefer_mlx: bool = True,
):
    is_ja_only = quality in JAPANESE_ONLY_QUALITIES
    is_es_only = quality in SPANISH_ONLY_QUALITIES

    # 1. Parakeet TDT 0.6B v3 (ES ultrarrápido vía onnx-asr CPU int8, o fallback MLX Audio)
    if quality == "parakeet_es" and quality in ONNX_ASR_QUALITY_TO_SPEC:
        spec = ONNX_ASR_QUALITY_TO_SPEC[quality]
        if quality in get_supported_onnx_qualities():
            try:
                return OnnxAsrAdapter(
                    spec["model"],
                    spec["repo"],
                    quantization=spec.get("quantization", "int8"),
                    check_file=spec.get("check_file", "encoder-model.int8.onnx"),
                    allow_download=allow_download,
                    spanish_only=spec.get("spanish_only", True),
                    native_auto_lang=spec.get("native_auto_lang", False),
                    family=spec.get("family", "parakeet"),
                )
            except Exception:
                if not allow_download:
                    raise
        elif prefer_mlx and has_mlx_audio():
            try:
                return MlxAudioAsrAdapter(
                    "mlx-community/parakeet-tdt-0.6b-v3",
                    family="parakeet",
                    allow_download=allow_download,
                    spanish_only=True,
                )
            except Exception:
                if not allow_download:
                    raise

    # 2. Cohere Transcribe 2 / Nano, Qwen3-ASR, Voxtral Mini 4B Realtime vía mlx-audio GPU (prioridad en Mac)
    if prefer_mlx and quality in MLX_AUDIO_QUALITY_TO_SPEC and has_mlx_audio():
        spec = MLX_AUDIO_QUALITY_TO_SPEC[quality]
        try:
            return MlxAudioAsrAdapter(
                spec["repo"],
                family=spec["family"],
                allow_download=allow_download,
            )
        except Exception:
            if not allow_download:
                raise

    # 2b. Cohere 2 Nano / Qwen3-ASR 0.6B nativos vía onnx-asr CPU int8 (Windows / Linux / sin MLX Audio)
    if quality in ONNX_ASR_QUALITY_TO_SPEC and quality in get_supported_onnx_qualities():
        spec = ONNX_ASR_QUALITY_TO_SPEC[quality]
        try:
            return OnnxAsrAdapter(
                spec["model"],
                spec["repo"],
                quantization=spec.get("quantization", "int8"),
                check_file=spec.get("check_file", "encoder-model.int8.onnx"),
                allow_download=allow_download,
                spanish_only=spec.get("spanish_only", False),
                native_auto_lang=spec.get("native_auto_lang", False),
                family=spec.get("family", "onnx"),
            )
        except Exception:
            if not allow_download:
                raise

    # 3. Whisper / Kotoba / Anime-Whisper vía mlx-whisper GPU
    if prefer_mlx and has_mlx_whisper() and quality in MLX_QUALITY_TO_MODEL:
        mlx_repo = MLX_QUALITY_TO_MODEL[quality]
        try:
            return MlxWhisperAdapter(
                mlx_repo,
                japanese_only=is_ja_only,
                allow_download=allow_download,
            )
        except Exception:
            if not allow_download:
                pass

    # 4. Fallback universal en CPU int8 vía faster-whisper
    from faster_whisper import WhisperModel

    def _tag_fw(wm):
        wm.japanese_only = is_ja_only
        # faster-whisper siempre es multilingüe ES+JP: nunca marcar spanish_only para no cargar auxiliar JP redundante
        wm.spanish_only = False
        wm.native_auto_lang = False
        wm.engine_name = "faster-whisper"
        return wm

    def _open_ct2(model_ref: str, local_only: bool):
        dev, ctype = _detect_ct2_device_and_compute()
        try:
            return WhisperModel(
                model_ref,
                device=dev,
                compute_type=ctype,
                cpu_threads=CPU_THREADS if dev == "cpu" else 1,
                local_files_only=local_only,
            )
        except Exception:
            if dev == "cpu":
                raise
            return WhisperModel(
                model_ref,
                device="cpu",
                compute_type="int8",
                cpu_threads=CPU_THREADS,
                local_files_only=local_only,
            )

    bundled = resolve_bundled_model_dir(model_name)
    if bundled:
        return _tag_fw(_open_ct2(bundled, local_only=True))

    try:
        return _tag_fw(_open_ct2(model_name, local_only=True))
    except Exception:
        if not allow_download:
            raise
        return _tag_fw(_open_ct2(model_name, local_only=False))


def _model_id_for_loaded(quality: str, engine_name: str) -> str:
    if engine_name.startswith("mlx-audio:") and quality in MLX_AUDIO_QUALITY_TO_SPEC:
        return MLX_AUDIO_QUALITY_TO_SPEC[quality]["repo"]
    if engine_name == "onnx-asr" and quality in ONNX_ASR_QUALITY_TO_SPEC:
        return ONNX_ASR_QUALITY_TO_SPEC[quality]["repo"]
    if engine_name == "mlx-whisper" and quality in MLX_QUALITY_TO_MODEL:
        return MLX_QUALITY_TO_MODEL[quality]
    return QUALITY_TO_MODEL.get(quality, "small")


def boot_models():
    from faster_whisper import vad as fw_vad

    vad_model = fw_vad.get_vad_model()
    cached = detect_cached_qualities()
    auto_q, auto_reason = resolve_auto_quality(
        hint_lang="mixed",
        has_mlx=has_mlx_whisper(),
        has_mlx_audio_rt=has_mlx_audio(),
        has_onnx_asr_rt=has_onnx_asr(),
        ram_gb=get_system_ram_gb(),
        cached_qualities=cached,
        onnx_qualities=get_supported_onnx_qualities(),
    )
    # Solo arrancar instantáneamente con modelos YA cacheados en disco (priorizando bilingües ES+JP en mixed).
    if has_mlx_whisper():
        boot_candidates = [auto_q] + [
            "cohere_nano",
            "qwen3_asr",
            "turbo",
            "medium",
            "fast",
            "deep",
            "anime_whisper",
            "kotoba",
        ]
    else:
        boot_candidates = [auto_q] + [
            "medium",
            "fast",
            "anime_whisper",
            "kotoba",
            "turbo",
            "deep",
        ]
    seen = set()
    for quality in boot_candidates:
        if quality in seen or quality not in QUALITY_TO_MODEL:
            continue
        seen.add(quality)
        if cached and quality not in cached:
            continue
        model_name = QUALITY_TO_MODEL[quality]
        try:
            wm = load_whisper_model(
                model_name,
                allow_download=False,
                quality=quality,
                prefer_mlx=True,
            )
            actual_summary = (
                auto_reason
                if quality == auto_q
                else f"Auto → {QUALITY_DISPLAY_LABELS.get(quality, quality)} (en caché)"
            )
            return wm, fw_vad, vad_model, quality, model_name, actual_summary
        except Exception:
            continue
    if resolve_bundled_model_dir("base"):
        try:
            wm = load_whisper_model("base", allow_download=False, quality="fast", prefer_mlx=False)
            return wm, fw_vad, vad_model, "fast", "base", "Auto → Whisper Base (integrado)"
        except Exception:
            pass
    wm = load_whisper_model("small", allow_download=True, quality="medium", prefer_mlx=True)
    return wm, fw_vad, vad_model, "medium", "small", "Auto → Whisper Small"


def _apply_session_intervals(sessions, quality: str, engine_name: str):
    for _sess in sessions.values():
        _sess.avg_tx_ms = 0.0
    is_mlx_audio = engine_name.startswith("mlx-audio:")
    is_onnx = engine_name == "onnx-asr"
    if engine_name == "mlx-whisper" or is_mlx_audio or is_onnx:
        if quality in HEAVY_ON_8GB_QUALITIES:
            sessions["mic"].peek_interval = 14400
            sessions["screen_sub"].first_peek_samples = 11200
            sessions["screen_sub"].peek_interval = 12800
            sessions["practice"].peek_interval = 9600
        elif is_onnx and quality == "qwen3_asr":
            sessions["mic"].peek_interval = 14400
            sessions["screen_sub"].first_peek_samples = 11200
            sessions["screen_sub"].peek_interval = 14400
            sessions["practice"].peek_interval = 9600
        else:
            sessions["mic"].peek_interval = 10000
            sessions["screen_sub"].first_peek_samples = 8000
            sessions["screen_sub"].peek_interval = 11200 if quality == "deep" else 8000
            sessions["practice"].peek_interval = 7000
        return
    sessions["mic"].peek_interval = 12000 if quality in ("medium", "deep", "turbo") else 8500
    if quality == "fast":
        sessions["screen_sub"].first_peek_samples = 12800
        sessions["screen_sub"].peek_interval = 16000
        sessions["screen_sub"].max_samples = SAMPLE_RATE * 6
    elif quality in ("deep", "turbo"):
        sessions["screen_sub"].first_peek_samples = 38400
        sessions["screen_sub"].peek_interval = 48000
        sessions["screen_sub"].max_samples = int(SAMPLE_RATE * 4.5)
    elif quality in JAPANESE_ONLY_QUALITIES:
        sessions["screen_sub"].first_peek_samples = 22400
        sessions["screen_sub"].peek_interval = 32000
        sessions["screen_sub"].max_samples = SAMPLE_RATE * 5
    else:
        sessions["screen_sub"].first_peek_samples = 22400
        sessions["screen_sub"].peek_interval = 32000
        sessions["screen_sub"].max_samples = SAMPLE_RATE * 5
    sessions["practice"].peek_interval = 9000 if quality in ("medium", "deep", "turbo") else 7000


def handle_direct_request(
    wm,
    fw_vad,
    req,
    default_hint: str,
    default_deck_words,
    es_helper_wm=None,
    jp_helper_wm=None,
):
    req_id = req.get("id", "")
    audio_b64 = req.get("audio_b64", "")
    mime_type = str(req.get("mime_type", "audio/wav") or "audio/wav")
    hint_lang = str(req.get("hint_lang") or default_hint or "mixed")
    deck_words = req.get("deck_words_ja")
    if not isinstance(deck_words, list):
        deck_words = default_deck_words

    if not audio_b64:
        return {"id": req_id, "ok": True, "text": "", "ignored": True, "reason": "empty_audio"}

    tmp_path = None
    try:
        raw_bytes = base64.b64decode(audio_b64)
        if len(raw_bytes) < 200:
            return {"id": req_id, "ok": True, "text": "", "ignored": True, "reason": "too_short"}

        try:
            audio_f32 = decode_any_audio_to_16k_float32(raw_bytes, mime_type)
        except Exception:
            fd, tmp_path = tempfile.mkstemp(prefix="sumikoto_stt_", suffix=".webm")
            with os.fdopen(fd, "wb") as f:
                f.write(raw_bytes)
            import av

            container = av.open(tmp_path)
            resampler = av.AudioResampler(format="fltp", layout="mono", rate=SAMPLE_RATE)
            chunks = []
            for frame in container.decode(audio=0):
                for resampled in resampler.resample(frame):
                    chunks.append(resampled.to_ndarray()[0])
            container.close()
            audio_f32 = (
                np.concatenate(chunks).astype(np.float32)
                if chunks
                else np.zeros((0,), dtype=np.float32)
            )

        res = transcribe_es_ja(
            wm,
            fw_vad,
            audio_f32,
            hint_lang=hint_lang,
            deck_words_ja=deck_words,
            is_peek=False,
            es_helper_wm=es_helper_wm,
            jp_helper_wm=jp_helper_wm,
        )
        res["id"] = req_id
        return res
    except Exception as exc:
        return {
            "id": req_id,
            "ok": False,
            "text": "",
            "ignored": False,
            "error": str(exc),
        }
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass


MAX_WORKER_LINE_CHARS = 32 * 1024 * 1024


def parse_worker_request_line(raw_line: str, max_bytes: int = MAX_WORKER_LINE_CHARS):
    """Parsea una línea JSON-lines de stdin de forma segura; exige un objeto dict."""
    if not isinstance(raw_line, str):
        return None, "invalid_request"
    if len(raw_line) > int(max_bytes):
        return None, "line_too_large"
    try:
        req = json.loads(raw_line)
    except Exception:
        return None, "invalid_json"
    if not isinstance(req, dict):
        return None, "invalid_request"
    return req, None


def main():
    try:
        with contextlib.redirect_stdout(sys.stderr):
            wm, fw_vad, vad_model, active_quality, active_model, auto_summary = boot_models()
    except Exception as exc:
        emit({"type": "boot_error", "error": str(exc)})
        sys.exit(1)

    es_helper_wm = None
    jp_helper_wm = None
    fast_peek_lock = threading.Lock()
    fast_peek_wm = None
    fast_peek_failed = False
    fast_peek_loading = False
    fast_peek_gen = 0

    def release_fast_peek_helper():
        nonlocal fast_peek_wm, fast_peek_failed, fast_peek_loading, fast_peek_gen
        old_fp = None
        with fast_peek_lock:
            fast_peek_gen += 1
            old_fp = fast_peek_wm
            fast_peek_wm = None
            fast_peek_failed = False
            fast_peek_loading = False
        if old_fp is not None:
            del old_fp
            gc.collect()

    def start_fast_peek_preload():
        nonlocal fast_peek_loading
        cur_engine = str(getattr(wm, "engine_name", config.get("engine", "faster-whisper")))
        cur_quality = config.get("resolved_quality", "")
        if cur_engine != "faster-whisper" or get_system_ram_gb() < 10.0:
            return
        candidates = ("tiny",) if cur_quality == "fast" else ("tiny", "base")
        with fast_peek_lock:
            if fast_peek_wm is not None or fast_peek_loading or fast_peek_failed:
                return
            fast_peek_loading = True
            my_gen = fast_peek_gen

        def _bg_load():
            nonlocal fast_peek_wm, fast_peek_failed, fast_peek_loading
            loaded = None
            for cand_name in candidates:
                try:
                    loaded = load_whisper_model(
                        cand_name,
                        allow_download=False,
                        quality="fast",
                        prefer_mlx=False,
                    )
                    break
                except Exception:
                    continue
            with fast_peek_lock:
                if my_gen == fast_peek_gen:
                    if loaded is not None:
                        fast_peek_wm = loaded
                    else:
                        fast_peek_failed = True
                    fast_peek_loading = False
                else:
                    loaded = None

        t = threading.Thread(target=_bg_load, daemon=True, name="sumikoto-fast-peek-preload")
        t.start()

    def ensure_fast_peek_helper():
        cur_engine = str(getattr(wm, "engine_name", config.get("engine", "faster-whisper")))
        eligible = cur_engine == "faster-whisper" and get_system_ram_gb() >= 10.0
        if not eligible:
            if fast_peek_wm is not None:
                release_fast_peek_helper()
            return None
        need_start = False
        with fast_peek_lock:
            if fast_peek_wm is not None:
                return fast_peek_wm
            if not fast_peek_loading and not fast_peek_failed:
                need_start = True
        if need_start:
            start_fast_peek_preload()
        return None

    def ensure_es_helper():
        nonlocal es_helper_wm
        if es_helper_wm is not None:
            return es_helper_wm
        # Carga un modelo ligero bilingüe ES/JA solo cuando el usuario habla en micrófono con kotoba/anime_whisper
        try:
            es_helper_wm = load_whisper_model(
                QUALITY_TO_MODEL["fast"],
                allow_download=False,
                quality="fast",
                prefer_mlx=False,
            )
        except Exception:
            try:
                es_helper_wm = load_whisper_model(
                    QUALITY_TO_MODEL["fast"],
                    allow_download=True,
                    quality="fast",
                    prefer_mlx=False,
                )
            except Exception:
                es_helper_wm = None
        return es_helper_wm

    def ensure_jp_helper():
        nonlocal jp_helper_wm
        if jp_helper_wm is not None:
            return jp_helper_wm
        # Carga un auxiliar japonés ligero en CPU para que Parakeet (solo ES) siga cubriendo subtítulos/JP.
        for cand in ("anime_whisper", "kotoba", "medium", "fast"):
            try:
                jp_helper_wm = load_whisper_model(
                    QUALITY_TO_MODEL[cand],
                    allow_download=False,
                    quality=cand,
                    prefer_mlx=False,
                )
                return jp_helper_wm
            except Exception:
                continue
        try:
            jp_helper_wm = load_whisper_model(
                QUALITY_TO_MODEL["fast"],
                allow_download=True,
                quality="fast",
                prefer_mlx=False,
            )
        except Exception:
            jp_helper_wm = None
        return jp_helper_wm

    active_engine = str(getattr(wm, "engine_name", "faster-whisper"))
    active_model = _model_id_for_loaded(active_quality, active_engine)
    config = {
        "quality": "auto",
        "resolved_quality": active_quality,
        "auto_summary": auto_summary,
        "fallback_note": "",
        "model": active_model,
        "engine": active_engine,
        "hint_lang": "mixed",
        "deck_words_ja": [],
        "screen_context_words": [],
        "screen_recent_lines": [],
        "custom_model_path": "",
        "active_custom_path": "",
        "custom_model_tier": "",
        "custom_model_size_mb": None,
    }
    sessions = {
        "mic": StreamSession(subtitle_mode=False, practice_mode=False),
        "screen_sub": StreamSession(subtitle_mode=True, practice_mode=False),
        "practice": StreamSession(subtitle_mode=False, practice_mode=True),
    }
    sys_ref_buf = SystemAudioRefBuffer()
    _apply_session_intervals(sessions, active_quality, active_engine)

    emit({
        "type": "ready",
        "engine": active_engine,
        "quality": config["quality"],
        "resolved_quality": config["resolved_quality"],
        "auto_summary": config["auto_summary"],
        "model": active_model,
        "mlx_available": has_mlx_whisper(),
        "mlx_audio_available": has_mlx_audio(),
        "onnx_asr_available": has_onnx_asr(),
        "onnx_asr_qualities": sorted(get_supported_onnx_qualities()),
        "ram_gb": get_system_ram_gb(),
        "vad": "silero",
        "cpu_threads": CPU_THREADS,
    })
    start_fast_peek_preload()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req, parse_err = parse_worker_request_line(line)
        if parse_err is not None or req is None:
            emit({"id": "", "ok": False, "text": "", "error": parse_err or "invalid_json"})
            continue

        cmd = req.get("cmd", "")
        req_id = req.get("id", "")

        if cmd == "quit":
            emit({"id": req_id, "ok": True, "bye": True})
            break

        if cmd == "set_config":
            t0 = time.perf_counter()
            if isinstance(req.get("deck_words_ja"), list):
                config["deck_words_ja"] = [
                    str(w).strip() for w in req["deck_words_ja"] if str(w).strip()
                ][:40]
            if req.get("hint_lang") in ("jp_only", "mixed", "es_only"):
                config["hint_lang"] = req["hint_lang"]
            req_quality = req.get("quality")
            if req_quality in ALL_STT_QUALITIES:
                config["quality"] = req_quality
            if "custom_model_path" in req:
                config["custom_model_path"] = str(req.get("custom_model_path") or "").strip()[:500]

            custom_ref = config["custom_model_path"]
            if custom_ref and re.match(r"^https?://", custom_ref.lower()):
                config["active_custom_path"] = custom_ref
                config["custom_model_tier"] = "medium"
                config["custom_model_size_mb"] = None
                config["auto_summary"] = "API HTTP de voz"
                config["fallback_note"] = ""
                emit({
                    "id": req_id,
                    "ok": True,
                    "quality": config["quality"],
                    "resolved_quality": config["resolved_quality"],
                    "auto_summary": config["auto_summary"],
                    "fallback_note": "",
                    "model": custom_ref,
                    "engine": "http-asr",
                    "custom_model_path": custom_ref,
                    "custom_model_tier": "medium",
                    "custom_model_size_mb": None,
                    "deck_words_count": len(config["deck_words_ja"]),
                    "ms": int((time.perf_counter() - t0) * 1000),
                })
                continue

            if custom_ref:
                tier_id, tier_label, size_mb = detect_custom_model_tier(custom_ref)
                tier_interval_q = "fast" if tier_id == "fast" else ("deep" if tier_id == "high" else "medium")
                if custom_ref != config["active_custom_path"]:
                    try:
                        old_wm = wm
                        wm = None
                        del old_wm
                        gc.collect()
                        clear_mlx_memory()

                        new_wm = load_custom_stt_model(custom_ref, allow_download=True)
                        wm = new_wm
                        config["active_custom_path"] = custom_ref
                        config["custom_model_tier"] = tier_id
                        config["custom_model_size_mb"] = size_mb
                        config["resolved_quality"] = tier_interval_q
                        config["engine"] = str(getattr(wm, "engine_name", "faster-whisper"))
                        config["model"] = custom_ref
                        config["auto_summary"] = f"Propio ({tier_label})"
                        config["fallback_note"] = ""
                        release_fast_peek_helper()
                        _apply_session_intervals(sessions, tier_interval_q, config["engine"])
                        start_fast_peek_preload()
                    except Exception as exc:
                        # Fallback seguro: si el modelo propio falla, usar el predeterminado sin romper la escucha
                        config["active_custom_path"] = ""
                        config["custom_model_tier"] = ""
                        config["custom_model_size_mb"] = None
                        if config["quality"] == "auto":
                            fb_q, _fb_sum = resolve_auto_quality(
                                hint_lang=config["hint_lang"],
                                has_mlx=has_mlx_whisper(),
                                has_mlx_audio_rt=has_mlx_audio(),
                                has_onnx_asr_rt=has_onnx_asr(),
                                ram_gb=get_system_ram_gb(),
                                cached_qualities=detect_cached_qualities(),
                                onnx_qualities=get_supported_onnx_qualities(),
                            )
                        else:
                            fb_q, _fb_note = resolve_effective_quality(
                                config["quality"],
                                has_mlx_audio_rt=has_mlx_audio(),
                                has_onnx_asr_rt=has_onnx_asr(),
                                has_mlx=has_mlx_whisper(),
                                onnx_qualities=get_supported_onnx_qualities(),
                            )
                        if wm is None:
                            try:
                                wm = load_whisper_model(
                                    QUALITY_TO_MODEL[fb_q],
                                    allow_download=False,
                                    quality=fb_q,
                                    prefer_mlx=True,
                                )
                            except Exception:
                                wm, _fv, _vm, fb_q, _mn, _rs = boot_models()
                        config["resolved_quality"] = fb_q
                        config["engine"] = str(getattr(wm, "engine_name", "faster-whisper"))
                        config["model"] = _model_id_for_loaded(fb_q, config["engine"])
                        fb_label = QUALITY_DISPLAY_LABELS.get(fb_q, fb_q)
                        short_reason = str(exc or "").strip().split("\n")[0][:100]
                        config["auto_summary"] = f"Predeterminado → {fb_label}"
                        config["fallback_note"] = (
                            f"Modelo propio no disponible ({short_reason}); usando predeterminado ({fb_label})"
                            if short_reason
                            else f"Modelo propio no disponible; usando predeterminado ({fb_label})"
                        )
                        release_fast_peek_helper()
                        _apply_session_intervals(sessions, fb_q, config["engine"])
                        start_fast_peek_preload()

                emit({
                    "id": req_id,
                    "ok": True,
                    "quality": config["quality"],
                    "resolved_quality": config["resolved_quality"],
                    "auto_summary": config["auto_summary"],
                    "fallback_note": config["fallback_note"],
                    "model": config["model"],
                    "engine": config["engine"],
                    "custom_model_path": config["active_custom_path"],
                    "custom_model_tier": config["custom_model_tier"] or None,
                    "custom_model_size_mb": config["custom_model_size_mb"],
                    "deck_words_count": len(config["deck_words_ja"]),
                    "ms": int((time.perf_counter() - t0) * 1000),
                })
                continue

            had_active_custom = bool(config["active_custom_path"])
            if had_active_custom:
                config["active_custom_path"] = ""
                config["custom_model_tier"] = ""
                config["custom_model_size_mb"] = None

            if config["quality"] == "auto":
                target_quality, target_summary = resolve_auto_quality(
                    hint_lang=config["hint_lang"],
                    has_mlx=has_mlx_whisper(),
                    has_mlx_audio_rt=has_mlx_audio(),
                    has_onnx_asr_rt=has_onnx_asr(),
                    ram_gb=get_system_ram_gb(),
                    cached_qualities=detect_cached_qualities(),
                    onnx_qualities=get_supported_onnx_qualities(),
                )
                fallback_note = ""
            else:
                target_quality, fallback_note = resolve_effective_quality(
                    config["quality"],
                    has_mlx_audio_rt=has_mlx_audio(),
                    has_onnx_asr_rt=has_onnx_asr(),
                    has_mlx=has_mlx_whisper(),
                    onnx_qualities=get_supported_onnx_qualities(),
                )
                target_summary = QUALITY_DISPLAY_LABELS.get(target_quality, target_quality)

            if target_quality in QUALITY_TO_MODEL and (had_active_custom or target_quality != config["resolved_quality"]):
                target_model = QUALITY_TO_MODEL[target_quality]
                try:
                    # Liberar primero el modelo anterior en 8 GB M1 antes de cargar uno nuevo pesado
                    old_wm = wm
                    wm = None
                    del old_wm
                    gc.collect()
                    clear_mlx_memory()

                    new_wm = load_whisper_model(
                        target_model,
                        allow_download=True,
                        quality=target_quality,
                        prefer_mlx=True,
                    )
                    wm = new_wm
                    config["resolved_quality"] = target_quality
                    config["auto_summary"] = target_summary
                    config["fallback_note"] = fallback_note
                    config["engine"] = str(getattr(wm, "engine_name", "faster-whisper"))
                    config["model"] = _model_id_for_loaded(target_quality, config["engine"])
                    release_fast_peek_helper()
                    _apply_session_intervals(sessions, target_quality, config["engine"])
                    start_fast_peek_preload()
                except Exception as exc:
                    # Intentar restaurar el modelo previo en caché si falló el cambio
                    if wm is None:
                        prev_q = config["resolved_quality"]
                        try:
                            wm = load_whisper_model(
                                QUALITY_TO_MODEL[prev_q],
                                allow_download=False,
                                quality=prev_q,
                                prefer_mlx=True,
                            )
                        except Exception:
                            wm, _fv, _vm, prev_q, _mn, _rs = boot_models()
                            config["resolved_quality"] = prev_q
                            config["engine"] = str(getattr(wm, "engine_name", "faster-whisper"))
                            config["model"] = _model_id_for_loaded(prev_q, config["engine"])
                    emit({
                        "id": req_id,
                        "ok": False,
                        "quality": config["quality"],
                        "resolved_quality": config["resolved_quality"],
                        "auto_summary": config["auto_summary"],
                        "fallback_note": config["fallback_note"],
                        "model": config["model"],
                        "engine": config["engine"],
                        "error": str(exc),
                    })
                    continue
            else:
                config["auto_summary"] = target_summary
                config["fallback_note"] = fallback_note

            emit({
                "id": req_id,
                "ok": True,
                "quality": config["quality"],
                "resolved_quality": config["resolved_quality"],
                "auto_summary": config["auto_summary"],
                "fallback_note": config["fallback_note"],
                "model": config["model"],
                "engine": config["engine"],
                "deck_words_count": len(config["deck_words_ja"]),
                "ms": int((time.perf_counter() - t0) * 1000),
            })
            continue

        if cmd == "set_screen_context":
            if isinstance(req.get("context_words"), list):
                cleaned_ctx = []
                seen_ctx = set()
                for item in req["context_words"]:
                    w = str(item or "").strip()
                    if not w or len(w) > 20 or w in seen_ctx:
                        continue
                    seen_ctx.add(w)
                    cleaned_ctx.append(w)
                    if len(cleaned_ctx) >= 25:
                        break
                config["screen_context_words"] = cleaned_ctx
            if isinstance(req.get("recent_lines"), list):
                cleaned_lines = []
                for item in req["recent_lines"]:
                    ln = str(item or "").strip().replace("\n", " ")[:60]
                    if ln:
                        cleaned_lines.append(ln)
                        sys_ref_buf.add_sub_text(ln)
                config["screen_recent_lines"] = cleaned_lines[-3:]
            emit({
                "id": req_id,
                "ok": True,
                "context_words_count": len(config["screen_context_words"]),
                "recent_lines_count": len(config["screen_recent_lines"]),
            })
            continue

        if cmd == "stream_reset":
            channel = str(req.get("channel") or "mic")
            if channel == "sys_ref":
                sys_ref_buf.reset()
            else:
                sessions.get(channel, sessions["mic"]).reset(clear_music=True)
            emit({"id": req_id, "ok": True, "state": "idle", "word_detected": False})
            continue

        if cmd == "stream_chunk":
            try:
                raw_pcm_b64 = str(req.get("pcm16_b64", "") or "")
                finalize = bool(req.get("finalize", False))
                channel = str(req.get("channel") or "mic")
                chunk_f32 = (
                    decode_pcm16_b64_to_float32(raw_pcm_b64)
                    if raw_pcm_b64
                    else np.zeros((0,), dtype=np.float32)
                )
                if channel == "sys_ref":
                    if chunk_f32.size > 0:
                        sys_ref_buf.push_audio(chunk_f32)
                    emit({"id": req_id, "ok": True, "state": "idle", "word_detected": False})
                    continue

                if channel == "screen_sub" and chunk_f32.size > 0:
                    sys_ref_buf.push_audio(chunk_f32)

                hint_lang = "jp_only" if channel == "practice" else str(req.get("hint_lang") or config["hint_lang"] or "mixed")
                deck_words = [] if channel == "practice" else req.get("deck_words_ja")
                if not isinstance(deck_words, list):
                    deck_words = [] if channel == "practice" else config["deck_words_ja"]
                active_session = sessions.get(channel, sessions["mic"])
                # Los modelos exclusivos JP bloquean español (sin auxiliar ES).
                helper_for_call = None
                # Parakeet (solo ES) usa auxiliar JP únicamente para subtítulos/práctica explícitamente en japonés.
                jp_helper_for_call = (
                    ensure_jp_helper()
                    if (
                        getattr(wm, "spanish_only", False)
                        and channel in ("screen_sub", "practice")
                    )
                    else None
                )
                fast_peek_for_call = (
                    ensure_fast_peek_helper()
                    if channel == "screen_sub"
                    else None
                )
                res = active_session.push_chunk(
                    chunk_f32,
                    vad_model,
                    wm,
                    fw_vad,
                    hint_lang,
                    deck_words,
                    finalize=finalize,
                    screen_context_words=[] if channel == "practice" else config["screen_context_words"],
                    screen_recent_lines=[] if channel == "practice" else config["screen_recent_lines"],
                    sys_ref_buf=sys_ref_buf if channel == "mic" else None,
                    es_helper_wm=helper_for_call,
                    jp_helper_wm=jp_helper_for_call,
                    fast_peek_wm=fast_peek_for_call,
                )
                if channel == "screen_sub":
                    if res.get("partial_text"):
                        sys_ref_buf.add_sub_text(res["partial_text"])
                    if res.get("text"):
                        sys_ref_buf.add_sub_text(res["text"])
                res["id"] = req_id
                emit(res)
            except Exception as exc:
                emit({"id": req_id, "ok": False, "state": "idle", "word_detected": False, "error": str(exc)})
            continue

        try:
            emit(
                handle_direct_request(
                    wm,
                    fw_vad,
                    req,
                    config["hint_lang"],
                    config["deck_words_ja"],
                    es_helper_wm=None,
                    jp_helper_wm=None,
                )
            )
        except Exception as exc:
            emit({
                "id": req_id,
                "ok": False,
                "text": "",
                "ignored": False,
                "error": str(exc),
            })


if __name__ == "__main__":
    main()
