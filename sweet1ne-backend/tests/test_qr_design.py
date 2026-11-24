"""The QR designer: pure rendering and validation, no database needed."""
import io

import pytest
from PIL import Image
from pydantic import ValidationError

from app.schemas.qr_design import MIN_CODE_CONTRAST, PRESETS, TEMPLATES, QrDesign, contrast_ratio
from app.services.qr import build_table_qr

TOKEN = "3f2a9c1e-1111-2222-3333-444455556666"


def render(design: dict | QrDesign | None = None, **kw) -> Image.Image:
    png = build_table_qr(
        branch_slug="lewisham",
        qr_token=TOKEN,
        table_number=kw.get("table_number", 12),
        region=kw.get("region", "Terrace"),
        branch_name=kw.get("branch_name", "Lewisham"),
        design=design,
    )
    return Image.open(io.BytesIO(png))


def test_default_design_still_draws_the_original_blue_look():
    image = render()
    assert image.getpixel((2, 2)) == (0x25, 0x63, 0xEB)  # the blue band


@pytest.mark.parametrize("preset", PRESETS, ids=[p["key"] for p in PRESETS])
def test_every_ready_made_look_draws(preset):
    image = render(preset["design"])
    assert image.width > 300 and image.height > image.width


def test_the_ready_made_looks_cover_every_template():
    assert {p["design"]["template"] for p in PRESETS} == set(TEMPLATES)


@pytest.mark.parametrize("style", ["square", "rounded", "dots", "gapped"])
def test_every_square_style_draws(style):
    assert render({"module_style": style}).width > 300


def test_long_words_are_shrunk_to_fit_not_cut_off():
    long = "A" * 40
    image = render({"header_text": long, "footer_text": "B" * 60, "table_prefix": "C" * 16}, branch_name="D" * 50)
    assert image.width < 700  # the picture does not grow to hold the text


def test_colours_must_be_six_digit_hex():
    with pytest.raises(ValidationError):
        QrDesign(accent="red")
    with pytest.raises(ValidationError):
        QrDesign(code="#12345")
    assert QrDesign(accent="#c9a24a").accent == "#C9A24A"


def test_sizes_are_kept_in_range():
    with pytest.raises(ValidationError):
        QrDesign(table_size=500)
    with pytest.raises(ValidationError):
        QrDesign(header_size=2)


def test_contrast_ratio_flags_unscannable_pairs():
    assert contrast_ratio("#000000", "#FFFFFF") == pytest.approx(21, rel=0.01)
    assert contrast_ratio("#EEEEEE", "#FFFFFF") < MIN_CODE_CONTRAST
    assert contrast_ratio("#0F172A", "#FFFFFF") > MIN_CODE_CONTRAST
