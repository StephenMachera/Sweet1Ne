from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr

class SubscribeIn(BaseModel):
    email: EmailStr
    consented: bool
    # Which real form this came from — the contact/site footer form is the
    # default; the table QR sign-in step passes its own so the two can be
    # told apart in the stats.
    source: str = "website"
    # Cloudflare Turnstile's one-time token; checked in the endpoint.
    turnstile_token: str = ""


class SubscriberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    source: str
    is_subscribed: bool
    consented_at: datetime
    unsubscribed_at: datetime | None
    is_read: bool = False


class SubscriberStats(BaseModel):
    total: int
    subscribed: int
    unsubscribed: int
    from_website: int
    from_reservations: int
    from_table: int


class SubscriberCreateIn(BaseModel):
    email: EmailStr
    source: str = "import"
    consented: bool = False
    # Lets staff backdate to when someone actually agreed (e.g. entering a
    # signup from a paper form a week later) — defaults to now if omitted.
    consented_at: datetime | None = None


class SubscriberCreateOut(BaseModel):
    subscriber: SubscriberOut
    # False when an existing row was updated instead of a new one made —
    # lets the caller (manual add or a CSV import loop) tally
    # added/updated/skipped the same way the reference template does.
    created: bool


class SubscriberToggleIn(BaseModel):
    is_subscribed: bool