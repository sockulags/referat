"""Interleave independent Referat processes on the same mono 16 kHz PCM.

Run from the folder with sv/, en/ and clips/ created by fixtures.py:
  python replay.py BASELINE CANDIDATE sv
Outputs text to stdout. Only use public audio for CI.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time


def emit(**row):
    print(json.dumps(row, ensure_ascii=True), flush=True)


def worker(lang, variant):
    from viska.transcribe import Transcriber
    import viska
    import ctranslate2
    import numpy as np

    assert Path(viska.__file__).resolve().is_relative_to(Path(os.environ["PYTHONPATH"]).resolve())
    ctranslate2.set_random_seed(1234)
    start = time.perf_counter()
    kwargs = {"cpp_language": lang} if variant == "cpp" else {}
    model = Transcriber(str(Path(lang).resolve()), device="cpu", **kwargs)
    if variant == "cpp" and (model._cpp is None or model._faster is not None):
        raise RuntimeError("The requested GGML model did not load")
    emit(load_ms=round((time.perf_counter() - start) * 1000), threads=model.cpu_threads,
         model=Path(model.model_name).name, beam=model.beam_size)
    for line in sys.stdin:
        data = Path("clips", line.strip() + ".pcm").read_bytes()
        audio = np.frombuffer(data, dtype="<i2").astype("float32") / 32768
        started = time.perf_counter()
        text = model.transcribe(audio, lang)
        elapsed = (time.perf_counter() - started) * 1000
        emit(ms=round(elapsed, 2), text=text, sha256=hashlib.sha256(data).hexdigest())


def invoke(process, clip):
    print(clip, file=process.stdin, flush=True)
    return json.loads(process.stdout.readline())


def compare(args):
    variants = args.variants.split(",")
    engines = {}
    try:
        for name in variants:
            root = args.base if name == "base" else args.candidate
            env = dict(os.environ, HF_HUB_OFFLINE="1",
                       PYTHONPATH=str((Path(root) / "dictation-engine" / "src").resolve()))
            p = subprocess.Popen([sys.executable, __file__, "--worker", name, args.lang],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env)
            engines[name] = p
            emit(engine=name, lang=args.lang, **json.loads(p.stdout.readline()))
            # Do one real, unmeasured pass in each process after calibration.
            invoke(p, args.lang + "0")
        for r in range(args.rounds):
            for i, index in enumerate(args.clips.split(",")):
                clip = args.lang + ("" if index == "main" else index)
                order = variants[i % len(variants):] + variants[:i % len(variants)]
                if r % 2:
                    order.reverse()
                digest = None
                for pos, engine in enumerate(order):
                    row = invoke(engines[engine], clip)
                    if digest and digest != row["sha256"]:
                        raise RuntimeError("PCM changed")
                    digest = row["sha256"]
                    emit(lang=args.lang, clip=clip, engine=engine, order=pos, round=r, **row)
    finally:
        for p in engines.values():
            p.stdin.close()
            p.wait(timeout=45)


if __name__ == "__main__":
    if sys.argv[1] == "--worker":
        worker(sys.argv[3], sys.argv[2])
    else:
        parser = argparse.ArgumentParser()
        parser.add_argument("base")
        parser.add_argument("candidate")
        parser.add_argument("lang", choices=["sv", "en"])
        parser.add_argument("--rounds", type=int, default=2)
        parser.add_argument("--variants", default="base,fast,cpp")
        parser.add_argument("--clips", default="0,1,2,3,4")
        compare(parser.parse_args())
