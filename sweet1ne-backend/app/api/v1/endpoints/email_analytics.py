import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, case, distinct, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import CurrentStaff, require_permission
from app.db.session import get_db

from app.models.campigns import Campaign
from app.models.campaign_recipient import CampaignRecipient
from app.models.event_email import EmailEvent
from app.models.newsletter_subscriber import NewsletterSubscriber
from app.models.tenant import Tenant
from app.services.insights.rules.common import (
    LONDON,
    WEEKDAYS,
    best_window,
    hour_label,
    window_label,
)

router = APIRouter()

CR = CampaignRecipient

# Nobody can click a link without opening the email, so a click counts as an
# open. The open itself often goes unrecorded: it relies on a hidden image that
# many mail apps block. Worked out here, so the stored events stay as Resend
# sent them.
OPENED = or_(CR.first_opened_at.is_not(None), CR.first_clicked_at.is_not(None))
CLICK_ONLY = and_(CR.open_count == 0, CR.first_clicked_at.is_not(None))
OPENS = case((CLICK_ONLY, 1), else_=CR.open_count)


def _central_only(staff: CurrentStaff) -> None:
    """Campaigns are sent centrally, so their results are central too."""
    if staff.branch_id is not None:
        raise HTTPException(
            status_code=403,
            detail="Campaign analytics are available centrally rather than per branch.",
        )


def _rate(part: int, whole: int) -> float | None:
    """A percentage with one decimal, or None when there's nothing to divide by."""
    return round(100 * part / whole, 1) if whole else None


def _agg_columns() -> list:
    """The counting columns, reused by every endpoint."""
    return [
        func.count().label("attempted"),
        func.count().filter(CR.status != "failed").label("sent"),
        func.count().filter(CR.status == "failed").label("failed"),
        func.count(CR.delivered_at).label("delivered"),
        func.count().filter(OPENED).label("opened"),
        func.count(CR.first_clicked_at).label("clicked"),
        func.count(CR.bounced_at).label("bounced"),
        func.count(CR.complained_at).label("complained"),
        func.coalesce(func.sum(OPENS), 0).label("total_opens"),
        func.coalesce(func.sum(CR.click_count), 0).label("total_clicks"),
    ]


def _summary(r) -> dict:
    return {
        "attempted": r.attempted,
        "sent": r.sent,
        "failed": r.failed,
        "delivered": r.delivered,
        "opened": r.opened,            # people who opened at least once
        "clicked": r.clicked,          # people who clicked at least once
        "bounced": r.bounced,
        "complained": r.complained,
        "total_opens": int(r.total_opens),
        "total_clicks": int(r.total_clicks),
        "delivery_rate": _rate(r.delivered, r.sent),
        "open_rate": _rate(r.opened, r.delivered),
        "click_rate": _rate(r.clicked, r.delivered),
        "bounce_rate": _rate(r.bounced, r.sent),
    }


# ---------------------------------------------------------------- 1. overview
@router.get("/overview")
def overview(
    days: int = Query(30, ge=1, le=365),
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    _central_only(staff)
    since = datetime.now(timezone.utc) - timedelta(days=days)
    row = db.execute(
        select(*_agg_columns(), func.count(distinct(CR.campaign_id)).label("campaigns"))
        .where(CR.tenant_id == staff.tenant_id, CR.sent_at >= since)
    ).one()
    return {"days": days, "campaigns": row.campaigns, **_summary(row)}


# ------------------------------------------------------- 2. campaigns list
@router.get("/campaigns")
def campaigns(
    days: int = Query(90, ge=1, le=365),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    _central_only(staff)
    since = datetime.now(timezone.utc) - timedelta(days=days)
    base = (CR.tenant_id == staff.tenant_id, CR.sent_at >= since)

    total = db.execute(
        select(func.count(distinct(CR.campaign_id))).where(*base)
    ).scalar_one()

    rows = db.execute(
        select(
            Campaign.id,
            Campaign.name,
            Campaign.subject,
            Campaign.audience,
            Campaign.created_at,
            Campaign.sent_at,
            *_agg_columns(),
        )
        .join(Campaign, Campaign.id == CR.campaign_id)
        .where(*base)
        .group_by(
            Campaign.id,
            Campaign.name,
            Campaign.subject,
            Campaign.audience,
            Campaign.created_at,
            Campaign.sent_at,
        )
        .order_by(Campaign.sent_at.desc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    ).all()

    return {
        "page": page,
        "page_size": page_size,
        "total": total,
        "items": [
            {
                "campaign_id": str(r.id),
                "name": r.name,
                "subject": r.subject,
                "audience": r.audience,
                "created_at": r.created_at,
                "sent_at": r.sent_at,
                **_summary(r),
            }
            for r in rows
        ],
    }


# -------------------------------------------------------- 3. one campaign
@router.get("/campaigns/{campaign_id}")
def campaign_detail(
    campaign_id: uuid.UUID,
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    _central_only(staff)
    campaign = db.get(Campaign, campaign_id)
    if campaign is None or str(campaign.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")

    mine = (CR.tenant_id == staff.tenant_id, CR.campaign_id == campaign_id)

    row = db.execute(select(*_agg_columns()).where(*mine)).one()
    summary = _summary(row)

    # Top clicked links: how many clicks, and how many different people.
    links = db.execute(
        select(
            EmailEvent.link,
            func.count().label("clicks"),
            func.count(distinct(EmailEvent.resend_email_id)).label("people"),
        )
        .join(CR, CR.resend_email_id == EmailEvent.resend_email_id)
        .where(*mine, EmailEvent.event_type == "email.clicked", EmailEvent.link.is_not(None))
        .group_by(EmailEvent.link)
        .order_by(func.count().desc())
        .limit(10)
    ).all()

    # Opens and clicks per day (days are UTC).
    day = func.date_trunc("day", EmailEvent.occurred_at).label("day")
    timeline = db.execute(
        select(
            day,
            func.count().filter(EmailEvent.event_type == "email.opened").label("opens"),
            func.count().filter(EmailEvent.event_type == "email.clicked").label("clicks"),
        )
        .join(CR, CR.resend_email_id == EmailEvent.resend_email_id)
        .where(*mine, EmailEvent.event_type.in_(["email.opened", "email.clicked"]))
        .group_by(day)
        .order_by(day)
    ).all()

    # Plus one open, on the day of the click, for each person known only by it.
    click_day = func.date_trunc("day", CR.first_clicked_at).label("day")
    implied = dict(
        db.execute(
            select(click_day, func.count()).where(*mine, CLICK_ONLY).group_by(click_day)
        ).all()
    )

    return {
        "campaign_id": str(campaign.id),
        "name": campaign.name,
        "subject": campaign.subject,
        "audience": campaign.audience,
        "status": campaign.status,
        "created_at": campaign.created_at,
        "sent_at": campaign.sent_at,
        **summary,
        "funnel": [
            {"step": "Sent", "count": summary["sent"]},
            {"step": "Delivered", "count": summary["delivered"]},
            {"step": "Opened", "count": summary["opened"]},
            {"step": "Clicked", "count": summary["clicked"]},
        ],
        "top_links": [
            {"link": l.link, "clicks": l.clicks, "people": l.people} for l in links
        ],
        "timeline": [
            {"day": t.day, "opens": t.opens + implied.get(t.day, 0), "clicks": t.clicks}
            for t in timeline
        ],
    }


# ------------------------------------------------------------ 4. the people
RECIPIENT_FILTERS = {
    "delivered": CR.delivered_at.is_not(None),
    "opened": OPENED,
    "clicked": CR.first_clicked_at.is_not(None),
    "bounced": CR.bounced_at.is_not(None),
    "complained": CR.complained_at.is_not(None),
    "failed": CR.status == "failed",
}


@router.get("/campaigns/{campaign_id}/recipients")
def campaign_recipients(
    campaign_id: uuid.UUID,
    status: str | None = Query(None),
    search: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    _central_only(staff)
    campaign = db.get(Campaign, campaign_id)
    if campaign is None or str(campaign.tenant_id) != staff.tenant_id:
        raise HTTPException(status_code=404, detail="Campaign not found")

    conditions = [CR.tenant_id == staff.tenant_id, CR.campaign_id == campaign_id]

    if status:
        if status not in RECIPIENT_FILTERS:
            raise HTTPException(status_code=400, detail="Unknown status filter")
        conditions.append(RECIPIENT_FILTERS[status])
    if search:
        conditions.append(CR.email.ilike(f"%{search.strip()}%"))

    total = db.execute(select(func.count()).select_from(CR).where(*conditions)).scalar_one()
    rows = db.execute(
        select(CR)
        .where(*conditions)
        .order_by(CR.sent_at.desc(), CR.email)
        .limit(page_size)
        .offset((page - 1) * page_size)
    ).scalars().all()

    return {
        "page": page,
        "page_size": page_size,
        "total": total,
        "items": [
            {
                "email": r.email,
                "status": r.status,
                "sent_at": r.sent_at,
                "delivered_at": r.delivered_at,
                "first_opened_at": min(
                    filter(None, (r.first_opened_at, r.first_clicked_at)), default=None
                ),
                "first_clicked_at": r.first_clicked_at,
                "bounced_at": r.bounced_at,
                "complained_at": r.complained_at,
                "open_count": r.open_count or int(r.first_clicked_at is not None),
                "click_count": r.click_count,
            }
            for r in rows
        ],
    }


# ------------------------------------------------------- 5. the best times
# Below this many opens and clicks, one enthusiastic reader would decide the
# "best" day, so the screen is told there isn't enough yet.
MIN_EVENTS_FOR_BEST = 10
SEND_WINDOW_HOURS = 2


def _tenant_zone(db: Session, tenant_id) -> str:
    """The client's own time zone, so "7pm" means 7pm where they are."""
    name = db.execute(select(Tenant.timezone).where(Tenant.id == tenant_id)).scalar_one_or_none()
    try:
        ZoneInfo(name)
    except Exception:
        return LONDON
    return name


@router.get("/best-times")
def best_times(
    days: int = Query(30, ge=1, le=365),
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    """When people open and click: by weekday, and by hour of the day."""
    _central_only(staff)
    since = datetime.now(timezone.utc) - timedelta(days=days)
    zone = _tenant_zone(db, staff.tenant_id)
    local = func.timezone(zone, EmailEvent.occurred_at)
    dow = func.extract("dow", local).label("dow")      # Postgres: 0 is Sunday
    hour = func.extract("hour", local).label("hour")

    rows = db.execute(
        select(
            dow,
            hour,
            func.count().filter(EmailEvent.event_type == "email.opened").label("opens"),
            func.count().filter(EmailEvent.event_type == "email.clicked").label("clicks"),
        )
        .select_from(EmailEvent)
        .join(CR, CR.resend_email_id == EmailEvent.resend_email_id)
        .where(
            CR.tenant_id == staff.tenant_id,
            EmailEvent.event_type.in_(["email.opened", "email.clicked"]),
            EmailEvent.occurred_at >= since,
        )
        .group_by("dow", "hour")
    ).all()

    by_day = [[0, 0] for _ in range(7)]        # Monday first: [opens, clicks]
    by_hour = [[0, 0] for _ in range(24)]
    for r in rows:
        day_slot = by_day[(int(r.dow) - 1) % 7]
        hour_slot = by_hour[int(r.hour)]
        for slot in (day_slot, hour_slot):
            slot[0] += r.opens
            slot[1] += r.clicks

    opens = sum(o for o, _ in by_day)
    clicks = sum(c for _, c in by_day)
    total = opens + clicks
    enough = total >= MIN_EVENTS_FOR_BEST

    best_day = best_start = None
    if enough:
        totals = [o + c for o, c in by_day]
        best_day = WEEKDAYS[totals.index(max(totals))]
        best_start, _ = best_window([o + c for o, c in by_hour], SEND_WINDOW_HOURS)

    return {
        "days": days,
        "timezone": zone,
        "opens": opens,
        "clicks": clicks,
        "total": total,
        "enough": enough,
        "needed": MIN_EVENTS_FOR_BEST,
        "best_day": best_day,
        "best_window": None if best_start is None else window_label(best_start, SEND_WINDOW_HOURS),
        "weekdays": [
            {"day": WEEKDAYS[i][:3], "name": WEEKDAYS[i], "opens": o, "clicks": c, "total": o + c}
            for i, (o, c) in enumerate(by_day)
        ],
        "hours": [
            {"hour": h, "label": hour_label(h), "opens": o, "clicks": c, "total": o + c}
            for h, (o, c) in enumerate(by_hour)
        ],
    }


# ------------------------------------------------------ 6. the people
@router.get("/leads")
def leads(
    days: int = Query(30, ge=1, le=365),
    status: Literal["opened", "clicked", "silent", "bounced"] | None = Query(None),
    search: str | None = Query(None, max_length=100),
    sort: Literal["engaged", "recent"] = Query("engaged"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    """Each person emailed in the window, across every campaign: what they
    opened and clicked, and when they last did."""
    _central_only(staff)
    since = datetime.now(timezone.utc) - timedelta(days=days)

    # The latest open or click of each email. Events before the window can't
    # belong to an email sent inside it, so they're left out.
    last_seen = (
        select(
            EmailEvent.resend_email_id.label("rid"),
            func.max(EmailEvent.occurred_at).label("last_at"),
        )
        .where(
            EmailEvent.event_type.in_(["email.opened", "email.clicked"]),
            EmailEvent.occurred_at >= since,
        )
        .group_by(EmailEvent.resend_email_id)
        .subquery()
    )

    opened_n = func.count().filter(OPENED)
    clicked_n = func.count(CR.first_clicked_at)
    delivered_n = func.count(CR.delivered_at)
    bounced_n = func.count(CR.bounced_at)
    opens = func.coalesce(func.sum(OPENS), 0)
    clicks = func.coalesce(func.sum(CR.click_count), 0)
    last_activity = func.max(last_seen.c.last_at)
    last_sent = func.max(CR.sent_at)

    def per_person(*extra):
        return (
            select(
                CR.email.label("email"),
                func.max(NewsletterSubscriber.source).label("source"),
                func.count(distinct(CR.campaign_id)).label("campaigns"),
                opened_n.label("opened_emails"),
                clicked_n.label("clicked_emails"),
                delivered_n.label("delivered_emails"),
                bounced_n.label("bounced_emails"),
                opens.label("opens"),
                clicks.label("clicks"),
                last_sent.label("last_sent"),
                last_activity.label("last_activity"),
            )
            .select_from(CR)
            .outerjoin(NewsletterSubscriber, NewsletterSubscriber.id == CR.subscriber_id)
            .outerjoin(last_seen, last_seen.c.rid == CR.resend_email_id)
            .where(
                CR.tenant_id == staff.tenant_id,
                CR.sent_at >= since,
                CR.status != "failed",
                *extra,
            )
            .group_by(CR.email)
        )

    # How many people fall into each group, for the filter buttons. These
    # ignore the search, so the numbers don't jump as someone types.
    everyone = per_person().subquery()
    c = everyone.c
    counts = db.execute(
        select(
            func.count().label("everyone"),
            func.count().filter(c.opened_emails > 0).label("opened"),
            func.count().filter(c.clicked_emails > 0).label("clicked"),
            func.count().filter(and_(c.opened_emails == 0, c.delivered_emails > 0)).label("silent"),
            func.count().filter(c.bounced_emails > 0).label("bounced"),
        ).select_from(everyone)
    ).one()

    listing = per_person(*([CR.email.ilike(f"%{search.strip()}%")] if search and search.strip() else []))
    having = {
        "opened": opened_n > 0,
        "clicked": clicked_n > 0,
        "silent": and_(opened_n == 0, delivered_n > 0),
        "bounced": bounced_n > 0,
    }
    if status:
        listing = listing.having(having[status])

    total = db.execute(select(func.count()).select_from(listing.subquery())).scalar_one()
    order = (
        [last_activity.desc().nulls_last(), last_sent.desc(), CR.email]
        if sort == "recent"
        else [clicks.desc(), opens.desc(), last_activity.desc().nulls_last(), CR.email]
    )
    rows = db.execute(listing.order_by(*order).limit(page_size).offset((page - 1) * page_size)).all()

    def level(r) -> str:
        if r.clicked_emails:
            return "clicked"
        if r.opened_emails:
            return "opened"
        if r.bounced_emails:
            return "bounced"
        return "silent"

    return {
        "days": days,
        "page": page,
        "page_size": page_size,
        "total": total,
        "counts": {
            "everyone": counts.everyone,
            "opened": counts.opened,
            "clicked": counts.clicked,
            "silent": counts.silent,
            "bounced": counts.bounced,
        },
        "items": [
            {
                "email": r.email,
                "source": r.source or "unknown",
                "level": level(r),
                "campaigns": r.campaigns,
                "opens": int(r.opens),
                "clicks": int(r.clicks),
                "last_activity": r.last_activity,
                "last_sent": r.last_sent,
            }
            for r in rows
        ],
    }


def _display_link(raw: str) -> str:
    """A site link shows as its path, like /menu; any other link as host and path."""
    parsed = urlparse(raw)
    site_host = urlparse(settings.FRONTEND_URL).netloc
    path = parsed.path or "/"
    if not parsed.netloc or parsed.netloc == site_host:
        return path
    return f"{parsed.netloc}{path}"


@router.get("/links")
def top_links(
    days: int = Query(30, ge=1, le=365),
    limit: int = Query(10, ge=1, le=50),
    staff: CurrentStaff = Depends(require_permission("manage_marketing")),
    db: Session = Depends(get_db),
):
    """Most clicked links across all campaigns in the window."""
    _central_only(staff)
    since = datetime.now(timezone.utc) - timedelta(days=days)

    rows = db.execute(
        select(
            EmailEvent.link,
            CR.email,
            CR.campaign_id,
            func.count(EmailEvent.id),
        )
        .join(CR, CR.resend_email_id == EmailEvent.resend_email_id)
        .where(
            CR.tenant_id == staff.tenant_id,
            EmailEvent.event_type == "email.clicked",
            EmailEvent.link.is_not(None),
            ~EmailEvent.link.ilike("%unsubscribe%"),
            EmailEvent.occurred_at >= since,
        )
        .group_by(EmailEvent.link, CR.email, CR.campaign_id)
    ).all()

    clicks: dict[str, int] = {}
    people: dict[str, set[str]] = {}
    campaigns: dict[str, set[uuid.UUID]] = {}
    for link, email, campaign_id, n in rows:
        key = _display_link(link)
        clicks[key] = clicks.get(key, 0) + n
        people.setdefault(key, set()).add(email)
        campaigns.setdefault(key, set()).add(campaign_id)

    ranked = sorted(clicks.items(), key=lambda kv: kv[1], reverse=True)[:limit]
    return {
        "days": days,
        "items": [
            {"link": key, "clicks": total, "people": len(people[key]), "campaigns": len(campaigns[key])}
            for key, total in ranked
        ],
    }
