from types import SimpleNamespace
from unittest.mock import Mock

import numpy as np
import pytest
from faster_whisper import WhisperModel

from viska.adaptive import AdaptiveWhisper, frame_limit, repeats


@pytest.mark.parametrize("size,expected", [(1, 400), (500, 600), (501, 700), (2899, 3000), (6001, 3000)])
def test_padding(size, expected):
    assert frame_limit(size) == expected


def part(tokens):
    return SimpleNamespace(tokens=tokens, temperature=0, compression_ratio=1.2)


def options(**kwargs):
    defaults = dict(without_timestamps=True, word_timestamps=False,
                    multilingual=False, clip_timestamps="0")
    return SimpleNamespace(**(defaults | kwargs))


def test_short_first_encoding_preserves_all_frames_and_uses_original_decoder(monkeypatch):
    x = np.ones((80, 506), dtype="float32")
    item = part([1, 2, 3])
    model = AdaptiveWhisper.__new__(AdaptiveWhisper)
    model.encode = Mock(return_value="short")
    gen = Mock(return_value=iter([item]))
    monkeypatch.setattr(WhisperModel, "generate_segments", gen)
    opt = options()
    assert list(model.generate_segments(x, "tokenizer", opt, False)) == [item]
    frames, = model.encode.call_args.args
    assert frames.shape == (80, 700)
    assert frames[:, :505].all() and not frames[:, 505:].any()
    gen.assert_called_once_with(x, "tokenizer", opt, False, encoder_output="short")


@pytest.mark.parametrize("opt,n", [
    (options(), 3001), (options(), 1), (options(word_timestamps=True), 601),
    (options(without_timestamps=False), 601), (options(clip_timestamps="2,6"), 601),
])
def test_timed_or_nonstandard_windows_use_original_encoder(monkeypatch, opt, n):
    model = AdaptiveWhisper.__new__(AdaptiveWhisper)
    model.encode = Mock(side_effect=AssertionError)
    gen = Mock(return_value=iter([]))
    monkeypatch.setattr(WhisperModel, "generate_segments", gen)
    assert not list(model.generate_segments(np.ones((80, n)), None, opt, False))
    assert gen.call_args.kwargs["encoder_output"] is None


@pytest.mark.parametrize("bad", [[], [part([1, 2, 3] * 4)], [part(list(range(70)))]])
def test_retry_does_not_leak_the_first_answer(monkeypatch, bad):
    model = AdaptiveWhisper.__new__(AdaptiveWhisper)
    model.encode = Mock(return_value="short")
    ok = part([1, 2])
    gen = Mock(side_effect=[iter(bad), iter([ok])])
    monkeypatch.setattr(WhisperModel, "generate_segments", gen)
    assert list(model.generate_segments(np.ones((80, 501)), None, options(), False)) == [ok]
    assert gen.call_args.kwargs["encoder_output"] is None
    assert not repeats([1, 2, 1, 2])
