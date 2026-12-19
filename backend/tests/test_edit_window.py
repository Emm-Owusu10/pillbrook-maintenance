from datetime import datetime, timedelta, timezone

from app.request_rules import EDIT_WINDOW, MAX_PHOTOS, edit_window_open, rate_limit_wait

NOW = datetime(2026, 12, 18, 9, 0, tzinfo=timezone.utc)


def test_a_report_can_be_changed_for_fifteen_minutes_and_not_after():
    assert EDIT_WINDOW == timedelta(minutes=15)
    assert edit_window_open(NOW - timedelta(minutes=14, seconds=59), NOW) is True
    assert edit_window_open(NOW - timedelta(minutes=15), NOW) is True
    assert edit_window_open(NOW - timedelta(minutes=15, seconds=1), NOW) is False


def test_a_report_has_room_for_two_photos():
    assert MAX_PHOTOS == 2


def test_the_waiting_time_works_for_any_limit_and_window():
    times = [NOW - timedelta(minutes=m) for m in (1, 2)]
    assert rate_limit_wait(times, NOW, limit=3, window=timedelta(minutes=10)) is None
    assert rate_limit_wait(times, NOW, limit=2, window=timedelta(minutes=10)) == timedelta(minutes=8)