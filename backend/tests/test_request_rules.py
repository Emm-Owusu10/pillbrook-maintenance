from datetime import datetime, timedelta, timezone

from app.request_rules import (
    DESCRIPTION_MAX,
    RATE_LIMIT,
    RATE_WINDOW,
    check_request,
    rate_limit_wait,
)

GOOD = ("Aerator stopped in pond 3", "The aerator on the north side stopped this morning.", "Pond 3, north side", "high")
NOW = datetime(2026, 12, 12, 9, 0, tzinfo=timezone.utc)


def _problems(*args):
    return {problem["field"]: problem["message"] for problem in check_request(*args)[1]}


def test_a_good_report_passes_and_is_cleaned():
    values, problems = check_request("  Aerator stopped in pond 3 ", GOOD[1], " Pond 3 ", "  HIGH ")
    assert problems == []
    assert values == {
        "title": "Aerator stopped in pond 3",
        "description": GOOD[1],
        "location": "Pond 3",
        "priority": "high",
    }


def test_the_title_must_be_three_to_a_hundred_characters():
    assert "title" in _problems("ab", *GOOD[1:])
    assert "title" not in _problems("abc", *GOOD[1:])
    assert "title" not in _problems("t" * 100, *GOOD[1:])
    assert _problems("t" * 101, *GOOD[1:])["title"] == "Enter a title of 3 to 100 characters."
    assert "title" in _problems("   ", *GOOD[1:])


def test_the_description_must_be_ten_to_two_thousand_characters():
    assert "description" in _problems(GOOD[0], "too short", *GOOD[2:])
    assert "description" not in _problems(GOOD[0], "d" * 10, *GOOD[2:])
    assert "description" not in _problems(GOOD[0], "d" * DESCRIPTION_MAX, *GOOD[2:])
    assert _problems(GOOD[0], "d" * (DESCRIPTION_MAX + 1), *GOOD[2:])["description"] == (
        "Describe the fault in 10 to 2,000 characters."
    )


def test_the_location_must_be_one_to_a_hundred_characters():
    assert "location" in _problems(GOOD[0], GOOD[1], "   ", GOOD[3])
    assert "location" not in _problems(GOOD[0], GOOD[1], "x", GOOD[3])
    assert "location" in _problems(GOOD[0], GOOD[1], "x" * 101, GOOD[3])


def test_the_priority_must_be_low_medium_or_high_in_any_case():
    for allowed in ("low", "Medium", " HIGH "):
        assert "priority" not in _problems(*GOOD[:3], allowed)
    for refused in ("urgent", "", "none", "highest"):
        assert _problems(*GOOD[:3], refused)["priority"] == "Choose a priority: Low, Medium or High."


def test_line_breaks_are_refused_in_the_title_and_location_but_kept_in_the_description():
    assert "title" in _problems("Broken\npump", *GOOD[1:])
    assert "location" in _problems(GOOD[0], GOOD[1], "Pond\r\n3", GOOD[3])
    values, problems = check_request(GOOD[0], "First line of the fault.\r\nSecond line.\tIndented.", GOOD[2], GOOD[3])
    assert problems == []
    assert values["description"] == "First line of the fault.\nSecond line.\tIndented."


def test_other_control_characters_are_refused_everywhere():
    assert "title" in _problems("Broken\x00pump", *GOOD[1:])
    assert "description" in _problems(GOOD[0], "A description with a \x07 bell in it.", *GOOD[2:])
    assert "location" in _problems(GOOD[0], GOOD[1], "Pond\x1b3", GOOD[3])


def test_every_problem_is_reported_at_once_with_its_field():
    _values, problems = check_request("", "short", "", "urgent")
    assert [problem["field"] for problem in problems] == ["title", "description", "location", "priority"]


def test_accented_letters_are_stored_in_their_composed_form_and_counted_once():
    values, problems = check_request("Caf\u0065\u0301 pump", GOOD[1], GOOD[2], GOOD[3])
    assert problems == []
    assert values["title"] == "Caf\u00e9 pump"


def test_twenty_reports_an_hour_and_then_the_wait_until_one_ages_out():
    assert RATE_LIMIT == 20 and RATE_WINDOW == timedelta(hours=1)
    nineteen = [NOW - timedelta(minutes=m) for m in range(19)]
    assert rate_limit_wait(nineteen, NOW) is None
    twenty = [NOW - timedelta(minutes=m) for m in range(20)]
    assert rate_limit_wait(twenty, NOW) == timedelta(minutes=41)  # the oldest is 19 minutes old
    assert rate_limit_wait(twenty + [NOW - timedelta(minutes=70)], NOW) == timedelta(minutes=41)  # old ones do not count