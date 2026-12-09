import re

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.access import CSRF_MESSAGE, DENIED_MESSAGE
from app.farm import get_access_code, set_access_code
from tests.conftest import LOGIN_PASSWORD, TEST_KEY

ADMIN = "admin@farm-mail.org"
MANAGER = "kofi@farm-mail.org"
STAFF = "ama@farm-mail.org"
CODE = "K7QM4TRX9WBH"
SHAPE = re.compile(r"^[A-Z2-9]{4}(-[A-Z2-9]{4}){2}$")


def _sign_in(client, email):
    return client.post("/api/auth/login", json={"email": email, "password": LOGIN_PASSWORD})


def _csrf(client):
    return client.get("/api/auth/me").json()["csrf_token"]


def _put(client, body):
    return client.put("/api/farm/access-code", json=body, headers={"X-CSRF-Token": _csrf(client)})


@pytest.fixture()
def people(make_db_app, add_user):
    """Everyone signed in, one client each."""
    for email, role in ((ADMIN, "admin"), (MANAGER, "manager"), (STAFF, "user")):
        add_user(email=email, role=role)
    app = make_db_app()
    clients = {}
    for email in (ADMIN, MANAGER, STAFF):
        clients[email] = TestClient(app)
        assert _sign_in(clients[email], email).status_code == 200
    return app, clients


@pytest.fixture()
def code_set(people, app_engine):
    with Session(app_engine) as session:
        set_access_code(session, TEST_KEY, CODE)


def _audit_count(owner_engine, event):
    with owner_engine.connect() as connection:
        return connection.execute(text("SELECT count(*) FROM audit_log WHERE event_type = :e"), {"e": event}).scalar_one()


def test_the_facility_manager_and_the_administrator_may_see_the_code_but_farm_staff_may_not(people, code_set):
    _app, clients = people
    for email in (ADMIN, MANAGER):
        response = clients[email].get("/api/farm/access-code")
        assert response.status_code == 200, email
        assert response.json()["access_code"] == "K7QM-4TRX-9WBH"
    refused = clients[STAFF].get("/api/farm/access-code")
    assert (refused.status_code, refused.json()) == (403, {"detail": DENIED_MESSAGE})


def test_each_look_is_recorded_without_the_code_and_the_reply_is_not_kept(people, code_set, owner_engine):
    _app, clients = people
    first = clients[MANAGER].get("/api/farm/access-code")
    clients[MANAGER].get("/api/farm/access-code")
    assert first.headers["cache-control"] == "no-store"
    assert _audit_count(owner_engine, "access_code_viewed") == 2
    with owner_engine.connect() as connection:
        everything = " ".join(str(v) for row in connection.execute(text("SELECT * FROM audit_log")).all() for v in row)
    assert "K7QM" not in everything and "9WBH" not in everything


def test_when_no_code_is_set_the_reply_says_so_and_nothing_is_recorded(people, owner_engine):
    _app, clients = people
    response = clients[ADMIN].get("/api/farm/access-code")
    assert response.json() == {"state": "not_set", "access_code": None, "updated_at": None}
    assert _audit_count(owner_engine, "access_code_viewed") == 0


def test_a_code_that_can_no_longer_be_read_is_reported_not_shown(people, app_engine, owner_engine):
    _app, clients = people
    with Session(app_engine) as session:
        set_access_code(session, "j" * 40, CODE)  # stored with a different SECRET_KEY
    body = clients[ADMIN].get("/api/farm/access-code").json()
    assert body["state"] == "unreadable"
    assert body["access_code"] is None
    assert _audit_count(owner_engine, "access_code_viewed") == 0


def test_the_administrator_can_have_a_new_code_made(people, code_set, app_engine, owner_engine):
    _app, clients = people
    for body in ({}, {"code": None}, {"code": "   "}):
        response = _put(clients[ADMIN], body)
        assert response.status_code == 200, body
        assert response.headers["cache-control"] == "no-store"
        assert SHAPE.match(response.json()["access_code"]), body
        with Session(app_engine) as session:
            assert get_access_code(session, TEST_KEY) == response.json()["access_code"].replace("-", "")
    assert _audit_count(owner_engine, "access_code_changed") == 4  # the set-up plus three changes
    with owner_engine.connect() as connection:
        actors = connection.execute(text("SELECT actor_id FROM audit_log WHERE event_type = 'access_code_changed' ORDER BY created_at")).scalars().all()
    assert actors[0] is None and all(actor is not None for actor in actors[1:])


def test_the_administrator_can_type_their_own_code_and_the_old_one_stops_working(people, code_set, app_engine):
    _app, clients = people
    response = _put(clients[ADMIN], {"code": "farm-gate-2026"})
    assert response.status_code == 200
    assert response.json()["access_code"] == "FARM-GATE-2026"
    with Session(app_engine) as session:
        assert get_access_code(session, TEST_KEY) == "FARMGATE2026"
        assert get_access_code(session, TEST_KEY) != CODE


def test_an_unsuitable_code_is_refused_and_the_old_one_stays(people, code_set, app_engine):
    _app, clients = people
    response = _put(clients[ADMIN], {"code": "short"})
    assert response.status_code == 422
    assert [problem["field"] for problem in response.json()["detail"]] == ["code"]
    with Session(app_engine) as session:
        assert get_access_code(session, TEST_KEY) == CODE


def test_only_the_administrator_may_change_the_code(people, code_set):
    app, clients = people
    for email in (MANAGER, STAFF):
        response = _put(clients[email], {})
        assert (response.status_code, response.json()) == (403, {"detail": DENIED_MESSAGE}), email
    assert TestClient(app).put("/api/farm/access-code", json={}).status_code == 401
    no_token = clients[ADMIN].put("/api/farm/access-code", json={})
    assert (no_token.status_code, no_token.json()) == (403, {"detail": CSRF_MESSAGE})


def test_no_audit_entry_ever_holds_a_code(people, code_set, owner_engine):
    _app, clients = people
    new_code = _put(clients[ADMIN], {"code": "farm-gate-2026"}).json()["access_code"]
    clients[MANAGER].get("/api/farm/access-code")
    with owner_engine.connect() as connection:
        everything = " ".join(str(v) for row in connection.execute(text("SELECT * FROM audit_log")).all() for v in row)
    for secret in (CODE, new_code, new_code.replace("-", "")):
        assert secret not in everything