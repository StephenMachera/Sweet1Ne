"""The best times to send, and the list of people who opened and clicked."""
import itertools
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from app.models.campaign_recipient import CampaignRecipient
from app.models.campigns import Campaign
from app.models.event_email import EmailEvent
from app.models.newsletter_subscriber import NewsletterSubscriber

API = "/api/v1/email-analytics"
LONDON = ZoneInfo("Europe/London")
ids = itertools.count(1)


@pytest.fixture
def campaigns(db, tenant):
    now = datetime.now(timezone.utc)

    def make(name):
        c = Campaign(tenant_id=tenant.id, name=name, subject=name, blocks=[], status="sent", sent_at=now)
        db.add(c)
        db.flush()
        return c

    return make(" One"), make(" Two")


def send(db, tenant, campaign, email, *, source=None, delivered=True, opens=0, clicks=0, bounced=False, sent_at=None):
    """A recipient row, as the webhook would have left it."""
    sent_at = sent_at or datetime.now(timezone.utc) - timedelta(days=1)
    subscriber_id = None
    if source:
        subscriber = db.query(NewsletterSubscriber).filter_by(email=email).first()
        if subscriber is None:
            subscriber = NewsletterSubscriber(tenant_id=tenant.id, email=email, source=source)
            db.add(subscriber)
            db.flush()
        subscriber_id = subscriber.id
    row = CampaignRecipient(
        tenant_id=tenant.id, campaign_id=campaign.id, subscriber_id=subscriber_id, email=email,
        resend_email_id=f"re_{next(ids)}", status="sent", sent_at=sent_at,
        delivered_at=sent_at if delivered else None,
        bounced_at=sent_at if bounced else None,
        first_opened_at=sent_at if opens else None, open_count=opens,
        first_clicked_at=sent_at if clicks else None, click_count=clicks,
    )
    db.add(row)
    db.flush()
    return row


def event(db, row, kind, when):
    db.add(EmailEvent(svix_id=f"msg_{next(ids)}", resend_email_id=row.resend_email_id,
                      event_type=kind, occurred_at=when, payload={}))
    db.flush()


def test_best_times_pick_the_busiest_weekday_and_hour_in_local_time(db, tenant, director, as_staff, campaigns):
    row = send(db, tenant, campaigns[0], "a@test.com")
    busy = (datetime.now(timezone.utc) - timedelta(days=3)).replace(hour=18, minute=30, second=0, microsecond=0)
    quiet = busy - timedelta(days=2, hours=5)
    for _ in range(8):
        event(db, row, "email.opened", busy)
    for _ in range(3):
        event(db, row, "email.clicked", quiet)

    data = as_staff(director).get(f"{API}/best-times?days=30").json()

    local = busy.astimezone(LONDON)
    assert (data["opens"], data["clicks"], data["total"], data["enough"]) == (8, 3, 11, True)
    assert data["best_day"] == local.strftime("%A")
    assert data["weekdays"][local.weekday()]["total"] == 8
    assert data["hours"][local.hour]["opens"] == 8
    assert data["best_window"] is not None
    assert len(data["weekdays"]) == 7 and len(data["hours"]) == 24


def test_best_times_wait_for_enough_data(db, tenant, director, as_staff, campaigns):
    row = send(db, tenant, campaigns[0], "a@test.com")
    for _ in range(3):
        event(db, row, "email.opened", datetime.now(timezone.utc) - timedelta(days=1))

    data = as_staff(director).get(f"{API}/best-times?days=30").json()

    assert (data["total"], data["enough"], data["best_day"], data["best_window"]) == (3, False, None, None)


def test_the_people_list_adds_up_each_persons_emails_and_filters_them(db, tenant, director, as_staff, campaigns):
    one, two = campaigns
    # Ann: two emails, opened one and clicked in the other.
    send(db, tenant, one, "ann@test.com", source="qr", opens=2)
    ann = send(db, tenant, two, "ann@test.com", source="qr", clicks=1)
    event(db, ann, "email.clicked", datetime.now(timezone.utc) - timedelta(hours=3))
    send(db, tenant, one, "bob@test.com", source="website", opens=1)
    send(db, tenant, one, "cat@test.com", source="website")                     # delivered, never opened
    send(db, tenant, one, "dan@test.com", delivered=False, bounced=True)        # bounced
    client = as_staff(director)

    everyone = client.get(f"{API}/leads?days=30").json()
    assert everyone["counts"] == {"everyone": 4, "opened": 2, "clicked": 1, "silent": 1, "bounced": 1}
    # Most engaged first: the person who clicked, then who opened.
    assert [p["email"] for p in everyone["items"]][:2] == ["ann@test.com", "bob@test.com"]
    first = everyone["items"][0]
    assert (first["campaigns"], first["opens"], first["clicks"], first["level"], first["source"]) == (2, 3, 1, "clicked", "qr")
    assert first["last_activity"] is not None

    def only(status):
        return [p["email"] for p in client.get(f"{API}/leads?days=30&status={status}").json()["items"]]

    assert only("opened") == ["ann@test.com", "bob@test.com"]     # a click counts as an open
    assert only("clicked") == ["ann@test.com"]
    assert only("silent") == ["cat@test.com"]
    assert only("bounced") == ["dan@test.com"]

    found = client.get(f"{API}/leads?days=30&search=BOB").json()
    assert [p["email"] for p in found["items"]] == ["bob@test.com"]
    assert found["counts"]["everyone"] == 4          # the buttons ignore the search


def test_the_people_list_pages_and_orders_by_recent_activity(db, tenant, director, as_staff, campaigns):
    now = datetime.now(timezone.utc)
    for n in range(3):
        row = send(db, tenant, campaigns[0], f"p{n}@test.com", opens=1)
        event(db, row, "email.opened", now - timedelta(hours=n + 1))
    client = as_staff(director)

    page = client.get(f"{API}/leads?days=30&sort=recent&page_size=2").json()
    assert page["total"] == 3
    assert [p["email"] for p in page["items"]] == ["p0@test.com", "p1@test.com"]
    assert [p["email"] for p in client.get(f"{API}/leads?days=30&sort=recent&page_size=2&page=2").json()["items"]] == ["p2@test.com"]
    assert client.get(f"{API}/leads?status=nonsense").status_code == 422


def test_people_outside_the_window_and_failed_sends_are_left_out(db, tenant, director, as_staff, campaigns):
    send(db, tenant, campaigns[0], "old@test.com", opens=1, sent_at=datetime.now(timezone.utc) - timedelta(days=60))
    failed = send(db, tenant, campaigns[0], "failed@test.com")
    failed.status = "failed"
    db.flush()

    assert as_staff(director).get(f"{API}/leads?days=30").json()["items"] == []
