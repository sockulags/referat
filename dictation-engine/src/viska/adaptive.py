"""Use shorter encodings only for single-window, untimed Whisper requests."""
from collections.abc import Sequence

from faster_whisper import WhisperModel
from faster_whisper.audio import pad_or_trim


def repeats(tokens: Sequence) -> bool:
    # Adjacent repeated long phrases can appear even before the last
    # token. Retry once with full context, never delete words by pattern.
    for width in range(3, min(48, len(tokens) // 2) + 1):
        need = width * (2 if width >= 8 else 3)
        for end in range(need, len(tokens) + 1):
            if tokens[end - need:end - width] == tokens[end - need + width:end]:
                return True
    return False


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
