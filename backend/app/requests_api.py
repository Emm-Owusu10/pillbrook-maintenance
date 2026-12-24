"""Fault reports: sending, opening, listing and changing them (requirements FR11 to FR16, FR24, SR5)."""
import logging
import math
import uuid
from typing import Literal
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, func, or_, select, text
from sqlalchemy.orm import Session, contains_eager, joinedload, selectinload

from . import audit
from .access import Auth, require_permission
from .database import get_db
from .dashboard_rules import PAGE_SIZE, day_range, escape_like, page_window, search_words
from .models import MaintenanceRequest, RequestEdit, User
from .notifications import notify_new_request
from .permissions import Permission, has_permission
from .request_rules import (
    DUPLICATE_WINDOW,
    MAX_EDITS,
    RATE_LIMIT,
    RATE_WINDOW,
    check_request,
    edit_blocked_reason,
    find_changes,
    rate_limit_wait,
)
from .schemas import (
    ChangeOut,
    EditOut,
    MyRequestOut,
    MyRequestsOut,
    PhotoOut,
    ReporterOut,
    RequestIn,
    RequestListOut,
    RequestOut,
    RequestRowOut
    
    
)

logger = logging.getLogger("pillbrook.requests")
router = APIRouter(prefix="/requests", tags=["requests"])

NOT_FOUND_MESSAGE = "There is no such request."  # the same words whether it does not exist or is not yours
EDIT_WINDOW_CLOSED = "A report can be changed only in the 15 minutes after it is sent."
EDIT_HANDLED = "A report can no longer be changed once work on it has started."
TOO_MANY_EDITS = "This report has already been changed as many times as it can be."
MINE_LIMIT = 100  # the latest hundred of a person's own reports

see_own = require_permission(Permission.VIEW_OWN_REQUESTS)
see_all = require_permission(Permission.VIEW_ALL_REQUESTS)

Status = Literal["open", "in_progress", "fixed", "completed", "closed"]
Priority = Literal["low", "medium", "high"]
Sort = Literal["newest", "oldest", "priority"]


def _out(db: Session, row: MaintenanceRequest, *, history: bool) -> RequestOut:
    """The report as shown. The history of changes is for Facility Managers and Administrators only; everyone
    who can see the report can see when it was last changed."""
    edits = db.scalars(
        select(RequestEdit)
        .where(RequestEdit.request_id == row.request_id)
        .options(joinedload(RequestEdit.editor))
        .order_by(RequestEdit.created_at)
    ).all()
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
        edited_at=edits[-1].created_at if edits else None,
        edits=[
            EditOut(
                edited_at=edit.created_at,
                editor=edit.editor.name,
                changes=[ChangeOut(**change) for change in edit.changes],
            )
            for edit in edits
        ]
        if history
        else [],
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
    response = _out(db, row, history=False)

    # Only now are the Facility Managers and Administrators told. A problem here is logged and never loses the report.
    try:
        notify_new_request(db, row)
    except Exception:
        db.rollback()
        logger.exception("The notifications for Request %s could not be created", response.request_number)
    return response

@router.get("", response_model=RequestListOut)
def list_requests(
    q: str = Query("", max_length=200),
    status: Status | None = None,
    priority: Priority | None = None,
    sent_from: date | None = None,
    sent_to: date | None = None,
    sort: Sort = "newest",
    page: int = Query(1, ge=1, le=100000),
    db: Session = Depends(get_db),
    auth: Auth = Depends(see_all),
):
    """Everyone's reports, for the dashboard of the Facility Manager and the Administrator (requirements FR17, FR18).

    Filtered, searched, sorted and cut into pages here on the server, so the browser only ever receives one page."""
    if sent_from and sent_to and sent_from > sent_to:
        raise HTTPException(
            status_code=422,
            detail=[{"field": "sent_from", "message": "The first date must not be after the last date."}],
        )

    conditions = []
    if status:
        conditions.append(MaintenanceRequest.status == status)
    if priority:
        conditions.append(MaintenanceRequest.priority == priority)
    start, end = day_range(sent_from, sent_to)
    if start:
        conditions.append(MaintenanceRequest.created_at >= start)
    if end:
        conditions.append(MaintenanceRequest.created_at < end)
    for word in search_words(q):  # every word must be found somewhere in the report
        pattern = f"%{escape_like(word)}%"
        found = [
            MaintenanceRequest.title.ilike(pattern, escape="\\"),
            MaintenanceRequest.description.ilike(pattern, escape="\\"),
            MaintenanceRequest.location.ilike(pattern, escape="\\"),
            User.name.ilike(pattern, escape="\\"),
        ]
        if word.isascii() and word.isdigit() and len(word) <= 9:
            found.append(MaintenanceRequest.request_number == int(word))  # a number also finds that request
        conditions.append(or_(*found))

    joined = MaintenanceRequest.reporter_id == User.user_id
    total = db.scalar(select(func.count()).select_from(MaintenanceRequest).join(User, joined).where(*conditions))
    shown, pages, offset = page_window(total, page)

    rank = case((MaintenanceRequest.priority == "high", 0), (MaintenanceRequest.priority == "medium", 1), else_=2)
    orders = {
        "newest": (MaintenanceRequest.created_at.desc(), MaintenanceRequest.request_number.desc()),
        "oldest": (MaintenanceRequest.created_at.asc(), MaintenanceRequest.request_number.asc()),
        "priority": (rank.asc(), MaintenanceRequest.created_at.desc(), MaintenanceRequest.request_number.desc()),
    }
    rows = db.scalars(
        select(MaintenanceRequest)
        .join(User, joined)
        .options(contains_eager(MaintenanceRequest.reporter), selectinload(MaintenanceRequest.photos))
        .where(*conditions)
        .order_by(*orders[sort])
        .offset(offset)
        .limit(PAGE_SIZE)
    ).all()
    edited = (
        set(db.scalars(select(RequestEdit.request_id).where(RequestEdit.request_id.in_([r.request_id for r in rows])).distinct()).all())
        if rows
        else set()
    )
    return RequestListOut(
        requests=[
            RequestRowOut(
                request_id=row.request_id,
                request_number=row.request_number,
                title=row.title,
                location=row.location,
                priority=row.priority,
                status=row.status,
                reporter_name=row.reporter.name,
                created_at=row.created_at,
                updated_at=row.updated_at,
                photo_count=len(row.photos),
                first_photo_id=row.photos[0].photo_id if row.photos else None,
                edited=row.request_id in edited,
            )
            for row in rows
        ],
        total=total,
        page=shown,
        pages=pages,
        page_size=PAGE_SIZE,
    )


# This comes before the route for one report, so that "mine" is not mistaken for a report identifier.
@router.get("/mine", response_model=MyRequestsOut)
def my_requests(db: Session = Depends(get_db), auth: Auth = Depends(see_own)):
    """The person's own reports, newest first (requirement FR16)."""
    mine = MaintenanceRequest.reporter_id == auth.user.user_id
    total = db.scalar(select(func.count()).select_from(MaintenanceRequest).where(mine))
    rows = db.scalars(
        select(MaintenanceRequest)
        .where(mine)
        .options(selectinload(MaintenanceRequest.photos))
        .order_by(MaintenanceRequest.created_at.desc(), MaintenanceRequest.request_number.desc())
        .limit(MINE_LIMIT)
    ).all()
    edited = (
        set(db.scalars(select(RequestEdit.request_id).where(RequestEdit.request_id.in_([r.request_id for r in rows])).distinct()).all())
        if rows
        else set()
    )
    return MyRequestsOut(
        requests=[
            MyRequestOut(
                request_id=row.request_id,
                request_number=row.request_number,
                title=row.title,
                priority=row.priority,
                status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                photo_count=len(row.photos),
                first_photo_id=row.photos[0].photo_id if row.photos else None,
                edited=row.request_id in edited,
            )
            for row in rows
        ],
        total=total,
    )


@router.get("/{request_id}", response_model=RequestOut)
def get_request(request_id: uuid.UUID, db: Session = Depends(get_db), auth: Auth = Depends(see_own)):
    """Open one report: your own, or any report if your role allows it. Someone else's looks like a missing one."""
    row = db.get(MaintenanceRequest, request_id)
    sees_all = has_permission(auth.user.role, Permission.VIEW_ALL_REQUESTS)
    allowed = row is not None and (row.reporter_id == auth.user.user_id or sees_all)
    if not allowed:
        raise HTTPException(status_code=404, detail=NOT_FOUND_MESSAGE)
    return _out(db, row, history=sees_all)


@router.put("/{request_id}", response_model=RequestOut)
def edit_request(
    request_id: uuid.UUID,
    body: RequestIn,
    db: Session = Depends(get_db),
    auth: Auth = Depends(require_permission(Permission.SUBMIT_REQUEST, changes_data=True)),
):
    """Change a report (requirement FR15): only by the person who sent it, only in the first fifteen minutes, and only
    while nobody has started work on it. Every change is recorded with what it was and what it became."""
    # The row is locked, so a change cannot slip in at the very moment work on the report starts.
    row = db.scalar(select(MaintenanceRequest).where(MaintenanceRequest.request_id == request_id).with_for_update())
    if row is None or row.reporter_id != auth.user.user_id:
        raise HTTPException(status_code=404, detail=NOT_FOUND_MESSAGE)
    now = datetime.now(timezone.utc)
    reason = edit_blocked_reason(row.created_at, row.status, now)
    if reason == "window":
        raise HTTPException(status_code=403, detail=EDIT_WINDOW_CLOSED)
    if reason == "handled":
        raise HTTPException(status_code=403, detail=EDIT_HANDLED)

    values, problems = check_request(body.title, body.description, body.location, body.priority)
    if problems:
        raise HTTPException(status_code=422, detail=problems)

    current = {"title": row.title, "description": row.description, "location": row.location, "priority": row.priority}
    changes = find_changes(current, values)
    if changes:  # nothing different means nothing to record
        so_far = db.scalar(select(func.count()).select_from(RequestEdit).where(RequestEdit.request_id == request_id))
        if so_far >= MAX_EDITS:
            raise HTTPException(status_code=409, detail=TOO_MANY_EDITS)
        for change in changes:
            setattr(row, change["field"], change["new"])
        row.updated_at = now
        db.add(RequestEdit(request_id=request_id, editor_id=auth.user.user_id, changes=changes, created_at=now))
        # The log says which fields changed, never what they said.
        audit.record(
            db,
            audit.REQUEST_EDITED,
            actor_id=auth.user.user_id,
            target=f"Request {row.request_number}",
            detail=", ".join(sorted(change["field"] for change in changes)),
        )
        db.commit()
    return _out(db, row, history=False)