import io
import uuid

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.access import CSRF_MESSAGE
from tests.conftest import LOGIN_PASSWORD

STAFF = "ama@farm-mail.org"
OTHER = "yaw@farm-mail.org"
MANAGER = "kofi@farm-mail.org"
ADMIN = "admin@farm-mail.org"
NAMES = {STAFF: "Ama Mensah", OTHER: "Yaw Asare", MANAGER: "Kofi Boateng", ADMIN: "Emmanuel Owusu"}
GOOD = {
    "title": "Aerator stopped in pond 3",
    "description": "The aerator on the north side of pond 3 stopped at about six this morning.",
    "location": "Pond 3, north side",
    "priority": "high",
}
NOT_FOUND = {"detail": "There is no such request."}
WINDOW = {"detail": "A report can be changed only in the 15 minutes after it is sent."}
HANDLED = {"detail": "A report can no longer be changed once work on it has started."}


def _sign_in(client, email):
    return client.post("/api/auth/login", json={"email": email, "password": LOGIN_PASSWORD})


def _csrf(client):
    return client.get("/api/auth/me").json()["csrf_token"]


def _submit(client, **overrides):
    response = client.post("/api/requests", json={**GOOD, **overrides}, headers={"X-CSRF-Token": _csrf(client)})
    assert response.status_code == 201
    return response.json()


def _edit(client, report, **overrides):
    return client.put(
        f"/api/requests/{report['request_id']}", json={**GOOD, **overrides}, headers={"X-CSRF-Token": _csrf(client)}
    )


def _jpeg():
    buffer = io.BytesIO()
    Image.new("RGB", (32, 24), (10, 100, 10)).save(buffer, "JPEG")
    return buffer.getvalue()


@pytest.fixture()
def people(make_db_app, add_user, owner_engine, tmp_path):
    ids = {email: add_user(email=email, role=role) for email, role in
           ((STAFF, "user"), (OTHER, "user"), (MANAGER, "manager"), (ADMIN, "admin"))}
    with owner_engine.begin() as connection:
        for email, name in NAMES.items():
            connection.execute(text("UPDATE users SET name = :n WHERE email = :e"), {"n": name, "e": email})
    app = make_db_app(photo_store="disk", photo_dir=str(tmp_path / "photos"))
    clients = {}
    for email in ids:
        clients[email] = TestClient(app)
        assert _sign_in(clients[email], email).status_code == 200
    return app, clients, ids


def _sql(owner_engine, statement, **params):
    with owner_engine.begin() as connection:
        return connection.execute(text(statement), params)


def _scalar(owner_engine, statement, **params):
    with owner_engine.connect() as connection:
        return connection.execute(text(statement), params).scalar_one()


def test_the_reporter_can_change_the_title_description_location_and_priority(people):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    response = _edit(
        clients[STAFF],
        report,
        title="Aerator stopped in pond 4",
        description="The aerator on the south side of pond 4 has stopped.",
        location="Pond 4, south side",
        priority="medium",
    )
    assert response.status_code == 200
    body = response.json()
    assert (body["title"], body["location"], body["priority"]) == ("Aerator stopped in pond 4", "Pond 4, south side", "medium")
    assert body["description"] == "The aerator on the south side of pond 4 has stopped."
    assert body["request_id"] == report["request_id"] and body["request_number"] == report["request_number"]
    assert body["status"] == "open"
    assert body["edited_at"] is not None
    assert body["updated_at"] >= report["updated_at"]
    assert body["edits"] == []  # the reporter is told when, not shown the history
    assert clients[STAFF].get(f"/api/requests/{report['request_id']}").json()["title"] == "Aerator stopped in pond 4"


def test_the_new_text_is_cleaned_and_checked_like_a_new_report(people):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    cleaned = _edit(clients[STAFF], report, title="  Pump noise  ", description="Line one of it.\r\nLine two of it.")
    assert cleaned.status_code == 200
    assert cleaned.json()["title"] == "Pump noise"
    assert cleaned.json()["description"] == "Line one of it.\nLine two of it."
    refused = _edit(clients[STAFF], report, title="", description="short", location="  ", priority="urgent")
    assert refused.status_code == 422
    assert [problem["field"] for problem in refused.json()["detail"]] == ["title", "description", "location", "priority"]
    assert clients[STAFF].get(f"/api/requests/{report['request_id']}").json()["title"] == "Pump noise"


def test_nothing_is_recorded_when_nothing_is_different(people, owner_engine):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    response = _edit(clients[STAFF], report)  # exactly the same
    assert response.status_code == 200
    assert response.json()["edited_at"] is None
    assert _scalar(owner_engine, "SELECT count(*) FROM request_edits") == 0
    assert _scalar(owner_engine, "SELECT count(*) FROM audit_log WHERE event_type = 'request_edited'") == 0


def test_each_change_is_recorded_with_what_it_was_and_what_it_became(people, owner_engine):
    _app, clients, ids = people
    report = _submit(clients[STAFF])
    _edit(clients[STAFF], report, title="Aerator stopped in pond 4", priority="low")
    with owner_engine.connect() as connection:
        row = connection.execute(text("SELECT editor_id, changes FROM request_edits")).one()
        entry = connection.execute(
            text("SELECT actor_id, target, detail FROM audit_log WHERE event_type = 'request_edited'")
        ).one()
        everything = " ".join(str(v) for r in connection.execute(text("SELECT * FROM audit_log")).all() for v in r)
    assert row.editor_id == ids[STAFF]
    assert row.changes == [
        {"field": "title", "old": GOOD["title"], "new": "Aerator stopped in pond 4"},
        {"field": "priority", "old": "high", "new": "low"},
    ]
    assert tuple(entry) == (ids[STAFF], f"Request {report['request_number']}", "priority, title")  # fields only
    assert "pond 4" not in everything.lower()


def test_facility_managers_and_the_administrator_see_the_history_and_the_reporter_sees_when(people):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    _edit(clients[STAFF], report, location="Pond 4, south side")
    for email in (MANAGER, ADMIN):
        shown = clients[email].get(f"/api/requests/{report['request_id']}").json()
        [edit] = shown["edits"]
        assert edit["editor"] == "Ama Mensah"
        assert edit["changes"] == [{"field": "location", "old": "Pond 3, north side", "new": "Pond 4, south side"}]
        assert edit["edited_at"] and shown["edited_at"] == edit["edited_at"]
    own = clients[STAFF].get(f"/api/requests/{report['request_id']}").json()
    assert own["edits"] == [] and own["edited_at"] is not None
    assert clients[OTHER].get(f"/api/requests/{report['request_id']}").status_code == 404


def test_only_the_person_who_sent_the_report_may_change_it(people, owner_engine):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    for email in (OTHER, MANAGER, ADMIN):
        response = _edit(clients[email], report, title="Changed by someone else")
        assert (response.status_code, response.json()) == (404, NOT_FOUND), email
    missing = _edit(clients[STAFF], {"request_id": str(uuid.uuid4())})
    assert (missing.status_code, missing.json()) == (404, NOT_FOUND)
    assert _scalar(owner_engine, "SELECT count(*) FROM request_edits") == 0
    assert clients[STAFF].get(f"/api/requests/{report['request_id']}").json()["title"] == GOOD["title"]


def test_a_report_cannot_be_changed_after_fifteen_minutes(people, owner_engine):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    _sql(owner_engine, "UPDATE maintenance_requests SET created_at = now() - interval '16 minutes'")
    response = _edit(clients[STAFF], report, title="Too late now")
    assert (response.status_code, response.json()) == (403, WINDOW)
    assert clients[STAFF].get(f"/api/requests/{report['request_id']}").json()["title"] == GOOD["title"]


def test_a_report_cannot_be_changed_once_work_on_it_has_started(people, owner_engine):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    _sql(owner_engine, "UPDATE maintenance_requests SET status = 'in_progress'")
    response = _edit(clients[STAFF], report, title="Work has already begun")
    assert (response.status_code, response.json()) == (403, HANDLED)
    assert _scalar(owner_engine, "SELECT count(*) FROM request_edits") == 0


def test_photos_cannot_be_changed_once_work_on_the_report_has_started(people, owner_engine):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    address = f"/api/requests/{report['request_id']}/photos"
    token = {"X-CSRF-Token": _csrf(clients[STAFF]), "Content-Type": "image/jpeg"}
    photo = clients[STAFF].post(address, content=_jpeg(), headers=token).json()
    _sql(owner_engine, "UPDATE maintenance_requests SET status = 'in_progress'")
    message = {"detail": "Photos can no longer be changed once work on the report has started."}
    added = clients[STAFF].post(address, content=_jpeg(), headers=token)
    removed = clients[STAFF].delete(f"{address}/{photo['photo_id']}", headers={"X-CSRF-Token": token["X-CSRF-Token"]})
    assert (added.status_code, added.json()) == (403, message)
    assert (removed.status_code, removed.json()) == (403, message)
    assert _scalar(owner_engine, "SELECT count(*) FROM photos") == 1


def test_one_report_can_be_changed_ten_times_and_no_more(people, owner_engine):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    for number in range(10):
        assert _edit(clients[STAFF], report, title=f"Title number {number}").status_code == 200
    refused = _edit(clients[STAFF], report, title="One change too many")
    assert (refused.status_code, refused.json()) == (
        409,
        {"detail": "This report has already been changed as many times as it can be."},
    )
    assert _scalar(owner_engine, "SELECT count(*) FROM request_edits") == 10


def test_a_signed_out_visitor_and_a_missing_handshake_are_refused(people):
    app, clients, _ids = people
    report = _submit(clients[STAFF])
    address = f"/api/requests/{report['request_id']}"
    assert TestClient(app).put(address, json=GOOD).status_code == 401
    no_token = clients[STAFF].put(address, json=GOOD)
    assert (no_token.status_code, no_token.json()) == (403, {"detail": CSRF_MESSAGE})


def test_a_notification_always_shows_the_current_wording_of_the_report(people):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    _edit(clients[STAFF], report, title="Aerator stopped in pond 4", priority="medium")
    [item] = clients[MANAGER].get("/api/notifications").json()["notifications"]
    assert item["message"] == "Ama Mensah reported a Medium priority fault: Aerator stopped in pond 4"


def test_changing_a_report_tells_nobody_new(people):
    _app, clients, _ids = people
    report = _submit(clients[STAFF])
    before = clients[MANAGER].get("/api/notifications/unread-count").json()["unread_count"]
    _edit(clients[STAFF], report, priority="low")
    assert clients[MANAGER].get("/api/notifications/unread-count").json()["unread_count"] == before


def test_the_database_requires_the_recorded_changes_to_be_a_list(people, owner_engine):
    _app, clients, ids = people
    report = _submit(clients[STAFF])
    with pytest.raises(IntegrityError):
        _sql(
            owner_engine,
            "INSERT INTO request_edits (request_id, editor_id, changes) VALUES (:q, :e, CAST('{}' AS jsonb))",
            q=report["request_id"],
            e=ids[STAFF],
        )