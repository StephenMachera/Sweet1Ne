import uuid
from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime

class OrderReadIn(BaseModel):
    is_read: bool = True

class OrderItemIn(BaseModel):
    menu_item_id: uuid.UUID
    quantity: int = 1

class OrderCreate(BaseModel):
    qr_token: str
    seat_number: int | None = None
    special_request: str | None = None
    customer_name: str | None = Field(default=None, max_length=80)
    items: list[OrderItemIn]
    # A live code-kind promotion's code, as already shown to this guest on
    # the table phone (see PublicTableOut.promotion) — re-validated here
    # before it's allowed to reduce what they're actually charged.
    promo_code: str | None = None
    # The guest's own anonymous device id — same one already sent with
    # menu analytics events. Lets a "once per guest" code tell this guest's
    # past orders apart from a different table using the same code.
    guest_id: str | None = None
    session_id: uuid.UUID | None = None


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    menu_item_id: uuid.UUID
    quantity: int
    unit_price: float
    total_price: float
    created_at: datetime
    menu_item_title: str | None
    # pending until the kitchen or bar starts this line
    status: str = "pending"


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    table_id: uuid.UUID
    seat_number: int | None
    status: str
    special_request: str | None
    customer_name: str | None = None
    total_amount: float
    promo_code: str | None = None
    order_items: list[OrderItemOut]
    created_at: datetime
    placed_by_staff_id: uuid.UUID | None
    placed_by_name: str | None = None
    branch_id: uuid.UUID | None = None
    branch_name: str | None = None
    table_number: int | None = None
    is_read: bool = False

class OrderUpdate(BaseModel):
    seat_number: int | None = None
    special_request: str | None = None
    items: list[OrderItemIn] | None = None  # if provided, replaces the entire item list
    cancel: bool = False

class StaffOrderCreate(BaseModel):
    # Optional: a table that hasn't been set up yet shouldn't stop an order.
    table_id: uuid.UUID | None = None
    # Only a director needs this (to say which branch a table-less order is for).
    branch_id: uuid.UUID | None = None
    seat_number: int | None = None
    special_request: str | None = None
    items: list[OrderItemIn]

class OrderItemsAdd(BaseModel):
    items: list[OrderItemIn]