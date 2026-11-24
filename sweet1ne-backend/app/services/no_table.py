"""Orders staff take before a table has been set up.

An order always belongs to a table (the branch, the kitchen screens and every
report are reached through it), so an order with no table goes on a reserved
"no table" entry per branch. It is number 0 — real tables start at 1 — and is
never active, so it never appears in the table lists, QR codes or the table
pickers, and nobody can scan it.
"""
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.table import Table

NO_TABLE_NUMBER = 0


def get_or_create_no_table(db: Session, branch_id: uuid.UUID) -> Table:
    table = db.execute(
        select(Table).where(Table.branch_id == branch_id, Table.number == NO_TABLE_NUMBER)
    ).scalar_one_or_none()
    if table is None:
        table = Table(
            branch_id=branch_id,
            number=NO_TABLE_NUMBER,
            seats=1,
            region="No table",
            is_active=False,
        )
        db.add(table)
        db.flush()
    return table
