import io
import struct

import pytest
from PIL import Image
from PIL.PngImagePlugin import PngInfo

from app.photo_processing import (
    MAX_PIXELS,
    MAX_UPLOAD_BYTES,
    NOT_A_PHOTO,
    PhotoRejected,
    process_photo,
)


def _encode(image, fmt, **options):
    buffer = io.BytesIO()
    image.save(buffer, fmt, **options)
    return buffer.getvalue()


def _jpeg(size=(64, 48), colour=(200, 30, 30), **options):
    return _encode(Image.new("RGB", size, colour), "JPEG", **options)


def _reopen(data):
    return Image.open(io.BytesIO(data))


def test_a_jpeg_comes_out_as_a_jpeg_with_a_thumbnail():
    result = process_photo(_jpeg())
    full, thumb = _reopen(result.full), _reopen(result.thumbnail)
    assert (full.format, thumb.format) == ("JPEG", "JPEG")
    assert (result.width, result.height) == (64, 48)
    assert full.size == (64, 48)


def test_png_and_webp_are_accepted_and_become_jpeg():
    for fmt in ("PNG", "WEBP"):
        result = process_photo(_encode(Image.new("RGB", (80, 60), (10, 120, 200)), fmt))
        assert _reopen(result.full).format == "JPEG", fmt


def test_a_small_picture_is_never_enlarged_and_a_large_one_is_shrunk_in_proportion():
    assert process_photo(_jpeg((100, 50))).width == 100
    big = process_photo(_jpeg((5000, 3000)))
    assert (big.width, big.height) == (2560, 1536)
    assert max(_reopen(big.thumbnail).size) == 320


def test_the_cameras_hidden_data_including_gps_is_removed():
    source = Image.new("RGB", (64, 48), (1, 2, 3))
    exif = Image.Exif()
    exif[0x010F] = "SecretPhoneMaker"
    exif[0x0112] = 1
    exif.get_ifd(0x8825)[2] = (5.0, 30.0, 12.0)  # GPS latitude
    data = _encode(source, "JPEG", exif=exif, comment=b"<script>alert(1)</script>")
    assert b"SecretPhoneMaker" in data and b"<script>" in data  # the test picture really carries them
    result = process_photo(data)
    for stored in (result.full, result.thumbnail):
        assert b"SecretPhoneMaker" not in stored and b"<script>" not in stored and b"Exif" not in stored
        image = _reopen(stored)
        assert len(image.getexif()) == 0
        assert "exif" not in image.info and "icc_profile" not in image.info and "comment" not in image.info


def test_something_hidden_after_the_end_of_the_picture_is_not_kept():
    data = _jpeg() + b"<?php system($_GET['x']); ?>"
    result = process_photo(data)
    assert b"<?php" not in result.full and b"<?php" not in result.thumbnail


def test_the_picture_is_turned_the_way_the_camera_was_held():
    exif = Image.Exif()
    exif[0x0112] = 6  # the camera was turned on its side
    result = process_photo(_encode(Image.new("RGB", (40, 20), (9, 9, 9)), "JPEG", exif=exif))
    assert (result.width, result.height) == (20, 40)


def test_a_see_through_picture_is_laid_on_white():
    rgba = Image.new("RGBA", (30, 30), (255, 0, 0, 0))  # completely transparent
    result = process_photo(_encode(rgba, "PNG"))
    pixel = _reopen(result.full).convert("RGB").getpixel((5, 5))
    assert min(pixel) >= 245


def test_an_empty_upload_and_one_over_ten_megabytes_are_refused_without_being_read():
    with pytest.raises(PhotoRejected, match="empty"):
        process_photo(b"")
    with pytest.raises(PhotoRejected, match="larger than 10 MB"):
        process_photo(b"\x00" * (MAX_UPLOAD_BYTES + 1))


def test_text_and_other_non_pictures_are_refused():
    for junk in (b"just some text pretending to be a photo", b"%PDF-1.7 not a picture", b"\x00" * 500):
        with pytest.raises(PhotoRejected) as caught:
            process_photo(junk)
        assert str(caught.value) == NOT_A_PHOTO


def test_picture_types_that_are_not_allowed_are_refused_even_though_pillow_can_read_them():
    for fmt in ("GIF", "BMP", "TIFF"):
        with pytest.raises(PhotoRejected) as caught:
            process_photo(_encode(Image.new("RGB", (20, 20), (5, 5, 5)), fmt))
        assert str(caught.value) == NOT_A_PHOTO, fmt


def test_a_picture_that_claims_to_be_one_type_but_is_another_is_judged_by_what_it_is():
    gif = _encode(Image.new("P", (20, 20)), "GIF")
    with pytest.raises(PhotoRejected):
        process_photo(gif)  # whatever name or type it was sent with


def test_a_cut_off_or_damaged_jpeg_is_refused():
    data = _jpeg((400, 300))
    for broken in (data[: len(data) // 2], data[:100]):
        with pytest.raises(PhotoRejected) as caught:
            process_photo(broken)
        assert str(caught.value) == NOT_A_PHOTO


def test_a_huge_picture_that_is_tiny_to_send_is_refused_before_it_is_opened_up():
    assert MAX_PIXELS == 50_000_000
    bomb = _encode(Image.new("L", (8000, 8000), 255), "PNG")  # 64 megapixels, a few hundred kilobytes
    assert len(bomb) < MAX_UPLOAD_BYTES
    with pytest.raises(PhotoRejected, match="too large"):
        process_photo(bomb)


def test_an_animated_picture_is_refused():
    frames = [Image.new("RGB", (30, 30), (n * 40, 0, 0)) for n in range(3)]
    animated = _encode(frames[0], "WEBP", save_all=True, append_images=frames[1:], duration=100)
    with pytest.raises(PhotoRejected, match="Animated"):
        process_photo(animated)


def test_a_photo_with_a_bad_header_size_cannot_crash_the_server():
    # A PNG whose header claims a gigantic size but carries almost no data.
    header = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">IIBBBBB", 60000, 60000, 8, 0, 0, 0, 0)
    with pytest.raises(PhotoRejected):
        process_photo(header + b"\x00" * 40)


def test_text_notes_and_xmp_hidden_in_png_and_webp_files_are_not_kept():
    marker = b"SecretAuthorName"
    png_info = PngInfo()
    png_info.add_text("Author", marker.decode())
    png = _encode(Image.new("RGB", (40, 40), (7, 7, 7)), "PNG", pnginfo=png_info)
    webp = _encode(Image.new("RGB", (40, 40), (7, 7, 7)), "WEBP", xmp=b"<x:xmpmeta>" + marker + b"</x:xmpmeta>")
    for source in (png, webp):
        assert marker in source  # the test picture really carries it
        result = process_photo(source)
        assert marker not in result.full and marker not in result.thumbnail


def test_the_stored_photo_carries_no_comment_segment_at_all():
    result = process_photo(_jpeg(comment=b"a hidden note"))
    for stored in (result.full, result.thumbnail):
        assert b"a hidden note" not in stored
        assert "comment" not in _reopen(stored).info