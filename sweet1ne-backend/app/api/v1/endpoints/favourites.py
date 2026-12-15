from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import resolve_branch_from_qr
from app.db.session import get_db
from app.models.table import Table
from app.schemas.favourite import FavouriteSetIn, FavouritesOut, FavouritesSyncIn
from app.services import favourites

router = APIRouter()


@router.post("/public/favourites/sync", response_model=FavouritesOut)
def sync_favourites(
    payload: FavouritesSyncIn,
    table: Table = Depends(resolve_branch_from_qr),
    db: Session = Depends(get_db),
):
    ids = favourites.sync(db, table.branch.tenant_id, payload.guest_id, payload.local)
    db.commit()
    return FavouritesOut(menu_item_ids=ids)


@router.put("/public/favourites", status_code=204)
def set_favourite(
    payload: FavouriteSetIn,
    table: Table = Depends(resolve_branch_from_qr),
    db: Session = Depends(get_db),
):
    tenant_id = table.branch.tenant_id
    if not favourites.on_menu(db, tenant_id, [payload.menu_item_id]):
        raise HTTPException(status_code=404, detail="Menu item not found")
    favourites.set_favourite(db, tenant_id, payload.guest_id, payload.menu_item_id, payload.favourite)
    db.commit()
