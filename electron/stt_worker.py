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

import numpy as np

# Forzar UTF-8 sin buffering en stdin/stdout
try:
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", write_through=True)
except Exception:
    pass

SAMPLE_RATE = 16000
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
    """Devuelve True cuando onnx-asr está instalado (CPU rápido para Parakeet)."""
    global _ONNX_ASR_AVAILABLE_CACHE
    if _ONNX_ASR_AVAILABLE_CACHE is not None:
        return _ONNX_ASR_AVAILABLE_CACHE
    try:
        import onnx_asr  # noqa: F401

        _ONNX_ASR_AVAILABLE_CACHE = True
    except Exception:
        _ONNX_ASR_AVAILABLE_CACHE = False
    return _ONNX_ASR_AVAILABLE_CACHE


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
):
    """Mapea modelos exclusivos de MLX/ONNX a su fallback real en Windows/CPU sin engañar a la UI."""
    if quality in MLX_AUDIO_QUALITY_TO_SPEC and not has_mlx_audio_rt:
        if has_mlx:
            fallback_q = "deep" if quality in ("cohere", "qwen3_asr_large") else "turbo"
        else:
            # En Windows/Linux CPU, large-v3-turbo es ~5.6× más lento que tiempo real; usar small (medium)
            fallback_q = "medium"
        return fallback_q, "Solo Mac MLX"
    if quality == "parakeet_es" and not has_onnx_asr_rt and not has_mlx_audio_rt:
        return "medium", "Requiere onnx-asr"
    return quality, ""


def resolve_auto_quality(
    hint_lang: str = "mixed",
    has_mlx: bool = False,
    has_mlx_audio_rt: bool = False,
    has_onnx_asr_rt: bool = False,
    ram_gb: float = 8.0,
    cached_qualities=None,
):
    """Selector determinista para el modo 'auto': seguro en 8 GB RAM y enfocado en ES + JP."""
    cached = set(cached_qualities or ())
    allow_heavy = float(ram_gb) > 12.0
    mode = str(hint_lang or "mixed")

    def _allowed(q: str) -> bool:
        if q in HEAVY_ON_8GB_QUALITIES and not allow_heavy:
            return False
        if q in MLX_AUDIO_QUALITY_TO_SPEC and not has_mlx_audio_rt:
            return False
        if q in ONNX_ASR_QUALITY_TO_SPEC and not has_onnx_asr_rt:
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


def normalize_model_lang(raw_lang, text: str = "") -> str:
    """Normaliza etiquetas de idioma de modelos MLX Audio/ONNX a códigos ISO cortos."""
    s = str(raw_lang or "").strip().lower()
    if s in ("ja", "jp", "jpn", "japanese"):
        return "ja"
    if s in ("es", "spa", "spanish"):
        return "es"
    if s in ("en", "eng", "english"):
        return "en"
    if s in ("zh", "zho", "cmn", "chinese", "cantonese"):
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


class SimpleSegment:
    """Segmento ligero compatible con la interfaz de faster-whisper."""

    def __init__(self, text: str, avg_logprob: float = 0.0, no_speech_prob: float = 0.0):
        self.text = text
        self.avg_logprob = float(avg_logprob)
        self.no_speech_prob = float(no_speech_prob)


class MlxWhisperAdapter:
    """Adaptador para correr modelos Whisper en la GPU de Apple Silicon vía mlx-whisper."""

    def __init__(self, repo_id: str, japanese_only: bool = False, allow_download: bool = True):
        import mlx.core as mx
        import mlx_whisper
        from mlx_whisper.load_models import load_model
        from mlx_whisper.tokenizer import get_tokenizer

        self.repo_id = repo_id
        self.japanese_only = bool(japanese_only)
        self.spanish_only = False
        self.native_auto_lang = False
        self.engine_name = "mlx-whisper"
        self._mx = mx
        self._mlx_whisper = mlx_whisper

        with contextlib.redirect_stdout(sys.stderr):
            if not allow_download:
                from huggingface_hub import snapshot_download

                local_path = snapshot_download(repo_id=repo_id, local_files_only=True)
            else:
                local_path = repo_id

            self.local_path = local_path
            self.model = load_model(local_path, dtype=mx.float16)
            self._tokenizer = get_tokenizer(
                multilingual=self.model.is_multilingual,
                num_languages=self.model.num_languages,
                task="transcribe",
            )
            # Pre-poblar caché interna de ModelHolder para evitar recargas en transcribe()
            holder = mlx_whisper.transcribe.__globals__.get("ModelHolder")
            if holder is not None:
                holder.model = self.model
                holder.model_path = local_path

    def detect_language(self, audio_f32: np.ndarray):
        if self.japanese_only:
            return "ja", 1.0, [("ja", 1.0)]
        from mlx_whisper.audio import log_mel_spectrogram, pad_or_trim
        from mlx_whisper.decoding import detect_language as mlx_detect_lang

        audio_arr = self._mx.array(np.asarray(audio_f32, dtype=np.float32))
        mel = log_mel_spectrogram(pad_or_trim(audio_arr), n_mels=self.model.dims.n_mels)
        _tok, probs_list = mlx_detect_lang(self.model, mel, tokenizer=self._tokenizer)
        prob_dict = (
            probs_list
            if isinstance(probs_list, dict)
            else (probs_list[0] if probs_list else {})
        )
        if not prob_dict:
            return "es", 0.5, [("es", 0.5)]
        sorted_probs = sorted(
            ((str(k), float(v)) for k, v in prob_dict.items()),
            key=lambda kv: kv[1],
            reverse=True,
        )
        top_lang, top_prob = sorted_probs[0]
        return top_lang, top_prob, sorted_probs

    def transcribe(
        self,
        audio_f32: np.ndarray,
        language=None,
        initial_prompt=None,
        beam_size=None,
        best_of=None,
        temperature=0.0,
        repetition_penalty=None,
        no_repeat_ngram_size=None,
        without_timestamps=True,
        vad_filter=False,
        no_speech_threshold=0.6,
        log_prob_threshold=-1.0,
        compression_ratio_threshold=2.4,
        condition_on_previous_text=False,
    ):
        audio_arr = np.asarray(audio_f32, dtype=np.float32)
        kwargs = {
            "path_or_hf_repo": self.local_path,
            "verbose": False,
            "temperature": temperature,
            "compression_ratio_threshold": compression_ratio_threshold,
            "logprob_threshold": log_prob_threshold,
            "no_speech_threshold": no_speech_threshold,
            "condition_on_previous_text": condition_on_previous_text,
            "fp16": True,
        }
        if language:
            kwargs["language"] = language
        if initial_prompt:
            kwargs["initial_prompt"] = initial_prompt
        if without_timestamps:
            kwargs["without_timestamps"] = True

        with contextlib.redirect_stdout(sys.stderr):
            result = self._mlx_whisper.transcribe(audio_arr, **kwargs)
        raw_segs = result.get("segments") or []
        segs = []
        for s in raw_segs:
            txt = str(s.get("text", "") or "")
            if not txt:
                continue
            segs.append(
                SimpleSegment(
                    text=txt,
                    avg_logprob=float(s.get("avg_logprob", 0.0) or 0.0),
                    no_speech_prob=float(s.get("no_speech_prob", 0.0) or 0.0),
                )
            )
        if not segs and result.get("text"):
            segs.append(SimpleSegment(str(result.get("text", "") or ""), 0.0, 0.0))
        return iter(segs), {"language": language, "engine": self.engine_name}


def _detect_ct2_device_and_compute():
    """Auto-detecta CUDA para CTranslate2 (NVIDIA en Windows/Linux) con fallback seguro a CPU int8."""
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            return "cuda", "float16"
    except Exception:
        pass
    return "cpu", "int8"


def _get_onnx_preferred_providers(rt_module):
    """Ordena proveedores GPU disponibles en ONNX Runtime antes de CPUExecutionProvider."""
    preferred = [
        "CUDAExecutionProvider",
        "DmlExecutionProvider",
        "CoreMLExecutionProvider",
        "CPUExecutionProvider",
    ]
    try:
        avail = list(rt_module.get_available_providers() or [])
    except Exception:
        return None
    picked = [p for p in preferred if p in avail]
    return picked if picked else None


def _detect_transformers_device():
    """Auto-detecta CUDA o MPS para Transformers ASR con fallback a CPU."""
    try:
        import torch

        if torch.cuda.is_available():
            return 0
        if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return "mps"
    except Exception:
        pass
    return "cpu"


def compute_max_new_tokens(audio_samples: int, is_peek: bool = False) -> int:
    """Acota el máximo de tokens generados según duración real del audio (evita bucles lentos en todos los motores)."""
    dur = max(0.0, float(audio_samples) / float(SAMPLE_RATE))
    if is_peek:
        return max(36, min(144, int(dur * 20.0) + 28))
    return max(64, min(240, int(dur * 26.0) + 40))


def trim_audio_silence(
    audio_f32: np.ndarray,
    sr: int = SAMPLE_RATE,
    pad_ms: int = 120,
    rms_thresh: float = 0.0025,
) -> np.ndarray:
    """Recorta silencio muerto inicial/final en ventanas de 20 ms conservando padding natural."""
    arr = np.asarray(audio_f32, dtype=np.float32)
    frame = max(1, int(sr * 0.02))
    if arr.size < max(1600, frame * 2):
        return arr

    n_full = arr.size // frame
    trimmed_view = arr[: n_full * frame].reshape(n_full, frame)
    frame_rms = np.sqrt(np.mean(trimmed_view * trimmed_view, axis=1))
    active = np.nonzero(frame_rms >= float(rms_thresh))[0]
    has_tail = False
    if n_full * frame < arr.size:
        tail = arr[n_full * frame :]
        if float(np.sqrt(np.mean(tail * tail))) >= float(rms_thresh):
            has_tail = True

    if active.size == 0 and not has_tail:
        return arr

    pad_samples = max(0, int(sr * (float(pad_ms) / 1000.0)))
    first_idx = int(active[0]) if active.size > 0 else n_full
    start = max(0, first_idx * frame - pad_samples)
    if has_tail:
        end = arr.size
    else:
        end = min(arr.size, (int(active[-1]) + 1) * frame + pad_samples)

    if end - start < 1600:
        return arr
    return arr[start:end]


class MlxAudioAsrAdapter:
    """Adaptador unificado para modelos STT de mlx-audio (Cohere 2, Qwen3-ASR, Voxtral, Parakeet)."""

    def __init__(
        self,
        repo_id: str,
        family: str,
        allow_download: bool = True,
        spanish_only: bool = False,
    ):
        import mlx.core as mx
        from mlx_audio.stt.utils import load as mlx_audio_load

        self.repo_id = repo_id
        self.family = family
        self.spanish_only = bool(spanish_only)
        self.japanese_only = False
        self.native_auto_lang = not self.spanish_only
        self.engine_name = f"mlx-audio:{family}"
        self._mx = mx

        with contextlib.redirect_stdout(sys.stderr):
            if not allow_download:
                from huggingface_hub import snapshot_download

                local_path = snapshot_download(repo_id=repo_id, local_files_only=True)
            else:
                local_path = repo_id
            self.local_path = local_path
            self.model = mlx_audio_load(local_path)

    def detect_language(self, audio_f32: np.ndarray):
        if self.spanish_only:
            return "es", 1.0, [("es", 1.0)]
        return "auto", 0.5, [("es", 0.5), ("ja", 0.5)]

    def transcribe(
        self,
        audio_f32: np.ndarray,
        language=None,
        initial_prompt=None,
        beam_size=None,
        best_of=None,
        temperature=0.0,
        repetition_penalty=None,
        no_repeat_ngram_size=None,
        without_timestamps=True,
        vad_filter=False,
        no_speech_threshold=0.6,
        log_prob_threshold=-1.0,
        compression_ratio_threshold=2.4,
        condition_on_previous_text=False,
        is_peek: bool = False,
    ):
        audio_arr = np.asarray(audio_f32, dtype=np.float32)
        max_toks = compute_max_new_tokens(audio_arr.size, is_peek=is_peek)
        with contextlib.redirect_stdout(sys.stderr):
            if self.family == "cohere_asr_v2":
                lang_arg = language if language in ("ja", "es") else "auto"
                out = self.model.generate(
                    audio_arr,
                    language=lang_arg,
                    sample_rate=SAMPLE_RATE,
                    max_tokens=max_toks,
                    verbose=False,
                )
            elif self.family == "qwen3_asr":
                lang_arg = (
                    "Japanese"
                    if language == "ja"
                    else ("Spanish" if language == "es" else None)
                )
                out = self.model.generate(
                    audio_arr,
                    language=lang_arg,
                    max_tokens=max_toks,
                    temperature=0.0,
                    verbose=False,
                )
            elif self.family == "voxtral_realtime":
                out = self.model.generate(
                    self._mx.array(audio_arr),
                    max_tokens=max_toks,
                    temperature=0.0,
                    verbose=False,
                )
                clear_mlx_memory()
            elif self.family == "parakeet":
                out = self.model.generate(self._mx.array(audio_arr))
            else:
                try:
                    out = self.model.generate(audio_arr)
                except TypeError:
                    out = self.model.generate(self._mx.array(audio_arr))

        text = str(getattr(out, "text", out) or "").strip()
        raw_lang = getattr(out, "language", None)
        # Limpiar defensivamente cualquier tag 'language X<asr_text>' residual de Qwen3-ASR
        if "<asr_text>" in text and text.startswith("language "):
            tag_lang = text[len("language ") : text.find("<asr_text>")].strip()
            if tag_lang and not raw_lang:
                raw_lang = tag_lang
            text = text[text.find("<asr_text>") + len("<asr_text>") :].strip()
        if isinstance(raw_lang, list):
            raw_lang = raw_lang[0] if raw_lang else None
        norm_lang = (
            "es"
            if self.spanish_only
            else normalize_model_lang(raw_lang, text)
        )
        segs = [SimpleSegment(text, 0.0, 0.0)] if text else []
        return iter(segs), {
            "language": norm_lang,
            "raw_language": str(raw_lang) if raw_lang else "",
            "engine": self.engine_name,
        }


class OnnxAsrAdapter:
    """Adaptador rápido en CPU vía onnx-asr (Parakeet TDT 0.6B v3 int8 para español)."""

    def __init__(
        self,
        model_name: str,
        repo_id: str,
        quantization: str = "int8",
        check_file: str = "encoder-model.int8.onnx",
        allow_download: bool = True,
    ):
        import onnx_asr
        import onnxruntime as rt

        self.model_name = model_name
        self.repo_id = repo_id
        self.engine_name = "onnx-asr"
        self.spanish_only = True
        self.japanese_only = False
        self.native_auto_lang = False

        with contextlib.redirect_stdout(sys.stderr):
            if not allow_download:
                from huggingface_hub import try_to_load_from_cache

                cached = try_to_load_from_cache(repo_id=repo_id, filename=check_file)
                if not isinstance(cached, str) or not os.path.exists(cached):
                    raise FileNotFoundError(f"ONNX model not cached: {repo_id}")
            sess_opts = rt.SessionOptions()
            sess_opts.intra_op_num_threads = CPU_THREADS
            providers = _get_onnx_preferred_providers(rt)
            load_kwargs = {"quantization": quantization, "sess_options": sess_opts}
            if providers:
                try:
                    self.model = onnx_asr.load_model(
                        model_name,
                        providers=providers,
                        **load_kwargs,
                    )
                except TypeError:
                    self.model = onnx_asr.load_model(model_name, **load_kwargs)
            else:
                self.model = onnx_asr.load_model(model_name, **load_kwargs)

    def detect_language(self, audio_f32: np.ndarray):
        return "es", 1.0, [("es", 1.0)]

    def transcribe(
        self,
        audio_f32: np.ndarray,
        language=None,
        initial_prompt=None,
        beam_size=None,
        best_of=None,
        temperature=0.0,
        repetition_penalty=None,
        no_repeat_ngram_size=None,
        without_timestamps=True,
        vad_filter=False,
        no_speech_threshold=0.6,
        log_prob_threshold=-1.0,
        compression_ratio_threshold=2.4,
        condition_on_previous_text=False,
        is_peek: bool = False,
    ):
        audio_arr = np.asarray(audio_f32, dtype=np.float32)
        with contextlib.redirect_stdout(sys.stderr):
            res = self.model.recognize(audio_arr, sample_rate=SAMPLE_RATE)
        if isinstance(res, list):
            text = " ".join(str(x or "").strip() for x in res if str(x or "").strip()).strip()
        else:
            text = str(res or "").strip()
        segs = [SimpleSegment(text, 0.0, 0.0)] if text else []
        return iter(segs), {"language": "es", "engine": self.engine_name}


class CustomOnnxAsrAdapter:
    """Adaptador flexible para cualquier modelo ONNX compatible con onnx-asr (local o repo)."""

    def __init__(
        self,
        model_ref: str,
        is_local: bool = False,
        spanish_only: bool = False,
        japanese_only: bool = False,
    ):
        import onnx_asr
        import onnxruntime as rt

        self.model_ref = model_ref
        self.engine_name = "onnx-asr"
        self.spanish_only = bool(spanish_only)
        self.japanese_only = bool(japanese_only)
        self.native_auto_lang = not (self.spanish_only or self.japanese_only)

        with contextlib.redirect_stdout(sys.stderr):
            sess_opts = rt.SessionOptions()
            sess_opts.intra_op_num_threads = CPU_THREADS
            providers = _get_onnx_preferred_providers(rt)
            if is_local:
                try:
                    if providers:
                        self.model = onnx_asr.load_model(
                            model_ref,
                            path=model_ref,
                            sess_options=sess_opts,
                            providers=providers,
                        )
                    else:
                        self.model = onnx_asr.load_model(
                            model_ref,
                            path=model_ref,
                            sess_options=sess_opts,
                        )
                except TypeError:
                    try:
                        self.model = onnx_asr.load_model(
                            model_ref,
                            path=model_ref,
                            sess_options=sess_opts,
                        )
                    except TypeError:
                        self.model = onnx_asr.load_model(model_ref, sess_options=sess_opts)
            else:
                if providers:
                    try:
                        self.model = onnx_asr.load_model(
                            model_ref,
                            sess_options=sess_opts,
                            providers=providers,
                        )
                    except TypeError:
                        self.model = onnx_asr.load_model(model_ref, sess_options=sess_opts)
                else:
                    self.model = onnx_asr.load_model(model_ref, sess_options=sess_opts)

    def detect_language(self, audio_f32: np.ndarray):
        if self.japanese_only:
            return "ja", 1.0, [("ja", 1.0)]
        if self.spanish_only:
            return "es", 1.0, [("es", 1.0)]
        return "auto", 0.5, [("es", 0.5), ("ja", 0.5)]

    def transcribe(
        self,
        audio_f32: np.ndarray,
        language=None,
        initial_prompt=None,
        beam_size=None,
        best_of=None,
        temperature=0.0,
        repetition_penalty=None,
        no_repeat_ngram_size=None,
        without_timestamps=True,
        vad_filter=False,
        no_speech_threshold=0.6,
        log_prob_threshold=-1.0,
        compression_ratio_threshold=2.4,
        condition_on_previous_text=False,
        is_peek: bool = False,
    ):
        audio_arr = np.asarray(audio_f32, dtype=np.float32)
        with contextlib.redirect_stdout(sys.stderr):
            res = self.model.recognize(audio_arr, sample_rate=SAMPLE_RATE)
        if isinstance(res, list):
            text = " ".join(str(x or "").strip() for x in res if str(x or "").strip()).strip()
        else:
            text = str(res or "").strip()
        norm_lang = (
            "ja"
            if self.japanese_only
            else ("es" if self.spanish_only else normalize_model_lang(language, text))
        )
        segs = [SimpleSegment(text, 0.0, 0.0)] if text else []
        return iter(segs), {"language": norm_lang, "engine": self.engine_name}


class TransformersAsrAdapter:
    """Adaptador universal para modelos ASR de Hugging Face / Transformers (Qwen, SenseVoice, Moonshine, Wav2Vec2, Whisper, etc.)."""

    def __init__(
        self,
        model_ref: str,
        japanese_only: bool = False,
        spanish_only: bool = False,
        local_files_only: bool = False,
    ):
        from transformers import pipeline

        self.model_ref = model_ref
        self.engine_name = "transformers-asr"
        self.japanese_only = bool(japanese_only)
        self.spanish_only = bool(spanish_only)
        self.native_auto_lang = not (self.japanese_only or self.spanish_only)

        with contextlib.redirect_stdout(sys.stderr):
            model_kwargs = {"local_files_only": True} if local_files_only else {}
            target_device = _detect_transformers_device()
            try:
                self.pipe = pipeline(
                    "automatic-speech-recognition",
                    model=model_ref,
                    device=target_device,
                    model_kwargs=model_kwargs if model_kwargs else None,
                )
            except Exception:
                if target_device == "cpu":
                    raise
                self.pipe = pipeline(
                    "automatic-speech-recognition",
                    model=model_ref,
                    device="cpu",
                    model_kwargs=model_kwargs if model_kwargs else None,
                )

    def detect_language(self, audio_f32: np.ndarray):
        if self.japanese_only:
            return "ja", 1.0, [("ja", 1.0)]
        if self.spanish_only:
            return "es", 1.0, [("es", 1.0)]
        return "auto", 0.5, [("es", 0.5), ("ja", 0.5)]

    def transcribe(
        self,
        audio_f32: np.ndarray,
        language=None,
        initial_prompt=None,
        beam_size=None,
        best_of=None,
        temperature=0.0,
        repetition_penalty=None,
        no_repeat_ngram_size=None,
        without_timestamps=True,
        vad_filter=False,
        no_speech_threshold=0.6,
        log_prob_threshold=-1.0,
        compression_ratio_threshold=2.4,
        condition_on_previous_text=False,
        is_peek: bool = False,
    ):
        audio_arr = np.asarray(audio_f32, dtype=np.float32)
        payload = {"raw": audio_arr, "sampling_rate": SAMPLE_RATE}
        max_toks = compute_max_new_tokens(audio_arr.size, is_peek=is_peek)
        gen_kwargs = {"max_new_tokens": max_toks}
        if language in ("ja", "es"):
            gen_kwargs["language"] = language
        with contextlib.redirect_stdout(sys.stderr):
            try:
                out = self.pipe(payload, generate_kwargs=gen_kwargs)
            except Exception:
                try:
                    out = self.pipe(payload, generate_kwargs={"max_new_tokens": max_toks})
                except Exception:
                    out = self.pipe(payload)
        if isinstance(out, dict):
            text = str(out.get("text", "") or "").strip()
            raw_lang = out.get("language")
        else:
            text = str(out or "").strip()
            raw_lang = None
        norm_lang = (
            "ja"
            if self.japanese_only
            else ("es" if self.spanish_only else normalize_model_lang(raw_lang or language, text))
        )
        segs = [SimpleSegment(text, 0.0, 0.0)] if text else []
        return iter(segs), {"language": norm_lang, "engine": self.engine_name}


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


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


BRACKET_TAG_RE = re.compile(
    r"\[[^\]]*\]|\([^\)]*\)|（[^）]*）|【[^】]*】|[♪♫🎵🎶]+|\*[^*]*\*"
)
HAS_WORD_CHAR_RE = re.compile(r"[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9\u3040-\u30ff\u4e00-\u9faf]")
ONLY_PUNCT_RE = re.compile(r"^[\s.,;:!?¡¿…\-—_。、！？・「」『』（）\(\)\[\]♪♫\"']+$")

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


def is_likely_music_audio(audio_f32: np.ndarray, sr: int = SAMPLE_RATE) -> bool:
    """Heurística ligera FFT + envolvente RMS para detectar música/BGM en subtítulos de anime."""
    if audio_f32.size < int(sr * 0.35):
        return False
    dur = float(audio_f32.size) / float(sr)
    x = audio_f32.astype(np.float32) - float(np.mean(audio_f32))
    spec = np.abs(np.fft.rfft(x)) ** 2
    freqs = np.fft.rfftfreq(x.size, d=1.0 / float(sr))
    total_pow = float(np.sum(spec)) + 1e-12
    sub_bass = float(np.sum(spec[freqs < 180.0])) / total_pow
    vocal_band = float(np.sum(spec[(freqs >= 250.0) & (freqs <= 3400.0)])) / total_pow
    hf_band = float(np.sum(spec[freqs > 4500.0])) / total_pow

    # Envolvente RMS en ventanas de 40 ms
    win = max(1, int(sr * 0.04))
    usable = (x.size // win) * win
    env_cv = 1.0
    quiet_frame_ratio = 1.0
    if usable >= win * 4:
        frames = x[:usable].reshape(-1, win)
        rms_env = np.sqrt(np.mean(frames * frames, axis=1))
        mean_rms = float(np.mean(rms_env))
        env_cv = float(np.std(rms_env) / (mean_rms + 1e-6))
        quiet_frame_ratio = float(np.mean(rms_env < (mean_rms * 0.35)))

    return (
        sub_bass > 0.42
        or (hf_band > 0.36 and vocal_band < 0.42)
        or (sub_bass > 0.28 and env_cv < 0.34)
        or (dur >= 1.2 and env_cv < 0.22 and vocal_band < 0.58)
        or (dur >= 0.9 and env_cv < 0.26 and quiet_frame_ratio < 0.08)
    )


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


def prepare_clean_speech_audio(
    audio: np.ndarray,
    sr: int = SAMPLE_RATE,
    max_agc_gain: float = 8.0,
    apply_preemphasis: bool = True,
    fast_mode: bool = False,
) -> np.ndarray:
    """
    Limpieza inteligente para voz lejana, baja o entrecortada:
    - Quita offset DC.
    - En modo normal aplica pasa-altos suave (~75 Hz) para eliminar zumbidos graves/aire.
    - En fast_mode omite FFT (O(N)) para peeks de subtítulos en vivo de baja latencia.
    - Pre-énfasis ligero (0.25) para realzar consonantes en micrófonos lejanos.
    - AGC adaptativo con limitador suave tanh para levantar voces muy bajas (rms >= 0.0012).
    """
    if audio.size < 32:
        return audio

    x = (audio - float(np.mean(audio))).astype(np.float32)

    if fast_mode:
        y = x
    else:
        # Pasa-altos vectorizado en frecuencia (rampa coseno suave 55..85 Hz)
        freqs = np.fft.rfftfreq(x.size, d=1.0 / float(sr))
        hp = np.ones_like(freqs, dtype=np.float32)
        low_mask = freqs <= 55.0
        mid_mask = (freqs > 55.0) & (freqs < 85.0)
        hp[low_mask] = 0.0
        hp[mid_mask] = 0.5 * (1.0 - np.cos(np.pi * (freqs[mid_mask] - 55.0) / 30.0))
        y = np.fft.irfft(np.fft.rfft(x) * hp, n=x.size).astype(np.float32)

    # Pre-énfasis ligero para mejorar nitidez de consonantes a distancia (solo micrófono)
    if apply_preemphasis and y.size > 1:
        y_pre = np.empty_like(y)
        y_pre[0] = y[0]
        y_pre[1:] = y[1:] - np.float32(0.25) * y[:-1]
        y = y_pre

    rms = float(np.sqrt(np.mean(y * y)))
    if 0.0012 < rms < 0.085:
        gain = min(float(max_agc_gain), 0.115 / rms)
        y = y * np.float32(gain)
        # Compresión suave tanh para evitar clipping si hay un golpe puntual
        peak = float(np.max(np.abs(y)))
        if peak > 0.85:
            y = np.tanh(y / np.float32(0.85)) * np.float32(0.92)

    return np.clip(y, -1.0, 1.0).astype(np.float32)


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


def decode_wav_to_16k_float32(raw_bytes: bytes):
    with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        nframes = wf.getnframes()
        pcm = wf.readframes(nframes)

    if nframes == 0 or framerate <= 0:
        return np.zeros((0,), dtype=np.float32)

    if sampwidth == 2:
        audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
    elif sampwidth == 4:
        audio = np.frombuffer(pcm, dtype=np.int32).astype(np.float32) / 2147483648.0
    elif sampwidth == 1:
        audio = (np.frombuffer(pcm, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sampwidth}")

    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)

    if framerate != SAMPLE_RATE and audio.size > 0:
        new_len = max(1, int(round(audio.size * float(SAMPLE_RATE) / float(framerate))))
        x_old = np.linspace(0.0, 1.0, num=audio.size, endpoint=False)
        x_new = np.linspace(0.0, 1.0, num=new_len, endpoint=False)
        audio = np.interp(x_new, x_old, audio).astype(np.float32)

    return audio.astype(np.float32)


def decode_any_audio_to_16k_float32(raw_bytes: bytes, mime_type: str) -> np.ndarray:
    is_wav = len(raw_bytes) >= 12 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WAVE"
    if is_wav:
        return decode_wav_to_16k_float32(raw_bytes)

    import av

    container = av.open(io.BytesIO(raw_bytes))
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=SAMPLE_RATE)
    chunks = []
    for frame in container.decode(audio=0):
        for resampled in resampler.resample(frame):
            chunks.append(resampled.to_ndarray()[0])
    container.close()
    if not chunks:
        return np.zeros((0,), dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32)


def decode_pcm16_b64_to_float32(pcm16_b64: str) -> np.ndarray:
    if not pcm16_b64:
        return np.zeros((0,), dtype=np.float32)
    raw = base64.b64decode(pcm16_b64)
    if len(raw) < 2:
        return np.zeros((0,), dtype=np.float32)
    if len(raw) % 2 == 1:
        raw = raw[:-1]
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def compute_chunk_vad_prob(vad_model, chunk_f32: np.ndarray) -> float:
    if chunk_f32.size < 512:
        return 0.0
    rms = float(np.sqrt(np.mean(chunk_f32 * chunk_f32)))
    if rms < 0.002:
        return 0.0
    usable = (chunk_f32.size // 512) * 512
    try:
        probs = vad_model(chunk_f32[:usable], num_samples=512)
        return float(max(0.0, min(1.0, float(np.max(probs)))))
    except Exception:
        return 0.0


KANA_LIVE_PROMPT = ""


def _compute_short_ct2_frames(feat_frames: int, n_mels: int) -> int:
    """Calcula el largo mínimo seguro (par) del espectrograma Mel para CTranslate2 sin bucles."""
    f = max(0, int(feat_frames))
    if int(n_mels) >= 128:
        # Whisper v3 / large-v3-turbo repite texto si se recorta por debajo de ~10 s
        nf = min(3000, max(1000, f + 250))
    else:
        nf = min(3000, max(300, f + 200))
    if nf % 2 == 1:
        nf = min(3000, nf + 1)
    return int(nf)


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

    likely_music = (
        (is_likely_music_audio(speech_audio, SAMPLE_RATE) or bool(session_music_active))
        if force_lang == "ja"
        else False
    )
    if force_lang == "ja" and likely_music and is_peek and not allow_vocal_over_music:
        return {
            "ok": True,
            "text": "",
            "language": "ja",
            "prob": 1.0,
            "ignored": True,
            "reason": "music_peek",
            "music_detected": True,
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

    kept_parts = []
    max_nsp = 0.0
    min_alp = 0.0
    last_raw_kept = ""
    for seg in segments_iter:
        nsp = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
        alp = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
        raw_seg_txt = getattr(seg, "text", "") or ""
        if force_lang == "ja":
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
                if likely_music and MUSIC_VOWEL_STUB_PEEK_RE.match(norm_part):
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
        else:
            if nsp >= 0.76 or alp <= -1.8:
                continue
            if nsp > max_nsp:
                max_nsp = nsp
            part = clean_transcript(raw_seg_txt, max_no_speech_prob=nsp)
            if part:
                kept_parts.append(part)
                last_raw_kept = raw_seg_txt

    raw_text = ("".join(kept_parts) if force_lang == "ja" else " ".join(kept_parts)).strip()
    raw_ended_sentence = bool(last_raw_kept.rstrip().endswith(("。", "！", "？", "!", "?")))
    if active_is_native_auto and force_lang != "ja":
        raw_reported_lang = str(tx_info.get("raw_language") or "").strip().lower()
        norm_detected = normalize_model_lang(tx_info.get("language") or raw_reported_lang, raw_text)
        has_ja_chars = bool(re.search(r"[\u3040-\u30ff\u4e00-\u9faf]", raw_text))
        if (
            raw_reported_lang
            and norm_detected not in ("es", "ja")
            and not has_ja_chars
        ):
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
            no_words_res["music_detected"] = bool(likely_music)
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
        ok_res["music_detected"] = bool(likely_music)
    return ok_res


ECHO_NORM_KEEP_RE = re.compile(r"[^a-záéíóúüñ0-9\u3040-\u309f\u4e00-\u9faf]+")


def normalize_echo_text(text: str) -> str:
    """Normaliza texto ES/JA (katakana -> hiragana, sin puntuación) para detectar eco de video."""
    if not text:
        return ""
    s = str(text).lower().strip()
    out_chars = []
    for ch in s:
        code = ord(ch)
        if 0x30A1 <= code <= 0x30F6:
            out_chars.append(chr(code - 0x60))
        else:
            out_chars.append(ch)
    norm = "".join(out_chars)
    return ECHO_NORM_KEEP_RE.sub("", norm)


def compute_text_overlap_ratio(mic_text: str, sub_text: str) -> float:
    nm = normalize_echo_text(mic_text)
    ns = normalize_echo_text(sub_text)
    if len(nm) < 2 or len(ns) < 2:
        return 0.0
    if nm in ns or (len(ns) >= 3 and ns in nm):
        return 1.0
    if len(nm) < 3 or len(ns) < 3:
        return 0.0
    bm = {nm[i : i + 2] for i in range(len(nm) - 1)}
    bs = {ns[i : i + 2] for i in range(len(ns) - 1)}
    if not bm:
        return 0.0
    return float(len(bm & bs)) / float(len(bm))


class SystemAudioRefBuffer:
    """Buffer circular del audio reproducido por la PC (loopback) + subtítulos recientes."""

    def __init__(self, max_seconds: float = 4.5, sr: int = SAMPLE_RATE):
        self.sr = int(sr)
        self.max_samples = max(self.sr, int(round(max_seconds * self.sr)))
        self.samples = np.zeros((0,), dtype=np.float32)
        self.last_push_ts = 0.0
        self.last_loud_ts = 0.0
        self.recent_rms = 0.0
        self.recent_sub_texts = deque(maxlen=16)

    def push_audio(self, chunk_f32: np.ndarray, now_ts=None):
        if chunk_f32 is None or chunk_f32.size == 0:
            return
        ts = time.monotonic() if now_ts is None else float(now_ts)
        arr = np.asarray(chunk_f32, dtype=np.float32).reshape(-1)
        rms = float(np.sqrt(np.mean(arr * arr)))
        self.last_push_ts = ts
        self.recent_rms = rms
        if rms >= 0.004:
            self.last_loud_ts = ts
        if self.samples.size == 0:
            merged = arr
        else:
            merged = np.concatenate((self.samples, arr))
        if merged.size > self.max_samples:
            merged = merged[-self.max_samples :]
        self.samples = merged.astype(np.float32, copy=False)

    def add_sub_text(self, text: str, now_ts=None):
        norm = normalize_echo_text(text)
        if len(norm) < 2:
            return
        ts = time.monotonic() if now_ts is None else float(now_ts)
        raw = str(text).strip()
        if self.recent_sub_texts:
            last_ts, _last_raw, last_norm = self.recent_sub_texts[-1]
            if last_norm == norm and (ts - last_ts) < 2.0:
                self.recent_sub_texts[-1] = (ts, raw, norm)
                return
        self.recent_sub_texts.append((ts, raw, norm))

    def is_active(self, max_age: float = 1.6, min_rms: float = 0.004, now_ts=None) -> bool:
        if self.samples.size < int(self.sr * 0.35):
            return False
        now = time.monotonic() if now_ts is None else float(now_ts)
        if (now - self.last_loud_ts) > max_age:
            return False
        tail_len = min(self.samples.size, int(self.sr * 0.6))
        tail = self.samples[-tail_len:]
        tail_rms = float(np.sqrt(np.mean(tail * tail)))
        return max(self.recent_rms, tail_rms) >= min_rms

    def get_tail(self, num_samples: int) -> np.ndarray:
        n = min(int(num_samples), self.samples.size)
        if n <= 0:
            return np.zeros((0,), dtype=np.float32)
        return self.samples[-n:]

    def reset(self, clear_subs: bool = False):
        self.samples = np.zeros((0,), dtype=np.float32)
        self.last_push_ts = 0.0
        self.last_loud_ts = 0.0
        self.recent_rms = 0.0
        if clear_subs:
            self.recent_sub_texts.clear()


def _stft_log_and_vocal(x: np.ndarray, norm_scale: float, n_fft: int = 512, hop: int = 160):
    """Espectrograma log-magnitud invariante al nivel (187–4000 Hz) + RMS vocal exacto por Parseval."""
    win = np.hanning(n_fft).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(x, n_fft)[::hop] * win
    mag = np.abs(np.fft.rfft(frames, axis=1))[:, 6:128]  # ~187..4000 Hz (122 bins)
    win_pow = float(np.sum(win * win))
    vocal_env = np.sqrt(
        2.0 * np.sum(mag * mag, axis=1) / (float(n_fft) * win_pow) + 1e-12
    ).astype(np.float32)
    log_mag = np.log1p((mag / (norm_scale * 24.0)) * 4.0).astype(np.float32)
    return log_mag, vocal_env


def compute_multiband_echo_score(
    mic_f32: np.ndarray,
    ref_f32: np.ndarray,
    sr: int = SAMPLE_RATE,
):
    """
    Devuelve (best_corr, mic_vocal_rms, aligned_ref_vocal_rms).
    Usa correlación 2D deslizante vectorizada sobre espectrograma STFT de banda estrecha
    (122 bins entre 187–4000 Hz, hop 10 ms): inmune a fase, EQ de parlantes, reverberación
    y volumen, con brecha amplia entre fuga real de PC y double-talk.
    """
    n_fft = 512
    hop = max(1, int(sr * 0.01))  # 10 ms por frame
    max_mic = int(3.2 * sr)
    mic = mic_f32[-max_mic:] if mic_f32.size > max_mic else mic_f32
    max_ref = mic.size + int(1.4 * sr)
    ref = ref_f32[-max_ref:] if ref_f32.size > max_ref else ref_f32

    if mic.size < int(0.32 * sr) or ref.size < mic.size or mic.size < n_fft:
        return 0.0, 0.0, 0.0

    mic_z = (mic - float(np.mean(mic))).astype(np.float32)
    ref_z = (ref - float(np.mean(ref))).astype(np.float32)
    m_rms_all = float(np.sqrt(np.mean(mic_z * mic_z))) + 1e-8
    r_rms_all = float(np.sqrt(np.mean(ref_z * ref_z))) + 1e-8

    M_spec, m_vocal = _stft_log_and_vocal(mic_z, m_rms_all, n_fft=n_fft, hop=hop)
    R_spec, r_vocal = _stft_log_and_vocal(ref_z, r_rms_all, n_fft=n_fft, hop=hop)
    T, F = M_spec.shape
    R_len = int(R_spec.shape[0])
    L = R_len - T + 1
    if T < 8 or L <= 0:
        return 0.0, 0.0, 0.0

    # Restar la media temporal por bin a M_spec cancela la EQ fija del parlante
    m0 = (M_spec - np.mean(M_spec, axis=0, keepdims=True)).astype(np.float64)
    m_norm = float(np.sqrt(np.sum(m0 * m0)))
    if m_norm < 1e-6:
        return 0.0, float(np.sqrt(np.mean(m_vocal * m_vocal))), 0.0

    # Correlación 2D deslizante vectorizada vía FFT batch sobre axis=0
    n_cfft = 1
    while n_cfft < R_len + T:
        n_cfft <<= 1
    R64 = R_spec.astype(np.float64)
    fft_r = np.fft.rfft(R64, n=n_cfft, axis=0)
    fft_m = np.fft.rfft(m0, n=n_cfft, axis=0)
    cross_total = np.sum(
        np.fft.irfft(fft_r * np.conj(fft_m), n=n_cfft, axis=0)[:L, :],
        axis=1,
    )

    # Varianza local exacta por bin mediante sumas acumuladas
    zrow = np.zeros((1, F), dtype=np.float64)
    cs1 = np.vstack((zrow, np.cumsum(R64, axis=0)))
    cs2 = np.vstack((zrow, np.cumsum(R64 * R64, axis=0)))
    win_sum = cs1[T:, :] - cs1[:L, :]
    win_sq = cs2[T:, :] - cs2[:L, :]
    win_var_total = np.maximum(
        0.0,
        np.sum(win_sq - (win_sum * win_sum) / float(T), axis=1),
    )
    denom = m_norm * np.sqrt(win_var_total)
    corr = np.zeros((L,), dtype=np.float64)
    valid = denom > 1e-6
    corr[valid] = cross_total[valid] / denom[valid]

    best_lag = int(np.argmax(corr))
    best_corr = float(np.clip(corr[best_lag], -1.0, 1.0))

    mic_vocal_rms = float(np.sqrt(np.mean(m_vocal * m_vocal)))
    aligned_ref_vocal = r_vocal[best_lag : best_lag + T]
    aligned_ref_rms = float(np.sqrt(np.mean(aligned_ref_vocal * aligned_ref_vocal)))

    # Protección: si el usuario pausó el video y empezó a hablar sobre el silencio final
    tail_len = max(6, int(T * 0.40))
    mic_tail_rms = float(np.sqrt(np.mean(m_vocal[-tail_len:] ** 2)))
    ref_tail_rms = float(np.sqrt(np.mean(aligned_ref_vocal[-tail_len:] ** 2)))
    if ref_tail_rms < 0.0025 and mic_tail_rms > 0.012:
        return 0.0, mic_vocal_rms, aligned_ref_rms

    # También proteger si en la mitad con más energía vocal del mic la referencia está en silencio
    half = max(4, T // 2)
    m_first = float(np.sqrt(np.mean(m_vocal[:half] ** 2)))
    m_second = float(np.sqrt(np.mean(m_vocal[half:] ** 2)))
    if m_second >= m_first:
        loud_mic, loud_ref = m_second, float(np.sqrt(np.mean(aligned_ref_vocal[half:] ** 2)))
    else:
        loud_mic, loud_ref = m_first, float(np.sqrt(np.mean(aligned_ref_vocal[:half] ** 2)))
    if loud_ref < 0.0025 and loud_mic > 0.012:
        return 0.0, mic_vocal_rms, aligned_ref_rms

    return best_corr, mic_vocal_rms, aligned_ref_rms


def is_pc_audio_echo(
    mic_f32: np.ndarray,
    sys_ref_buf,
    is_full_utterance: bool = False,
    now_ts=None,
):
    if sys_ref_buf is None:
        return False, 0.0
    max_age = 1.8 if is_full_utterance else 1.2
    if not sys_ref_buf.is_active(max_age=max_age, min_rms=0.0035, now_ts=now_ts):
        return False, 0.0

    ref_tail = sys_ref_buf.get_tail(mic_f32.size + int(1.4 * SAMPLE_RATE))
    corr, mic_rms, ref_rms = compute_multiband_echo_score(mic_f32, ref_tail, sr=SAMPLE_RATE)
    if ref_rms < 0.003:
        return False, corr

    if is_full_utterance:
        if corr >= 0.66:
            return True, corr
        if corr >= 0.58 and mic_rms <= max(0.025, ref_rms * 0.35):
            return True, corr
    else:
        if corr >= 0.70:
            return True, corr
        if corr >= 0.62 and mic_rms <= max(0.022, ref_rms * 0.32):
            return True, corr
    return False, corr


def matches_recent_sub_text(
    mic_text: str,
    sys_ref_buf,
    max_age: float = 10.0,
    now_ts=None,
) -> bool:
    if sys_ref_buf is None or not mic_text:
        return False
    nm = normalize_echo_text(mic_text)
    if len(nm) < 2:
        return False
    now = time.monotonic() if now_ts is None else float(now_ts)
    recent_norms = []
    for ts, _raw, norm in sys_ref_buf.recent_sub_texts:
        if (now - ts) <= max_age:
            recent_norms.append(norm)
            if compute_text_overlap_ratio(nm, norm) >= 0.45:
                return True
    if len(recent_norms) >= 2:
        joined = recent_norms[-2] + recent_norms[-1]
        if compute_text_overlap_ratio(nm, joined) >= 0.45:
            return True
    return False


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
                        elif self.music_active:
                            self.music_clear_probes += 1
                            if self.music_clear_probes >= 2:
                                self.music_active = False
                                self.music_clear_probes = 0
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
            was_music_active = bool(self.subtitle_mode and self.music_active)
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
                allow_vocal_over_music=(self.subtitle_mode and vad_prob >= 0.68),
                session_music_active=bool(self.subtitle_mode and self.music_active),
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


def resolve_bundled_model_dir(model_name: str):
    env_dir = os.environ.get("SUMIKOTO_WHISPER_MODELS_DIR", "").strip()
    if env_dir:
        candidate = os.path.join(env_dir, model_name)
        if os.path.isdir(candidate) and os.path.isfile(os.path.join(candidate, "model.bin")):
            return candidate
    return None


def _compute_local_path_size_bytes(target_path: str, max_entries: int = 250) -> int:
    if not target_path or not os.path.exists(target_path):
        return 0
    if os.path.isfile(target_path):
        try:
            return int(os.path.getsize(target_path))
        except Exception:
            return 0
    total = 0
    seen = 0
    stack = [(target_path, 0)]
    while stack and seen < max_entries:
        cur_dir, depth = stack.pop()
        if depth > 3:
            continue
        try:
            entries = list(os.scandir(cur_dir))
        except Exception:
            continue
        for entry in entries:
            if seen >= max_entries:
                break
            seen += 1
            try:
                if entry.is_dir(follow_symlinks=False):
                    stack.append((entry.path, depth + 1))
                elif entry.is_file(follow_symlinks=False):
                    total += int(entry.stat(follow_symlinks=False).st_size)
            except Exception:
                continue
    return total


def _read_model_config_architecture(folder: str) -> str:
    cfg_path = os.path.join(folder, "config.json")
    try:
        if not os.path.isfile(cfg_path) or os.path.getsize(cfg_path) > 65536:
            return ""
        with open(cfg_path, "r", encoding="utf-8") as f:
            parsed = json.load(f)
        if not isinstance(parsed, dict):
            return ""
        mt = parsed.get("model_type")
        if isinstance(mt, str) and mt.strip():
            return mt.strip()
        archs = parsed.get("architectures")
        if isinstance(archs, list) and archs and isinstance(archs[0], str):
            return archs[0].strip()
    except Exception:
        pass
    return ""


def inspect_custom_model_metadata(model_ref: str) -> dict:
    """Detecta formato, familia y arquitectura de cualquier modelo ASR (local, repo HF o URL HTTP)."""
    ref = str(model_ref or "").strip()
    low = ref.lower()
    if re.match(r"^https?://", low):
        return {"family": "http_asr", "format": "http", "architecture": "", "is_local": False}

    is_local = _looks_like_local_model_ref(ref)
    target = os.path.abspath(os.path.expanduser(ref)) if is_local else ref
    if is_local and os.path.isfile(target):
        target = os.path.dirname(target)

    arch = _read_model_config_architecture(target) if is_local and os.path.isdir(target) else ""
    haystack = f"{low} {arch.lower()}"

    if re.search(r"anime[-_ ]?whisper", haystack):
        family = "anime_whisper"
    elif "kotoba" in haystack:
        family = "kotoba"
    elif "qwen" in haystack:
        family = "qwen"
    elif "cohere" in haystack:
        family = "cohere"
    elif "voxtral" in haystack:
        family = "voxtral"
    elif re.search(r"parakeet|canary|nemo|gigaam", haystack):
        family = "parakeet"
    elif re.search(r"sense[-_ ]?voice|funasr", haystack):
        family = "sensevoice"
    elif "moonshine" in haystack:
        family = "moonshine"
    elif re.search(r"wav2vec|hubert|seamless|mms[-_ ]", haystack):
        family = "wav2vec2"
    elif "whisper" in haystack:
        family = "whisper"
    else:
        family = "generic_asr"

    fmt = "unknown"
    if is_local and os.path.isdir(target):
        if _dir_has_ext(target, (".gguf",)) or any(
            name.lower().startswith("ggml") and name.lower().endswith(".bin")
            for name in os.listdir(target)
        ):
            fmt = "ggml"
        elif os.path.isfile(os.path.join(target, "model.bin")):
            fmt = "ct2"
        elif _dir_has_ext(target, (".onnx",)):
            fmt = "onnx"
        elif _dir_has_ext(target, (".npz",)) or (_dir_has_ext(target, (".safetensors",)) and "mlx" in low):
            fmt = "mlx"
        elif _dir_has_ext(target, (".safetensors", ".pt")) or os.path.isfile(
            os.path.join(target, "pytorch_model.bin")
        ):
            fmt = "transformers"
    else:
        if low.endswith(".gguf") or "/ggml" in low:
            fmt = "ggml"
        elif "onnx" in low:
            fmt = "onnx"
        elif "mlx" in low:
            fmt = "mlx"
        elif "ct2" in low or "faster-whisper" in low:
            fmt = "ct2"

    return {
        "family": family,
        "format": fmt,
        "architecture": arch,
        "is_local": is_local,
    }


def detect_custom_model_tier(model_ref: str, size_bytes=None):
    """Clasifica cualquier modelo ASR/STT propio en (tier_id, tier_label, size_mb)."""
    ref = str(model_ref or "").strip()
    low = ref.lower()
    if re.match(r"^https?://", low):
        return "medium", "Medio", None
    if size_bytes is None and ref and os.path.exists(ref):
        size_bytes = _compute_local_path_size_bytes(ref)

    size_mb = None
    if isinstance(size_bytes, (int, float)) and size_bytes > 0:
        size_mb = round(float(size_bytes) / float(1024 * 1024), 1)
        if size_mb <= 300.0:
            return "fast", "Rápido", size_mb
        if size_mb <= 1150.0:
            return "medium", "Medio", size_mb
        return "high", "Alto", size_mb

    arch = ""
    if ref and os.path.isdir(ref):
        arch = _read_model_config_architecture(ref)
    haystack = f"{low} {arch.lower()}"

    if re.search(r"(?:^|[^a-z0-9])(?:tiny|base|nano|fast|lite|mini|250m|450m|0\.5b)(?:$|[^a-z0-9])", haystack):
        return "fast", "Rápido", None
    if "distil" in haystack:
        return "medium", "Medio", None
    if re.search(
        r"(?:^|[^a-z0-9])(?:large|v3|kotoba|anime|1\.7b|2b|3b|4b|7b|voxtral|heavy|deep)(?:$|[^a-z0-9])",
        haystack,
    ):
        return "high", "Alto", None
    if re.search(
        r"(?:^|[^a-z0-9])(?:small|medium|turbo|0\.6b|0\.8b|1b|1\.5b|parakeet|sensevoice|wav2vec2|qwen|cohere|moonshine)(?:$|[^a-z0-9])",
        haystack,
    ):
        return "medium", "Medio", None
    return "medium", "Medio", None


def _dir_has_ext(folder: str, exts) -> bool:
    try:
        for name in os.listdir(folder):
            low = name.lower()
            if any(low.endswith(ext) for ext in exts):
                return True
    except Exception:
        return False
    return False


def _looks_like_local_model_ref(ref: str) -> bool:
    if not ref:
        return False
    return (
        os.path.isabs(ref)
        or ref.startswith(".")
        or ref.startswith("~")
        or ("\\" in ref)
        or os.path.exists(ref)
    )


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
    if quality in ONNX_ASR_QUALITY_TO_SPEC:
        spec = ONNX_ASR_QUALITY_TO_SPEC[quality]
        if has_onnx_asr():
            try:
                return OnnxAsrAdapter(
                    spec["model"],
                    spec["repo"],
                    quantization=spec.get("quantization", "int8"),
                    check_file=spec.get("check_file", "encoder-model.int8.onnx"),
                    allow_download=allow_download,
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

    # 2. Cohere Transcribe 2 / Nano, Qwen3-ASR, Voxtral Mini 4B Realtime vía mlx-audio GPU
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
            return wm, fw_vad, vad_model, quality, model_name, auto_reason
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


def main():
    try:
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
        "ram_gb": get_system_ram_gb(),
        "vad": "silero",
        "cpu_threads": CPU_THREADS,
    })
    start_fast_peek_preload()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            emit({"id": "", "ok": False, "text": "", "error": "invalid_json"})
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
                            )
                        else:
                            fb_q, _fb_note = resolve_effective_quality(
                                config["quality"],
                                has_mlx_audio_rt=has_mlx_audio(),
                                has_onnx_asr_rt=has_onnx_asr(),
                                has_mlx=has_mlx_whisper(),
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
                )
                fallback_note = ""
            else:
                target_quality, fallback_note = resolve_effective_quality(
                    config["quality"],
                    has_mlx_audio_rt=has_mlx_audio(),
                    has_onnx_asr_rt=has_onnx_asr(),
                    has_mlx=has_mlx_whisper(),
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


if __name__ == "__main__":
    main()
