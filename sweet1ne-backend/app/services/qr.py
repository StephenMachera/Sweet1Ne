import io
from pathlib import Path

import qrcode
from PIL import Image, ImageChops, ImageDraw, ImageFont
from qrcode.constants import ERROR_CORRECT_H
from qrcode.image.styledpil import StyledPilImage
from qrcode.image.styles.colormasks import SolidFillColorMask
from qrcode.image.styles.moduledrawers.pil import (
    CircleModuleDrawer,
    GappedSquareModuleDrawer,
    RoundedModuleDrawer,
    SquareModuleDrawer,
)

from app.core.config import settings
from app.schemas.qr_design import QrDesign, _luminance

ASSETS = Path(__file__).resolve().parent.parent / "assets"
FONT_DIR = ASSETS / "fonts"
LOGO_PATH = ASSETS / "logo.png"

# Bundled with the app so the picture looks the same on a laptop and in the
# container, whatever fonts the machine has.
FAMILIES = {
    "sans": ("DejaVuSans-Bold.ttf", "DejaVuSans.ttf"),
    "serif": ("DejaVuSerif-Bold.ttf", "DejaVuSerif.ttf"),
    "condensed": ("DejaVuSansCondensed-Bold.ttf", "DejaVuSansCondensed.ttf"),
}

DRAWERS = {
    "square": SquareModuleDrawer,
    "rounded": RoundedModuleDrawer,
    "dots": CircleModuleDrawer,
    "gapped": GappedSquareModuleDrawer,
}

CANVAS_HEIGHT = 4000  # drawn tall, then cropped to what was used


def _font(family: str, size: int, bold: bool = True):
    name = FAMILIES.get(family, FAMILIES["sans"])[0 if bold else 1]
    try:
        return ImageFont.truetype(str(FONT_DIR / name), size)
    except OSError:
        try:
            return ImageFont.load_default(size)
        except TypeError:
            return ImageFont.load_default()


def _rgb(hex_colour: str) -> tuple[int, int, int]:
    return tuple(int(hex_colour[i : i + 2], 16) for i in (1, 3, 5))  # type: ignore[return-value]


def _on(fill_hex: str) -> str:
    """Black or white, whichever reads on this fill."""
    return "#FFFFFF" if _luminance(fill_hex) < 0.45 else "#111111"


def _measure(draw, text: str, font, tracking: int = 0) -> tuple[int, int]:
    box = draw.textbbox((0, 0), text, font=font)
    width = box[2] - box[0] + tracking * max(len(text) - 1, 0)
    return width, box[3] - box[1]


def _fit(draw, text: str, family: str, size: int, max_width: int, bold: bool = True, tracking: int = 0):
    """The font, shrunk until the text fits the width it has."""
    while size > 10:
        font = _font(family, size, bold)
        if _measure(draw, text, font, tracking)[0] <= max_width:
            return font
        size -= 1
    return _font(family, 10, bold)


def _text(draw, text: str, font, y: int, width: int, fill: str, tracking: int = 0) -> int:
    """Centred text; returns the y just under it."""
    w, h = _measure(draw, text, font, tracking)
    top_offset = draw.textbbox((0, 0), text, font=font)[1]
    x = (width - w) // 2
    if tracking:
        for ch in text:
            draw.text((x, y - top_offset), ch, fill=fill, font=font)
            x += draw.textlength(ch, font=font) + tracking
    else:
        draw.text((x, y - top_offset), text, fill=fill, font=font)
    return y + h


def _code_image(url: str, design: QrDesign, scale_box: int = 10) -> Image.Image:
    qr = qrcode.QRCode(version=None, error_correction=ERROR_CORRECT_H, box_size=scale_box, border=2)
    qr.add_data(url)
    qr.make(fit=True)
    return qr.make_image(
        image_factory=StyledPilImage,
        module_drawer=DRAWERS[design.module_style](),
        color_mask=SolidFillColorMask(back_color=_rgb(design.plate), front_color=_rgb(design.code)),
    ).convert("RGB")


def _badge(canvas: Image.Image, box: tuple[int, int, int, int], design: QrDesign):
    """A small plate in the middle of the code. Kept well under 20% of the code's
    area — error correction H tolerates about 30% loss, and these are printed
    once and scanned for months, so headroom matters more than size."""
    lines = [line.strip() for line in design.badge_text.splitlines() if line.strip()][:2]
    if not lines:
        return
    left, top, right, bottom = box
    size = right - left
    bw, bh = int(size * 0.30), int(size * (0.15 if len(lines) == 2 else 0.11))
    bx, by = left + (size - bw) // 2, top + (size - bh) // 2

    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle(
        (bx, by, bx + bw, by + bh), radius=int(bh * 0.28), fill=design.plate, outline=design.code, width=3
    )
    font = _fit(draw, max(lines, key=len), design.font, max(12, int(bh * 0.27)), bw - 18)
    heights = [_measure(draw, line, font)[1] for line in lines]
    gap = 4
    y = by + (bh - (sum(heights) + gap * (len(lines) - 1))) // 2
    for line, h in zip(lines, heights):
        _text_box(draw, line, font, y, bx, bw, design.code)
        y += h + gap


def _text_box(draw, text, font, y, left, width, fill):
    w, _ = _measure(draw, text, font)
    top_offset = draw.textbbox((0, 0), text, font=font)[1]
    draw.text((left + (width - w) // 2, y - top_offset), text, fill=fill, font=font)


def _logo(height: int, colour: str) -> Image.Image | None:
    """The Sweet1NE logo (white artwork) tinted to the text colour."""
    try:
        art = Image.open(LOGO_PATH).convert("RGBA")
    except OSError:
        return None
    art = art.crop(art.getbbox() or (0, 0, art.width, art.height))
    scale = height / art.height
    art = art.resize((max(1, int(art.width * scale)), height), Image.LANCZOS)
    tinted = Image.new("RGBA", art.size, _rgb(colour) + (255,))
    tinted.putalpha(ImageChops.multiply(art.getchannel("A"), Image.new("L", art.size, 255)))
    return tinted


def _paste_logo(canvas, y: int, width: int, design: QrDesign, height: int = 46) -> int:
    logo = _logo(height, design.text)
    if logo is None:
        return y
    canvas.paste(logo, ((width - logo.width) // 2, y), logo)
    return y + logo.height + 12


def _subtitle(branch_name: str, region: str | None, design: QrDesign) -> str:
    parts = []
    if design.show_branch and branch_name:
        parts.append(branch_name)
    if design.show_region and region:
        parts.append(region)
    return " · ".join(parts)


def _table_label(design: QrDesign, number: int) -> str:
    return f"{design.table_prefix} {number}".strip()


def _plate_and_code(canvas, draw, qr_img, top: int, width: int, design: QrDesign, outline: str | None = None) -> int:
    """The code on its plate, centred; returns the y just under the plate."""
    x = (width - qr_img.width) // 2
    pad = 10
    draw.rounded_rectangle(
        (x - pad, top - pad, x + qr_img.width + pad, top + qr_img.height + pad),
        radius=design.radius,
        fill=design.plate,
        outline=outline,
        width=3 if outline else 0,
    )
    canvas.paste(qr_img, (x, top))
    if design.show_badge:
        _badge(canvas, (x, top, x + qr_img.width, top + qr_img.height), design)
    return top + qr_img.height + pad


def _lines_block(draw, y: int, width: int, design: QrDesign, number: int, branch: str, region: str | None, *, table_fill: str, sub_fill: str, tracking: int = 0) -> int:
    inner = width - 2 * design.margin
    label = _table_label(design, number)
    f = _fit(draw, label, design.font, design.table_size, inner)
    y = _text(draw, label, f, y, width, table_fill)
    sub = _subtitle(branch, region, design)
    if sub:
        y += 10
        f = _fit(draw, sub, design.font, design.subtitle_size, inner, bold=False)
        y = _text(draw, sub, f, y, width, sub_fill)
    if design.footer_text:
        y += 14
        f = _fit(draw, design.footer_text, design.font, max(12, design.subtitle_size - 2), inner, bold=False)
        y = _text(draw, design.footer_text, f, y, width, sub_fill)
    return y


# ----------------------------------------------------------------- templates


def _classic(canvas, draw, qr_img, W, d: QrDesign, number, branch, region) -> int:
    inner = W - 2 * d.margin
    y = 20
    if d.show_logo:
        y = _paste_logo(canvas, y, W, d)
    if d.header_text:
        f = _fit(draw, d.header_text, d.font, d.header_size, inner)
        y = _text(draw, d.header_text, f, y, W, d.text) + 22
    y = _plate_and_code(canvas, draw, qr_img, y + 10, W, d) + 24
    return _lines_block(draw, y, W, d, number, branch, region, table_fill=d.text, sub_fill=d.subtext) + d.margin


def _minimal(canvas, draw, qr_img, W, d: QrDesign, number, branch, region) -> int:
    inner = W - 2 * d.margin
    y = 30
    if d.show_logo:
        y = _paste_logo(canvas, y, W, d)
    if d.header_text:
        f = _fit(draw, d.header_text, d.font, max(14, d.header_size - 8), inner, tracking=4)
        y = _text(draw, d.header_text, f, y, W, d.text, tracking=4) + 20
    y = _plate_and_code(canvas, draw, qr_img, y, W, d) + 22
    draw.line((W * 0.38, y, W * 0.62, y), fill=d.accent, width=3)
    y += 18
    y = _lines_block(draw, y, W, d, number, branch, region, table_fill=d.text, sub_fill=d.subtext)
    end = y + d.margin
    draw.rounded_rectangle((8, 8, W - 9, end - 9), radius=d.radius, outline=d.accent, width=3)
    return end


def _bold(canvas, draw, qr_img, W, d: QrDesign, number, branch, region) -> int:
    inner = W - 2 * d.margin
    y = 22
    if d.show_logo:
        y = _paste_logo(canvas, y, W, d)
    prefix = d.table_prefix.upper()
    if prefix:
        f = _fit(draw, prefix, d.font, max(16, d.header_size - 4), inner, tracking=6)
        y = _text(draw, prefix, f, y, W, d.subtext, tracking=6) + 16
    f = _fit(draw, str(number), d.font, int(d.table_size * 2.1), inner)
    y = _text(draw, str(number), f, y, W, d.text) + 22
    y = _plate_and_code(canvas, draw, qr_img, y, W, d) + 26
    if d.header_text:
        f = _fit(draw, d.header_text, d.font, d.header_size, inner - 40)
        tw, th = _measure(draw, d.header_text, f)
        pill_w, pill_h = tw + 56, th + 28
        left = (W - pill_w) // 2
        draw.rounded_rectangle((left, y, left + pill_w, y + pill_h), radius=pill_h // 2, fill=d.plate)
        _text_box(draw, d.header_text, f, y + 14, left, pill_w, d.accent if _luminance(d.accent) < 0.6 else "#111111")
        y += pill_h + 18
    sub = _subtitle(branch, region, d)
    if sub:
        f = _fit(draw, sub, d.font, d.subtitle_size, inner, bold=False)
        y = _text(draw, sub, f, y, W, d.subtext) + 6
    if d.footer_text:
        f = _fit(draw, d.footer_text, d.font, max(12, d.subtitle_size - 2), inner, bold=False)
        y = _text(draw, d.footer_text, f, y + 8, W, d.subtext)
    return y + d.margin


def _elegant(canvas, draw, qr_img, W, d: QrDesign, number, branch, region) -> int:
    inner = W - 2 * d.margin
    y = 44
    if d.show_logo:
        y = _paste_logo(canvas, y, W, d)
    if d.header_text:
        f = _fit(draw, d.header_text, d.font, max(14, d.header_size - 6), inner - 20, tracking=5)
        y = _text(draw, d.header_text, f, y, W, d.accent, tracking=5) + 14
    # a hairline with a small diamond in the middle
    mid = W // 2
    draw.line((mid - 70, y + 6, mid - 12, y + 6), fill=d.accent, width=2)
    draw.line((mid + 12, y + 6, mid + 70, y + 6), fill=d.accent, width=2)
    draw.polygon([(mid, y), (mid + 6, y + 6), (mid, y + 12), (mid - 6, y + 6)], fill=d.accent)
    y += 32
    y = _plate_and_code(canvas, draw, qr_img, y, W, d, outline=d.accent) + 30
    y = _lines_block(draw, y, W, d, number, branch, region, table_fill=d.text, sub_fill=d.subtext)
    end = y + 44
    draw.rounded_rectangle((10, 10, W - 11, end - 11), radius=max(d.radius - 6, 0), outline=d.accent, width=2)
    draw.rounded_rectangle((20, 20, W - 21, end - 21), radius=max(d.radius - 10, 0), outline=d.accent, width=1)
    return end


def _frame(canvas, draw, qr_img, W, d: QrDesign, number, branch, region) -> int:
    inner = W - 2 * d.margin
    y = 30
    if d.show_logo:
        y = _paste_logo(canvas, y, W, d)
    top = y + 20
    x = (W - qr_img.width) // 2
    end_plate = _plate_and_code(canvas, draw, qr_img, top, W, d)
    # four scan-corner brackets around the plate
    gap, arm, width = 22, 44, 7
    l, t, r, b = x - gap, top - gap, x + qr_img.width + gap, top + qr_img.height + gap
    for cx, cy, dx, dy in ((l, t, 1, 1), (r, t, -1, 1), (l, b, 1, -1), (r, b, -1, -1)):
        draw.line((cx, cy, cx + dx * arm, cy), fill=d.accent, width=width)
        draw.line((cx, cy, cx, cy + dy * arm), fill=d.accent, width=width)
    y = b + 22
    if d.header_text:
        f = _fit(draw, d.header_text, d.font, d.header_size, inner - 60)
        tw, th = _measure(draw, d.header_text, f)
        pill_w, pill_h = tw + 56, th + 26
        left = (W - pill_w) // 2
        draw.rounded_rectangle((left, y, left + pill_w, y + pill_h), radius=pill_h // 2, fill=d.accent)
        _text_box(draw, d.header_text, f, y + 13, left, pill_w, _on(d.accent))
        y += pill_h + 22
    return _lines_block(draw, y, W, d, number, branch, region, table_fill=d.text, sub_fill=d.subtext) + d.margin


def _ticket(canvas, draw, qr_img, W, d: QrDesign, number, branch, region) -> int:
    inner = W - 2 * d.margin
    # The coloured top is drawn on its own transparent layer, so its height can
    # be measured first and the colour laid underneath the words.
    layer = Image.new("RGBA", (W, 900), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    y = 26
    if d.show_logo:
        y = _paste_logo(layer, y, W, d)
    if d.header_text:
        f = _fit(ld, d.header_text, d.font, max(14, d.header_size - 4), inner, tracking=3)
        y = _text(ld, d.header_text, f, y, W, d.subtext, tracking=3) + 10
    label = _table_label(d, number)
    f = _fit(ld, label, d.font, int(d.table_size * 1.35), inner)
    y = _text(ld, label, f, y, W, d.text) + 14
    sub = _subtitle(branch, region, d)
    if sub:
        f = _fit(ld, sub, d.font, d.subtitle_size, inner, bold=False)
        y = _text(ld, sub, f, y, W, d.subtext) + 4
    block_end = y + 26

    draw.rounded_rectangle((0, -60, W, block_end), radius=max(d.radius, 6) + 10, fill=d.accent)
    canvas.paste(layer, (0, 0), layer)

    # perforation: a dashed line with a notch at each side
    py = block_end + 14
    for xx in range(26, W - 26, 22):
        draw.line((xx, py, xx + 11, py), fill=d.accent, width=3)
    for cx in (0, W):
        draw.ellipse((cx - 14, block_end - 6, cx + 14, block_end + 22), fill=d.paper)
    y = _plate_and_code(canvas, draw, qr_img, py + 30, W, d) + 24
    if d.footer_text:
        f = _fit(draw, d.footer_text, d.font, max(12, d.subtitle_size - 2), inner, bold=False)
        y = _text(draw, d.footer_text, f, y, W, d.accent) + 6
    return y + d.margin


TEMPLATE_FUNCS = {
    "classic": _classic,
    "minimal": _minimal,
    "bold": _bold,
    "elegant": _elegant,
    "frame": _frame,
    "ticket": _ticket,
}

# Which colour fills the page behind each design.
def _background(d: QrDesign) -> str:
    return d.accent if d.template in ("classic", "bold") else d.paper


def build_table_qr(
    *,
    branch_slug: str,
    qr_token: str,
    table_number: int,
    region: str | None,
    branch_name: str,
    design: QrDesign | dict | None = None,
) -> bytes:
    """Printable QR code for one table, in the company's chosen design. Every
    design keeps the code itself on a plate that contrasts with the squares, so
    scanning stays reliable whatever colours were picked."""
    d = design if isinstance(design, QrDesign) else QrDesign(**(design or {}))
    url = f"{settings.FRONTEND_URL}/{branch_slug}/order?table={qr_token}"

    qr_img = _code_image(url, d)
    width = qr_img.width + d.margin * 2

    canvas = Image.new("RGB", (width, CANVAS_HEIGHT), _background(d))
    draw = ImageDraw.Draw(canvas)
    height = TEMPLATE_FUNCS[d.template](canvas, draw, qr_img, width, d, table_number, branch_name, region)
    canvas = canvas.crop((0, 0, width, height))

    buffer = io.BytesIO()
    canvas.save(buffer, format="PNG")
    return buffer.getvalue()
