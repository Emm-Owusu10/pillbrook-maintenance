"""A limit on how many photos one person may upload in an hour, kept in memory (one application process)."""
import threading
import uuid
from datetime import datetime, timedelta

from .request_rules import rate_limit_wait

UPLOADS_PER_HOUR = 30
WINDOW = timedelta(hours=1)


class UploadLimiter:
    def __init__(self, limit: int = UPLOADS_PER_HOUR, window: timedelta = WINDOW):
        self.limit = limit
        self.window = window
        self._times: dict[uuid.UUID, list[datetime]] = {}
        self._lock = threading.Lock()

    def check(self, user_id: uuid.UUID, now: datetime) -> timedelta | None:
        """Record an attempt. Returns None if it is allowed, or how long the person must wait."""
        with self._lock:
            times = [t for t in self._times.get(user_id, []) if t > now - self.window]
            wait = rate_limit_wait(times, now, self.limit, self.window)
            if wait is None:
                times.append(now)
            if times:
                self._times[user_id] = times
            else:
                self._times.pop(user_id, None)
            return wait