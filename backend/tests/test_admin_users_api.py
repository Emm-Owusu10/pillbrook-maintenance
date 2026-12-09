import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import auth_tokens
from app.access import CSRF_MESSAGE, DENIED_MESSAGE
from tests.conftest import LOGIN_PASSWORD

ADMIN = "admin@farm-mail.org"
KOFI = "kofi@farm-mail.org"
AMA = "ama@farm-mail.org"
YAW = "yaw@farm-mail.org"
GENERIC = {"detail": "Incorrect email or password."}
NAMES = {ADMIN: "Emmanuel Owusu", KOFI: "Kofi Boateng", AMA: "Ama Mensah", YAW: "Yaw Asare"}


def _sign_in(client, email, password=LOGIN_PASSWORD):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def _csrf(client):
    return client.get("/api/auth/me").json()["csrf_token"]


def _change(client, method, path, **kwargs):
    return client.request(method, path, headers={"X-CSRF-Token": _csrf(client)}, **kwargs)


@pytest.fixture()
def world(make_db_app, add_user, owner_engine):
    """An Administrator who is signed in, a Facility Manager and two Farm Staff."""
    ids = {
        ADMIN: add_user(email=ADMIN, role="admin"),
        KOFI: add_user(email=KOFI, role="manager"),
        AMA: add_user(email=AMA, role="user"),
        YAW: add_user(email=YAW, role="user"),
    }
    with owner_engine.begin() as connection:
        for email, name in NAMES.items():
            connection.execute(text("UPDATE users SET name = :name WHERE email = :email"), {"name": name, "email": email})
    app = make_db_app()
    admin = TestClient(app)
    assert _sign_in(admin, ADMIN).status_code == 200
    return app, admin, ids


def _emails(response):
    return [user["email"] for user in response.json()["users"]]


# ---- The list ----

def test_the_list_shows_everyone_by_name_with_only_what_the_screen_needs(world):
    _app, admin, _ids = world
    response = admin.get("/api/admin/users")
    assert response.status_code == 200
    assert _emails(response) == [AMA, ADMIN, KOFI, YAW]  # Ama, Emmanuel, Kofi, Yaw
    assert response.json()["total"] == 4
    row = response.json()["users"][0]
    assert set(row) == {"user_id", "name", "email", "role", "is_active", "email_verified", "must_change_password", "created_at"}
    assert "argon2" not in response.text and "hash" not in response.text


def test_search_finds_names_and_addresses_in_any_case_and_treats_wildcards_literally(world):
    _app, admin, _ids = world
    assert _emails(admin.get("/api/admin/users", params={"q": "boat"})) == [KOFI]
    assert _emails(admin.get("/api/admin/users", params={"q": "YAW@FARM"})) == [YAW]
    assert _emails(admin.get("/api/admin/users", params={"q": "  ama "})) == [AMA]
    assert len(_emails(admin.get("/api/admin/users", params={"q": "farm-mail"}))) == 4
    for wildcard in ("%", "_", "\\"):
        assert _emails(admin.get("/api/admin/users", params={"q": wildcard})) == []


def test_the_list_can_be_filtered_by_role_and_by_status(world):
    _app, admin, ids = world
    assert _emails(admin.get("/api/admin/users", params={"role": "manager"})) == [KOFI]
    assert _emails(admin.get("/api/admin/users", params={"role": "user"})) == [AMA, YAW]
    assert _emails(admin.get("/api/admin/users", params={"status": "inactive"})) == []
    assert _change(admin, "POST", f"/api/admin/users/{ids[YAW]}/deactivate").status_code == 200
    assert _emails(admin.get("/api/admin/users", params={"status": "inactive"})) == [YAW]
    assert _emails(admin.get("/api/admin/users", params={"status": "active"})) == [AMA, ADMIN, KOFI]
    assert _emails(admin.get("/api/admin/users", params={"role": "user", "status": "active"})) == [AMA]


def test_unknown_filter_values_are_refused(world):
    _app, admin, _ids = world
    assert admin.get("/api/admin/users", params={"role": "owner"}).status_code == 422
    assert admin.get("/api/admin/users", params={"status": "sleeping"}).status_code == 422


def test_one_list_holds_a_hundred_people_and_more(world, owner_engine):
    _app, admin, _ids = world
    with owner_engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (name, email, password_hash, role) "
                "SELECT 'Person ' || i, 'person' || i || '@farm-mail.org', 'not-a-real-hash', 'user' "
                "FROM generate_series(1, 120) AS i"
            )
        )
    response = admin.get("/api/admin/users")
    assert response.json()["total"] == 124
    assert len(response.json()["users"]) == 124


def test_only_an_administrator_may_see_the_list(world):
    app, _admin, _ids = world
    for email in (KOFI, AMA):
        client = TestClient(app)
        assert _sign_in(client, email).status_code == 200
        response = client.get("/api/admin/users")
        assert (response.status_code, response.json()) == (403, {"detail": DENIED_MESSAGE}), email
    assert TestClient(app).get("/api/admin/users").status_code == 401


# ---- Roles ----

def test_a_role_change_applies_from_the_persons_next_request_and_is_recorded(world, owner_engine):
    app, admin, ids = world
    ama = TestClient(app)
    assert _sign_in(ama, AMA).status_code == 200
    assert "view_all_requests" not in ama.get("/api/auth/me").json()["permissions"]
    response = _change(admin, "PUT", f"/api/admin/users/{ids[AMA]}/role", json={"role": "manager"})
    assert response.status_code == 200
    assert response.json()["role"] == "manager"
    assert "view_all_requests" in ama.get("/api/auth/me").json()["permissions"]
    with owner_engine.connect() as connection:
        rows = connection.execute(text("SELECT target, detail, actor_id FROM audit_log WHERE event_type = 'role_changed'")).all()
    assert [(row.target, row.detail) for row in rows] == [(AMA, "user to manager")]
    assert rows[0].actor_id is not None


def test_a_promoted_person_gets_administrator_functions_and_a_demoted_one_loses_them(world):
    app, admin, ids = world
    ama = TestClient(app)
    assert _sign_in(ama, AMA).status_code == 200
    assert ama.get("/api/admin/users").status_code == 403
    _change(admin, "PUT", f"/api/admin/users/{ids[AMA]}/role", json={"role": "admin"})
    assert ama.get("/api/admin/users").status_code == 200
    _change(admin, "PUT", f"/api/admin/users/{ids[AMA]}/role", json={"role": "user"})
    assert ama.get("/api/admin/users").status_code == 403


def test_there_can_be_several_facility_managers(world):
    _app, admin, ids = world
    for email in (AMA, YAW):
        assert _change(admin, "PUT", f"/api/admin/users/{ids[email]}/role", json={"role": "manager"}).status_code == 200
    assert len(_emails(admin.get("/api/admin/users", params={"role": "manager"}))) == 3


def test_the_administrator_cannot_change_their_own_role(world):
    _app, admin, ids = world
    response = _change(admin, "PUT", f"/api/admin/users/{ids[ADMIN]}/role", json={"role": "user"})
    assert (response.status_code, response.json()) == (400, {"detail": "You cannot change your own role."})


def test_role_changes_refuse_a_repeat_an_unknown_role_and_an_unknown_person(world):
    _app, admin, ids = world
    same = _change(admin, "PUT", f"/api/admin/users/{ids[AMA]}/role", json={"role": "user"})
    assert (same.status_code, same.json()) == (409, {"detail": "That person already has that role."})
    assert _change(admin, "PUT", f"/api/admin/users/{ids[AMA]}/role", json={"role": "owner"}).status_code == 422
    missing = _change(admin, "PUT", f"/api/admin/users/{uuid.uuid4()}/role", json={"role": "manager"})
    assert (missing.status_code, missing.json()) == (404, {"detail": "There is no such account."})


def test_one_administrator_may_demote_another_and_the_one_left_cannot_demote_themselves(world, add_user):
    app, admin, ids = world
    second_id = add_user(email="admin2@farm-mail.org", role="admin")
    second = TestClient(app)
    assert _sign_in(second, "admin2@farm-mail.org").status_code == 200
    assert _change(admin, "PUT", f"/api/admin/users/{second_id}/role", json={"role": "manager"}).status_code == 200
    assert second.get("/api/admin/users").status_code == 403  # demoted at once
    own = _change(admin, "PUT", f"/api/admin/users/{ids[ADMIN]}/role", json={"role": "user"})
    assert own.status_code == 400


# ---- Deactivating and reactivating ----

def test_deactivating_signs_the_person_out_everywhere_and_blocks_sign_in(world, owner_engine):
    app, admin, ids = world
    ama = TestClient(app)
    assert _sign_in(ama, AMA).status_code == 200
    response = _change(admin, "POST", f"/api/admin/users/{ids[AMA]}/deactivate")
    assert response.status_code == 200
    assert response.json()["is_active"] is False
    assert ama.get("/api/auth/me").status_code == 401
    assert _sign_in(TestClient(app), AMA).json() == GENERIC
    with owner_engine.connect() as connection:
        count = connection.execute(text("SELECT count(*) FROM audit_log WHERE event_type = 'account_deactivated' AND target = :e"), {"e": AMA}).scalar_one()
        kept = connection.execute(text("SELECT count(*) FROM users WHERE email = :e"), {"e": AMA}).scalar_one()
    assert count == 1
    assert kept == 1  # nothing is deleted


def test_reactivating_lets_the_person_sign_in_again(world, owner_engine):
    app, admin, ids = world
    _change(admin, "POST", f"/api/admin/users/{ids[AMA]}/deactivate")
    response = _change(admin, "POST", f"/api/admin/users/{ids[AMA]}/reactivate")
    assert response.status_code == 200
    assert response.json()["is_active"] is True
    assert _sign_in(TestClient(app), AMA).status_code == 200
    with owner_engine.connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM audit_log WHERE event_type = 'account_reactivated'")).scalar_one() == 1


def test_repeats_and_self_deactivation_are_refused(world):
    _app, admin, ids = world
    assert _change(admin, "POST", f"/api/admin/users/{ids[AMA]}/reactivate").json() == {"detail": "That account is already active."}
    _change(admin, "POST", f"/api/admin/users/{ids[AMA]}/deactivate")
    again = _change(admin, "POST", f"/api/admin/users/{ids[AMA]}/deactivate")
    assert (again.status_code, again.json()) == (409, {"detail": "That account is already deactivated."})
    own = _change(admin, "POST", f"/api/admin/users/{ids[ADMIN]}/deactivate")
    assert (own.status_code, own.json()) == (400, {"detail": "You cannot deactivate your own account."})
    assert _change(admin, "POST", f"/api/admin/users/{uuid.uuid4()}/deactivate").status_code == 404
    assert _change(admin, "POST", f"/api/admin/users/{uuid.uuid4()}/reactivate").status_code == 404


def test_deactivating_cancels_a_reset_email_already_sent(world, app_engine):
    _app, admin, ids = world
    with Session(app_engine) as session:
        link_code = auth_tokens.issue(session, ids[AMA], auth_tokens.RESET_PASSWORD, timedelta(hours=1))
        session.commit()
    _change(admin, "POST", f"/api/admin/users/{ids[AMA]}/deactivate")
    with Session(app_engine) as session:
        assert auth_tokens.peek(session, link_code, auth_tokens.RESET_PASSWORD) is None


# ---- Who may do it ----

def test_other_roles_a_signed_out_visitor_and_a_missing_handshake_are_refused(world):
    app, admin, ids = world
    target = f"/api/admin/users/{ids[YAW]}"
    for email in (KOFI, AMA):
        client = TestClient(app)
        assert _sign_in(client, email).status_code == 200
        for method, path, body in (
            ("PUT", f"{target}/role", {"role": "manager"}),
            ("POST", f"{target}/deactivate", None),
            ("POST", f"{target}/reactivate", None),
        ):
            response = _change(client, method, path, **({"json": body} if body else {}))
            assert (response.status_code, response.json()) == (403, {"detail": DENIED_MESSAGE}), (email, path)
    anonymous = TestClient(app)
    assert anonymous.put(f"{target}/role", json={"role": "manager"}).status_code == 401
    assert anonymous.post(f"{target}/deactivate").status_code == 401
    no_token = admin.post(f"{target}/deactivate")
    assert (no_token.status_code, no_token.json()) == (403, {"detail": CSRF_MESSAGE})