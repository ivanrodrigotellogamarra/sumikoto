"""ASR backend adapters and hardware device auto-detection."""

import contextlib
import gc
import os
import platform
import sys

import numpy as np

from .audio_dsp import SAMPLE_RATE, compute_max_new_tokens
from .text_filters import normalize_model_lang

if sys.platform == "darwin" and platform.machine().lower() in ("arm64", "aarch64"):
    CPU_THREADS = min(4, max(2, (os.cpu_count() or 4) // 2))
else:
    CPU_THREADS = min(8, max(2, os.cpu_count() or 4))


def clear_mlx_memory():
    """Libera memoria intermedia de MLX y Python (crítico en Macs con 8 GB unificados)."""
    try:
        gc.collect()
    except Exception:
        pass
    try:
        import mlx.core as mx

        if hasattr(mx, "clear_cache"):
            mx.clear_cache()
        elif hasattr(mx, "metal") and hasattr(mx.metal, "clear_cache"):
            mx.metal.clear_cache()
    except Exception:
        pass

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
    """Adaptador rápido en CPU vía onnx-asr (Parakeet TDT 0.6B v3, Cohere 2 Nano, Qwen3-ASR 0.6B)."""

    def __init__(
        self,
        model_name: str,
        repo_id: str,
        quantization: str = "int8",
        check_file: str = "encoder-model.int8.onnx",
        allow_download: bool = True,
        spanish_only: bool = True,
        native_auto_lang: bool = False,
        family: str = "parakeet",
    ):
        import onnx_asr
        import onnxruntime as rt

        self.model_name = model_name
        self.repo_id = repo_id
        self.family = str(family or "parakeet")
        self.engine_name = "onnx-asr"
        self.spanish_only = bool(spanish_only)
        self.japanese_only = False
        self.native_auto_lang = bool(native_auto_lang) and (not self.spanish_only)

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
        if self.spanish_only:
            with contextlib.redirect_stdout(sys.stderr):
                res = self.model.recognize(audio_arr, sample_rate=SAMPLE_RATE)
            if isinstance(res, list):
                text = " ".join(str(x or "").strip() for x in res if str(x or "").strip()).strip()
            else:
                text = str(res or "").strip()
            segs = [SimpleSegment(text, 0.0, 0.0)] if text else []
            return iter(segs), {"language": "es", "engine": self.engine_name}

        lang_arg = language if language in ("ja", "es") else None
        rec_kwargs = {"sample_rate": SAMPLE_RATE}
        if lang_arg:
            rec_kwargs["language"] = lang_arg

        with contextlib.redirect_stdout(sys.stderr):
            if (
                lang_arg is None
                and self.family != "cohere_asr_v2"
                and hasattr(self.model, "with_timestamps")
            ):
                try:
                    res = self.model.with_timestamps().recognize(audio_arr, **rec_kwargs)
                except Exception:
                    res = self.model.recognize(audio_arr, **rec_kwargs)
            else:
                try:
                    res = self.model.recognize(audio_arr, **rec_kwargs)
                except TypeError:
                    res = self.model.recognize(audio_arr, sample_rate=SAMPLE_RATE)

        def _extract_raw_lang(item):
            lang_val = getattr(item, "language", None)
            if lang_val:
                return lang_val
            meta = getattr(item, "metadata", None)
            if isinstance(meta, dict):
                return meta.get("language")
            return None

        raw_lang = None
        if isinstance(res, list):
            text = " ".join(
                str(getattr(x, "text", x) or "").strip()
                for x in res
                if str(getattr(x, "text", x) or "").strip()
            ).strip()
            if res:
                raw_lang = _extract_raw_lang(res[0])
        elif hasattr(res, "text"):
            text = str(getattr(res, "text", "") or "").strip()
            raw_lang = _extract_raw_lang(res)
        else:
            text = str(res or "").strip()

        norm_lang = normalize_model_lang(raw_lang or lang_arg, text)
        segs = [SimpleSegment(text, 0.0, 0.0)] if text else []
        return iter(segs), {
            "language": norm_lang,
            "raw_language": str(raw_lang or ""),
            "engine": self.engine_name,
        }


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
        lang_arg = language if language in ("ja", "es") else None
        rec_kwargs = {"sample_rate": SAMPLE_RATE}
        if lang_arg:
            rec_kwargs["language"] = lang_arg

        with contextlib.redirect_stdout(sys.stderr):
            if lang_arg is None and hasattr(self.model, "with_timestamps"):
                try:
                    res = self.model.with_timestamps().recognize(audio_arr, **rec_kwargs)
                except Exception:
                    res = self.model.recognize(audio_arr, sample_rate=SAMPLE_RATE)
            else:
                try:
                    res = self.model.recognize(audio_arr, **rec_kwargs)
                except TypeError:
                    res = self.model.recognize(audio_arr, sample_rate=SAMPLE_RATE)

        def _extract_raw_lang(item):
            lang_val = getattr(item, "language", None)
            if lang_val:
                return lang_val
            meta = getattr(item, "metadata", None)
            if isinstance(meta, dict):
                return meta.get("language")
            return None

        raw_lang = None
        if isinstance(res, list):
            text = " ".join(
                str(getattr(x, "text", x) or "").strip()
                for x in res
                if str(getattr(x, "text", x) or "").strip()
            ).strip()
            if res:
                raw_lang = _extract_raw_lang(res[0])
        elif hasattr(res, "text"):
            text = str(getattr(res, "text", "") or "").strip()
            raw_lang = _extract_raw_lang(res)
        else:
            text = str(res or "").strip()
        norm_lang = (
            "ja"
            if self.japanese_only
            else ("es" if self.spanish_only else normalize_model_lang(raw_lang or lang_arg, text))
        )
        segs = [SimpleSegment(text, 0.0, 0.0)] if text else []
        return iter(segs), {
            "language": norm_lang,
            "raw_language": str(raw_lang or ""),
            "engine": self.engine_name,
        }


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

