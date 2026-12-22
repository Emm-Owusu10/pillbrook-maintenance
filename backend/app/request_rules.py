"""The rules for a fault report (requirements FR11, FR12). Pure code with no database, so it is easy to test."""
import unicodedata
from datetime import datetime, timedelta

TITLE_MIN, TITLE_MAX = 3, 100
DESCRIPTION_MIN, DESCRIPTION_MAX = 10, 2000
LOCATION_MIN, LOCATION_MAX = 1, 100
PRIORITIES = ("low", "medium", "high")

RATE_LIMIT = 20                       # reports one person may send...
RATE_WINDOW = timedelta(hours=1)      # ...in this time
DUPLICATE_WINDOW = timedelta(minutes=2)  # an identical report inside this time is refused

EDIT_WINDOW = timedelta(minutes=15)   # the reporter may change a report, and its photos, for this long
MAX_PHOTOS = 2                        # photos on one report
MAX_EDITS = 10                        # times one report may be changed
EDITABLE_FIELDS = ("title", "description", "location", "priority")


def _tidy(value: str) -> str:
    return unicodedata.normalize("NFC", value).strip()


def _has_control_characters(value: str, *, allow_line_breaks: bool = False) -> bool:
    for character in value:
        if unicodedata.category(character) == "Cc":
            if allow_line_breaks and character in "\n\t":
                continue
            return True
    return False


def check_request(title: str, description: str, location: str, priority: str):
    """Return (cleaned values, problems). Every problem is reported at once, each naming its field."""
    problems: list[dict[str, str]] = []

    title = _tidy(title)
    if not TITLE_MIN <= len(title) <= TITLE_MAX:
        problems.append({"field": "title", "message": f"Enter a title of {TITLE_MIN} to {TITLE_MAX} characters."})
    elif _has_control_characters(title):
        problems.append({"field": "title", "message": "The title cannot contain line breaks or control characters."})

    description = _tidy(description.replace("\r\n", "\n").replace("\r", "\n"))
    if not DESCRIPTION_MIN <= len(description) <= DESCRIPTION_MAX:
        problems.append(
            {
                "field": "description",
                "message": f"Describe the fault in {DESCRIPTION_MIN} to {DESCRIPTION_MAX:,} characters.",
            }
        )
    elif _has_control_characters(description, allow_line_breaks=True):
        problems.append({"field": "description", "message": "The description contains characters that cannot be used."})

    location = _tidy(location)
    if not LOCATION_MIN <= len(location) <= LOCATION_MAX:
        problems.append(
            {"field": "location", "message": f"Enter where the fault is ({LOCATION_MIN} to {LOCATION_MAX} characters)."}
        )
    elif _has_control_characters(location):
        problems.append({"field": "location", "message": "The location cannot contain line breaks or control characters."})

    priority = priority.strip().lower()
    if priority not in PRIORITIES:
        problems.append({"field": "priority", "message": "Choose a priority: Low, Medium or High."})

    return {"title": title, "description": description, "location": location, "priority": priority}, problems


def rate_limit_wait(
    recent_times: list[datetime], now: datetime, limit: int = RATE_LIMIT, window: timedelta = RATE_WINDOW
) -> timedelta | None:
    """None if another one is allowed; otherwise how long until one in the window ages out."""
    in_window = sorted(t for t in recent_times if t > now - window)
    if len(in_window) < limit:
        return None
    return in_window[len(in_window) - limit] + window - now


def edit_window_open(created_at: datetime, now: datetime) -> bool:
    """True while the reporter may still change the report and its photos."""
    return now - created_at <= EDIT_WINDOW



def edit_blocked_reason(created_at: datetime, status: str, now: datetime) -> str | None:
    """Why a report can no longer be changed, or None while it can.

    It can be changed only in the first fifteen minutes AND only while nobody has started work on it (status open).
    "window" is reported first if both apply.
    """
    if not edit_window_open(created_at, now):
        return "window"
    if status != "open":
        return "handled"
    return None


def find_changes(current: dict[str, str], updated: dict[str, str]) -> list[dict[str, str]]:
    """What differs between the stored report and the new values, in a fixed order of fields."""
    return [
        {"field": field, "old": current[field], "new": updated[field]}
        for field in EDITABLE_FIELDS
        if current[field] != updated[field]
    ]