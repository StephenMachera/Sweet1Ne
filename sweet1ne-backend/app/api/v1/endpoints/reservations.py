import uuid
from datetime import date, datetime, time, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import CurrentStaff, require_permission
from app.core.utils import SPAM_EMAIL_MESSAGE, is_spam_email
from app.db.session import get_db
from app.models.branch import Branch
from app.models.newsletter_subscriber import NewsletterSubscriber
from app.models.reservation import Reservation
from app.models.staff import Staff
from app.models.tenant import Tenant
from app.schemas.reservation import (
    ReservationDecision,
    ReservationIn,
    ReservationOut,
    ReservationPublicOut,
    ReservationReadIn,
)
from app.services.email.client import send_email
from app.services.turnstile import verify_turnstile
from app.services.email.templates import (
    enquiry_notification,
    enquiry_reply,
    reservation_confirmed,
    reservation_declined,
    reservation_received,
)

router = APIRouter()

VALID_TYPES = {"table", "private", "enquiry"}


def _to_out(db: Session, reservation: Reservation) -> ReservationOut:
    out = ReservationOut.model_validate(reservation)

    branch = db.get(Branch, reservation.branch_id)
    out.branch_name = branch.name if branch else None

    if reservation.handled_by_staff_id:
        staff = db.get(Staff, reservation.handled_by_staff_id)
        out.handled_by_name = staff.full_name if staff else None

    return out


# --- Public ------------------------------------------------------------


@router.post("/public/reservations", response_model=ReservationPublicOut)
async def create_reservation(
    payload: ReservationIn,
    request: Request,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """A request, not a booking — nothing is confirmed until a manager says so."""
    if payload.website:
        # Honeypot tripped — a real visitor never sees this field. Report
        # success without touching the database, so whatever's submitting
        # this has no way to tell it was caught and doesn't come back
        # smarter.
        return ReservationPublicOut(
            id=uuid.uuid4(),
            status="pending",
            branch_name="",
            requested_at=payload.requested_at,
        )

    if is_spam_email(payload.email):
        raise HTTPException(status_code=400, detail=SPAM_EMAIL_MESSAGE)

    if payload.reservation_type not in VALID_TYPES:
        raise HTTPException(status_code=400, detail="Unknown reservation type")

    is_enquiry = payload.reservation_type == "enquiry"

    # Only the Contact form's widget sends a token today — a real booking
    # made through the reservation form never gets asked for one.
    if is_enquiry:
        client_ip = request.client.host if request.client else None
        if not await verify_turnstile(payload.turnstile_token, client_ip):
            raise HTTPException(status_code=400, detail="Please try that again.")

    # An enquiry has no party or date — it's a message, not a booking.
    if not is_enquiry:
        if payload.party_size < 1:
            raise HTTPException(status_code=400, detail="Party size must be at least one.")

        if payload.requested_at is None:
            raise HTTPException(status_code=400, detail="Please choose a date and time.")

        if payload.requested_at < datetime.now(timezone.utc):
            raise HTTPException(
                status_code=400, detail="Please choose a date and time in the future."
            )

    if is_enquiry and not payload.notes:
        raise HTTPException(status_code=400, detail="Please tell us what you'd like to ask.")

    branch = db.get(Branch, payload.branch_id)
    if branch is None or not branch.is_active:
        raise HTTPException(status_code=404, detail="Branch not found")

    reservation = Reservation(
        tenant_id=branch.tenant_id,
        branch_id=branch.id,
        name=payload.name.strip(),
        email=payload.email.strip().lower(),
        phone=payload.phone.strip(),
        reservation_type=payload.reservation_type,
        party_size=payload.party_size,
        # An enquiry has no time of its own; storing "now" keeps the list
        # sortable without pretending it's a booking.
        requested_at=payload.requested_at or datetime.now(timezone.utc),
        occasion=payload.occasion,
        notes=payload.notes,
        marketing_consent=payload.marketing_consent,
        status="pending",
    )

    db.add(reservation)

    # Booking a table is not consent to be marketed to — only the separate
    # tick counts, and it's recorded with a timestamp so consent can be
    # demonstrated later.
    if payload.marketing_consent:
        existing = db.execute(
            select(NewsletterSubscriber).where(
                NewsletterSubscriber.email == reservation.email
            )
        ).scalars().first()

        if existing is None:
            db.add(
                NewsletterSubscriber(
                    tenant_id=branch.tenant_id,
                    email=reservation.email,
                    source="reservation",
                )
            )

    db.commit()
    db.refresh(reservation)

    # Sent after the response, so a slow mail API doesn't hold up the form.
    subject, html = reservation_received.render(
        name=reservation.name,
        branch_name=branch.name,
        party_size=reservation.party_size,
        requested_at=reservation.requested_at,
        reservation_type=reservation.reservation_type,
    )
    background.add_task(
        send_email,
        to=reservation.email,
        subject=subject,
        html=html,
        reply_to=settings.EMAIL_REPLY_TO,
    )

    # Bookings get checked because service depends on them. An enquiry
    # would otherwise sit in the dashboard unread, so the team is told.
    if is_enquiry:
        staff_subject, staff_html = enquiry_notification.render(
            name=reservation.name,
            email=reservation.email,
            phone=reservation.phone,
            branch_name=branch.name,
            subject=reservation.occasion,
            message=reservation.notes,
            received_at=reservation.created_at,
        )

        for recipient in [
            address.strip()
            for address in settings.STAFF_NOTIFY_EMAIL.split(",")
            if address.strip()
        ]:
            background.add_task(
                send_email,
                to=recipient,
                subject=staff_subject,
                html=staff_html,
                # Replying reaches the customer directly, which is the whole
                # point of a notification during service.
                reply_to=reservation.email,
                from_name=f"Sweet1NE {branch.name}",
            )

    return ReservationPublicOut(
        id=reservation.id,
        status=reservation.status,
        branch_name=branch.name,
        requested_at=reservation.requested_at,
    )

    

# --- Staff -------------------------------------------------------------


@router.get("/reservations", response_model=list[ReservationOut])
def list_reservations(
    status: str | None = None,
    upcoming_only: bool = True,
    staff: CurrentStaff = Depends(require_permission("manage_reservations", "manage_inbox")),
    db: Session = Depends(get_db),
):
    statement = select(Reservation).where(Reservation.tenant_id == staff.tenant_id)

    if staff.branch_id is not None:
        statement = statement.where(Reservation.branch_id == staff.branch_id)

    # manage_inbox on its own only ever sees enquiries (Inbox's own rows) —
    # real table/private bookings stay visible only to manage_reservations,
    # same inner-narrowing pattern as the station endpoints' own permission
    # check.
    if not (staff.is_super_admin or "manage_reservations" in staff.permissions):
        statement = statement.where(Reservation.reservation_type == "enquiry")

    if status:
        statement = statement.where(Reservation.status == status)

    if upcoming_only:
        today_start = datetime.combine(datetime.now(timezone.utc).date(), time.min, tzinfo=timezone.utc)
        # An enquiry has no date at all — "upcoming" doesn't apply to it, so
        # it should never be filtered out by this check. It's stored with
        # requested_at set to its submission time (for sorting), not NULL,
        # so it needs its own clause here rather than relying on the NULL one.
        statement = statement.where(
            or_(
                Reservation.requested_at >= today_start,
                Reservation.requested_at.is_(None),
                Reservation.reservation_type == "enquiry",
            )
        )

    # Soonest first — the ones needing an answer are the ones happening next.
    reservations = db.execute(
        statement.order_by(Reservation.requested_at.asc())
    ).scalars().all()

    return [_to_out(db, r) for r in reservations]


def _require_reservation_access(staff: CurrentStaff, reservation: Reservation) -> None:
    """manage_inbox on its own only ever reaches enquiries — a real
    table/private booking needs manage_reservations, same as the list
    endpoint's own narrowing."""
    if reservation.reservation_type != "enquiry" and not (
        staff.is_super_admin or "manage_reservations" in staff.permissions
    ):
        raise HTTPException(status_code=403, detail="Not allowed to handle this reservation")


@router.patch("/reservations/{reservation_id}", response_model=ReservationOut)
async def decide_reservation(
    reservation_id: uuid.UUID,
    payload: ReservationDecision,
    background: BackgroundTasks,
    staff: CurrentStaff = Depends(require_permission("manage_reservations", "manage_inbox")),
    db: Session = Depends(get_db),
):
    """Confirm or decline — either way the customer hears back. An enquiry
    reply doesn't decide anything, so "pending" (its own current status) is
    allowed too — it just carries a staff_message the guest gets emailed."""
    if payload.status not in {"pending", "confirmed", "declined", "cancelled"}:
        raise HTTPException(status_code=400, detail="Unknown status")

    reservation = db.get(Reservation, reservation_id)
    if reservation is None or str(reservation.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Reservation not found")
    if staff.branch_id is not None and str(reservation.branch_id) != staff.branch_id:
        raise HTTPException(status_code=403, detail="Not allowed to handle this reservation")
    _require_reservation_access(staff, reservation)

    reservation.status = payload.status
    reservation.staff_message = payload.staff_message
    reservation.handled_by_staff_id = staff.user_id
    reservation.handled_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(reservation)

    branch = db.get(Branch, reservation.branch_id)
    branch_settings = branch.settings or {}

    # An enquiry has no date or party size to confirm/decline in the first
    # place — a staff reply there is just an answer to what they wrote in,
    # sent for real (not the admin's own mailto: link, which only worked if
    # their OS had a mail client configured and they remembered to hit send).
    if reservation.reservation_type == "enquiry":
        if payload.staff_message:
            subject, html = enquiry_reply.render(
                name=reservation.name,
                branch_name=branch.name,
                original_message=reservation.notes,
                staff_message=reservation.staff_message,
            )
            background.add_task(
                send_email,
                to=reservation.email,
                subject=subject,
                html=html,
                reply_to=settings.EMAIL_REPLY_TO,
            )
    else:
        if payload.status == "confirmed":
            subject, html = reservation_confirmed.render(
                name=reservation.name,
                branch_name=branch.name,
                branch_address=branch.address,
                branch_phone=branch.phone,
                party_size=reservation.party_size,
                requested_at=reservation.requested_at,
                staff_message=reservation.staff_message,
            )
            background.add_task(
                send_email,
                to=reservation.email,
                subject=subject,
                html=html,
                reply_to=settings.EMAIL_REPLY_TO,
            )

        elif payload.status == "declined":
            subject, html = reservation_declined.render(
                name=reservation.name,
                branch_name=branch.name,
                branch_phone=branch.phone,
                requested_at=reservation.requested_at,
                staff_message=reservation.staff_message,
            )
            background.add_task(
                send_email,
                to=reservation.email,
                subject=subject,
                html=html,
                reply_to=settings.EMAIL_REPLY_TO,
            )

    return _to_out(db, reservation)


@router.patch("/reservations/{reservation_id}/read", response_model=ReservationOut)
def mark_reservation_read(
    reservation_id: uuid.UUID,
    payload: ReservationReadIn,
    staff: CurrentStaff = Depends(require_permission("manage_reservations", "manage_inbox")),
    db: Session = Depends(get_db),
):
    """Separate from deciding a reservation — opening or un-reading a row
    doesn't confirm/decline anything and shouldn't stamp handled_by/handled_at
    or email the guest."""
    reservation = db.get(Reservation, reservation_id)
    if reservation is None or str(reservation.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Reservation not found")
    if staff.branch_id is not None and str(reservation.branch_id) != staff.branch_id:
        raise HTTPException(status_code=403, detail="Not allowed to handle this reservation")
    _require_reservation_access(staff, reservation)

    reservation.is_read = payload.is_read
    db.commit()
    db.refresh(reservation)
    return _to_out(db, reservation)


@router.delete("/reservations/{reservation_id}", status_code=204)
def delete_reservation(
    reservation_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_reservations", "manage_inbox")),
    db: Session = Depends(get_db),
):
    """For obvious spam — a real declined/cancelled booking stays on record
    instead; this is only for rows that were never a real enquiry."""
    reservation = db.get(Reservation, reservation_id)
    if reservation is None or str(reservation.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Reservation not found")
    if staff.branch_id is not None and str(reservation.branch_id) != staff.branch_id:
        raise HTTPException(status_code=403, detail="Not allowed to remove this")
    _require_reservation_access(staff, reservation)

    db.delete(reservation)
    db.commit()