"""add feedback table

Revision ID: f1a9c4d27b10
Revises: d5f9b2c7a481
Create Date: 2026-12-16

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "f1a9c4d27b10"
down_revision: Union[str, Sequence[str], None] = "d5f9b2c7a481"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "feedback",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("branches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("table_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tables.id", ondelete="SET NULL"), nullable=True),
        sa.Column("guest_id", sa.String(), nullable=True),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("rating BETWEEN 1 AND 5", name="ck_feedback_rating"),
    )
    for column in ("tenant_id", "branch_id", "table_id", "created_at"):
        op.create_index(f"ix_feedback_{column}", "feedback", [column])

    # Supabase exposes public tables through its own API. With row security on
    # and no policy, only the backend (the table owner) can read or write.
    op.execute("alter table feedback enable row level security;")


def downgrade() -> None:
    op.drop_table("feedback")
