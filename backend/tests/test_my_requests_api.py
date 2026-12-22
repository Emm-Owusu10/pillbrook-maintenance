import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text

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
ROW_KEYS = {
    "request_id", "request_number", "title", "priority", "status", "created_at", "updated_at",
    "photo_count", "first_photo_id", "edited",
}


def _sign_in(client, email):
    return client.post("/api/auth/login", json={"email": email, "password": LOGIN_PASSWORD})


def _csrf(client):
    return client.get("/api/auth/me").json()["csrf_token"]


def _submit(client, **overrides):
    response = client.post("/api/requests", json={**GOOD, **overrides}, headers={"X-CSRF-Token": _csrf(client)})
    assert response.status_code == 201
    return response.json()


def _jpeg():
    buffer = io.BytesIO()
    Image.new("RGB", (32, 24), (10, 100, 10)).save(buffer, "JPEG")
    return buffer.getvalue()


@pytest.fixture()
def people(make_db_app, add_user, tmp_path):
    ids = {email: add_user(email=email, role=role) for email, role in
           ((STAFF, "user"), (OTHER, "user"), (MANAGER, "manager"), (ADMIN, "admin"))}
    app = make_db_app(photo_store="disk", photo_dir=str(tmp_path / "photos"))
    clients = {}
    for email in ids:
        clients[email] = TestClient(app)
        assert _sign_in(clients[email], email).status_code == 200
    return app, clients, ids


def test_a_person_sees_only_their_own_reports_newest_first(people):
    _app, clients, _ids = people
    first = _submit(clients[STAFF], title="First fault of Ama")
    second = _submit(clients[STAFF], title="Second fault of Ama")
    _submit(clients[OTHER], title="A fault of Yaw")
    shown = clients[STAFF].get("/api/requests/mine").json()
    assert [row["request_number"] for row in shown["requests"]] == [second["request_number"], first["request_number"]]
    assert [row["title"] for row in shown["requests"]] == ["Second fault of Ama", "First fault of Ama"]
    assert shown["total"] == 2


def test_each_row_shows_status_priority_photos_and_whether_it_was_changed(people):
    _app, clients, _ids = people
    plain = _submit(clients[STAFF], title="A plain report")
    changed = _submit(clients[STAFF], title="A changed report", priority="low")
    headers = {"X-CSRF-Token": _csrf(clients[STAFF]), "Content-Type": "image/jpeg"}
    photo = clients[STAFF].post(f"/api/requests/{changed['request_id']}/photos", content=_jpeg(), headers=headers).json()
    clients[STAFF].post(f"/api/requests/{changed['request_id']}/photos", content=_jpeg(), headers=headers)
    clients[STAFF].put(
        f"/api/requests/{changed['request_id']}",
        json={**GOOD, "title": "A changed report", "priority": "medium"},
        headers={"X-CSRF-Token": headers["X-CSRF-Token"]},
    )
    rows = {row["title"]: row for row in clients[STAFF].get("/api/requests/mine").json()["requests"]}
    assert set(rows["A plain report"]) == ROW_KEYS
    assert (rows["A plain report"]["photo_count"], rows["A plain report"]["first_photo_id"], rows["A plain report"]["edited"]) == (0, None, False)
    assert (rows["A changed report"]["photo_count"], rows["A changed report"]["first_photo_id"]) == (2, photo["photo_id"])
    assert rows["A changed report"]["edited"] is True
    assert (rows["A changed report"]["status"], rows["A changed report"]["priority"]) == ("open", "medium")
    assert plain["request_id"] == rows["A plain report"]["request_id"]


def test_the_list_holds_the_latest_hundred_and_says_how_many_there_are(people, owner_engine):
    _app, clients, ids = people
    with owner_engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO maintenance_requests (reporter_id, title, description, location, priority) "
                "SELECT :r, 'Report ' || i, 'A description that is long enough ' || i, 'Pond', 'low' "
                "FROM generate_series(1, 120) AS i"
            ),
            {"r": ids[STAFF]},
        )
    shown = clients[STAFF].get("/api/requests/mine").json()
    assert len(shown["requests"]) == 100
    assert shown["total"] == 120


def test_a_manager_and_the_administrator_get_the_reports_they_sent_not_everyones(people):
    _app, clients, _ids = people
    _submit(clients[STAFF], title="A report from staff")
    mine = _submit(clients[MANAGER], title="A report from the manager")
    shown = clients[MANAGER].get("/api/requests/mine").json()
    assert [row["request_number"] for row in shown["requests"]] == [mine["request_number"]]
    assert clients[ADMIN].get("/api/requests/mine").json() == {"requests": [], "total": 0}


def test_a_person_with_no_reports_gets_an_empty_list(people):
    _app, clients, _ids = people
    assert clients[OTHER].get("/api/requests/mine").json() == {"requests": [], "total": 0}


def test_a_signed_out_visitor_is_refused_and_mine_is_not_mistaken_for_an_identifier(people):
    app, clients, _ids = people
    assert TestClient(app).get("/api/requests/mine").status_code == 401
    assert clients[STAFF].get("/api/requests/mine").status_code == 200  # not 422


def test_a_row_holds_no_description_email_or_file_names(people):
    _app, clients, _ids = people
    _submit(clients[STAFF])
    text_of_reply = clients[STAFF].get("/api/requests/mine").text
    assert "north side of pond" not in text_of_reply
    assert "@" not in text_of_reply and ".jpg" not in text_of_reply