"""CPU dictation with the same GGML format and cache as Squad.

Only untimed dictation and the draft overlay use these weights. The caller
keeps the existing aligner for word and speaker timestamps.
"""
import platform
import weakref
from dataclasses import dataclass

import numpy as np
from faster_whisper.vad import VadOptions, get_speech_timestamps

from viska.adaptive import repeats
from viska.ggml import MODELS, model_path
from viska.performance import cpp_threads

RATE = 16000
FULL = 1500


@dataclass(frozen=True)
class Text:
    text: str


def window(samples: int) -> int:
    # Each encoder step covers 20 ms. Give the end of the phrase room.
    return min(FULL, max(200, (samples + 319) // 320 + 128))


class CppDictation:
    def __init__(self, language):
        if platform.machine().lower() in {"amd64", "x86_64"}:
            from numpy._core._multiarray_umath import __cpu_features__

            if not all(__cpu_features__.get(k) for k in ("AVX2", "FMA3", "BMI2", "F16C")):
                raise RuntimeError("Den här processorn saknar stöd för whisper.cpp")
        import _pywhispercpp as cpp

        self.language = language
        self.name = MODELS[language].name
        context = cpp.whisper_context_default_params()
        context.use_gpu = False
        context.flash_attn = False
        path = model_path(language)
        self.ctx = cpp.whisper_init_from_file_with_params(str(path), context)
        if self.ctx is None:
            raise RuntimeError(f"Kunde inte ladda {self.name}")
        weakref.finalize(self, cpp.whisper_free, self.ctx)
        silence = np.zeros(4800, np.float32)
        self.threads = cpp_threads(self.name, lambda n: self._decode(silence, "", 128, 2, n))

    def _decode(self, audio, prompt, frames, limit, threads):
        import _pywhispercpp as cpp

        params = cpp.whisper_full_default_params(
            cpp.whisper_sampling_strategy.WHISPER_SAMPLING_GREEDY
        )
        params.greedy = {"best_of": 1}
        params.single_segment = True
        params.language = self.language
        params.n_threads = threads
        params.no_context = True
        params.no_timestamps = True
        params.print_progress = False
        params.print_realtime = False
        params.print_timestamps = False
        params.temperature_inc = 0.0
        params.audio_ctx = frames
        params.max_tokens = limit
        if prompt:
            params.initial_prompt = prompt.replace("\0", "")
        if cpp.whisper_full(self.ctx, params, audio, len(audio)) != 0:
            raise RuntimeError("whisper.cpp kunde inte behandla ljudet")
        parts = []
        tokens = []
        end = cpp.whisper_token_eot(self.ctx)
        for i in range(cpp.whisper_full_n_segments(self.ctx)):
            parts.append(cpp.whisper_full_get_segment_text(self.ctx, i))
            for j in range(cpp.whisper_full_n_tokens(self.ctx, i)):
                token = cpp.whisper_full_get_token_id(self.ctx, i, j)
                if token < end:
                    tokens.append(token)
        return b" ".join(parts).decode("utf-8", errors="replace").strip(), tokens

    def _phrase(self, audio, prompt):
        frames = window(len(audio))
        cap = len(audio) * 8 // RATE + 16 if frames < FULL else 0
        text, tokens = self._decode(audio, prompt, frames, cap, self.threads)
        if cap and (not text or len(tokens) + 1 >= cap or repeats(tokens)):
            text, tokens = self._decode(audio, prompt, FULL, 0, self.threads)
        if repeats(tokens):
            raise RuntimeError("Upprepningar även med fullt ljudfönster")
        return text

    def read(self, audio, prompt, *, preview=False):
        if not isinstance(audio, np.ndarray):
            from faster_whisper.audio import decode_audio

            audio = decode_audio(audio)
        # Keep a wider margin around Swedish speech for the KB decoder.
        # The overlay uses shorter margins to remain responsive.
        padding = 200 if preview else (600 if self.language == "sv" else 400)
        options = VadOptions(
            min_silence_duration_ms=300 if preview else 500,
            speech_pad_ms=padding,
            max_speech_duration_s=26,
        )
        # Split at VAD boundaries. Never pass a long monologue to a
        # single-segment decoder, which can silently truncate the ending.
        speech = get_speech_timestamps(audio, options)
        groups = []
        for region in speech:
            start, end = region["start"], region["end"]
            if groups and end - groups[-1][0] <= 28 * RATE:
                groups[-1][1].append((start, end))
            else:
                groups.append((start, [(start, end)]))
        result = []
        for _, slices in groups:
            samples = np.concatenate([audio[a:b] for a, b in slices]).astype(np.float32, copy=False)
            if len(samples) >= RATE // 5:
                text = self._phrase(samples, prompt)
                if text:
                    result.append(Text(text))
        return result
