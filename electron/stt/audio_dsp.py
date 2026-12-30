"""Audio decoding, silence trimming, music detection, VAD, and echo scoring helpers."""

import base64
from collections import deque
import io
import os
import re
import sys
import tempfile
import threading
import time
import wave

import numpy as np

SAMPLE_RATE = 16000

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

