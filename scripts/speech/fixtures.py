"""Public FLEURS test split (Google, CC BY 4.0), converted to 16 kHz PCM."""

import hashlib
import io
import json
import sys
import tarfile
import urllib.request
from pathlib import Path
import av
import numpy as np
from huggingface_hub import hf_hub_download
from viska.ggml import model_path

lang = sys.argv[1]
locale = {"sv": "sv_se", "en": "en_us"}[lang]
names = {
    x["filename"]: (x["clip"], x["sha256"])
    for x in json.loads(Path(__file__).with_name("fleurs.json").read_text(encoding="utf-8"))
    if x["clip"].startswith(lang)
}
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
print(model_path(lang), flush=True)
