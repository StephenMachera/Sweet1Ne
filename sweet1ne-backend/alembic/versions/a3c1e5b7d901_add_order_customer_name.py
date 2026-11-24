"""add orders.customer_name

Revision ID: a3c1e5b7d901
Revises: 872238cee1c8
Create Date: 2026-11-24 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "a3c1e5b7d901"
down_revision: Union[str, None] = "872238cee1c8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("customer_name", sa.String(length=80), nullable=True))


def downgrade() -> None:
    op.drop_column("orders", "customer_name")
