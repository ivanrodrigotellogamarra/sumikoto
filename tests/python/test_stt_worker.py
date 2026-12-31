"""Unit tests for pure helpers and orchestration logic in electron/stt_worker.py.

Written with standard-library unittest so tests run with both:
  - python3 -m unittest discover -s tests/python -v
  - pytest
"""

import base64
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import wave

import numpy as np

ELECTRON_DIR = Path(__file__).resolve().parents[2] / "electron"
if str(ELECTRON_DIR) not in sys.path:
    sys.path.insert(0, str(ELECTRON_DIR))

import stt_worker  # noqa: E402


SR = stt_worker.SAMPLE_RATE


def make_sine(freq_hz: float, duration_s: float, amp: float = 0.1, sr: int = SR) -> np.ndarray:
    t = np.arange(int(round(duration_s * sr)), dtype=np.float32) / float(sr)
    return (amp * np.sin(2.0 * np.pi * freq_hz * t)).astype(np.float32)


def make_varied_speech_like_signal(
    duration_s: float = 1.0,
    freqs=(450.0, 950.0, 1550.0, 2300.0, 700.0, 1900.0, 1100.0, 2600.0, 520.0, 1400.0),
    amps=(0.12, 0.04, 0.15, 0.06, 0.11, 0.02, 0.14, 0.08, 0.03, 0.13),
    seg_s: float = 0.1,
    sr: int = SR,
) -> np.ndarray:
    total = int(round(duration_s * sr))
    seg_len = max(1, int(round(seg_s * sr)))
    out = np.zeros((total,), dtype=np.float32)
    idx = 0
    step = 0
    while idx < total:
        end = min(total, idx + seg_len)
        n = end - idx
        t = np.arange(n, dtype=np.float32) / float(sr)
        f1 = freqs[step % len(freqs)]
        f2 = freqs[(step + 2) % len(freqs)] * 1.15
        a = amps[step % len(amps)]
        env = np.hanning(n).astype(np.float32)
        out[idx:end] = a * env * (0.65 * np.sin(2.0 * np.pi * f1 * t) + 0.35 * np.sin(2.0 * np.pi * f2 * t))
        idx = end
        step += 1
    return out


def encode_wav_bytes(
    samples: np.ndarray,
    framerate: int = SR,
    channels: int = 1,
    sampwidth: int = 2,
) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sampwidth)
        wf.setframerate(framerate)
        if samples.size == 0:
            wf.writeframes(b"")
        elif sampwidth == 2:
            pcm = np.clip(samples, -1.0, 1.0)
            wf.writeframes((pcm * 32767.0).astype(np.int16).tobytes())
        elif sampwidth == 4:
            pcm = np.clip(samples, -1.0, 1.0)
            wf.writeframes((pcm * 2147483647.0).astype(np.int32).tobytes())
        elif sampwidth == 1:
            pcm = np.clip(samples * 128.0 + 128.0, 0.0, 255.0).astype(np.uint8)
            wf.writeframes(pcm.tobytes())
        else:
            wf.writeframes(b"\x00" * (samples.size * sampwidth))
    return buf.getvalue()


class FakeSegment:
    def __init__(self, text: str, avg_logprob: float = -0.1, no_speech_prob: float = 0.05):
        self.text = text
        self.avg_logprob = avg_logprob
        self.no_speech_prob = no_speech_prob


class FakeWhisperModel:
    def __init__(
        self,
        segments=None,
        detect_result=("es", 0.9, [("es", 0.9), ("ja", 0.05)]),
    ):
        self.segments = segments if segments is not None else [FakeSegment("Hola mundo")]
        self.detect_result = detect_result
        self.detect_called = False
        self.last_transcribe_kwargs = None

    def detect_language(self, audio):
        self.detect_called = True
        return self.detect_result

    def transcribe(self, audio, **kwargs):
        self.last_transcribe_kwargs = kwargs
        return iter(self.segments), {"language": kwargs.get("language")}


class FakeFwVad:
    class VadOptions:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    def __init__(self, timestamps=None):
        self._timestamps = timestamps

    def get_speech_timestamps(self, audio, opts):
        if self._timestamps is not None:
            return self._timestamps
        if audio.size < 1600:
            return []
        return [{"start": 0, "end": int(audio.size)}]

    def collect_chunks(self, audio, ts):
        return [audio[t["start"] : t["end"]] for t in ts]


class FakeVadModel:
    def __init__(self, probs, raise_err: bool = False):
        self.probs = probs
        self.raise_err = raise_err
        self.calls = 0

    def __call__(self, audio, num_samples=512):
        self.calls += 1
        if self.raise_err:
            raise RuntimeError("vad boom")
        if callable(self.probs):
            return self.probs(self.calls, audio)
        return self.probs


class TestCleanTranscript(unittest.TestCase):
    def test_empty_and_punctuation_only(self):
        self.assertEqual(stt_worker.clean_transcript(""), "")
        self.assertEqual(stt_worker.clean_transcript("   \t\n  "), "")
        self.assertEqual(stt_worker.clean_transcript("..."), "")
        self.assertEqual(stt_worker.clean_transcript("！？"), "")

    def test_strips_brackets_and_music_tags(self):
        self.assertEqual(stt_worker.clean_transcript("[música] Hola (risa) mundo"), "Hola mundo")
        self.assertEqual(stt_worker.clean_transcript("[aplausos] ♪♪"), "")

    def test_drops_always_exact_hallucinations(self):
        for raw in ("Subtítulos.", "THANK YOU FOR WATCHING!", "チャンネル登録", "amara.org"):
            with self.subTest(raw=raw):
                self.assertEqual(stt_worker.clean_transcript(raw), "")

    def test_low_confidence_hallucinations_depend_on_no_speech_prob(self):
        self.assertEqual(stt_worker.clean_transcript("Gracias.", max_no_speech_prob=0.1), "Gracias.")
        self.assertEqual(stt_worker.clean_transcript("Gracias.", max_no_speech_prob=0.45), "")
        self.assertEqual(
            stt_worker.clean_transcript("ありがとうございます", max_no_speech_prob=0.1),
            "ありがとうございます",
        )
        self.assertEqual(
            stt_worker.clean_transcript("ありがとうございます", max_no_speech_prob=0.45),
            "",
        )

    def test_drops_hallucination_substrings_and_prompt_leaks(self):
        self.assertEqual(stt_worker.clean_transcript("Subtítulos por la comunidad"), "")
        self.assertEqual(
            stt_worker.clean_transcript("Conversación en español sobre aprender japonés: hola"),
            "",
        )

    def test_preserves_valid_mixed_text(self):
        self.assertEqual(stt_worker.clean_transcript("Hoy estudié 五十音"), "Hoy estudié 五十音")


class TestNormalizeAnimeSubtitleJa(unittest.TestCase):
    def test_empty_and_music_symbols(self):
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja(""), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("   "), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("♪ ラララ"), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("♫ こんにちは"), "")

    def test_maps_acoustic_tags_to_kana_expressions(self):
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("(音楽)"), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("(笑い)"), "あはは！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("(くすくす)"), "ふふっ")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("(叫び声)"), "ああああ！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("(ため息)"), "はぁ…")

    def test_rejects_foreign_garbage_and_non_japanese(self):
        for raw in ("привет", "안녕", "hello こんにちは", "12345"):
            with self.subTest(raw=raw):
                self.assertEqual(stt_worker.normalize_anime_subtitle_ja(raw), "")

    def test_rejects_music_only_and_credit_substrings(self):
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("次回予告です"), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("オープニング"), "")

    def test_normalizes_expressive_kana_and_punctuation(self):
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("ああああああ"), "ああああ！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("ええええ"), "えええ！？")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("はっ"), "はっ！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("えっ"), "えっ！？")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("あっ"), "あっ！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("すごい！！！"), "すごい！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("なに！？？？"), "なに！？")

    def test_rejects_non_expressive_loops_but_keeps_laughs(self):
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("そうそうそう"), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("ててててて"), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("あはは！"), "あはは！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("ふふふ"), "ふふふ")

    def test_confidence_and_no_speech_filters(self):
        self.assertEqual(
            stt_worker.normalize_anime_subtitle_ja("東京大学", avg_logprob=-0.85),
            "",
        )
        self.assertEqual(
            stt_worker.normalize_anime_subtitle_ja("東京に行く", avg_logprob=-0.85),
            "東京に行く",
        )
        self.assertEqual(
            stt_worker.normalize_anime_subtitle_ja("国際連合教育科学文化機関です", avg_logprob=-0.70),
            "",
        )
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("木", avg_logprob=-0.60), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("木", avg_logprob=-0.20), "木")
        self.assertEqual(
            stt_worker.normalize_anime_subtitle_ja("こんにちは", no_speech_prob=0.55),
            "",
        )
        self.assertEqual(
            stt_worker.normalize_anime_subtitle_ja("(笑い)", no_speech_prob=0.55),
            "あはは！",
        )

    def test_rejects_prolonged_and_sokuon_only_stubs(self):
        for stub in ("ーっ", "…っ", "ー!", "っっ…"):
            with self.subTest(stub=stub):
                self.assertEqual(stt_worker.normalize_anime_subtitle_ja(stub), "")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("はっ"), "はっ！")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("えっ"), "えっ！？")
        self.assertEqual(stt_worker.normalize_anime_subtitle_ja("ああああ"), "ああああ！")
        self.assertEqual(
            stt_worker.normalize_anime_subtitle_ja("恋は嘘をつけない"),
            "恋は嘘をつけない",
        )


class TestAudioSignalHelpers(unittest.TestCase):
    def test_is_likely_music_audio(self):
        short_clip = make_sine(80.0, 0.2)
        self.assertFalse(stt_worker.is_likely_music_audio(short_clip, SR))

        sub_bass = make_sine(80.0, 1.0, amp=0.2)
        self.assertTrue(stt_worker.is_likely_music_audio(sub_bass, SR))

        high_freq = make_sine(6000.0, 1.0, amp=0.2)
        self.assertTrue(stt_worker.is_likely_music_audio(high_freq, SR))

        # Pulsed vocal-band signal (speech-like envelope variation)
        parts = []
        for _ in range(5):
            parts.append(make_sine(1000.0, 0.15, amp=0.2))
            parts.append(np.zeros((int(SR * 0.15),), dtype=np.float32))
        pulsed_vocal = np.concatenate(parts)
        self.assertFalse(stt_worker.is_likely_music_audio(pulsed_vocal, SR))

        # Sustained continuous BGM (no pauses) -> True
        continuous_bgm = make_sine(440.0, 1.2, amp=0.14) + make_sine(880.0, 1.2, amp=0.10)
        self.assertTrue(stt_worker.is_likely_music_audio(continuous_bgm, SR))

        # Moderate bass + flat pad -> True
        bass_pad = make_sine(120.0, 1.0, amp=0.12) + make_sine(660.0, 1.0, amp=0.14)
        self.assertTrue(stt_worker.is_likely_music_audio(bass_pad, SR))

    def test_is_prompt_word_list_hallucination(self):
        deck = ["様", "そう", "俺", "来る", "何", "思う"]
        self.assertTrue(
            stt_worker.is_prompt_word_list_hallucination("様、そう、俺、来る、何、思う", deck)
        )
        self.assertTrue(
            stt_worker.is_prompt_word_list_hallucination("様、そう、俺", deck)
        )
        self.assertFalse(
            stt_worker.is_prompt_word_list_hallucination("今日はいい天気ですね", deck)
        )
        self.assertFalse(
            stt_worker.is_prompt_word_list_hallucination("そう、それで、うん。", deck)
        )

    def test_prepare_clean_speech_audio(self):
        tiny = np.zeros((16,), dtype=np.float32)
        self.assertIs(stt_worker.prepare_clean_speech_audio(tiny), tiny)

        # DC offset + 30 Hz hum should be attenuated strongly
        hum_with_dc = make_sine(30.0, 1.0, amp=0.2) + np.float32(0.35)
        cleaned_hum = stt_worker.prepare_clean_speech_audio(hum_with_dc, SR)
        self.assertEqual(cleaned_hum.dtype, np.float32)
        self.assertLess(abs(float(np.mean(cleaned_hum))), 0.01)
        self.assertLess(float(np.sqrt(np.mean(cleaned_hum**2))), 0.03)

        # Quiet 1000 Hz vocal tone boosted by AGC and clipped to [-1, 1]
        quiet = make_sine(1000.0, 0.5, amp=0.01)
        quiet_rms = float(np.sqrt(np.mean(quiet**2)))
        boosted = stt_worker.prepare_clean_speech_audio(quiet, SR)
        boosted_rms = float(np.sqrt(np.mean(boosted**2)))
        self.assertEqual(boosted.dtype, np.float32)
        self.assertGreater(boosted_rms, quiet_rms * 3.0)
        self.assertLessEqual(float(np.max(np.abs(boosted))), 1.0)

        # Sharp impulse with low RMS triggers soft tanh limiter
        spiky = np.full((SR // 2,), 0.005, dtype=np.float32)
        spiky += make_sine(1000.0, 0.5, amp=0.01)
        spiky[500] = 0.25
        limited = stt_worker.prepare_clean_speech_audio(spiky, SR)
        self.assertLessEqual(float(np.max(np.abs(limited))), 0.92 + 1e-5)

    def test_compute_chunk_vad_prob(self):
        vad = FakeVadModel(np.array([0.3, 1.4], dtype=np.float32))
        self.assertEqual(stt_worker.compute_chunk_vad_prob(vad, np.zeros((256,), dtype=np.float32)), 0.0)
        self.assertEqual(stt_worker.compute_chunk_vad_prob(vad, np.full((1024,), 0.0005, dtype=np.float32)), 0.0)
        self.assertEqual(vad.calls, 0)

        loud = make_sine(440.0, 0.1, amp=0.1)
        self.assertEqual(stt_worker.compute_chunk_vad_prob(vad, loud), 1.0)
        self.assertEqual(vad.calls, 1)

        err_vad = FakeVadModel(np.array([0.5]), raise_err=True)
        self.assertEqual(stt_worker.compute_chunk_vad_prob(err_vad, loud), 0.0)


class TestPrompts(unittest.TestCase):
    def test_build_initial_prompt(self):
        es_prompt = stt_worker.build_initial_prompt("es", ["猫"])
        self.assertIn("Conversación en español", es_prompt)

        ja_empty = stt_worker.build_initial_prompt("ja", [])
        self.assertNotIn("単語：", ja_empty)

        words = ["", "   ", "あ" * 17] + [f"語{i}" for i in range(45)]
        ja_prompt = stt_worker.build_initial_prompt("ja", words)
        self.assertIn("単語：", ja_prompt)
        listed = ja_prompt.split("単語：", 1)[1].split("、")
        self.assertEqual(len(listed), 35)
        self.assertNotIn("あ" * 17, listed)

    def test_build_subtitle_prompt(self):
        prompt = stt_worker.build_subtitle_prompt(
            deck_words_ja=["東京", "食べる", "走る"],
            context_words=["東京", "東京", "アニメ"],
            recent_lines=["最初の行", "二番目の行", "三番目の行！"],
        )
        self.assertTrue(prompt.startswith("日本語の動画字幕。"))
        self.assertLessEqual(len(prompt), 190)
        self.assertEqual(prompt.count("東京"), 1)
        self.assertNotIn("最初の行", prompt)
        self.assertIn("二番目の行。", prompt)
        self.assertIn("三番目の行！", prompt)
        self.assertNotIn("三番目の行！。", prompt)
        self.assertIn("単語：食べる、走る", prompt)

        huge = stt_worker.build_subtitle_prompt(
            deck_words_ja=[f"単語{i:02d}テスト" for i in range(30)],
            context_words=[f"文脈{i:02d}ワード" for i in range(30)],
            recent_lines=["これは非常に長いテスト用の字幕ラインです" * 2] * 4,
        )
        self.assertLessEqual(len(huge), 190)


class TestAudioDecoding(unittest.TestCase):
    def test_decode_wav_16bit_mono_16k_round_trip(self):
        src = make_sine(440.0, 0.1, amp=0.4)
        wav_bytes = encode_wav_bytes(src, framerate=SR, channels=1, sampwidth=2)
        out = stt_worker.decode_wav_to_16k_float32(wav_bytes)
        self.assertEqual(out.dtype, np.float32)
        self.assertTrue(np.allclose(out, src, atol=1e-3))

    def test_decode_wav_stereo_32k_downmix_and_resample(self):
        n_frames = 3200
        mono = make_sine(440.0, n_frames / 32000.0, amp=0.3, sr=32000)
        stereo = np.stack([mono, mono], axis=1).reshape(-1)
        wav_bytes = encode_wav_bytes(stereo, framerate=32000, channels=2, sampwidth=2)
        out = stt_worker.decode_wav_to_16k_float32(wav_bytes)
        self.assertEqual(out.size, n_frames // 2)
        self.assertEqual(out.dtype, np.float32)

    def test_decode_wav_8bit_and_32bit(self):
        src = np.array([-0.5, 0.0, 0.5], dtype=np.float32)
        wav8 = encode_wav_bytes(src, framerate=SR, channels=1, sampwidth=1)
        out8 = stt_worker.decode_wav_to_16k_float32(wav8)
        self.assertTrue(np.allclose(out8, src, atol=0.02))

        wav32 = encode_wav_bytes(src, framerate=SR, channels=1, sampwidth=4)
        out32 = stt_worker.decode_wav_to_16k_float32(wav32)
        self.assertTrue(np.allclose(out32, src, atol=1e-4))

    def test_decode_wav_empty_and_unsupported_width(self):
        empty_wav = encode_wav_bytes(np.zeros((0,), dtype=np.float32), framerate=SR, sampwidth=2)
        out = stt_worker.decode_wav_to_16k_float32(empty_wav)
        self.assertEqual(out.size, 0)
        self.assertEqual(out.dtype, np.float32)

        bad_wav = encode_wav_bytes(np.zeros((4,), dtype=np.float32), framerate=SR, sampwidth=3)
        with self.assertRaises(ValueError):
            stt_worker.decode_wav_to_16k_float32(bad_wav)

    def test_decode_any_audio_uses_wav_fast_path(self):
        src = make_sine(500.0, 0.05, amp=0.25)
        wav_bytes = encode_wav_bytes(src, framerate=SR, channels=1, sampwidth=2)
        out = stt_worker.decode_any_audio_to_16k_float32(wav_bytes, "audio/wav")
        self.assertTrue(np.allclose(out, src, atol=1e-3))

    def test_decode_pcm16_b64_to_float32(self):
        self.assertEqual(stt_worker.decode_pcm16_b64_to_float32("").size, 0)
        one_byte = base64.b64encode(b"\x01").decode("ascii")
        self.assertEqual(stt_worker.decode_pcm16_b64_to_float32(one_byte).size, 0)

        samples = np.array([0, 16384, -32768], dtype=np.int16)
        b64 = base64.b64encode(samples.tobytes()).decode("ascii")
        out = stt_worker.decode_pcm16_b64_to_float32(b64)
        self.assertTrue(np.allclose(out, np.array([0.0, 0.5, -1.0], dtype=np.float32), atol=1e-5))

        odd_b64 = base64.b64encode(samples.tobytes() + b"\x7f").decode("ascii")
        out_odd = stt_worker.decode_pcm16_b64_to_float32(odd_b64)
        self.assertEqual(out_odd.size, 3)


class TestEchoCancellationAndRefBuffer(unittest.TestCase):
    def test_normalize_echo_text_and_overlap(self):
        self.assertEqual(stt_worker.normalize_echo_text("カタカナ、テスト！"), "かたかなてすと")
        self.assertEqual(stt_worker.normalize_echo_text("¡Hola, Niño!"), "holaniño")

        self.assertEqual(stt_worker.compute_text_overlap_ratio("あ", "あいうえお"), 0.0)
        self.assertEqual(stt_worker.compute_text_overlap_ratio("ラーメン", "おいしいらーめん"), 1.0)
        partial = stt_worker.compute_text_overlap_ratio("こんにちは世界", "こんにちは日本")
        self.assertGreater(partial, 0.0)
        self.assertLess(partial, 1.0)
        self.assertEqual(stt_worker.compute_text_overlap_ratio("りんご", "みかん"), 0.0)

    def test_system_audio_ref_buffer_lifecycle(self):
        buf = stt_worker.SystemAudioRefBuffer(max_seconds=1.0, sr=SR)
        quiet = np.full((SR // 2,), 0.001, dtype=np.float32)
        buf.push_audio(quiet, now_ts=10.0)
        self.assertEqual(buf.last_loud_ts, 0.0)
        self.assertFalse(buf.is_active(now_ts=10.1))

        loud = make_sine(440.0, 0.6, amp=0.1)
        buf.push_audio(loud, now_ts=20.0)
        self.assertEqual(buf.last_loud_ts, 20.0)
        self.assertTrue(buf.is_active(max_age=1.0, now_ts=20.5))
        self.assertFalse(buf.is_active(max_age=1.0, now_ts=22.0))

        # Circular truncation to max_samples (1.0s)
        buf.push_audio(loud, now_ts=21.0)
        self.assertEqual(buf.samples.size, SR)
        self.assertEqual(buf.get_tail(500).size, 500)
        self.assertEqual(buf.get_tail(SR * 2).size, SR)

        buf.add_sub_text("あ", now_ts=21.0)
        self.assertEqual(len(buf.recent_sub_texts), 0)
        buf.add_sub_text("こんにちは", now_ts=21.0)
        buf.add_sub_text("こんにちは", now_ts=21.5)
        self.assertEqual(len(buf.recent_sub_texts), 1)

        buf.reset(clear_subs=False)
        self.assertEqual(buf.samples.size, 0)
        self.assertEqual(len(buf.recent_sub_texts), 1)
        buf.reset(clear_subs=True)
        self.assertEqual(len(buf.recent_sub_texts), 0)

    def test_matches_recent_sub_text(self):
        buf = stt_worker.SystemAudioRefBuffer()
        buf.add_sub_text("今日はいい", now_ts=100.0)
        buf.add_sub_text("天気ですね", now_ts=101.0)

        self.assertTrue(stt_worker.matches_recent_sub_text("今日はいい", buf, now_ts=102.0))
        self.assertTrue(stt_worker.matches_recent_sub_text("いい天気", buf, now_ts=102.0))
        self.assertFalse(stt_worker.matches_recent_sub_text("今日はいい", buf, max_age=5.0, now_ts=120.0))

    def test_multiband_echo_score_and_is_pc_audio_echo(self):
        # Too short
        self.assertEqual(
            stt_worker.compute_multiband_echo_score(np.zeros((100,), dtype=np.float32), np.zeros((200,), dtype=np.float32)),
            (0.0, 0.0, 0.0),
        )

        # Time- and frequency-varying signal embedded in 2.0s reference buffer
        clip = make_varied_speech_like_signal(duration_s=1.0)
        ref = np.zeros((SR * 2,), dtype=np.float32)
        offset = int(0.3 * SR)
        ref[offset : offset + clip.size] = clip
        mic_echo = 0.25 * clip

        corr, _mic_rms, _ref_rms = stt_worker.compute_multiband_echo_score(mic_echo, ref, sr=SR)
        self.assertGreater(corr, 0.85)

        sys_buf = stt_worker.SystemAudioRefBuffer(max_seconds=4.5, sr=SR)
        sys_buf.push_audio(ref, now_ts=50.0)
        is_echo, echo_corr = stt_worker.is_pc_audio_echo(mic_echo, sys_buf, is_full_utterance=True, now_ts=50.2)
        self.assertTrue(is_echo)
        self.assertGreater(echo_corr, 0.85)

        # Uncorrelated signal with different frequencies/timing
        unrelated = make_varied_speech_like_signal(
            duration_s=1.0,
            freqs=(320.0, 2800.0, 620.0, 3400.0, 880.0, 2150.0, 1250.0, 410.0, 3050.0, 1750.0),
            amps=(0.03, 0.14, 0.05, 0.12, 0.02, 0.15, 0.04, 0.13, 0.06, 0.09),
        )
        is_echo_unrel, _unrel_corr = stt_worker.is_pc_audio_echo(
            unrelated, sys_buf, is_full_utterance=True, now_ts=50.2
        )
        self.assertFalse(is_echo_unrel)

        # Pause/double-talk guard: ref active in first half, silent in second half; mic loud in second half
        ref_half = np.zeros((SR * 2,), dtype=np.float32)
        ref_half[: SR // 2] = make_varied_speech_like_signal(duration_s=0.5)
        mic_after_pause = np.zeros((SR,), dtype=np.float32)
        mic_after_pause[: SR // 2] = 0.2 * ref_half[: SR // 2]
        mic_after_pause[SR // 2 :] = make_sine(900.0, 0.5, amp=0.15)
        guard_corr, _g_mic, _g_ref = stt_worker.compute_multiband_echo_score(mic_after_pause, ref_half, sr=SR)
        self.assertEqual(guard_corr, 0.0)


class TestTranscriptionAndStreaming(unittest.TestCase):
    def test_transcribe_es_ja_early_exits(self):
        wm = FakeWhisperModel()
        vad = FakeFwVad()

        empty = stt_worker.transcribe_es_ja(wm, vad, np.zeros((0,), dtype=np.float32))
        self.assertTrue(empty["ignored"])
        self.assertEqual(empty["reason"], "empty_audio")

        quiet = stt_worker.transcribe_es_ja(wm, vad, np.full((SR,), 0.0002, dtype=np.float32))
        self.assertTrue(quiet["ignored"])
        self.assertEqual(quiet["reason"], "too_quiet")

        no_vad = stt_worker.transcribe_es_ja(wm, FakeFwVad(timestamps=[]), make_sine(440.0, 0.5, amp=0.1))
        self.assertTrue(no_vad["ignored"])
        self.assertEqual(no_vad["reason"], "no_speech_vad")

        foreign_wm = FakeWhisperModel(detect_result=("en", 0.92, [("en", 0.92), ("es", 0.03), ("ja", 0.02)]))
        foreign = stt_worker.transcribe_es_ja(foreign_wm, vad, make_sine(440.0, 0.5, amp=0.1))
        self.assertTrue(foreign["ignored"])
        self.assertEqual(foreign["reason"], "no_es_ja_words")

    def test_transcribe_es_ja_language_bias_and_force_ja(self):
        audio = make_sine(440.0, 0.6, amp=0.1)
        vad = FakeFwVad()

        wm_es = FakeWhisperModel(detect_result=("ja", 0.40, [("es", 0.35), ("ja", 0.40)]))
        stt_worker.transcribe_es_ja(wm_es, vad, audio, hint_lang="es_only")
        self.assertEqual(wm_es.last_transcribe_kwargs["language"], "es")

        wm_jp = FakeWhisperModel(detect_result=("es", 0.40, [("es", 0.40), ("ja", 0.35)]))
        stt_worker.transcribe_es_ja(wm_jp, vad, audio, hint_lang="jp_only")
        self.assertEqual(wm_jp.last_transcribe_kwargs["language"], "ja")

        wm_mix = FakeWhisperModel(detect_result=("ja", 0.50, [("es", 0.48), ("ja", 0.50)]))
        stt_worker.transcribe_es_ja(wm_mix, vad, audio, hint_lang="mixed")
        self.assertEqual(wm_mix.last_transcribe_kwargs["language"], "es")

        wm_force = FakeWhisperModel(segments=[FakeSegment("(笑い)", avg_logprob=-0.2, no_speech_prob=0.1)])
        res_ja = stt_worker.transcribe_es_ja(
            wm_force,
            vad,
            audio,
            force_lang="ja",
            screen_context_words=["勇者"],
            screen_recent_lines=["始まるよ"],
        )
        self.assertFalse(wm_force.detect_called)
        self.assertEqual(wm_force.last_transcribe_kwargs["language"], "ja")
        self.assertIn("日本語の動画字幕。", wm_force.last_transcribe_kwargs["initial_prompt"])
        self.assertEqual(res_ja["text"], "あはは！")
        self.assertEqual(res_ja["engine"], "faster-whisper")

    def test_transcribe_es_ja_hallucination_and_valid(self):
        audio = make_sine(440.0, 0.5, amp=0.1)
        vad = FakeFwVad()

        hall = stt_worker.transcribe_es_ja(
            FakeWhisperModel(segments=[FakeSegment("Subtítulos por Amara.org")]),
            vad,
            audio,
        )
        self.assertTrue(hall["ignored"])
        self.assertEqual(hall["reason"], "no_words")

        ok = stt_worker.transcribe_es_ja(
            FakeWhisperModel(segments=[FakeSegment("Buenos días")]),
            vad,
            audio,
        )
        self.assertTrue(ok["ok"])
        self.assertFalse(ok["ignored"])
        self.assertEqual(ok["text"], "Buenos días")
        self.assertEqual(ok["engine"], "faster-whisper")

    def test_transcribe_es_ja_blocks_prompt_leak_and_music_peek(self):
        vad = FakeFwVad()
        deck = ["様", "そう", "俺", "来る", "何", "思う"]
        short_vocal = make_sine(440.0, 0.6, amp=0.1)

        wm_leak = FakeWhisperModel(
            segments=[FakeSegment("様、そう、俺、来る、何、思う", avg_logprob=-0.2, no_speech_prob=0.1)]
        )
        leak_res = stt_worker.transcribe_es_ja(
            wm_leak,
            vad,
            short_vocal,
            force_lang="ja",
            deck_words_ja=deck,
        )
        self.assertTrue(leak_res["ignored"])
        self.assertEqual(leak_res["reason"], "no_words")

        continuous_bgm = make_sine(440.0, 1.2, amp=0.14) + make_sine(880.0, 1.2, amp=0.10)
        wm_peek = FakeWhisperModel(segments=[FakeSegment("おはよう", avg_logprob=-0.1, no_speech_prob=0.05)])
        peek_res = stt_worker.transcribe_es_ja(
            wm_peek,
            vad,
            continuous_bgm,
            force_lang="ja",
            is_peek=True,
            deck_words_ja=deck,
        )
        self.assertTrue(peek_res["ignored"])
        self.assertEqual(peek_res["reason"], "music_peek")

        wm_music = FakeWhisperModel(segments=[FakeSegment("おはよう", avg_logprob=-0.1, no_speech_prob=0.05)])
        stt_worker.transcribe_es_ja(
            wm_music,
            vad,
            continuous_bgm,
            force_lang="ja",
            is_peek=False,
            deck_words_ja=deck,
        )
        self.assertIsNone(wm_music.last_transcribe_kwargs["initial_prompt"])

    def test_stream_session_presets_and_lifecycle(self):
        self.assertEqual(
            stt_worker.QUALITY_TO_MODEL,
            {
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
            },
        )
        self.assertIn("auto", stt_worker.ALL_STT_QUALITIES)
        self.assertIn("kotoba", stt_worker.MLX_QUALITY_TO_MODEL)
        self.assertIn("anime_whisper", stt_worker.MLX_QUALITY_TO_MODEL)
        self.assertIn("turbo", stt_worker.MLX_QUALITY_TO_MODEL)
        self.assertIn("kotoba", stt_worker.JAPANESE_ONLY_QUALITIES)
        self.assertIn("anime_whisper", stt_worker.JAPANESE_ONLY_QUALITIES)
        self.assertIn("parakeet_es", stt_worker.SPANISH_ONLY_QUALITIES)
        for q in ("cohere_nano", "cohere", "qwen3_asr", "qwen3_asr_large", "voxtral"):
            self.assertIn(q, stt_worker.MLX_AUDIO_QUALITY_TO_SPEC)
            self.assertIn(q, stt_worker.NATIVE_AUTO_LANG_QUALITIES)

        # Auto planner: safe on 8 GB RAM (never auto-selects voxtral/cohere/qwen3_asr_large)
        pick_8g, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=True,
            has_mlx_audio_rt=True,
            has_onnx_asr_rt=True,
            ram_gb=8.0,
            cached_qualities={"voxtral", "cohere", "qwen3_asr_large", "turbo"},
        )
        self.assertEqual(pick_8g, "turbo")

        pick_8g_cohere, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=True,
            has_mlx_audio_rt=True,
            has_onnx_asr_rt=True,
            ram_gb=8.0,
            cached_qualities={"cohere_nano", "turbo"},
        )
        self.assertEqual(pick_8g_cohere, "cohere_nano")

        pick_16g, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=True,
            has_mlx_audio_rt=True,
            has_onnx_asr_rt=True,
            ram_gb=16.0,
            cached_qualities={"cohere", "qwen3_asr_large", "cohere_nano"},
        )
        self.assertEqual(pick_16g, "cohere_nano")

        pick_16g_no_nano, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=True,
            has_mlx_audio_rt=True,
            has_onnx_asr_rt=True,
            ram_gb=16.0,
            cached_qualities={"cohere", "qwen3_asr_large"},
        )
        self.assertEqual(pick_16g_no_nano, "qwen3_asr_large")

        pick_mixed_no_kotoba, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=True,
            has_mlx_audio_rt=True,
            has_onnx_asr_rt=True,
            ram_gb=8.0,
            cached_qualities={"kotoba", "turbo"},
        )
        self.assertEqual(pick_mixed_no_kotoba, "turbo")

        pick_jp, _r = stt_worker.resolve_auto_quality(
            hint_lang="jp_only",
            has_mlx=True,
            has_mlx_audio_rt=True,
            has_onnx_asr_rt=True,
            ram_gb=8.0,
            cached_qualities={"anime_whisper", "kotoba", "turbo"},
        )
        self.assertEqual(pick_jp, "anime_whisper")

        pick_es, _r = stt_worker.resolve_auto_quality(
            hint_lang="es_only",
            has_mlx=True,
            has_mlx_audio_rt=True,
            has_onnx_asr_rt=True,
            ram_gb=8.0,
            cached_qualities={"parakeet_es", "cohere_nano"},
        )
        self.assertEqual(pick_es, "parakeet_es")

        pick_cpu, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=False,
            has_mlx_audio_rt=False,
            has_onnx_asr_rt=False,
            ram_gb=8.0,
            cached_qualities={"medium"},
        )
        self.assertEqual(pick_cpu, "medium")

        # Windows/CPU runtime fallback honesty (CPU avoids slow large-v3-turbo)
        self.assertEqual(
            stt_worker.resolve_effective_quality("qwen3_asr", False, False, has_mlx=False),
            ("medium", "Solo Mac MLX"),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality("cohere", False, False, has_mlx=False),
            ("medium", "Solo Mac MLX"),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality("voxtral", False, False, has_mlx=False),
            ("medium", "Solo Mac MLX"),
        )
        # Apple Silicon sin mlx-audio pero con mlx-whisper GPU mantiene turbo/deep
        self.assertEqual(
            stt_worker.resolve_effective_quality("qwen3_asr", False, False, has_mlx=True),
            ("turbo", "Solo Mac MLX"),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality("cohere", False, False, has_mlx=True),
            ("deep", "Solo Mac MLX"),
        )
        # En CPU Windows, auto evita turbo/deep aunque estén en caché HF
        pick_win_cached, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=False,
            has_mlx_audio_rt=False,
            has_onnx_asr_rt=False,
            ram_gb=16.0,
            cached_qualities={"turbo", "medium", "fast"},
        )
        self.assertEqual(pick_win_cached, "medium")

        # Intervalos CPU más holgados en faster-whisper
        sessions = {
            "mic": stt_worker.StreamSession(subtitle_mode=False, practice_mode=False),
            "screen_sub": stt_worker.StreamSession(subtitle_mode=True, practice_mode=False),
            "practice": stt_worker.StreamSession(subtitle_mode=False, practice_mode=True),
        }
        stt_worker._apply_session_intervals(sessions, "medium", "faster-whisper")
        self.assertEqual(sessions["screen_sub"].first_peek_samples, 22400)
        self.assertEqual(sessions["screen_sub"].peek_interval, 32000)
        stt_worker._apply_session_intervals(sessions, "turbo", "faster-whisper")
        self.assertEqual(sessions["screen_sub"].first_peek_samples, 38400)
        self.assertEqual(sessions["screen_sub"].peek_interval, 48000)
        self.assertEqual(
            stt_worker.resolve_effective_quality("parakeet_es", False, False),
            ("medium", "Requiere onnx-asr"),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality("parakeet_es", False, True),
            ("parakeet_es", ""),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality("anime_whisper", False, False),
            ("anime_whisper", ""),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality("kotoba", False, False),
            ("kotoba", ""),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality("qwen3_asr", True, False),
            ("qwen3_asr", ""),
        )

        # Offline Windows portable build with bundled base/model.bin and empty HF_HOME
        with tempfile.TemporaryDirectory() as tmpdir:
            base_dir = Path(tmpdir) / "models" / "base"
            base_dir.mkdir(parents=True)
            (base_dir / "model.bin").write_bytes(b"ok")
            empty_hf = Path(tmpdir) / "hf_empty"
            empty_hf.mkdir()
            with patch.dict(
                os.environ,
                {
                    "SUMIKOTO_WHISPER_MODELS_DIR": str(Path(tmpdir) / "models"),
                    "HF_HOME": str(empty_hf),
                },
            ):
                cached_win = stt_worker.detect_cached_qualities()
                self.assertIn("fast", cached_win)
                pick_win_offline, _r = stt_worker.resolve_auto_quality(
                    hint_lang="mixed",
                    has_mlx=False,
                    has_mlx_audio_rt=False,
                    has_onnx_asr_rt=False,
                    ram_gb=16.0,
                    cached_qualities=cached_win,
                )
                self.assertEqual(pick_win_offline, "fast")

        # normalize_model_lang
        self.assertEqual(stt_worker.normalize_model_lang("Japanese", ""), "ja")
        self.assertEqual(stt_worker.normalize_model_lang("Spanish", ""), "es")
        self.assertEqual(stt_worker.normalize_model_lang("English", ""), "en")
        self.assertEqual(stt_worker.normalize_model_lang("", "こんにちは"), "ja")
        self.assertEqual(stt_worker.normalize_model_lang(None, "Hola mundo"), "es")

        # native_auto_lang adapter routing (accepts ES & JA, rejects foreign English)
        class FakeNativeAutoModel:
            def __init__(self, text, raw_lang):
                self.japanese_only = False
                self.spanish_only = False
                self.native_auto_lang = True
                self.engine_name = "mlx-audio:qwen3_asr"
                self._text = text
                self._raw_lang = raw_lang

            def transcribe(self, audio, **kwargs):
                return iter([FakeSegment(self._text)]), {
                    "language": stt_worker.normalize_model_lang(self._raw_lang, self._text),
                    "raw_language": self._raw_lang,
                    "engine": self.engine_name,
                }

        audio_sample = make_sine(440.0, 0.6, amp=0.1)
        res_nat_es = stt_worker.transcribe_es_ja(
            FakeNativeAutoModel("Hola desde Qwen3", "Spanish"),
            FakeFwVad(),
            audio_sample,
            hint_lang="es_only",
        )
        self.assertFalse(res_nat_es["ignored"])
        self.assertEqual(res_nat_es["language"], "es")
        self.assertEqual(res_nat_es["text"], "Hola desde Qwen3")

        res_nat_ja = stt_worker.transcribe_es_ja(
            FakeNativeAutoModel("こんにちは", "Japanese"),
            FakeFwVad(),
            audio_sample,
            hint_lang="es_only",
        )
        self.assertFalse(res_nat_ja["ignored"])
        self.assertEqual(res_nat_ja["language"], "ja")
        self.assertEqual(res_nat_ja["text"], "こんにちは")

        res_nat_en = stt_worker.transcribe_es_ja(
            FakeNativeAutoModel("Hello there friend", "English"),
            FakeFwVad(),
            audio_sample,
            hint_lang="mixed",
        )
        self.assertTrue(res_nat_en["ignored"])
        self.assertEqual(res_nat_en["reason"], "no_es_ja_words")

        # spanish_only (parakeet_es): mic locks strictly to ES; screen_sub delegates to jp_helper_wm
        class FakeParakeetModel(FakeWhisperModel):
            def __init__(self):
                super().__init__(segments=[FakeSegment("Hola con Parakeet")])
                self.japanese_only = False
                self.spanish_only = True
                self.native_auto_lang = False
                self.engine_name = "onnx-asr"
                self.transcribe_calls = 0

            def transcribe(self, audio, **kwargs):
                self.transcribe_calls += 1
                self.last_transcribe_kwargs = kwargs
                return super().transcribe(audio, **kwargs)

        parakeet_wm = FakeParakeetModel()
        jp_helper_unused = FakeWhisperModel(
            segments=[FakeSegment("should_not_run")],
            detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
        )
        res_pk_es = stt_worker.transcribe_es_ja(
            parakeet_wm,
            FakeFwVad(),
            audio_sample,
            hint_lang="mixed",
            jp_helper_wm=jp_helper_unused,
        )
        self.assertEqual(res_pk_es["text"], "Hola con Parakeet")
        self.assertEqual(res_pk_es["language"], "es")
        self.assertEqual(res_pk_es["engine"], "onnx-asr")
        self.assertEqual(parakeet_wm.transcribe_calls, 1)
        self.assertEqual(parakeet_wm.last_transcribe_kwargs["language"], "es")
        self.assertIsNone(jp_helper_unused.last_transcribe_kwargs)

        jp_helper_ja = FakeWhisperModel(
            segments=[FakeSegment("日本語のテストです")],
            detect_result=("ja", 0.96, [("ja", 0.96), ("es", 0.02)]),
        )
        res_pk_sub = stt_worker.transcribe_es_ja(
            parakeet_wm,
            FakeFwVad(),
            audio_sample,
            force_lang="ja",
            jp_helper_wm=jp_helper_ja,
        )
        self.assertEqual(res_pk_sub["text"], "日本語のテストです")
        self.assertEqual(parakeet_wm.transcribe_calls, 1)

        # LocalAgreementBuffer: 2 matching passes lock prefix, unstable tail doesn't erase it
        la = stt_worker.LocalAgreementBuffer()
        c1, d1 = la.update("おはようございます。")
        self.assertEqual(c1, "")
        self.assertEqual(d1, "おはようございます。")
        c2, d2 = la.update("おはよう今日は")
        self.assertEqual(c2, "おはよう")
        self.assertEqual(d2, "おはよう今日は")
        c3, d3 = la.update("別のテキスト")
        self.assertEqual(c3, "おはよう")
        self.assertEqual(d3, "おはよう")
        la.reset()
        self.assertEqual(la.committed, "")
        la.update("わかりました。")
        la.update("わかりました。")
        self.assertTrue(la.has_confirmed_sentence())

        # Kotoba (japanese_only=True) + bilingual helper routing
        class TaggedFakeWhisper(FakeWhisperModel):
            def __init__(self, *args, japanese_only=False, engine_name="faster-whisper", **kwargs):
                super().__init__(*args, **kwargs)
                self.japanese_only = japanese_only
                self.engine_name = engine_name
                self.transcribe_calls = 0

            def transcribe(self, audio, **kwargs):
                self.transcribe_calls += 1
                return super().transcribe(audio, **kwargs)

        kotoba_wm = TaggedFakeWhisper(
            segments=[FakeSegment("日本語のテスト")],
            japanese_only=True,
            engine_name="mlx-whisper",
        )
        helper_wm = TaggedFakeWhisper(
            segments=[FakeSegment("ojayou")],
            detect_result=("es", 0.95, [("es", 0.95), ("ja", 0.02)]),
            engine_name="faster-whisper",
        )
        audio_sample = make_sine(440.0, 0.6, amp=0.1)
        res_sub = stt_worker.transcribe_es_ja(
            kotoba_wm, FakeFwVad(), audio_sample, force_lang="ja", es_helper_wm=helper_wm
        )
        self.assertEqual(res_sub["text"], "日本語のテスト")
        self.assertEqual(res_sub["engine"], "mlx-whisper")
        self.assertEqual(kotoba_wm.transcribe_calls, 1)
        self.assertEqual(helper_wm.transcribe_calls, 0)

        # On mic (even in es_only or mixed), japanese_only locks strictly to Japanese and ignores helper_wm
        res_locked_es = stt_worker.transcribe_es_ja(
            kotoba_wm, FakeFwVad(), audio_sample, hint_lang="es_only", es_helper_wm=helper_wm
        )
        self.assertEqual(res_locked_es["text"], "日本語のテスト")
        self.assertEqual(res_locked_es["language"], "ja")
        self.assertEqual(kotoba_wm.transcribe_calls, 2)
        self.assertEqual(kotoba_wm.last_transcribe_kwargs["language"], "ja")
        self.assertIsNone(kotoba_wm.last_transcribe_kwargs["initial_prompt"])
        self.assertEqual(helper_wm.transcribe_calls, 0)

        # Pure Latin/Spanish hallucination from a japanese_only model is blocked
        kotoba_latin = TaggedFakeWhisper(
            segments=[FakeSegment("ojayou")],
            japanese_only=True,
            engine_name="mlx-whisper",
        )
        res_latin_blocked = stt_worker.transcribe_es_ja(
            kotoba_latin, FakeFwVad(), audio_sample, hint_lang="mixed", es_helper_wm=helper_wm
        )
        self.assertTrue(res_latin_blocked["ignored"])
        self.assertEqual(res_latin_blocked["reason"], "japanese_only_model")
        self.assertEqual(helper_wm.transcribe_calls, 0)

        no_pre = stt_worker.prepare_clean_speech_audio(
            make_sine(1000.0, 0.5, amp=0.12), SR, apply_preemphasis=False
        )
        self.assertEqual(no_pre.dtype, np.float32)
        self.assertLessEqual(float(np.max(np.abs(no_pre))), 1.0)

        wm_ja_in_es = FakeWhisperModel(
            segments=[FakeSegment("こんにちは")],
            detect_result=("ja", 0.35, [("ja", 0.35), ("es", 0.08)]),
        )
        stt_worker.transcribe_es_ja(
            wm_ja_in_es,
            FakeFwVad(),
            make_sine(440.0, 0.6, amp=0.1),
            hint_lang="es_only",
        )
        self.assertEqual(wm_ja_in_es.last_transcribe_kwargs["language"], "ja")

        sub_s = stt_worker.StreamSession(subtitle_mode=True)
        self.assertEqual(sub_s.vad_onset, 0.48)
        self.assertEqual(sub_s.vad_hold, 0.30)
        self.assertEqual(sub_s.end_silence_ms, 480)
        self.assertEqual(sub_s.max_samples, SR * 6)

        prac_s = stt_worker.StreamSession(practice_mode=True)
        self.assertEqual(prac_s.vad_onset, 0.30)
        self.assertEqual(prac_s.end_silence_ms, 550)

        mic_s = stt_worker.StreamSession()
        self.assertEqual(mic_s.vad_onset, 0.28)
        self.assertEqual(mic_s.end_silence_ms, 1750)
        self.assertEqual(mic_s.max_samples, SR * 45)

        chunk = make_sine(440.0, 4096 / float(SR), amp=0.1)
        quiet = np.zeros((4096,), dtype=np.float32)
        wm = FakeWhisperModel(segments=[FakeSegment("Hola Sumikoto")])
        fw_vad = FakeFwVad()

        # Silence goes to preroll
        r0 = mic_s.push_chunk(quiet, FakeVadModel(np.array([0.05])), wm, fw_vad, "mixed", [])
        self.assertEqual(r0["state"], "idle")
        self.assertFalse(mic_s.in_speech)
        self.assertEqual(len(mic_s.preroll), 1)

        # Onset switches to in_speech and returns idle
        r1 = mic_s.push_chunk(chunk, FakeVadModel(np.array([0.85])), wm, fw_vad, "mixed", [])
        self.assertEqual(r1["state"], "idle")
        self.assertTrue(mic_s.in_speech)

        # Accumulate past first_peek_samples (12500) -> hearing_words
        r2 = mic_s.push_chunk(chunk, FakeVadModel(np.array([0.85])), wm, fw_vad, "mixed", [])
        self.assertEqual(r2["state"], "idle")
        r3 = mic_s.push_chunk(chunk, FakeVadModel(np.array([0.85])), wm, fw_vad, "mixed", [])
        self.assertEqual(r3["state"], "hearing_words")
        self.assertTrue(r3["word_detected"])
        self.assertEqual(r3["partial_text"], "Hola Sumikoto")

        # Finalize -> final and session reset
        r4 = mic_s.push_chunk(
            np.zeros((0,), dtype=np.float32),
            FakeVadModel(np.array([0.05])),
            wm,
            fw_vad,
            "mixed",
            [],
            finalize=True,
        )
        self.assertEqual(r4["state"], "final")
        self.assertTrue(r4["word_detected"])
        self.assertEqual(r4["text"], "Hola Sumikoto")
        self.assertFalse(mic_s.in_speech)

    def test_stream_session_long_call_peek_windows_to_6s(self):
        mic_s = stt_worker.StreamSession()
        seen_sizes = []

        class RecordingWhisperModel(FakeWhisperModel):
            def transcribe(self, audio, **kwargs):
                seen_sizes.append(int(audio.size))
                return super().transcribe(audio, **kwargs)

        wm = RecordingWhisperModel(
            segments=[FakeSegment("Esto es una prueba larga")],
            detect_result=("es", 0.95, [("es", 0.95), ("ja", 0.02)]),
        )
        fw_vad = FakeFwVad()
        vad = FakeVadModel(np.array([0.9], dtype=np.float32))
        chunk = make_sine(440.0, 1.0, amp=0.1)

        # Feed 20s of continuous speech (> old 18s cutoff, < new 45s cap)
        last_res = None
        for _ in range(20):
            last_res = mic_s.push_chunk(chunk, vad, wm, fw_vad, "es_only", [])
            self.assertNotEqual(last_res["state"], "final")
        self.assertTrue(mic_s.in_speech)
        self.assertTrue(any(sz <= SR * 6 for sz in seen_sizes))

        # Finalize receives full 20s audio
        seen_sizes.clear()
        final_res = mic_s.push_chunk(
            np.zeros((0,), dtype=np.float32), vad, wm, fw_vad, "es_only", [], finalize=True
        )
        self.assertEqual(final_res["state"], "final")
        self.assertGreaterEqual(seen_sizes[0], SR * 19)

    def test_stream_session_blocks_subtitle_echo(self):
        mic_s = stt_worker.StreamSession()
        sys_buf = stt_worker.SystemAudioRefBuffer()
        sys_buf.add_sub_text("こんにちは世界")

        wm = FakeWhisperModel(
            segments=[FakeSegment("こんにちは世界")],
            detect_result=("ja", 0.95, [("ja", 0.95), ("es", 0.02)]),
        )
        chunk = make_sine(440.0, 0.4, amp=0.1)
        mic_s.push_chunk(
            chunk, FakeVadModel(np.array([0.9])), wm, FakeFwVad(), "mixed", [], sys_ref_buf=sys_buf
        )
        res = mic_s.push_chunk(
            np.zeros((0,), dtype=np.float32),
            FakeVadModel(np.array([0.0])),
            wm,
            FakeFwVad(),
            "mixed",
            [],
            finalize=True,
            sys_ref_buf=sys_buf,
        )
        self.assertTrue(res.get("echo_blocked"))
        self.assertEqual(res["reason"], "video_subtitle_echo")
        self.assertEqual(res["state"], "idle")

    def test_resolve_bundled_model_dir(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            model_dir = Path(tmpdir) / "small"
            model_dir.mkdir()
            with patch.dict(os.environ, {"SUMIKOTO_WHISPER_MODELS_DIR": tmpdir}):
                self.assertIsNone(stt_worker.resolve_bundled_model_dir("small"))
                (model_dir / "model.bin").write_bytes(b"ok")
                self.assertEqual(stt_worker.resolve_bundled_model_dir("small"), str(model_dir))
                self.assertIsNone(stt_worker.resolve_bundled_model_dir("tiny"))

    def test_handle_direct_request(self):
        wm = FakeWhisperModel(segments=[FakeSegment("Prueba directa")])
        vad = FakeFwVad()

        empty = stt_worker.handle_direct_request(wm, vad, {"id": "r1", "audio_b64": ""}, "mixed", [])
        self.assertEqual(empty["id"], "r1")
        self.assertEqual(empty["reason"], "empty_audio")

        short = stt_worker.handle_direct_request(
            wm, vad, {"id": "r2", "audio_b64": base64.b64encode(b"x" * 20).decode("ascii")}, "mixed", []
        )
        self.assertEqual(short["id"], "r2")
        self.assertEqual(short["reason"], "too_short")

        wav_bytes = encode_wav_bytes(make_sine(440.0, 0.5, amp=0.1), framerate=SR, channels=1, sampwidth=2)
        ok = stt_worker.handle_direct_request(
            wm,
            vad,
            {
                "id": "r3",
                "audio_b64": base64.b64encode(wav_bytes).decode("ascii"),
                "mime_type": "audio/wav",
            },
            "mixed",
            [],
        )
        self.assertEqual(ok["id"], "r3")
        self.assertTrue(ok["ok"])
        self.assertEqual(ok["text"], "Prueba directa")

    def test_detect_custom_model_tier_and_missing_fallback(self):
        self.assertEqual(stt_worker.detect_custom_model_tier("whisper-tiny-es"), ("fast", "Rápido", None))
        self.assertEqual(stt_worker.detect_custom_model_tier("faster-whisper-small"), ("medium", "Medio", None))
        self.assertEqual(stt_worker.detect_custom_model_tier("distil-large-v3"), ("medium", "Medio", None))
        self.assertEqual(stt_worker.detect_custom_model_tier("kotoba-whisper-v2"), ("high", "Alto", None))

        tier_fast, label_fast, mb_fast = stt_worker.detect_custom_model_tier("custom", size_bytes=150 * 1024 * 1024)
        self.assertEqual((tier_fast, label_fast), ("fast", "Rápido"))
        self.assertAlmostEqual(mb_fast, 150.0, places=1)

        tier_med, label_med, _ = stt_worker.detect_custom_model_tier("custom", size_bytes=600 * 1024 * 1024)
        self.assertEqual((tier_med, label_med), ("medium", "Medio"))

        tier_high, label_high, _ = stt_worker.detect_custom_model_tier("custom", size_bytes=1800 * 1024 * 1024)
        self.assertEqual((tier_high, label_high), ("high", "Alto"))

        with self.assertRaises(FileNotFoundError):
            stt_worker.load_custom_stt_model(os.path.join(tempfile.gettempdir(), "sumikoto_missing_model_xyz"))

    def test_inspect_universal_asr_metadata_and_http_ggml_handling(self):
        self.assertEqual(stt_worker.inspect_custom_model_metadata("FunAudioLLM/SenseVoiceSmall")["family"], "sensevoice")
        self.assertEqual(stt_worker.inspect_custom_model_metadata("UsefulSensors/moonshine-tiny")["family"], "moonshine")
        self.assertEqual(stt_worker.inspect_custom_model_metadata("Qwen/Qwen3-ASR-0.6B")["family"], "qwen")
        self.assertEqual(stt_worker.inspect_custom_model_metadata("http://127.0.0.1:8000/v1")["format"], "http")

        self.assertEqual(stt_worker.detect_custom_model_tier("Qwen/Qwen3-ASR-1.7B"), ("high", "Alto", None))
        self.assertEqual(stt_worker.detect_custom_model_tier("Qwen/Qwen3-ASR-0.6B"), ("medium", "Medio", None))
        self.assertEqual(stt_worker.detect_custom_model_tier("UsefulSensors/moonshine-tiny"), ("fast", "Rápido", None))

        self.assertIsNone(stt_worker.load_custom_stt_model("http://127.0.0.1:8000/v1"))
        with self.assertRaises(ValueError):
            stt_worker.load_custom_stt_model("org/whisper-model.gguf")

        with tempfile.TemporaryDirectory() as tmpdir:
            qwen_dir = Path(tmpdir) / "modelo_sin_nombre"
            qwen_dir.mkdir()
            (qwen_dir / "config.json").write_text('{"model_type": "qwen3_asr"}', encoding="utf-8")
            (qwen_dir / "model.safetensors").write_bytes(b"ok")
            meta = stt_worker.inspect_custom_model_metadata(str(qwen_dir))
            self.assertEqual(meta["family"], "qwen")
            self.assertEqual(meta["format"], "transformers")
            self.assertEqual(meta["architecture"], "qwen3_asr")

            onnx_dir = Path(tmpdir) / "onnx_dir"
            onnx_dir.mkdir()
            (onnx_dir / "encoder.int8.onnx").write_bytes(b"ok")
            self.assertEqual(stt_worker.inspect_custom_model_metadata(str(onnx_dir))["format"], "onnx")

    def test_trim_audio_silence_and_compute_max_new_tokens(self):
        # 1.0s dead silence + 0.8s speech + 1.0s dead silence -> trims to ~1.04s (0.8s + 2 * 0.12s pad)
        silence = np.zeros((SR,), dtype=np.float32)
        speech = make_sine(440.0, 0.8, amp=0.1)
        padded = np.concatenate([silence, speech, silence])
        trimmed = stt_worker.trim_audio_silence(padded, SR, pad_ms=120, rms_thresh=0.0025)
        self.assertLess(trimmed.size, int(SR * 1.2))
        self.assertGreaterEqual(trimmed.size, int(SR * 0.95))

        # Pure silence stays untouched (let downstream VAD/RMS decide)
        pure_sil = np.zeros((SR * 2,), dtype=np.float32)
        self.assertEqual(stt_worker.trim_audio_silence(pure_sil, SR).size, pure_sil.size)

        # Very short audio stays untouched
        tiny_sig = make_sine(440.0, 0.05, amp=0.1)
        self.assertEqual(stt_worker.trim_audio_silence(tiny_sig, SR).size, tiny_sig.size)

        # compute_max_new_tokens scales proportionally and clamps cleanly
        self.assertEqual(stt_worker.compute_max_new_tokens(int(SR * 0.2), is_peek=True), 36)
        self.assertEqual(stt_worker.compute_max_new_tokens(int(SR * 3.0), is_peek=True), 88)
        self.assertEqual(stt_worker.compute_max_new_tokens(int(SR * 15.0), is_peek=True), 144)
        self.assertEqual(stt_worker.compute_max_new_tokens(int(SR * 0.2), is_peek=False), 64)
        self.assertEqual(stt_worker.compute_max_new_tokens(int(SR * 3.0), is_peek=False), 118)
        self.assertEqual(stt_worker.compute_max_new_tokens(int(SR * 20.0), is_peek=False), 240)

    def test_transcribe_locked_lang_skip_vad_and_max_tokens_fallback(self):
        class CountingModel(FakeWhisperModel):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, **kwargs)
                self.detect_calls = 0

            def detect_language(self, audio):
                self.detect_calls += 1
                return super().detect_language(audio)

        class CountingVad:
            def __init__(self):
                self.calls = 0

            class VadOptions:
                def __init__(self, **kwargs):
                    self.kwargs = kwargs

            def get_speech_timestamps(self, audio, opts):
                self.calls += 1
                return [{"start": 0, "end": audio.size}]

            def collect_chunks(self, audio, ts):
                return audio

        wm = CountingModel(segments=[FakeSegment("Hola mundo")])
        vad = CountingVad()
        audio_sample = make_sine(440.0, 0.8, amp=0.1)

        res = stt_worker.transcribe_es_ja(
            wm,
            vad,
            audio_sample,
            hint_lang="mixed",
            is_peek=True,
            locked_lang="es",
            skip_vad=True,
            fast_audio_clean=True,
        )
        self.assertFalse(res["ignored"])
        self.assertEqual(res["language"], "es")
        self.assertEqual(wm.detect_calls, 0)
        self.assertEqual(vad.calls, 0)
        self.assertIn("max_new_tokens", wm.last_transcribe_kwargs)

        # Older faster-whisper / strict mock that rejects max_new_tokens falls back cleanly
        class NoMaxTokensModel:
            engine_name = "faster-whisper"
            japanese_only = False
            spanish_only = False
            native_auto_lang = False

            def __init__(self):
                self.calls = 0

            def transcribe(
                self,
                audio,
                language=None,
                initial_prompt=None,
                beam_size=1,
                best_of=1,
                temperature=0.0,
                repetition_penalty=1.08,
                no_repeat_ngram_size=4,
                without_timestamps=True,
                vad_filter=False,
                no_speech_threshold=0.55,
                log_prob_threshold=-1.05,
                compression_ratio_threshold=2.0,
                condition_on_previous_text=False,
            ):
                self.calls += 1
                return iter([FakeSegment("大丈夫です")]), {"language": language or "ja"}

        strict_wm = NoMaxTokensModel()
        res_fb = stt_worker.transcribe_es_ja(
            strict_wm,
            vad,
            audio_sample,
            force_lang="ja",
            is_peek=True,
        )
        self.assertFalse(res_fb["ignored"])
        self.assertEqual(res_fb["text"], "大丈夫です")
        self.assertEqual(strict_wm.calls, 1)

    def test_short_ct2_frames_and_kana_prompt(self):
        # 80-mel models (tiny/base/small/medium/kotoba/anime) clamp cleanly between 300 and 3000 (even)
        self.assertEqual(stt_worker._compute_short_ct2_frames(50, 80), 300)
        self.assertEqual(stt_worker._compute_short_ct2_frames(151, 80), 352)
        self.assertEqual(stt_worker._compute_short_ct2_frames(2900, 80), 3000)
        # 128-mel models (large-v3-turbo) enforce >= 1000 frames to avoid repetition loops
        self.assertEqual(stt_worker._compute_short_ct2_frames(120, 128), 1000)
        self.assertEqual(stt_worker._compute_short_ct2_frames(901, 128), 1152)
        self.assertEqual(stt_worker._compute_short_ct2_frames(2900, 128), 3000)

        # Live peek omits initial_prompt to prevent prompt leaks on instrumental music (same for kotoba/anime_whisper)
        audio_sample = make_sine(440.0, 0.6, amp=0.1)
        vad = FakeFwVad()
        with patch.object(stt_worker, "is_likely_music_audio", return_value=False):
            wm_std = FakeWhisperModel(
                segments=[FakeSegment("こころ")],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            stt_worker.transcribe_es_ja(wm_std, vad, audio_sample, force_lang="ja", is_peek=True)
            self.assertIsNone(wm_std.last_transcribe_kwargs["initial_prompt"])

            wm_ja_only = FakeWhisperModel(
                segments=[FakeSegment("こころ")],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            wm_ja_only.japanese_only = True
            stt_worker.transcribe_es_ja(wm_ja_only, vad, audio_sample, force_lang="ja", is_peek=True)
            self.assertIsNone(wm_ja_only.last_transcribe_kwargs["initial_prompt"])

        # allow_vocal_over_music=True lets strong singing over BGM transcribe while default still blocks music_peek
        with patch.object(stt_worker, "is_likely_music_audio", return_value=True):
            wm_song = FakeWhisperModel(
                segments=[FakeSegment("この心に", avg_logprob=-0.1, no_speech_prob=0.05)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            blocked = stt_worker.transcribe_es_ja(wm_song, vad, audio_sample, force_lang="ja", is_peek=True)
            self.assertTrue(blocked["ignored"])
            self.assertEqual(blocked["reason"], "music_peek")
            self.assertTrue(blocked["music_detected"])

            allowed = stt_worker.transcribe_es_ja(
                wm_song, vad, audio_sample, force_lang="ja", is_peek=True, allow_vocal_over_music=True
            )
            self.assertFalse(allowed["ignored"])
            self.assertEqual(allowed["text"], "この心に")
            self.assertTrue(allowed["music_detected"])

    def test_stream_session_early_commit_adaptive_pacing_and_fast_peek_routing(self):
        with patch.object(stt_worker, "is_likely_music_audio", return_value=False):
            vad_hi = FakeVadModel(np.array([0.9], dtype=np.float32))
            vad_soft_ok = FakeVadModel(np.array([0.40], dtype=np.float32))
            vad_soft_low = FakeVadModel(np.array([0.30], dtype=np.float32))
            fw_vad = FakeFwVad()
            chunk_01s = make_sine(440.0, 0.1, amp=0.1)
            chunk_024s = make_sine(440.0, 0.24, amp=0.1)
            chunk_1s = make_sine(440.0, 1.0, amp=0.1)

            # 0) Instant onset telemetry + tuned soft/BGM onset assist (0.30 stays idle; 0.40 triggers)
            sub_onset = stt_worker.StreamSession(subtitle_mode=True)
            wm_idle = FakeWhisperModel(segments=[FakeSegment("おはよう")])
            r_low = sub_onset.push_chunk(chunk_01s, vad_soft_low, wm_idle, fw_vad, "jp_only", [])
            self.assertEqual(r_low["state"], "idle")
            self.assertFalse(r_low["in_speech"])
            r_soft = sub_onset.push_chunk(chunk_01s, vad_soft_ok, wm_idle, fw_vad, "jp_only", [])
            self.assertEqual(r_soft["state"], "idle")
            self.assertTrue(r_soft["in_speech"])

            # 0b) Rolling music_detected flag propagates cleanly during subtitle_mode
            with patch.object(stt_worker, "is_likely_music_audio", return_value=True):
                sub_mus = stt_worker.StreamSession(subtitle_mode=True)
                r_mus = sub_mus.push_chunk(chunk_1s, vad_soft_low, wm_idle, fw_vad, "jp_only", [])
                self.assertTrue(r_mus.get("music_detected"))
                sub_mus.reset(clear_music=True)
                self.assertFalse(sub_mus.music_active)

            # 1) Early-commit works on '。' (via ended_sentence=True even though normalize strips '。')
            sub_s = stt_worker.StreamSession(subtitle_mode=True)
            sub_s.first_peek_samples = 11200
            sub_s.peek_interval = 32000  # larger than first_peek_samples -> verifies first-peek bug fix
            wm_primary = FakeWhisperModel(
                segments=[FakeSegment("おはようございます。")],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            # 1.0s onset does not drop chunk -> triggers peek immediately at >= 11200
            r0 = sub_s.push_chunk(chunk_1s, vad_hi, wm_primary, fw_vad, "jp_only", [])
            self.assertEqual(r0["state"], "hearing_words")
            self.assertTrue(r0["in_speech"])
            # 2.0s: 32000-16000=16000 < 32000 -> cached partial
            r1 = sub_s.push_chunk(chunk_1s, vad_hi, wm_primary, fw_vad, "jp_only", [])
            self.assertEqual(r1["state"], "hearing_words")
            # 3.0s: 48000-16000=32000 >= 32000 -> second matching peek with ended_sentence=True -> early commit
            r2 = sub_s.push_chunk(chunk_1s, vad_hi, wm_primary, fw_vad, "jp_only", [])
            self.assertEqual(r2["state"], "final")
            self.assertEqual(r2["text"], "おはようございます")
            self.assertTrue(r2.get("ended_sentence"))
            self.assertEqual(r2.get("kana_hint"), "おはようございます")
            self.assertFalse(sub_s.in_speech)

            # Final path forwards ended_sentence=True when raw text ends with '。' and False otherwise
            sub_end_t = stt_worker.StreamSession(subtitle_mode=True)
            sub_end_t.push_chunk(chunk_1s, vad_hi, wm_primary, fw_vad, "jp_only", [])
            rf_end_t = sub_end_t.push_chunk(
                np.zeros((0,), dtype=np.float32), vad_hi, wm_primary, fw_vad, "jp_only", [], finalize=True
            )
            self.assertEqual(rf_end_t["state"], "final")
            self.assertTrue(rf_end_t.get("ended_sentence"))

            wm_no_punct = FakeWhisperModel(
                segments=[FakeSegment("おはようございます")],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            sub_end_f = stt_worker.StreamSession(subtitle_mode=True)
            sub_end_f.push_chunk(chunk_1s, vad_hi, wm_no_punct, fw_vad, "jp_only", [])
            rf_end_f = sub_end_f.push_chunk(
                np.zeros((0,), dtype=np.float32), vad_hi, wm_no_punct, fw_vad, "jp_only", [], finalize=True
            )
            self.assertEqual(rf_end_f["state"], "final")
            self.assertFalse(rf_end_f.get("ended_sentence"))

            # 2) Dual-speed fast_peek_wm triggers at 3840 samples (0.24s), keeps kana_hint, updates freely (no freeze), never early-commits
            class CountingWhisper(FakeWhisperModel):
                def __init__(self, text, seq=None):
                    super().__init__(
                        segments=[FakeSegment(text)],
                        detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
                    )
                    self.tx_calls = 0
                    self._seq = list(seq) if seq else []

                def transcribe(self, audio, **kwargs):
                    self.tx_calls += 1
                    if self._seq:
                        t = self._seq.pop(0)
                        self.segments = [FakeSegment(t)]
                    return super().transcribe(audio, **kwargs)

            sub_dual = stt_worker.StreamSession(subtitle_mode=True)
            sub_dual.first_peek_samples = 22400
            sub_dual.peek_interval = 32000
            primary_wm = CountingWhisper("今日はとてもいい天気です！")
            helper_wm = CountingWhisper(
                "なりもか",
                seq=["なりもか", "なりもか", "何もかも書いてある"],
            )

            rp0 = sub_dual.push_chunk(chunk_024s, vad_hi, primary_wm, fw_vad, "jp_only", [], fast_peek_wm=helper_wm)
            self.assertEqual(rp0["state"], "hearing_words")
            self.assertEqual(rp0["partial_text"], "なりもか")
            self.assertEqual(primary_wm.tx_calls, 0)
            self.assertEqual(helper_wm.tx_calls, 1)

            rp1 = sub_dual.push_chunk(chunk_1s, vad_hi, primary_wm, fw_vad, "jp_only", [], fast_peek_wm=helper_wm)
            rp2 = sub_dual.push_chunk(chunk_1s, vad_hi, primary_wm, fw_vad, "jp_only", [], fast_peek_wm=helper_wm)
            self.assertEqual(rp1["state"], "hearing_words")
            self.assertEqual(rp2["state"], "hearing_words")
            # Helper live draft updates freely from kana -> kanji without freezing on old prefix
            self.assertEqual(rp2["partial_text"], "何もかも書いてある")
            # Must NOT early-commit from helper_wm
            self.assertNotEqual(rp2["state"], "final")
            self.assertEqual(primary_wm.tx_calls, 0)
            self.assertEqual(helper_wm.tx_calls, 3)

            rf = sub_dual.push_chunk(
                np.zeros((0,), dtype=np.float32),
                vad_hi,
                primary_wm,
                fw_vad,
                "jp_only",
                [],
                finalize=True,
                fast_peek_wm=helper_wm,
            )
            self.assertEqual(rf["state"], "final")
            self.assertEqual(rf["text"], "今日はとてもいい天気です！")
            self.assertEqual(rf.get("kana_hint"), "何もかも書いてある")
            self.assertEqual(primary_wm.tx_calls, 1)

            # 3) Adaptive pacing widens BOTH eff_first_peek and eff_peek_interval when avg_tx_ms > 800
            sub_slow = stt_worker.StreamSession(subtitle_mode=True)
            sub_slow.avg_tx_ms = 2000.0  # -> min(3.5, 2.0 * 1.45) = 2.9s = 46400 samples
            slow_wm = CountingWhisper("テスト")
            sub_slow.push_chunk(chunk_1s, vad_hi, slow_wm, fw_vad, "jp_only", [])  # 1s < 2.9s
            sub_slow.push_chunk(chunk_1s, vad_hi, slow_wm, fw_vad, "jp_only", [])  # 2s < 2.9s
            self.assertEqual(slow_wm.tx_calls, 0)
            sub_slow.push_chunk(chunk_1s, vad_hi, slow_wm, fw_vad, "jp_only", [])  # 3s >= 2.9s -> peek fires
            self.assertEqual(slow_wm.tx_calls, 1)

    def test_subtitle_peek_hallucination_guards_and_vad_onset_preservation(self):
        vad = FakeFwVad()
        audio_sample = make_sine(440.0, 0.8, amp=0.1)

        with patch.object(stt_worker, "is_likely_music_audio", return_value=False):
            # 1) Pure-katakana peek guard blocks low-confidence katakana peeks, allows confident peek & final
            wm_egg = FakeWhisperModel(
                segments=[FakeSegment("エッグ", avg_logprob=-0.28, no_speech_prob=0.22)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            egg_peek = stt_worker.transcribe_es_ja(
                wm_egg, vad, audio_sample, force_lang="ja", is_peek=True
            )
            self.assertTrue(egg_peek["ignored"])
            self.assertEqual(egg_peek["reason"], "no_words")

            egg_final = stt_worker.transcribe_es_ja(
                wm_egg, vad, audio_sample, force_lang="ja", is_peek=False
            )
            self.assertFalse(egg_final["ignored"])
            self.assertEqual(egg_final["text"], "エッグ")

            wm_digit_kata = FakeWhisperModel(
                segments=[FakeSegment("3スイッチ", avg_logprob=-0.20, no_speech_prob=0.18)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            digit_kata_peek = stt_worker.transcribe_es_ja(
                wm_digit_kata, vad, audio_sample, force_lang="ja", is_peek=True
            )
            self.assertTrue(digit_kata_peek["ignored"])
            self.assertEqual(digit_kata_peek["reason"], "no_words")

            wm_test_hi = FakeWhisperModel(
                segments=[FakeSegment("テスト", avg_logprob=0.0, no_speech_prob=0.0)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            test_peek = stt_worker.transcribe_es_ja(
                wm_test_hi, vad, audio_sample, force_lang="ja", is_peek=True
            )
            self.assertFalse(test_peek["ignored"])
            self.assertEqual(test_peek["text"], "テスト")

            # 2) Vowel-stub peek guard over music (via session_music_active=True even with allow_vocal_over_music=True)
            wm_vowel = FakeWhisperModel(
                segments=[FakeSegment("おー!", avg_logprob=-0.05, no_speech_prob=0.02)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            vowel_res = stt_worker.transcribe_es_ja(
                wm_vowel,
                vad,
                audio_sample,
                force_lang="ja",
                is_peek=True,
                allow_vocal_over_music=True,
                session_music_active=True,
            )
            self.assertTrue(vowel_res["ignored"])
            self.assertEqual(vowel_res["reason"], "no_words")

            wm_lyric = FakeWhisperModel(
                segments=[FakeSegment("この心に", avg_logprob=-0.05, no_speech_prob=0.02)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            lyric_res = stt_worker.transcribe_es_ja(
                wm_lyric,
                vad,
                audio_sample,
                force_lang="ja",
                is_peek=True,
                allow_vocal_over_music=True,
                session_music_active=True,
            )
            self.assertFalse(lyric_res["ignored"])
            self.assertEqual(lyric_res["text"], "この心に")

            # 3) session_music_active suppresses initial_prompt on final & prompt-echo guard blocks low-conf repeats
            wm_mus_final = FakeWhisperModel(
                segments=[FakeSegment("恋は嘘をつけない", avg_logprob=-0.04, no_speech_prob=0.03)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            stt_worker.transcribe_es_ja(
                wm_mus_final,
                vad,
                audio_sample,
                force_lang="ja",
                is_peek=False,
                screen_recent_lines=["前の行"],
                session_music_active=True,
            )
            self.assertIsNone(wm_mus_final.last_transcribe_kwargs["initial_prompt"])

            wm_echo_low = FakeWhisperModel(
                segments=[FakeSegment("前の行。", avg_logprob=-0.10, no_speech_prob=0.45)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            echo_blocked = stt_worker.transcribe_es_ja(
                wm_echo_low,
                vad,
                audio_sample,
                force_lang="ja",
                is_peek=False,
                screen_recent_lines=["前の行"],
            )
            self.assertTrue(echo_blocked["ignored"])
            self.assertEqual(echo_blocked["reason"], "no_words")

            wm_echo_hi = FakeWhisperModel(
                segments=[FakeSegment("前の行。", avg_logprob=-0.04, no_speech_prob=0.05)],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            echo_allowed = stt_worker.transcribe_es_ja(
                wm_echo_hi,
                vad,
                audio_sample,
                force_lang="ja",
                is_peek=False,
                screen_recent_lines=["前の行"],
            )
            self.assertFalse(echo_allowed["ignored"])
            self.assertEqual(echo_allowed["text"], "前の行")

            # 4) Short ja utterance preserves full cleaned_audio after fw_vad confirms speech
            class LateStartVad:
                class VadOptions:
                    def __init__(self, **kwargs):
                        self.kwargs = kwargs

                def get_speech_timestamps(self, audio, opts):
                    return [{"start": int(SR * 0.9), "end": audio.size}]

                def collect_chunks(self, audio, ts):
                    raise AssertionError("collect_chunks should not run for short ja utterances")

            seen_lengths = []

            class LengthRecordingModel(FakeWhisperModel):
                def transcribe(self, audio, **kwargs):
                    seen_lengths.append(int(audio.size))
                    return super().transcribe(audio, **kwargs)

            long_utt = make_sine(440.0, 2.5, amp=0.1)
            rec_wm = LengthRecordingModel(
                segments=[FakeSegment("この心に")],
                detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
            )
            res_span = stt_worker.transcribe_es_ja(
                rec_wm, LateStartVad(), long_utt, force_lang="ja", is_peek=False
            )
            self.assertFalse(res_span["ignored"])
            self.assertEqual(len(seen_lengths), 1)
            # Full 2.5s speech kept intact (>> 1.6s sliced length)
            self.assertGreaterEqual(seen_lengths[0], int(SR * 2.4))

            # 5) StreamSession suppresses unconfirmed fast_peek_wm on low-VAD chunks & retains trailing preroll
            class CountingPeekModel(FakeWhisperModel):
                def __init__(self, text):
                    super().__init__(
                        segments=[FakeSegment(text)],
                        detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
                    )
                    self.tx_calls = 0

                def transcribe(self, audio, **kwargs):
                    self.tx_calls += 1
                    return super().transcribe(audio, **kwargs)

            sess = stt_worker.StreamSession(subtitle_mode=True)
            self.assertEqual(sess.preroll.maxlen, 8)
            vad_hi = FakeVadModel(np.array([0.9], dtype=np.float32))
            vad_low = FakeVadModel(np.array([0.1], dtype=np.float32))
            chunk_01s = make_sine(440.0, 0.1, amp=0.1)
            chunk_03s = make_sine(440.0, 0.3, amp=0.1)
            primary_wm = CountingPeekModel("恋は嘘をつけない")
            helper_wm = CountingPeekModel("こいは")

            sess.push_chunk(chunk_01s, vad_hi, primary_wm, vad, "jp_only", [], fast_peek_wm=helper_wm)
            r_low_peek = sess.push_chunk(
                chunk_03s, vad_low, primary_wm, vad, "jp_only", [], fast_peek_wm=helper_wm
            )
            self.assertEqual(r_low_peek["state"], "idle")
            self.assertEqual(helper_wm.tx_calls, 0)

            # Force non-finalize end via max_samples silence/limit -> trailing preroll retained
            for _ in range(7):
                r_end = sess.push_chunk(
                    chunk_01s, vad_low, primary_wm, vad, "jp_only", [], fast_peek_wm=helper_wm
                )
                if r_end.get("state") == "final":
                    break
            self.assertEqual(r_end["state"], "final")
            self.assertFalse(sess.in_speech)
            self.assertGreater(len(sess.preroll), 0)
            self.assertLessEqual(len(sess.preroll), 5)

        # 6) Music detection hysteresis avoids flickering off on brief dips or a single False probe
        sess_hyst = stt_worker.StreamSession(subtitle_mode=True)
        quiet_64ms = np.zeros((1024,), dtype=np.float32)
        loud_05s = make_sine(440.0, 0.5, amp=0.1)
        vad_zero = FakeVadModel(np.array([0.0], dtype=np.float32))
        wm_hyst = FakeWhisperModel(segments=[FakeSegment("test")])

        with patch.object(stt_worker, "is_likely_music_audio", return_value=True):
            r_on = sess_hyst.push_chunk(loud_05s, vad_zero, wm_hyst, vad, "jp_only", [])
            self.assertTrue(r_on["music_detected"])

        with patch.object(stt_worker, "is_likely_music_audio", return_value=False):
            # Single 64ms quiet chunk does not flicker music off
            r_dip = sess_hyst.push_chunk(quiet_64ms, vad_zero, wm_hyst, vad, "jp_only", [])
            self.assertTrue(r_dip["music_detected"])
            # Single False probe does not clear music_active
            r_p1 = sess_hyst.push_chunk(loud_05s, vad_zero, wm_hyst, vad, "jp_only", [])
            self.assertTrue(r_p1["music_detected"])
            # Second consecutive False probe clears music_active
            r_p2 = sess_hyst.push_chunk(loud_05s, vad_zero, wm_hyst, vad, "jp_only", [])
            self.assertFalse(r_p2["music_detected"])

        # >= 320ms of quiet audio also clears music_active
        with patch.object(stt_worker, "is_likely_music_audio", return_value=True):
            self.assertTrue(sess_hyst.push_chunk(loud_05s, vad_zero, wm_hyst, vad, "jp_only", [])["music_detected"])
        for _ in range(4):
            self.assertTrue(sess_hyst.push_chunk(quiet_64ms, vad_zero, wm_hyst, vad, "jp_only", [])["music_detected"])
        self.assertFalse(sess_hyst.push_chunk(quiet_64ms, vad_zero, wm_hyst, vad, "jp_only", [])["music_detected"])

    def test_music_active_uses_stricter_ja_vad_options(self):
        captured = []

        class CapturingVad:
            class VadOptions:
                def __init__(self, **kwargs):
                    self.kwargs = kwargs

            def get_speech_timestamps(self, audio, opts):
                captured.append(opts.kwargs)
                return [{"start": 0, "end": audio.size}]

            def collect_chunks(self, audio, ts):
                return [audio]

        audio_sample = make_sine(440.0, 1.0, amp=0.1)
        wm = FakeWhisperModel(
            segments=[FakeSegment("この心に")],
            detect_result=("ja", 0.99, [("ja", 0.99), ("es", 0.01)]),
        )

        stt_worker.transcribe_es_ja(
            wm,
            CapturingVad(),
            audio_sample,
            force_lang="ja",
            is_peek=False,
            session_music_active=True,
        )
        stt_worker.transcribe_es_ja(
            wm,
            CapturingVad(),
            audio_sample,
            force_lang="ja",
            is_peek=False,
            session_music_active=False,
        )

        self.assertEqual(len(captured), 2)
        self.assertEqual(captured[0]["threshold"], 0.54)
        self.assertEqual(captured[0]["min_speech_duration_ms"], 240)
        self.assertEqual(captured[1]["threshold"], 0.28)
        self.assertEqual(captured[1]["min_speech_duration_ms"], 130)

    def test_stream_session_music_vad_hold_bridges_soft_bgm_and_clears_on_silence(self):
        sess = stt_worker.StreamSession(subtitle_mode=True)
        quiet_64ms = np.zeros((1024,), dtype=np.float32)
        loud_05s = make_sine(440.0, 0.5, amp=0.1)
        vad_zero = FakeVadModel(np.array([0.0], dtype=np.float32))
        vad = FakeFwVad()
        wm = FakeWhisperModel(segments=[FakeSegment("test")])

        with patch.object(stt_worker, "is_likely_music_audio", return_value=True):
            r_on = sess.push_chunk(loud_05s, vad_zero, wm, vad, "jp_only", [])
            self.assertTrue(r_on["music_detected"])
            self.assertEqual(sess.music_vad_hold_ms, 6500)

        with patch.object(stt_worker, "is_likely_music_audio", return_value=False):
            # Two consecutive False probes clear visual music_active (♪), while hold bridges soft BGM
            sess.push_chunk(loud_05s, vad_zero, wm, vad, "jp_only", [])
            r_off = sess.push_chunk(loud_05s, vad_zero, wm, vad, "jp_only", [])
            self.assertFalse(r_off["music_detected"])
            self.assertFalse(sess.music_active)
            self.assertGreater(sess.music_vad_hold_ms, 0)
            self.assertEqual(sess.music_vad_hold_ms, 6000)

            # Next non-quiet bridge decays hold by chunk_ms (500 ms)
            sess.push_chunk(loud_05s, vad_zero, wm, vad, "jp_only", [])
            self.assertEqual(sess.music_vad_hold_ms, 5500)

        # >= 320 ms of silence immediately resets music_vad_hold_ms to 0
        for _ in range(5):
            sess.push_chunk(quiet_64ms, vad_zero, wm, vad, "jp_only", [])
        self.assertEqual(sess.music_vad_hold_ms, 0)

    def test_onnx_bilingual_routing_and_effective_quality(self):
        # Sin onnx_qualities (solo Parakeet legacy), cohere_nano/qwen3_asr caen a fallback
        self.assertEqual(
            stt_worker.resolve_effective_quality("cohere_nano", False, True, has_mlx=False),
            ("medium", "Solo Mac MLX"),
        )
        # Con onnx_qualities completo (onnx-asr >= 0.14/main), se resuelven nativamente sin fallback
        full_onnx = {"parakeet_es", "cohere_nano", "qwen3_asr"}
        self.assertEqual(
            stt_worker.resolve_effective_quality(
                "cohere_nano", False, True, has_mlx=False, onnx_qualities=full_onnx
            ),
            ("cohere_nano", ""),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality(
                "qwen3_asr", False, True, has_mlx=False, onnx_qualities=full_onnx
            ),
            ("qwen3_asr", ""),
        )
        # Cohere 2B / Qwen3 1.7B / Voxtral siguen siendo Solo Mac MLX
        self.assertEqual(
            stt_worker.resolve_effective_quality(
                "cohere", False, True, has_mlx=False, onnx_qualities=full_onnx
            ),
            ("medium", "Solo Mac MLX"),
        )
        self.assertEqual(
            stt_worker.resolve_effective_quality(
                "qwen3_asr_large", False, True, has_mlx=False, onnx_qualities=full_onnx
            ),
            ("medium", "Solo Mac MLX"),
        )
        pick_win_onnx, _r = stt_worker.resolve_auto_quality(
            hint_lang="mixed",
            has_mlx=False,
            has_mlx_audio_rt=False,
            has_onnx_asr_rt=True,
            ram_gb=16.0,
            cached_qualities={"cohere_nano", "medium"},
            onnx_qualities=full_onnx,
        )
        self.assertEqual(pick_win_onnx, "cohere_nano")

    def test_onnx_asr_adapter_bilingual_and_language_norm(self):
        class FakeTimedResult:
            def __init__(self, text, language):
                self.text = text
                self.language = language

        class FakeTimedModel:
            def __init__(self, parent):
                self._parent = parent

            def recognize(self, audio, **kwargs):
                self._parent.last_calls.append(("timed", kwargs))
                return FakeTimedResult("こんにちは", "Japanese")

        class FakeOnnxModel:
            def __init__(self):
                self.last_calls = []

            def with_timestamps(self):
                return FakeTimedModel(self)

            def recognize(self, audio, **kwargs):
                self.last_calls.append(("plain", kwargs))
                return "hola mundo"

        fake_mod = FakeOnnxModel()
        fake_onnx_asr = type("FakeOnnxAsrMod", (), {"load_model": staticmethod(lambda *a, **kw: fake_mod)})
        fake_rt = type(
            "FakeRtMod",
            (),
            {
                "SessionOptions": lambda: type("Opts", (), {})(),
                "get_available_providers": staticmethod(lambda: ["CPUExecutionProvider"]),
            },
        )
        with patch.dict(sys.modules, {"onnx_asr": fake_onnx_asr, "onnxruntime": fake_rt}):
            adapter = stt_worker.OnnxAsrAdapter(
                "istupakov/qwen3-asr-0.6b-onnx",
                "istupakov/qwen3-asr-0.6b-onnx",
                spanish_only=False,
                native_auto_lang=True,
                family="qwen3_asr",
            )
            self.assertFalse(adapter.spanish_only)
            self.assertTrue(adapter.native_auto_lang)
            self.assertEqual(adapter.detect_language(np.zeros((1600,), dtype=np.float32))[0], "auto")

            segs, info = adapter.transcribe(np.zeros((1600,), dtype=np.float32), language=None)
            self.assertEqual([s.text for s in segs], ["こんにちは"])
            self.assertEqual(info["language"], "ja")
            self.assertEqual(fake_mod.last_calls[-1][0], "timed")

            segs_es, info_es = adapter.transcribe(np.zeros((1600,), dtype=np.float32), language="es")
            self.assertEqual([s.text for s in segs_es], ["hola mundo"])
            self.assertEqual(info_es["language"], "es")
            self.assertEqual(fake_mod.last_calls[-1], ("plain", {"sample_rate": 16000, "language": "es"}))

    def test_load_whisper_model_prefers_mlx_audio_then_onnx_asr(self):
        calls = []

        class FakeMlx:
            def __init__(self, repo, **kw):
                calls.append(("mlx-audio", repo))

        class FakeOnnx:
            def __init__(self, model_name, repo_id, **kw):
                calls.append(("onnx-asr", model_name, kw.get("native_auto_lang")))

        with (
            patch.object(stt_worker, "has_mlx_audio", return_value=True),
            patch.object(stt_worker, "get_supported_onnx_qualities", return_value={"cohere_nano", "qwen3_asr"}),
            patch.object(stt_worker, "MlxAudioAsrAdapter", FakeMlx),
            patch.object(stt_worker, "OnnxAsrAdapter", FakeOnnx),
        ):
            stt_worker.load_whisper_model("ignored", allow_download=True, quality="cohere_nano", prefer_mlx=True)
            self.assertEqual(calls[-1][0], "mlx-audio")

        calls.clear()
        with (
            patch.object(stt_worker, "has_mlx_audio", return_value=False),
            patch.object(stt_worker, "get_supported_onnx_qualities", return_value={"cohere_nano", "qwen3_asr"}),
            patch.object(stt_worker, "OnnxAsrAdapter", FakeOnnx),
        ):
            stt_worker.load_whisper_model("ignored", allow_download=True, quality="qwen3_asr", prefer_mlx=True)
            self.assertEqual(calls[-1], ("onnx-asr", "istupakov/qwen3-asr-0.6b-onnx", True))

    def test_detect_cached_qualities_ignores_fallback_models_for_mlx_and_onnx(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            hub = Path(tmpdir) / "hub"
            (hub / "models--Systran--faster-whisper-small" / "snapshots" / "abc").mkdir(parents=True)
            (hub / "models--deepdml--faster-whisper-large-v3-turbo-ct2" / "snapshots" / "abc").mkdir(parents=True)
            with patch.dict(
                os.environ,
                {"HF_HOME": str(tmpdir), "SUMIKOTO_WHISPER_MODELS_DIR": ""},
            ):
                cached = stt_worker.detect_cached_qualities()
                self.assertIn("medium", cached)
                self.assertIn("turbo", cached)
                for q in ("cohere_nano", "qwen3_asr", "parakeet_es", "cohere", "qwen3_asr_large", "voxtral"):
                    self.assertNotIn(q, cached)

                (hub / "models--istupakov--cohere-transcribe-2.0-nano-onnx" / "snapshots" / "abc").mkdir(parents=True)
                cached2 = stt_worker.detect_cached_qualities()
                self.assertIn("cohere_nano", cached2)

    def test_qwen_language_norm_cohere_plain_and_zh_guard_retry(self):
        # 1) normalize_model_lang handles yue and mandarin as zh
        self.assertEqual(stt_worker.normalize_model_lang("yue", ""), "zh")
        self.assertEqual(stt_worker.normalize_model_lang("mandarin", ""), "zh")

        # 2) OnnxAsrAdapter: cohere_asr_v2 calls plain recognize; qwen3_asr calls with_timestamps and reads metadata["language"]
        class FakeMetaOnlyResult:
            def __init__(self, text, lang):
                self.text = text
                self.language = None
                self.metadata = {"language": lang}

        class FakeTimedOnly:
            def __init__(self, parent):
                self._parent = parent

            def recognize(self, audio, **kwargs):
                self._parent.calls.append(("timed", kwargs))
                return FakeMetaOnlyResult("你点啊哒。", "zh")

        class FakeOnnxAsrInstance:
            def __init__(self):
                self.calls = []

            def with_timestamps(self):
                self.calls.append(("with_timestamps", None))
                return FakeTimedOnly(self)

            def recognize(self, audio, **kwargs):
                self.calls.append(("plain", kwargs))
                return "hola desde cohere"

        cohere_inst = FakeOnnxAsrInstance()
        qwen_inst = FakeOnnxAsrInstance()
        fake_rt = type(
            "FakeRtMod",
            (),
            {
                "SessionOptions": lambda: type("Opts", (), {})(),
                "get_available_providers": staticmethod(lambda: ["CPUExecutionProvider"]),
            },
        )
        with patch.dict(
            sys.modules,
            {
                "onnx_asr": type("FakeMod", (), {"load_model": staticmethod(lambda *a, **kw: cohere_inst)}),
                "onnxruntime": fake_rt,
            },
        ):
            c_adapter = stt_worker.OnnxAsrAdapter(
                "istupakov/cohere-transcribe-2.0-nano-onnx",
                "istupakov/cohere-transcribe-2.0-nano-onnx",
                spanish_only=False,
                native_auto_lang=True,
                family="cohere_asr_v2",
            )
            c_segs, c_info = c_adapter.transcribe(np.zeros((1600,), dtype=np.float32), language=None)
            self.assertEqual([s.text for s in c_segs], ["hola desde cohere"])
            self.assertEqual(c_info["language"], "es")
            self.assertFalse(any(tag == "with_timestamps" for tag, _ in cohere_inst.calls))

        with patch.dict(
            sys.modules,
            {
                "onnx_asr": type("FakeMod", (), {"load_model": staticmethod(lambda *a, **kw: qwen_inst)}),
                "onnxruntime": fake_rt,
            },
        ):
            q_adapter = stt_worker.OnnxAsrAdapter(
                "istupakov/qwen3-asr-0.6b-onnx",
                "istupakov/qwen3-asr-0.6b-onnx",
                spanish_only=False,
                native_auto_lang=True,
                family="qwen3_asr",
            )
            _q_segs, q_info = q_adapter.transcribe(np.zeros((1600,), dtype=np.float32), language=None)
            self.assertEqual(q_info["language"], "zh")
            self.assertEqual(q_info["raw_language"], "zh")
            self.assertTrue(any(tag == "with_timestamps" for tag, _ in qwen_inst.calls))

        # 3) transcribe_es_ja with native_auto_lang=True simulating Qwen3-ASR Chinese drift
        class FakeQwenNativeAuto:
            def __init__(self, first_text, first_raw_lang, retry_text=""):
                self.japanese_only = False
                self.spanish_only = False
                self.native_auto_lang = True
                self.engine_name = "onnx-asr"
                self.first_text = first_text
                self.first_raw_lang = first_raw_lang
                self.retry_text = retry_text
                self.calls = []

            def transcribe(self, audio, **kwargs):
                lang = kwargs.get("language")
                self.calls.append(lang)
                if lang == "ja":
                    segs = [FakeSegment(self.retry_text)] if self.retry_text else []
                    return iter(segs), {"language": "ja", "raw_language": "ja", "engine": self.engine_name}
                return iter([FakeSegment(self.first_text)]), {
                    "language": stt_worker.normalize_model_lang(self.first_raw_lang, self.first_text),
                    "raw_language": self.first_raw_lang,
                    "engine": self.engine_name,
                }

        audio_sample = make_sine(440.0, 0.6, amp=0.1)

        # Peek returning Chinese Hanzi without kana -> rejected immediately (no retry)
        qm_peek = FakeQwenNativeAuto("你点啊哒。", "zh", retry_text="似てあった。")
        res_peek = stt_worker.transcribe_es_ja(
            qm_peek, FakeFwVad(), audio_sample, hint_lang="mixed", is_peek=True
        )
        self.assertTrue(res_peek["ignored"])
        self.assertEqual(res_peek["reason"], "no_es_ja_words")
        self.assertEqual(qm_peek.calls, [None])

        # Final returning zh (or yue) without kana -> single-shot retry with language="ja" recovers JP
        for raw_zh in ("zh", "yue"):
            qm_final = FakeQwenNativeAuto("你点啊哒。", raw_zh, retry_text="似てあった。")
            res_final = stt_worker.transcribe_es_ja(
                qm_final, FakeFwVad(), audio_sample, hint_lang="mixed", is_peek=False
            )
            self.assertFalse(res_final["ignored"])
            self.assertEqual(res_final["language"], "ja")
            self.assertEqual(res_final["text"], "似てあった。")
            self.assertEqual(qm_final.calls, [None, "ja"])

        # Final where ja retry returns empty -> rejected as no_es_ja_words (never leaks Chinese)
        qm_empty = FakeQwenNativeAuto("你点啊哒。", "zh", retry_text="")
        res_empty = stt_worker.transcribe_es_ja(
            qm_empty, FakeFwVad(), audio_sample, hint_lang="mixed", is_peek=False
        )
        self.assertTrue(res_empty["ignored"])
        self.assertEqual(res_empty["reason"], "no_es_ja_words")
        self.assertEqual(qm_empty.calls, [None, "ja"])

        # locked_lang="ja" (from jp_only peek) forces language="ja" on native_auto_lang
        qm_locked = FakeQwenNativeAuto("wrong", "zh", retry_text="おはようございます")
        res_locked = stt_worker.transcribe_es_ja(
            qm_locked, FakeFwVad(), audio_sample, hint_lang="jp_only", is_peek=True, locked_lang="ja"
        )
        self.assertFalse(res_locked["ignored"])
        self.assertEqual(res_locked["language"], "ja")
        self.assertEqual(res_locked["text"], "おはようございます")
        self.assertEqual(qm_locked.calls, ["ja"])

        # 4) _apply_session_intervals paces qwen3_asr on onnx-asr more gently than cohere_nano
        sessions = {
            "mic": stt_worker.StreamSession(subtitle_mode=False, practice_mode=False),
            "screen_sub": stt_worker.StreamSession(subtitle_mode=True, practice_mode=False),
            "practice": stt_worker.StreamSession(subtitle_mode=False, practice_mode=True),
        }
        stt_worker._apply_session_intervals(sessions, "qwen3_asr", "onnx-asr")
        self.assertEqual(sessions["mic"].peek_interval, 14400)
        self.assertEqual(sessions["screen_sub"].peek_interval, 14400)
        self.assertEqual(sessions["screen_sub"].first_peek_samples, 11200)
        self.assertEqual(sessions["practice"].peek_interval, 9600)

        stt_worker._apply_session_intervals(sessions, "cohere_nano", "onnx-asr")
        self.assertEqual(sessions["mic"].peek_interval, 10000)
        self.assertEqual(sessions["screen_sub"].peek_interval, 8000)
        self.assertEqual(sessions["practice"].peek_interval, 7000)

    def test_onnx_music_intro_hallucinations_suppressed_and_lyrics_kept(self):
        class FakeOnnxModel:
            def __init__(self, text: str):
                self.japanese_only = False
                self.spanish_only = False
                self.native_auto_lang = True
                self.engine_name = "onnx-asr"
                self.text = text

            def transcribe(self, audio, **kwargs):
                # Simula decoders ONNX/MLX-Audio que no devuelven logprobs ni no_speech_prob reales.
                return iter([FakeSegment(self.text, avg_logprob=0.0, no_speech_prob=0.0)]), {
                    "language": "ja",
                    "raw_language": "ja",
                    "engine": self.engine_name,
                }

        audio_sample = make_sine(440.0, 0.6, amp=0.1)

        # Durante música activa, stubs vocales ("うん", "お!") y 1-char ("か") sin logprobs se descartan.
        for bad_txt in ("うん", "お!", "か"):
            res = stt_worker.transcribe_es_ja(
                FakeOnnxModel(bad_txt),
                FakeFwVad(),
                audio_sample,
                hint_lang="jp_only",
                force_lang="ja",
                is_peek=False,
                session_music_active=True,
            )
            self.assertTrue(res["ignored"], f"expected ignored for {bad_txt!r} under music")

        # Sin música (diálogo normal), "うん" sigue siendo válido.
        res_dialogue = stt_worker.transcribe_es_ja(
            FakeOnnxModel("うん"),
            FakeFwVad(),
            audio_sample,
            hint_lang="jp_only",
            force_lang="ja",
            is_peek=False,
            session_music_active=False,
            skip_vad=True,
        )
        self.assertFalse(res_dialogue["ignored"])
        self.assertEqual(res_dialogue["text"], "うん")

        # Con música activa, una letra cantada real se conserva intacta.
        res_lyric = stt_worker.transcribe_es_ja(
            FakeOnnxModel("恋は嘘つけない"),
            FakeFwVad(),
            audio_sample,
            hint_lang="jp_only",
            force_lang="ja",
            is_peek=False,
            session_music_active=True,
        )
        self.assertFalse(res_lyric["ignored"])
        self.assertEqual(res_lyric["text"], "恋は嘘つけない")

        # Rompe el bucle de auto-enclavamiento: con session_music_active=True sobre audio pulsado no musical,
        # el descarte music_peek devuelve music_detected=False (solo señal acústica real).
        pulsed_vocal = np.zeros((SR,), dtype=np.float32)
        for start in (0, SR // 2):
            pulsed_vocal[start : start + SR // 4] = make_sine(300.0, 0.25, amp=0.12)
        res_no_latch = stt_worker.transcribe_es_ja(
            FakeOnnxModel("恋は嘘つけない"),
            FakeFwVad(),
            pulsed_vocal,
            hint_lang="jp_only",
            force_lang="ja",
            is_peek=True,
            session_music_active=True,
            allow_vocal_over_music=False,
            skip_vad=True,
        )
        self.assertTrue(res_no_latch["ignored"])
        self.assertEqual(res_no_latch["reason"], "music_peek")
        self.assertFalse(res_no_latch["music_detected"])

    def test_stream_session_peek_propagates_music_hold_and_vocal_ratio(self):
        captured = []

        def fake_transcribe(*args, **kwargs):
            captured.append(
                {
                    "is_peek": kwargs.get("is_peek"),
                    "session_music_active": kwargs.get("session_music_active"),
                    "allow_vocal_over_music": kwargs.get("allow_vocal_over_music"),
                }
            )
            return {"ok": True, "text": "", "ignored": True, "reason": "music_peek", "ms": 0}

        orig_tx = stt_worker.transcribe_es_ja
        orig_vad = stt_worker.compute_chunk_vad_prob
        try:
            stt_worker.transcribe_es_ja = fake_transcribe
            chunk = make_sine(440.0, 0.064, amp=0.05)

            # Caso 1: music_active=False pero music_vad_hold_ms>0 y ráfaga esporádica (<50%)
            sess = stt_worker.StreamSession(subtitle_mode=True)
            sess.in_speech = True
            sess.speech_chunks = [chunk] * 10
            sess.total_samples = 10 * chunk.size
            sess.active_vad_chunks = 3
            sess.total_utt_chunks = 9
            sess.last_peek_samples = 0
            sess.first_peek_samples = 1024
            sess.music_active = False
            sess.music_vad_hold_ms = 5500
            stt_worker.compute_chunk_vad_prob = lambda _m, _c: 0.72

            sess.push_chunk(chunk, object(), object(), FakeFwVad(), "jp_only", [])
            self.assertEqual(len(captured), 1)
            self.assertTrue(captured[0]["is_peek"])
            self.assertTrue(captured[0]["session_music_active"])
            self.assertFalse(captured[0]["allow_vocal_over_music"])

            # Caso 2: línea cantada sostenida (>=65% ratio, >=12 chunks, vad>=0.52) -> permitida
            sess2 = stt_worker.StreamSession(subtitle_mode=True)
            sess2.in_speech = True
            sess2.speech_chunks = [chunk] * 14
            sess2.total_samples = 14 * chunk.size
            sess2.active_vad_chunks = 10
            sess2.total_utt_chunks = 13
            sess2.last_peek_samples = 0
            sess2.first_peek_samples = 1024
            sess2.music_active = True
            sess2.music_vad_hold_ms = 6500
            stt_worker.compute_chunk_vad_prob = lambda _m, _c: 0.56

            sess2.push_chunk(chunk, object(), object(), FakeFwVad(), "jp_only", [])
            self.assertEqual(len(captured), 2)
            self.assertTrue(captured[1]["session_music_active"])
            self.assertTrue(captured[1]["allow_vocal_over_music"])
        finally:
            stt_worker.transcribe_es_ja = orig_tx
            stt_worker.compute_chunk_vad_prob = orig_vad


class TestRedTeamResilience(unittest.TestCase):
    def test_parse_worker_request_line_rejects_hostile_inputs(self):
        for bad in ("null", "[]", "123", '"hello"', "true"):
            req, err = stt_worker.parse_worker_request_line(bad)
            self.assertIsNone(req)
            self.assertEqual(err, "invalid_request")

        req, err = stt_worker.parse_worker_request_line("{not-json")
        self.assertIsNone(req)
        self.assertEqual(err, "invalid_json")

        req, err = stt_worker.parse_worker_request_line('{"a": 1}', max_bytes=4)
        self.assertIsNone(req)
        self.assertEqual(err, "line_too_large")

        req, err = stt_worker.parse_worker_request_line('{"cmd": "ping", "id": "1"}')
        self.assertIsNone(err)
        self.assertEqual(req, {"cmd": "ping", "id": "1"})

    def test_audio_decoders_survive_corrupt_and_truncated_bytes(self):
        with self.assertRaises(Exception):
            stt_worker.decode_wav_to_16k_float32(b"RIFF\x00\x00corrupt")

        with self.assertRaises(Exception):
            stt_worker.decode_pcm16_b64_to_float32("!!!not-base64!!!")

        odd = stt_worker.decode_pcm16_b64_to_float32(base64.b64encode(b"\x01\x02\x03").decode("ascii"))
        self.assertEqual(odd.size, 1)


if __name__ == "__main__":
    unittest.main()
