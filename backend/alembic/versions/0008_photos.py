"""Create the photos table.

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "photos",
        sa.Column("photo_id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column("uploaded_by", sa.Uuid(), nullable=False),
        sa.Column("slot", sa.SmallInteger(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("slot IN (1, 2)", name=op.f("ck_photos_slot_allowed")),
        sa.CheckConstraint("width > 0 AND height > 0", name=op.f("ck_photos_size_positive")),
        sa.CheckConstraint("size_bytes > 0", name=op.f("ck_photos_bytes_positive")),
        sa.ForeignKeyConstraint(
            ["request_id"],
            ["maintenance_requests.request_id"],
            name=op.f("fk_photos_request_id_maintenance_requests"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["uploaded_by"], ["users.user_id"], name=op.f("fk_photos_uploaded_by_users"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("photo_id", name=op.f("pk_photos")),
        # At most two photos on a report, enforced by the database itself: two slots, one photo in each.
        sa.UniqueConstraint("request_id", "slot", name=op.f("uq_photos_request_id_slot")),
    )


def downgrade() -> None:
    op.drop_table("photos")