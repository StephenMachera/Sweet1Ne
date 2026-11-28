import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class MediaFolder(Base):
    """A staff-made shelf in the library (Menu, Campaigns, Wallpapers…). Only
    an organising label: the file in storage and its URL never move, so
    filing a picture can't break anywhere it's already used."""

    __tablename__ = "media_folders"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# One "Menu" per tenant, whatever the capitals.
Index(
    "uq_media_folders_tenant_name",
    MediaFolder.tenant_id,
    func.lower(MediaFolder.name),
    unique=True,
)


class Media(Base):
    """The shared library menu items, events and (later) campaigns pick
    photos, GIFs and films from. Only ever queried by tenant_id, the same
    standalone-resource shape as Campaign — no back_populates needed on
    Tenant."""

    __tablename__ = "media"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )

    # Null means unsorted. Deleting a folder leaves its pictures here.
    folder_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("media_folders.id", ondelete="SET NULL"), index=True
    )

    label: Mapped[str] = mapped_column(String, nullable=False)
    # still | gif | video
    kind: Mapped[str] = mapped_column(String, nullable=False, server_default="still")
    # The uploaded file itself, in Supabase Storage.
    src: Mapped[str] = mapped_column(String, nullable=False)
    # Videos only — a still frame uploaded alongside, since there's no
    # video-processing step here to generate one automatically.
    poster: Mapped[str | None] = mapped_column(String)
    alt: Mapped[str | None] = mapped_column(String)

    # House branding assets, seeded rather than staff-added — not
    # removable from the library. Nothing is seeded yet; this exists so a
    # future seed script has somewhere to mark rows as protected.
    locked: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
