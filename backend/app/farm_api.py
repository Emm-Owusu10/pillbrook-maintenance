"""The farm access code, for the people who look after it (requirements FR1, FR10)."""
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from . import audit, farm
from .access import Auth, require_permission
from .access_code import check_new_code, format_code, generate_code
from .database import get_db
from .permissions import Permission
from .schemas import AccessCodeIn, AccessCodeOut

router = APIRouter(prefix="/farm", tags=["farm"])


@router.get("/access-code", response_model=AccessCodeOut)
def view_access_code(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    auth: Auth = Depends(require_permission(Permission.VIEW_ACCESS_CODE)),
):
    """Show the current code. The screen asks only when the person presses Show, so each look is recorded."""
    response.headers["Cache-Control"] = "no-store"  # this reply holds a secret
    info = farm.describe_access_code(db, request.app.state.settings.secret_key)
    if info.code is not None:
        audit.record(db, audit.ACCESS_CODE_VIEWED, actor_id=auth.user.user_id)  # who looked, never the code
        db.commit()
    return AccessCodeOut(
        state=info.state,
        access_code=format_code(info.code) if info.code else None,
        updated_at=info.updated_at,
    )


@router.put("/access-code", response_model=AccessCodeOut)
def change_access_code(
    body: AccessCodeIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    auth: Auth = Depends(require_permission(Permission.CHANGE_ACCESS_CODE, changes_data=True)),
):
    """Set a new code: the one typed, or a generated one when none is given."""
    response.headers["Cache-Control"] = "no-store"
    typed = (body.code or "").strip()
    try:
        code = check_new_code(typed) if typed else generate_code()
    except ValueError as error:
        raise HTTPException(status_code=422, detail=[{"field": "code", "message": str(error)}]) from None
    secret_key = request.app.state.settings.secret_key
    farm.set_access_code(db, secret_key, code, updated_by=auth.user.user_id)  # records who changed it
    info = farm.describe_access_code(db, secret_key)
    return AccessCodeOut(state=info.state, access_code=format_code(info.code), updated_at=info.updated_at)