"""Settings: what saves, what is refused, and that saved numbers are read."""


class TestTenantSettings:
    def test_director_saves_and_reads_back(self, as_staff, director):
        client = as_staff(director)
        res = client.patch(
            "/api/v1/settings/tenant",
            json={"ask_for_customer_name": True, "food_hygiene_rating": 4, "allergen_notice": "Nuts."},
        )
        assert res.status_code == 200
        body = client.get("/api/v1/settings/tenant").json()
        assert body["ask_for_customer_name"] is True
        assert body["food_hygiene_rating"] == 4

    def test_hygiene_rating_can_be_cleared(self, as_staff, director):
        client = as_staff(director)
        client.patch("/api/v1/settings/tenant", json={"food_hygiene_rating": 5})
        res = client.patch("/api/v1/settings/tenant", json={"food_hygiene_rating": None})
        assert res.status_code == 200
        assert res.json()["food_hygiene_rating"] is None

    def test_out_of_range_values_are_refused(self, as_staff, director):
        client = as_staff(director)
        for bad in (
            {"food_hygiene_rating": 9},
            {"order_retention_days": 3},
            {"currency": "XYZ"},
            {"timezone": "Mars/Base"},
            {"name": "   "},
        ):
            assert client.patch("/api/v1/settings/tenant", json=bad).status_code == 422, bad

    def test_a_waiter_cannot_change_company_settings(self, as_staff, waiter):
        assert as_staff(waiter).patch("/api/v1/settings/tenant", json={"currency": "EUR"}).status_code == 403


class TestBranchSettings:
    def _branch(self, client):
        return client.get("/api/v1/settings/branches").json()[0]["id"]

    def test_service_times_save(self, as_staff, director, branches):
        client = as_staff(director)
        bid = self._branch(client)
        res = client.patch(
            f"/api/v1/settings/branches/{bid}",
            json={"prep_minutes_min": 10, "prep_minutes_max": 30, "overdue_warning_minutes": 8, "overdue_alert_minutes": 15},
        )
        assert res.status_code == 200
        assert res.json()["overdue_alert_minutes"] == 15

    def test_contradicting_pairs_are_refused(self, as_staff, director, branches):
        client = as_staff(director)
        bid = self._branch(client)
        assert client.patch(f"/api/v1/settings/branches/{bid}", json={"prep_minutes_min": 40, "prep_minutes_max": 20}).status_code == 422
        assert client.patch(f"/api/v1/settings/branches/{bid}", json={"overdue_warning_minutes": 30, "overdue_alert_minutes": 20}).status_code == 422

    def test_bad_times_are_refused(self, as_staff, director, branches):
        client = as_staff(director)
        bid = self._branch(client)
        assert client.patch(f"/api/v1/settings/branches/{bid}", json={"closing_time": "25:99"}).status_code == 422

    def test_station_reads_the_saved_timers(self, as_staff, director, chef, branches):
        client = as_staff(director)
        bid = str(branches[0].id)
        client.patch(
            f"/api/v1/settings/branches/{bid}",
            json={"overdue_warning_minutes": 7, "overdue_alert_minutes": 14, "emergency_phone": "999"},
        )
        res = as_staff(director).get(f"/api/v1/station/config?branch_id={bid}")
        assert res.status_code == 200
        assert res.json()["overdue_warning_minutes"] == 7
        assert res.json()["emergency_phone"] == "999"
