"""Shared set-up. Tests use their own throw-away database and a clock they control."""
import os
import sys
import tempfile
from datetime import datetime
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# NEVER the real database: tables are wiped before every test.
url = os.getenv("TEST_DATABASE_URL") or f"sqlite:///{tempfile.mkdtemp()}/test.db"
if "test" not in url.split("?")[0].rsplit("/", 1)[-1]:
    raise SystemExit("TEST_DATABASE_URL must point to a database whose name contains 'test'")
os.environ["DATABASE_URL"] = url
os.environ["SECRET_KEY"] = "test-secret-key-0123456789-0123456789"

import app.main as m  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def ok(response, code=200):
    assert response.status_code == code, f"{response.status_code}: {response.text}"
    return response.json()


class Shop:
    """One admin, one barber (Raj) with one 30-minute service, and as many customers as a test asks for."""

    def __init__(self):
        self.time = datetime(2026, 12, 23, 10, 0)  # a Wednesday morning
        self.count = 0

    def client(self):
        return TestClient(m.app)

    def at(self, day, hour, minute=0):
        """Move the clock (December 2026) and run the background jobs."""
        self.time = datetime(2026, 12, day, hour, minute)
        m.sweep(True)

    def setup(self):
        self.admin = self.client()
        ok(self.admin.post("/api/login", json={"username": "admin", "password": "adminpass"}))
        code = ok(self.admin.post("/api/admin/barbers", json={"name": "Raj", "username": "raj"}))["code"]
        self.barber = self.client()
        ok(self.barber.post("/api/register/barber", json={"username": "raj", "code": code, "password": "secret1"}))
        self.service = ok(self.barber.post("/api/barber/services", json={"name": "केस कापणे", "name_en": "Haircut", "price": 100, "duration_min": 30}))["id"]
        self.join = ok(self.barber.get("/api/barber/join-qr"))["url"].rsplit("/", 1)[1]

    def open(self):
        ok(self.barber.post("/api/barber/shop/open"))

    def customer(self, name=None, mobile=None, approve=True):
        self.count += 1
        c = self.client()
        ok(c.post("/api/register/customer", json={"join": self.join, "name": name or f"Customer {self.count}",
                                                   "mobile": mobile or f"90000000{self.count:02d}", "password": "secret1"}))
        c.barber_id = ok(c.get("/api/barbers"))[0]["id"]
        c.id = ok(c.get("/api/me"))["id"]
        if approve:
            ok(self.barber.post(f"/api/barber/customers/{c.id}/approve"))
        return c

    def book(self, c, time=None, date="2026-12-23", code=200):
        """With a time: reserve that slot. Without: join the queue."""
        body = {"barber_id": c.barber_id, "service_ids": [self.service], "kind": "slot" if time else "queue"}
        if time:
            body.update(date=date, time=time)
        return ok(c.post("/api/appointments", json=body), code)

    def walk_in(self, code=200, **who):
        return ok(self.barber.post("/api/barber/walkin", json={"service_ids": [self.service], **who}), code)

    def mine(self, c):
        return ok(c.get("/api/my/appointments"))

    def booking(self, c):
        return self.mine(c)[0]

    def start(self, appointment_id):
        ok(self.barber.post(f"/api/appointments/{appointment_id}/start"))

    def done(self, appointment_id, paid=100):
        ok(self.barber.post(f"/api/appointments/{appointment_id}/complete", json={"paid": paid}))

    def alerts(self, c):
        """Notification titles for a person, newest first (Marathi is the default language)."""
        return [n["title"] for n in ok(c.get("/api/notifications"))["items"]]


@pytest.fixture
def shop(monkeypatch):
    m.Base.metadata.drop_all(m.engine)
    m.Base.metadata.create_all(m.engine)
    m.migrate()
    with m.SessionLocal() as db:
        db.add(m.User(role="admin", name="Admin", username="admin", password_hash=m.hash_pw("adminpass")))
        db.commit()
    m.FAILED.clear()
    s = Shop()
    monkeypatch.setattr(m, "now", lambda: s.time)
    monkeypatch.setattr(m, "send_push", lambda notes: None)  # never call Google or Apple from a test
    s.setup()
    return s
