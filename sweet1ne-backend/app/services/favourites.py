import uuid
from datetime import datetime, timezone

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.branch import Branch
from app.models.guest_favourite import GuestFavourite
from app.models.guest_session import GuestSession
from app.models.main_menu_category import MainCategory
from app.models.menu_item import MenuItem
from app.models.order_item import OrderItem
from app.models.orders import Order, OrderStatus
from app.models.sub_menu_category import SubCategory
from app.models.table import Table

# "Visited more than twice and ordering the same item": the dish was ordered
# on at least this many different days.
AUTO_FAVOURITE_VISITS = 3


def _who(db: Session, tenant_id: uuid.UUID, device_id: str) -> tuple[uuid.UUID | None, set[str]]:
    """The person behind this phone, if they have left an email, and every
    phone they have used."""
    profile_id = db.scalar(
        select(GuestSession.profile_id)
        .where(GuestSession.tenant_id == tenant_id, GuestSession.device_id == device_id)
        .order_by(GuestSession.last_active_at.desc())
        .limit(1)
    )
    devices = {device_id}
    if profile_id is not None:
        devices.update(
            db.scalars(
                select(GuestSession.device_id).where(
                    GuestSession.tenant_id == tenant_id, GuestSession.profile_id == profile_id
                )
            )
        )
    return profile_id, devices


def _rows(db: Session, tenant_id, profile_id, devices) -> list[GuestFavourite]:
    mine = GuestFavourite.device_id.in_(devices)
    if profile_id is not None:
        mine = or_(mine, GuestFavourite.profile_id == profile_id)
    return list(
        db.scalars(
            select(GuestFavourite)
            .where(GuestFavourite.tenant_id == tenant_id, mine)
            .order_by(GuestFavourite.updated_at, GuestFavourite.created_at)
        )
    )


def on_menu(db: Session, tenant_id: uuid.UUID, ids) -> set[uuid.UUID]:
    """Of these ids, the ones that are dishes of this company."""
    if not ids:
        return set()
    return set(
        db.scalars(
            select(MenuItem.id)
            .join(SubCategory, SubCategory.id == MenuItem.sub_category_id)
            .join(MainCategory, MainCategory.id == SubCategory.main_category_id)
            .where(MainCategory.tenant_id == tenant_id, MenuItem.id.in_(ids))
        )
    )


def _regulars(db: Session, tenant_id, devices) -> set[uuid.UUID]:
    """Dishes this guest has ordered on enough different days."""
    lines = db.execute(
        select(OrderItem.menu_item_id, Order.created_at)
        .join(Order, Order.id == OrderItem.order_id)
        .join(Table, Table.id == Order.table_id)
        .join(Branch, Branch.id == Table.branch_id)
        .where(
            Branch.tenant_id == tenant_id,
            Order.guest_id.in_(devices),
            Order.status != OrderStatus.cancelled,
        )
    ).all()
    days: dict[uuid.UUID, set] = {}
    for item_id, created_at in lines:
        days.setdefault(item_id, set()).add(created_at.date())
    return {item_id for item_id, seen in days.items() if len(seen) >= AUTO_FAVOURITE_VISITS}


def _add(db: Session, **fields) -> None:
    """Insert, shrugging off another request that got there first."""
    try:
        with db.begin_nested():
            db.add(GuestFavourite(updated_at=datetime.now(timezone.utc), **fields))
    except IntegrityError:
        pass


def sync(db: Session, tenant_id: uuid.UUID, device_id: str, local: list[uuid.UUID]) -> list[uuid.UUID]:
    """Takes in what the phone had, adds the regulars, and returns the guest's
    favourites. Does not commit."""
    profile_id, devices = _who(db, tenant_id, device_id)
    rows = _rows(db, tenant_id, profile_id, devices)
    # Anything saved before we knew who they were now belongs to them.
    if profile_id is not None:
        for row in rows:
            if row.device_id == device_id and row.profile_id is None:
                row.profile_id = profile_id

    # Never overrides a choice already on record, including a removal.
    known = {row.menu_item_id for row in rows}
    new = {item_id: False for item_id in on_menu(db, tenant_id, local) - known}
    for item_id in _regulars(db, tenant_id, devices) - known:
        new.setdefault(item_id, True)
    for item_id, is_auto in new.items():
        _add(
            db, tenant_id=tenant_id, device_id=device_id, profile_id=profile_id,
            menu_item_id=item_id, is_auto=is_auto,
        )
    db.flush()

    # Oldest change first, so the latest choice for a dish wins.
    removed = {row.menu_item_id: row.removed for row in _rows(db, tenant_id, profile_id, devices)}
    return [item_id for item_id, gone in removed.items() if not gone]


def set_favourite(db: Session, tenant_id: uuid.UUID, device_id: str, item_id: uuid.UUID, on: bool) -> None:
    """The guest tapped the heart. Does not commit."""
    profile_id, _ = _who(db, tenant_id, device_id)
    row = db.scalar(
        select(GuestFavourite).where(
            GuestFavourite.tenant_id == tenant_id,
            GuestFavourite.device_id == device_id,
            GuestFavourite.menu_item_id == item_id,
        )
    )
    if row is None:
        _add(
            db, tenant_id=tenant_id, device_id=device_id, profile_id=profile_id,
            menu_item_id=item_id, removed=not on,
        )
        return
    row.removed = not on
    row.is_auto = False
    row.profile_id = profile_id or row.profile_id
    row.updated_at = datetime.now(timezone.utc)
