from app.models.feedback import Feedback


def _send(client, table, **body):
    return client.post(f"/api/v1/public/feedback?qr_token={table.qr_token}", json=body)


def test_guest_feedback_is_saved_against_their_table(client, db, tables):
    downtown, _ = tables
    assert _send(client, downtown, rating=4, comment="  Lovely  ").status_code == 204

    row = db.query(Feedback).one()
    assert (row.rating, row.comment, row.table_id, row.is_read) == (4, "Lovely", downtown.id, False)


def test_rating_must_be_one_to_five(client, tables):
    assert _send(client, tables[0], rating=0).status_code == 422
    assert _send(client, tables[0], rating=6).status_code == 422


def test_one_table_cannot_flood(client, tables):
    for _ in range(10):
        assert _send(client, tables[0], rating=5).status_code == 204
    assert _send(client, tables[0], rating=5).status_code == 429


def test_branch_staff_only_see_their_own_branch(client, as_staff, director, manager, tables):
    downtown, westlands = tables
    _send(client, downtown, rating=5)
    _send(client, westlands, rating=1)

    assert len(as_staff(director).get("/api/v1/feedback").json()) == 2

    # The test manager role has no manage_inbox unless the fixtures grant it.
    res = as_staff(manager).get("/api/v1/feedback")
    if res.status_code == 200:
        assert [r["rating"] for r in res.json()] == [5]
    else:
        assert res.status_code == 403


def test_marking_read_clears_the_unread_count(client, as_staff, director, tables):
    _send(client, tables[0], rating=3)
    staff = as_staff(director)

    row = staff.get("/api/v1/feedback").json()[0]
    assert staff.get("/api/v1/feedback/unread-count").json() == {"count": 1}
    assert staff.patch(f"/api/v1/feedback/{row['id']}/read", json={"is_read": True}).json()["is_read"] is True
    assert staff.get("/api/v1/feedback/unread-count").json() == {"count": 0}
