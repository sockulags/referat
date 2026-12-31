"""Public FLEURS test split (Google, CC BY 4.0), converted to 16 kHz PCM."""

import hashlib, io, sys, tarfile, urllib.request
from pathlib import Path
import av, numpy as np
from huggingface_hub import hf_hub_download

lang = sys.argv[1]
locale = {"sv": "sv_se", "en": "en_us"}[lang]
names = {
    "sv": {
        "10008573238567024266.wav": [
            "sv0",
            "882eb15e648195b5d6d0a99dfa2a6f353c7a69617e41bbc7a3e25cf4aa837c78",
        ],
        "10011314709555999730.wav": [
            "sv1",
            "eb9920823e4effc675d049c3555aa3fbb3e3983ce9e08461fe0ff1e71a75720d",
        ],
        "10012040858672700718.wav": [
            "sv2",
            "76c6ae19aa065639c7237a9f3cb12d5ee287d991aaf8eec42e71e1cf5240984e",
        ],
        "10012576233690113081.wav": [
            "sv3",
            "ca42b2a40d4c261648d7c96f8f6b6355ac4e842581a7278c333be6ecc87db5b3",
        ],
        "10019388412032862048.wav": [
            "sv4",
            "75a3282610adc192c9245f771be93bcd7e88361460171079337725cc91fc4a4a",
        ],
    },
    "en": {
        "1003119935936341070.wav": [
            "en0",
            "73e145cf34eae5474275a9812342c2e52591c1cfa2f2ced9c4dc2b86a36ec133",
        ],
        "10052240106321793346.wav": [
            "en1",
            "1dfd2eff9b65e183cc9cc329cce14810deb9eb1512a21637d9a63b5e0a149d4b",
        ],
        "10167324587744183095.wav": [
            "en2",
            "e77ab4ed1b89914bc97251ecbfc20b4b6b70de72be1177c0794d98dc43422055",
        ],
        "10197164397713068203.wav": [
            "en3",
            "13c409b7841ce4661227ee56753242830f34460fbdc4c63f2c69b4c98aa50c5b",
        ],
        "10233995782544396174.wav": [
            "en4",
            "2eaebfd1c27bee710826bef32d4a019060d58df4e1ccfd69e248614bdb5111aa",
        ],
    },
}[lang]
Path("clips").mkdir(exist_ok=True)
url = (
    "https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/"
    + locale
    + "/audio/test.tar.gz"
)
with (
    urllib.request.urlopen(url, timeout=90) as res,
    tarfile.open(fileobj=res, mode="r|gz") as archive,
):
    for m in archive:
        name = Path(m.name).name
        if name not in names or not m.isfile() or m.size > 2500000:
            continue
        key, expected = names.pop(name)
        with av.open(io.BytesIO(archive.extractfile(m).read())) as container:
            conv = av.AudioResampler(format="flt", layout="mono", rate=16000)
            raw = np.concatenate(
                [
                    f.to_ndarray().flatten()
                    for frame in container.decode(audio=0)
                    for f in conv.resample(frame)
                ]
            )
        pcm = (np.clip(raw, -1, 1) * 32767).round().astype("<i2").tobytes()
        digest = hashlib.sha256(pcm).hexdigest()
        print(key, digest, flush=True)
        if digest != expected:
            raise ValueError(f"{name}: expected {expected}")
        Path("clips", key + ".pcm").write_bytes(pcm)
        if not names:
            break
if names:
    raise ValueError(f"Missing files: {names}")

repo, revision, expected = {
    "sv": (
        "KBLab/kb-whisper-small",
        "3564d61a42fc210ceaa55a22a96dd64478959c78",
        "58bf16e6878108f898c4db7983d0f4ec01c4891500f7a2b3a2c9ce98b3c0029d",
    ),
    "en": (
        "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
        "0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf",
        "e76620f83d5f5b69efd3d87e3dc180c1bd21df9fbebacfd4335e5e1efcc018da",
    ),
}[lang]
for filename in [
    "config.json",
    "preprocessor_config.json",
    "tokenizer.json",
    "vocabulary.json",
    "model.bin",
]:
    path = hf_hub_download(repo, filename, revision=revision, local_dir=lang)
    if filename == "model.bin":
        with open(path, "rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                raise ValueError("model digest mismatch")

# Use the actual model downloader and its normal SHA-256 checks before
# switching all three engines to offline mode.
from viska.ggml import model_path

print(model_path(lang), flush=True)
