import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class GuestFavourite(Base):
    """A dish a guest hearted, or one added for them because they keep ordering
    it. Keyed by the phone's anonymous id, and tied to the person once they
    have left their email, so it follows them to another phone.

    An un-hearted dish stays as a row with `removed` set, so it is never
    added back automatically against the guest's wishes."""

    __tablename__ = "guest_favourites"
    __table_args__ = (
        UniqueConstraint("tenant_id", "device_id", "menu_item_id", name="uq_guest_favourite"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    device_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    profile_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("guest_profiles.id", ondelete="SET NULL"), nullable=True, index=True
    )
    menu_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("menu_items.id", ondelete="CASCADE"), nullable=False
    )
    is_auto: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    removed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
