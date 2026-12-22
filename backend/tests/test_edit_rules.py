from datetime import datetime, timedelta, timezone

from app.request_rules import EDITABLE_FIELDS, MAX_EDITS, edit_blocked_reason, find_changes

NOW = datetime(2026, 12, 21, 9, 0, tzinfo=timezone.utc)
CURRENT = {"title": "Aerator stopped", "description": "It stopped this morning.", "location": "Pond 3", "priority": "high"}


def test_a_new_open_report_can_be_changed():
    assert edit_blocked_reason(NOW - timedelta(minutes=5), "open", NOW) is None
    assert edit_blocked_reason(NOW - timedelta(minutes=15), "open", NOW) is None


def test_it_cannot_be_changed_after_fifteen_minutes():
    assert edit_blocked_reason(NOW - timedelta(minutes=15, seconds=1), "open", NOW) == "window"


def test_it_cannot_be_changed_once_work_has_started_or_finished():
    for status in ("in_progress", "fixed", "completed", "closed"):
        assert edit_blocked_reason(NOW - timedelta(minutes=2), status, NOW) == "handled", status


def test_the_time_limit_is_reported_before_the_status_when_both_apply():
    assert edit_blocked_reason(NOW - timedelta(hours=2), "in_progress", NOW) == "window"


def test_only_what_differs_is_a_change_and_in_a_fixed_order():
    assert find_changes(CURRENT, dict(CURRENT)) == []
    assert find_changes(CURRENT, {**CURRENT, "priority": "low"}) == [{"field": "priority", "old": "high", "new": "low"}]
    several = find_changes(CURRENT, {**CURRENT, "priority": "low", "title": "Aerator stopped again"})
    assert [change["field"] for change in several] == ["title", "priority"]
    assert several[0] == {"field": "title", "old": "Aerator stopped", "new": "Aerator stopped again"}
    assert find_changes(CURRENT, {**CURRENT, "location": "pond 3"})[0]["field"] == "location"  # case matters


def test_the_fields_that_can_be_edited_and_the_most_edits():
    assert EDITABLE_FIELDS == ("title", "description", "location", "priority")
    assert MAX_EDITS == 10