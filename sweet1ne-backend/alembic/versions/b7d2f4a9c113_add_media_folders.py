"""add media folders

Revision ID: b7d2f4a9c113
Revises: a3c1e5b7d901
Create Date: 2026-11-28 12:00:00.000000

"""
import uuid
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "b7d2f4a9c113"
down_revision: Union[str, None] = "a3c1e5b7d901"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STARTERS = ("Menu", "Campaigns", "Events", "Wallpapers")


def upgrade() -> None:
    op.create_table(
        "media_folders",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index(
        "uq_media_folders_tenant_name",
        "media_folders",
        ["tenant_id", sa.text("lower(name)")],
        unique=True,
    )
    op.add_column("media", sa.Column("folder_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key(
        "fk_media_folder_id", "media", "media_folders", ["folder_id"], ["id"], ondelete="SET NULL"
    )
    op.create_index("ix_media_folder_id", "media", ["folder_id"])

    # Starter folders for the restaurants already here. Existing pictures stay
    # unsorted — staff file them from the Media page.
    bind = op.get_bind()
    tenants = bind.execute(sa.text("SELECT id FROM tenants")).fetchall()
    for (tenant_id,) in tenants:
        for name in STARTERS:
            bind.execute(
                sa.text("INSERT INTO media_folders (id, tenant_id, name) VALUES (:id, :tenant, :name)"),
                {"id": uuid.uuid4(), "tenant": tenant_id, "name": name},
            )


def downgrade() -> None:
    op.drop_index("ix_media_folder_id", table_name="media")
    op.drop_constraint("fk_media_folder_id", "media", type_="foreignkey")
    op.drop_column("media", "folder_id")
    op.drop_table("media_folders")
