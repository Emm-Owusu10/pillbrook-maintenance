import io
import uuid

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.access import CSRF_MESSAGE
from app.photo_processing import MAX_UPLOAD_BYTES, NOT_A_PHOTO
from app.photo_store import DiskPhotoStore
from tests.conftest import LOGIN_PASSWORD

STAFF = "ama@farm-mail.org"
OTHER = "yaw@farm-mail.org"
MANAGER = "kofi@farm-mail.org"
ADMIN = "admin@farm-mail.org"
GOOD = {
    "title": "Aerator stopped in pond 3",
    "description": "The aerator on the north side of pond 3 stopped at about six this morning.",
    "location": "Pond 3, north side",
    "priority": "high",
}
PHOTO_KEYS = {"photo_id", "slot", "width", "height", "size_bytes", "created_at"}
NO_REQUEST = {"detail": "There is no such request."}
NO_PHOTO = {"detail": "There is no such photo."}


def _jpeg(size=(64, 48), **options):
    buffer = io.BytesIO()
    Image.new("RGB", size, (200, 30, 30)).save(buffer, "JPEG", **options)
    return buffer.getvalue()


def _sign_in(client, email):
    return client.post("/api/auth/login", json={"email": email, "password": LOGIN_PASSWORD})


def _csrf(client):
    return client.get("/api/auth/me").json()["csrf_token"]


def _report(client, **overrides):
    response = client.post("/api/requests", json={**GOOD, **overrides}, headers={"X-CSRF-Token": _csrf(client)})
    assert response.status_code == 201
    return response.json()


def _upload(client, report, data, content_type="image/jpeg"):
    return client.post(
        f"/api/requests/{report['request_id']}/photos",
        content=data,
        headers={"X-CSRF-Token": _csrf(client), "Content-Type": content_type},
    )


def _delete(client, report_id, photo_id):
    return client.delete(f"/api/requests/{report_id}/photos/{photo_id}", headers={"X-CSRF-Token": _csrf(client)})


def _url(report_id, photo_id, thumbnail=False):
    return f"/api/requests/{report_id}/photos/{photo_id}" + ("/thumbnail" if thumbnail else "")


def _age_reports(owner_engine, minutes=16):
    with owner_engine.begin() as connection:
        connection.execute(text(f"UPDATE maintenance_requests SET created_at = now() - interval '{minutes} minutes'"))


def _count(owner_engine, table="photos"):
    with owner_engine.connect() as connection:
        return connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()


@pytest.fixture()
def world(make_db_app, add_user, tmp_path):
    """A member of staff, another, a Facility Manager and an Administrator, signed in, with photos saved in a folder."""
    ids = {email: add_user(email=email, role=role) for email, role in
           ((STAFF, "user"), (OTHER, "user"), (MANAGER, "manager"), (ADMIN, "admin"))}
    folder = tmp_path / "photos"
    app = make_db_app(photo_store="disk", photo_dir=str(folder))
    clients = {}
    for email in ids:
        clients[email] = TestClient(app)
        assert _sign_in(clients[email], email).status_code == 200
    return app, clients, ids, folder


def _files(folder):
    return sorted(path.name for path in folder.iterdir())


def test_a_photo_is_made_safe_stored_and_listed_on_the_report(world, owner_engine):
    _app, clients, ids, folder = world
    report = _report(clients[STAFF])
    response = _upload(clients[STAFF], report, _jpeg())
    assert response.status_code == 201
    photo = response.json()
    assert set(photo) == PHOTO_KEYS
    assert (photo["slot"], photo["width"], photo["height"]) == (1, 64, 48)
    assert len(_files(folder)) == 2  # the photo and its thumbnail
    assert all(name.endswith(".jpg") and photo["photo_id"].replace("-", "") in name for name in _files(folder))
    with owner_engine.connect() as connection:
        row = connection.execute(text("SELECT uploaded_by, slot FROM photos")).one()
    assert (row.uploaded_by, row.slot) == (ids[STAFF], 1)


def test_a_second_photo_takes_the_other_place_and_a_third_is_refused(world, owner_engine):
    _app, clients, _ids, folder = world
    report = _report(clients[STAFF])
    assert [_upload(clients[STAFF], report, _jpeg()).json()["slot"] for _ in range(2)] == [1, 2]
    third = _upload(clients[STAFF], report, _jpeg())
    assert (third.status_code, third.json()) == (409, {"detail": "This report already has two photos."})
    assert _count(owner_engine) == 2 and len(_files(folder)) == 4


def test_a_place_freed_by_removing_a_photo_can_be_used_again(world):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    first = _upload(clients[STAFF], report, _jpeg()).json()
    _upload(clients[STAFF], report, _jpeg())
    assert _delete(clients[STAFF], report["request_id"], first["photo_id"]).status_code == 204
    assert _upload(clients[STAFF], report, _jpeg()).json()["slot"] == 1


def test_the_database_itself_allows_only_two_places_and_one_photo_in_each(world, owner_engine):
    _app, clients, ids, _folder = world
    report = _report(clients[STAFF])
    insert = (
        "INSERT INTO photos (request_id, uploaded_by, slot, width, height, size_bytes) "
        "VALUES (:q, :u, :slot, :w, :h, :b)"
    )
    base = {"q": report["request_id"], "u": ids[STAFF], "w": 10, "h": 10, "b": 100}
    with owner_engine.begin() as connection:
        connection.execute(text(insert), {**base, "slot": 1})
    for bad in ({"slot": 1}, {"slot": 3}, {"slot": 2, "w": 0}, {"slot": 2, "b": 0}):
        with pytest.raises(IntegrityError):
            with owner_engine.begin() as connection:
                connection.execute(text(insert), {**base, **bad})


def test_only_the_person_who_sent_the_report_may_add_a_photo(world, owner_engine):
    _app, clients, _ids, folder = world
    report = _report(clients[STAFF])
    for email in (OTHER, MANAGER, ADMIN):
        refused = _upload(clients[email], report, _jpeg())
        assert (refused.status_code, refused.json()) == (404, NO_REQUEST), email
    missing = _upload(clients[STAFF], {"request_id": str(uuid.uuid4())}, _jpeg())
    assert (missing.status_code, missing.json()) == (404, NO_REQUEST)
    assert _count(owner_engine) == 0 and _files(folder) == []


def test_photos_cannot_be_added_or_removed_after_fifteen_minutes(world, owner_engine):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    photo = _upload(clients[STAFF], report, _jpeg()).json()
    _age_reports(owner_engine)
    window = {"detail": "Photos can be added or removed only in the 15 minutes after a report is sent."}
    late = _upload(clients[STAFF], report, _jpeg())
    assert (late.status_code, late.json()) == (403, window)
    late_delete = _delete(clients[STAFF], report["request_id"], photo["photo_id"])
    assert (late_delete.status_code, late_delete.json()) == (403, window)
    assert _count(owner_engine) == 1


def test_things_that_are_not_photos_are_refused_and_nothing_is_kept(world, owner_engine):
    _app, clients, _ids, folder = world
    report = _report(clients[STAFF])
    gif = io.BytesIO()
    Image.new("P", (20, 20)).save(gif, "GIF")
    for junk in (b"plain text pretending to be a photo", gif.getvalue(), _jpeg((400, 300))[:150]):
        response = _upload(clients[STAFF], report, junk)  # the claimed type is image/jpeg every time
        assert response.status_code == 422
        assert response.json() == {"detail": [{"field": "photo", "message": NOT_A_PHOTO}]}
    empty = _upload(clients[STAFF], report, b"")
    assert empty.status_code == 422
    assert _count(owner_engine) == 0 and _files(folder) == []


def test_a_photo_over_ten_megabytes_is_refused(world, owner_engine):
    _app, clients, _ids, folder = world
    report = _report(clients[STAFF])
    response = _upload(clients[STAFF], report, b"\x00" * (MAX_UPLOAD_BYTES + 1))
    assert (response.status_code, response.json()) == (413, {"detail": "The photo is larger than 10 MB."})
    assert _count(owner_engine) == 0 and _files(folder) == []


def test_a_picture_that_is_tiny_to_send_but_enormous_when_opened_up_is_refused(world):
    _app, clients, _ids, folder = world
    report = _report(clients[STAFF])
    bomb = io.BytesIO()
    Image.new("L", (8000, 8000), 255).save(bomb, "PNG")
    response = _upload(clients[STAFF], report, bomb.getvalue(), content_type="image/png")
    assert response.status_code == 422
    assert response.json()["detail"][0]["message"] == "The picture is too large. Please use a smaller photo."
    assert _files(folder) == []


def test_what_is_stored_has_no_gps_location_or_hidden_text(world):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    exif = Image.Exif()
    exif[0x010F] = "SecretPhoneMaker"
    exif.get_ifd(0x8825)[2] = (5.0, 30.0, 12.0)
    data = _jpeg(exif=exif, comment=b"<script>alert(1)</script>")
    photo = _upload(clients[STAFF], report, data).json()
    for thumbnail in (False, True):
        served = clients[STAFF].get(_url(report["request_id"], photo["photo_id"], thumbnail)).content
        assert b"SecretPhoneMaker" not in served and b"<script>" not in served
        assert len(Image.open(io.BytesIO(served)).getexif()) == 0


def test_the_reporter_the_facility_manager_and_the_administrator_can_see_a_photo_and_its_thumbnail(world):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    photo = _upload(clients[STAFF], report, _jpeg((900, 600))).json()
    for email in (STAFF, MANAGER, ADMIN):
        for thumbnail in (False, True):
            response = clients[email].get(_url(report["request_id"], photo["photo_id"], thumbnail))
            assert response.status_code == 200, (email, thumbnail)
            assert response.headers["content-type"] == "image/jpeg"
            assert response.headers["x-content-type-options"] == "nosniff"
            assert response.headers["cache-control"].startswith("private")
            assert f"request-{report['request_number']}-photo-1" in response.headers["content-disposition"]
            size = Image.open(io.BytesIO(response.content)).size
            assert size == ((320, 213) if thumbnail else (900, 600))


def test_someone_elses_photo_looks_exactly_like_one_that_does_not_exist(world):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    other_report = _report(clients[STAFF], title="A different fault")
    photo = _upload(clients[STAFF], report, _jpeg()).json()
    theirs = clients[OTHER].get(_url(report["request_id"], photo["photo_id"]))
    missing = clients[OTHER].get(_url(report["request_id"], uuid.uuid4()))
    wrong_report = clients[STAFF].get(_url(other_report["request_id"], photo["photo_id"]))
    for response in (theirs, missing, wrong_report):
        assert (response.status_code, response.json()) == (404, NO_PHOTO)
    assert clients[OTHER].get(_url(report["request_id"], photo["photo_id"], True)).status_code == 404


def test_a_signed_out_visitor_and_a_missing_handshake_are_refused(world):
    app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    photo = _upload(clients[STAFF], report, _jpeg()).json()
    address = f"/api/requests/{report['request_id']}/photos"
    anonymous = TestClient(app)
    assert anonymous.post(address, content=_jpeg()).status_code == 401
    assert anonymous.get(f"{address}/{photo['photo_id']}").status_code == 401
    assert anonymous.delete(f"{address}/{photo['photo_id']}").status_code == 401
    for response in (clients[STAFF].post(address, content=_jpeg()), clients[STAFF].delete(f"{address}/{photo['photo_id']}")):
        assert (response.status_code, response.json()) == (403, {"detail": CSRF_MESSAGE})


def test_the_reporter_can_remove_a_photo_and_its_files_go(world, owner_engine):
    _app, clients, _ids, folder = world
    report = _report(clients[STAFF])
    photo = _upload(clients[STAFF], report, _jpeg()).json()
    assert _delete(clients[STAFF], report["request_id"], photo["photo_id"]).status_code == 204
    assert _count(owner_engine) == 0 and _files(folder) == []
    assert clients[STAFF].get(_url(report["request_id"], photo["photo_id"])).status_code == 404


def test_nobody_else_may_remove_a_photo(world, owner_engine):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    photo = _upload(clients[STAFF], report, _jpeg()).json()
    for email in (OTHER, MANAGER, ADMIN):
        response = _delete(clients[email], report["request_id"], photo["photo_id"])
        assert (response.status_code, response.json()) == (404, NO_REQUEST), email
    unknown = _delete(clients[STAFF], report["request_id"], uuid.uuid4())
    assert (unknown.status_code, unknown.json()) == (404, NO_PHOTO)
    assert _count(owner_engine) == 1


def test_adding_and_removing_are_recorded_without_the_picture(world, owner_engine):
    _app, clients, ids, _folder = world
    report = _report(clients[STAFF])
    photo = _upload(clients[STAFF], report, _jpeg(comment=b"SecretComment")).json()
    _delete(clients[STAFF], report["request_id"], photo["photo_id"])
    with owner_engine.connect() as connection:
        rows = connection.execute(
            text("SELECT event_type, actor_id, target, detail FROM audit_log WHERE event_type LIKE 'photo_%' ORDER BY created_at")
        ).all()
        everything = " ".join(str(v) for row in connection.execute(text("SELECT * FROM audit_log")).all() for v in row)
    number = report["request_number"]
    assert [tuple(row) for row in rows] == [
        ("photo_added", ids[STAFF], f"Request {number}", "photo 1"),
        ("photo_removed", ids[STAFF], f"Request {number}", "photo 1"),
    ]
    assert "SecretComment" not in everything and photo["photo_id"] not in everything


def test_the_report_lists_its_photos_in_order_with_no_file_names(world):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    first = _upload(clients[STAFF], report, _jpeg((64, 48))).json()
    second = _upload(clients[STAFF], report, _jpeg((30, 20))).json()
    for email in (STAFF, MANAGER):
        shown = clients[email].get(f"/api/requests/{report['request_id']}").json()
        assert [p["photo_id"] for p in shown["photos"]] == [first["photo_id"], second["photo_id"]]
        assert all(set(p) == PHOTO_KEYS for p in shown["photos"])
        assert ".jpg" not in str(shown)


def test_photos_are_not_available_while_the_store_is_switched_off(make_db_app, add_user):
    add_user(email=STAFF, role="user")
    app = make_db_app()  # no photo store configured
    client = TestClient(app)
    _sign_in(client, STAFF)
    report = _report(client)
    response = _upload(client, report, _jpeg())
    assert (response.status_code, response.json()) == (503, {"detail": "Photos are not available right now."})


def test_a_person_may_add_thirty_photos_an_hour_and_no_more(world):
    _app, clients, _ids, _folder = world
    report = _report(clients[STAFF])
    for _ in range(30):
        photo = _upload(clients[STAFF], report, _jpeg((16, 16)))
        assert photo.status_code == 201
        assert _delete(clients[STAFF], report["request_id"], photo.json()["photo_id"]).status_code == 204
    refused = _upload(clients[STAFF], report, _jpeg())
    assert refused.status_code == 429
    assert int(refused.headers["retry-after"]) > 0
    assert _upload(clients[OTHER], _report(clients[OTHER], title="Another fault"), _jpeg()).status_code == 201


def test_a_failed_save_leaves_no_record_and_no_files(world, owner_engine, monkeypatch):
    _app, clients, _ids, folder = world
    report = _report(clients[STAFF])
    original = DiskPhotoStore.save
    calls = {"count": 0}

    def flaky(self, key, data):
        calls["count"] += 1
        if calls["count"] == 2:  # the thumbnail cannot be written
            raise OSError("the disk is full")
        return original(self, key, data)

    monkeypatch.setattr(DiskPhotoStore, "save", flaky)
    response = _upload(clients[STAFF], report, _jpeg())
    assert (response.status_code, response.json()) == (503, {"detail": "The photo could not be saved. Please try again."})
    assert _count(owner_engine) == 0 and _files(folder) == []