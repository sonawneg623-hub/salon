"""One journey through the real screens: a customer watches the queue while the barber works."""
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest
import requests

pw = pytest.importorskip("playwright.sync_api")


@pytest.fixture
def server():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    work = tempfile.mkdtemp()
    env = dict(os.environ, DATABASE_URL=f"sqlite:///{work}/browser.db", ADMIN_USERNAME="admin", ADMIN_PASSWORD="adminpass")
    proc = subprocess.Popen([sys.executable, str(Path(__file__).parent / "serve.py"), str(port)], env=env, cwd=work)
    url = f"http://localhost:{port}"
    try:
        for _ in range(100):
            try:
                requests.get(url + "/healthz", timeout=1)
                break
            except requests.ConnectionError:
                time.sleep(0.2)
        yield url
    finally:
        proc.terminate()
        proc.wait(timeout=10)


def session():
    s = requests.Session()
    s.trust_env = False  # talk to localhost directly, never through a proxy
    return s


def post(s, url, body=None):
    r = s.post(url, json=body or {}, timeout=10)
    assert r.ok, r.text
    return r.json()


def test_customer_sees_the_queue_move(server):
    admin, barber = session(), session()
    post(admin, server + "/api/login", {"username": "admin", "password": "adminpass"})
    code = post(admin, server + "/api/admin/barbers", {"name": "Raj", "username": "raj"})["code"]
    post(barber, server + "/api/register/barber", {"username": "raj", "code": code, "password": "secret1"})
    service = post(barber, server + "/api/barber/services", {"name": "केस कापणे", "name_en": "Haircut", "price": 100, "duration_min": 30})["id"]
    join = barber.get(server + "/api/barber/join-qr").json()["url"].rsplit("/", 1)[1]
    post(barber, server + "/api/barber/shop/open")
    customers = []
    for i in (1, 2):
        c = session()
        post(c, server + "/api/register/customer", {"join": join, "name": f"Customer {i}", "mobile": f"900000000{i}", "password": "secret1"})
        bid = c.get(server + "/api/barbers").json()[0]["id"]
        post(barber, f"{server}/api/barber/customers/{c.get(server + '/api/me').json()['id']}/approve")
        post(c, server + "/api/appointments", {"barber_id": bid, "service_ids": [service], "kind": "queue"})
        customers.append(c)

    errors = []
    with pw.sync_playwright() as p:
        browser = p.chromium.launch()

        def open_page(who, path):
            ctx = browser.new_context(viewport={"width": 390, "height": 844})
            ctx.add_cookies([{"name": "t", "value": who.cookies["t"], "url": server}])
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(server + path)
            return page

        waiting = open_page(customers[1], "/customer")
        pw.expect(waiting.locator(".mine .qring b")).to_have_text("1")
        chair = open_page(barber, "/barber")
        chair.locator("[data-act=start]:not([disabled])").first.click()
        chair.locator(".card.running [data-act=done]").click()
        chair.locator("#bgo").click()
        pw.expect(waiting.locator(".mine.next")).to_be_visible(timeout=20000)
        browser.close()
    assert not errors
