"""Local/custom ASR model metadata inspection, tier detection, and bundled lookup."""

import json
import os
import re
import sys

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

