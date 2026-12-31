from unittest.mock import Mock

import numpy as np
import pytest

from viska import performance, transcribe


@pytest.fixture
def profile(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.delenv("OMP_NUM_THREADS", raising=False)
    monkeypatch.setattr(performance, "cpu_budget", lambda: 4)
    return tmp_path


def test_select_threads_and_reuse_profile(profile, monkeypatch):
    probe = Mock(side_effect=[0.1, 0.15, 0.2, 0.1, 0.3, 0.31])
    monkeypatch.setattr(performance, "_probe", probe)
    load = Mock(side_effect=lambda n: str(n))
    choose = performance.cpu_model
    assert choose("small", "int8", load) == ("2", 2)
    assert choose("small", "int8", load) == ("2", 2)
    assert probe.call_count == 2
    assert choose("turbo", "int8", load) == ("4", 4)
    assert choose("small", "float32", load) == ("4", 4)
    assert sorted(p.read_text() for p in profile.rglob("*.threads")) == ["2", "4", "4"]


def test_corrupt_profile_and_failed_probe_are_nonfatal(profile, monkeypatch):
    path = performance._profile("small", "int8", 4)
    path.parent.mkdir(parents=True)
    path.write_text("200")
    monkeypatch.setattr(performance, "_probe", Mock(side_effect=RuntimeError))
    assert performance.cpu_model("small", "int8", str) == ("4", 4)


def test_capacity_and_user_settings(profile, monkeypatch):
    monkeypatch.setattr(performance, "cpu_budget", lambda: 1)
    assert performance.cpu_model("large", "int8", str) == ("1", 1)
    monkeypatch.setenv("OMP_NUM_THREADS", "1")
    assert performance.cpu_model("large", "int8", str) == ("0", 0)
    assert not list(profile.rglob("*.threads"))


def test_cuda_skips_cpu_calibration_and_preserves_final_settings(monkeypatch, tmp_path):
    from viska import adaptive

    model = Mock()
    model.transcribe.side_effect = lambda *a, **k: (iter([]), None)
    load = Mock(return_value=model)
    monkeypatch.setattr(adaptive, "AdaptiveWhisper", load)
    monkeypatch.setattr(transcribe, "_add_nvidia_dll_dirs", lambda: None)
    monkeypatch.setattr(transcribe, "cpu_model", Mock(side_effect=AssertionError))
    t = transcribe.Transcriber(str(tmp_path), device="cuda")
    load.assert_called_once_with(str(tmp_path), device="cuda", compute_type="float16")
    assert model.transcribe.call_args.kwargs["max_new_tokens"] == 1
    x = np.ones(16000, dtype=np.float32)
    t.preview(x, "sv", "KTH")
    preview = model.transcribe.call_args.kwargs
    assert preview["beam_size"] == 1 and preview["temperature"] == 0
    assert preview["without_timestamps"] and preview["initial_prompt"] == "KTH"
    t.transcribe(x, "sv", "KTH")
    final = model.transcribe.call_args.kwargs
    assert final["beam_size"] == 5 and "temperature" not in final
    assert final["initial_prompt"] == "KTH" and "max_new_tokens" not in final
    t.transcribe_segments(x, "sv", low_priority=True, word_timestamps=True)
    meeting = model.transcribe.call_args.kwargs
    assert meeting["beam_size"] == 5 and meeting["word_timestamps"]


def test_probe_measures_encoder_and_decoder_without_recordings():
    model = Mock()
    model.model.n_mels = 80
    model.model.is_multilingual = True
    model.hf_tokenizer.token_to_id.return_value = 10
    assert performance._probe(model) >= 0
    assert model.encode.call_count == model.model.generate.call_count == 4
    for call in model.encode.call_args_list:
        frames = call.args[0]
        assert frames.shape[0] == 80 and np.count_nonzero(frames) == 0
    assert model.model.generate.call_args.kwargs["beam_size"] == 2


def test_auto_skips_cuda_weights_on_cpu(monkeypatch, tmp_path):
    import ctranslate2
    from viska import adaptive

    monkeypatch.setattr(ctranslate2, "get_cuda_device_count", lambda: 0)
    monkeypatch.setattr(transcribe, "_add_nvidia_dll_dirs", lambda: None)
    monkeypatch.setattr(transcribe, "_auto_cuda_choice", lambda *_: ("gpu-model", "float16"))
    resolve = Mock(return_value=str(tmp_path))
    monkeypatch.setattr(transcribe, "_local_model", resolve)
    monkeypatch.setattr(adaptive, "AdaptiveWhisper", Mock())
    monkeypatch.setattr(transcribe, "cpu_model", lambda _, __, load: (load(2), 2))
    t = transcribe.Transcriber()
    resolve.assert_called_once_with("KBLab/kb-whisper-small")
    assert t.device == "cpu" and t.beam_size == 2
