import enum
import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, Enum as SAEnum, ForeignKey, Index, Integer, Numeric, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.table import Table
    from app.models.order_item import OrderItem


class OrderStatus(str, enum.Enum):
    pending = "pending"
    in_progress = "in_progress"
    completed = "completed"
    cancelled = "cancelled"
    ready = "ready"


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        # Postgres only indexes primary keys and unique constraints for you.
        # Every report filters by date and joins through the table, so these
        # two carry almost all the report load.
        Index("ix_orders_created_at", "created_at"),
        Index("ix_orders_table_id", "table_id"),
    )

    #--- Identifiers ---
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("guest_sessions.id", ondelete="SET NULL"), nullable=True, index=True
    )

    table_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tables.id", ondelete="RESTRICT"), nullable=False
    )
    placed_by_staff_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("staff.id", ondelete="SET NULL")
    )

    #--- Order Details ---
    seat_number: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[OrderStatus] = mapped_column(
        SAEnum(OrderStatus, name="order_status", native_enum=True),
        default=OrderStatus.pending,
        server_default=OrderStatus.pending.value,
        nullable=False,
    )
    special_request: Mapped[str | None] = mapped_column(String)
    # Only asked for when the company turns on "Ask customers for a name".
    customer_name: Mapped[str | None] = mapped_column(String(80))
    # Seen by staff yet — same inbox-style concept as Reservation.is_read,
    # independent of status; it just drives the sidebar's "new orders"
    # badge, not the kitchen/fulfilment workflow.
    is_read: Mapped[bool] = mapped_column(default=False, server_default="false")
    # Numeric gives back a Decimal, never a float. Arithmetic that mixes the
    # two raises, which is why report code wraps it in float() first.
    total_amount: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=0)
    # The live "code" promotion's code that discounted this order, if any —
    # stored so a later edit (adding items, changing the order) can
    # re-check and reapply it, rather than silently losing the discount.
    promo_code: Mapped[str | None] = mapped_column(String)
    # The guest's own anonymous device id (GuestVisit.guest_id) — None for
    # a staff-placed order. Lets a "once per guest" code tell this guest's
    # past orders apart from a different table using the same code.
    guest_id: Mapped[str | None] = mapped_column(String)

    #--- Timestamps ---
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    #--- Relationships ---
    table: Mapped["Table"] = relationship(back_populates="orders")
    order_items: Mapped[list["OrderItem"]] = relationship(back_populates="order", cascade="all, delete-orphan")

    #---methods---
    # NOTE: branch_id and branch_name are properties ON PURPOSE. Never add a
    # column with one of these names: a property later in the class body
    # silently replaces the column, the column never reaches the table, and
    # queries filtering on it compile to WHERE false with no error.
    @property
    def table_number(self) -> int | None:
        return self.table.number if self.table else None

    @property
    def branch_id(self) -> uuid.UUID | None:
        return self.table.branch_id if self.table else None

    @property
    def branch_name(self) -> str | None:
        return self.table.branch.name if self.table and self.table.branch else None