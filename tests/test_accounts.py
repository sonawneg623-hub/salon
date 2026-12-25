from conftest import ok


def test_customer_registers_by_qr_and_logs_in_with_mobile(shop):
    shop.customer(mobile="9123456780")
    ok(shop.client().post("/api/login", json={"username": "9123456780", "password": "secret1"}))


def test_a_mobile_number_can_register_only_once(shop):
    shop.customer(mobile="9123456780")
    ok(shop.client().post("/api/register/customer", json={"join": shop.join, "name": "Again", "mobile": "9123456780", "password": "secret1"}), 400)


def test_wrong_qr_code_is_refused(shop):
    ok(shop.client().post("/api/register/customer", json={"join": "NOTAREALCODE", "name": "Someone", "mobile": "9123456780", "password": "secret1"}), 404)


def test_eight_wrong_passwords_lock_the_login(shop):
    shop.customer(mobile="9123456780")
    guess = shop.client()
    for _ in range(8):
        guess.post("/api/login", json={"username": "9123456780", "password": "wrong-pass"})
    assert guess.post("/api/login", json={"username": "9123456780", "password": "secret1"}).status_code != 200


def test_customer_cannot_use_barber_pages(shop):
    assert shop.customer().get("/api/barber/appointments").status_code in (401, 403)


def signup(shop, mobile, **extra):
    return shop.client().post("/api/register/customer", json={"join": shop.join, "name": "Someone", "mobile": mobile, "password": "secret1", **extra})


def test_a_walk_in_account_needs_the_barbers_code(shop):
    shop.open()
    shop.walk_in(name="Real Person", mobile="9111111111")
    ok(signup(shop, "9111111111"), 400)
    ok(signup(shop, "9111111111", code="WRONGCOD"), 400)
    cid = ok(shop.barber.get("/api/barber/customers"))[0]["id"]
    code = ok(shop.barber.post(f"/api/barber/customers/{cid}/code"))["code"]
    ok(signup(shop, "9111111111", code=code.lower()))


def test_a_new_customer_cannot_book_until_approved(shop):
    shop.open()
    a = shop.customer(approve=False)
    shop.book(a, code=403)
    assert [c["id"] for c in ok(shop.barber.get("/api/barber/appointments"))["pending"]] == [a.id]
    ok(shop.barber.post(f"/api/barber/customers/{a.id}/approve"))
    shop.book(a)


def test_barber_can_reject_a_sign_up(shop):
    a = shop.customer(approve=False)
    ok(shop.barber.post(f"/api/barber/customers/{a.id}/reject"))
    assert a.get("/api/me").status_code == 401


def test_an_approved_customer_cannot_be_rejected(shop):
    a = shop.customer()
    ok(shop.barber.post(f"/api/barber/customers/{a.id}/reject"), 400)


def test_a_customer_cannot_approve_themselves(shop):
    a = shop.customer(approve=False)
    assert a.post(f"/api/barber/customers/{a.id}/approve").status_code in (401, 403)
