from datetime import date, datetime, timezone

from app.dashboard_rules import (
    MAX_WORD_LENGTH,
    MAX_WORDS,
    PAGE_SIZE,
    day_range,
    escape_like,
    page_window,
    search_words,
)


def test_a_search_is_split_into_words_on_any_spacing():
    assert search_words("") == []
    assert search_words("   ") == []
    assert search_words("pump") == ["pump"]
    assert search_words("  pump \t hatchery\n noise ") == ["pump", "hatchery", "noise"]


def test_a_search_uses_at_most_five_words_each_of_a_sensible_length():
    assert MAX_WORDS == 5
    assert search_words("a b c d e f g") == ["a", "b", "c", "d", "e"]
    assert search_words("x" * 500) == ["x" * MAX_WORD_LENGTH]


def test_wildcard_characters_in_a_search_are_taken_literally():
    assert escape_like("100%") == "100\\%"
    assert escape_like("pond_3") == "pond\\_3"
    assert escape_like("a\\b") == "a\\\\b"
    assert escape_like("plain") == "plain"


def test_pages_hold_twenty_five_reports_and_the_count_of_pages_rounds_up():
    assert PAGE_SIZE == 25
    assert page_window(0, 1) == (1, 1, 0)
    assert page_window(25, 1) == (1, 1, 0)
    assert page_window(26, 1) == (1, 2, 0)
    assert page_window(132, 1) == (1, 6, 0)
    assert page_window(132, 6) == (6, 6, 125)


def test_a_page_beyond_the_last_shows_the_last_and_a_page_below_one_shows_the_first():
    assert page_window(60, 99) == (3, 3, 50)
    assert page_window(0, 5) == (1, 1, 0)
    assert page_window(60, 0) == (1, 3, 0)
    assert page_window(60, -4) == (1, 3, 0)


def test_whole_days_are_counted_from_midnight_and_the_last_day_is_included():
    start, end = day_range(date(2026, 12, 10), date(2026, 12, 10))
    assert start == datetime(2026, 12, 10, 0, 0, tzinfo=timezone.utc)
    assert end == datetime(2026, 12, 11, 0, 0, tzinfo=timezone.utc)  # a report at 23:59:59 on the 10th is inside


def test_either_end_of_the_dates_may_be_left_out():
    assert day_range(None, None) == (None, None)
    start, end = day_range(date(2026, 12, 1), None)
    assert start == datetime(2026, 12, 1, tzinfo=timezone.utc) and end is None
    start, end = day_range(None, date(2026, 12, 31))
    assert start is None and end == datetime(2027, 1, 1, tzinfo=timezone.utc)


def test_the_last_day_there_is_does_not_break_the_dates():
    assert day_range(None, date.max) == (None, None)