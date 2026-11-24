import re
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator


CURRENCIES = ("GBP", "EUR", "USD")
TIMEZONES = ("Europe/London", "Europe/Dublin", "UTC")
_TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def _blank_to_none(v):
    """An emptied text box means "nothing", not an empty string."""
    if isinstance(v, str) and not v.strip():
        return None
    return v.strip() if isinstance(v, str) else v


Text = Annotated[str | None, BeforeValidator(_blank_to_none)]


class TenantSettingsOut(BaseModel):
    """Company-wide configuration. The columns are real; the rest lives in
    Tenant.settings (JSONB) so new options need no migration."""
    model_config = ConfigDict(from_attributes=True)

    # General
    name: str
    logo_url: str | None
    currency: str
    timezone: str

    # Read-only — not part of TenantSettingsIn, so it can't be changed here.
    email: str | None = None

    # Privacy
    ask_for_customer_name: bool = False
    show_staff_names_to_customers: bool = True
    order_retention_days: int = 365

    # Safety
    allergen_notice: str | None = None
    food_hygiene_rating: int | None = None


class TenantSettingsIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    logo_url: Text = None
    currency: str | None = None
    timezone: str | None = None

    ask_for_customer_name: bool | None = None
    show_staff_names_to_customers: bool | None = None
    order_retention_days: int | None = Field(default=None, ge=30, le=3650)

    allergen_notice: str | None = Field(default=None, max_length=1000)
    food_hygiene_rating: int | None = Field(default=None, ge=0, le=5)

    @field_validator("name")
    @classmethod
    def _name(cls, v):
        if v is not None and not v.strip():
            raise ValueError("The company needs a name.")
        return v.strip() if v else v

    @field_validator("currency")
    @classmethod
    def _currency(cls, v):
        if v is not None and v not in CURRENCIES:
            raise ValueError(f"Currency must be one of {', '.join(CURRENCIES)}.")
        return v

    @field_validator("timezone")
    @classmethod
    def _timezone(cls, v):
        if v is not None and v not in TIMEZONES:
            raise ValueError(f"Timezone must be one of {', '.join(TIMEZONES)}.")
        return v


class BranchSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    slug: str

    # General
    address: str | None
    phone: str | None
    capacity: int | None
    opening_time: str | None = None
    closing_time: str | None = None

    # Service — currently hardcoded in the customer tracker and kitchen screen
    prep_minutes_min: int = 15
    prep_minutes_max: int = 25
    overdue_warning_minutes: int = 10
    overdue_alert_minutes: int = 20

    # Safety
    emergency_phone: str | None = None
    fire_assembly_point: str | None = None
    first_aider_name: str | None = None


class BranchSettingsIn(BaseModel):
    address: Text = Field(default=None, max_length=300)
    phone: Text = Field(default=None, max_length=40)
    capacity: int | None = Field(default=None, ge=1, le=5000)
    opening_time: Text = None
    closing_time: Text = None

    prep_minutes_min: int | None = Field(default=None, ge=1, le=240)
    prep_minutes_max: int | None = Field(default=None, ge=1, le=240)
    overdue_warning_minutes: int | None = Field(default=None, ge=1, le=240)
    overdue_alert_minutes: int | None = Field(default=None, ge=1, le=480)

    emergency_phone: Text = Field(default=None, max_length=40)
    fire_assembly_point: Text = Field(default=None, max_length=200)
    first_aider_name: Text = Field(default=None, max_length=120)

    @field_validator("opening_time", "closing_time")
    @classmethod
    def _time(cls, v):
        if v is not None and not _TIME.match(v):
            raise ValueError("Use a time like 09:30.")
        return v
