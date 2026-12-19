import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.photo_store import DiskPhotoStore, make_photo_store, photo_keys
from app.upload_limit import UploadLimiter


def test_file_names_come_from_the_photos_own_random_identifier():
    photo_id = uuid.uuid4()
    keys = photo_keys(photo_id)
    assert keys.full == f"{photo_id.hex}.jpg"
    assert keys.thumbnail == f"{photo_id.hex}-thumb.jpg"


def test_a_photo_is_saved_read_back_and_deleted(tmp_path):
    store = DiskPhotoStore(tmp_path / "photos")
    key = photo_keys(uuid.uuid4()).full
    store.save(key, b"the picture")
    assert store.read(key) == b"the picture"
    store.delete(key)
    with pytest.raises(FileNotFoundError):
        store.read(key)
    store.delete(key)  # deleting it again is not an error


def test_saving_again_replaces_the_file_and_leaves_no_temporary_files(tmp_path):
    store = DiskPhotoStore(tmp_path)
    key = photo_keys(uuid.uuid4()).full
    store.save(key, b"first")
    store.save(key, b"second")
    assert store.read(key) == b"second"
    assert [path.name for path in tmp_path.iterdir()] == [key]


def test_a_failed_write_leaves_nothing_behind(tmp_path):
    store = DiskPhotoStore(tmp_path)

    class Broken:
        def __len__(self):
            return 1

    with pytest.raises(Exception):
        store.save(photo_keys(uuid.uuid4()).full, Broken())  # not bytes: the write fails
    assert list(tmp_path.iterdir()) == []


def test_only_names_the_server_made_are_accepted_so_nothing_can_escape_the_folder(tmp_path):
    store = DiskPhotoStore(tmp_path)
    for bad in ("../secret.jpg", "..\\secret.jpg", "/etc/passwd", "a.jpg", "UPPERCASE" * 4 + ".jpg",
                f"{uuid.uuid4().hex}.png", f"{uuid.uuid4().hex}.jpg/../x", ""):
        for action in (lambda k: store.save(k, b"x"), store.read, store.delete):
            with pytest.raises(ValueError):
                action(bad)


def test_the_store_follows_the_setting(tmp_path):
    class Settings:
        photo_store = "off"
        photo_dir = str(tmp_path)

    assert make_photo_store(Settings) is None
    Settings.photo_store = "disk"
    assert isinstance(make_photo_store(Settings), DiskPhotoStore)


def test_a_relative_photo_folder_is_inside_the_backend_folder(tmp_path):
    class Settings:
        photo_store = "disk"
        photo_dir = "uploads-for-this-test"

    store = make_photo_store(Settings)
    try:
        assert store.root.name == "uploads-for-this-test"
        assert store.root.parent.name == "backend" or (store.root.parent / "app").is_dir()
    finally:
        store.root.rmdir()


def test_a_person_may_upload_thirty_photos_an_hour_and_no_more():
    limiter = UploadLimiter()
    me, someone_else = uuid.uuid4(), uuid.uuid4()
    now = datetime(2026, 12, 18, 9, 0, tzinfo=timezone.utc)
    for n in range(30):
        assert limiter.check(me, now + timedelta(seconds=n)) is None
    wait = limiter.check(me, now + timedelta(seconds=31))
    assert wait is not None and timedelta(minutes=58) < wait <= timedelta(hours=1)
    assert limiter.check(someone_else, now) is None
    assert limiter.check(me, now + timedelta(minutes=61)) is None  # an hour later it is fine