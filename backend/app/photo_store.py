"""Where photo files are kept. Development keeps them in a private folder on disk; the real service (Step 6)
will use object storage behind the same three functions."""
import os
import re
import tempfile
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

BACKEND_DIR = Path(__file__).resolve().parent.parent
_KEY = re.compile(r"^[0-9a-f]{32}(-thumb)?\.jpg$")  # only names the server made itself


@dataclass(frozen=True)
class PhotoKeys:
    full: str
    thumbnail: str


def photo_keys(photo_id: uuid.UUID) -> PhotoKeys:
    """The file names of a photo. They come from the photo's random identifier, never from the upload."""
    return PhotoKeys(full=f"{photo_id.hex}.jpg", thumbnail=f"{photo_id.hex}-thumb.jpg")


class PhotoStore(Protocol):
    def save(self, key: str, data: bytes) -> None: ...

    def read(self, key: str) -> bytes: ...

    def delete(self, key: str) -> None: ...


class DiskPhotoStore:
    def __init__(self, root: Path):
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        if not _KEY.fullmatch(key):
            raise ValueError("That is not a photo file name")
        return self.root / key

    def save(self, key: str, data: bytes) -> None:
        path = self._path(key)
        # Written to a temporary file first and then renamed, so a half-written photo is never left behind.
        handle, temporary = tempfile.mkstemp(dir=self.root, suffix=".part")
        try:
            with os.fdopen(handle, "wb") as file:
                file.write(data)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temporary, path)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise

    def read(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)


def make_photo_store(settings) -> PhotoStore | None:
    """The store for the configured mode, or None when photos are switched off."""
    if settings.photo_store != "disk":
        return None
    folder = Path(settings.photo_dir)
    if not folder.is_absolute():
        folder = BACKEND_DIR / folder  # relative to the backend folder, wherever the server was started from
    return DiskPhotoStore(folder)