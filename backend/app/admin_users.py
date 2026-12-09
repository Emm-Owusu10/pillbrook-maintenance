"""Administrator functions on other people's accounts (requirements FR8, FR9)."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from . import account_security, audit
from .access import Auth, require_permission
from .account_rules import other_active_admins
from .database import get_db
from .emails import normalise_email
from .models import User
from .permissions import Permission
from .schemas import AdminResetIn, RoleIn, TemporaryPasswordOut, UserListOut, UserRowOut

router = APIRouter(prefix="/admin/users", tags=["admin"])

MAX_LIST = 500  # far above the 100 users the system is built for; a safety limit only
NOT_FOUND_MESSAGE = "No account has that email address."
NO_SUCH_ACCOUNT_MESSAGE = "There is no such account."
OWN_ACCOUNT_MESSAGE = "Use Change password for your own account."
OWN_ROLE_MESSAGE = "You cannot change your own role."
OWN_DEACTIVATE_MESSAGE = "You cannot deactivate your own account."
INACTIVE_MESSAGE = "That account is deactivated."
SAME_ROLE_MESSAGE = "That person already has that role."
ALREADY_INACTIVE_MESSAGE = "That account is already deactivated."
ALREADY_ACTIVE_MESSAGE = "That account is already active."
LAST_ADMIN_MESSAGE = "There must always be at least one active Administrator."

manage_users = require_permission(Permission.MANAGE_USERS)
manage_users_change = require_permission(Permission.MANAGE_USERS, changes_data=True)


def _row(user: User) -> UserRowOut:
    return UserRowOut(
        user_id=user.user_id,
        name=user.name,
        email=user.email,
        role=user.role,
        is_active=user.is_active,
        email_verified=user.email_verified_at is not None,
        must_change_password=user.must_change_password,
        created_at=user.created_at,
    )


def _escape_like(term: str) -> str:
    """Searching for "%" or "_" must find those characters, not act as wildcards."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _lock_admins(db: Session) -> list[User]:
    """Lock every Administrator row, in a fixed order, so two changes cannot race to remove the last one."""
    return list(db.scalars(select(User).where(User.role == "admin").order_by(User.user_id).with_for_update()))


def _load_target(db: Session, user_id: uuid.UUID) -> User:
    user = db.scalar(select(User).where(User.user_id == user_id).with_for_update())
    if user is None:
        raise HTTPException(status_code=404, detail=NO_SUCH_ACCOUNT_MESSAGE)
    return user


@router.get("", response_model=UserListOut)
def list_users(
    q: str = Query("", max_length=100),
    role: Literal["admin", "manager", "user"] | None = None,
    status: Literal["all", "active", "inactive"] = "all",
    db: Session = Depends(get_db),
    auth: Auth = Depends(manage_users),
):
    """Everyone, or those matching a search and filters. One list: the farm has about 100 people."""
    query = select(User)
    term = q.strip()
    if term:
        pattern = f"%{_escape_like(term)}%"
        query = query.where(or_(User.name.ilike(pattern, escape="\\"), User.email.ilike(pattern, escape="\\")))
    if role is not None:
        query = query.where(User.role == role)
    if status == "active":
        query = query.where(User.is_active.is_(True))
    elif status == "inactive":
        query = query.where(User.is_active.is_(False))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    users = db.scalars(query.order_by(func.lower(User.name), User.email).limit(MAX_LIST)).all()
    return UserListOut(users=[_row(user) for user in users], total=total)


@router.put("/{user_id}/role", response_model=UserRowOut)
def change_role(
    user_id: uuid.UUID,
    body: RoleIn,
    db: Session = Depends(get_db),
    auth: Auth = Depends(manage_users_change),
):
    """Change what a person may do. It applies from their very next request."""
    admins = _lock_admins(db)
    user = _load_target(db, user_id)
    if user.user_id == auth.user.user_id:
        raise HTTPException(status_code=400, detail=OWN_ROLE_MESSAGE)
    if body.role == user.role:
        raise HTTPException(status_code=409, detail=SAME_ROLE_MESSAGE)
    if user.role == "admin" and user.is_active and other_active_admins(admins, user) == 0:
        raise HTTPException(status_code=409, detail=LAST_ADMIN_MESSAGE)
    previous = user.role
    user.role = body.role
    audit.record(
        db, audit.ROLE_CHANGED, actor_id=auth.user.user_id, target=user.email, detail=f"{previous} to {body.role}"
    )
    db.commit()
    return _row(user)


@router.post("/{user_id}/deactivate", response_model=UserRowOut)
def deactivate(user_id: uuid.UUID, db: Session = Depends(get_db), auth: Auth = Depends(manage_users_change)):
    """Block an account and sign the person out everywhere. Nothing is deleted, so history stays intact."""
    admins = _lock_admins(db)
    user = _load_target(db, user_id)
    if user.user_id == auth.user.user_id:
        raise HTTPException(status_code=400, detail=OWN_DEACTIVATE_MESSAGE)
    if not user.is_active:
        raise HTTPException(status_code=409, detail=ALREADY_INACTIVE_MESSAGE)
    if user.role == "admin" and other_active_admins(admins, user) == 0:
        raise HTTPException(status_code=409, detail=LAST_ADMIN_MESSAGE)
    user.is_active = False
    account_security.end_sessions(db, user.user_id)
    account_security.cancel_reset_links(db, user.user_id)
    audit.record(db, audit.ACCOUNT_DEACTIVATED, actor_id=auth.user.user_id, target=user.email)
    db.commit()
    return _row(user)


@router.post("/{user_id}/reactivate", response_model=UserRowOut)
def reactivate(user_id: uuid.UUID, db: Session = Depends(get_db), auth: Auth = Depends(manage_users_change)):
    _lock_admins(db)
    user = _load_target(db, user_id)
    if user.is_active:
        raise HTTPException(status_code=409, detail=ALREADY_ACTIVE_MESSAGE)
    user.is_active = True
    audit.record(db, audit.ACCOUNT_REACTIVATED, actor_id=auth.user.user_id, target=user.email)
    db.commit()
    return _row(user)


@router.post("/reset-password", response_model=TemporaryPasswordOut)
def reset_password(
    body: AdminResetIn,
    response: Response,
    db: Session = Depends(get_db),
    auth: Auth = Depends(manage_users_change),
):
    """Give a person a one-time temporary password. It is shown here once and never stored in readable form."""
    response.headers["Cache-Control"] = "no-store"  # this reply holds a secret
    try:
        email = normalise_email(body.email)
    except ValueError:
        email = None
    user = db.scalar(select(User).where(User.email == email)) if email is not None else None
    if user is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND_MESSAGE)
    if user.user_id == auth.user.user_id:
        raise HTTPException(status_code=400, detail=OWN_ACCOUNT_MESSAGE)
    if not user.is_active:
        raise HTTPException(status_code=409, detail=INACTIVE_MESSAGE)

    temporary, expires_at = account_security.issue_temporary_password(db, user)
    audit.record(db, audit.RESET_BY_ADMIN, actor_id=auth.user.user_id, target=user.email)  # never the password
    db.commit()
    return TemporaryPasswordOut(
        name=user.name, email=user.email, temporary_password=temporary, expires_at=expires_at
    )