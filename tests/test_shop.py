from conftest import ok


def test_no_queue_while_the_shop_is_closed(shop):
    shop.book(shop.customer(), code=400)


def test_closing_time_completes_the_service_in_progress(shop):
    shop.open()
    a = shop.customer()
    shop.book(a)
    shop.start(shop.booking(a)["id"])
    shop.at(23, 21, 30)
    assert not shop.mine(a)
    assert ok(a.get("/api/my/history"))["rows"]


def test_missed_queue_customer_keeps_first_place_for_one_more_day(shop):
    shop.open()
    a = shop.customer()
    shop.book(a)
    shop.at(23, 22)
    assert shop.booking(a)["priority"]
    shop.at(24, 10)
    shop.open()
    assert shop.mine(a)
    shop.at(25, 10)
    assert not shop.mine(a)


def test_holiday_can_be_removed(shop):
    ok(shop.barber.post("/api/barber/shop/close"))
    a = shop.customer()
    shop.book(a, "15:00", code=400)
    ok(shop.barber.post("/api/barber/shop/remove-dayoff"))
    shop.book(a, "15:00")


def test_changing_hours_tells_affected_customers(shop):
    shop.open()
    a = shop.customer()
    shop.book(a, "15:00")
    ok(shop.barber.put("/api/barber/shop/hours", json={"open": "10:00", "close": "14:00"}))
    assert shop.alerts(a)[0] == "कृपया तुमची वेळ बदला"


def test_bill_and_credit_add_up(shop):
    shop.open()
    walk = shop.walk_in(name="Credit Customer")["id"]
    shop.start(walk)
    shop.done(walk, paid=40)
    assert [c["balance"] for c in ok(shop.barber.get("/api/barber/udhari"))["customers"]] == [60]
