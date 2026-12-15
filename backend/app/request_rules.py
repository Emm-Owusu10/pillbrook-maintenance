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


def rate_limit_wait(recent_times: list[datetime], now: datetime) -> timedelta | None:
    """None if another report is allowed; otherwise how long until one in the window ages out."""
    in_window = sorted(t for t in recent_times if t > now - RATE_WINDOW)
    if len(in_window) < RATE_LIMIT:
        return None
    return in_window[len(in_window) - RATE_LIMIT] + RATE_WINDOW - now