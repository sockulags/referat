"""Use shorter encodings only for single-window, untimed Whisper requests."""
from collections.abc import Sequence

from faster_whisper import WhisperModel
from faster_whisper.audio import pad_or_trim


def repeats(tokens: Sequence) -> bool:
    # Three identical phrases at the end, not just a repeated word or number.
    return any(
        len(tokens) >= 3 * n and list(tokens[-n:]) * 3 == list(tokens[-3 * n:])
        for n in range(3, 13)
    )


def frame_limit(frames: int) -> int:
    # Whisper's mel frames are 10 ms long. Keep a second of right padding
    # after rounding up. Never crop real input, including a partial second.
    return min(3000, max(400, ((frames + 99) // 100 + 1) * 100))


class AdaptiveWhisper(WhisperModel):
    def generate_segments(self, features, tokenizer, options, log_progress, encoder_output=None):
        # faster-whisper 1.2.1 normally pads to 3000 frames. Its optional
        # first encoding lets us vary padding without touching the global
        # padder, VAD, seek offsets, prompts, beam search or alignment.
        frames = features.shape[-1] - 1
        limit = frame_limit(frames)
        generate = super().generate_segments
        args = features, tokenizer, options, log_progress
        if (
            frames > 0 and limit < 3000 and encoder_output is None
            and options.without_timestamps and not options.word_timestamps
            and not options.multilingual and options.clip_timestamps == "0"
        ):
            short = self.encode(pad_or_trim(features[:, :frames], length=limit))
            parts = list(generate(*args, encoder_output=short))
            if parts and not any(
                repeats(part.tokens) or part.temperature > 0 or part.compression_ratio > 2.4
                or len(part.tokens) >= frames * 0.08 + 16
                for part in parts
            ):
                yield from parts
                return
            # Empty, repetitive or unexpectedly long text gets the baseline
            # 30-second pass. Do not emit a partial result before retrying.
        yield from generate(*args, encoder_output=encoder_output)
