import uuid

from app.core.config import settings


def _scan(client, token=""):
    return client.post(
        "/api/v1/public/menu/scan",
        json={"email": "guest@example.com", "device_id": "device-12345", "qr_token": str(uuid.uuid4()), "turnstile_token": token},
    )


def test_scan_without_a_token_is_refused_when_turnstile_is_on(client, monkeypatch):
    monkeypatch.setattr(settings, "TURNSTILE_SECRET_KEY", "secret")
    res = _scan(client)
    assert res.status_code == 400
    assert "human" in res.json()["detail"]


def test_scan_gets_past_the_check_when_turnstile_is_off(client, monkeypatch):
    monkeypatch.setattr(settings, "TURNSTILE_SECRET_KEY", "")
    # Unknown table, so it stops later than the Turnstile step — not at it.
    assert _scan(client).status_code == 404


def test_newsletter_without_a_token_is_refused_when_turnstile_is_on(client, monkeypatch):
    monkeypatch.setattr(settings, "TURNSTILE_SECRET_KEY", "secret")
    res = client.post("/api/v1/public/newsletter", json={"email": "a@example.com", "consented": True})
    assert res.status_code == 400
    assert "human" in res.json()["detail"]
