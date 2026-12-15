"""add guest favourites table

Revision ID: a7b3e9f10c42
Revises: f1a9c4d27b10
Create Date: 2026-12-16

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "a7b3e9f10c42"
down_revision: Union[str, Sequence[str], None] = "f1a9c4d27b10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "guest_favourites",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("device_id", sa.String(), nullable=False),
        sa.Column("profile_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("guest_profiles.id", ondelete="SET NULL"), nullable=True),
        sa.Column("menu_item_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("menu_items.id", ondelete="CASCADE"), nullable=False),
        sa.Column("is_auto", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("removed", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("tenant_id", "device_id", "menu_item_id", name="uq_guest_favourite"),
    )
    for column in ("tenant_id", "device_id", "profile_id"):
        op.create_index(f"ix_guest_favourites_{column}", "guest_favourites", [column])
    # Backend only: no policy means Supabase's public API can't touch it.
    op.execute("alter table guest_favourites enable row level security;")


def downgrade() -> None:
    op.drop_table("guest_favourites")
