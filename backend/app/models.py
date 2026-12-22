"""Database tables. Each table is added in the step that first uses it."""
import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import JSONB

from .database import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('admin', 'manager', 'user')", name="role_allowed"),
        CheckConstraint(
            "temporary_password_expires_at IS NULL OR must_change_password",
            name="temporary_password_needs_change",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20))
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    temporary_password_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))

    def __repr__(self) -> str:
        # No name, email or hash here, so a printed user never leaks personal data.
        return f"<User {self.user_id} role={self.role}>"


class UserSession(Base):
    """A signed-in browser. Only a fingerprint of its secret code is stored (decision D36)."""

    __tablename__ = "sessions"

    session_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AuditLog(Base):
    """Security events. The application account can add and read entries but never change them."""

    __tablename__ = "audit_log"
    __table_args__ = (Index("ix_audit_log_lookup", "event_type", "target", "created_at"),)

    log_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    event_type: Mapped[str] = mapped_column(String(50))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.user_id", ondelete="SET NULL"))
    target: Mapped[str | None] = mapped_column(String(254))
    detail: Mapped[str | None] = mapped_column(String(255))
    ip_address: Mapped[str | None] = mapped_column(String(45))  # filled in once Render's proxy is understood


class FarmSetting(Base):
    """Settings for the whole farm. The access code is kept encrypted (decision D62)."""

    __tablename__ = "farm_settings"

    setting_key: Mapped[str] = mapped_column(String(50), primary_key=True)
    value_encrypted: Mapped[str] = mapped_column(Text)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.user_id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class AuthToken(Base):
    """A one-time link for confirming an email address or resetting a password. Only a fingerprint is kept."""

    __tablename__ = "auth_tokens"
    __table_args__ = (
        CheckConstraint("purpose IN ('verify_email', 'reset_password')", name="purpose_allowed"),
    )

    token_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(30))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MaintenanceRequest(Base):
    """A fault reported by someone on the farm. The status moves from open to closed (Phase 3)."""

    __tablename__ = "maintenance_requests"
    __table_args__ = (
        CheckConstraint("priority IN ('low', 'medium', 'high')", name="priority_allowed"),
        CheckConstraint(
            "status IN ('open', 'in_progress', 'fixed', 'completed', 'closed')", name="status_allowed"
        ),
        CheckConstraint("char_length(btrim(title)) >= 3", name="title_long_enough"),
        CheckConstraint("char_length(btrim(description)) >= 10", name="description_long_enough"),
        CheckConstraint("char_length(btrim(location)) >= 1", name="location_not_blank"),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    request_number: Mapped[int] = mapped_column(Integer, Identity(always=True), unique=True)
    reporter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="RESTRICT"), index=True)
    title: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(String(2000))
    location: Mapped[str] = mapped_column(String(100))
    priority: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(20), default="open", server_default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))

    reporter: Mapped[User] = relationship()
    photos: Mapped[list["Photo"]] = relationship(back_populates="request", order_by="Photo.slot")



class Notification(Base):
    """Something a person should know about: a new report now, and later a repair or a confirmation."""

    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint("event_type IN ('new_request')", name="event_type_allowed"),
        Index("ix_notifications_recipient_created", "recipient_id", "created_at"),
        Index("ix_notifications_unread", "recipient_id", postgresql_where=text("read_at IS NULL")),
    )

    notification_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    recipient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"))
    request_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("maintenance_requests.request_id", ondelete="CASCADE"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.user_id", ondelete="SET NULL"))
    event_type: Mapped[str] = mapped_column(String(30))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))

    request: Mapped[MaintenanceRequest] = relationship()
    actor: Mapped[User | None] = relationship(foreign_keys=[actor_id])


class Photo(Base):
    """A photo on a report: at most two, one in each of two places."""

    __tablename__ = "photos"
    __table_args__ = (
        CheckConstraint("slot IN (1, 2)", name="slot_allowed"),
        CheckConstraint("width > 0 AND height > 0", name="size_positive"),
        CheckConstraint("size_bytes > 0", name="bytes_positive"),
        UniqueConstraint("request_id", "slot", name="uq_photos_request_id_slot"),
    )

    photo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    request_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("maintenance_requests.request_id", ondelete="CASCADE"))
    uploaded_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="RESTRICT"))
    slot: Mapped[int] = mapped_column(SmallInteger)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    size_bytes: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))

    request: Mapped[MaintenanceRequest] = relationship(back_populates="photos")



class RequestEdit(Base):
    """One change made to a report in its first fifteen minutes: who, when, and what each field was and became."""

    __tablename__ = "request_edits"
    __table_args__ = (
        CheckConstraint("jsonb_typeof(changes) = 'array'", name="changes_is_a_list"),
        Index("ix_request_edits_request_created", "request_id", "created_at"),
    )

    edit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    request_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("maintenance_requests.request_id", ondelete="CASCADE"))
    editor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.user_id", ondelete="RESTRICT"))
    changes: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))

    editor: Mapped[User] = relationship()