import asyncio
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import false, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import CurrentStaff, require_permission
from app.db.session import SessionLocal, get_db

from app.models.campigns import Campaign
from app.models.newsletter_subscriber import NewsletterSubscriber
from app.models.reservation import Reservation
from app.models.campaign_recipient import CampaignRecipient

from app.services.email.campaign_renderer import render_campaign
from app.services.email.client import send_email

from app.schemas.campaign import (
    CampaignIn,
    CampaignOut,
    PreviewOut,
    RecipientOut,
    SendIn,
    TestSendIn,
)

router = APIRouter()

# A small pause between sends. Not fast, but it keeps well clear of rate
# limits and spreads the load — which matters more than speed when the same
# domain also sends booking confirmations.
SEND_DELAY_SECONDS = 0.12

# How long since a real booking counts as "gone quiet", and how many real
# bookings count as "a regular" — same thresholds Promotion audience
# targeting already uses for guest_id visits, applied here to reservation
# history instead, since that's the only guest activity actually tied to an
# email address.
QUIET_DAYS = 50
REGULAR_VISITS = 4

# The audience recorded on a campaign that went to hand-picked people.
PICKED = "picked"


def _reservation_activity(db: Session, tenant_id: uuid.UUID) -> dict[str, tuple[int, datetime]]:
    """Each email's real booking count and most recent booking — an
    enquiry isn't a visit, so it's excluded."""
    rows = db.execute(
        select(Reservation.email, func.count(Reservation.id), func.max(Reservation.created_at))
        .where(Reservation.tenant_id == tenant_id, Reservation.reservation_type != "enquiry")
        .group_by(Reservation.email)
    ).all()
    return {email: (count, last_at) for email, count, last_at in rows}


def _audience_emails(db: Session, tenant_id: uuid.UUID, audience: str) -> set[str] | None:
    """The specific emails that qualify for "quiet"/"regular" — None means
    the caller should fall back to its own source-based filter instead."""
    if audience not in ("quiet", "regular"):
        return None

    activity = _reservation_activity(db, tenant_id)
    now = datetime.now(timezone.utc)
    matches: set[str] = set()
    for email, (count, last_at) in activity.items():
        if audience == "regular" and count >= REGULAR_VISITS:
            matches.add(email)
        elif audience == "quiet" and (now - last_at).days >= QUIET_DAYS:
            matches.add(email)
    return matches


def _apply_audience(statement, audience: str, db: Session, tenant_id: uuid.UUID):
    if audience == "website":
        return statement.where(NewsletterSubscriber.source == "website")
    if audience == "booking":
        return statement.where(NewsletterSubscriber.source == "reservation")
    if audience == "qr":
        return statement.where(NewsletterSubscriber.source == "qr")
    emails = _audience_emails(db, tenant_id, audience)
    if emails is not None:
        return statement.where(NewsletterSubscriber.email.in_(emails))
    if audience == PICKED:
        # Who was picked isn't an audience that can be worked out again, so it
        # must never fall through to "everyone".
        return statement.where(false())
    return statement  # "active" — everyone subscribed, however they joined


def _recipients_statement(db: Session, tenant_id, audience: str, subscriber_ids: list[uuid.UUID] | None):
    """Who a send goes to. Opted-out people are never included, picked or not."""
    statement = select(NewsletterSubscriber).where(
        NewsletterSubscriber.tenant_id == tenant_id,
        NewsletterSubscriber.is_subscribed == True,
    )
    if subscriber_ids is not None:
        return statement.where(NewsletterSubscriber.id.in_(subscriber_ids))
    return _apply_audience(statement, audience, db, tenant_id)



@router.get("", response_model=list[CampaignOut])
def list_campaigns(
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    return db.execute(
        select(Campaign)
        .where(Campaign.tenant_id == staff.tenant_id)
        .order_by(Campaign.updated_at.desc())
    ).scalars().all()


# Registered before /{campaign_id} so "audience-counts" isn't swallowed as
# a campaign id — FastAPI matches routes in declaration order.
@router.get("/audience-counts")
def audience_counts(
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    """How many subscribed people fall into each audience right now — real
    counts, not staff previews, computed the same way sending would filter
    them."""
    base = select(NewsletterSubscriber).where(
        NewsletterSubscriber.tenant_id == staff.tenant_id,
        NewsletterSubscriber.is_subscribed == True,
    )

    def count(audience: str) -> int:
        statement = _apply_audience(base, audience, db, staff.tenant_id)
        return len(db.execute(statement).scalars().all())

    return {
        "active": count("active"),
        "website": count("website"),
        "qr": count("qr"),
        "booking": count("booking"),
        "quiet": count("quiet"),
        "regular": count("regular"),
    }


@router.get("/recipients", response_model=list[RecipientOut])
def list_recipients(
    audience: str = "active",
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    """Everyone who can be mailed, for picking by hand before a send. Each is
    marked with whether the campaign's audience would include them."""
    people = db.execute(
        _recipients_statement(db, staff.tenant_id, "active", None).order_by(
            NewsletterSubscriber.consented_at.desc(), NewsletterSubscriber.email
        )
    ).scalars().all()
    matching = set(
        db.execute(
            _recipients_statement(db, staff.tenant_id, audience, None).with_only_columns(
                NewsletterSubscriber.id
            )
        ).scalars()
    )
    return [
        RecipientOut(id=p.id, email=p.email, source=p.source, in_audience=p.id in matching)
        for p in people
    ]


@router.post("", response_model=CampaignOut)
def create_campaign(
    payload: CampaignIn,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    if staff.branch_id is not None:
        raise HTTPException(
            status_code=403,
            detail="Campaigns are sent centrally rather than per branch.",
        )
    campaign = Campaign(
        tenant_id=staff.tenant_id,
        created_by_staff_id=staff.user_id,
        **payload.model_dump(),
    )
    db.add(campaign)
    db.commit()
    db.refresh(campaign)
    return campaign


@router.get("/{campaign_id}", response_model=CampaignOut)
def get_campaign(
    campaign_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    campaign = db.get(Campaign, campaign_id)
    if campaign is None or str(campaign.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return campaign


@router.patch("/{campaign_id}", response_model=CampaignOut)
def update_campaign(
    campaign_id: uuid.UUID,
    payload: CampaignIn,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    if staff.branch_id is not None:
        raise HTTPException(
            status_code=403,
            detail="Campaigns are sent centrally rather than per branch.",
        )
    campaign = db.get(Campaign, campaign_id)
    if campaign is None or str(campaign.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # A sent campaign is a record of what went out — editing it would make
    # that record a lie.
    if campaign.status in {"sent", "sending"}:
        raise HTTPException(
            status_code=400, detail="This campaign has already been sent."
        )

    for field, value in payload.model_dump().items():
        setattr(campaign, field, value)

    db.commit()
    db.refresh(campaign)
    return campaign


@router.post("/{campaign_id}/duplicate", response_model=CampaignOut)
def duplicate_campaign(
    campaign_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    """Templates by the back door — last Christmas's campaign becomes this
    year's starting point."""
    original = db.get(Campaign, campaign_id)
    if original is None or str(original.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if staff.branch_id is not None:
        raise HTTPException(
            status_code=403,
            detail="Campaigns are sent centrally rather than per branch.",
        )

    copy = Campaign(
        tenant_id=staff.tenant_id,
        created_by_staff_id=staff.user_id,
        name=f"{original.name} (copy)",
        subject=original.subject,
        preheader=original.preheader,
        blocks=original.blocks,
        background=original.background,
        background_animated=original.background_animated,
        # A hand-picked list belongs to the send it was picked for.
        audience="active" if original.audience == PICKED else original.audience,
        channels=original.channels,
        map_id=original.map_id,
        status="draft",
    )
    db.add(copy)
    db.commit()
    db.refresh(copy)
    return copy


@router.delete("/{campaign_id}", status_code=204)
def delete_campaign(
    campaign_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    campaign = db.get(Campaign, campaign_id)
    if staff.branch_id is not None:
        raise HTTPException(
            status_code=403,
            detail="Campaigns are sent centrally rather than per branch.",
        )
    if campaign is None or str(campaign.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if campaign.status == "sent":
        raise HTTPException(
            status_code=400, detail="Sent campaigns are kept as a record."
        )

    db.delete(campaign)
    db.commit()


@router.post("/preview", response_model=PreviewOut)
def preview_campaign(
    payload: CampaignIn,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
):
    """Renders without saving, so the editor can show a live preview."""
    return PreviewOut(
        html=render_campaign(
            subject=payload.subject,
            preheader=payload.preheader,
            blocks=payload.blocks,
            recipient_email="preview@example.com",
            site_url=settings.FRONTEND_URL,
            background=payload.background,
            background_animated=payload.background_animated,
        )
    )


@router.post("/{campaign_id}/test", status_code=202)
async def send_test(
    campaign_id: uuid.UUID,
    payload: TestSendIn,
    background: BackgroundTasks,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    campaign = db.get(Campaign, campaign_id)
    if campaign is None or str(campaign.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")

    html = render_campaign(
        subject=campaign.subject,
        preheader=campaign.preheader,
        blocks=campaign.blocks,
        recipient_email=payload.email,
        site_url=settings.FRONTEND_URL,
        background=campaign.background,
        background_animated=campaign.background_animated,
    )

    background.add_task(
        send_email,
        to=payload.email,
        subject=f"[Test] {campaign.subject}",
        html=html,
        reply_to=settings.EMAIL_REPLY_TO,
    )




async def _send_to_list(
    campaign_id: uuid.UUID, tenant_id: uuid.UUID, subscriber_ids: list[uuid.UUID] | None = None
) -> None:
    """Sends the campaign, one recipient at a time.

    Runs on its own session because the request's session is closed by the
    time this executes. Each recipient gets their own render, since the
    unsubscribe link is personal to them.

    Every send is also written to campaign_recipients, keyed by Resend's
    email ID, so webhook events can be matched back to the campaign.
    """
    db = SessionLocal()
    try:
        campaign = db.get(Campaign, campaign_id)
        if campaign is None:
            return

        statement = _recipients_statement(db, tenant_id, campaign.audience, subscriber_ids)

        subscribers = db.execute(statement).scalars().all()

        sent = 0
        failed = 0

        for subscriber in subscribers:
            html = render_campaign(
                subject=campaign.subject,
                preheader=campaign.preheader,
                blocks=campaign.blocks,
                recipient_email=subscriber.email,
                site_url=settings.FRONTEND_URL,
                background=campaign.background,
                background_animated=campaign.background_animated,
            )

            
            email_id = await send_email(
                to=subscriber.email,
                subject=campaign.subject,
                html=html,
                reply_to=settings.EMAIL_REPLY_TO,
                campaign_id=str(campaign.id),         
            )

            if email_id:
                sent += 1
            else:
                failed += 1

            # one notebook row per recipient, sent or failed.
            db.add(
                CampaignRecipient(
                    tenant_id=tenant_id,
                    campaign_id=campaign.id,
                    subscriber_id=subscriber.id,
                    email=subscriber.email,
                    resend_email_id=email_id,          # None if it failed
                    status="sent" if email_id else "failed",
                    sent_at=datetime.now(timezone.utc),
                )
            )

            # Saved straight away: Resend reports "delivered" within seconds,
            # and an event that arrives before its row can't be counted. It
            # also means a crash loses no IDs of emails already sent.
            db.commit()

            await asyncio.sleep(SEND_DELAY_SECONDS)

        campaign.status = "sent" if sent else "failed"
        campaign.sent_at = datetime.now(timezone.utc)
        campaign.sent_count = sent
        campaign.failed_count = failed
        db.commit()
    finally:
        db.close()

@router.post("/{campaign_id}/send", response_model=CampaignOut)
def send_campaign(
    campaign_id: uuid.UUID,
    background: BackgroundTasks,
    payload: SendIn | None = None,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    campaign = db.get(Campaign, campaign_id)
    if staff.branch_id is not None:
        raise HTTPException(
            status_code=403,
            detail="Campaigns are sent centrally rather than per branch.",
        )
    if campaign is None or str(campaign.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if campaign.status != "draft":
        raise HTTPException(status_code=400, detail="This campaign has already been sent.")

    if not campaign.blocks:
        raise HTTPException(status_code=400, detail="There's nothing in this campaign yet.")

    picked = payload.subscriber_ids if payload else None
    recipients = db.execute(
        _recipients_statement(db, staff.tenant_id, campaign.audience, picked)
    ).scalars().all()

    if not recipients:
        raise HTTPException(
            status_code=400,
            detail="None of the people you picked can be mailed."
            if picked
            else "Nobody matches that audience yet.",
        )

    if picked:
        # The record should say who it went to, not the audience left selected.
        campaign.audience = PICKED
        picked = [r.id for r in recipients]

    # Marked before the work starts, so a second click can't send it twice.
    campaign.status = "sending"
    db.commit()
    db.refresh(campaign)

    background.add_task(_send_to_list, campaign.id, staff.tenant_id, picked)

    return campaign