import uuid
from typing import Any
from datetime import datetime
from pydantic import  BaseModel, ConfigDict, EmailStr, Field


class CampaignIn(BaseModel):
    name: str
    subject: str
    preheader: str | None = None
    blocks: list[dict[str, Any]] = []
    # The whole email's own page color (a hex from the editor's color
    # picker) — None keeps the default dark Sweet1NE look.
    background: str | None = None
    # Turns that same background into a slow shimmering gradient instead
    # of a flat fill — meaningless without background set.
    background_animated: bool = False
    audience: str = "active"
    channels: dict[str, bool] = {}
    map_id: str | None = None


class CampaignOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    subject: str
    preheader: str | None
    blocks: list[dict[str, Any]]
    background: str | None
    background_animated: bool
    status: str
    audience: str
    channels: dict[str, bool]
    map_id: str | None
    sent_at: datetime | None
    sent_count: int
    failed_count: int
    created_at: datetime
    updated_at: datetime


class SendIn(BaseModel):
    # People picked by hand on the send screen. Leave the body out to send to
    # the campaign's audience instead. An empty list is refused rather than
    # read as "everyone".
    subscriber_ids: list[uuid.UUID] | None = Field(default=None, min_length=1, max_length=50000)


class RecipientOut(BaseModel):
    id: uuid.UUID
    email: str
    source: str
    in_audience: bool


class TestSendIn(BaseModel):
    email: EmailStr


class PreviewOut(BaseModel):
    html: str