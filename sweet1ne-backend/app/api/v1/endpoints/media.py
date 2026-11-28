import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.security import CurrentStaff, require_permission
from app.db.session import get_db
from app.models.media import Media, MediaFolder
from app.schemas.media import MediaFolderIn, MediaFolderOut, MediaIn, MediaMove, MediaOut

router = APIRouter()

# Media is shared by menu, events, promotions and marketing, so it has its
# own permission key rather than riding on any one of theirs.


def _own_folder(db: Session, staff: CurrentStaff, folder_id: uuid.UUID) -> MediaFolder:
    folder = db.get(MediaFolder, folder_id)
    if folder is None or str(folder.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Folder not found")
    return folder


def _name_is_free(db: Session, staff: CurrentStaff, name: str, keeping: uuid.UUID | None = None) -> None:
    statement = select(MediaFolder.id).where(
        MediaFolder.tenant_id == staff.tenant_id,
        func.lower(MediaFolder.name) == name.lower(),
    )
    if keeping is not None:
        statement = statement.where(MediaFolder.id != keeping)
    if db.execute(statement).first() is not None:
        raise HTTPException(status_code=409, detail="There's already a folder with that name.")


@router.get("/folders", response_model=list[MediaFolderOut])
def list_folders(
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    statement = (
        select(MediaFolder)
        .where(MediaFolder.tenant_id == staff.tenant_id)
        .order_by(func.lower(MediaFolder.name))
    )
    return db.execute(statement).scalars().all()


@router.post("/folders", response_model=MediaFolderOut)
def create_folder(
    payload: MediaFolderIn,
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    _name_is_free(db, staff, payload.name)
    folder = MediaFolder(name=payload.name, tenant_id=staff.tenant_id)
    db.add(folder)
    db.commit()
    db.refresh(folder)
    return folder


@router.patch("/folders/{folder_id}", response_model=MediaFolderOut)
def rename_folder(
    folder_id: uuid.UUID,
    payload: MediaFolderIn,
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    folder = _own_folder(db, staff, folder_id)
    _name_is_free(db, staff, payload.name, keeping=folder.id)
    folder.name = payload.name
    db.commit()
    db.refresh(folder)
    return folder


@router.delete("/folders/{folder_id}", status_code=204)
def remove_folder(
    folder_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    """Removes the shelf only. Its pictures become unsorted."""
    folder = _own_folder(db, staff, folder_id)
    db.execute(update(Media).where(Media.folder_id == folder.id).values(folder_id=None))
    db.delete(folder)
    db.commit()


@router.post("/move", response_model=list[MediaOut])
def move_media(
    payload: MediaMove,
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    if payload.folder_id is not None:
        _own_folder(db, staff, payload.folder_id)
    items = (
        db.execute(select(Media).where(Media.id.in_(payload.ids), Media.tenant_id == staff.tenant_id))
        .scalars()
        .all()
    )
    if len(items) != len(set(payload.ids)):
        raise HTTPException(status_code=404, detail="Media not found")
    for item in items:
        item.folder_id = payload.folder_id
    db.commit()
    for item in items:
        db.refresh(item)
    return items


@router.get("", response_model=list[MediaOut])
def list_media(
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    statement = select(Media).where(Media.tenant_id == staff.tenant_id).order_by(Media.created_at.desc())
    return db.execute(statement).scalars().all()


@router.post("", response_model=MediaOut)
def create_media(
    payload: MediaIn,
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    if payload.folder_id is not None:
        _own_folder(db, staff, payload.folder_id)
    media = Media(**payload.model_dump(), tenant_id=staff.tenant_id)
    db.add(media)
    db.commit()
    db.refresh(media)
    return media


@router.delete("/{media_id}", status_code=204)
def remove_media(
    media_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_media")),
    db: Session = Depends(get_db),
):
    media = db.get(Media, media_id)
    if media is None or str(media.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Media not found")
    if media.locked:
        raise HTTPException(status_code=403, detail="This one's part of the house set and can't be removed.")

    db.delete(media)
    db.commit()
