import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class MediaFolderIn(BaseModel):
    name: str = Field(max_length=60)

    @field_validator("name")
    @classmethod
    def tidy(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("Give the folder a name.")
        return value


class MediaFolderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    created_at: datetime


class MediaMove(BaseModel):
    """File several items at once; folder_id null takes them out of any folder."""

    ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    folder_id: uuid.UUID | None


class MediaIn(BaseModel):
    label: str
    kind: str = "still"
    src: str
    poster: str | None = None
    alt: str | None = None
    folder_id: uuid.UUID | None = None


class MediaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    folder_id: uuid.UUID | None
    label: str
    kind: str
    src: str
    poster: str | None
    alt: str | None
    locked: bool
    created_at: datetime
