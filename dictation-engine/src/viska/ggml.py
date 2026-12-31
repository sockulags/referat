"""Pinned whisper.cpp weights. Squad and Referat can populate the same cache."""
import hashlib
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from urllib.request import urlopen


@dataclass(frozen=True)
class ModelFile:
    name: str
    url: str
    size: int
    sha256: str

    def valid(self, path: Path) -> bool:
        try:
            if path.stat().st_size != self.size:
                return False
            with path.open("rb") as stream:
                return hashlib.file_digest(stream, "sha256").hexdigest() == self.sha256
        except FileNotFoundError:
            return False

    def resolve(self, folder: Path) -> Path:
        target = folder / self.name
        if self.valid(target):
            return target
        if os.environ.get("HF_HUB_OFFLINE", "").lower() in {"1", "yes", "true", "on"}:
            raise OSError(f"Saknar verifierad modell i offlineläge: {self.name}")
        folder.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=folder, delete=False) as f:
            temp = Path(f.name)
        try:
            with urlopen(self.url, timeout=90) as response, temp.open("wb") as stream:
                while data := response.read(1024 * 1024):
                    if stream.tell() + len(data) > self.size:
                        raise ValueError(f"För stor modellfil: {self.name}")
                    stream.write(data)
            if not self.valid(temp):
                raise ValueError(f"Felaktig kontrollsumma för {self.name}")
            try:
                os.replace(temp, target)
            except OSError:
                # The other application may have won the race on Windows.
                if not self.valid(target):
                    raise
            return target
        finally:
            temp.unlink(missing_ok=True)


MODELS = {
    "sv": ModelFile(
        "kb-whisper-small-q4_k.bin",
        "https://github.com/sockulags/agent-os-harness/releases/download/"
        "kb-whisper-small-q4k-1/kb-whisper-small-q4_k.bin",
        145458032,
        "4524a75fcade468d863b0e78d79d9c79c5054369f0a73af3d8a9ad16c891f0b9",
    ),
    "en": ModelFile(
        "ggml-large-v3-turbo-q5_0.bin",
        "https://huggingface.co/ggerganov/whisper.cpp/resolve/"
        "5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin",
        574041195,
        "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
    ),
}


def model_path(lang: str) -> Path:
    local = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".cache")
    if lang == "sv":
        # Tauri app_cache_dir() in dev.sockulags.harness on Windows.
        folder = local / "dev.sockulags.harness" / "tinyasr"
    else:
        folder = Path(os.environ.get("HF_HOME") or local / "referat" / "models") / "ggml"
    return MODELS[lang].resolve(folder)
