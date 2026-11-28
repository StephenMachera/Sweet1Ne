"""Media library folders: filing pictures never loses them."""

import uuid

from app.models.media import MediaFolder
from app.models.tenant import Tenant

BASE = "/api/v1/media"


def add(client, label="Plate", **extra):
    return client.post(BASE, json={"label": label, "src": "https://x.test/p.jpg", **extra})


def folder(client, name="Menu"):
    return client.post(f"{BASE}/folders", json={"name": name})


def test_create_list_and_rename(director, as_staff):
    client = as_staff(director)
    made = folder(client, "  Wall   papers ")
    assert made.status_code == 200
    assert made.json()["name"] == "Wall papers"
    folder(client, "campaigns")
    assert [f["name"] for f in client.get(f"{BASE}/folders").json()] == ["campaigns", "Wall papers"]

    renamed = client.patch(f"{BASE}/folders/{made.json()['id']}", json={"name": "Backdrops"})
    assert renamed.json()["name"] == "Backdrops"


def test_names_are_unique_whatever_the_capitals(director, as_staff):
    client = as_staff(director)
    first = folder(client, "Menu").json()
    assert folder(client, "menu").status_code == 409
    other = folder(client, "Events").json()
    assert client.patch(f"{BASE}/folders/{other['id']}", json={"name": "MENU"}).status_code == 409
    # Changing only the capitals of its own name is fine.
    assert client.patch(f"{BASE}/folders/{first['id']}", json={"name": "MENU"}).status_code == 200


def test_blank_names_are_refused(director, as_staff):
    assert folder(as_staff(director), "   ").status_code == 422


def test_upload_into_a_folder_then_move_it(director, as_staff):
    client = as_staff(director)
    menu = folder(client, "Menu").json()
    events = folder(client, "Events").json()
    item = add(client, folder_id=menu["id"]).json()
    assert item["folder_id"] == menu["id"]
    loose = add(client, "Loose").json()
    assert loose["folder_id"] is None

    moved = client.post(f"{BASE}/move", json={"ids": [item["id"], loose["id"]], "folder_id": events["id"]})
    assert {m["folder_id"] for m in moved.json()} == {events["id"]}

    out = client.post(f"{BASE}/move", json={"ids": [item["id"]], "folder_id": None})
    assert out.json()[0]["folder_id"] is None


def test_deleting_a_folder_keeps_its_pictures(director, as_staff):
    client = as_staff(director)
    menu = folder(client).json()
    add(client, folder_id=menu["id"])

    assert client.delete(f"{BASE}/folders/{menu['id']}").status_code == 204
    items = client.get(BASE).json()
    assert len(items) == 1 and items[0]["folder_id"] is None


def test_another_restaurants_folder_is_out_of_reach(db, director, as_staff):
    other = Tenant(name="Other", slug="other", currency="GBP", timezone="Europe/London")
    db.add(other)
    db.flush()
    theirs = MediaFolder(tenant_id=other.id, name="Theirs")
    db.add(theirs)
    db.flush()

    client = as_staff(director)
    item = add(client).json()
    assert add(client, folder_id=str(theirs.id)).status_code == 404
    assert client.post(f"{BASE}/move", json={"ids": [item["id"]], "folder_id": str(theirs.id)}).status_code == 404
    assert client.delete(f"{BASE}/folders/{theirs.id}").status_code == 404
    assert client.get(f"{BASE}/folders").json() == []


def test_moving_an_unknown_picture_moves_nothing(director, as_staff):
    client = as_staff(director)
    menu = folder(client).json()
    item = add(client).json()
    res = client.post(f"{BASE}/move", json={"ids": [item["id"], str(uuid.uuid4())], "folder_id": menu["id"]})
    assert res.status_code == 404
    assert client.get(BASE).json()[0]["folder_id"] is None


def test_needs_the_media_permission(waiter, as_staff):
    client = as_staff(waiter)
    assert client.get(f"{BASE}/folders").status_code == 403
    assert folder(client).status_code == 403
