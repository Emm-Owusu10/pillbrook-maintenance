"""A person's own notifications: the list, the unread count, and marking them read (requirement FR27)."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, joinedload

from .access import Auth, require_permission
from .database import get_db
from .models import Notification
from .notification_text import new_request_message
from .notifications import NEW_REQUEST
from .permissions import Permission
from .schemas import NotificationListOut, NotificationOut, NotifiedRequestOut, UnreadCountOut

router = APIRouter(prefix="/notifications", tags=["notifications"])

LIST_LIMIT = 50  # the latest fifty; older ones stay in the database (retention is decision SR15)
NOT_FOUND_MESSAGE = "There is no such notification."  # the same words whether it does not exist or is not yours

see_own = require_permission(Permission.VIEW_OWN_NOTIFICATIONS)
change_own = require_permission(Permission.VIEW_OWN_NOTIFICATIONS, changes_data=True)


def _message(row: Notification) -> str:
    # Built now, from the current report, so the words always match it.
    if row.event_type == NEW_REQUEST:
        return new_request_message(row.actor.name if row.actor else None, row.request.priority, row.request.title)
    return "Something happened to a report."


def _item(row: Notification) -> NotificationOut:
    return NotificationOut(
        notification_id=row.notification_id,
        event_type=row.event_type,
        message=_message(row),
        created_at=row.created_at,
        read=row.read_at is not None,
        request=NotifiedRequestOut(
            request_id=row.request.request_id,
            request_number=row.request.request_number,
            title=row.request.title,
            priority=row.request.priority,
            status=row.request.status,
        ),
    )


def _unread(db: Session, user_id: uuid.UUID) -> int:
    return db.scalar(
        select(func.count()).select_from(Notification).where(
            Notification.recipient_id == user_id, Notification.read_at.is_(None)
        )
    )


@router.get("", response_model=NotificationListOut)
def list_notifications(db: Session = Depends(get_db), auth: Auth = Depends(see_own)):
    rows = db.scalars(
        select(Notification)
        .where(Notification.recipient_id == auth.user.user_id)
        .options(joinedload(Notification.request), joinedload(Notification.actor))
        .order_by(Notification.created_at.desc(), Notification.notification_id)
        .limit(LIST_LIMIT)
    ).all()
    return NotificationListOut(notifications=[_item(row) for row in rows], unread_count=_unread(db, auth.user.user_id))


@router.get("/unread-count", response_model=UnreadCountOut)
def unread_count(db: Session = Depends(get_db), auth: Auth = Depends(see_own)):
    """One small number, asked for every minute by the bell in the header."""
    return UnreadCountOut(unread_count=_unread(db, auth.user.user_id))


@router.post("/read-all", status_code=204)
def mark_all_read(db: Session = Depends(get_db), auth: Auth = Depends(change_own)):
    db.execute(
        update(Notification)
        .where(Notification.recipient_id == auth.user.user_id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(timezone.utc))
    )
    db.commit()


@router.post("/{notification_id}/read", status_code=204)
def mark_read(notification_id: uuid.UUID, db: Session = Depends(get_db), auth: Auth = Depends(change_own)):
    row = db.scalar(
        select(Notification).where(
            Notification.notification_id == notification_id, Notification.recipient_id == auth.user.user_id
        )
    )
    if row is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND_MESSAGE)
    if row.read_at is None:  # marking it again changes nothing
        row.read_at = datetime.now(timezone.utc)
        db.commit()