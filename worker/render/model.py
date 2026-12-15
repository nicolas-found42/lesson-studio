"""Provision the duration-enabled Kokoro graph and voice bundle once per host."""
from __future__ import annotations

import hashlib
import os
import shutil
import tempfile
from pathlib import Path
from urllib.request import urlopen

RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
MODEL = "kokoro-v1.0.int8.onnx"
VOICES = "voices-v1.0.bin"
DIGESTS = {
    MODEL: "ae315a79b623f244700e4afb9246c46a26066782e049ba174bf3ba433970ee9c",
    VOICES: "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}


def directory() -> Path:
    return Path(os.environ.get("KOKORO_MODEL_DIR") or Path.home() / ".lesson-studio/models/kokoro-v1.1")


def verify(path: Path, digest: str) -> None:
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise RuntimeError(f"Invalid model checksum for {path}. Remove the file and rerun python -m render.model.")


def prepare() -> Path:
    root = directory()
    root.mkdir(parents=True, exist_ok=True)
    for name, digest in DIGESTS.items():
        path = root / name
        if path.exists():
            verify(path, digest)
            continue
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            download = Path(tmp) / name
            with urlopen(f"{RELEASE}/{name}", timeout=90) as response, download.open("wb") as out:
                shutil.copyfileobj(response, out)
            verify(download, digest)
            download.replace(path)
    return root


if __name__ == "__main__":
    print(f"Kokoro model and voices verified in {prepare()}")
