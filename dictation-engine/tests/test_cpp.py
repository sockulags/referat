import hashlib
from io import BytesIO
from unittest.mock import Mock

import numpy as np
import pytest

from viska import cpp, ggml, performance, transcribe


def test_squad_path_and_shared_english_folder(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setenv("HF_HOME", str(tmp_path / "weights"))
    monkeypatch.setattr(ggml.ModelFile, "resolve", lambda self, root: root / self.name)
    assert ggml.model_path("sv") == tmp_path / "dev.sockulags.harness/tinyasr/kb-whisper-small-q4_k.bin"
    assert ggml.model_path("en").parent == tmp_path / "weights/ggml"


def test_atomic_cache_rejects_bad_downloads_and_can_reuse_offline(tmp_path, monkeypatch):
    model = ggml.ModelFile("model", "https://example.test", 3, hashlib.sha256(b"abc").hexdigest())
    cached = tmp_path / model.name
    cached.write_bytes(b"old")
    monkeypatch.delenv("HF_HUB_OFFLINE", raising=False)
    fetch = Mock(side_effect=[BytesIO(b"bad"), BytesIO(b"long"), BytesIO(b"abc")])
    monkeypatch.setattr(ggml, "urlopen", fetch)
    for _ in range(2):
        with pytest.raises(ValueError):
            model.resolve(tmp_path)
        assert list(tmp_path.iterdir()) == [cached]
        assert cached.read_bytes() == b"old"
    assert model.resolve(tmp_path).read_bytes() == b"abc"
    monkeypatch.setenv("HF_HUB_OFFLINE", "1")
    assert model.resolve(tmp_path) == cached
    cached.write_bytes(b"bad")
    with pytest.raises(OSError):
        model.resolve(tmp_path)
    assert fetch.call_count == 3


def test_cpp_thread_profile_is_reused_per_model(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.delenv("OMP_NUM_THREADS", raising=False)
    monkeypatch.setattr(performance, "cpu_budget", lambda: 4)
    probe = Mock()
    first = performance.cpp_threads("a", probe)
    assert first in [2, 4]
    assert performance.cpp_threads("a", probe) == first
    assert probe.call_count == 5
    performance.cpp_threads("b", probe)
    assert probe.call_count == 10


def test_dictation_does_not_load_ct2_until_alignment(monkeypatch):
    native = Mock(threads=4)
    native.read.return_value = [cpp.Text("hej"), cpp.Text("du")]
    monkeypatch.setattr(cpp, "CppDictation", lambda lang: native)
    fast = Mock()
    fast.transcribe.return_value = (iter([]), None)
    def load_model(obj):
        obj.beam_size = 5
        return fast

    load = Mock(side_effect=load_model)
    monkeypatch.setattr(transcribe.Transcriber, "_load", lambda obj: load(obj))
    m = transcribe.Transcriber("auto", cpp_language="sv")
    x = np.zeros(48000, np.float32)
    assert m.transcribe(x, "sv", "KTH") == "hej du"
    native.read.assert_called_once_with(x, "KTH")
    assert m.preview(x, "sv")[0].text == "hej"
    native.read.assert_called_with(x, "", preview=True)
    load.assert_not_called()
    m.transcribe_segments(x, "sv", word_timestamps=True)
    assert fast.transcribe.call_args.kwargs["word_timestamps"]
    transcribe.transcribe_long(m, x)
    load.assert_called_once()
    assert fast.transcribe.call_args.kwargs["beam_size"] == 5


def test_vad_rejects_silence_and_long_dictation_keeps_last_word(monkeypatch):
    m = cpp.CppDictation.__new__(cpp.CppDictation)
    m.language = "sv"
    m._phrase = Mock(side_effect=["först", "sist"])
    x = np.zeros(40 * 16000, np.float32)
    monkeypatch.setattr(cpp, "get_speech_timestamps", lambda *_: [])
    assert m.read(x, "KTH") == []
    monkeypatch.setattr(cpp, "get_speech_timestamps", lambda *_: [
        {"start": 0, "end": 20 * 16000}, {"start": 21 * 16000, "end": len(x)}
    ])
    x[-1] = 0.9
    assert [s.text for s in m.read(x, "KTH")] == ["först", "sist"]
    assert m._phrase.call_args.args[0][-1] == pytest.approx(0.9)
    assert m._phrase.call_args.args[1] == "KTH"


def test_empty_or_looping_decode_retries_with_full_window():
    m = cpp.CppDictation.__new__(cpp.CppDictation)
    m.threads = 2
    x = np.zeros(80000, np.float32)
    for bad in [("", []), ("x", [1, 2, 3] * 4), ("cap", list(range(56)))]:
        m._decode = Mock(side_effect=[bad, ("ok", [1, 2])])
        assert m._phrase(x, "test") == "ok"
        assert m._decode.call_args.args[2:4] == (1500, 0)


@pytest.mark.parametrize("language, preview, expected", [
    ("sv", False, 600), ("en", False, 400), ("sv", True, 200), ("en", True, 200),
])
def test_speech_margins(monkeypatch, language, preview, expected):
    m = cpp.CppDictation.__new__(cpp.CppDictation)
    m.language = language
    vad = Mock(return_value=[])
    monkeypatch.setattr(cpp, "get_speech_timestamps", vad)
    assert m.read(np.zeros(16000, np.float32), "", preview=preview) == []
    assert vad.call_args.args[1].speech_pad_ms == expected
