"""index order_items.order_id

Revision ID: c4e8a1f26b37
Revises: b7d2f4a9c113
Create Date: 2026-11-29 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op

revision: str = "c4e8a1f26b37"
down_revision: Union[str, None] = "b7d2f4a9c113"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index("ix_order_items_order_id", "order_items", ["order_id"])


def downgrade() -> None:
    op.drop_index("ix_order_items_order_id", table_name="order_items")
