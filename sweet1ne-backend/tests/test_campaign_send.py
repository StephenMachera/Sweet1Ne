"""Sending a campaign to people picked by hand. No real email leaves a test."""
import asyncio
import uuid

import pytest
from sqlalchemy import select

from app.api.v1.endpoints import campaigns as api
from app.models.campaign_recipient import CampaignRecipient
from app.models.campigns import Campaign
from app.models.newsletter_subscriber import NewsletterSubscriber
from app.models.tenant import Tenant

BASE = "/api/v1/campaigns"
REAL_SEND_TO_LIST = api._send_to_list


@pytest.fixture(autouse=True)
def queued(monkeypatch):
    """Records what would be sent in the background instead of sending it."""
    jobs = []

    async def record(campaign_id, tenant_id, subscriber_ids=None):
        jobs.append(subscriber_ids)

    monkeypatch.setattr(api, "_send_to_list", record)
    return jobs


@pytest.fixture
def people(db, tenant) -> dict[str, NewsletterSubscriber]:
    made = {}
    for name, source, subscribed in [
        ("ann", "website", True),
        ("ben", "qr", True),
        ("cat", "qr", True),
        ("gone", "qr", False),
    ]:
        made[name] = NewsletterSubscriber(
            tenant_id=tenant.id, email=f"{name}@test.com", source=source, is_subscribed=subscribed
        )
        db.add(made[name])
    db.flush()
    return made


def campaign(client) -> str:
    body = {"name": "Hello", "subject": "Hello", "blocks": [{"type": "text", "text": "Hi"}]}
    return client.post(BASE, json=body).json()["id"]


def ids(*subscribers):
    return {"subscriber_ids": [str(s.id) for s in subscribers]}


def test_list_shows_only_mailable_people_and_marks_the_audience(director, as_staff, people):
    rows = as_staff(director).get(f"{BASE}/recipients?audience=qr").json()
    assert {r["email"]: r["in_audience"] for r in rows} == {
        "ann@test.com": False,
        "ben@test.com": True,
        "cat@test.com": True,
    }


def test_sends_only_to_the_picked_people(director, as_staff, people, queued):
    client = as_staff(director)
    cid = campaign(client)
    res = client.post(f"{BASE}/{cid}/send", json=ids(people["ann"], people["gone"]))
    assert res.status_code == 200
    assert res.json()["audience"] == "picked" and res.json()["status"] == "sending"
    assert queued == [[people["ann"].id]]  # the opted-out one is dropped


def test_no_body_still_sends_to_the_audience(director, as_staff, people, queued):
    client = as_staff(director)
    assert client.post(f"{BASE}/{campaign(client)}/send").status_code == 200
    assert queued == [None]


@pytest.mark.parametrize("body", [{"subscriber_ids": []}, {"subscriber_ids": [str(uuid.uuid4())]}])
def test_an_empty_or_unknown_pick_never_means_everyone(director, as_staff, people, queued, body):
    client = as_staff(director)
    cid = campaign(client)
    assert client.post(f"{BASE}/{cid}/send", json=body).status_code in (400, 422)
    assert queued == []
    assert client.get(f"{BASE}/{cid}").json()["status"] == "draft"


def test_another_restaurants_people_cannot_be_picked(db, director, as_staff, people, queued):
    other = Tenant(name="Other", slug="other", currency="GBP", timezone="Europe/London")
    db.add(other)
    db.flush()
    theirs = NewsletterSubscriber(tenant_id=other.id, email="them@test.com", source="qr")
    db.add(theirs)
    db.flush()
    client = as_staff(director)
    assert client.post(f"{BASE}/{campaign(client)}/send", json=ids(theirs)).status_code == 400
    assert queued == []


def test_a_copy_of_a_picked_send_does_not_keep_the_pick(db, director, as_staff, people):
    client = as_staff(director)
    cid = campaign(client)
    client.post(f"{BASE}/{cid}/send", json=ids(people["ann"]))
    assert client.post(f"{BASE}/{cid}/duplicate").json()["audience"] == "active"


def test_the_sender_mails_and_records_only_the_picked(db, tenant, director, as_staff, people, monkeypatch):
    mailed = []

    async def fake_send(**kwargs):
        mailed.append(kwargs["to"])
        return f"re_{len(mailed)}"

    class TestSession:
        def __getattr__(self, name):
            return (lambda: None) if name == "close" else getattr(db, name)

    monkeypatch.setattr(api, "send_email", fake_send)
    monkeypatch.setattr(api, "SessionLocal", TestSession)
    monkeypatch.setattr(api, "SEND_DELAY_SECONDS", 0)
    cid = uuid.UUID(campaign(as_staff(director)))

    asyncio.run(REAL_SEND_TO_LIST(cid, tenant.id, [people["ben"].id, people["gone"].id]))

    assert mailed == ["ben@test.com"]
    assert db.execute(select(CampaignRecipient.email)).scalars().all() == ["ben@test.com"]
    assert db.get(Campaign, cid).sent_count == 1
