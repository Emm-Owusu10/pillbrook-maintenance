import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app import requests_api
from app.access import CSRF_MESSAGE
from tests.conftest import LOGIN_PASSWORD

STAFF = "ama@farm-mail.org"
OTHER = "yaw@farm-mail.org"
MANAGER = "kofi@farm-mail.org"
MANAGER2 = "efua@farm-mail.org"
ADMIN = "admin@farm-mail.org"
NAMES = {STAFF: "Ama Mensah", OTHER: "Yaw Asare", MANAGER: "Kofi Boateng", MANAGER2: "Efua Quaye", ADMIN: "Emmanuel Owusu"}
GOOD = {
    "title": "Aerator stopped in pond 3",
    "description": "The aerator on the north side of pond 3 stopped at about six this morning.",
    "location": "Pond 3, north side",
    "priority": "high",
}
NOT_FOUND = {"detail": "There is no such notification."}


def _sign_in(client, email):
    return client.post("/api/auth/login", json={"email": email, "password": LOGIN_PASSWORD})


def _csrf(client):
    return client.get("/api/auth/me").json()["csrf_token"]


def _submit(client, **overrides):
    return client.post("/api/requests", json={**GOOD, **overrides}, headers={"X-CSRF-Token": _csrf(client)})


def _post(client, path):
    return client.post(path, headers={"X-CSRF-Token": _csrf(client)})


def _unread(client):
    return client.get("/api/notifications/unread-count").json()["unread_count"]


@pytest.fixture()
def people(make_db_app, add_user, owner_engine):
    """Two members of staff, two Facility Managers and an Administrator, each signed in."""
    ids = {}
    for email, role in ((STAFF, "user"), (OTHER, "user"), (MANAGER, "manager"), (MANAGER2, "manager"), (ADMIN, "admin")):
        ids[email] = add_user(email=email, role=role)
    with owner_engine.begin() as connection:
        for email, name in NAMES.items():
            connection.execute(text("UPDATE users SET name = :n WHERE email = :e"), {"n": name, "e": email})
    app = make_db_app()
    clients = {}
    for email in ids:
        clients[email] = TestClient(app)
        assert _sign_in(clients[email], email).status_code == 200
    return app, clients, ids


def _stored(owner_engine, user_id):
    with owner_engine.connect() as connection:
        return connection.execute(text("SELECT count(*) FROM notifications WHERE recipient_id = :r"), {"r": user_id}).scalar_one()


def test_a_new_report_tells_every_facility_manager_and_administrator_and_nobody_else(people):
    _app, clients, _ids = people
    assert _submit(clients[STAFF]).status_code == 201
    assert [_unread(clients[e]) for e in (MANAGER, MANAGER2, ADMIN)] == [1, 1, 1]
    assert [_unread(clients[e]) for e in (STAFF, OTHER)] == [0, 0]


def test_the_person_who_sent_the_report_is_not_told_about_it(people):
    _app, clients, _ids = people
    assert _submit(clients[MANAGER]).status_code == 201
    assert _unread(clients[MANAGER]) == 0
    assert [_unread(clients[e]) for e in (MANAGER2, ADMIN)] == [1, 1]


def test_a_deactivated_manager_is_not_told(people, owner_engine):
    _app, clients, ids = people
    with owner_engine.begin() as connection:
        connection.execute(text("UPDATE users SET is_active = false WHERE email = :e"), {"e": MANAGER2})
    _submit(clients[STAFF])
    assert _stored(owner_engine, ids[MANAGER2]) == 0
    assert _stored(owner_engine, ids[MANAGER]) == 1
    assert _stored(owner_engine, ids[ADMIN]) == 1


def test_a_notification_says_who_how_urgent_and_what_and_points_to_the_report(people):
    _app, clients, _ids = people
    created = _submit(clients[STAFF]).json()
    body = clients[MANAGER].get("/api/notifications").json()
    assert body["unread_count"] == 1
    [item] = body["notifications"]
    assert item["message"] == "Ama Mensah reported a High priority fault: Aerator stopped in pond 3"
    assert item["event_type"] == "new_request"
    assert item["read"] is False
    assert item["request"]["request_id"] == created["request_id"]
    assert item["request"]["request_number"] == created["request_number"]
    assert (item["request"]["priority"], item["request"]["status"]) == ("high", "open")
    assert clients[MANAGER].get(f"/api/requests/{item['request']['request_id']}").status_code == 200


def test_the_list_is_newest_first_and_the_count_follows_it(people):
    _app, clients, _ids = people
    for number in range(3):
        assert _submit(clients[STAFF], title=f"Fault number {number}").status_code == 201
    titles = [item["request"]["title"] for item in clients[MANAGER].get("/api/notifications").json()["notifications"]]
    assert titles == ["Fault number 2", "Fault number 1", "Fault number 0"]
    assert _unread(clients[MANAGER]) == 3


def test_marking_one_read_lowers_the_count_and_marking_it_again_changes_nothing(people):
    _app, clients, _ids = people
    for number in range(3):
        _submit(clients[STAFF], title=f"Fault number {number}")
    first = clients[MANAGER].get("/api/notifications").json()["notifications"][0]["notification_id"]
    assert _post(clients[MANAGER], f"/api/notifications/{first}/read").status_code == 204
    assert _unread(clients[MANAGER]) == 2
    assert _post(clients[MANAGER], f"/api/notifications/{first}/read").status_code == 204
    assert _unread(clients[MANAGER]) == 2
    items = clients[MANAGER].get("/api/notifications").json()["notifications"]
    assert [item["read"] for item in items] == [True, False, False]
    assert _unread(clients[ADMIN]) == 3  # reading is personal


def test_mark_all_read_clears_the_count(people):
    _app, clients, _ids = people
    for number in range(3):
        _submit(clients[STAFF], title=f"Fault number {number}")
    assert _post(clients[MANAGER], "/api/notifications/read-all").status_code == 204
    assert _unread(clients[MANAGER]) == 0
    assert all(item["read"] for item in clients[MANAGER].get("/api/notifications").json()["notifications"])
    assert _unread(clients[MANAGER2]) == 3


def test_someone_elses_notification_looks_exactly_like_one_that_does_not_exist(people):
    _app, clients, _ids = people
    _submit(clients[STAFF])
    theirs = clients[MANAGER].get("/api/notifications").json()["notifications"][0]["notification_id"]
    refused = _post(clients[MANAGER2], f"/api/notifications/{theirs}/read")
    missing = _post(clients[MANAGER2], f"/api/notifications/{uuid.uuid4()}/read")
    assert (refused.status_code, refused.json()) == (404, NOT_FOUND)
    assert (missing.status_code, missing.json()) == (404, NOT_FOUND)
    assert _unread(clients[MANAGER]) == 1  # nothing was changed


def test_staff_have_an_empty_list_and_a_count_of_zero(people):
    _app, clients, _ids = people
    _submit(clients[STAFF])
    assert clients[OTHER].get("/api/notifications").json() == {"notifications": [], "unread_count": 0}


def test_the_list_shows_the_latest_fifty_while_the_count_counts_them_all(people, owner_engine):
    _app, clients, ids = people
    report = _submit(clients[STAFF]).json()
    with owner_engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO notifications (recipient_id, request_id, actor_id, event_type) "
                "SELECT :r, :q, :a, 'new_request' FROM generate_series(1, 59)"
            ),
            {"r": ids[MANAGER], "q": report["request_id"], "a": ids[STAFF]},
        )
    body = clients[MANAGER].get("/api/notifications").json()
    assert len(body["notifications"]) == 50
    assert body["unread_count"] == 60


def test_a_problem_with_notifications_never_loses_the_report(people, owner_engine, monkeypatch):
    _app, clients, _ids = people

    def fail(*_args, **_kwargs):
        raise RuntimeError("the notification part is broken")

    monkeypatch.setattr(requests_api, "notify_new_request", fail)
    response = _submit(clients[STAFF])
    assert response.status_code == 201
    with owner_engine.connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM maintenance_requests")).scalar_one() == 1
        assert connection.execute(text("SELECT count(*) FROM notifications")).scalar_one() == 0


def test_a_refused_double_send_does_not_tell_anyone_twice(people):
    _app, clients, _ids = people
    assert _submit(clients[STAFF]).status_code == 201
    assert _submit(clients[STAFF]).status_code == 409
    assert _unread(clients[MANAGER]) == 1


def test_a_signed_out_visitor_and_a_missing_handshake_are_refused(people):
    app, clients, _ids = people
    anonymous = TestClient(app)
    assert anonymous.get("/api/notifications").status_code == 401
    assert anonymous.get("/api/notifications/unread-count").status_code == 401
    assert anonymous.post("/api/notifications/read-all").status_code == 401
    no_token = clients[MANAGER].post("/api/notifications/read-all")
    assert (no_token.status_code, no_token.json()) == (403, {"detail": CSRF_MESSAGE})


def test_the_database_refuses_an_unknown_kind_of_notification(people, owner_engine):
    _app, clients, ids = people
    report = _submit(clients[STAFF]).json()
    with pytest.raises(IntegrityError):
        with owner_engine.begin() as connection:
            connection.execute(
                text("INSERT INTO notifications (recipient_id, request_id, event_type) VALUES (:r, :q, 'something_else')"),
                {"r": ids[MANAGER], "q": report["request_id"]},
            )


def test_the_reply_holds_no_email_address_or_password_data(people):
    _app, clients, _ids = people
    _submit(clients[STAFF])
    body = clients[MANAGER].get("/api/notifications").json()
    assert set(body) == {"notifications", "unread_count"}
    assert set(body["notifications"][0]) == {"notification_id", "event_type", "message", "created_at", "read", "request"}
    assert set(body["notifications"][0]["request"]) == {"request_id", "request_number", "title", "priority", "status"}
    assert "@" not in str(body) and "hash" not in str(body)