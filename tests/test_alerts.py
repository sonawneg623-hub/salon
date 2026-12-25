def test_barber_hears_about_a_new_booking(shop):
    shop.open()
    shop.book(shop.customer())
    assert shop.alerts(shop.barber)[0] == "नवीन बुकिंग"


def test_next_customer_is_asked_to_wait_then_told_the_chair_is_free(shop):
    shop.open()
    a, b = shop.customer(), shop.customer()
    shop.book(a)
    shop.book(b)
    running = shop.booking(a)["id"]
    shop.start(running)
    shop.at(23, 10, 35)
    shop.at(23, 10, 36)
    assert shop.alerts(b).count("थोडा जास्त वेळ लागत आहे") == 1
    shop.done(running)
    assert "खुर्ची मोकळी झाली" in shop.alerts(b)


def test_barber_is_reminded_about_a_forgotten_done_button(shop):
    shop.open()
    a = shop.customer()
    shop.book(a)
    shop.start(shop.booking(a)["id"])
    shop.at(23, 10, 41)
    shop.at(23, 10, 50)
    assert shop.alerts(shop.barber).count("सेवा पूर्ण झाली का?") == 1
