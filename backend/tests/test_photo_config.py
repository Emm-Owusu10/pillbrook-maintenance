import pytest

from app.config import ConfigError, load_settings

APP_URL = "postgresql+psycopg://pillbrook_app:app-secret-pw@localhost:5432/pillbrook"
GOOD = {"ENVIRONMENT": "development", "SECRET_KEY": "k" * 40, "DATABASE_URL": APP_URL}


def test_photos_are_off_unless_they_are_switched_on():
    settings = load_settings(GOOD)
    assert settings.photo_store == "off"
    assert settings.photo_dir == "uploads"


def test_development_may_keep_photos_in_a_folder():
    settings = load_settings({**GOOD, "PHOTO_STORE": "disk", "PHOTO_DIR": "my-photos"})
    assert (settings.photo_store, settings.photo_dir) == ("disk", "my-photos")


def test_the_value_is_not_case_sensitive_and_a_blank_folder_means_the_default():
    settings = load_settings({**GOOD, "PHOTO_STORE": " DISK ", "PHOTO_DIR": "  "})
    assert (settings.photo_store, settings.photo_dir) == ("disk", "uploads")


def test_an_unknown_photo_store_is_refused():
    with pytest.raises(ConfigError, match="PHOTO_STORE must be"):
        load_settings({**GOOD, "PHOTO_STORE": "cloud"})


def test_production_refuses_the_folder_store_but_accepts_photos_being_off():
    with pytest.raises(ConfigError, match="development only"):
        load_settings({**GOOD, "ENVIRONMENT": "production", "PHOTO_STORE": "disk"})
    assert load_settings({**GOOD, "ENVIRONMENT": "production", "PHOTO_STORE": "off"}).photo_store == "off"