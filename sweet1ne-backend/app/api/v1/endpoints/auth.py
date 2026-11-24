from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from supabase import create_client

from app.core.security import CurrentStaff, get_current_staff
from app.db.session import get_db
from app.models.staff import Staff
from app.schemas.staff import StaffOut, ProfileOut, ProfileUpdate, PasswordChange
from app.models.branch import Branch
from app.models.role import Role
from app.core.config import settings
from app.core.supabase_client import get_supabase_admin
from app.api.v1.endpoints.staff import to_staff_out, can_view_pay, resolve_branch_slug

router = APIRouter()

@router.get("/me", response_model=StaffOut)
def get_me(
    current: CurrentStaff = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    staff = db.get(Staff, current.user_id)

    branch_slug = None
    if staff.branch_id is not None:
        branch = db.get(Branch, staff.branch_id)
        branch_slug = branch.slug if branch else None

    return StaffOut(
        id=staff.id,
        tenant_id=staff.tenant_id,
        branch_id=staff.branch_id,
        branch_slug=branch_slug,
        email=staff.email,
        full_name=staff.full_name,
        phone=staff.phone,
        picture_url=staff.picture_url,
        is_active=staff.is_active,
        role_name=current.role_name,
        permissions=list(current.permissions),
        is_super_admin=current.is_super_admin,
    )


# ---------------------------------------------------------------------------
# My profile — the signed-in person's own record, for anyone signed in.
# A super-admin or director never shows up as someone to manage on the Staff
# page, so this is where they change their own details and password.
# ---------------------------------------------------------------------------

# Only people allowed to see staff pay may change these about themselves.
_PRIVILEGED_FIELDS = (
    "email", "employment_type", "shift_pattern", "hire_date",
    "national_insurance_number", "right_to_work_verified", "salary", "pay_type", "notes",
)
_TEXT_FIELDS = (
    "full_name", "phone", "picture_url", "address", "emergency_contact_name",
    "emergency_contact_phone", "employment_type", "shift_pattern",
    "national_insurance_number", "pay_type", "notes",
)


def _profile_out(db: Session, member: Staff, current: CurrentStaff) -> ProfileOut:
    privileged = can_view_pay(current)
    role = db.get(Role, member.role_id) if member.role_id else None
    data = to_staff_out(
        member,
        role.name if role else current.role_name,
        resolve_branch_slug(db, member.branch_id),
        current.is_super_admin,
        True,
    ).model_dump()
    if not privileged:
        for field in ("national_insurance_number", "salary", "pay_type", "notes"):
            data[field] = None
        data["right_to_work_verified"] = False
    return ProfileOut(**data, can_edit_all=privileged)


@router.get("/me/profile", response_model=ProfileOut)
def get_my_profile(
    current: CurrentStaff = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    member = db.get(Staff, current.user_id)
    if member is None:
        raise HTTPException(status_code=404, detail="Profile not found")
    return _profile_out(db, member, current)


@router.patch("/me/profile", response_model=ProfileOut)
def update_my_profile(
    payload: ProfileUpdate,
    current: CurrentStaff = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    member = db.get(Staff, current.user_id)
    if member is None:
        raise HTTPException(status_code=404, detail="Profile not found")

    updates = payload.model_dump(exclude_unset=True)
    if not can_view_pay(current):
        for field in _PRIVILEGED_FIELDS:
            updates.pop(field, None)

    # Blank text means "clear it", except the name, which is how they are shown.
    for field in _TEXT_FIELDS:
        if field in updates and isinstance(updates[field], str):
            updates[field] = updates[field].strip() or None
    if "full_name" in updates and updates["full_name"] is None:
        raise HTTPException(status_code=400, detail="Name can't be blank.")

    new_email = None
    if "email" in updates:
        new_email = (updates.pop("email") or "").strip().lower()
        if "@" not in new_email or " " in new_email:
            raise HTTPException(status_code=400, detail="Enter a valid email address.")
        if new_email == member.email.lower():
            new_email = None
        else:
            taken = db.execute(
                select(Staff.id).where(Staff.email.ilike(new_email), Staff.id != member.id)
            ).first()
            if taken:
                raise HTTPException(status_code=409, detail="That email is already used by someone else.")

    for field, value in updates.items():
        setattr(member, field, value)

    if new_email:
        member.email = new_email
        db.flush()
        try:
            get_supabase_admin().auth.admin.update_user_by_id(
                str(member.id), {"email": new_email, "email_confirm": True}
            )
        except Exception as exc:
            db.rollback()
            raise HTTPException(status_code=400, detail=f"Couldn't change the sign-in email: {exc}")

    db.commit()
    db.refresh(member)
    return _profile_out(db, member, current)


@router.post("/me/password")
def change_my_password(
    payload: PasswordChange,
    current: CurrentStaff = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    member = db.get(Staff, current.user_id)
    if member is None:
        raise HTTPException(status_code=404, detail="Profile not found")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="The new password needs at least 8 characters.")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=400, detail="Choose a password different from the current one.")

    # Prove they know the current password before it can be replaced.
    try:
        create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY).auth.sign_in_with_password(
            {"email": member.email, "password": payload.current_password}
        )
    except Exception:
        raise HTTPException(status_code=400, detail="The current password is wrong.")

    try:
        get_supabase_admin().auth.admin.update_user_by_id(
            str(member.id), {"password": payload.new_password}
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Couldn't change the password: {exc}")
    return {"ok": True}
