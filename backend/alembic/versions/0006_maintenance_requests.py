"""Create the maintenance_requests table.

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "maintenance_requests",
        sa.Column("request_id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("request_number", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("reporter_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=100), nullable=False),
        sa.Column("description", sa.String(length=2000), nullable=False),
        sa.Column("location", sa.String(length=100), nullable=False),
        sa.Column("priority", sa.String(length=10), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="open", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("priority IN ('low', 'medium', 'high')", name=op.f("ck_maintenance_requests_priority_allowed")),
        sa.CheckConstraint(
            "status IN ('open', 'in_progress', 'fixed', 'completed', 'closed')",
            name=op.f("ck_maintenance_requests_status_allowed"),
        ),
        sa.CheckConstraint("char_length(btrim(title)) >= 3", name=op.f("ck_maintenance_requests_title_long_enough")),
        sa.CheckConstraint(
            "char_length(btrim(description)) >= 10", name=op.f("ck_maintenance_requests_description_long_enough")
        ),
        sa.CheckConstraint("char_length(btrim(location)) >= 1", name=op.f("ck_maintenance_requests_location_not_blank")),
        sa.ForeignKeyConstraint(
            ["reporter_id"], ["users.user_id"], name=op.f("fk_maintenance_requests_reporter_id_users"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("request_id", name=op.f("pk_maintenance_requests")),
        sa.UniqueConstraint("request_number", name=op.f("uq_maintenance_requests_request_number")),
    )
    op.create_index(op.f("ix_maintenance_requests_reporter_id"), "maintenance_requests", ["reporter_id"])
    # The default privileges from migration 0001 give the application account read and write access.
    # It cannot change or drop the table. A person with reports cannot be deleted (RESTRICT).


def downgrade() -> None:
    op.drop_table("maintenance_requests")