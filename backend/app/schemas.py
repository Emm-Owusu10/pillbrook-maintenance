import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class LoginIn(BaseModel):
    # Generous limits only stop absurdly large bodies. The real rules are applied in the login code.
    email: str = Field(max_length=320)
    password: str = Field(max_length=1024)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: uuid.UUID
    name: str
    email: str
    role: str


class AuthOut(BaseModel):
    user: UserOut
    permissions: list[str]
    must_change_password: bool
    csrf_token: str



class RegisterIn(BaseModel):
    # Generous limits only stop absurdly large bodies. The real rules are applied in the registration code.
    name: str = Field(max_length=200)
    email: str = Field(max_length=320)
    password: str = Field(max_length=1024)
    access_code: str = Field(max_length=64)


class RegisterOut(BaseModel):
    verification_required: bool
    verification_email_sent: bool


class VerifyIn(BaseModel):
    token: str = Field(max_length=200)


class VerifiedOut(BaseModel):
    verified: bool


class ResendIn(BaseModel):
    email: str = Field(max_length=320)


class MessageOut(BaseModel):
    message: str



class ChangePasswordIn(BaseModel):
    current_password: str = Field(max_length=1024)
    new_password: str = Field(max_length=1024)


class ForgotIn(BaseModel):
    email: str = Field(max_length=320)


class ResetIn(BaseModel):
    token: str = Field(max_length=200)
    new_password: str = Field(max_length=1024)


class OptionsOut(BaseModel):
    email_reset_available: bool


class AdminResetIn(BaseModel):
    email: str = Field(max_length=320)


class TemporaryPasswordOut(BaseModel):
    name: str
    email: str
    temporary_password: str
    expires_at: datetime




class UserRowOut(BaseModel):
    user_id: uuid.UUID
    name: str
    email: str
    role: str
    is_active: bool
    email_verified: bool
    must_change_password: bool
    created_at: datetime


class UserListOut(BaseModel):
    users: list[UserRowOut]
    total: int


class RoleIn(BaseModel):
    role: Literal["admin", "manager", "user"]


class AccessCodeIn(BaseModel):
    code: str | None = Field(default=None, max_length=64)


class AccessCodeOut(BaseModel):
    state: str  # "set", "not_set" or "unreadable"
    access_code: str | None
    updated_at: datetime | None



class RequestIn(BaseModel):
    # Generous limits only stop absurdly large bodies. The real rules are applied in the request code.
    title: str = Field(max_length=500)
    description: str = Field(max_length=20000)
    location: str = Field(max_length=500)
    priority: str = Field(max_length=50)


class ReporterOut(BaseModel):
    user_id: uuid.UUID
    name: str

class PhotoOut(BaseModel):
    photo_id: uuid.UUID
    slot: int
    width: int
    height: int
    size_bytes: int
    created_at: datetime

    @classmethod
    def from_row(cls, row):
        return cls(
            photo_id=row.photo_id,
            slot=row.slot,
            width=row.width,
            height=row.height,
            size_bytes=row.size_bytes,
            created_at=row.created_at,
        )


class ChangeOut(BaseModel):
    field: str
    old: str
    new: str


class EditOut(BaseModel):
    edited_at: datetime
    editor: str
    changes: list[ChangeOut]

class RequestOut(BaseModel):
    request_id: uuid.UUID
    request_number: int
    title: str
    description: str
    location: str
    priority: str
    status: str
    created_at: datetime
    updated_at: datetime
    reporter: ReporterOut
    photos: list[PhotoOut] = []
    edited_at: datetime | None = None
    edits: list[EditOut] = []



class NotifiedRequestOut(BaseModel):
    request_id: uuid.UUID
    request_number: int
    title: str
    priority: str
    status: str


class NotificationOut(BaseModel):
    notification_id: uuid.UUID
    event_type: str
    message: str
    created_at: datetime
    read: bool
    request: NotifiedRequestOut


class NotificationListOut(BaseModel):
    notifications: list[NotificationOut]
    unread_count: int


class UnreadCountOut(BaseModel):
    unread_count: int




class MyRequestOut(BaseModel):
    request_id: uuid.UUID
    request_number: int
    title: str
    priority: str
    status: str
    created_at: datetime
    updated_at: datetime
    photo_count: int
    first_photo_id: uuid.UUID | None
    edited: bool


class MyRequestsOut(BaseModel):
    requests: list[MyRequestOut]
    total: int




class RequestRowOut(BaseModel):
    request_id: uuid.UUID
    request_number: int
    title: str
    location: str
    priority: str
    status: str
    reporter_name: str
    created_at: datetime
    updated_at: datetime
    photo_count: int
    first_photo_id: uuid.UUID | None
    edited: bool


class RequestListOut(BaseModel):
    requests: list[RequestRowOut]
    total: int
    page: int
    pages: int
    page_size: int