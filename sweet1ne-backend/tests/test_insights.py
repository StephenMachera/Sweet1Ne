"""The insights engine, its 18 rules, the Insights endpoints, and the guest
data they are built on."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select, update

from app.api.v1.endpoints import insights as insights_api
from app.api.v1.endpoints import public_menu
from app.core.config import settings
from app.models.guest_activity import GuestActivity
from app.models.guest_profile import GuestProfile
from app.models.guest_session import GuestSession
from app.models.guest_visit import GuestVisit
from app.models.insights import Insight
from app.models.menu_item import MenuItem
from app.models.newsletter_subscriber import NewsletterSubscriber
from app.models.table import Table
from app.services.insights import engine
from app.services.insights.registry import RULES, Card, Rule
from app.services.insights.rules import check_registry
from app.services.insights.rules.common import quietest_window, scaled, window_label
from app.services.insights.settings import set_setting
from tests.conftest import make_role, make_staff
from tests.insights_world import build_trading

INSIGHTS = "/api/v1/insights"
MENU = "/api/v1/public/menu"


@pytest.fixture(autouse=True)
def nothing_leaves_the_test(monkeypatch):
    """The background refresh opens its own session on the configured database,
    and a ticked scan sends a real welcome email. Neither belongs in a test."""
    sent = []
    monkeypatch.setattr(insights_api, "_refresh_in_background", lambda tenant_id: None)
    monkeypatch.setattr(public_menu, "send_email", lambda **kw: sent.append(kw["to"]))
    return sent


@pytest.fixture
def world(db, tenant, branches):
    build_trading(db, tenant)
    return tenant


def run(db, tenant):
    report = engine.run_for_tenant(db, tenant.id)
    db.expire_all()
    return report


def cards(db, rule_key=None):
    statement = select(Insight)
    if rule_key:
        statement = statement.where(Insight.rule_key == rule_key)
    return db.execute(statement).scalars().all()


# --- the pieces -----------------------------------------------------------


def test_every_rule_is_registered():
    check_registry()


def test_scoring():
    assert engine.confidence_for(40, 10) == "solid"
    assert engine.confidence_for(20, 10) == "fair"
    assert engine.confidence_for(19, 10) == "early"
    now = datetime.now(timezone.utc)
    assert engine.recency_factor(now - timedelta(days=90), now, decays=False) == 1.0
    assert engine.recency_factor(now - timedelta(days=90), now, decays=True) == engine.DECAY_FLOOR
    assert scaled(0.25, at_floor=0.25, at_full=0.60) == 0.35
    assert scaled(0.90, at_floor=0.25, at_full=0.60) == 1.0


def test_time_windows_read_correctly():
    assert window_label(19, 2) == "7 to 9pm"
    assert window_label(11, 2) == "11am to 1pm"
    assert window_label(22, 2) == "10pm to 12am"
    hours = [0] * 24
    hours[12], hours[15], hours[16], hours[19] = 9, 1, 0, 12
    start, orders = quietest_window(hours, 2)
    assert 12 <= start <= 18 and orders >= 1  # never "before you open"


# --- the whole engine -----------------------------------------------------


def test_all_rules_run_and_find_something(db, world):
    report = run(db, world)
    assert report.rules_failed == {}
    assert report.rules_skipped == {}
    assert sorted(report.rules_run) == sorted(RULES)
    assert {c.rule_key for c in cards(db)} == set(RULES)
    for card in cards(db):
        assert card.headline and card.detail and card.suggestion
        assert 0 <= card.importance <= 1


def test_running_again_updates_the_same_cards(db, world):
    first = run(db, world)
    before = {c.fingerprint for c in cards(db)}
    second = run(db, world)
    assert second.created == 0 and second.updated == first.created
    assert {c.fingerprint for c in cards(db)} == before


def test_one_broken_rule_does_not_lose_the_others(db, world, monkeypatch):
    def explode(ctx):
        ctx.db.execute(select(func.no_such_function()))

    last = RULES["table_underused"]
    broken = Rule(**{**last.__dict__, "key": "zz_broken", "run": explode})
    monkeypatch.setitem(RULES, "zz_broken", broken)  # runs after the real ones

    report = run(db, world)

    assert list(report.rules_failed) == ["zz_broken"]
    assert {c.rule_key for c in cards(db)} == set(RULES) - {"zz_broken"}
    assert report.created == len(cards(db))


def test_too_little_trading_says_so_and_makes_no_cards(db, tenant, branches):
    report = run(db, tenant)
    assert report.not_enough_data and cards(db) == []


def test_thresholds_from_settings_are_used(db, world):
    set_setting(db, world.id, "search_gap_min_searches", 200)
    db.flush()
    run(db, world)
    assert cards(db, "menu_gap_search") == []


# --- what the rules must not say -------------------------------------------


def test_a_dish_that_stopped_selling_is_not_also_called_fading(db, world):
    run(db, world)
    dead = {c.subject_label for c in cards(db, "dead_item")}
    fading = {c.subject_label for c in cards(db, "fading_item")}
    assert dead and fading and not dead & fading


def test_dishes_taken_off_the_menu_are_not_reported(db, world):
    run(db, world)
    gone = {c.subject_label for c in cards(db, "dead_item")}
    db.execute(update(MenuItem).where(MenuItem.title.in_(gone)).values(is_available=False))
    db.execute(Insight.__table__.delete())
    run(db, world)
    still = {c.subject_label for c in cards(db, "dead_item") + cards(db, "fading_item")}
    assert not still & gone


def test_switched_off_tables_are_not_called_unscanned(db, world):
    db.execute(update(Table).where(Table.number.in_([9, 10])).values(is_active=False))
    run(db, world)
    assert cards(db, "table_underused") == []


def test_waiter_tables_are_not_blamed_for_unfinished_orders(db, world):
    """A waiter-mode table cannot order from the phone, so 'basket to order'
    is not a drop there."""
    set_setting(db, world.id, "funnel_min_drop_percent", 5)
    db.flush()
    run(db, world)
    for card in cards(db, "funnel_drop"):
        assert "ordered" not in card.evidence["counts"]
        assert "order" not in card.headline.split("between")[1]


def test_phone_ordering_tables_keep_the_order_step(db, world):
    db.execute(update(Table).values(order_mode="app"))
    run(db, world)
    assert all("ordered" in c.evidence["counts"] for c in cards(db, "funnel_drop"))
    assert cards(db, "funnel_drop")


# --- the page --------------------------------------------------------------


def test_page_lists_cards_with_the_order_count(db, world, director, as_staff):
    run(db, world)
    page = as_staff(director).get(INSIGHTS).json()
    assert page["cards"] and page["counts"]["visible"] == len(page["cards"]) + len(page["more"])
    assert page["orders_in_window"] > 0
    assert page["run"]["state"] == "fresh"
    order = [c["importance"] for c in page["cards"] + page["more"]]
    assert order == sorted(order, reverse=True)


@pytest.mark.parametrize("action", ["done", "not_useful", "snoozed"])
def test_acting_on_a_card_hides_it(db, world, director, as_staff, action):
    run(db, world)
    client = as_staff(director)
    first = client.get(INSIGHTS).json()["cards"][0]["fingerprint"]
    assert client.post(f"{INSIGHTS}/feedback", json={"fingerprint": first, "action": action}).status_code == 201
    page = client.get(f"{INSIGHTS}?include_hidden=true").json()
    assert first not in {c["fingerprint"] for c in page["cards"] + page["more"]}
    assert first in {c["fingerprint"] for c in page["hidden"]}
    taken = client.get(f"{INSIGHTS}/advice-taken").json()["items"]
    assert sum(i[action] for i in taken) >= 1


def test_branch_staff_see_and_act_on_their_branch_only(db, world, branches, permissions, as_staff):
    downtown, _ = branches
    role = make_role(db, world, "Branch lead", ["access_reports"], permissions)
    lead = make_staff(db, world, role, downtown, "lead@test.com")
    run(db, world)
    client = as_staff(lead)

    page = client.get(f"{INSIGHTS}?limit=50").json()
    shown = page["cards"] + page["more"]
    assert shown and all(c["branch_id"] in (None, str(downtown.id)) for c in shown)

    elsewhere = next(c for c in cards(db, "busy_window") if c.branch_id != downtown.id)
    res = client.post(f"{INSIGHTS}/feedback", json={"fingerprint": elsewhere.fingerprint, "action": "done"})
    assert res.status_code == 404

    for path in ("/settings", "/runs", "/advice-taken"):
        assert client.get(f"{INSIGHTS}{path}").status_code == 403
    assert client.post(f"{INSIGHTS}/refresh").status_code == 403


def test_settings_tab_saves_all_or_nothing(director, as_staff):
    client = as_staff(director)
    bad = client.put(f"{INSIGHTS}/settings", json={"values": {"cards_shown": 7, "window_days": 9999}})
    assert bad.status_code == 422
    values = {s["key"]: s["value"] for s in client.get(f"{INSIGHTS}/settings").json()["settings"]}
    assert values["cards_shown"] == 5
    assert client.put(f"{INSIGHTS}/settings", json={"values": {"cards_shown": 7}}).status_code == 200
    assert client.post(f"{INSIGHTS}/settings/reset", json={}).status_code == 200


def test_people_without_reports_access_are_refused(waiter, as_staff):
    assert as_staff(waiter).get(INSIGHTS).status_code == 403


# --- guest emails and visits ----------------------------------------------


def scan(client, table, device="device-0001", email="Guest@Example.com ", tick=False):
    return client.post(
        f"{MENU}/scan",
        json={"email": email.strip(), "newsletter_opt_in": tick, "device_id": device, "qr_token": str(table.qr_token)},
    )


def test_a_scan_records_the_email_and_the_visit(db, client, tables, nothing_leaves_the_test):
    table = tables[0]
    assert scan(client, table).status_code == 200
    profile = db.execute(select(GuestProfile)).scalar_one()
    assert profile.email == "guest@example.com" and profile.newsletter_opt_in is False
    assert db.execute(select(GuestVisit.profile_id)).scalar_one() == profile.id
    assert db.execute(select(func.count(NewsletterSubscriber.id))).scalar_one() == 0

    assert scan(client, table, tick=True).status_code == 200
    assert db.execute(select(func.count(GuestProfile.id))).scalar_one() == 1
    assert db.execute(select(NewsletterSubscriber.source)).scalar_one() == "qr"
    assert nothing_leaves_the_test == ["guest@example.com"]


def returning(client, table, device="device-0001"):
    return client.post(f"{MENU}/session", json={"device_id": device, "qr_token": str(table.qr_token)})


def test_a_returning_guest_gets_a_new_session_under_their_email(db, client, tables):
    table = tables[0]
    first = scan(client, table).json()["session_id"]

    # Straight back (a refresh): the same visit.
    assert returning(client, table).json()["session_id"] == first

    db.execute(update(GuestSession).values(last_active_at=datetime.now(timezone.utc) - timedelta(days=3)))
    second = returning(client, table).json()["session_id"]

    assert second and second != first
    profile_ids = set(db.execute(select(GuestSession.profile_id)).scalars())
    assert profile_ids == {db.execute(select(GuestProfile.id)).scalar_one()}


def test_a_return_at_the_other_branch_is_linked_too(db, client, tables, branches):
    _, westlands = branches
    other = Table(branch_id=westlands.id, number=77, seats=2, qr_token=uuid.uuid4(), is_active=True)
    db.add(other)
    db.flush()
    scan(client, tables[0])
    client.get(f"{MENU}/table/{other.qr_token}?guest_id=device-0001")
    assert returning(client, other).json()["session_id"]
    linked = db.execute(select(GuestVisit.profile_id).where(GuestVisit.branch_id == westlands.id)).scalar_one()
    assert linked is not None


def test_an_unknown_device_gets_no_session(db, client, tables):
    assert returning(client, tables[0], "device-never-seen").json() == {"session_id": None}
    assert db.execute(select(func.count(GuestSession.id))).scalar_one() == 0


def test_menu_activity_is_tied_to_the_session(db, client, tables, menu):
    table = tables[0]
    session_id = scan(client, table).json()["session_id"]
    res = client.post(
        f"{MENU}/track",
        headers={"origin": settings.BACKEND_CORS_ORIGINS[0]},
        json={
            "source": "qr_menu", "qr_token": str(table.qr_token), "session_id": session_id,
            "events": [{"type": "page_view", "path": "/order"}],
        },
    )
    assert res.status_code == 204
    assert str(db.execute(select(GuestActivity.session_id)).scalar_one()) == session_id
