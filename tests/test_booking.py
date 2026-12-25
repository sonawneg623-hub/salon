from conftest import ok


def test_queue_position_counts_the_person_in_the_chair(shop):
    shop.open()
    a, b, c = shop.customer(), shop.customer(), shop.customer()
    for person in (a, b, c):
        shop.book(person)
    shop.start(shop.booking(a)["id"])
    assert shop.booking(b)["ahead"] == 1
    assert shop.booking(c)["ahead"] == 2


def test_barber_card_shows_how_many_are_ahead(shop):
    shop.open()
    a, b = shop.customer(), shop.customer()
    shop.book(a)
    assert ok(b.get("/api/barbers"))[0]["ahead"] == 1


def test_one_active_booking_per_customer(shop):
    shop.open()
    a = shop.customer()
    shop.book(a)
    shop.book(a, code=400)


def test_two_people_cannot_reserve_the_same_time(shop):
    shop.open()
    shop.book(shop.customer(), "15:00")
    shop.book(shop.customer(), "15:00", code=409)


def test_unanswered_booking_expires_after_15_minutes(shop):
    shop.open()
    a = shop.customer()
    shop.book(a, "11:00")
    shop.at(23, 11, 14)
    assert shop.mine(a)
    shop.at(23, 11, 16)
    assert not shop.mine(a)


def test_changing_time_frees_the_old_one(shop):
    shop.open()
    a, b = shop.customer(), shop.customer()
    shop.book(a, "15:00")
    ok(a.post(f"/api/appointments/{shop.booking(a)['id']}/change-time", json={"date": "2026-12-23", "time": "17:00"}))
    shop.book(b, "15:00")


def test_cancel_alerts_barber_and_walk_in_can_take_the_time(shop):
    shop.open()
    a = shop.customer()
    shop.book(a, "11:00")
    ok(a.post(f"/api/appointments/{shop.booking(a)['id']}/cancel"))
    assert shop.alerts(shop.barber)[0] == "ग्राहकाने भेट रद्द केली"
    shop.walk_in(name="Walk In", time="11:00")
