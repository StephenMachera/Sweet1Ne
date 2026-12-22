import uuid
from pydantic import BaseModel, ConfigDict, Field

class MenuItemIn(BaseModel):
    sub_category_id: uuid.UUID
    title: str
    description: str | None = None
    sort_order: int = 0
    price: float
    picture: str | None = None
    pictures: list[str] = []
    dietary_tags: list[str] = []
    allergen_tags: list[str] = []
    prep_station_override: str | None = None
    calories: int | None = Field(default=None, ge=0, le=10000)
    calories_verified: bool = False


class MenuItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    sub_category_id: uuid.UUID
    title: str
    description: str | None
    sort_order: int
    price: float
    picture: str | None
    pictures: list[str] = []
    is_available: bool
    dietary_tags: list[str]
    allergen_tags: list[str]
    prep_station_override: str | None = None
    calories: int | None = None
    calories_verified: bool = False
    promo_price: float | None = None
    promo_titles: list[str] = []

class MenuItemUpdate(BaseModel):
    sub_category_id: uuid.UUID | None = None
    title: str | None = None
    description: str | None = None
    sort_order: int | None = None
    price: float | None = None
    picture: str | None = None
    pictures: list[str] | None = None
    is_available: bool | None = None
    dietary_tags: list[str] | None = None
    allergen_tags: list[str] | None = None
    prep_station_override: str | None = None
    calories: int | None = Field(default=None, ge=0, le=10000)
    calories_verified: bool | None = None

    