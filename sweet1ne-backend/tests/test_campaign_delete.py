"""Deleting a campaign, and reusing one that already went out."""
from datetime import datetime, timezone

import pytest

from app.models.campaign_recipient import CampaignRecipient
from app.models.campigns import Campaign

API = "/api/v1/campaigns"


@pytest.fixture
def make(db, tenant):
    def _make(status: str) -> Campaign:
        now = datetime.now(timezone.utc)
        campaign = Campaign(
            tenant_id=tenant.id, name=status, subject=status, status=status,
            blocks=[{"type": "text", "text": "Hello"}],
            sent_at=None if status == "draft" else now,
        )
        db.add(campaign)
        db.flush()
        if status != "draft":
            db.add(CampaignRecipient(
                tenant_id=tenant.id, campaign_id=campaign.id, email=f"{status}@test.com",
                status="sent", sent_at=now, delivered_at=now,
            ))
            db.flush()
        return campaign

    return _make


@pytest.mark.parametrize("status", ["sent", "failed"])
def test_deleting_a_campaign_that_went_out_keeps_its_results(director, as_staff, make, status):
    client = as_staff(director)
    campaign = make(status)

    assert client.delete(f"{API}/{campaign.id}").status_code == 204

    assert client.get(API).json() == []
    assert client.get(f"{API}/{campaign.id}").status_code == 404
    assert client.post(f"{API}/{campaign.id}/duplicate").status_code == 404
    assert client.delete(f"{API}/{campaign.id}").status_code == 404

    assert client.get("/api/v1/email-analytics/overview?days=7").json()["delivered"] == 1
    listed = client.get("/api/v1/email-analytics/campaigns?days=7").json()["items"]
    assert [c["campaign_id"] for c in listed] == [str(campaign.id)]


def test_a_deleted_draft_is_removed_altogether(db, director, as_staff, make):
    client = as_staff(director)
    campaign_id = make("draft").id

    assert client.delete(f"{API}/{campaign_id}").status_code == 204
    db.expire_all()
    assert db.get(Campaign, campaign_id) is None


def test_a_campaign_still_sending_cannot_be_deleted(director, as_staff, make):
    client = as_staff(director)
    campaign = make("sending")

    assert client.delete(f"{API}/{campaign.id}").status_code == 400
    assert len(client.get(API).json()) == 1


def test_reusing_a_sent_campaign_gives_an_editable_draft_and_leaves_the_original(director, as_staff, make):
    client = as_staff(director)
    original = make("sent")
    change = {"name": "New", "subject": "New", "blocks": original.blocks}

    assert client.patch(f"{API}/{original.id}", json=change).status_code == 400
    copy = client.post(f"{API}/{original.id}/duplicate").json()
    assert (copy["status"], copy["blocks"], copy["sent_at"]) == ("draft", original.blocks, None)
    assert client.patch(f"{API}/{copy['id']}", json=change).json()["subject"] == "New"
    assert client.get(f"{API}/{original.id}").json()["subject"] == "sent"
