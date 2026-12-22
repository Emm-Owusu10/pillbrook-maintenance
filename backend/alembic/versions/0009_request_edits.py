"""Create the request_edits table.

Revision ID: 0009
Revises: 0008
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "request_edits",
        sa.Column("edit_id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column("editor_id", sa.Uuid(), nullable=False),
        sa.Column("changes", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("jsonb_typeof(changes) = 'array'", name=op.f("ck_request_edits_changes_is_a_list")),
        sa.ForeignKeyConstraint(
            ["request_id"],
            ["maintenance_requests.request_id"],
            name=op.f("fk_request_edits_request_id_maintenance_requests"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["editor_id"], ["users.user_id"], name=op.f("fk_request_edits_editor_id_users"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("edit_id", name=op.f("pk_request_edits")),
    )
    op.create_index("ix_request_edits_request_created", "request_edits", ["request_id", "created_at"])


def downgrade() -> None:
    op.drop_table("request_edits")