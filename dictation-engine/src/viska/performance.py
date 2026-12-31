"""Choose the CPU thread count once per model, runtime and machine.

CTranslate2 fixes intra_threads when constructing a model. Probe sequentially
to avoid keeping two copies of the weights in memory. Never tune on user audio.
"""
import hashlib
import logging
import os
import platform
import statistics
import sys
import tempfile
import threading
import time
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)
_calibration_lock = threading.Lock()


def cpu_budget() -> int:
    count = os.cpu_count() or 1
    if sys.platform == "win32":
        import ctypes

        process, system = ctypes.c_size_t(), ctypes.c_size_t()
        kernel = ctypes.windll.kernel32
        if kernel.GetProcessAffinityMask(
            ctypes.c_void_p(-1), ctypes.byref(process), ctypes.byref(system)
        ):
            count = min(count, process.value.bit_count())
    elif hasattr(os, "sched_getaffinity"):
        try:
            count = min(count, len(os.sched_getaffinity(0)))
            quota, period = Path("/sys/fs/cgroup/cpu.max").read_text().split()
            if quota != "max":
                count = min(count, int(quota) // int(period))
        except (OSError, ValueError, ZeroDivisionError):
            pass
    return max(1, count)


def _profile(name, compute, budget):
    import ctranslate2

    key = ("v2", platform.node(), platform.processor(), platform.machine(), budget,
           ctranslate2.__version__, name, compute, os.getenv("OMP_WAIT_POLICY"),
           os.getenv("KMP_BLOCKTIME"))
    digest = hashlib.sha256(repr(key).encode()).hexdigest()
    root = Path(os.getenv("LOCALAPPDATA") or Path.home() / ".cache")
    return root / "referat" / "whisper" / (digest + ".threads")


def _save(path, threads):
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
            tmp.write(str(threads).encode("ascii"))
        try:
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    except OSError:
        log.warning("Kunde inte spara Whispers trådval", exc_info=True)


def _probe(model):
    from faster_whisper.tokenizer import Tokenizer

    # Short synthetic log-Mel frames plus a bounded beam search. An encoder
    # benchmark alone misses the cost of waking workers at every token.
    tokenizer = Tokenizer(
        model.hf_tokenizer, model.model.is_multilingual, task="transcribe", language="en"
    )
    prompt = tokenizer.sot_sequence + [tokenizer.no_timestamps]
    frames = np.zeros((model.model.n_mels, 320), np.float32)

    def sample(features):
        model.model.generate(
            model.encode(features), [prompt], beam_size=2,
            max_length=len(prompt) + 6, suppress_tokens=[tokenizer.eot],
        )

    sample(frames[:, :80].copy())
    times = []
    for _ in range(3):
        start = time.perf_counter()
        sample(frames)
        times.append(time.perf_counter() - start)
    return statistics.median(times)


def cpu_model(name, compute, load):
    budget = cpu_budget()
    # Respect a user's explicit OpenMP configuration. One worker suffices
    # because PriorityGate already serializes access to each model.
    if os.getenv("OMP_NUM_THREADS"):
        return load(0), 0
    high = min(8, budget)
    if high == 1:
        return load(1), 1
    low = min(4, high // 2)
    profile = _profile(name, compute, budget)
    with _calibration_lock:
        try:
            threads = int(profile.read_text(encoding="ascii"))
        except (ValueError, OSError):
            threads = None
        if threads in (low, high):
            return load(threads), threads

        model = load(low)
        try:
            low_time = _probe(model)
        except Exception:
            log.warning("Whisper-kalibrering saknas, använder standard", exc_info=True)
            del model
            return load(high), high
        del model
        model = load(high)
        try:
            high_time = _probe(model)
        except Exception:
            log.warning("Whisper-kalibrering avbröts", exc_info=True)
            return model, high
        # A small delta in a short probe is not evidence that fewer threads
        # will also win on a full 30-second encoder window.
        threads = low if low_time < high_time * 0.90 else high
        log.info("Whisper %s: %d trådar %.0f ms, %d trådar %.0f ms, valde %d",
                 name, low, low_time * 1000, high, high_time * 1000, threads)
        if threads == low:
            del model
            model = load(low)
        _save(profile, threads)
        return model, threads


def cpp_threads(name, sample):
    """whisper.cpp can vary its thread count without reloading the weights."""
    budget = cpu_budget()
    high = min(8, budget)
    if os.getenv("OMP_NUM_THREADS", "").isdecimal():
        return max(1, min(int(os.environ["OMP_NUM_THREADS"]), budget))
    if high == 1:
        return high
    low = high // 2
    path = _profile(name, "whisper.cpp-1.8.5", budget)
    with _calibration_lock:
        try:
            threads = int(path.read_text(encoding="ascii"))
            if threads in (low, high):
                return threads
        except (ValueError, OSError):
            pass
        sample(high)  # Warm the graph before timing.
        durations = {low: [], high: []}
        for n in (low, high, high, low):
            start = time.perf_counter()
            sample(n)
            durations[n].append(time.perf_counter() - start)
        threads = low if sum(durations[low]) < sum(durations[high]) * .9 else high
        _save(path, threads)
        return threads
