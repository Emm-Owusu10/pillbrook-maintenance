"""Notifications: who is told about a new report (requirement FR24)."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import MaintenanceRequest, Notification, User

NEW_REQUEST = "new_request"


def notify_new_request(db: Session, report: MaintenanceRequest) -> int:
    """Tell every active Facility Manager and Administrator about a new report, except the person who sent it.

    Returns how many people were told. The caller commits nothing: this commits its own work, so the report
    itself (already saved) can never be lost because of a problem here.
    """
    recipients = db.scalars(
        select(User.user_id).where(
            User.role.in_(("manager", "admin")),
            User.is_active.is_(True),
            User.user_id != report.reporter_id,
        )
    ).all()
    for recipient_id in recipients:
        db.add(
            Notification(
                recipient_id=recipient_id,
                request_id=report.request_id,
                actor_id=report.reporter_id,
                event_type=NEW_REQUEST,
            )
        )
    db.commit()
    return len(recipients)