import io
import time

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text

from app.access import DENIED_MESSAGE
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
ROW_KEYS = {
    "request_id", "request_number", "title", "location", "priority", "status", "reporter_name",
    "created_at", "updated_at", "photo_count", "first_photo_id", "edited",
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


def _list(clients, **params):
    return clients[MANAGER].get("/api/requests", params=params)


def _numbers(response):
    return [row["request_number"] for row in response.json()["requests"]]


def _sql(owner_engine, statement, **params):
    with owner_engine.begin() as connection:
        connection.execute(text(statement), params)


def _seed(owner_engine, reporter_id, count):
    """`count` reports a minute apart, the newest first when numbered upwards."""
    _sql(
        owner_engine,
        "INSERT INTO maintenance_requests (reporter_id, title, description, location, priority, created_at) "
        "SELECT :r, 'Report ' || i, 'A description that is long enough ' || i, 'Pond', 'low', "
        "now() - make_interval(mins => CAST(:n AS integer) - i) FROM generate_series(1, CAST(:n AS integer)) AS i",
        r=reporter_id,
        n=count,
    )


def test_only_facility_managers_and_the_administrator_may_see_the_list(people):
    app, clients, _ids = people
    for email in (STAFF, OTHER):
        response = clients[email].get("/api/requests")
        assert (response.status_code, response.json()) == (403, {"detail": DENIED_MESSAGE}), email
    assert TestClient(app).get("/api/requests").status_code == 401
    for email in (MANAGER, ADMIN):
        assert clients[email].get("/api/requests").status_code == 200, email


def test_the_list_shows_everyones_reports_newest_first_with_the_page_details(people):
    _app, clients, _ids = people
    first = _submit(clients[STAFF], title="First fault")
    second = _submit(clients[OTHER], title="Second fault")
    third = _submit(clients[MANAGER], title="Third fault")
    shown = _list(clients).json()
    assert [row["title"] for row in shown["requests"]] == ["Third fault", "Second fault", "First fault"]
    assert _numbers(_list(clients)) == [third["request_number"], second["request_number"], first["request_number"]]
    assert (shown["total"], shown["page"], shown["pages"], shown["page_size"]) == (3, 1, 1, 25)


def test_a_row_holds_what_the_dashboard_shows_and_nothing_private(people):
    _app, clients, _ids = people
    _submit(clients[STAFF])
    response = _list(clients)
    row = response.json()["requests"][0]
    assert set(row) == ROW_KEYS
    assert (row["reporter_name"], row["location"], row["priority"], row["status"]) == (
        "Ama Mensah", "Pond 3, north side", "high", "open",
    )
    assert "north side of pond 3 stopped" not in response.text  # the description is not in the list
    assert "@" not in response.text


def test_the_list_can_be_filtered_by_status(people, owner_engine):
    _app, clients, _ids = people
    numbers = [_submit(clients[STAFF], title=f"Fault {n}")["request_number"] for n in range(4)]
    _sql(owner_engine, "UPDATE maintenance_requests SET status = 'fixed' WHERE request_number = :n", n=numbers[1])
    _sql(owner_engine, "UPDATE maintenance_requests SET status = 'in_progress' WHERE request_number = :n", n=numbers[2])
    assert _numbers(_list(clients, status="fixed")) == [numbers[1]]
    assert _numbers(_list(clients, status="in_progress")) == [numbers[2]]
    assert _numbers(_list(clients, status="open")) == [numbers[3], numbers[0]]
    assert _list(clients, status="closed").json()["total"] == 0


def test_the_list_can_be_filtered_by_priority(people):
    _app, clients, _ids = people
    low = _submit(clients[STAFF], title="A low one", priority="low")["request_number"]
    high = _submit(clients[STAFF], title="A high one", priority="high")["request_number"]
    assert _numbers(_list(clients, priority="low")) == [low]
    assert _numbers(_list(clients, priority="high")) == [high]
    assert _list(clients, priority="medium").json()["total"] == 0


def test_dates_are_whole_days_and_both_ends_are_included(people, owner_engine):
    _app, clients, _ids = people
    one, two, three = (_submit(clients[STAFF], title=f"Fault {n}")["request_number"] for n in range(3))
    for number, moment in ((one, "2026-12-01 10:00:00+00"), (two, "2026-12-10 23:59:59+00"), (three, "2026-12-11 00:00:00+00")):
        _sql(owner_engine, "UPDATE maintenance_requests SET created_at = :t WHERE request_number = :n", t=moment, n=number)
    assert _numbers(_list(clients, sent_from="2026-12-10")) == [three, two]
    assert _numbers(_list(clients, sent_to="2026-12-10")) == [two, one]
    assert _numbers(_list(clients, sent_from="2026-12-10", sent_to="2026-12-10")) == [two]
    reversed_dates = _list(clients, sent_from="2026-12-11", sent_to="2026-12-10")
    assert reversed_dates.status_code == 422
    assert reversed_dates.json()["detail"][0]["field"] == "sent_from"


def test_filters_work_together(people, owner_engine):
    _app, clients, _ids = people
    wanted = _submit(clients[STAFF], title="Wanted", priority="high")["request_number"]
    _submit(clients[STAFF], title="Wrong priority", priority="low")
    other = _submit(clients[STAFF], title="Wrong status", priority="high")["request_number"]
    _sql(owner_engine, "UPDATE maintenance_requests SET status = 'fixed' WHERE request_number = :n", n=other)
    assert _numbers(_list(clients, status="open", priority="high")) == [wanted]
    assert _numbers(_list(clients, status="open", priority="high", q="wanted")) == [wanted]
    assert _list(clients, status="open", priority="high", q="status").json()["total"] == 0


def test_search_finds_words_in_the_title_description_location_and_reporter_name_in_any_case(people):
    _app, clients, _ids = people
    title = _submit(clients[STAFF], title="Noisy generator", description="It runs at night time only.", location="Shed")
    description = _submit(clients[STAFF], title="Something odd", description="There is a grinding sound.", location="Shed")
    location = _submit(clients[OTHER], title="Another fault", description="It leaks quite a lot.", location="Hatchery roof")
    assert _numbers(_list(clients, q="GENERATOR")) == [title["request_number"]]
    assert _numbers(_list(clients, q="grinding")) == [description["request_number"]]
    assert _numbers(_list(clients, q="hatchery")) == [location["request_number"]]
    assert _numbers(_list(clients, q="yaw")) == [location["request_number"]]  # the reporter's name
    assert _list(clients, q="nothing like this").json()["total"] == 0


def test_every_word_must_be_found_and_a_number_finds_that_request(people):
    _app, clients, _ids = people
    words = "Some words without any digits in them."  # so that a number in the search can only mean a request number
    both = _submit(clients[STAFF], title="Pump noise", description=words, location="Hatchery")["request_number"]
    _submit(clients[STAFF], title="Pump leak", description=words, location="Feed store")
    assert _numbers(_list(clients, q="pump hatchery")) == [both]
    assert _list(clients, q="pump hatchery roof").json()["total"] == 0
    assert _numbers(_list(clients, q=str(both))) == [both]
    assert _list(clients, q="999999").json()["total"] == 0


def test_percent_and_underscore_in_a_search_mean_exactly_themselves(people):
    _app, clients, _ids = people
    special = _submit(clients[STAFF], title="Gauge shows 100% full", location="Tank_2")["request_number"]
    _submit(clients[STAFF], title="An ordinary fault")
    assert _numbers(_list(clients, q="%")) == [special]
    assert _numbers(_list(clients, q="_")) == [special]
    assert _numbers(_list(clients, q="100%")) == [special]


def test_the_list_can_be_sorted_oldest_first_or_by_priority(people, owner_engine):
    _app, clients, _ids = people
    low = _submit(clients[STAFF], title="Low one", priority="low")["request_number"]
    high = _submit(clients[STAFF], title="High one", priority="high")["request_number"]
    medium = _submit(clients[STAFF], title="Medium one", priority="medium")["request_number"]
    high2 = _submit(clients[STAFF], title="Another high one", priority="high")["request_number"]
    assert _numbers(_list(clients)) == [high2, medium, high, low]
    assert _numbers(_list(clients, sort="oldest")) == [low, high, medium, high2]
    assert _numbers(_list(clients, sort="priority")) == [high2, high, medium, low]  # high first, newest first within


def test_pages_hold_twenty_five_and_a_page_beyond_the_last_shows_the_last(people, owner_engine):
    _app, clients, ids = people
    _seed(owner_engine, ids[STAFF], 60)
    first = _list(clients).json()
    assert (len(first["requests"]), first["total"], first["pages"], first["page"]) == (25, 60, 3, 1)
    assert first["requests"][0]["title"] == "Report 60"  # the newest
    second = _list(clients, page=2).json()
    third = _list(clients, page=3).json()
    assert (len(second["requests"]), len(third["requests"])) == (25, 10)
    every = [row["request_number"] for page in (first, second, third) for row in page["requests"]]
    assert len(set(every)) == 60
    beyond = _list(clients, page=99).json()
    assert (beyond["page"], len(beyond["requests"])) == (3, 10)
    assert _list(clients, page=0).status_code == 422


def test_rows_show_the_photo_count_the_first_photo_and_whether_it_was_changed(people):
    _app, clients, _ids = people
    report = _submit(clients[STAFF], title="With photos", priority="low")
    headers = {"X-CSRF-Token": _csrf(clients[STAFF]), "Content-Type": "image/jpeg"}
    photo = clients[STAFF].post(f"/api/requests/{report['request_id']}/photos", content=_jpeg(), headers=headers).json()
    clients[STAFF].post(f"/api/requests/{report['request_id']}/photos", content=_jpeg(), headers=headers)
    clients[STAFF].put(
        f"/api/requests/{report['request_id']}",
        json={**GOOD, "title": "With photos", "priority": "medium"},
        headers={"X-CSRF-Token": headers["X-CSRF-Token"]},
    )
    plain = _submit(clients[OTHER], title="Plain report")
    rows = {row["title"]: row for row in _list(clients).json()["requests"]}
    assert (rows["With photos"]["photo_count"], rows["With photos"]["first_photo_id"]) == (2, photo["photo_id"])
    assert (rows["With photos"]["edited"], rows["With photos"]["priority"]) == (True, "medium")
    assert (rows["Plain report"]["photo_count"], rows["Plain report"]["first_photo_id"], rows["Plain report"]["edited"]) == (0, None, False)
    assert rows["Plain report"]["request_id"] == plain["request_id"]


def test_unknown_filter_values_are_refused(people):
    _app, clients, _ids = people
    for params in ({"status": "sleeping"}, {"priority": "urgent"}, {"sort": "random"}, {"sent_from": "yesterday"}, {"q": "x" * 201}):
        assert _list(clients, **params).status_code == 422, params


def test_five_thousand_reports_are_listed_searched_and_sorted_quickly(people, owner_engine):
    _app, clients, ids = people
    _sql(
        owner_engine,
        "INSERT INTO maintenance_requests (reporter_id, title, description, location, priority, status, created_at) "
        "SELECT :r, 'Report ' || i, 'A description that is long enough ' || i, "
        "CASE WHEN i % 7 = 0 THEN 'Hatchery' ELSE 'Pond ' || (i % 12) END, "
        "(ARRAY['low', 'medium', 'high'])[1 + i % 3], "
        "(ARRAY['open', 'in_progress', 'fixed', 'completed', 'closed'])[1 + i % 5], "
        "now() - make_interval(mins => i) FROM generate_series(1, 5000) AS i",
        r=ids[STAFF],
    )
    started = time.perf_counter()
    default = _list(clients).json()
    by_priority = _list(clients, sort="priority", page=100).json()
    searched = _list(clients, q="hatchery").json()
    filtered = _list(clients, status="open", priority="high", sent_from="2020-01-01").json()
    elapsed = time.perf_counter() - started
    assert (default["total"], default["pages"], len(default["requests"])) == (5000, 200, 25)
    assert by_priority["page"] == 100 and len(by_priority["requests"]) == 25
    assert searched["total"] == 5000 // 7
    assert filtered["total"] > 0
    assert elapsed < 3.0  # four pages, all together, well inside the design target of three seconds for one page