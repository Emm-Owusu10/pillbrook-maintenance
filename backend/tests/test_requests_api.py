import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.access import CSRF_MESSAGE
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
NOT_FOUND = {"detail": "There is no such request."}


def _sign_in(client, email):
    return client.post("/api/auth/login", json={"email": email, "password": LOGIN_PASSWORD})


def _csrf(client):
    return client.get("/api/auth/me").json()["csrf_token"]


def _submit(client, **overrides):
    return client.post("/api/requests", json={**GOOD, **overrides}, headers={"X-CSRF-Token": _csrf(client)})


@pytest.fixture()
def people(make_db_app, add_user):
    """Two members of staff, a Facility Manager and an Administrator, each signed in."""
    ids = {}
    for email, role in ((STAFF, "user"), (OTHER, "user"), (MANAGER, "manager"), (ADMIN, "admin")):
        ids[email] = add_user(email=email, role=role)
    app = make_db_app()
    clients = {}
    for email in ids:
        clients[email] = TestClient(app)
        assert _sign_in(clients[email], email).status_code == 200
    return app, clients, ids


def _count(owner_engine, where="true"):
    with owner_engine.connect() as connection:
        return connection.execute(text(f"SELECT count(*) FROM maintenance_requests WHERE {where}")).scalar_one()


def test_a_report_is_saved_as_open_with_who_sent_it_and_when(people, owner_engine):
    _app, clients, ids = people
    response = _submit(clients[STAFF])
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "open"
    assert body["title"] == GOOD["title"] and body["priority"] == "high"
    assert isinstance(body["request_number"], int) and body["request_number"] >= 1
    assert body["reporter"]["user_id"] == str(ids[STAFF])
    assert body["created_at"] and body["updated_at"]
    with owner_engine.connect() as connection:
        row = connection.execute(text("SELECT reporter_id, status, priority FROM maintenance_requests")).one()
    assert (row.reporter_id, row.status, row.priority) == (ids[STAFF], "open", "high")


def test_request_numbers_count_up_and_are_never_reused(people):
    _app, clients, _ids = people
    numbers = [_submit(clients[STAFF], title=f"Fault number {n}").json()["request_number"] for n in range(3)]
    assert numbers == sorted(numbers) and len(set(numbers)) == 3
    assert numbers[1] == numbers[0] + 1 and numbers[2] == numbers[1] + 1


def test_everyone_signed_in_may_report_a_fault(people):
    _app, clients, _ids = people
    for email in (STAFF, MANAGER, ADMIN):
        response = _submit(clients[email], title=f"Fault reported by {email}")
        assert response.status_code == 201, email


def test_every_problem_is_reported_together_and_nothing_is_saved(people, owner_engine):
    _app, clients, _ids = people
    response = _submit(clients[STAFF], title="", description="short", location="  ", priority="urgent")
    assert response.status_code == 422
    assert [problem["field"] for problem in response.json()["detail"]] == ["title", "description", "location", "priority"]
    assert _count(owner_engine) == 0


def test_text_is_cleaned_before_it_is_saved(people, owner_engine):
    _app, clients, _ids = people
    response = _submit(clients[STAFF], title="  Broken pump  ", description="Line one of the fault.\r\nLine two.", priority=" Medium ")
    assert response.status_code == 201
    body = response.json()
    assert (body["title"], body["priority"]) == ("Broken pump", "medium")
    assert body["description"] == "Line one of the fault.\nLine two."


def test_the_database_refuses_bad_values_even_if_the_application_did_not(people, owner_engine):
    _app, _clients, ids = people
    insert = (
        "INSERT INTO maintenance_requests (reporter_id, title, description, location, priority{extra}) "
        "VALUES (:r, :t, 'A description that is long enough', 'Pond 3', :p{extra_value})"
    )
    cases = [
        {"t": "A fine title", "p": "urgent", "extra": "", "extra_value": ""},
        {"t": "   ", "p": "low", "extra": "", "extra_value": ""},
        {"t": "A fine title", "p": "low", "extra": ", status", "extra_value": ", 'finished'"},
    ]
    for case in cases:
        statement = insert.format(extra=case["extra"], extra_value=case["extra_value"])
        with pytest.raises(IntegrityError):
            with owner_engine.begin() as connection:
                connection.execute(text(statement), {"r": ids[STAFF], "t": case["t"], "p": case["p"]})


def test_a_signed_out_visitor_and_a_missing_handshake_are_refused(people):
    app, clients, _ids = people
    assert TestClient(app).post("/api/requests", json=GOOD).status_code == 401
    no_token = clients[STAFF].post("/api/requests", json=GOOD)
    assert (no_token.status_code, no_token.json()) == (403, {"detail": CSRF_MESSAGE})


def test_a_person_may_send_twenty_reports_an_hour_and_no_more(people, owner_engine):
    _app, clients, ids = people
    with owner_engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO maintenance_requests (reporter_id, title, description, location, priority) "
                "SELECT :r, 'Report ' || i, 'A description that is long enough ' || i, 'Pond ' || i, 'low' "
                "FROM generate_series(1, 20) AS i"
            ),
            {"r": ids[STAFF]},
        )
    refused = _submit(clients[STAFF], title="One report too many")
    assert refused.status_code == 429
    assert "20 reports in the last hour" in refused.json()["detail"]
    assert int(refused.headers["retry-after"]) > 0
    assert _count(owner_engine) == 20
    assert _submit(clients[OTHER], title="Someone else is not limited").status_code == 201
    with owner_engine.begin() as connection:
        connection.execute(text("UPDATE maintenance_requests SET created_at = now() - interval '61 minutes'"))
    assert _submit(clients[STAFF], title="An hour later it is fine").status_code == 201


def test_an_identical_report_within_two_minutes_is_refused_and_names_the_first(people, owner_engine):
    _app, clients, _ids = people
    first = _submit(clients[STAFF]).json()
    again = _submit(clients[STAFF], title="  Aerator stopped in pond 3  ")  # only spacing differs
    assert again.status_code == 409
    assert again.json() == {"detail": f"You already sent this report a moment ago. It is Request {first['request_number']}."}
    assert _count(owner_engine) == 1


def test_a_different_report_or_a_different_person_or_a_later_time_is_not_a_duplicate(people, owner_engine):
    _app, clients, _ids = people
    assert _submit(clients[STAFF]).status_code == 201
    assert _submit(clients[STAFF], location="Pond 4").status_code == 201
    assert _submit(clients[OTHER]).status_code == 201  # the same words from someone else
    with owner_engine.begin() as connection:
        connection.execute(text("UPDATE maintenance_requests SET created_at = now() - interval '3 minutes'"))
    assert _submit(clients[STAFF]).status_code == 201  # the same words, more than two minutes later


def test_each_report_is_recorded_without_what_was_written(people, owner_engine):
    _app, clients, ids = people
    number = _submit(clients[STAFF]).json()["request_number"]
    with owner_engine.connect() as connection:
        rows = connection.execute(text("SELECT actor_id, target, detail FROM audit_log WHERE event_type = 'request_submitted'")).all()
        everything = " ".join(str(v) for row in connection.execute(text("SELECT * FROM audit_log")).all() for v in row)
    assert [(row.actor_id, row.target, row.detail) for row in rows] == [(ids[STAFF], f"Request {number}", "priority high")]
    assert "aerator" not in everything.lower() and "pond 3" not in everything.lower()


def test_the_reporter_can_open_their_own_report(people):
    _app, clients, _ids = people
    created = _submit(clients[STAFF]).json()
    response = clients[STAFF].get(f"/api/requests/{created['request_id']}")
    assert response.status_code == 200
    assert response.json() == created


def test_the_facility_manager_and_the_administrator_can_open_any_report(people):
    _app, clients, _ids = people
    created = _submit(clients[STAFF]).json()
    for email in (MANAGER, ADMIN):
        response = clients[email].get(f"/api/requests/{created['request_id']}")
        assert response.status_code == 200, email
        assert response.json()["request_number"] == created["request_number"]


def test_someone_elses_report_looks_exactly_like_one_that_does_not_exist(people):
    _app, clients, _ids = people
    created = _submit(clients[STAFF]).json()
    theirs = clients[OTHER].get(f"/api/requests/{created['request_id']}")
    missing = clients[OTHER].get(f"/api/requests/{uuid.uuid4()}")
    assert (theirs.status_code, theirs.json()) == (404, NOT_FOUND)
    assert (missing.status_code, missing.json()) == (404, NOT_FOUND)
    assert theirs.text == missing.text


def test_a_signed_out_visitor_and_a_malformed_identifier_are_refused(people):
    app, clients, _ids = people
    created = _submit(clients[STAFF]).json()
    assert TestClient(app).get(f"/api/requests/{created['request_id']}").status_code == 401
    assert clients[STAFF].get("/api/requests/not-an-identifier").status_code == 422


def test_the_reply_holds_no_email_address_or_password_data(people):
    _app, clients, _ids = people
    body = _submit(clients[STAFF]).json()
    assert set(body) == {
        "request_id", "request_number", "title", "description", "location", "priority", "status",
        "created_at", "updated_at", "reporter", "photos", "edited_at", "edits"
    }
    assert set(body["reporter"]) == {"user_id", "name"}
    assert body["photos"] == []
    assert body["edited_at"] is None and body["edits"] == []
    assert "@" not in str(body) and "hash" not in str(body)