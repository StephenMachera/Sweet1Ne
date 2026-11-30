"""add campaigns.deleted_at

Revision ID: d5f9b2c7a481
Revises: c4e8a1f26b37
Create Date: 2026-11-30 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d5f9b2c7a481"
down_revision: Union[str, None] = "c4e8a1f26b37"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("campaigns", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("campaigns", "deleted_at")
