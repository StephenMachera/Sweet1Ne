"""From a signed Resend webhook through to the figures on the analytics screen."""
import base64
import hashlib
import hmac
import json
import time
from datetime import datetime, timezone

import pytest

from app.core.config import settings
from app.models.campaign_recipient import CampaignRecipient
from app.models.campigns import Campaign

HOOK = "/api/v1/resend/webhooks/resend"
SECRET = "whsec_" + base64.b64encode(b"a-test-signing-key-0123456789").decode()


@pytest.fixture(autouse=True)
def secret(monkeypatch):
    monkeypatch.setattr(settings, "RESEND_WEBHOOK_SECRET", SECRET)


@pytest.fixture
def sent(db, tenant) -> Campaign:
    now = datetime.now(timezone.utc)
    campaign = Campaign(tenant_id=tenant.id, name="Hi", subject="Hi", blocks=[], status="sent", sent_at=now)
    db.add(campaign)
    db.flush()
    db.add(CampaignRecipient(
        tenant_id=tenant.id, campaign_id=campaign.id, email="a@test.com",
        resend_email_id="re_abc123", status="sent", sent_at=now,
    ))
    db.flush()
    return campaign


def deliver(client, kind, message_id, data=None, secret=SECRET):
    """Posts what Resend posts, signed the way Resend (Svix) signs it."""
    body = json.dumps({
        "type": kind,
        "created_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
        "data": {"email_id": "re_abc123", "to": ["a@test.com"], **(data or {})},
    }).encode()
    stamp = str(int(time.time()))
    key = base64.b64decode(secret.removeprefix("whsec_"))
    signature = base64.b64encode(
        hmac.new(key, f"{message_id}.{stamp}.".encode() + body, hashlib.sha256).digest()
    ).decode()
    return client.post(HOOK, content=body, headers={
        "svix-id": message_id, "svix-timestamp": stamp, "svix-signature": f"v1,{signature}",
        "content-type": "application/json",
    })


def test_delivered_opened_and_clicked_reach_the_analytics(director, as_staff, sent):
    client = as_staff(director)
    assert deliver(client, "email.delivered", "msg_1").status_code == 200
    assert deliver(client, "email.opened", "msg_2").status_code == 200
    click = {"click": {"link": "https://sweet1ne.com/menu"}}
    assert deliver(client, "email.clicked", "msg_3", click).status_code == 200

    overview = client.get("/api/v1/email-analytics/overview?days=7").json()
    assert (overview["sent"], overview["delivered"], overview["opened"], overview["clicked"]) == (1, 1, 1, 1)
    detail = client.get(f"/api/v1/email-analytics/campaigns/{sent.id}").json()
    assert detail["total_clicks"] == 1
    assert detail["top_links"][0]["link"] == "https://sweet1ne.com/menu"

    # Resend retries the same message: recognised, not counted again. (Last,
    # because the refusal rolls back, which in a test undoes the whole setup.)
    assert deliver(client, "email.clicked", "msg_3", click).json() == {"status": "duplicate"}


def test_a_different_secret_is_refused_and_counts_nothing(director, as_staff, sent):
    client = as_staff(director)
    other = "whsec_" + base64.b64encode(b"the-secret-of-another-webhook").decode()
    assert deliver(client, "email.clicked", "msg_9", secret=other).status_code == 400
    assert client.get("/api/v1/email-analytics/overview?days=7").json()["clicked"] == 0


def test_a_click_counts_as_an_open_when_the_open_was_never_recorded(director, as_staff, sent):
    client = as_staff(director)
    click = {"click": {"link": "https://sweet1ne.com/menu"}}
    assert deliver(client, "email.delivered", "msg_1").status_code == 200
    assert deliver(client, "email.clicked", "msg_2", click).status_code == 200

    base = f"/api/v1/email-analytics/campaigns/{sent.id}"
    detail = client.get(base).json()
    assert (detail["opened"], detail["total_opens"], detail["open_rate"]) == (1, 1, 100.0)
    assert [(d["opens"], d["clicks"]) for d in detail["timeline"]] == [(1, 1)]
    (person,) = client.get(f"{base}/recipients?status=opened").json()["items"]
    assert person["open_count"] == 1
    assert person["first_opened_at"] == person["first_clicked_at"]

    # The real open arriving afterwards is the same open, not a second one.
    assert deliver(client, "email.opened", "msg_3").status_code == 200
    detail = client.get(base).json()
    assert (detail["opened"], detail["total_opens"]) == (1, 1)
    assert [(d["opens"], d["clicks"]) for d in detail["timeline"]] == [(1, 1)]
