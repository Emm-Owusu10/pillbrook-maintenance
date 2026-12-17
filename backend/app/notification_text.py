"""The words of a notification. Pure code with no database, so the wording is easy to test."""

PRIORITY_WORDS = {"low": "Low", "medium": "Medium", "high": "High"}


def new_request_message(actor_name: str | None, priority: str, title: str) -> str:
    who = actor_name or "Someone"
    return f"{who} reported a {PRIORITY_WORDS.get(priority, priority)} priority fault: {title}"