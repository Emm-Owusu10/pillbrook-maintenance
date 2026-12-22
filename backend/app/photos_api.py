"""Photos on a fault report: adding, showing and removing them (requirement FR13, security rules for uploads)."""
import logging
import math
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from . import audit
from .access import Auth, require_permission
from .database import get_db
from .models import MaintenanceRequest, Photo
from .permissions import Permission, has_permission
from .photo_processing import MAX_UPLOAD_BYTES, PhotoRejected, process_photo
from .photo_store import PhotoStore, photo_keys
from .request_rules import MAX_PHOTOS, edit_blocked_reason
from .schemas import PhotoOut

logger = logging.getLogger("pillbrook.photos")
router = APIRouter(prefix="/requests/{request_id}/photos", tags=["photos"])

REPORT_NOT_FOUND = "There is no such request."  # the same words whether it does not exist or is not yours
PHOTO_NOT_FOUND = "There is no such photo."
UNAVAILABLE = "Photos are not available right now."
WINDOW_CLOSED = "Photos can be added or removed only in the 15 minutes after a report is sent."
HANDLED = "Photos can no longer be changed once work on the report has started."
FULL = "This report already has two photos."
TOO_LARGE = "The photo is larger than 10 MB."
NOT_SAVED = "The photo could not be saved. Please try again."

change_photos = require_permission(Permission.SUBMIT_REQUEST, changes_data=True)
see_photos = require_permission(Permission.VIEW_OWN_REQUESTS)


def _store(request: Request) -> PhotoStore:
    store = request.app.state.photo_store
    if store is None:
        raise HTTPException(status_code=503, detail=UNAVAILABLE)
    return store


def _own_open_report(db: Session, auth: Auth, request_id: uuid.UUID) -> MaintenanceRequest:
    """Only the person who sent the report may change its photos, and only in the first fifteen minutes."""
    report = db.get(MaintenanceRequest, request_id)
    if report is None or report.reporter_id != auth.user.user_id:
        raise HTTPException(status_code=404, detail=REPORT_NOT_FOUND)
    reason = edit_blocked_reason(report.created_at, report.status, datetime.now(timezone.utc))
    if reason == "window":
        raise HTTPException(status_code=403, detail=WINDOW_CLOSED)
    if reason == "handled":
        raise HTTPException(status_code=403, detail=HANDLED)
    return report


def _photo_count(db: Session, request_id: uuid.UUID) -> int:
    return len(db.scalars(select(Photo.photo_id).where(Photo.request_id == request_id)).all())


def _check_before_upload(db: Session, limiter, auth: Auth, request_id: uuid.UUID) -> None:
    """The cheap checks, made before the picture itself is received."""
    _own_open_report(db, auth, request_id)
    wait = limiter.check(auth.user.user_id, datetime.now(timezone.utc))
    if wait is not None:
        seconds = max(1, math.ceil(wait.total_seconds()))
        raise HTTPException(
            status_code=429,
            detail=f"You have added a lot of photos in the last hour. Please try again in about {max(1, math.ceil(seconds / 60))} minutes.",
            headers={"Retry-After": str(seconds)},
        )
    if _photo_count(db, request_id) >= MAX_PHOTOS:
        raise HTTPException(status_code=409, detail=FULL)


async def _read_body(request: Request) -> bytes:
    """The picture, read in pieces so that one that is too large is stopped as soon as it is known."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=TOO_LARGE)
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=TOO_LARGE)
        chunks.append(chunk)
    return b"".join(chunks)


def _save_photo(db: Session, store: PhotoStore, auth: Auth, request_id: uuid.UUID, data: bytes) -> PhotoOut:
    report = _own_open_report(db, auth, request_id)
    # One report's photos are handled one at a time, so two uploads at once cannot both take the last place.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"photos:{request_id}"})
    taken = set(db.scalars(select(Photo.slot).where(Photo.request_id == request_id)).all())
    free = [slot for slot in range(1, MAX_PHOTOS + 1) if slot not in taken]
    if not free:
        raise HTTPException(status_code=409, detail=FULL)

    try:
        processed = process_photo(data)
    except PhotoRejected as problem:
        raise HTTPException(status_code=422, detail=[{"field": "photo", "message": str(problem)}]) from None

    photo_id = uuid.uuid4()
    keys = photo_keys(photo_id)
    try:
        store.save(keys.full, processed.full)
        store.save(keys.thumbnail, processed.thumbnail)
        row = Photo(
            photo_id=photo_id,
            request_id=request_id,
            uploaded_by=auth.user.user_id,
            slot=free[0],
            width=processed.width,
            height=processed.height,
            size_bytes=len(processed.full),
            created_at=datetime.now(timezone.utc),
        )
        db.add(row)
        db.flush()
        audit.record(
            db,
            audit.PHOTO_ADDED,
            actor_id=auth.user.user_id,
            target=f"Request {report.request_number}",
            detail=f"photo {row.slot}",
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        _forget_files(store, keys)
        raise HTTPException(status_code=409, detail=FULL) from None
    except Exception:
        db.rollback()
        _forget_files(store, keys)
        logger.exception("A photo for Request %s could not be saved", report.request_number)
        raise HTTPException(status_code=503, detail=NOT_SAVED) from None
    return PhotoOut.from_row(row)


def _forget_files(store: PhotoStore, keys) -> None:
    for key in (keys.full, keys.thumbnail):
        try:
            store.delete(key)
        except OSError:
            logger.warning("A photo file could not be removed")


@router.post("", response_model=PhotoOut, status_code=201)
async def add_photo(
    request_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    auth: Auth = Depends(change_photos),
):
    """Add one photo. The picture itself is the body of the request, not a form."""
    store = _store(request)
    await run_in_threadpool(_check_before_upload, db, request.app.state.photo_limiter, auth, request_id)
    data = await _read_body(request)
    return await run_in_threadpool(_save_photo, db, store, auth, request_id, data)


@router.delete("/{photo_id}", status_code=204)
def remove_photo(
    request_id: uuid.UUID,
    photo_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    auth: Auth = Depends(change_photos),
):
    store = _store(request)
    report = _own_open_report(db, auth, request_id)
    row = db.scalar(select(Photo).where(Photo.photo_id == photo_id, Photo.request_id == request_id))
    if row is None:
        raise HTTPException(status_code=404, detail=PHOTO_NOT_FOUND)
    slot, keys = row.slot, photo_keys(row.photo_id)
    db.delete(row)
    audit.record(
        db, audit.PHOTO_REMOVED, actor_id=auth.user.user_id, target=f"Request {report.request_number}", detail=f"photo {slot}"
    )
    db.commit()
    _forget_files(store, keys)


def _serve(request: Request, db: Session, auth: Auth, request_id: uuid.UUID, photo_id: uuid.UUID, thumbnail: bool):
    store = _store(request)
    report = db.get(MaintenanceRequest, request_id)
    visible = report is not None and (
        report.reporter_id == auth.user.user_id or has_permission(auth.user.role, Permission.VIEW_ALL_REQUESTS)
    )
    row = db.scalar(select(Photo).where(Photo.photo_id == photo_id, Photo.request_id == request_id)) if visible else None
    if row is None:
        raise HTTPException(status_code=404, detail=PHOTO_NOT_FOUND)
    keys = photo_keys(row.photo_id)
    try:
        data = store.read(keys.thumbnail if thumbnail else keys.full)
    except FileNotFoundError:
        logger.error("The file for a photo on Request %s is missing", report.request_number)
        raise HTTPException(status_code=404, detail=PHOTO_NOT_FOUND) from None
    name = f"request-{report.request_number}-photo-{row.slot}{'-thumbnail' if thumbnail else ''}.jpg"
    return Response(
        content=data,
        media_type="image/jpeg",
        headers={
            "Content-Disposition": f'inline; filename="{name}"',
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Security-Policy": "default-src 'none'",
            "Cache-Control": "private, max-age=3600",  # a photo never changes, but only its owner's browser may keep it
        },
    )


@router.get("/{photo_id}")
def get_photo(
    request_id: uuid.UUID,
    photo_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    auth: Auth = Depends(see_photos),
):
    return _serve(request, db, auth, request_id, photo_id, thumbnail=False)


@router.get("/{photo_id}/thumbnail")
def get_thumbnail(
    request_id: uuid.UUID,
    photo_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    auth: Auth = Depends(see_photos),
):
    return _serve(request, db, auth, request_id, photo_id, thumbnail=True)