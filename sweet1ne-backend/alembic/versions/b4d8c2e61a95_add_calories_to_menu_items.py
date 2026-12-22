"""add calories to menu items

Revision ID: b4d8c2e61a95
Revises: a7b3e9f10c42
Create Date: 2026-12-23

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b4d8c2e61a95"
down_revision: Union[str, Sequence[str], None] = "a7b3e9f10c42"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("menu_items", sa.Column("calories", sa.Integer(), nullable=True))
    op.add_column(
        "menu_items",
        sa.Column("calories_verified", sa.Boolean(), nullable=False, server_default="false"),
    )


def downgrade() -> None:
    op.drop_column("menu_items", "calories_verified")
    op.drop_column("menu_items", "calories")
