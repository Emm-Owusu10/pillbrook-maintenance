"""Turning an uploaded picture into a safe stored photo (requirement FR13, security rules for uploads).

Nothing the person's phone or browser says about the file is believed. The file is opened to see what it really
is, only JPEG, PNG and WebP are allowed, and the picture is then drawn again from its pixels into a new JPEG. That
removes the camera's hidden data (including the GPS location) and anything tucked inside the file.
Pure code with no database, so it is easy to test.
"""
import io
import threading
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB, as approved
MAX_PIXELS = 50_000_000              # the largest phone cameras make 48 to 50 megapixels
MAX_SIDE = 2560                      # the stored photo is no larger than this on its longest side
THUMBNAIL_SIDE = 320
JPEG_QUALITY = 85
THUMBNAIL_QUALITY = 80
ALLOWED_FORMATS = ("JPEG", "PNG", "WEBP")  # the only decoders that are ever used

NOT_A_PHOTO = "That file is not a photo we can use. Please choose a JPEG, PNG or WebP picture."

# Decoding a large picture needs a lot of memory, so at most two are decoded at the same time.
_decoding = threading.BoundedSemaphore(2)


class PhotoRejected(Exception):
    """The picture cannot be used. The message is safe to show to the person."""


@dataclass(frozen=True)
class ProcessedPhoto:
    full: bytes
    thumbnail: bytes
    width: int
    height: int


def _to_rgb(image: Image.Image) -> Image.Image:
    """JPEG has no transparency, so a see-through picture is laid on white."""
    has_alpha = image.mode in ("RGBA", "LA", "PA") or (image.mode == "P" and "transparency" in image.info)
    if has_alpha:
        rgba = image.convert("RGBA")
        flat = Image.new("RGB", rgba.size, (255, 255, 255))
        flat.paste(rgba, mask=rgba.getchannel("A"))
        return flat
    return image.convert("RGB")


def _jpeg(image: Image.Image, quality: int) -> bytes:
    buffer = io.BytesIO()
    # No exif or colour profile is passed on, and the comment is set empty on purpose: left alone, Pillow copies
    # the comment of the original picture into the new file.
    image.save(buffer, "JPEG", quality=quality, optimize=True, comment=b"")
    return buffer.getvalue()


def process_photo(data: bytes) -> ProcessedPhoto:
    if not data:
        raise PhotoRejected("The photo is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise PhotoRejected("The photo is larger than 10 MB.")
    try:
        with _decoding:
            with Image.open(io.BytesIO(data), formats=ALLOWED_FORMATS) as image:
                width, height = image.size  # read from the header, before any picture data is decoded
                if width < 1 or height < 1 or width * height > MAX_PIXELS:
                    raise PhotoRejected("The picture is too large. Please use a smaller photo.")
                if getattr(image, "n_frames", 1) > 1:
                    raise PhotoRejected("Animated pictures cannot be used. Please choose a still photo.")
                if image.format == "JPEG":
                    image.draft("RGB", (MAX_SIDE * 2, MAX_SIDE * 2))  # decode at a smaller size to save memory
                image.load()  # a damaged or cut-off file stops here
                upright = ImageOps.exif_transpose(image)  # turn it the way the camera was held
                rgb = _to_rgb(upright)
                rgb.info = {}  # forget everything the original said about itself: comments, text, XMP, profiles
    except PhotoRejected:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, EOFError, Image.DecompressionBombError):
        raise PhotoRejected(NOT_A_PHOTO) from None

    rgb.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)  # only ever makes it smaller
    full = _jpeg(rgb, JPEG_QUALITY)
    small = rgb.copy()
    small.thumbnail((THUMBNAIL_SIDE, THUMBNAIL_SIDE), Image.Resampling.LANCZOS)
    return ProcessedPhoto(full=full, thumbnail=_jpeg(small, THUMBNAIL_QUALITY), width=rgb.width, height=rgb.height)