"""The rules of the dashboard's list: searching, dates and pages (requirements FR17, FR18).
Pure code with no database, so it is easy to test."""
import math
from datetime import date, datetime, time, timedelta, timezone

PAGE_SIZE = 25
MAX_WORDS = 5          # a search uses at most this many words
MAX_WORD_LENGTH = 50


def escape_like(term: str) -> str:
    """Searching for "%" or "_" must find those characters, not act as wildcards."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search_words(query: str) -> list[str]:
    """The words of a search. Every word must be found somewhere in a report for it to be listed."""
    return [word[:MAX_WORD_LENGTH] for word in query.split()[:MAX_WORDS]]


def page_window(total: int, page: int, size: int = PAGE_SIZE) -> tuple[int, int, int]:
    """(the page to show, how many pages there are, how many reports to skip).

    A page beyond the last one shows the last one, so a narrower search never leaves a person on an empty page."""
    pages = max(1, math.ceil(total / size))
    shown = min(max(page, 1), pages)
    return shown, pages, (shown - 1) * size


def day_range(sent_from: date | None, sent_to: date | None) -> tuple[datetime | None, datetime | None]:
    """Whole days, in UTC: from the start of the first day up to, but not including, the day after the last."""
    start = datetime.combine(sent_from, time.min, tzinfo=timezone.utc) if sent_from else None
    end = None
    if sent_to:
        try:
            end = datetime.combine(sent_to + timedelta(days=1), time.min, tzinfo=timezone.utc)
        except OverflowError:  # the very last day there is: nothing can come after it
            end = None
    return start, end