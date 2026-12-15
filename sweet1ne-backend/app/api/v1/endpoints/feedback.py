import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, joinedload

from app.api.deps import resolve_branch_from_qr
from app.core.security import CurrentStaff, require_permission
from app.db.session import get_db
from app.models.branch import Branch
from app.models.feedback import Feedback
from app.models.table import Table
from app.schemas.feedback import FeedbackIn, FeedbackOut, FeedbackReadIn, FeedbackUnread

router = APIRouter()

# The endpoint is public (anyone holding a table's QR link can post), so one
# table can only send so many in a short stretch.
TABLE_LIMIT = 10
TABLE_WINDOW = timedelta(minutes=10)

# Feedback is guest correspondence, so it sits with the Inbox permission.
STAFF = require_permission("manage_inbox")


def _out(row: Feedback) -> FeedbackOut:
    return FeedbackOut(
        id=row.id,
        branch_id=row.branch_id,
        branch_name=row.branch.name if row.branch else None,
        table_number=row.table.number if row.table else None,
        rating=row.rating,
        comment=row.comment,
        is_read=row.is_read,
        created_at=row.created_at,
    )


def _scope(staff: CurrentStaff) -> list:
    """Own company always; own branch too for branch staff."""
    where = [Feedback.tenant_id == staff.tenant_id]
    if staff.branch_id is not None:
        where.append(Feedback.branch_id == staff.branch_id)
    return where


# --- Public ------------------------------------------------------------


@router.post("/public/feedback", status_code=204)
def send_feedback(
    payload: FeedbackIn,
    table: Table = Depends(resolve_branch_from_qr),
    db: Session = Depends(get_db),
):
    recent = db.scalar(
        select(func.count(Feedback.id)).where(
            Feedback.table_id == table.id,
            Feedback.created_at > datetime.now(timezone.utc) - TABLE_WINDOW,
        )
    )
    if recent >= TABLE_LIMIT:
        raise HTTPException(status_code=429, detail="Thanks — we have plenty from this table for now.")

    branch = db.get(Branch, table.branch_id)
    db.add(
        Feedback(
            tenant_id=branch.tenant_id,
            branch_id=branch.id,
            table_id=table.id,
            guest_id=payload.guest_id,
            rating=payload.rating,
            comment=(payload.comment or "").strip() or None,
        )
    )
    db.commit()


# --- Staff -------------------------------------------------------------


@router.get("/feedback", response_model=list[FeedbackOut])
def list_feedback(
    branch_id: uuid.UUID | None = None,
    staff: CurrentStaff = Depends(STAFF),
    db: Session = Depends(get_db),
):
    where = _scope(staff)
    if branch_id is not None:
        where.append(Feedback.branch_id == branch_id)
    rows = db.scalars(
        select(Feedback)
        .where(*where)
        .options(joinedload(Feedback.branch), joinedload(Feedback.table))
        .order_by(Feedback.created_at.desc())
        .limit(500)
    ).all()
    return [_out(r) for r in rows]


@router.get("/feedback/unread-count", response_model=FeedbackUnread)
def unread_count(staff: CurrentStaff = Depends(STAFF), db: Session = Depends(get_db)):
    count = db.scalar(
        select(func.count(Feedback.id)).where(*_scope(staff), Feedback.is_read.is_(False))
    )
    return FeedbackUnread(count=count)


@router.post("/feedback/read-all", status_code=204)
def read_all(
    branch_id: uuid.UUID | None = None,
    staff: CurrentStaff = Depends(STAFF),
    db: Session = Depends(get_db),
):
    where = _scope(staff)
    if branch_id is not None:
        where.append(Feedback.branch_id == branch_id)
    db.execute(update(Feedback).where(*where).values(is_read=True))
    db.commit()


@router.patch("/feedback/{feedback_id}/read", response_model=FeedbackOut)
def set_read(
    feedback_id: uuid.UUID,
    payload: FeedbackReadIn,
    staff: CurrentStaff = Depends(STAFF),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(Feedback).where(Feedback.id == feedback_id, *_scope(staff)))
    if row is None:
        raise HTTPException(status_code=404, detail="Feedback not found")
    row.is_read = payload.is_read
    db.commit()
    return _out(row)
