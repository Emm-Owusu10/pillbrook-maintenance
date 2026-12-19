"""Fault reports: sending one and opening one (requirements FR11, FR12, FR14, FR24, SR5)."""
import logging
import math
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from . import audit
from .access import Auth, require_permission
from .database import get_db
from .models import MaintenanceRequest
from .notifications import notify_new_request
from .permissions import Permission, has_permission
from .request_rules import (
    DUPLICATE_WINDOW,
    RATE_LIMIT,
    RATE_WINDOW,
    check_request,
    rate_limit_wait,
)
from .schemas import PhotoOut, ReporterOut, RequestIn, RequestOut

logger = logging.getLogger("pillbrook.requests")
router = APIRouter(prefix="/requests", tags=["requests"])

NOT_FOUND_MESSAGE = "There is no such request."  # the same words whether it does not exist or is not yours


def _out(row: MaintenanceRequest) -> RequestOut:
    return RequestOut(
        request_id=row.request_id,
        request_number=row.request_number,
        title=row.title,
        description=row.description,
        location=row.location,
        priority=row.priority,
        status=row.status,
        created_at=row.created_at,
        updated_at=row.updated_at,
        reporter=ReporterOut(user_id=row.reporter.user_id, name=row.reporter.name),
        photos=[PhotoOut.from_row(photo) for photo in row.photos],
    )


@router.post("", response_model=RequestOut, status_code=201)
def submit_request(
    body: RequestIn,
    db: Session = Depends(get_db),
    auth: Auth = Depends(require_permission(Permission.SUBMIT_REQUEST, changes_data=True)),
):
    """Save a fault report as Open. Every field is checked and every problem is named."""
    values, problems = check_request(body.title, body.description, body.location, body.priority)
    if problems:
        raise HTTPException(status_code=422, detail=problems)

    user_id = auth.user.user_id
    # One person's submissions are handled one at a time, so a double tap cannot slip two reports past
    # the checks below. The lock is released when this transaction ends.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"request:{user_id}"})

    now = datetime.now(timezone.utc)
    recent = list(
        db.scalars(
            select(MaintenanceRequest.created_at)
            .where(MaintenanceRequest.reporter_id == user_id, MaintenanceRequest.created_at > now - RATE_WINDOW)
            .order_by(MaintenanceRequest.created_at.desc())
            .limit(RATE_LIMIT)
        )
    )
    wait = rate_limit_wait(recent, now)
    if wait is not None:
        seconds = max(1, math.ceil(wait.total_seconds()))
        minutes = max(1, math.ceil(seconds / 60))
        raise HTTPException(
            status_code=429,
            detail=f"You have sent {RATE_LIMIT} reports in the last hour. Please try again in about {minutes} minutes.",
            headers={"Retry-After": str(seconds)},
        )

    duplicate = db.scalar(
        select(MaintenanceRequest)
        .where(
            MaintenanceRequest.reporter_id == user_id,
            MaintenanceRequest.created_at > now - DUPLICATE_WINDOW,
            MaintenanceRequest.title == values["title"],
            MaintenanceRequest.description == values["description"],
            MaintenanceRequest.location == values["location"],
            MaintenanceRequest.priority == values["priority"],
        )
        .order_by(MaintenanceRequest.created_at.desc())
        .limit(1)
    )
    if duplicate is not None:
        raise HTTPException(
            status_code=409,
            detail=f"You already sent this report a moment ago. It is Request {duplicate.request_number}.",
        )

    row = MaintenanceRequest(reporter_id=user_id, status="open", created_at=now, updated_at=now, **values)
    db.add(row)
    db.flush()
    db.refresh(row)  # brings back the request number the database gave it
    # The log says who reported and how urgent, never what was written.
    audit.record(
        db, audit.REQUEST_SUBMITTED, actor_id=user_id, target=f"Request {row.request_number}", detail=f"priority {row.priority}"
    )
    db.commit()  # the report is saved
    response = _out(row)

    # Only now are the Facility Managers and Administrators told. A problem here is logged and never loses the report.
    try:
        notify_new_request(db, row)
    except Exception:
        db.rollback()
        logger.exception("The notifications for Request %s could not be created", response.request_number)
    return response


@router.get("/{request_id}", response_model=RequestOut)
def get_request(
    request_id: uuid.UUID,
    db: Session = Depends(get_db),
    auth: Auth = Depends(require_permission(Permission.VIEW_OWN_REQUESTS)),
):
    """Open one report: your own, or any report if your role allows it. Someone else's looks like a missing one."""
    row = db.get(MaintenanceRequest, request_id)
    allowed = row is not None and (
        row.reporter_id == auth.user.user_id or has_permission(auth.user.role, Permission.VIEW_ALL_REQUESTS)
    )
    if not allowed:
        raise HTTPException(status_code=404, detail=NOT_FOUND_MESSAGE)
    return _out(row)