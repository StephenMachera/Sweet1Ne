import re
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator

Hex = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]

TEMPLATES = ("classic", "minimal", "bold", "elegant", "frame", "ticket")


class QrDesign(BaseModel):
    """How the printable QR picture for a table looks. The defaults are the
    original blue look, so a company that never opens the designer is unchanged."""

    template: Literal["classic", "minimal", "bold", "elegant", "frame", "ticket"] = "classic"

    # Colours
    accent: Hex = "#2563EB"      # the band, frame or ornaments
    paper: Hex = "#FFFFFF"       # the card, for the designs that sit on one
    code: Hex = "#0F172A"        # the code's own squares
    plate: Hex = "#FFFFFF"       # what sits behind the squares
    text: Hex = "#FFFFFF"        # headings and the table label
    subtext: Hex = "#DBEAFE"     # branch, area and footer

    # Words
    header_text: str = Field("SCAN FOR MENU", max_length=40)
    table_prefix: str = Field("Table", max_length=16)
    footer_text: str = Field("", max_length=60)
    show_branch: bool = True
    show_region: bool = True

    # Sizes (pixels on the finished picture)
    header_size: int = Field(28, ge=14, le=60)
    table_size: int = Field(38, ge=24, le=90)
    subtitle_size: int = Field(20, ge=12, le=40)
    margin: int = Field(34, ge=18, le=64)
    radius: int = Field(14, ge=0, le=40)

    font: Literal["sans", "serif", "condensed"] = "sans"

    # The code itself
    module_style: Literal["square", "rounded", "dots", "gapped"] = "square"
    show_badge: bool = True
    badge_text: str = Field("SCAN FOR\nMENU", max_length=26)
    show_logo: bool = False

    @field_validator("accent", "paper", "code", "plate", "text", "subtext")
    @classmethod
    def _upper(cls, value: str) -> str:
        return value.upper()

    @field_validator("header_text", "table_prefix", "footer_text", "badge_text")
    @classmethod
    def _tidy(cls, value: str) -> str:
        return value.strip()


def _luminance(hex_colour: str) -> float:
    r, g, b = (int(hex_colour[i : i + 2], 16) / 255 for i in (1, 3, 5))

    def lin(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def contrast_ratio(a: str, b: str) -> float:
    la, lb = _luminance(a), _luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


# Below about 3:1 between the squares and what is behind them, phone cameras
# start to fail; the designer refuses rather than print codes nobody can scan.
MIN_CODE_CONTRAST = 3.0

# Ready-made looks: a template plus a palette that goes with it.
PRESETS: list[dict] = [
    {
        "key": "classic-blue", "name": "Classic blue", "design": {
            "template": "classic", "accent": "#2563EB", "paper": "#FFFFFF", "code": "#0F172A",
            "plate": "#FFFFFF", "text": "#FFFFFF", "subtext": "#DBEAFE", "font": "sans",
        },
    },
    {
        "key": "sweet1ne-gold", "name": "Sweet1NE gold", "design": {
            "template": "elegant", "accent": "#C9A24A", "paper": "#0E0E0E", "code": "#0E0E0E",
            "plate": "#FFFFFF", "text": "#E5E2E1", "subtext": "#B9A98A", "font": "serif",
            "header_text": "SCAN FOR THE MENU",
        },
    },
    {
        "key": "orange-pop", "name": "Orange pop", "design": {
            "template": "bold", "accent": "#FF8100", "paper": "#FFFFFF", "code": "#241C16",
            "plate": "#FFFFFF", "text": "#FFFFFF", "subtext": "#FFE9D3", "font": "sans",
        },
    },
    {
        "key": "clean-minimal", "name": "Clean minimal", "design": {
            "template": "minimal", "accent": "#241C16", "paper": "#FFFFFF", "code": "#241C16",
            "plate": "#FFFFFF", "text": "#241C16", "subtext": "#7A6E64", "font": "sans",
            "show_badge": False,
        },
    },
    {
        "key": "scan-frame", "name": "Scan frame", "design": {
            "template": "frame", "accent": "#E06E00", "paper": "#FFFFFF", "code": "#241C16",
            "plate": "#FFFFFF", "text": "#241C16", "subtext": "#7A6E64", "font": "condensed",
            "header_text": "SCAN ME",
        },
    },
    {
        "key": "table-ticket", "name": "Table ticket", "design": {
            "template": "ticket", "accent": "#2A2119", "paper": "#FBF7F2", "code": "#241C16",
            "plate": "#FFFFFF", "text": "#FFFFFF", "subtext": "#F3D9B8", "font": "sans",
        },
    },
]
