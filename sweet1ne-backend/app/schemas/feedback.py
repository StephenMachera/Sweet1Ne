import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class FeedbackIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=1000)
    guest_id: str | None = Field(default=None, max_length=100)


class FeedbackOut(BaseModel):
    id: uuid.UUID
    branch_id: uuid.UUID
    branch_name: str | None
    table_number: int | None
    rating: int
    comment: str | None
    is_read: bool
    created_at: datetime


class FeedbackReadIn(BaseModel):
    is_read: bool


class FeedbackUnread(BaseModel):
    count: int
