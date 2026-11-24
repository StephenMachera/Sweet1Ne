import base64
import io
import logging
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import CurrentStaff, require_permission
from app.db.session import get_db
from app.models.branch import Branch
from app.models.table import Table
from app.models.tenant import Tenant
from app.schemas.qr_design import MIN_CODE_CONTRAST, PRESETS, QrDesign, contrast_ratio
from app.schemas.table import TableIn, TableOptionOut, TableOut, TableUpdate
from app.services.qr import build_table_qr
from app.core.supabase_client import get_supabase_admin
from app.core.security import settings

logger = logging.getLogger(__name__)
router = APIRouter()
# Helper Funtions
def _saved_design(tenant: Tenant | None) -> QrDesign:
    """The company's chosen QR look, or the original one if none was saved (or
    what was saved can't be read any more)."""
    blob = ((tenant.settings or {}) if tenant else {}).get("qr_design")
    try:
        return QrDesign(**blob) if blob else QrDesign()
    except Exception:
        return QrDesign()


def _data_url(png: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(png).decode()


def _sample(db: Session, staff: CurrentStaff) -> tuple[str, str]:
    """A real branch (name, slug) to draw sample codes with."""
    statement = select(Branch).where(Branch.tenant_id == staff.tenant_id).order_by(Branch.name)
    if staff.branch_id is not None:
        statement = statement.where(Branch.id == staff.branch_id)
    branch = db.execute(statement).scalars().first()
    return (branch.name, branch.slug) if branch else ("Your restaurant", "your-restaurant")


def _generate_and_store_qr(
    db: Session,
    table: Table
) -> str | None:
    """Renders and uploads the table's QR image. Supabase Storage uploads can
    fail transiently (network hiccups, and a storage3 bug that raises
    UnboundLocalError instead of the real error when the request itself
    can't complete) — this must never block creating/editing the table
    itself, since staff can always retry via the regenerate-QR action.
    """
    branch = db.get(Branch, table.branch_id)
    try:
        image = build_table_qr(
            branch_slug=branch.slug,
            qr_token=str(table.qr_token),
            table_number=table.number,
            region=table.region,
            branch_name=branch.name,
            design=_saved_design(db.get(Tenant, branch.tenant_id)),
        )
        path = f"{branch.tenant_id}/qr/{table.qr_token}.png"
        admin = get_supabase_admin()
        admin.storage.from_(settings.SUPABASE_STORAGE_BUCKET).upload(
            path,
            image,
            {"content-type": "image/png", "upsert": "true"}
        )
        url = admin.storage.from_(settings.SUPABASE_STORAGE_BUCKET).get_public_url(path)
        # Same file name each time, so a new design would be hidden behind the
        # browser's copy of the old picture; a changing tail makes it fetch the new one.
        return f"{url.rstrip('?')}?v={int(time.time())}"
    except Exception:
        logger.exception("Failed to generate/upload QR code for table %s", table.id)
        return None


@router.get("/qr-design")
def get_qr_design(
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db),
):
    """The saved design of the printable QR pictures, and the ready-made looks.
    Only head office can change it; everyone with Manage Tables can look."""
    return {
        "design": _saved_design(db.get(Tenant, staff.tenant_id)).model_dump(),
        "presets": PRESETS,
        "can_edit": staff.branch_id is None,
    }


@router.put("/qr-design")
def save_qr_design(
    design: QrDesign,
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db),
):
    """Saves the design. It is used for every code drawn from now on; codes
    already made keep their picture until they are regenerated."""
    if staff.branch_id is not None:
        raise HTTPException(status_code=403, detail="Only head office can change the QR design.")
    ratio = contrast_ratio(design.code, design.plate)
    if ratio < MIN_CODE_CONTRAST:
        raise HTTPException(
            status_code=400,
            detail="The code and what sits behind it are too close in colour, so phones could not scan it. Make one darker or lighter.",
        )
    tenant = db.get(Tenant, staff.tenant_id)
    tenant.settings = {**(tenant.settings or {}), "qr_design": design.model_dump()}
    db.commit()
    return {"design": design.model_dump()}


@router.post("/qr-design/preview")
def preview_qr_design(
    design: QrDesign,
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db),
):
    """A sample picture in the given (not yet saved) design, for the live preview."""
    name, slug = _sample(db, staff)
    png = build_table_qr(
        branch_slug=slug,
        qr_token="00000000-0000-0000-0000-000000000000",
        table_number=12,
        region="Terrace",
        branch_name=name,
        design=design,
    )
    ratio = contrast_ratio(design.code, design.plate)
    return {"image": _data_url(png), "contrast": round(ratio, 2), "scannable": ratio >= MIN_CODE_CONTRAST}


@router.post("/qr-design/gallery")
def qr_design_gallery(
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db),
):
    """Small pictures of each ready-made look, for the picker."""
    from PIL import Image

    name, slug = _sample(db, staff)
    out = []
    for preset in PRESETS:
        png = build_table_qr(
            branch_slug=slug,
            qr_token="00000000-0000-0000-0000-000000000000",
            table_number=12,
            region="Terrace",
            branch_name=name,
            design=preset["design"],
        )
        thumb = Image.open(io.BytesIO(png))
        thumb.thumbnail((260, 340))
        buffer = io.BytesIO()
        thumb.save(buffer, format="PNG", optimize=True)
        out.append({"key": preset["key"], "name": preset["name"], "design": preset["design"], "image": _data_url(buffer.getvalue())})
    return out


@router.post("/{table_id}/qr", response_model = TableOut)
def regenerate_qr(
    table_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db)
):
    table = db.get(Table, table_id)
    if table is None:
        raise HTTPException(status_code=404, detail="Table not found")
    branch = db.get(Branch, table.branch_id)
    if str(branch.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Table not found")
    if staff.branch_id is not None and str(table.branch_id) != staff.branch_id:
        raise HTTPException(status_code=403, detail="Not allowed to modify this table")


    qr_url = _generate_and_store_qr(db, table)
    if qr_url is None:
        raise HTTPException(status_code=502, detail="Couldn't generate the QR code right now. Please try again.")
    table.qr_code_url = qr_url
    db.commit()
    db.refresh(table)
    return table

@router.get("", response_model=list[TableOut | TableOptionOut])
def list_tables(
    branch_id: uuid.UUID | None = None,
    staff: CurrentStaff = Depends(require_permission("manage_tables", "place_orders")),
    db: Session = Depends(get_db),
):
    statement = select(Table).join(Branch, Table.branch_id == Branch.id).where(
        Branch.tenant_id == staff.tenant_id,
        Table.number > 0,  # 0 is the reserved "no table" entry, not a real table
    )
    if staff.branch_id is not None:
        statement = statement.where(Table.branch_id == staff.branch_id)
    elif branch_id is not None:
        statement = statement.where(Table.branch_id == branch_id)

    tables = db.execute(statement).scalars().all()

    can_manage = staff.is_super_admin or "manage_tables" in staff.permissions
    if can_manage:
        return tables

    return [TableOptionOut.model_validate(t) for t in tables]


@router.post("", response_model=TableOut)
def create_table(
    payload: TableIn,
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db),
):
    if payload.number < 1:
        raise HTTPException(status_code=400, detail="Table numbers start at 1.")
    if staff.branch_id is not None:
        branch_id = staff.branch_id
    else:
        if payload.branch_id is None:
            raise HTTPException(status_code=400, detail="branch_id is required for a director")
        branch = db.get(Branch, payload.branch_id)
        if branch is None or str(branch.tenant_id) != staff.tenant_id:
            raise HTTPException(status_code=404, detail="Branch not found")
        branch_id = payload.branch_id

    table = Table(
        branch_id=branch_id,
        region=payload.region,
        number=payload.number,
        seats=payload.seats,
    )
    db.add(table)
    db.commit()
    db.refresh(table)

    qr_url = _generate_and_store_qr(db, table)
    if qr_url is not None:
        table.qr_code_url = qr_url
        db.commit()
        db.refresh(table)

    return table


@router.patch("/{table_id}", response_model=TableOut)
def update_table(
    table_id: uuid.UUID,
    payload: TableUpdate,
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db),
):
    table = db.get(Table, table_id)
    if table is None:
        raise HTTPException(status_code=404, detail="Table not found")
    branch = db.get(Branch, table.branch_id)
    if str(branch.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Table not found")
    if staff.branch_id is not None and str(table.branch_id) != staff.branch_id:
        raise HTTPException(status_code=403, detail="Not allowed to edit this table")

    updates = payload.model_dump(exclude_unset=True)
    if updates.get("number") is not None and updates["number"] < 1:
        raise HTTPException(status_code=400, detail="Table numbers start at 1.")
    for field, value in updates.items():
        setattr(table, field, value)

    db.commit()
    db.refresh(table)

    # The number and region are printed on the QR image, so keep it in step.
    if "number" in updates or "region" in updates:
        qr_url = _generate_and_store_qr(db, table)
        if qr_url is not None:
            table.qr_code_url = qr_url
            db.commit()
            db.refresh(table)

    return table

@router.delete("/{table_id}", status_code=204)
def delete_table(
    table_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_tables")),
    db: Session = Depends(get_db),
):
    table = db.get(Table, table_id)
    if table is None:
        raise HTTPException(status_code=404, detail="Table not found")
    branch = db.get(Branch, table.branch_id)
    if str(branch.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Table not found")
    if staff.branch_id is not None and str(table.branch_id) != staff.branch_id:
        raise HTTPException(status_code=403, detail="Not allowed to delete this table")

    table.is_active = False
    db.commit()