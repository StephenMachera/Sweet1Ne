import io
import uuid

from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from app.core.security import CurrentStaff, get_current_staff
from app.core.supabase_client import get_supabase_admin
from app.core.config import settings

router = APIRouter()


def _shrink_photo(data: bytes, content_type: str) -> tuple[bytes, str, str]:
    """Resize a big photo and re-save it as WebP. Returns (bytes, type, ext).

    A phone photo is often 3-5 MB; every guest who opens the menu would
    download it. Anything we can't read, animated GIFs, and files that would
    not get smaller are kept exactly as uploaded.
    """
    if content_type == "image/gif":
        return data, content_type, "gif"
    try:
        from PIL import Image, ImageOps

        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img)  # keep the way up the camera recorded
        img.thumbnail((MAX_PHOTO_SIDE, MAX_PHOTO_SIDE))
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA" if "transparency" in img.info else "RGB")
        out = io.BytesIO()
        img.save(out, "WEBP", quality=82, method=4)
        if out.tell() >= len(data):
            return data, content_type, ""
        return out.getvalue(), "image/webp", "webp"
    except Exception:
        return data, content_type, ""


IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"]
VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"]
ALLOWED_TYPES = IMAGE_TYPES + VIDEO_TYPES
IMAGE_MAX_BYTES = 5 * 1024 * 1024  # 5 MB
VIDEO_MAX_BYTES = 25 * 1024 * 1024  # 25 MB — the media library's films
MAX_PHOTO_SIDE = 1600  # px — plenty for a phone screen, far below a camera original
ALLOWED_FOLDERS = {"branches", "staff", "menu-items", "misc", "events", "media"}
@router.post("/images")
async def upload_image(
    file: UploadFile = File(...),
    folder: str = "misc",
    staff: CurrentStaff = Depends(get_current_staff),
):
    if folder not in ALLOWED_FOLDERS:
        raise HTTPException(status_code=400, detail="Unknown upload folder.")

    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Only JPEG, PNG, WebP images or MP4/WebM/MOV films are allowed.")

    is_video = file.content_type in VIDEO_TYPES
    max_bytes = VIDEO_MAX_BYTES if is_video else IMAGE_MAX_BYTES

    contents = await file.read()
    if len(contents) > max_bytes:
        limit = "25 MB" if is_video else "5 MB"
        raise HTTPException(status_code=400, detail=f"File must be smaller than {limit}.")

    content_type = file.content_type
    extension = (file.filename or "").rsplit(".", 1)[-1].lower() or "jpg"
    if not is_video:
        contents, content_type, new_ext = _shrink_photo(contents, content_type)
        extension = new_ext or extension
    path = f"{staff.tenant_id}/{folder}/{uuid.uuid4()}.{extension}"

    admin = get_supabase_admin()
    admin.storage.from_(settings.SUPABASE_STORAGE_BUCKET).upload(
        path,
        contents,
        {
            "content-type": content_type,
            "upsert": "false",
            # The name is random per upload, so a copy never changes: let
            # browsers and CDNs keep it for a year.
            "cache-control": "31536000",
        },
    )

    public_url = admin.storage.from_(settings.SUPABASE_STORAGE_BUCKET).get_public_url(path)
    return {"url": public_url}