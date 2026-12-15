import uuid
from datetime import datetime, timedelta, timezone

from app.models.order_item import OrderItem
from app.models.orders import Order, OrderStatus
from app.models.guest_profile import GuestProfile
from app.models.guest_session import GuestSession
from app.models.menu_item import MenuItem

PHONE = "phone-one-1234"


def _sync(client, table, guest=PHONE, local=()):
    res = client.post(
        f"/api/v1/public/favourites/sync?qr_token={table.qr_token}",
        json={"guest_id": guest, "local": [str(i) for i in local]},
    )
    assert res.status_code == 200, res.text
    return res.json()["menu_item_ids"]


def _set(client, table, item, on, guest=PHONE):
    return client.put(
        f"/api/v1/public/favourites?qr_token={table.qr_token}",
        json={"guest_id": guest, "menu_item_id": str(item.id), "favourite": on},
    )


def _order(db, table, item, days_ago):
    order = Order(
        table_id=table.id, guest_id=PHONE, status=OrderStatus.completed, total_amount=1,
        created_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
    )
    db.add(order)
    db.flush()
    db.add(OrderItem(order_id=order.id, menu_item_id=item.id, quantity=1, unit_price=1, total_price=1))
    db.flush()


def _item(db, menu):
    return db.query(MenuItem).first()


def test_heart_and_unheart_are_remembered(client, db, menu, tables):
    item = _item(db, menu)
    assert _set(client, tables[0], item, True).status_code == 204
    assert _sync(client, tables[0]) == [str(item.id)]
    _set(client, tables[0], item, False)
    # The phone's stale copy must not bring it back.
    assert _sync(client, tables[0], local=[item.id]) == []


def test_third_visit_adds_the_dish_unless_removed(client, db, menu, tables):
    item = _item(db, menu)
    _order(db, tables[0], item, 14)
    _order(db, tables[0], item, 7)
    _order(db, tables[0], item, 7)  # same day, not another visit
    assert _sync(client, tables[0]) == []

    _order(db, tables[0], item, 0)
    assert _sync(client, tables[0]) == [str(item.id)]

    _set(client, tables[0], item, False)
    assert _sync(client, tables[0]) == []


def test_favourites_follow_the_person_to_a_new_phone(client, db, menu, tables, tenant):
    item = _item(db, menu)
    _set(client, tables[0], item, True)

    profile = GuestProfile(tenant_id=tenant.id, email="g@example.com")
    db.add(profile)
    db.flush()
    for device in (PHONE, "phone-two-5678"):
        db.add(GuestSession(tenant_id=tenant.id, branch_id=tables[0].branch_id, profile_id=profile.id, device_id=device))
    db.flush()

    assert _sync(client, tables[0], guest="phone-two-5678") == [str(item.id)]


def test_unknown_dish_is_refused(client, tables):
    class Missing:
        id = uuid.uuid4()

    assert _set(client, tables[0], Missing, True).status_code == 404
