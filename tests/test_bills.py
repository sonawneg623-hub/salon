from conftest import ok


def visit(shop, paid):
    shop.open()
    a = shop.customer()
    shop.book(a)
    aid = shop.booking(a)["id"]
    shop.start(aid)
    shop.done(aid, paid=paid)
    return a, aid


def history(shop, c):
    return ok(shop.barber.get(f"/api/barber/customers/{c.id}/history"))


def fix(shop, aid, total, paid, code=200):
    return ok(shop.barber.post(f"/api/barber/appointments/{aid}/correct-bill", json={"total": total, "paid": paid}), code)


def test_a_wrong_amount_can_be_corrected(shop):
    a, aid = visit(shop, paid=10)
    assert fix(shop, aid, 100, 100)["balance"] == 0
    assert ok(shop.barber.get("/api/barber/appointments"))["summary"]["collected"] == 100
    assert shop.alerts(a)[0] == "बिल दुरुस्त केले"


def test_paid_cannot_exceed_the_bill(shop):
    _, aid = visit(shop, paid=100)
    fix(shop, aid, 100, 150, code=400)


def test_collected_credit_must_be_removed_before_the_bill(shop):
    a, aid = visit(shop, paid=40)
    ok(shop.barber.post(f"/api/barber/customers/{a.id}/payment", json={"amount": 60}))
    fix(shop, aid, 100, 100, code=400)
    entry = next(p for p in history(shop, a)["payments"] if p["manual"])
    ok(shop.barber.delete(f"/api/barber/payments/{entry['id']}"))
    assert fix(shop, aid, 100, 100)["balance"] == 0


def test_a_wrong_credit_entry_can_be_removed(shop):
    a = shop.customer()
    ok(shop.barber.post(f"/api/barber/customers/{a.id}/udhari", json={"amount": 500}))
    ok(shop.barber.delete(f"/api/barber/payments/{history(shop, a)['payments'][0]['id']}"))
    assert history(shop, a)["balance"] == 0


def test_a_customer_cannot_change_bills(shop):
    a, aid = visit(shop, paid=0)
    assert a.post(f"/api/barber/appointments/{aid}/correct-bill", json={"total": 0, "paid": 0}).status_code in (401, 403)
