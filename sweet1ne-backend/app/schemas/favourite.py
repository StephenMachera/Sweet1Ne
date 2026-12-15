import uuid

from pydantic import BaseModel, Field


class FavouritesSyncIn(BaseModel):
    guest_id: str = Field(min_length=8, max_length=100)
    # What this phone already had saved, so nothing is lost on first sync.
    local: list[uuid.UUID] = Field(default_factory=list, max_length=200)


class FavouriteSetIn(BaseModel):
    guest_id: str = Field(min_length=8, max_length=100)
    menu_item_id: uuid.UUID
    favourite: bool


class FavouritesOut(BaseModel):
    menu_item_ids: list[uuid.UUID]
