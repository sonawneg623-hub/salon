"""सलून बुकिंग — FastAPI backend (admin / barber / customer)."""
import asyncio, base64, json, math, os, re, secrets, threading, time
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from datetime import time as dtime
from io import BytesIO
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from typing import Annotated, Literal, Optional
from zoneinfo import ZoneInfo

import bcrypt, jwt
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import event
from sqlalchemy import (Boolean, Column, DateTime, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint,
                        create_engine, func, inspect, text)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, declarative_base, sessionmaker

BASE = Path(__file__).resolve().parent.parent
IST = ZoneInfo("Asia/Kolkata")
OPEN_AT, CLOSE_AT = os.getenv("OPEN_AT", "10:00"), os.getenv("CLOSE_AT", "21:00")  # default hours; each barber can change their own
EXPIRE_AFTER = 15  # minutes after its time that a booking the barber has not accepted expires
LATE_GRACE = 10  # minutes a booking may be past its time when the shop opens before it counts as missed
SLOT_MIN = int(os.getenv("SLOT_MINUTES", "30"))
SECRET = os.getenv("SECRET_KEY", "dev-only-change-me")
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "0") == "1"
ACTIVE = ("booked", "in_progress")
FINISHED = ("completed", "cancelled", "expired")
START_EARLY = int(os.getenv("START_EARLY_MINUTES", "0"))  # a slot booking cannot be started earlier than this before its time (use "prepone" instead)
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
DEFAULT_SERVICES = [("केस कापणे", 30), ("दाढी", 15), ("फॅन्सी दाढी", 30), ("स्पा", 45), ("ब्लीच", 30), ("हेअर कलर", 60)]
MONTHS = ["", "जाने", "फेब्रु", "मार्च", "एप्रि", "मे", "जून", "जुलै", "ऑग", "सप्टें", "ऑक्टो", "नोव्हें", "डिसें"]

MONTHS_EN = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def now():
    return datetime.now(IST).replace(tzinfo=None)


LANG = ContextVar("lang", default="mr")  # set per request from the "lang" cookie (mr | en)


def L(mr, en):
    return en if LANG.get() == "en" else mr


# texts that are saved in the database in one language and shown in the reader's language
STORED = [("केस कापणे", "Haircut"), ("दाढी", "Beard"), ("फॅन्सी दाढी", "Fancy beard"), ("स्पा", "Spa"), ("ब्लीच", "Bleach"), ("हेअर कलर", "Hair colour"),
          ("खाते निष्क्रिय केले", "Account deactivated"), ("ठरलेल्या वेळेनंतर 15 मिनिटांत सेवा सुरू झाली नाही", "Service did not start within 15 minutes of the booked time"),
          ("लवकर वेळ मिळाली", "An earlier time opened up"), ("न्हावी उपलब्ध नाहीत", "Barber not available"), ("काही अडचण आली", "Something came up"),
          ("वेळ जुळत नाही", "Time does not work"), ("दुकान बंद आहे", "Shop is closed"), ("UPI (ग्राहकाने कळवले)", "UPI (reported by customer)")]
TO_EN = {mr: en for mr, en in STORED}
TO_MR = {en: mr for mr, en in STORED}


def tx(text):
    return (TO_EN if LANG.get() == "en" else TO_MR).get(text, text)


def period(h):
    return "सकाळी" if h < 12 else "दुपारी" if h < 16 else "सायंकाळी" if h < 20 else "रात्री"


def clock_text(day, month, h, m):
    if LANG.get() == "en":
        return f"{day} {MONTHS_EN[month]}, {h % 12 or 12}:{m:02d} {'AM' if h < 12 else 'PM'}"
    return f"{day} {MONTHS[month]}, {period(h)} {h % 12 or 12}:{m:02d}"


def fmt_dt(dt):
    return clock_text(dt.day, dt.month, dt.hour, dt.minute)


def fmt_slot(d, t):
    dd, (h, m) = date.fromisoformat(d), map(int, t.split(":"))
    return clock_text(dd.day, dd.month, h, m)


# ---------- database ----------
URL = os.getenv("DATABASE_URL") or "sqlite:///./salon.db"
if URL.startswith("postgres://"):
    URL = "postgresql+psycopg2://" + URL[len("postgres://"):]
elif URL.startswith("postgresql://"):
    URL = "postgresql+psycopg2://" + URL[len("postgresql://"):]
sqlite = URL.startswith("sqlite")
engine = create_engine(URL, pool_pre_ping=True, **({"connect_args": {"check_same_thread": False}} if sqlite else {"pool_size": 5, "max_overflow": 10, "pool_timeout": 10, "pool_recycle": 300}))
SessionLocal = sessionmaker(bind=engine, autoflush=False)
Base = declarative_base()


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    role = Column(String(10), nullable=False)  # admin | barber | customer
    name = Column(String(80), nullable=False)
    username = Column(String(30), unique=True, nullable=False)
    mobile = Column(String(10), unique=True)
    password_hash = Column(String(100))
    invite_code = Column(String(12), unique=True)
    is_active = Column(Boolean, default=True, nullable=False)
    is_available = Column(Boolean, default=False, nullable=False)
    approved = Column(Boolean, default=True)  # customer: a barber has confirmed this account may book (False only right after self sign-up)
    created_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime, default=now)
    token_version = Column(Integer, default=0)  # bumped on password set/reset and deactivation: older JWTs stop working
    lunch_start = Column(String(5))  # barber's daily lunch break (HH:MM); no slots are offered inside it
    lunch_end = Column(String(5))
    join_code = Column(String(16), unique=True)  # barber: the permanent code inside their registration QR
    open_time = Column(String(5))  # barber's daily shop hours (default OPEN_AT / CLOSE_AT)
    close_time = Column(String(5))
    shop_open = Column(Boolean, default=False)
    opened_on = Column(String(10))  # date the shop was last opened
    opened_at = Column(String(5))  # first opening time on that date
    closed_on = Column(String(10))  # date the barber (or the clock) closed the shop for the day
    last_open = Column(DateTime)  # latest time the shop was opened
    works_on = Column(String(10))  # one date on which the weekly off was cancelled
    weekly_off = Column(String(20))  # weekdays the shop stays closed, e.g. "0,3" (Monday = 0)
    holidays = Column(Text)  # comma separated dates


class Link(Base):  # which customers belong to which barber (made by scanning the barber's QR)
    __tablename__ = "barber_customers"
    barber_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    customer_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    created_at = Column(DateTime, default=now)


class Service(Base):  # each barber sets their own services, prices and durations
    __tablename__ = "services"
    id = Column(Integer, primary_key=True)
    barber_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String(40), nullable=False)  # Marathi
    name_en = Column(String(40))  # English
    price = Column(Integer, default=0, nullable=False)
    duration_min = Column(Integer, default=30, nullable=False)
    is_active = Column(Boolean, default=False, nullable=False)


class Setting(Base):  # small editable settings; "site" holds what the admin shows on the public homepage
    __tablename__ = "settings"
    key = Column(String(40), primary_key=True)
    value = Column(Text, nullable=False)


class PushSub(Base):  # one phone / browser that asked for push notifications
    __tablename__ = "push_subs"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    endpoint = Column(String(600), unique=True, nullable=False)
    p256dh = Column(String(200), nullable=False)
    auth = Column(String(100), nullable=False)
    lang = Column(String(2), default="mr")
    token_version = Column(Integer, default=0)  # a password reset silences old devices


class Appointment(Base):
    __tablename__ = "appointments"
    id = Column(Integer, primary_key=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    barber_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(5), nullable=False)  # queue | slot
    slot_date = Column(String(10))
    slot_time = Column(String(5))
    status = Column(String(12), default="booked", nullable=False)  # booked | in_progress | completed | cancelled | expired
    created_at = Column(DateTime, default=now)
    completed_at = Column(DateTime)  # also used as the cancel time
    items = Column(Text)  # JSON snapshot of chosen services (name, price, duration)
    total = Column(Integer, default=0)
    duration_min = Column(Integer, default=0)
    cancel_reason = Column(String(200))
    started_at = Column(DateTime)  # set when the barber accepts and starts the service
    taken_min = Column(Integer)  # real minutes the service took (started -> completed)
    delay_notified = Column(Integer, default=0)  # last delay (minutes) the customer was told about
    prepone_req_at = Column(DateTime)  # when the customer last asked to come earlier
    priority = Column(Boolean, default=False)  # the shop could not serve this booking: first in line at the next opening
    reminded = Column(String(20))  # which time the "your turn is near" message was already sent for
    nudged = Column(Boolean, default=False)  # the barber was asked whether this service is finished
    missed_on = Column(String(10))  # the day a booking got first priority because it could not be served
    waiting_on = Column(Integer)  # the over-running service this customer has been asked to wait for
    walkin_at = Column(DateTime)  # set when the barber put a walk-in straight into a time
    pay_pending = Column(Boolean, default=False)  # completed automatically at closing; the barber has not recorded money yet


class SlotHold(Base):  # one row per occupied slot; the unique key makes double-booking impossible
    __tablename__ = "slot_holds"
    id = Column(Integer, primary_key=True)
    appointment_id = Column(Integer, ForeignKey("appointments.id"), nullable=False, index=True)
    barber_id = Column(Integer, nullable=False)
    slot_date = Column(String(10), nullable=False)
    slot_time = Column(String(5), nullable=False)
    __table_args__ = (UniqueConstraint("barber_id", "slot_date", "slot_time", name="uq_hold"),)


class FreedSlot(Base):  # a time that was given up today, offered to the barber for a walk-in
    __tablename__ = "freed_slots"
    id = Column(Integer, primary_key=True)
    barber_id = Column(Integer, nullable=False, index=True)
    slot_date = Column(String(10), nullable=False)
    slot_time = Column(String(5), nullable=False)
    name = Column(String(80))  # who gave it up


class Payment(Base):  # money received; credit (udhaar) = billed - received
    __tablename__ = "payments"
    id = Column(Integer, primary_key=True)
    barber_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    appointment_id = Column(Integer, ForeignKey("appointments.id"))
    amount = Column(Integer, nullable=False)  # > 0 money received; < 0 udhari (credit) added by hand
    method = Column(String(5), default="cash")  # cash | upi | debit
    note = Column(String(100))
    created_at = Column(DateTime, default=now)


class Notification(Base):
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String(80), nullable=False)
    body = Column(String(400), nullable=False)
    title_en = Column(String(80))
    body_en = Column(String(400))
    kind = Column(String(12), default="info")
    read = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=now)


class BarberQR(Base):  # the barber's own payment QR (JPG/PNG/1-page PDF, stored as JPEG) and UPI id
    __tablename__ = "barber_qr"
    barber_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    image = Column(LargeBinary)
    mime = Column(String(20))
    source = Column(String(4))  # jpg | png | pdf
    upi_id = Column(String(100))
    upi_name = Column(String(80))
    updated_at = Column(DateTime, default=now)


class PayClaim(Base):  # "I have paid" reported by a customer; becomes a Payment only after the barber confirms
    __tablename__ = "pay_claims"
    id = Column(Integer, primary_key=True)
    barber_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    amount = Column(Integer, nullable=False)
    utr = Column(String(30))
    status = Column(String(10), default="pending", nullable=False)  # pending | confirmed | rejected
    created_at = Column(DateTime, default=now)
    decided_at = Column(DateTime)


ADDED = {  # columns introduced after the first version, so existing databases keep working
    "appointments": {"items": "TEXT", "total": "INTEGER DEFAULT 0", "duration_min": "INTEGER DEFAULT 0", "cancel_reason": "VARCHAR(200)",
                     "started_at": "TIMESTAMP", "taken_min": "INTEGER", "delay_notified": "INTEGER DEFAULT 0", "prepone_req_at": "TIMESTAMP",
                     "priority": "BOOLEAN DEFAULT FALSE", "pay_pending": "BOOLEAN DEFAULT FALSE", "reminded": "VARCHAR(20)", "waiting_on": "INTEGER", "missed_on": "VARCHAR(10)", "nudged": "BOOLEAN DEFAULT FALSE", "walkin_at": "TIMESTAMP"},
    "payments": {"note": "VARCHAR(100)"},
    "services": {"name_en": "VARCHAR(40)"},
    "notifications": {"title_en": "VARCHAR(80)", "body_en": "VARCHAR(400)"},
    "users": {"token_version": "INTEGER DEFAULT 0", "lunch_start": "VARCHAR(5)", "lunch_end": "VARCHAR(5)",
              "join_code": "VARCHAR(16)", "open_time": "VARCHAR(5)", "close_time": "VARCHAR(5)", "shop_open": "BOOLEAN DEFAULT FALSE",
              "opened_on": "VARCHAR(10)", "opened_at": "VARCHAR(5)", "closed_on": "VARCHAR(10)", "last_open": "TIMESTAMP", "works_on": "VARCHAR(10)",
              "weekly_off": "VARCHAR(20)", "holidays": "TEXT", "approved": "BOOLEAN DEFAULT TRUE"},
}


def migrate():
    insp = inspect(engine)
    tables = insp.get_table_names()
    todo = []  # inspect first, then change: reading the schema while a DDL transaction holds locks would block
    for t, cols in ADDED.items():
        if t in tables:
            have = {x["name"] for x in insp.get_columns(t)}
            todo += [f"ALTER TABLE {t} ADD COLUMN {k} {v}" for k, v in cols.items() if k not in have]
    if not sqlite and "appointments" in tables:  # databases created before this fix have a too-short status column
        st = next(x for x in insp.get_columns("appointments") if x["name"] == "status")
        if (getattr(st["type"], "length", 12) or 12) < 12:
            todo.append("ALTER TABLE appointments ALTER COLUMN status TYPE VARCHAR(12)")
    with engine.begin() as c:
        for q in todo:
            c.execute(text(q))
        c.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_join_code ON users (join_code)"))


def link(db, barber_id, customer_id):
    if not db.get(Link, (barber_id, customer_id)):
        db.add(Link(barber_id=barber_id, customer_id=customer_id))
        db.flush()


def backfill_links(db):  # customers from before the QR flow stay with the barbers they already know
    pairs = set(db.query(Appointment.barber_id, Appointment.customer_id).distinct())
    pairs |= set(db.query(Payment.barber_id, Payment.customer_id).distinct())
    barber_ids = {i for (i,) in db.query(User.id).filter(User.role == "barber")}
    pairs |= {(c.created_by, c.id) for c in db.query(User).filter(User.role == "customer") if c.created_by in barber_ids}
    for b, c in pairs:
        link(db, b, c)
    db.commit()


# ---------- push notifications and live updates ----------
REV = 0  # goes up on every saved change; open apps watch it and refresh (one server process)
PUSHER = ThreadPoolExecutor(max_workers=2)
PUSH_HOSTS = ("fcm.googleapis.com", "android.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")


def memo(db, key, make):  # the same question is asked for every card on a screen: ask the database once
    box = db.info.setdefault("memo", {})
    if key not in box:
        box[key] = make()
    return box[key]


def booked_rows(db, bar_id):
    return memo(db, ("booked", bar_id), lambda: db.query(Appointment).filter_by(barber_id=bar_id, status="booked").all())


@event.listens_for(Session, "after_flush")
def _collect(session, ctx):
    session.info.pop("memo", None)
    if session.new or session.dirty or session.deleted:
        session.info["changed"] = True
    for n in session.new:
        if isinstance(n, Notification):
            session.info.setdefault("push", []).append((n.id, n.user_id, n.title, n.body, n.title_en, n.body_en))


@event.listens_for(Session, "after_commit")
def _publish(session):
    global REV
    session.info.pop("memo", None)
    if session.info.pop("changed", False):
        REV += 1
    notes = session.info.pop("push", None)
    if notes:
        PUSHER.submit(send_push, notes)


@event.listens_for(Session, "after_rollback")
def _discard(session):
    session.info.pop("memo", None)
    session.info.pop("changed", None)
    session.info.pop("push", None)


def vapid_keys(db):
    """The server's identity for web push: made once and kept in the database, so there is nothing to configure."""
    row = db.get(Setting, "vapid")
    if not row:
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ec
        key = ec.generate_private_key(ec.SECP256R1())
        b64 = lambda raw: base64.urlsafe_b64encode(raw).decode().rstrip("=")
        row = Setting(key="vapid", value=json.dumps(dict(
            private=b64(key.private_numbers().private_value.to_bytes(32, "big")),
            public=b64(key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)))))
        db.add(row)
        db.commit()
    return json.loads(row.value)


def send_push(notes):
    try:
        from pywebpush import WebPushException, webpush
        subject = os.getenv("PUBLIC_URL") or os.getenv("RENDER_EXTERNAL_URL") or "mailto:admin@example.com"
        jobs, dead = [], []
        with SessionLocal() as db:  # read first and hand the connection back: sending can take seconds
            private = vapid_keys(db)["private"]
            for nid, uid, title, body, title_en, body_en in notes:
                user = db.get(User, uid)
                for sub in db.query(PushSub).filter_by(user_id=uid).all():
                    if not user or sub.token_version != (user.token_version or 0):
                        continue
                    en = sub.lang == "en"
                    data = json.dumps(dict(title=(title_en if en else None) or title, body=(body_en if en else None) or body, tag=f"n{nid}"), ensure_ascii=False)
                    jobs.append((sub.id, dict(endpoint=sub.endpoint, keys=dict(p256dh=sub.p256dh, auth=sub.auth)), data))
        for sid, target, data in jobs:
            try:
                webpush(target, data, vapid_private_key=private, vapid_claims={"sub": subject}, ttl=3600, timeout=8, headers={"Urgency": "high"})
            except WebPushException as e:
                if e.response is not None and e.response.status_code in (404, 410):  # the phone unsubscribed
                    dead.append(sid)
            except Exception as e:
                print("push failed:", type(e).__name__)
        if dead:
            with SessionLocal() as db:
                db.query(PushSub).filter(PushSub.id.in_(dead)).delete(synchronize_session=False)
                db.commit()
    except Exception as e:  # a notification problem must never break the app
        print("push failed:", type(e).__name__, e)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------- security ----------
def hash_pw(p):
    return bcrypt.hashpw(p.encode()[:72], bcrypt.gensalt()).decode()


def check_pw(p, h):
    try:
        return bool(h) and bcrypt.checkpw(p.encode()[:72], h.encode())
    except Exception:
        return False


def token_for(u):
    return jwt.encode({"sub": str(u.id), "tv": u.token_version or 0, "iat": datetime.now(timezone.utc), "exp": datetime.now(timezone.utc) + timedelta(days=7)}, SECRET, algorithm="HS256")


def current_user(request: Request, db=Depends(get_db)):
    try:
        data = jwt.decode(request.cookies.get("t", ""), SECRET, algorithms=["HS256"])
        uid, tv = int(data["sub"]), int(data.get("tv", 0))
    except Exception:
        raise HTTPException(401, L("कृपया लॉगिन करा", "Please log in"))
    u = db.get(User, uid)
    if not u or not u.is_active or not u.password_hash or (u.token_version or 0) != tv:
        raise HTTPException(401, L("कृपया लॉगिन करा", "Please log in"))
    return u


def need(role):
    def dep(u=Depends(current_user)):
        if u.role != role:
            raise HTTPException(403, L("परवानगी नाही", "Not allowed"))
        return u
    return dep


def new_code(db):
    while True:
        c = "".join(secrets.choice(ALPHABET) for _ in range(8))
        if not db.query(User).filter_by(invite_code=c).first():
            return c


# ---------- validation (messages are shown to users in Marathi) ----------
def _uname(v):
    v = v.strip().lower()
    if not re.fullmatch(r"[a-z0-9_.]{3,30}", v):
        raise ValueError(L("वापरकर्ता नाव ३ ते ३० अक्षरांचे असावे (फक्त a-z, 0-9, _ आणि .)", "Username must be 3 to 30 characters (only a-z, 0-9, _ and .)"))
    return v


def _name(v):
    v = v.strip()
    if not 2 <= len(v) <= 80:
        raise ValueError(L("नाव २ ते ८० अक्षरांचे असावे", "Name must be 2 to 80 characters"))
    return v


def _sname(v):
    v = v.strip()
    if not 2 <= len(v) <= 40:
        raise ValueError(L("सेवेचे नाव २ ते ४० अक्षरांचे असावे", "Service name must be 2 to 40 characters"))
    return v


def _pw(v):
    if not 6 <= len(v) <= 64:
        raise ValueError(L("पासवर्ड ६ ते ६४ अक्षरांचा असावा", "Password must be 6 to 64 characters"))
    return v


def _mobile(v):
    v = re.sub(r"\s", "", v)
    if not re.fullmatch(r"[6-9]\d{9}", v):
        raise ValueError(L("१० अंकी वैध भारतीय मोबाईल नंबर टाका", "Enter a valid 10-digit Indian mobile number"))
    return v


Uname = Annotated[str, AfterValidator(_uname)]
Name = Annotated[str, AfterValidator(_name)]
SName = Annotated[str, AfterValidator(_sname)]
Pw = Annotated[str, AfterValidator(_pw)]
Mobile = Annotated[str, AfterValidator(_mobile)]


class LoginIn(BaseModel):
    username: str
    password: str


class PersonIn(BaseModel):
    name: Name
    username: Uname


class PersonEdit(BaseModel):
    name: Optional[Name] = None
    username: Optional[Uname] = None
    is_active: Optional[bool] = None


class RegBarber(BaseModel):
    username: Uname
    code: str
    password: Pw


class RegCustomer(BaseModel):
    join: str = Field(max_length=16)
    name: Name
    mobile: Mobile
    password: Pw
    code: Optional[str] = Field(None, max_length=12)  # activation code, for a number the barber already added as a walk-in


class CustomerEdit(BaseModel):
    name: Optional[Name] = None
    mobile: Optional[Mobile] = None
    password: Optional[Pw] = None
    is_active: Optional[bool] = None


class ResetIn(BaseModel):
    mobile: Mobile
    password: Pw


class OffIn(BaseModel):
    weekly: list[int] = Field(max_length=6)
    dates: list[str] = Field(max_length=60)


class WalkIn(BaseModel):
    customer_id: Optional[int] = None
    name: Optional[str] = Field(None, max_length=80)
    mobile: Optional[str] = Field(None, max_length=12)
    service_ids: list[int] = Field(min_length=1, max_length=12)
    time: Optional[str] = Field(None, max_length=5)  # a free time today; without it the walk-in joins the queue


class HoursIn(BaseModel):
    open: str
    close: str


class AvailIn(BaseModel):
    is_available: bool


class ServiceIn(BaseModel):
    name: SName
    name_en: SName
    price: int = Field(ge=1, le=100000)
    duration_min: int = Field(ge=5, le=480)


class ServiceEdit(BaseModel):
    name: Optional[SName] = None
    name_en: Optional[SName] = None
    price: Optional[int] = Field(None, ge=0, le=100000)
    duration_min: Optional[int] = Field(None, ge=5, le=480)
    is_active: Optional[bool] = None


class BookIn(BaseModel):
    barber_id: int
    service_ids: list[int] = Field(min_length=1, max_length=12)
    kind: Literal["queue", "slot"]
    date: Optional[str] = None
    time: Optional[str] = None


class CancelIn(BaseModel):
    reason: Optional[str] = Field(None, max_length=200)


class RescheduleIn(BaseModel):
    date: str
    time: str
    reason: Optional[str] = Field(None, max_length=200)


class CompleteIn(BaseModel):
    paid: int = Field(ge=0, le=1000000)
    method: Literal["cash", "upi"] = "cash"


class BillFix(BaseModel):
    total: int = Field(ge=0, le=1000000)
    paid: int = Field(ge=0, le=1000000)


class UdhariIn(BaseModel):
    amount: int = Field(ge=1, le=1000000)
    note: Optional[str] = Field(None, max_length=100)


class PayIn(BaseModel):
    amount: int = Field(ge=1, le=1000000)
    method: Literal["cash", "upi"] = "cash"


VPA = re.compile(r"^[A-Za-z0-9._\-]{2,64}@[A-Za-z][A-Za-z0-9.\-]{1,40}$")


def _vpa(v):
    v = v.strip()
    if not VPA.match(v):
        raise ValueError(L("UPI ID चुकीचा आहे (उदा. name@ybl)", "Invalid UPI ID (e.g. name@ybl)"))
    return v


class QRIn(BaseModel):
    filename: str = Field("", max_length=160)
    data: str = Field(max_length=6_000_000)  # base64


class UpiIn(BaseModel):
    upi_id: Annotated[str, AfterValidator(_vpa)]
    upi_name: Optional[str] = Field(None, max_length=80)


class ClaimIn(BaseModel):
    barber_id: int
    amount: int = Field(ge=1, le=1000000)
    utr: Optional[str] = Field(None, max_length=30)


def _hm(v):
    if v is not None and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v):
        raise ValueError(L("वेळ HH:MM स्वरूपात असावी", "Time must be in HH:MM format"))
    return v


HM = Annotated[Optional[str], AfterValidator(_hm)]


class LunchIn(BaseModel):
    start: HM = None
    end: HM = None


def hours(bar):
    return (bar.open_time if bar and bar.open_time else OPEN_AT), (bar.close_time if bar and bar.close_time else CLOSE_AT)


def close_dt(bar, day):
    return datetime.combine(day, dtime.fromisoformat(hours(bar)[1]))


def weekly_of(bar):
    return [int(x) for x in (bar.weekly_off or "").split(",") if x]


def holidays_of(bar):
    return [x for x in (bar.holidays or "").split(",") if x]


def is_off(bar, day):
    """A weekly off or holiday. Opening the shop on such a day overrides it."""
    if bar.shop_open and bar.opened_on == day.isoformat():
        return False
    if bar.works_on == day.isoformat():
        return day.isoformat() in holidays_of(bar)
    return day.weekday() in weekly_of(bar) or day.isoformat() in holidays_of(bar)


def shop_info(bar):
    o, c = hours(bar)
    return dict(shop_open=bool(bar.shop_open), open_time=o, close_time=c, closed_today=bar.closed_on == now().date().isoformat(), off_today=is_off(bar, now().date()),
                weekly_off=weekly_of(bar), holidays=[x for x in holidays_of(bar) if x >= now().date().isoformat()])


def person(u):
    extra = shop_info(u) if u.role == "barber" else {}
    return dict(**extra, id=u.id, role=u.role, name=u.name, username=None if u.role == "customer" else u.username, mobile=u.mobile, is_active=u.is_active,
                is_available=u.is_available, lunch_start=u.lunch_start, lunch_end=u.lunch_end, registered=bool(u.password_hash), approved=u.approved is not False,
                code=None if u.password_hash else u.invite_code)


# ---------- app ----------
@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    migrate()
    if not sqlite:  # Supabase: keep every table closed to its public Data API (the app itself connects as the table owner, which is unaffected)
        with engine.begin() as c:
            for t in Base.metadata.tables:
                c.execute(text(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY'))
    au, ap = os.getenv("ADMIN_USERNAME"), os.getenv("ADMIN_PASSWORD")
    with SessionLocal() as db:
        if au and ap and not db.query(User).filter_by(role="admin").first():
            db.add(User(role="admin", name="प्रशासक", username=au.strip().lower(), password_hash=hash_pw(ap)))
            db.commit()
        backfill_links(db)

    async def tick():  # closes shops on time even when nobody is using the app (while the server is awake)
        while True:
            try:
                await asyncio.to_thread(sweep, True)
            except Exception as e:  # keep ticking
                print("sweep failed:", e)
            await asyncio.sleep(30)

    task = asyncio.create_task(tick())
    yield
    task.cancel()


def auto_sweep(request: Request):  # also run on requests, so a server that was asleep catches up first
    if request.url.path.startswith("/api/"):
        sweep()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None, dependencies=[Depends(auto_sweep)])
app.add_middleware(GZipMiddleware, minimum_size=1000)


@app.exception_handler(RequestValidationError)
async def on_invalid(request, exc):
    msg = L("माहिती चुकीची आहे, कृपया तपासा", "Something in the details is wrong, please check")
    for e in exc.errors():
        m = str(e.get("msg", ""))
        if m.startswith("Value error, "):
            msg = m[13:]
            break
    return JSONResponse({"detail": msg}, status_code=422)


@app.middleware("http")
async def no_stale(request: Request, call_next):
    LANG.set("en" if request.cookies.get("lang") == "en" else "mr")
    r = await call_next(request)
    if not request.url.path.startswith("/api"):
        # a file asked for with ?v= never changes; pages are revalidated so updates show immediately
        r.headers["Cache-Control"] = "public, max-age=31536000, immutable" if request.url.path.startswith("/static/") and "v" in request.query_params else "no-cache"
    return r


@app.get("/healthz")
def healthz():
    return {"ok": True}


# ---------- auth ----------
def login_response(u, response):
    response.set_cookie("t", token_for(u), httponly=True, samesite="lax", secure=COOKIE_SECURE, max_age=7 * 86400)
    return person(u)


MAX_TRIES, LOCK_SECONDS = 8, 15 * 60
FAILED = {}  # login name -> times of recent wrong passwords (kept in memory: one server process)


@app.post("/api/login")
def login(b: LoginIn, response: Response, db=Depends(get_db)):
    name = re.sub(r"\s", "", b.username).lower()  # customers type their mobile number; barbers/admin their username
    tries = [t for t in FAILED.get(name, []) if time.monotonic() - t < LOCK_SECONDS]
    if len(tries) >= MAX_TRIES:
        raise HTTPException(429, L("अनेक वेळा चुकीचा पासवर्ड टाकला. १५ मिनिटांनी पुन्हा प्रयत्न करा", "Too many wrong passwords. Try again in 15 minutes"))
    found = [db.query(User).filter_by(mobile=name, role="customer").first(), db.query(User).filter(User.username == name, User.role != "customer").first()]
    u = next((x for x in found if x and x.is_active and check_pw(b.password, x.password_hash)), None)
    if not u:
        if len(FAILED) > 5000:  # drop expired entries so made-up names cannot fill the memory
            for k in [k for k, v in FAILED.items() if time.monotonic() - v[-1] >= LOCK_SECONDS]:
                del FAILED[k]
        FAILED[name] = tries + [time.monotonic()]
        raise HTTPException(401, L("मोबाईल नंबर / वापरकर्ता नाव किंवा पासवर्ड चुकीचा आहे", "Wrong mobile number / username or password"))
    FAILED.pop(name, None)
    return login_response(u, response)


@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie("t")
    return {"ok": True}


@app.get("/api/me")
def me(u=Depends(current_user)):
    return person(u)


@app.post("/api/register/barber")
def register_barber(b: RegBarber, response: Response, db=Depends(get_db)):
    u = db.query(User).filter_by(username=b.username, role="barber").first()
    ok = u and u.is_active and u.invite_code and not u.password_hash and \
        secrets.compare_digest(u.invite_code.encode(), b.code.strip().upper().encode())
    if not ok:
        raise HTTPException(400, L("वापरकर्ता नाव किंवा नोंदणी कोड चुकीचा आहे", "Wrong username or registration code"))
    u.password_hash, u.invite_code = hash_pw(b.password), None
    u.token_version = (u.token_version or 0) + 1
    db.commit()
    return login_response(u, response)


def barber_by_join(db, code):
    b = db.query(User).filter_by(join_code=(code or "").strip().upper(), role="barber").first() if code else None
    if not b or not b.is_active or not b.password_hash:
        raise HTTPException(404, L("हा QR वैध नाही. न्हाव्याकडून नवीन QR घ्या", "This QR is not valid. Get a new QR from your barber"))
    return b


@app.get("/api/join/{code}")
def join_info(code: str, db=Depends(get_db)):
    return {"barber": barber_by_join(db, code).name}


@app.post("/api/join/{code}")  # a customer who already has an account scans another barber's QR
def join_barber(code: str, u=Depends(need("customer")), db=Depends(get_db)):
    b = barber_by_join(db, code)
    link(db, b.id, u.id)
    db.commit()
    return {"barber": b.name}


@app.post("/api/register/customer")
def register_customer(b: RegCustomer, response: Response, db=Depends(get_db)):
    bar = barber_by_join(db, b.join)
    taken = HTTPException(400, L("या मोबाईल नंबरचे खाते आधीच आहे. कृपया लॉगिन करा", "This mobile number already has an account. Please log in"))
    u = db.query(User).filter_by(mobile=b.mobile).first()
    if u and (u.password_hash or u.role != "customer" or not u.is_active):
        raise taken
    if u and not (u.invite_code and secrets.compare_digest(u.invite_code.encode(), (b.code or "").strip().upper().encode())):
        # the barber already has visits and dues under this number: knowing the number must not be enough to see them
        raise HTTPException(400, L("हा नंबर दुकानात आधीच नोंदवलेला आहे. न्हाव्याकडून 'सक्रियता कोड' घेऊन येथे टाका",
                                   "The shop already has this number. Get an activation code from your barber and enter it here"))
    fresh = not u
    if not u:  # "username" is only an internal key for customers; they never see or type it
        u = User(role="customer", name=b.name, username="m" + b.mobile, mobile=b.mobile, created_by=bar.id, approved=False)
        db.add(u)
    u.name, u.password_hash, u.invite_code = b.name, hash_pw(b.password), None
    u.token_version = (u.token_version or 0) + 1
    try:
        db.flush()
        link(db, bar.id, u.id)
        notify(db, bar.id, lambda: (L("नवीन ग्राहक", "New customer"),
            L(f"{u.name} ({u.mobile}) यांनी तुमच्या QR वरून नोंदणी केली." + (" त्यांना मंजुरी द्या." if fresh else ""),
              f"{u.name} ({u.mobile}) registered using your QR." + (" Please approve them." if fresh else ""))))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise taken
    return login_response(u, response)


# ---------- shared helpers ----------
def notify(db, user_id, text_of, kind="info"):
    """text_of() returns (title, body); it is run once in each language so every reader sees their own."""
    both = {}
    for lang in ("mr", "en"):
        token = LANG.set(lang)
        both[lang] = text_of()
        LANG.reset(token)
    db.add(Notification(user_id=user_id, title=both["mr"][0], body=both["mr"][1], title_en=both["en"][0], body_en=both["en"][1], kind=kind))


def release(db, a):
    db.query(SlotHold).filter(SlotHold.appointment_id == a.id).delete(synchronize_session=False)


def item_name(i):
    return L(i["name"], i.get("name_en") or tx(i["name"]))


def items_of(a):
    try:
        return json.loads(a.items or "[]")
    except ValueError:
        return []


def paid_of(db, a):
    return int(db.query(func.coalesce(func.sum(Payment.amount), 0)).filter(Payment.appointment_id == a.id).scalar() or 0)


def balance(db, barber_id, customer_id):
    billed = db.query(func.coalesce(func.sum(Appointment.total), 0)).filter_by(barber_id=barber_id, customer_id=customer_id, status="completed").filter(Appointment.pay_pending.isnot(True)).scalar()
    paid = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter_by(barber_id=barber_id, customer_id=customer_id).scalar()
    return int(billed or 0) - int(paid or 0)


def balances(db, barber_id):
    billed = dict(db.query(Appointment.customer_id, func.sum(Appointment.total)).filter(Appointment.barber_id == barber_id, Appointment.status == "completed",
                  Appointment.pay_pending.isnot(True)).group_by(Appointment.customer_id).all())
    paid = dict(db.query(Payment.customer_id, func.sum(Payment.amount)).filter(Payment.barber_id == barber_id).group_by(Payment.customer_id).all())
    return lambda cid: int(billed.get(cid) or 0) - int(paid.get(cid) or 0)


def elapsed_sec(a):
    return max(0, int((now() - a.started_at).total_seconds())) if a.started_at else 0


def current_remaining(db, barber_id):  # minutes left on the service that is running right now
    r = running_now(db, barber_id)
    return max(0, (r.duration_min or 0) - elapsed_sec(r) // 60) if r else 0


def hhmm(t):
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def in_lunch(bar, t):  # does the slot starting at t overlap the barber's lunch?
    if not (bar and bar.lunch_start and bar.lunch_end):
        return False
    a = hhmm(t)
    return a < hhmm(bar.lunch_end) and a + SLOT_MIN > hhmm(bar.lunch_start)


def lunch_left(bar):  # minutes of lunch still to go (0 when not at lunch)
    if not (bar and bar.lunch_start and bar.lunch_end):
        return 0
    cur = hhmm(now().strftime("%H:%M"))
    return max(0, hhmm(bar.lunch_end) - cur) if hhmm(bar.lunch_start) <= cur < hhmm(bar.lunch_end) else 0


def slot_dt(a):
    return datetime.combine(date.fromisoformat(a.slot_date), dtime.fromisoformat(a.slot_time))


def barber_etas(db, bar):
    """Expected start of today's booked slot appointments, given the service running now (a longer service pushes the rest later)."""
    n, today = now(), now().date()
    run = db.query(Appointment).filter_by(barber_id=bar.id, status="in_progress").first()
    cursor = None
    if run and run.started_at:
        end = run.started_at + timedelta(minutes=run.duration_min or SLOT_MIN)
        cursor = end if end > n else n + timedelta(minutes=5)  # still going past its estimate: assume a few more minutes
    lb = (datetime.combine(today, dtime.fromisoformat(bar.lunch_start)), datetime.combine(today, dtime.fromisoformat(bar.lunch_end))) if bar.lunch_start and bar.lunch_end else None
    etas = {}
    for a in sorted(db.query(Appointment).filter_by(barber_id=bar.id, status="booked", kind="slot", slot_date=today.isoformat()), key=lambda x: x.slot_time):
        eta = max(slot_dt(a), cursor) if cursor else slot_dt(a)
        if lb and lb[0] <= eta < lb[1]:
            eta = lb[1]
        etas[a.id] = eta
        cursor = eta + timedelta(minutes=a.duration_min or SLOT_MIN)
    return etas


def refresh_delays(db, bar):  # tell customers when their expected time moves by 10+ minutes, and when it is back to normal
    etas, changed = barber_etas(db, bar), False
    for a in db.query(Appointment).filter(Appointment.barber_id == bar.id, Appointment.status == "booked", Appointment.kind == "slot", Appointment.id.in_(list(etas) or [0])):
        delay, prev = max(0, int((etas[a.id] - slot_dt(a)).total_seconds() // 60)), a.delay_notified or 0
        if delay >= 10 and abs(delay - prev) >= 10:
            notify(db, a.customer_id, lambda: (L("तुमची वेळ थोडी पुढे गेली", "Your time moved a little"),
            L(f"{bar.name} यांची आधीची सेवा लांबल्याने तुमची अंदाजे वेळ {fmt_slot(a.slot_date, etas[a.id].strftime('%H:%M'))} आहे (सुमारे {delay} मिनिटे उशीर).",
              f"{bar.name}'s earlier service is running long. Your expected time is {fmt_slot(a.slot_date, etas[a.id].strftime('%H:%M'))} (about {delay} min late).")), "delay")
            a.delay_notified, changed = delay, True
        elif delay < 10 and prev >= 10:
            notify(db, a.customer_id, lambda: (L("तुमची वेळ पूर्ववत", "Back on time"),
            L(f"आता तुमची भेट ठरलेल्या वेळेला ({fmt_slot(a.slot_date, a.slot_time)}) सुरू होईल.",
              f"Your visit will now start at the booked time ({fmt_slot(a.slot_date, a.slot_time)}).")), "delay")
            a.delay_notified, changed = 0, True
    if changed:
        db.commit()


def earliest_free(db, bar, a):  # an earlier slot today that is free right now (e.g. after a service finished early)
    today = now().date().isoformat()
    held = {h.slot_time for h in db.query(SlotHold).filter_by(barber_id=bar.id, slot_date=today) if h.appointment_id != a.id}
    ts, n, cur = slot_times(bar, now().date()), max(1, math.ceil((a.duration_min or SLOT_MIN) / SLOT_MIN)), now().strftime("%H:%M")
    if not bar.shop_open:
        return None
    cutoff = hhmm(a.slot_time) - 10
    for i, t in enumerate(ts):
        if hhmm(t) > cutoff:
            break
        s = ts[i:i + n]
        if t > cur and len(s) == n and not any(x in held for x in s) and not any(in_lunch(bar, x) for x in s):
            return t
    return None


def slot_item(db, bar, a, etas, busy):
    d = appt_out(db, a, customer=True, etas=etas)
    if not busy and a.slot_date == now().date().isoformat():
        e = earliest_free(db, bar, a)
        if e:
            d["early"] = dict(date=a.slot_date, time=e)
    return d


def queue_key(a):  # customers the shop could not serve go first, then by booking order
    return (not a.priority, a.id)


def today_queue_plan(db, bar, extra=None):
    plan, after = memo(db, ("plan", bar.id, extra, now()), lambda: _queue_plan(db, bar, extra))
    return dict(plan), after


def _queue_plan(db, bar, extra):
    """When each queue customer can really be served today, fitted around reserved times and lunch.
    Returns ({appointment id: (start, end)}, start for a new queue entry of `extra` minutes), in minutes of the day."""
    cur = minute_now()
    cursor = (cur if bar.shop_open else max(cur, hhmm(hours(bar)[0]))) + current_remaining(db, bar.id)
    rows = booked_rows(db, bar.id)
    reserved = []
    if bar.lunch_start and bar.lunch_end:
        reserved.append((hhmm(bar.lunch_start), hhmm(bar.lunch_end)))
    today = now().date().isoformat()
    for a in sorted((a for a in rows if a.kind == "slot" and a.slot_date == today), key=lambda a: a.slot_time):
        start = hhmm(a.slot_time)
        length = math.ceil((a.duration_min or SLOT_MIN) / SLOT_MIN) * SLOT_MIN
        if start <= cur:  # due already: this customer is served before the queue
            cursor += a.duration_min or SLOT_MIN
        else:
            reserved.append((start, start + length))

    def fit(t, minutes):
        for s0, e0 in sorted(reserved):
            if t < e0 and t + minutes > s0:
                t = e0
        return t

    plan = {}
    for a in sorted((a for a in rows if a.kind == "queue"), key=queue_key):
        start = fit(cursor, a.duration_min or SLOT_MIN)
        cursor = start + (a.duration_min or SLOT_MIN)
        plan[a.id] = (start, cursor)
    return plan, fit(cursor, extra or SLOT_MIN)


def meets_queue(plan, start, length):  # would a reserved time collide with a customer already in the queue?
    return any(start < e and start + length > s0 for s0, e in plan.values())


def queue_info(db, a):  # position in the queue and expected wait
    ahead = [x for x in booked_rows(db, a.barber_id) if x.kind == "queue" and queue_key(x) < queue_key(a)]
    plan, _ = today_queue_plan(db, db.get(User, a.barber_id))
    return len(ahead) + 1, max(0, plan[a.id][0] - minute_now()) if a.id in plan else 0


def people_ahead(db, a):  # everyone who will be served before this queue customer
    bar = db.get(User, a.barber_id)
    queue = sum(1 for x in booked_rows(db, bar.id) if x.kind == "queue" and queue_key(x) < queue_key(a))
    serving = 1 if running_now(db, bar.id) else 0
    plan = today_queue_plan(db, bar)[0]
    reserved = 0
    if a.id in plan:
        reserved = sum(1 for x in booked_rows(db, bar.id) if x.kind == "slot" and x.slot_date == now().date().isoformat() and hhmm(x.slot_time) < plan[a.id][0])
    return dict(ahead=queue + serving + reserved, ahead_queue=queue, serving=serving, ahead_reserved=reserved)


def ahead_if_joining(db, bar, start):
    """Who would be served before a customer joining the queue now (start = the time they would get the chair)."""
    today = now().date().isoformat()
    rows = booked_rows(db, bar.id)
    queue = sum(1 for a in rows if a.kind == "queue")
    reserved = sum(1 for a in rows if a.kind == "slot" and a.slot_date == today and hhmm(a.slot_time) < start)
    serving = 1 if running_now(db, bar.id) else 0
    return dict(ahead=serving + queue + reserved, serving=serving, ahead_queue=queue, ahead_reserved=reserved)


def appt_out(db, a, customer=False, barber=False, etas=None):
    total, paid, pending = a.total or 0, (paid_of(db, a) if a.status == "completed" else 0), bool(a.pay_pending)
    d = dict(id=a.id, kind=a.kind, status=a.status, date=a.slot_date, time=a.slot_time, items=[item_name(i) for i in items_of(a)], lines=[dict(i, name=item_name(i)) for i in items_of(a)],
             total=total, duration=a.duration_min or 0, paid=paid, due=(total - paid) if a.status == "completed" and not pending else 0,
             priority=bool(a.priority), pay_pending=pending,
             taken=a.taken_min, elapsed=elapsed_sec(a) if a.status == "in_progress" else 0,
             reason=tx(a.cancel_reason), when=fmt_dt(a.completed_at or a.created_at))
    if a.kind == "queue" and a.status == "booked":
        d["pos"], d["wait"] = queue_info(db, a)
        d.update(people_ahead(db, a))
    if a.kind == "slot" and a.status == "booked" and a.slot_date:
        st, n = slot_dt(a), now()
        d["can_start"], d["starts_in"] = (bool(a.priority) and st.date() <= n.date()) or n >= st - timedelta(minutes=START_EARLY), max(0, int((st - n).total_seconds() // 60))
        d["missed"] = st < n - timedelta(minutes=LATE_GRACE) and not db.get(User, a.barber_id).shop_open
        eta = (etas or {}).get(a.id)
        if eta:
            d["eta"], d["delay"] = eta.strftime("%H:%M"), max(0, int((eta - st).total_seconds() // 60))
    if a.status == "booked" and a.waiting_on:
        run = running_now(db, a.barber_id)
        d["late"] = bool(run and run.id == a.waiting_on)
    if customer:
        c = db.get(User, a.customer_id)
        d.update(customer=c.name if c else "—", mobile=c.mobile if c else None, customer_id=a.customer_id)
    if barber:
        b = db.get(User, a.barber_id)
        d["barber"], d["barber_id"] = b.name if b else "—", a.barber_id
    return d


def ensure_services(db, barber):
    if db.query(Service).filter_by(barber_id=barber.id).count() == 0:
        for n, m in DEFAULT_SERVICES:  # inactive until the barber sets a price
            db.add(Service(barber_id=barber.id, name=n, name_en=TO_EN.get(n), price=0, duration_min=m, is_active=False))
        db.commit()


def cancel_booked(db, u):
    for a in db.query(Appointment).filter(Appointment.status.in_(ACTIVE), (Appointment.customer_id == u.id) | (Appointment.barber_id == u.id)):
        a.status, a.cancel_reason, a.completed_at = "cancelled", "खाते निष्क्रिय केले", now()
        release(db, a)
        if u.role == "barber":
            notify(db, a.customer_id, lambda: (L("भेट रद्द झाली", "Booking cancelled"),
            L(f"{u.name} सध्या उपलब्ध नाहीत, त्यामुळे तुमची भेट रद्द झाली.",
              f"{u.name} is no longer available, so your booking was cancelled.")), "cancel")


# ---------- people management: admin -> barbers, barber -> own customers ----------
def my_customer(db, barber, cid):
    c = db.query(User).filter(User.role == "customer", User.id == cid).first()
    if not c or not db.get(Link, (barber.id, cid)):
        raise HTTPException(404, L("सापडले नाही", "Not found"))
    return c


def admin_barber(db, pid):
    p = db.query(User).filter(User.role == "barber", User.id == pid).first()
    if not p:
        raise HTTPException(404, L("सापडले नाही", "Not found"))
    return p


def save_barber(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, L("हे वापरकर्ता नाव आधीच वापरात आहे", "This username is already taken"))


def delete_user(db, p):
    ids = [i for (i,) in db.query(Appointment.id).filter((Appointment.customer_id == p.id) | (Appointment.barber_id == p.id))]
    if ids:
        db.query(SlotHold).filter(SlotHold.appointment_id.in_(ids)).delete(synchronize_session=False)
    db.query(Payment).filter((Payment.customer_id == p.id) | (Payment.barber_id == p.id)).delete(synchronize_session=False)
    db.query(Appointment).filter((Appointment.customer_id == p.id) | (Appointment.barber_id == p.id)).delete(synchronize_session=False)
    db.query(Notification).filter_by(user_id=p.id).delete(synchronize_session=False)
    db.query(PayClaim).filter((PayClaim.customer_id == p.id) | (PayClaim.barber_id == p.id)).delete(synchronize_session=False)
    db.query(Link).filter((Link.customer_id == p.id) | (Link.barber_id == p.id)).delete(synchronize_session=False)
    db.query(PushSub).filter_by(user_id=p.id).delete(synchronize_session=False)
    db.query(FreedSlot).filter_by(barber_id=p.id).delete(synchronize_session=False)
    db.query(BarberQR).filter_by(barber_id=p.id).delete(synchronize_session=False)
    db.query(Service).filter_by(barber_id=p.id).delete(synchronize_session=False)
    db.query(User).filter(User.created_by == p.id).update({User.created_by: None}, synchronize_session=False)
    db.delete(p)


def set_active(db, p, active):
    p.is_active = active
    if not active:
        p.is_available = p.shop_open = False
        p.token_version = (p.token_version or 0) + 1
        cancel_booked(db, p)


@app.get("/api/admin/barbers")
def list_barbers(who=Depends(need("admin")), db=Depends(get_db)):
    return [person(p) for p in db.query(User).filter(User.role == "barber").order_by(User.name)]


@app.post("/api/admin/barbers")
def add_barber(b: PersonIn, who=Depends(need("admin")), db=Depends(get_db)):
    p = User(role="barber", name=b.name, username=b.username, invite_code=new_code(db), created_by=who.id)
    db.add(p)
    save_barber(db)
    return person(p)


@app.patch("/api/admin/barbers/{pid}")
def edit_barber(pid: int, b: PersonEdit, who=Depends(need("admin")), db=Depends(get_db)):
    p = admin_barber(db, pid)
    if b.name is not None:
        p.name = b.name
    if b.username is not None:
        p.username = b.username
    if b.is_active is not None:
        set_active(db, p, b.is_active)
    save_barber(db)
    return person(p)


@app.post("/api/admin/barbers/{pid}/code")  # new code for unregistered, or password reset for registered
def recode_barber(pid: int, who=Depends(need("admin")), db=Depends(get_db)):
    p = admin_barber(db, pid)
    p.password_hash, p.invite_code, p.is_available, p.shop_open = None, new_code(db), False, False
    p.token_version = (p.token_version or 0) + 1
    save_barber(db)
    return person(p)


@app.delete("/api/admin/barbers/{pid}")
def remove_barber(pid: int, who=Depends(need("admin")), db=Depends(get_db)):
    p = admin_barber(db, pid)
    owed = balances(db, p.id)
    n = sum(1 for (cid,) in db.query(Link.customer_id).filter(Link.barber_id == p.id) if owed(cid) > 0)
    if n:
        raise HTTPException(400, L(f"{n} ग्राहकांची उधारी बाकी आहे, त्यामुळे हटवता येत नाही. त्याऐवजी 'निष्क्रिय करा' वापरा",
                                   f"{n} customers still owe money, so this barber cannot be deleted. Use 'Deactivate' instead"))
    cancel_booked(db, p)  # customers are told before the records go
    db.flush()
    delete_user(db, p)
    db.commit()
    return {"ok": True}


@app.post("/api/admin/customers/password")  # for customers no single barber may edit (they visit several)
def admin_reset(b: ResetIn, who=Depends(need("admin")), db=Depends(get_db)):
    c = db.query(User).filter_by(mobile=b.mobile, role="customer").first()
    if not c:
        raise HTTPException(404, L("या मोबाईल नंबरचा ग्राहक नाही", "No customer has this mobile number"))
    c.password_hash, c.invite_code, c.token_version = hash_pw(b.password), None, (c.token_version or 0) + 1
    db.commit()
    FAILED.pop(c.mobile, None)
    return {"name": c.name}


@app.get("/api/barber/customers")
def list_customers(who=Depends(need("barber")), db=Depends(get_db)):
    ids = db.query(Link.customer_id).filter(Link.barber_id == who.id)
    bal = balances(db, who.id)
    visits = dict(db.query(Appointment.customer_id, func.count(Appointment.id)).filter_by(barber_id=who.id, status="completed").group_by(Appointment.customer_id).all())
    shared = {c for (c,) in db.query(Link.customer_id).filter(Link.barber_id != who.id)}
    return [dict(person(p), balance=bal(p.id), visits=visits.get(p.id, 0), shared=p.id in shared)
            for p in db.query(User).filter(User.role == "customer", User.id.in_(ids)).order_by(User.name)]


def own_only_customer(db, barber, cid):  # account changes: only while no other barber shares this customer
    c = my_customer(db, barber, cid)
    if db.query(Link).filter(Link.customer_id == cid, Link.barber_id != barber.id).first():
        raise HTTPException(400, L("हा ग्राहक इतर न्हाव्यांकडेही आहे, त्यामुळे खाते येथून बदलता येत नाही. प्रशासकाशी संपर्क करा", "This customer also visits another barber, so the account cannot be changed here. Contact the admin"))
    return c


@app.patch("/api/barber/customers/{cid}")  # name, mobile, a new password (forgotten) or active / inactive
def edit_customer(cid: int, b: CustomerEdit, u=Depends(need("barber")), db=Depends(get_db)):
    c = own_only_customer(db, u, cid)
    if b.name is not None:
        c.name = b.name
    if b.mobile is not None and b.mobile != c.mobile:
        if db.query(User).filter(User.mobile == b.mobile, User.id != c.id).first():
            raise HTTPException(400, L("हा मोबाईल नंबर आधीच दुसऱ्या खात्याशी जोडलेला आहे", "This mobile number is linked to another account"))
        c.mobile = b.mobile
    if b.password is not None:
        FAILED.pop(c.mobile, None)
        if not c.mobile:
            raise HTTPException(400, L("आधी ग्राहकाचा मोबाईल नंबर टाका", "Add the customer's mobile number first"))
        c.password_hash, c.invite_code, c.token_version = hash_pw(b.password), None, (c.token_version or 0) + 1
    if b.is_active is not None:
        set_active(db, c, b.is_active)
    db.commit()
    return person(c)


@app.post("/api/barber/customers/{cid}/approve")
def approve_customer(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = my_customer(db, u, cid)
    if c.approved is False:
        c.approved = True
        notify(db, c.id, lambda: (L("खाते मंजूर झाले ✓", "Account approved ✓"),
            L(f"{u.name} यांनी तुमचे खाते मंजूर केले. आता बुकिंग करू शकता.", f"{u.name} approved your account. You can book now.")))
        db.commit()
    return {"ok": True}


@app.post("/api/barber/customers/{cid}/reject")  # a sign-up the barber does not recognise
def reject_customer(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = my_customer(db, u, cid)
    if c.approved is not False or db.query(Appointment.id).filter_by(customer_id=cid).first() or db.query(Payment.id).filter_by(customer_id=cid).first():
        raise HTTPException(400, L("हे खाते आता नाकारता येणार नाही. गरज असल्यास निष्क्रिय करा", "This account can no longer be rejected. Deactivate it if needed"))
    delete_user(db, c)
    db.commit()
    return {"ok": True}


@app.post("/api/barber/customers/{cid}/code")  # lets a walk-in customer claim their own account
def activation_code(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = my_customer(db, u, cid)
    if c.password_hash or not c.mobile:
        raise HTTPException(400, L("कोडसाठी मोबाईल नंबर असलेले, अजून नोंदणी न केलेले खाते हवे", "A code needs an account with a mobile number that has not registered yet"))
    c.invite_code = c.invite_code or new_code(db)
    db.commit()
    return {"code": c.invite_code, "name": c.name}


@app.post("/api/barber/appointments/{aid}/correct-bill")  # a wrong amount typed when the visit was completed
def correct_bill(aid: int, b: BillFix, u=Depends(need("barber")), db=Depends(get_db)):
    a = db.get(Appointment, aid)
    if not a or a.barber_id != u.id or a.status != "completed" or a.pay_pending:
        raise HTTPException(404, L("भेट सापडली नाही", "Booking not found"))
    if b.paid > b.total:
        raise HTTPException(400, L("भरलेली रक्कम बिलापेक्षा जास्त असू शकत नाही", "Amount paid cannot be more than the bill"))
    old_total, old_paid = a.total or 0, paid_of(db, a)
    bal = balance(db, u.id, a.customer_id)
    new_bal = bal + (b.total - b.paid) - (old_total - old_paid)
    if new_bal < 0 and new_bal < bal:
        raise HTTPException(400, L("या बिलाची उधारी आधीच जमा झाली आहे. आधी ती जमा नोंद हटवा", "Credit from this bill has already been collected. Remove that payment entry first"))
    old = db.query(Payment).filter_by(appointment_id=a.id).order_by(Payment.id).all()
    method, when = (old[0].method, old[0].created_at) if old else ("cash", a.completed_at)  # keep it in the same day's cash
    for p in old:
        db.delete(p)
    a.total = b.total
    if b.paid:
        db.add(Payment(barber_id=u.id, customer_id=a.customer_id, appointment_id=a.id, amount=b.paid, method=method, created_at=when))
    notify(db, a.customer_id, lambda: (L("बिल दुरुस्त केले", "Bill corrected"),
        L(f"{u.name} यांनी तुमचे बिल दुरुस्त केले: आधी ₹{old_total}, भरले ₹{old_paid}. आता ₹{b.total}, भरले ₹{b.paid}. एकूण बाकी ₹{new_bal}.",
          f"{u.name} corrected your bill: was ₹{old_total}, paid ₹{old_paid}. Now ₹{b.total}, paid ₹{b.paid}. Total due ₹{new_bal}.")), "payment")
    db.commit()
    return {"balance": new_bal}


@app.delete("/api/barber/payments/{pid}")  # a wrongly typed credit or collection entry
def remove_entry(pid: int, u=Depends(need("barber")), db=Depends(get_db)):
    p = db.get(Payment, pid)
    if not p or p.barber_id != u.id or p.appointment_id is not None:
        raise HTTPException(404, L("नोंद सापडली नाही", "Entry not found"))
    cid, amount, bal = p.customer_id, p.amount, balance(db, u.id, p.customer_id)
    new_bal = bal + amount
    if new_bal < 0 and new_bal < bal:
        raise HTTPException(400, L("ही उधारी आधीच जमा झाली आहे. आधी ती जमा नोंद हटवा", "This credit has already been collected. Remove that payment entry first"))
    db.delete(p)
    notify(db, cid, lambda: (L("नोंद हटवली", "Entry removed"),
        L(f"{u.name} यांनी ₹{abs(amount)} ची चुकीची {'उधार' if amount < 0 else 'जमा'} नोंद हटवली. एकूण बाकी ₹{new_bal}.",
          f"{u.name} removed a wrong {'credit' if amount < 0 else 'payment'} entry of ₹{abs(amount)}. Total due ₹{new_bal}.")), "payment")
    db.commit()
    return {"balance": new_bal}


@app.delete("/api/barber/customers/{cid}")
def remove_customer(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = own_only_customer(db, u, cid)
    unbilled = db.query(Appointment.id).filter_by(barber_id=u.id, customer_id=cid, status="completed", pay_pending=True).first()
    if balance(db, u.id, cid) > 0 or unbilled:
        raise HTTPException(400, L("या ग्राहकाकडे रक्कम बाकी आहे, त्यामुळे खाते हटवता येत नाही. ते निष्क्रिय करा",
                                   "This customer still owes money, so the account cannot be deleted. Deactivate it instead"))
    delete_user(db, c)
    db.commit()
    return {"ok": True}


def unfit(db, bar):  # booked visits that the shop's hours or lunch break no longer have room for
    today, out = now().date().isoformat(), {}
    opens, closes = (hhmm(x) for x in hours(bar))
    plan = today_queue_plan(db, bar)[0]
    for a in db.query(Appointment).filter_by(barber_id=bar.id, status="booked").all():
        if a.kind == "queue":
            if a.id in plan and plan[a.id][0] >= closes:
                out[a.id] = a
        elif a.slot_date >= today:
            start = hhmm(a.slot_time)
            lunch = bar.lunch_start and bar.lunch_end and start < hhmm(bar.lunch_end) and start + (a.duration_min or SLOT_MIN) > hhmm(bar.lunch_start)
            if start < opens or start + (a.duration_min or SLOT_MIN) > closes or lunch:
                out[a.id] = a
    return out


def tell_unfit(db, bar, before):
    db.info.pop("memo", None)  # the plan depends on the hours that just changed
    after = unfit(db, bar)
    for a in (x for i, x in after.items() if i not in before):
        notify(db, a.customer_id, lambda: (L("कृपया तुमची वेळ बदला", "Please change your time"),
            L(f"{bar.name} यांनी दुकानाची वेळ किंवा जेवणाची वेळ बदलली आहे. " + (f"तुमची {fmt_slot(a.slot_date, a.slot_time)} ची भेट आता त्यात बसत नाही." if a.kind == "slot" else "आज बंद होण्यापूर्वी तुमचा नंबर येणार नाही.") + " ॲपमध्ये 'वेळ बदला' दाबा.",
              f"{bar.name} changed the shop hours or lunch break. " + (f"Your visit at {fmt_slot(a.slot_date, a.slot_time)} no longer fits." if a.kind == "slot" else "Your turn will not come before closing today.") + " Tap 'Change time' in the app.")), "reschedule")
    return len(after)


@app.put("/api/barber/lunch")
def set_lunch(b: LunchIn, u=Depends(need("barber")), db=Depends(get_db)):
    before = unfit(db, u)
    if b.start is None and b.end is None:
        u.lunch_start = u.lunch_end = None
    else:
        if not (b.start and b.end):
            raise HTTPException(400, L("जेवणाची सुरू व संपण्याची दोन्ही वेळ द्या", "Give both the start and end of lunch"))
        if hhmm(b.end) <= hhmm(b.start):
            raise HTTPException(400, L("संपण्याची वेळ सुरू होण्याच्या वेळेनंतरची असावी", "The end time must be after the start time"))
        if hhmm(b.end) - hhmm(b.start) > 240:
            raise HTTPException(400, L("जेवणाची वेळ ४ तासांपेक्षा जास्त नको", "Lunch cannot be longer than 4 hours"))
        u.lunch_start, u.lunch_end = b.start, b.end
    conflicts = tell_unfit(db, u, before)
    db.commit()
    return dict(person(u), conflicts=conflicts)


@app.patch("/api/barber/availability")
def availability(b: AvailIn, u=Depends(need("barber")), db=Depends(get_db)):
    if b.is_available and not u.shop_open:
        raise HTTPException(400, L("आधी दुकान उघडा", "Open the shop first"))
    u.is_available = b.is_available
    db.commit()
    return person(u)


# ---------- public homepage content (edited by the admin) ----------
DEFAULT_SITE = dict(address_mr="नगर संभाजीनगर हायवे,\nअशा भेळ शेजारी, नेवासा फाटा", address_en="Nagar–Sambhajinagar Highway,\nnext to Asha Bhel, Newasa Phata",
                    map_url="", remind_minutes=5, phones=["9657569152", "9730734614"], services=[dict(mr=n, en=TO_EN[n], show=True) for n, _ in DEFAULT_SERVICES])


def _text(v):
    v = v.strip()
    if not 3 <= len(v) <= 250:
        raise ValueError(L("पत्ता ३ ते २५० अक्षरांचा असावा", "The address must be 3 to 250 characters"))
    return v


def _map(v):
    v = v.strip()
    if v and not re.fullmatch(r"https://[^\s\"'<>]{4,300}", v):
        raise ValueError(L("नकाशाची लिंक https:// ने सुरू व्हावी", "The map link must start with https://"))
    return v


class SiteService(BaseModel):
    mr: SName
    en: SName
    show: bool = True


class SiteIn(BaseModel):
    address_mr: Annotated[str, AfterValidator(_text)]
    address_en: Annotated[str, AfterValidator(_text)]
    map_url: Annotated[str, AfterValidator(_map)] = ""
    remind_minutes: Literal[5, 10, 15, 30, 60] = 5
    phones: list[Mobile] = Field(min_length=1, max_length=4)
    services: list[SiteService] = Field(max_length=40)


def site_of(db):
    row = db.get(Setting, "site")
    return {**DEFAULT_SITE, **json.loads(row.value)} if row else DEFAULT_SITE


@app.get("/api/site")  # public: the homepage is shown before login
def public_site(db=Depends(get_db)):
    site = site_of(db)
    return dict(site, services=[x for x in site["services"] if x["show"]])


@app.get("/api/admin/site")
def admin_site(u=Depends(need("admin")), db=Depends(get_db)):
    site = site_of(db)
    services, have = list(site["services"]), {x["mr"] for x in site["services"]}
    for sv in db.query(Service).filter(Service.is_active == True).order_by(Service.id):  # noqa: E712  offer barbers' own services too
        en = sv.name_en or TO_EN.get(sv.name)
        if en and sv.name not in have:
            have.add(sv.name)
            services.append(dict(mr=sv.name, en=en, show=False))
    return dict(site, services=services)


@app.put("/api/admin/site")
def save_site(b: SiteIn, u=Depends(need("admin")), db=Depends(get_db)):
    row = db.get(Setting, "site") or Setting(key="site")
    row.value = json.dumps(b.model_dump(), ensure_ascii=False)
    db.add(row)
    db.commit()
    return {"ok": True}


# ---------- push subscription, live stream, health ----------
class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushIn(BaseModel):
    endpoint: str = Field(max_length=600)
    keys: PushKeys


class PushOff(BaseModel):
    endpoint: str = Field(max_length=600)


@app.get("/api/push/key")
def push_key(u=Depends(current_user), db=Depends(get_db)):
    return {"key": vapid_keys(db)["public"]}


@app.post("/api/push/subscribe")
def push_subscribe(b: PushIn, u=Depends(current_user), db=Depends(get_db)):
    url = urlparse(b.endpoint)  # the server will call this address, so only real push services are accepted
    host = url.hostname or ""
    if url.scheme != "https" or not any(host.endswith(h) if h.startswith(".") else host == h for h in PUSH_HOSTS):
        raise HTTPException(400, L("हा ब्राउझर सूचनांसाठी चालत नाही", "This browser is not supported for notifications"))
    sub = db.query(PushSub).filter_by(endpoint=b.endpoint).first() or PushSub(endpoint=b.endpoint)
    sub.user_id, sub.p256dh, sub.auth, sub.lang, sub.token_version = u.id, b.keys.p256dh, b.keys.auth, LANG.get(), u.token_version or 0
    db.add(sub)
    db.commit()
    return {"ok": True}


@app.post("/api/push/unsubscribe")
def push_unsubscribe(b: PushOff, u=Depends(current_user), db=Depends(get_db)):
    db.query(PushSub).filter_by(endpoint=b.endpoint, user_id=u.id).delete()
    db.commit()
    return {"ok": True}


@app.get("/api/events")  # server-sent events: a tiny "something changed" signal, no data in it
async def events(request: Request):
    def check():
        with SessionLocal() as db:
            current_user(request, db)

    await asyncio.to_thread(check)  # never touch the database on the event loop: it would pause every request

    async def stream():
        seen, started, beat = REV, time.monotonic(), time.monotonic()
        yield "retry: 3000\n\n"
        while time.monotonic() - started < 55:  # the browser reconnects, which also re-checks the login
            await asyncio.sleep(1)
            if REV != seen:
                seen = REV
                yield "data: changed\n\n"
            elif time.monotonic() - beat > 15:
                beat = time.monotonic()
                yield ": ping\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


# ---------- barber services (prices are set by each barber) ----------
def sv_out(s):
    en = s.name_en or TO_EN.get(s.name, "")
    return dict(id=s.id, name=L(s.name, en or s.name), name_mr=s.name, name_en=en, price=s.price, duration_min=s.duration_min, is_active=s.is_active)


@app.get("/api/barber/services")
def my_services(u=Depends(need("barber")), db=Depends(get_db)):
    ensure_services(db, u)
    return [sv_out(s) for s in db.query(Service).filter_by(barber_id=u.id).order_by(Service.id)]


@app.post("/api/barber/services")
def add_service(b: ServiceIn, u=Depends(need("barber")), db=Depends(get_db)):
    s = Service(barber_id=u.id, name=b.name, name_en=b.name_en, price=b.price, duration_min=b.duration_min, is_active=True)
    db.add(s)
    db.commit()
    return sv_out(s)


def own_service(db, u, sid):
    s = db.query(Service).filter_by(id=sid, barber_id=u.id).first()
    if not s:
        raise HTTPException(404, L("सेवा सापडली नाही", "Service not found"))
    return s


@app.patch("/api/barber/services/{sid}")
def edit_service(sid: int, b: ServiceEdit, u=Depends(need("barber")), db=Depends(get_db)):
    s = own_service(db, u, sid)
    for k in ("name", "name_en", "price", "duration_min", "is_active"):
        if getattr(b, k) is not None:
            setattr(s, k, getattr(b, k))
    if s.is_active and s.price < 1:
        raise HTTPException(400, L("सेवा चालू करण्यापूर्वी किंमत ठरवा", "Set a price before switching the service on"))
    db.commit()
    return sv_out(s)


@app.delete("/api/barber/services/{sid}")
def del_service(sid: int, u=Depends(need("barber")), db=Depends(get_db)):
    db.delete(own_service(db, u, sid))
    db.commit()
    return {"ok": True}


# ---------- slots (a booking blocks as many consecutive slots as its services need) ----------
def slot_times(bar=None, day=None):
    """Slot start times for one barber on one date. Today's grid follows the real opening: opening early adds earlier slots."""
    o, c = hours(bar)
    start, end = hhmm(o), hhmm(c)
    if bar and day and bar.opened_on == day.isoformat() and bar.opened_at:
        while start - SLOT_MIN >= hhmm(bar.opened_at):
            start -= SLOT_MIN
    return [f"{m // 60:02d}:{m % 60:02d}" for m in range(start, end, SLOT_MIN)]


def span(ts, start, minutes):
    n = max(1, math.ceil((minutes or 1) / SLOT_MIN))
    if start not in ts:
        return None
    s = ts[ts.index(start):][:n]
    return s if len(s) == n else None


def minute_now():
    n = now()
    return n.hour * 60 + n.minute


def committed_minutes(db, bar):  # work already promised for the rest of today
    today = now().date().isoformat()
    rows = db.query(Appointment).filter_by(barber_id=bar.id, status="booked").all()
    later = sum(a.duration_min or 0 for a in rows if a.kind == "queue" or a.slot_date == today)
    return current_remaining(db, bar.id) + lunch_left(bar) + later


def day_full(db, bar):
    """The service running now is (with anything already booked) the last that fits before closing."""
    if not bar.shop_open or not db.query(Appointment.id).filter_by(barber_id=bar.id, status="in_progress").first():
        return False
    shortest = db.query(func.min(Service.duration_min)).filter(Service.barber_id == bar.id, Service.is_active == True, Service.price > 0).scalar() or SLOT_MIN  # noqa: E712
    return minute_now() + committed_minutes(db, bar) + shortest > hhmm(hours(bar)[1])


def a_minutes(db, bar, service_ids):
    return int(db.query(func.coalesce(func.sum(Service.duration_min), 0)).filter(Service.barber_id == bar.id, Service.id.in_(set(service_ids))).scalar() or 0)


def today_blocked(db, bar):  # why nothing more can be booked for today (None = bookable)
    today = now().date().isoformat()
    if not bar.shop_open:
        if is_off(bar, now().date()):
            return L("आज सुट्टी आहे", "Today is a holiday")
        if bar.closed_on == today or minute_now() >= hhmm(hours(bar)[1]):
            return L("आज दुकान बंद आहे", "The shop is closed today")
        return None  # not opened yet: later times today can still be reserved
    if not bar.is_available:
        return L("हे न्हावी सध्या उपलब्ध नाहीत", "This barber is not available right now")
    if day_full(db, bar):
        return L("आजची शेवटची सेवा सुरू आहे, आज आणखी बुकिंग होणार नाही", "The last service of the day is in progress; no more bookings today")
    return None


def check_when(db, d, t, minutes, bar):
    today = now().date()
    try:
        dd = date.fromisoformat(d or "")
    except ValueError:
        raise HTTPException(400, L("तारीख चुकीची आहे", "Invalid date"))
    s = span(slot_times(bar, dd), t or "", minutes)
    if not today <= dd <= today + timedelta(days=6) or not s or (dd == today and t <= now().strftime("%H:%M")):
        raise HTTPException(400, L("ही वेळ निवडता येणार नाही", "This time cannot be selected"))
    if dd == today and not bar.shop_open and today_blocked(db, bar):
        raise HTTPException(400, L("आज दुकान बंद आहे, दुसरा दिवस निवडा", "The shop is closed today, pick another day"))
    if is_off(bar, dd):
        raise HTTPException(400, L("या दिवशी सुट्टी आहे, दुसरा दिवस निवडा", "The shop is closed that day, pick another"))
    if any(in_lunch(bar, x) for x in s):
        raise HTTPException(400, L("ही वेळ न्हाव्यांच्या जेवणाच्या वेळेत येते, दुसरी वेळ निवडा", "This time falls in the barber's lunch break, pick another"))
    return dd.isoformat(), s


@app.get("/api/slots")
def slots(barber_id: Optional[int] = None, date_: Optional[str] = Query(None, alias="date"), duration: int = SLOT_MIN,
          exclude: Optional[int] = None, u=Depends(current_user), db=Depends(get_db)):
    if u.role == "barber":
        barber_id = u.id
    elif u.role != "customer" or not barber_id or not db.get(Link, (barber_id, u.id)):
        raise HTTPException(403, L("परवानगी नाही", "Not allowed"))
    today = now().date()
    dates = [(today + timedelta(days=i)).isoformat() for i in range(7)]
    d = date_ or dates[0]
    if d not in dates:
        raise HTTPException(400, L("तारीख चुकीची आहे", "Invalid date"))
    bar = db.get(User, barber_id)
    held = {h.slot_time for h in db.query(SlotHold).filter_by(barber_id=barber_id, slot_date=d) if h.appointment_id != exclude}
    cur, ts, n, out = now().strftime("%H:%M"), slot_times(bar, date.fromisoformat(d)), max(1, math.ceil(duration / SLOT_MIN)), []
    run = db.query(Appointment).filter_by(barber_id=barber_id, status="in_progress").first() if d == dates[0] else None
    busy_until = (now() + timedelta(minutes=current_remaining(db, barber_id))).strftime("%H:%M") if run else "00:00"  # a long-running service blocks slots until it ends
    note = None
    queued = today_queue_plan(db, bar)[0] if d == dates[0] and u.role == "customer" else {}
    queued.pop(exclude, None)  # a customer's own queue place must not block their new time
    if d == dates[0]:  # the barber may still move bookings within today; customers follow the shop's state
        note = today_blocked(db, bar) if u.role == "customer" or not bar.shop_open else None
    if is_off(bar, date.fromisoformat(d)):
        note = L("या दिवशी सुट्टी आहे", "The shop is closed on this day")
    before = [hhmm(a.slot_time) for a in db.query(Appointment).filter(Appointment.barber_id == barber_id, Appointment.status == "booked", Appointment.kind == "slot",
                                                                      Appointment.slot_date == d, Appointment.id != (exclude or 0))]
    if d == dates[0]:  # today the queue and the customer in the chair come first too
        before += [start for i, (start, _) in today_queue_plan(db, bar)[0].items() if i != exclude]
        before += [0] if running_now(db, barber_id) else []
    for i, t in enumerate(ts):
        if d == dates[0] and t <= cur:
            continue  # past times are not listed
        s = ts[i:i + n]
        free = not note and len(s) == n and not any(x in held for x in s) and not any(in_lunch(bar, x) for x in s) and t >= busy_until and not meets_queue(queued, hhmm(t), n * SLOT_MIN)
        out.append(dict(time=t, free=free, lunch=in_lunch(bar, t), ahead=sum(1 for x in before if x < hhmm(t))))
    return dict(dates=dates, date=d, slots=out, note=note, lunch=[bar.lunch_start, bar.lunch_end] if bar and bar.lunch_start and bar.lunch_end else None)


def hold(db, a, d, s):
    for x in s:
        db.add(SlotHold(appointment_id=a.id, barber_id=a.barber_id, slot_date=d, slot_time=x))
    a.slot_date, a.slot_time = d, s[0]


# ---------- shop open / close ----------
def mark_missed(db, bar, appts):
    for a in appts:
        if not a.priority:
            a.priority, a.missed_on = True, now().date().isoformat()
            notify(db, a.customer_id, lambda: (L("तुम्हाला पहिले प्राधान्य", "You have first priority"),
            L(f"{bar.name} यांचे दुकान तुमच्या भेटीच्या वेळी उघडे नव्हते. भेट रद्द झालेली नाही: दुकान पुन्हा उघडताच तुम्हाला सर्वप्रथम वेळ मिळेल.",
              f"{bar.name}'s shop was not open at your time. Your booking is not cancelled: you get the first time when the shop reopens.")), "reschedule")


def expire_overdue(db, bar, at):
    """Expire time bookings not accepted EXPIRE_AFTER minutes after they could first have been served.
    Only while the shop is open (a closed shop gives priority instead). The clock does not run while the
    barber is serving someone else or is at lunch."""
    if not bar.shop_open or db.query(Appointment.id).filter_by(barber_id=bar.id, status="in_progress").first():
        return
    freed = db.query(func.max(Appointment.completed_at)).filter(Appointment.barber_id == bar.id, Appointment.started_at.isnot(None)).scalar()
    for a in db.query(Appointment).filter_by(barber_id=bar.id, status="booked", kind="slot", slot_date=at.date().isoformat()).all():
        since = max(x for x in (slot_dt(a), bar.last_open, freed, a.walkin_at) if x)
        if bar.lunch_start and bar.lunch_end:
            ls, le = (datetime.combine(at.date(), dtime.fromisoformat(t)) for t in (bar.lunch_start, bar.lunch_end))
            if ls <= since < le:
                since = le
        if at < since + timedelta(minutes=EXPIRE_AFTER):
            continue
        a.status, a.completed_at, a.priority = "expired", since + timedelta(minutes=EXPIRE_AFTER), False
        a.cancel_reason = f"ठरलेल्या वेळेनंतर {EXPIRE_AFTER} मिनिटांत सेवा सुरू झाली नाही"
        release(db, a)
        notify(db, a.customer_id, lambda: (L("तुमची भेट कालबाह्य झाली", "Your booking expired"),
            L(f"{bar.name} यांच्याकडील {fmt_slot(a.slot_date, a.slot_time)} ची भेट {EXPIRE_AFTER} मिनिटांत सुरू न झाल्याने कालबाह्य झाली. तुम्ही नवीन भेट बुक करू शकता.",
              f"Your {fmt_slot(a.slot_date, a.slot_time)} booking with {bar.name} expired because it did not start within {EXPIRE_AFTER} minutes. You can book again.")), "cancel")
        c = db.get(User, a.customer_id)
        notify(db, bar.id, lambda: (L("भेट कालबाह्य झाली", "A booking expired"),
            L(f"{c.name if c else 'ग्राहक'} यांची {fmt_slot(a.slot_date, a.slot_time)} ची भेट कालबाह्य झाली, वेळ मोकळी झाली.",
              f"{c.name if c else 'A customer'}'s {fmt_slot(a.slot_date, a.slot_time)} booking expired; the time is free again.")), "cancel")
    db.flush()


def running_now(db, bar_id):
    return memo(db, ("run", bar_id), lambda: db.query(Appointment).filter_by(barber_id=bar_id, status="in_progress").first())


def next_in_line(db, bar):  # booked customers waiting for the chair right now: time bookings that are due (or nearly) first, then queue no. 1
    rows = db.query(Appointment).filter_by(barber_id=bar.id, status="booked").all()
    today, soon = now().date().isoformat(), minute_now() + site_of(db).get("remind_minutes", 5)
    due = sorted((a for a in rows if a.kind == "slot" and a.slot_date == today and hhmm(a.slot_time) <= soon), key=lambda a: a.slot_time)
    return due + sorted((a for a in rows if a.kind == "queue"), key=queue_key)[:1]


def overrunning(a):
    return bool(a and elapsed_sec(a) >= (a.duration_min or SLOT_MIN) * 60)


NUDGE_AFTER = 10  # minutes past the estimate


def nudge_barber(db, bar):
    run = running_now(db, bar.id)
    if not bar.shop_open or not run or run.nudged or elapsed_sec(run) < ((run.duration_min or SLOT_MIN) + NUDGE_AFTER) * 60:
        return
    run.nudged = True
    c = db.get(User, run.customer_id)
    notify(db, bar.id, lambda: (L("सेवा पूर्ण झाली का?", "Is the service finished?"),
        L(f"{c.name} यांची सेवा अंदाजापेक्षा जास्त वेळ सुरू आहे. पूर्ण झाली असल्यास 'पूर्ण' दाबा, म्हणजे पुढच्या ग्राहकाला कळेल.",
          f"{c.name}'s service is running past its estimate. If it is finished, tap Done so the next customer is told.")), "reminder")


def ask_to_wait(db, bar):  # the service in the chair is taking longer than planned
    run = running_now(db, bar.id)
    if not bar.shop_open or not overrunning(run):
        return
    for a in next_in_line(db, bar):
        if a.waiting_on == run.id:
            continue
        a.waiting_on = run.id
        notify(db, a.customer_id, lambda: (L("थोडा जास्त वेळ लागत आहे", "It is taking a little longer"),
            L(f"{bar.name} यांच्याकडील सध्याच्या सेवेला थोडा जास्त वेळ लागत आहे. कृपया थांबा, खुर्ची मोकळी होताच आम्ही लगेच कळवू. तुमच्या संयमाबद्दल धन्यवाद आणि गैरसोयीबद्दल क्षमस्व.",
              f"The current service with {bar.name} is taking some more time. You can wait; we will inform you as soon as the slot is free. Thank you for your patience and sorry for the inconvenience.")), "delay")


def chair_free(db, bar, run_id):  # tell whoever was asked to wait that they can come now
    if not bar.shop_open:
        return
    db.flush()
    for i, a in enumerate(next_in_line(db, bar)):
        if a.waiting_on != run_id:
            continue
        a.waiting_on, a.reminded = None, "queue" if a.kind == "queue" else f"{a.slot_date} {a.slot_time}"
        notify(db, a.customer_id, lambda: (L("खुर्ची मोकळी झाली", "The slot is free now"),
            L(f"{bar.name} आता मोकळे आहेत. " + ("कृपया लगेच या." if not i else "तुमच्या आधी आरक्षित वेळेचा ग्राहक आहे, त्यानंतर तुमचा नंबर आहे."),
              f"{bar.name} is free now. " + ("Please come right away." if not i else "A customer with a reserved time is ahead of you; you are after them."))), "reminder")


def expire_stale(db, bar):
    """A missed queue customer keeps first place for the next day the shop opens. If that day also passes, or
    the shop stays shut for a week, the entry ends so it cannot wait for ever."""
    today = now().date()
    for a in db.query(Appointment).filter_by(barber_id=bar.id, status="booked", kind="queue").all():
        if not a.priority:
            continue
        if not a.missed_on:  # entries from before this rule
            a.missed_on = today.isoformat()
        elif (bar.opened_on and a.missed_on < bar.opened_on < today.isoformat()) or a.missed_on <= (today - timedelta(days=7)).isoformat():
            a.status, a.completed_at, a.cancel_reason = "expired", now(), "रांगेची मुदत संपली"
            notify(db, a.customer_id, lambda: (L("तुमची भेट कालबाह्य झाली", "Your booking expired"),
                L(f"{bar.name} यांच्या रांगेतील तुमची जुनी नोंद संपली आहे. कृपया नवीन बुकिंग करा.",
                  f"Your old place in {bar.name}'s queue has ended. Please book again.")), "cancel")
    db.flush()


def remind(db, bar, n):
    """Tell customers shortly before their turn: time bookings by their expected time, queue customers by their expected start."""
    if not bar.shop_open:
        return
    if overrunning(running_now(db, bar.id)):
        return  # nobody can be told "your turn is near" until the chair is free
    lead = site_of(db).get("remind_minutes", 5)
    free_at = n + timedelta(minutes=current_remaining(db, bar.id))
    plan = today_queue_plan(db, bar)[0]
    for a in db.query(Appointment).filter_by(barber_id=bar.id, status="booked").all():
        if a.kind == "slot":
            if a.slot_date != n.date().isoformat():
                continue
            key, expected = f"{a.slot_date} {a.slot_time}", max(slot_dt(a), free_at)
            left = math.ceil((expected - n).total_seconds() / 60)
            if a.walkin_at:
                continue
        else:
            if a.id not in plan:
                continue
            key, left = "queue", plan[a.id][0] - minute_now()
        if a.reminded == key or left > lead:
            continue
        a.reminded, left = key, max(0, left)
        notify(db, a.customer_id, lambda: (L("तुमचा नंबर येत आहे", "Your turn is coming up"),
                L(f"{bar.name} यांच्याकडे तुमची सेवा " + (f"सुमारे {left} मिनिटांत सुरू होईल. कृपया सलूनवर या." if left else "आता सुरू होऊ शकते. कृपया सलूनवर या."),
                  f"Your service with {bar.name} " + (f"should start in about {left} min. Please come to the salon." if left else "can start now. Please come to the salon."))), "reminder")
    db.flush()


def close_shop(db, bar, at, auto):
    """Close at time `at`: the accepted service is completed, waiting customers keep first place for next time."""
    expire_overdue(db, bar, at)  # before completing the running service: the clock was paused while it ran
    for a in db.query(Appointment).filter_by(barber_id=bar.id, status="in_progress").all():
        a.status, a.completed_at, a.pay_pending = "completed", at, True
        a.taken_min = max(1, round((at - a.started_at).total_seconds() / 60)) if a.started_at else None
        release(db, a)
        notify(db, a.customer_id, lambda: (L("सेवा पूर्ण झाली", "Service completed"),
            L(f"दुकान बंद होताना {bar.name} यांच्याकडील तुमची सेवा पूर्ण नोंदवली. एकूण ₹{a.total or 0}.",
              f"Your service with {bar.name} was marked complete at closing. Total ₹{a.total or 0}.")), "done")
        notify(db, bar.id, lambda: (L("पेमेंट नोंदवा", "Record the payment"),
            L(f"दुकान बंद झाल्याने सेवा आपोआप पूर्ण झाली (₹{a.total or 0}). 'आज' पानावर पेमेंट नोंदवा.",
              f"A service was completed automatically at closing (₹{a.total or 0}). Record the payment on the Today page.")), "payment")
    day = at.date().isoformat()
    rows = db.query(Appointment).filter_by(barber_id=bar.id, status="booked").all()
    mark_missed(db, bar, [a for a in rows if a.kind == "queue" or a.slot_date < day or (auto and a.slot_date == day)])
    if not auto:
        for a in rows:
            if a.kind == "slot" and a.slot_date == day and not a.priority:
                notify(db, a.customer_id, lambda: (L("दुकान सध्या बंद आहे", "The shop is closed for now"),
            L(f"{bar.name} यांनी दुकान बंद केले आहे. तुमची भेट रद्द नाही: वेळेपर्यंत दुकान न उघडल्यास पुढच्या वेळी तुम्हाला पहिले प्राधान्य मिळेल.",
              f"{bar.name} has closed the shop. Your booking is not cancelled: if the shop is not open by your time, you get first priority next time.")), "delay")
    bar.shop_open, bar.is_available, bar.closed_on = False, False, day


_sweep_lock, _swept = threading.Lock(), 0.0


def sweep(force=False):
    """Close shops whose closing time has passed and give priority to bookings that the day ran out on."""
    global _swept
    if not force and time.monotonic() - _swept < 5:
        return
    if not _sweep_lock.acquire(blocking=force):
        return  # someone else is already doing it; this request need not wait
    try:
        _swept = time.monotonic()
        with SessionLocal() as db:
            n = now()
            for bar in db.query(User).filter(User.role == "barber").all():
                if bar.shop_open:
                    end = close_dt(bar, date.fromisoformat(bar.opened_on) if bar.opened_on else n.date())
                    if n >= end:
                        close_shop(db, bar, end, True)
                        db.flush()
                    else:
                        expire_overdue(db, bar, n)
                        ask_to_wait(db, bar)
                        nudge_barber(db, bar)
                        remind(db, bar, n)
                expire_stale(db, bar)
                late = []
                for a in db.query(Appointment).filter(Appointment.barber_id == bar.id, Appointment.status == "booked", Appointment.kind == "slot",
                                                      Appointment.priority.isnot(True), Appointment.slot_date <= n.date().isoformat()):
                    if a.slot_date < n.date().isoformat() or n >= close_dt(bar, n.date()):
                        late.append(a)
                if not bar.shop_open:
                    mark_missed(db, bar, late)
            db.commit()
    finally:
        _sweep_lock.release()


def place(db, bar, a, day, from_min):
    """Give `a` the first free time at or after (day, from_min); returns False if nothing is free for two weeks."""
    for k in range(15):
        d = day + timedelta(days=k)
        if is_off(bar, d):
            continue
        ds = d.isoformat()
        held = {h.slot_time for h in db.query(SlotHold).filter_by(barber_id=bar.id, slot_date=ds)}
        ts = slot_times(bar, d)
        for t in ts:
            if k == 0 and hhmm(t) < from_min:
                continue
            s = span(ts, t, a.duration_min)
            if s and not any(x in held or in_lunch(bar, x) for x in s):
                hold(db, a, ds, s)
                db.flush()
                return True
    return False


def reschedule_on_open(db, bar):
    """The shop has just opened: missed customers get the earliest times, later bookings shift only if they must."""
    n, today = now(), now().date()
    ts_today = today.isoformat()
    rows = db.query(Appointment).filter_by(barber_id=bar.id, status="booked").all()
    slot_rows = sorted((a for a in rows if a.kind == "slot"), key=lambda a: (a.slot_date, a.slot_time, a.id))
    missed = [a for a in slot_rows if a.priority or a.slot_date < ts_today or (a.slot_date == ts_today and slot_dt(a) < n - timedelta(minutes=LATE_GRACE))]
    if not missed:
        return 0
    others = [a for a in slot_rows if a not in missed and a.slot_date == ts_today]
    old = {a.id: (a.slot_date, a.slot_time) for a in missed + others}
    for a in missed + others:
        release(db, a)
    db.flush()
    cursor = minute_now() - LATE_GRACE + current_remaining(db, bar.id) + sum(a.duration_min or 0 for a in rows if a.kind == "queue" and a.priority)
    cursor = max(cursor, minute_now() - LATE_GRACE)
    for a in missed:
        a.priority, a.delay_notified = True, 0
        if place(db, bar, a, today, cursor) and a.slot_date == ts_today:
            cursor = hhmm(a.slot_time) + math.ceil((a.duration_min or SLOT_MIN) / SLOT_MIN) * SLOT_MIN
    for a in others:
        place(db, bar, a, today, hhmm(old[a.id][1]))
        if a.slot_date != ts_today:
            a.priority = True
    moved = 0
    for a in missed + others:
        if (a.slot_date, a.slot_time) != old[a.id]:
            moved += 1
            mine = a in missed
            notify(db, a.customer_id, lambda: (L("तुमची नवीन वेळ", "Your new time"),
                L(f"{'दुकान बंद असल्याने तुम्हाला पहिले प्राधान्य दिले आहे' if mine else 'आधी न मिळालेल्या ग्राहकांना प्राधान्य दिल्याने'}. {bar.name} यांच्याकडे तुमची नवीन वेळ: {fmt_slot(a.slot_date, a.slot_time)} (आधी {fmt_slot(*old[a.id])}). जमत नसल्यास भेट रद्द करा.",
                  f"{'You were given first priority because the shop was closed' if mine else 'Customers who were missed earlier were given priority'}. Your new time with {bar.name}: {fmt_slot(a.slot_date, a.slot_time)} (was {fmt_slot(*old[a.id])}). Cancel if it does not suit you.")), "reschedule")
    return moved


@app.post("/api/barber/shop/open")
def shop_open_(u=Depends(need("barber")), db=Depends(get_db)):
    n = now()
    if u.shop_open:
        return dict(person(u), moved=0)
    if n >= close_dt(u, n.date()):
        raise HTTPException(400, L("आजची दुकान बंद होण्याची वेळ झाली आहे. आधी बंद होण्याची वेळ बदला", "It is past today's closing time. Change the closing time first"))
    expire_stale(db, u)  # before today replaces the record of the last day the shop was open
    if u.opened_on != n.date().isoformat():
        u.opened_on, u.opened_at = n.date().isoformat(), n.strftime("%H:%M")
    u.shop_open, u.is_available, u.closed_on, u.last_open = True, True, None, n
    db.flush()
    moved = reschedule_on_open(db, u)
    db.commit()
    return dict(person(u), moved=moved)


@app.post("/api/barber/shop/close")  # also used for "closed today" when the shop was never opened
def shop_close_(u=Depends(need("barber")), db=Depends(get_db)):
    close_shop(db, u, now(), False)
    db.commit()
    return person(u)


@app.put("/api/barber/shop/hours")
def shop_hours(b: HoursIn, u=Depends(need("barber")), db=Depends(get_db)):
    _hm(b.open), _hm(b.close)
    if not all(re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", x) for x in (b.open, b.close)):
        raise HTTPException(400, L("वेळ HH:MM स्वरूपात असावी", "Time must be in HH:MM format"))
    if hhmm(b.close) - hhmm(b.open) < SLOT_MIN:
        raise HTTPException(400, L("बंद होण्याची वेळ उघडण्याच्या वेळेनंतरची असावी", "Closing time must be after opening time"))
    if u.shop_open and hhmm(b.close) <= minute_now():
        raise HTTPException(400, L("दुकान आत्ताच बंद करायचे असल्यास 'दुकान बंद करा' दाबा", "To close the shop now, tap 'Close shop'"))
    before = unfit(db, u)
    u.open_time, u.close_time = b.open, b.close
    outside = tell_unfit(db, u, before)
    db.commit()
    sweep(True)
    db.refresh(u)
    return dict(person(u), conflicts=outside)


def day_off_cancelled(db, bar, a):
    notify(db, a.customer_id, lambda: (L("सुट्टी रद्द झाली", "The day off is cancelled"),
        L(f"{bar.name} यांचे दुकान " + (f"{fmt_slot(a.slot_date, a.slot_time)} रोजी" if a.kind == "slot" else "आज") + " सुरू राहणार आहे. तुमची भेट कायम आहे.",
          f"{bar.name}'s shop will be open " + (f"at your time, {fmt_slot(a.slot_date, a.slot_time)}" if a.kind == "slot" else "today") + ". Your booking stands.")), "reschedule")


@app.post("/api/barber/shop/remove-dayoff")  # today was marked a day off (button, date or weekly off) and the barber will work after all
def remove_day_off(u=Depends(need("barber")), db=Depends(get_db)):
    today = now().date()
    ds = today.isoformat()
    if u.shop_open or not (is_off(u, today) or u.closed_on == ds):
        raise HTTPException(400, L("आज सुट्टी नोंदवलेली नाही", "Today is not marked as a day off"))
    u.closed_on = None
    u.holidays = ",".join(x for x in holidays_of(u) if x != ds)
    if today.weekday() in weekly_of(u):
        u.works_on = ds
    for a in db.query(Appointment).filter_by(barber_id=u.id, status="booked").all():
        if a.kind == "queue" or a.slot_date == ds:
            day_off_cancelled(db, u, a)
    db.commit()
    return person(u)


@app.put("/api/barber/shop/offdays")
def shop_offdays(b: OffIn, u=Depends(need("barber")), db=Depends(get_db)):
    today = now().date()
    try:
        dates = sorted({date.fromisoformat(x) for x in b.dates})
    except ValueError:
        raise HTTPException(400, L("तारीख चुकीची आहे", "Invalid date"))
    if any(x not in range(7) for x in b.weekly) or any(d > today + timedelta(days=365) for d in dates):
        raise HTTPException(400, L("तारीख चुकीची आहे", "Invalid date"))
    booked = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.status == "booked", Appointment.kind == "slot",
                                          Appointment.slot_date >= today.isoformat()).all()
    before = {a.id for a in booked if is_off(u, date.fromisoformat(a.slot_date))}
    if today.weekday() in b.weekly and today.weekday() not in weekly_of(u):
        u.works_on = None
    u.weekly_off = ",".join(str(x) for x in sorted(set(b.weekly)))
    u.holidays = ",".join(d.isoformat() for d in dates if d >= today)
    hit = [a for a in booked if is_off(u, date.fromisoformat(a.slot_date)) and a.id not in before]
    for a in booked:
        if a.id in before and not is_off(u, date.fromisoformat(a.slot_date)):
            day_off_cancelled(db, u, a)
    for a in hit:  # the booking stays: it gets first priority at the next opening, or the customer cancels and picks another day
        notify(db, a.customer_id, lambda: (L("त्या दिवशी सुट्टी आहे", "The shop will be closed that day"),
                L(f"{u.name} यांचे दुकान तुमच्या भेटीच्या दिवशी ({fmt_slot(a.slot_date, a.slot_time)}) बंद असेल. भेट रद्द करून दुसरा दिवस निवडा; नाहीतर पुढच्या वेळी दुकान उघडताच तुम्हाला पहिले प्राधान्य मिळेल.",
                  f"{u.name}'s shop will be closed on the day of your visit ({fmt_slot(a.slot_date, a.slot_time)}). Cancel and pick another day, or you get first priority when the shop next opens.")), "delay")
    db.commit()
    return dict(person(u), affected=len(hit))


def pushed_back(db, bar, planned):
    db.info.pop("memo", None)
    after = today_queue_plan(db, bar)[0]
    for x in booked_rows(db, bar.id):
        late = after[x.id][0] - planned[x.id][0] if x.id in planned and x.id in after else 0
        if late >= 5:
            notify(db, x.customer_id, lambda: (L("तुमचा नंबर थोडा उशिरा येईल", "Your turn will be a little later"),
                L(f"{bar.name} यांच्याकडे एका आलेल्या ग्राहकाला आधीची वेळ दिली आहे. तुमचा नंबर सुमारे {late} मिनिटे उशिरा येईल. गैरसोयीबद्दल क्षमस्व.",
                  f"{bar.name} gave a walk-in customer a time ahead of you. Your turn may be about {late} min later. Sorry for the inconvenience.")), "delay")


@app.post("/api/barber/walkin")  # a customer standing in the shop, with or without a phone or an account
def walk_in(b: WalkIn, u=Depends(need("barber")), db=Depends(get_db)):
    if not u.shop_open:
        raise HTTPException(400, L("आधी दुकान उघडा", "Open the shop first"))
    planned = today_queue_plan(db, u)[0] if b.time else {}  # when each queue customer expected their turn
    mobile = re.sub(r"\s", "", b.mobile or "")
    if mobile and not re.fullmatch(r"[6-9]\d{9}", mobile):
        raise HTTPException(400, L("१० अंकी वैध भारतीय मोबाईल नंबर टाका", "Enter a valid 10-digit Indian mobile number"))
    ids = set(b.service_ids)
    sv = db.query(Service).filter(Service.barber_id == u.id, Service.is_active == True, Service.price > 0, Service.id.in_(ids)).all()  # noqa: E712
    if len(sv) != len(ids):
        raise HTTPException(400, L("निवडलेली सेवा उपलब्ध नाही, कृपया पुन्हा निवडा", "A selected service is not available, please choose again"))
    if b.customer_id:
        c = my_customer(db, u, b.customer_id)
    else:
        c = db.query(User).filter_by(mobile=mobile, role="customer").first() if mobile else None
        if not c:
            name = (b.name or "").strip()
            if len(name) < 2:
                raise HTTPException(400, L("नाव २ ते ८० अक्षरांचे असावे", "Name must be 2 to 80 characters"))
            c = User(role="customer", name=name, username="w" + secrets.token_hex(10), mobile=mobile or None, created_by=u.id)
            db.add(c)
            db.flush()
    if not c.is_active:
        raise HTTPException(400, L("हा ग्राहक निष्क्रिय आहे", "This customer is deactivated"))
    if db.query(Appointment).filter(Appointment.customer_id == c.id, Appointment.status.in_(ACTIVE)).first():
        raise HTTPException(400, L("या ग्राहकाची एक भेट आधीच आहे", "This customer already has a booking"))
    link(db, u.id, c.id)
    items = [dict(id=s.id, name=s.name, name_en=s.name_en, price=s.price, duration=s.duration_min) for s in sv]
    a = Appointment(customer_id=c.id, barber_id=u.id, kind="queue", items=json.dumps(items, ensure_ascii=False),
                    total=sum(s.price for s in sv), duration_min=sum(s.duration_min for s in sv))
    db.add(a)
    if b.time:
        today = now().date()
        times = span(slot_times(u, today), b.time, a.duration_min)
        if not times or hhmm(b.time) + SLOT_MIN <= minute_now() or any(in_lunch(u, x) for x in times):
            raise HTTPException(400, L("ही वेळ निवडता येणार नाही", "This time cannot be selected"))
        a.kind, a.walkin_at = "slot", now()
        try:
            db.flush()
            hold(db, a, today.isoformat(), times)
            db.flush()
            pushed_back(db, u, planned)
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(409, L("एवढ्या सेवेसाठी ही वेळ मोकळी नाही. दुसरी वेळ निवडा किंवा रांगेत जोडा", "This time is not free for that long. Pick another or add to the queue"))
    db.commit()
    return {"id": a.id, "name": c.name}


@app.get("/api/barber/join-qr")
def join_qr(request: Request, u=Depends(need("barber")), db=Depends(get_db)):
    import segno
    if not u.join_code:
        u.join_code = "".join(secrets.choice(ALPHABET) for _ in range(10))
        db.commit()
    base = os.getenv("PUBLIC_URL") or os.getenv("RENDER_EXTERNAL_URL")
    if not base:
        base = f"{request.headers.get('x-forwarded-proto', request.url.scheme)}://{request.headers.get('host')}"
    url = f"{base.rstrip('/')}/join/{u.join_code}"
    buf = BytesIO()
    segno.make(url, error="m").save(buf, kind="png", scale=12, border=4)
    return dict(url=url, image="data:image/png;base64," + base64.b64encode(buf.getvalue()).decode())


# ---------- appointments ----------
@app.get("/api/barbers")
def barbers(u=Depends(need("customer")), db=Depends(get_db)):
    out = []
    mine_ids = db.query(Link.barber_id).filter(Link.customer_id == u.id)
    for b in db.query(User).filter(User.role == "barber", User.id.in_(mine_ids), User.is_active == True, User.password_hash.isnot(None)).order_by(User.name):  # noqa: E712
        q = db.query(Appointment).filter_by(barber_id=b.id, kind="queue", status="booked").all()
        shortest = db.query(func.min(Service.duration_min)).filter(Service.barber_id == b.id, Service.is_active == True, Service.price > 0).scalar()  # noqa: E712
        start = today_queue_plan(db, b, shortest)[1]
        wait = max(0, start - minute_now())
        n = db.query(Service).filter(Service.barber_id == b.id, Service.is_active == True, Service.price > 0).count()  # noqa: E712
        blocked = today_blocked(db, b)
        out.append(dict(**shop_info(b), **ahead_if_joining(db, b, start), id=b.id, name=b.name, is_available=bool(b.shop_open and not blocked), full=day_full(db, b), today_note=blocked, queue=len(q), wait=wait, services=n, lunch_start=b.lunch_start, lunch_end=b.lunch_end, on_lunch=lunch_left(b) > 0))
    return out


@app.get("/api/barbers/{bid}/services")
def barber_services(bid: int, u=Depends(need("customer")), db=Depends(get_db)):
    return [sv_out(s) for s in db.query(Service).filter(Service.barber_id == bid, Service.is_active == True, Service.price > 0).order_by(Service.id)]  # noqa: E712


@app.post("/api/appointments")
def book(b: BookIn, u=Depends(need("customer")), db=Depends(get_db)):
    bar = db.get(User, b.barber_id)
    if not bar or bar.role != "barber" or not bar.is_active or not bar.password_hash or not db.get(Link, (bar.id, u.id)):
        raise HTTPException(404, L("न्हावी सापडले नाहीत", "Barber not found"))
    if u.approved is False:
        raise HTTPException(403, L("तुमच्या खात्याला न्हाव्याची मंजुरी बाकी आहे. मंजुरी मिळताच बुकिंग करता येईल", "Your barber has not approved your account yet. You can book as soon as they do"))
    blocked = today_blocked(db, bar)
    if b.kind == "queue":
        if blocked or not bar.shop_open:
            raise HTTPException(400, blocked or L("दुकान अजून उघडलेले नाही. वेळ आरक्षित करा", "The shop is not open yet. Reserve a time instead"))
        if today_queue_plan(db, bar, a_minutes(db, bar, b.service_ids))[1] >= hhmm(hours(bar)[1]):
            raise HTTPException(400, L("आज दुकान बंद होण्यापूर्वी तुमचा क्रमांक येणार नाही. दुसऱ्या दिवसाची वेळ आरक्षित करा", "Your turn will not come before closing today. Reserve a time on another day"))
    elif b.date == now().date().isoformat() and blocked:
        raise HTTPException(400, blocked)
    if db.query(Appointment).filter(Appointment.customer_id == u.id, Appointment.status.in_(ACTIVE)).first():
        raise HTTPException(400, L("तुमची एक भेट आधीच आरक्षित आहे. नवीन बुकिंगसाठी आधी ती रद्द करा", "You already have a booking. Cancel it before making a new one"))
    ids = set(b.service_ids)
    sv = db.query(Service).filter(Service.barber_id == bar.id, Service.is_active == True, Service.price > 0, Service.id.in_(ids)).all()  # noqa: E712
    if len(sv) != len(ids):
        raise HTTPException(400, L("निवडलेली सेवा उपलब्ध नाही, कृपया पुन्हा निवडा", "A selected service is not available, please choose again"))
    items = [dict(id=s.id, name=s.name, name_en=s.name_en, price=s.price, duration=s.duration_min) for s in sv]
    a = Appointment(customer_id=u.id, barber_id=bar.id, kind=b.kind, items=json.dumps(items, ensure_ascii=False),
                    total=sum(s.price for s in sv), duration_min=sum(s.duration_min for s in sv))
    if b.kind == "slot":
        d, s = check_when(db, b.date, b.time, a.duration_min, bar)
        if d == now().date().isoformat() and (meets_queue(today_queue_plan(db, bar)[0], hhmm(s[0]), len(s) * SLOT_MIN)
                                              or hhmm(s[0]) < minute_now() + current_remaining(db, bar.id)):
            raise HTTPException(409, L("या वेळेत आधीच रांगेतील ग्राहक आहेत. कृपया दुसरी वेळ निवडा", "Customers in the queue already take this time. Please pick another"))
    db.add(a)
    db.flush()
    if b.kind == "slot":
        hold(db, a, d, s)
    notify(db, bar.id, lambda: (L("नवीन बुकिंग", "New booking"),
        L(f"{u.name}: {', '.join(item_name(i) for i in items)}. " + (f"वेळ {fmt_slot(a.slot_date, a.slot_time)}." if a.kind == "slot" else "रांगेत सामील झाले."),
          f"{u.name}: {', '.join(item_name(i) for i in items)}. " + (f"Time {fmt_slot(a.slot_date, a.slot_time)}." if a.kind == "slot" else "Joined the queue."))), "booking")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, L("ही वेळ आत्ताच कोणीतरी आरक्षित केली. कृपया दुसरी वेळ निवडा", "Someone just reserved this time. Please pick another"))
    return {"id": a.id}


@app.get("/api/my/appointments")
def mine(u=Depends(need("customer")), db=Depends(get_db)):
    out = []
    for a in db.query(Appointment).filter(Appointment.customer_id == u.id, Appointment.status.in_(ACTIVE)).all():
        bar = db.get(User, a.barber_id)
        refresh_delays(db, bar)
        out.append(appt_out(db, a, barber=True, etas=barber_etas(db, bar)))
    return out


@app.get("/api/my/history")
def my_history(u=Depends(need("customer")), db=Depends(get_db)):
    rows = db.query(Appointment).filter(Appointment.customer_id == u.id, Appointment.status.in_(FINISHED)).order_by(Appointment.completed_at.desc()).limit(100).all()
    done = [a for a in rows if a.status == "completed"]
    credits = []
    bids = {x for (x,) in db.query(Appointment.barber_id).filter_by(customer_id=u.id, status="completed")} | {x for (x,) in db.query(Payment.barber_id).filter_by(customer_id=u.id)}
    for bid in bids:
        due, b = balance(db, bid, u.id), db.get(User, bid)
        if due > 0 and b:
            credits.append(dict(barber=b.name, barber_id=bid, due=due, pending=pending_sum(db, bid, u.id)))
    return dict(summary=dict(done=len(done), spent=sum(a.total or 0 for a in done), due=sum(c["due"] for c in credits)),
                credits=credits, rows=[appt_out(db, a, barber=True) for a in rows])


@app.get("/api/barber/appointments")
def barber_list(u=Depends(need("barber")), db=Depends(get_db)):
    allrows = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.status.in_(ACTIVE)).all()
    rows = [a for a in allrows if a.status == "booked"]
    run_ = [a for a in allrows if a.status == "in_progress"]
    q = sorted((a for a in rows if a.kind == "queue"), key=queue_key)
    s = sorted((a for a in rows if a.kind == "slot"), key=lambda a: (a.slot_date, a.slot_time))
    start = datetime.combine(now().date(), datetime.min.time())
    done = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.status == "completed", Appointment.completed_at >= start).all()
    collected = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter(Payment.barber_id == u.id, Payment.amount > 0, Payment.created_at >= start).scalar()
    refresh_delays(db, u)
    etas, busy = barber_etas(db, u), bool(run_)
    claims = [claim_out(db, c, customer=True) for c in db.query(PayClaim).filter_by(barber_id=u.id, status="pending").order_by(PayClaim.id)]
    unbilled = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.status == "completed", Appointment.pay_pending == True).order_by(Appointment.id)  # noqa: E712
    waiting = db.query(User).filter(User.role == "customer", User.approved == False, User.id.in_(db.query(Link.customer_id).filter(Link.barber_id == u.id))).order_by(User.id).all()  # noqa: E712
    return dict(pending=[dict(id=c.id, name=c.name, mobile=c.mobile) for c in waiting], freed=freed_today(db, u), shop=shop_info(u), available=bool(u.is_available), full=day_full(db, u), unbilled=[appt_out(db, a, customer=True) for a in unbilled], claims=claims, running=[appt_out(db, a, customer=True) for a in run_], queue=[appt_out(db, a, customer=True) for a in q], slots=[slot_item(db, u, a, etas, busy) for a in s],
                summary=dict(done=len(done), billed=sum(a.total or 0 for a in done), collected=int(collected or 0), outstanding=outstanding(db, u.id)))


def outstanding(db, bid):
    billed = db.query(func.coalesce(func.sum(Appointment.total), 0)).filter_by(barber_id=bid, status="completed").filter(Appointment.pay_pending.isnot(True)).scalar()
    paid = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter_by(barber_id=bid).scalar()
    return max(0, int(billed or 0) - int(paid or 0))


@app.get("/api/barber/history")
def barber_history(range_: Literal["today", "week", "all"] = Query("today", alias="range"), u=Depends(need("barber")), db=Depends(get_db)):
    today = datetime.combine(now().date(), datetime.min.time())
    start = {"today": today, "week": today - timedelta(days=6), "all": datetime(2000, 1, 1)}[range_]
    rows = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.status.in_(FINISHED), Appointment.completed_at >= start).order_by(Appointment.completed_at.desc()).limit(200).all()
    done = [a for a in rows if a.status == "completed"]
    collected = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter(Payment.barber_id == u.id, Payment.amount > 0, Payment.created_at >= start).scalar()
    taken = [a.taken_min for a in done if a.taken_min]
    return dict(summary=dict(done=len(done), billed=sum(a.total or 0 for a in done), collected=int(collected or 0), outstanding=outstanding(db, u.id),
                             avg_min=round(sum(taken) / len(taken)) if taken else 0),
                rows=[appt_out(db, a, customer=True) for a in rows])


@app.get("/api/barber/customers/{cid}/history")
def customer_history(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = my_customer(db, u, cid)
    rows = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.customer_id == cid, Appointment.status.in_(FINISHED)).order_by(Appointment.completed_at.desc()).limit(100).all()
    pays = db.query(Payment).filter_by(barber_id=u.id, customer_id=cid).order_by(Payment.id.desc()).limit(100).all()
    return dict(name=c.name, balance=balance(db, u.id, cid), rows=[appt_out(db, a) for a in rows],
                payments=[dict(id=p.id, manual=p.appointment_id is None, amount=abs(p.amount), method=p.method, when=fmt_dt(p.created_at), kind="debit" if p.amount < 0 else "paid", note=tx(p.note), settlement=p.appointment_id is None and p.amount > 0) for p in pays])


@app.post("/api/barber/customers/{cid}/payment")
def settle(cid: int, b: PayIn, u=Depends(need("barber")), db=Depends(get_db)):
    my_customer(db, u, cid)
    bal = balance(db, u.id, cid)
    if b.amount > bal:
        raise HTTPException(400, L(f"रक्कम बाकी रकमेपेक्षा (₹{max(bal, 0)}) जास्त असू शकत नाही", f"Amount cannot be more than the balance (₹{max(bal, 0)})"))
    db.add(Payment(barber_id=u.id, customer_id=cid, amount=b.amount, method=b.method))
    notify(db, cid, lambda: (L("रक्कम जमा झाली", "Payment received"),
            L(f"{u.name} यांना ₹{b.amount} मिळाले. बाकी ₹{bal - b.amount}.",
              f"{u.name} received ₹{b.amount}. Balance ₹{bal - b.amount}.")), "payment")
    db.commit()
    return {"balance": bal - b.amount}


@app.get("/api/barber/udhari")
def udhari(u=Depends(need("barber")), db=Depends(get_db)):
    ids = db.query(Link.customer_id).filter(Link.barber_id == u.id)
    rows, bal = [], balances(db, u.id)
    lasts = dict(db.query(Appointment.customer_id, func.max(Appointment.completed_at)).filter_by(barber_id=u.id, status="completed").group_by(Appointment.customer_id).all())
    for c in db.query(User).filter(User.role == "customer", User.id.in_(ids)):
        last = lasts.get(c.id)
        rows.append(dict(id=c.id, name=c.name, mobile=c.mobile, balance=bal(c.id), last=fmt_dt(last) if last else None))
    rows.sort(key=lambda r: (-r["balance"], r["name"]))
    return dict(total=sum(max(0, r["balance"]) for r in rows), count=sum(1 for r in rows if r["balance"] > 0), customers=rows)


@app.post("/api/barber/customers/{cid}/udhari")
def add_udhari(cid: int, b: UdhariIn, u=Depends(need("barber")), db=Depends(get_db)):
    my_customer(db, u, cid)
    bal = balance(db, u.id, cid)
    db.add(Payment(barber_id=u.id, customer_id=cid, amount=-b.amount, method="debit", note=(b.note or "").strip() or None))
    notify(db, cid, lambda: (L("उधार नोंदवले", "Credit recorded"),
            L(f"{u.name} यांच्याकडे ₹{b.amount} उधार नोंदवले. एकूण बाकी ₹{bal + b.amount}.",
              f"{u.name} recorded ₹{b.amount} credit. Total due ₹{bal + b.amount}.")), "payment")
    db.commit()
    return {"balance": bal + b.amount}


def own_booking(db, u, aid):
    a = db.get(Appointment, aid)
    if not a or a.status not in ACTIVE or u.id not in (a.customer_id, a.barber_id):
        raise HTTPException(404, L("भेट सापडली नाही", "Booking not found"))
    return a


@app.post("/api/appointments/{aid}/cancel")
def cancel(aid: int, b: CancelIn = CancelIn(), u=Depends(current_user), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if u.role == "customer" and a.status == "in_progress":
        raise HTTPException(400, L("सेवा सुरू झाली आहे, आता रद्द करता येणार नाही", "The service has started and can no longer be cancelled"))
    reason = (b.reason or "").strip()
    if u.role == "barber" and len(reason) < 2:
        raise HTTPException(400, L("रद्द करण्याचे कारण लिहा", "Write a reason for cancelling"))
    was_running = a.status == "in_progress"
    a.status, a.cancel_reason, a.completed_at = "cancelled", reason or None, now()
    release(db, a)
    bar = db.get(User, a.barber_id)
    if a.kind == "slot":
        freed(db, a, a.slot_date, a.slot_time)
    if was_running:
        chair_free(db, bar, a.id)
    if u.role == "customer":
        when = lambda: fmt_slot(a.slot_date, a.slot_time) if a.kind == "slot" else L("रांग", "queue")
        notify(db, a.barber_id, lambda: (L("ग्राहकाने भेट रद्द केली", "A customer cancelled"),
            L(f"{u.name} यांनी भेट ({when()}) रद्द केली." + (" ही वेळ आता मोकळी आहे." if a.kind == "slot" else " रांग पुढे सरकली आहे."),
              f"{u.name} cancelled ({when()})." + (" That time is free now." if a.kind == "slot" else " The queue has moved up."))), "cancel")
    if u.role == "barber":
        notify(db, a.customer_id, lambda: (L("तुमची भेट रद्द झाली", "Your booking was cancelled"),
            L(f"{u.name} यांनी तुमची भेट रद्द केली. कारण: {tx(reason)}",
              f"{u.name} cancelled your booking. Reason: {tx(reason)}")), "cancel")
    db.commit()
    refresh_delays(db, db.get(User, a.barber_id))
    return {"ok": True}


def freed(db, a, day, t):
    if day == now().date().isoformat():
        c = db.get(User, a.customer_id)
        db.add(FreedSlot(barber_id=a.barber_id, slot_date=day, slot_time=t, name=c.name if c else None))


def freed_today(db, bar):  # given-up times that are still empty and not yet over
    if not bar.shop_open:
        return []
    today = now().date().isoformat()
    held = {h.slot_time for h in db.query(SlotHold).filter_by(barber_id=bar.id, slot_date=today)}
    rows = {f.slot_time: f.name for f in db.query(FreedSlot).filter_by(barber_id=bar.id, slot_date=today).order_by(FreedSlot.id)}
    return [dict(time=t, name=rows[t]) for t in sorted(rows) if t not in held and hhmm(t) + SLOT_MIN > minute_now() and not in_lunch(bar, t)]


def move_booking(db, u, aid, b, early):
    a = own_booking(db, u, aid)
    if a.status != "booked":
        raise HTTPException(400, L("सुरू झालेल्या सेवेची वेळ बदलता येत नाही", "A service in progress cannot be rescheduled"))
    d, s = check_when(db, b.date, b.time, a.duration_min, u)
    if early and a.kind == "slot" and datetime.combine(date.fromisoformat(d), dtime.fromisoformat(s[0])) >= slot_dt(a):
        raise HTTPException(400, L("नवीन वेळ सध्याच्या वेळेपेक्षा आधीची असावी", "The new time must be earlier than the current one"))
    was = (a.slot_date, a.slot_time) if a.kind == "slot" else None
    old = lambda: fmt_slot(*was) if was else L("रांग", "the queue")
    release(db, a)  # the old slot is free the moment the booking moves
    if was:
        freed(db, a, *was)
    db.flush()
    a.kind, a.delay_notified, a.priority, a.waiting_on = "slot", 0, False, None
    hold(db, a, d, s)
    reason = (b.reason or "").strip()
    if early:
        notify(db, a.customer_id, lambda: (L("तुमची भेट लवकर घेतली", "Your visit was moved earlier"),
            L(f"{u.name} यांनी तुमची भेट {old()} वरून {fmt_slot(d, s[0])} ला लवकर घेतली." + (f" कारण: {tx(reason)}." if reason else "") + " जमत नसल्यास न्हाव्याशी बोला किंवा भेट रद्द करा.",
              f"{u.name} moved your visit from {old()} to {fmt_slot(d, s[0])}." + (f" Reason: {tx(reason)}." if reason else "") + " If that does not suit you, talk to the barber or cancel.")), "reschedule")
    else:
        notify(db, a.customer_id, lambda: (L("भेटीची वेळ बदलली", "Visit time changed"),
            L(f"{u.name} यांनी तुमची भेट {old()} वरून {fmt_slot(d, s[0])} ला हलवली." + (f" कारण: {tx(reason)}" if reason else ""),
              f"{u.name} moved your visit from {old()} to {fmt_slot(d, s[0])}." + (f" Reason: {tx(reason)}" if reason else ""))), "reschedule")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, L("ही वेळ आत्ताच आरक्षित झाली. कृपया दुसरी वेळ निवडा", "This time was just reserved. Please pick another"))
    refresh_delays(db, u)
    return {"ok": True}


@app.post("/api/appointments/{aid}/reschedule")
def reschedule(aid: int, b: RescheduleIn, u=Depends(need("barber")), db=Depends(get_db)):
    return move_booking(db, u, aid, b, False)


@app.post("/api/appointments/{aid}/change-time")  # the customer cannot make it: move, and free the old time at once
def change_time(aid: int, b: RescheduleIn, u=Depends(need("customer")), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if a.customer_id != u.id or a.status != "booked":
        raise HTTPException(400, L("सेवा सुरू झाली आहे, आता वेळ बदलता येणार नाही", "The service has started; the time can no longer be changed"))
    bar = db.get(User, a.barber_id)
    d, s = check_when(db, b.date, b.time, a.duration_min, bar)
    today = now().date().isoformat()
    if d == today and today_blocked(db, bar):
        raise HTTPException(400, today_blocked(db, bar))
    was = (a.slot_date, a.slot_time) if a.kind == "slot" else None
    if was == (d, s[0]):
        raise HTTPException(400, L("तुमची भेट याच वेळेला आहे", "Your booking is already at this time"))
    release(db, a)
    a.kind, a.slot_date, a.slot_time = "slot", None, None  # leave it out of the plan while checking the new time
    db.flush()
    if d == today and (meets_queue(today_queue_plan(db, bar)[0], hhmm(s[0]), len(s) * SLOT_MIN) or hhmm(s[0]) < minute_now() + current_remaining(db, bar.id)):
        raise HTTPException(409, L("या वेळेत आधीच रांगेतील ग्राहक आहेत. कृपया दुसरी वेळ निवडा", "Customers in the queue already take this time. Please pick another"))
    a.delay_notified, a.priority, a.waiting_on = 0, False, None
    try:
        hold(db, a, d, s)
        if was:
            freed(db, a, *was)
        old = lambda: fmt_slot(*was) if was else L("रांग", "the queue")
        notify(db, bar.id, lambda: (L("ग्राहकाने वेळ बदलली", "A customer changed their time"),
            L(f"{u.name}: {old()} वरून {fmt_slot(d, s[0])}." + (" जुनी वेळ आता मोकळी आहे." if was else ""),
              f"{u.name}: {old()} to {fmt_slot(d, s[0])}." + (" The old time is free now." if was else ""))), "reschedule")
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, L("ही वेळ आत्ताच आरक्षित झाली. कृपया दुसरी वेळ निवडा", "This time was just reserved. Please pick another"))
    refresh_delays(db, bar)
    return {"ok": True}


@app.post("/api/appointments/{aid}/prepone")  # bring a booking forward; its old slot is freed immediately
def prepone(aid: int, b: RescheduleIn, u=Depends(need("barber")), db=Depends(get_db)):
    return move_booking(db, u, aid, b, True)


@app.post("/api/appointments/{aid}/prepone-request")  # customer: "I can come earlier"
def prepone_request(aid: int, u=Depends(need("customer")), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if a.customer_id != u.id or a.status != "booked" or a.kind != "slot":
        raise HTTPException(400, L("ही विनंती फक्त ठरलेल्या वेळेच्या भेटीसाठी आहे", "This request is only for time bookings"))
    if a.prepone_req_at and now() - a.prepone_req_at < timedelta(minutes=10):
        raise HTTPException(400, L("विनंती आधीच पाठवली आहे, थोडा वेळ थांबा", "Request already sent, please wait a little"))
    a.prepone_req_at = now()
    notify(db, a.barber_id, lambda: (L("लवकर येण्याची विनंती", "Request to come earlier"),
            L(f"{u.name} यांना भेट ({fmt_slot(a.slot_date, a.slot_time)}) लवकर हवी आहे. वेळ मोकळी असल्यास 'आधी घ्या' दाबा.",
              f"{u.name} would like to come before {fmt_slot(a.slot_date, a.slot_time)}. If a time is free, tap 'Take earlier'.")), "prepone")
    db.commit()
    return {"ok": True}


@app.post("/api/appointments/{aid}/start")  # barber accepts the appointment: the timer starts now
def start(aid: int, u=Depends(need("barber")), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if a.barber_id != u.id or a.status != "booked":
        raise HTTPException(400, L("ही भेट आधीच सुरू झाली आहे", "This visit has already started"))
    if not u.shop_open or now() >= close_dt(u, now().date()):
        raise HTTPException(400, L("आधी दुकान उघडा", "Open the shop first"))
    if db.query(Appointment).filter_by(barber_id=u.id, status="in_progress").first():
        raise HTTPException(400, L("आधी सुरू असलेली सेवा पूर्ण करा", "Finish the service in progress first"))
    if a.kind == "slot" and not (a.priority and slot_dt(a).date() <= now().date()) and now() < slot_dt(a) - timedelta(minutes=START_EARLY):
        raise HTTPException(400, L(f"ही भेट {fmt_slot(a.slot_date, a.slot_time)} ची आहे. आधी सुरू करायची असल्यास प्रथम 'आधी घ्या' / 'वेळ बदला' ने आधीची वेळ द्या.", f"This visit is at {fmt_slot(a.slot_date, a.slot_time)}. To start earlier, first give it an earlier time with 'Take earlier' / 'Reschedule'."))
    a.status, a.started_at, a.priority = "in_progress", now(), False
    notify(db, a.customer_id, lambda: (L("तुमची सेवा सुरू झाली", "Your service has started"),
            L(f"{u.name} यांनी तुमची भेट स्वीकारली आणि सेवा सुरू केली.",
              f"{u.name} accepted your visit and started the service.")), "start")
    db.commit()
    refresh_delays(db, u)
    return {"ok": True}


@app.post("/api/appointments/{aid}/void")  # completed automatically at closing, but the service did not happen
def void(aid: int, b: CancelIn, u=Depends(need("barber")), db=Depends(get_db)):
    a = db.get(Appointment, aid)
    if not a or a.barber_id != u.id or a.status != "completed" or not a.pay_pending:
        raise HTTPException(404, L("भेट सापडली नाही", "Booking not found"))
    reason = (b.reason or "").strip()
    if len(reason) < 2:
        raise HTTPException(400, L("रद्द करण्याचे कारण लिहा", "Write a reason for cancelling"))
    a.status, a.cancel_reason, a.pay_pending = "cancelled", reason, False
    notify(db, a.customer_id, lambda: (L("भेट रद्द नोंदवली", "Visit marked cancelled"),
            L(f"{u.name} यांनी तुमची सेवा झाली नाही म्हणून नोंदवले. कोणतेही बिल लागू नाही. कारण: {tx(reason)}",
              f"{u.name} recorded that your service did not happen. Nothing is billed. Reason: {tx(reason)}")), "cancel")
    db.commit()
    return {"ok": True}


@app.post("/api/appointments/{aid}/complete")
def complete(aid: int, b: CompleteIn, u=Depends(need("barber")), db=Depends(get_db)):
    a = db.get(Appointment, aid)
    if a and a.barber_id == u.id and a.status == "completed" and a.pay_pending:
        unbilled = True  # closed automatically: now the barber records the money
    else:
        a, unbilled = own_booking(db, u, aid), False
    if not unbilled and a.status != "in_progress":
        raise HTTPException(400, L("आधी 'स्वीकारा व सुरू करा' दाबा", "Tap 'Accept & start' first"))
    total = a.total or 0
    if b.paid > total:
        raise HTTPException(400, L("भरलेली रक्कम बिलापेक्षा जास्त असू शकत नाही", "Amount paid cannot be more than the bill"))
    if unbilled:
        a.pay_pending = False
    else:
        a.status, a.completed_at = "completed", now()
        a.taken_min = max(1, round((a.completed_at - a.started_at).total_seconds() / 60)) if a.started_at else None
        release(db, a)
    if b.paid:
        db.add(Payment(barber_id=u.id, customer_id=a.customer_id, appointment_id=a.id, amount=b.paid, method=b.method))
    due = total - b.paid
    if not unbilled:
        chair_free(db, u, a.id)
    notify(db, a.customer_id, lambda: (L("सेवा पूर्ण झाली", "Service completed"),
            L(f"एकूण ₹{total}, भरले ₹{b.paid}" + (f", बाकी (उधार) ₹{due}" if due else "") + (f". लागलेला वेळ {a.taken_min} मिनिटे" if a.taken_min else "") + ". धन्यवाद!",
              f"Total ₹{total}, paid ₹{b.paid}" + (f", due (credit) ₹{due}" if due else "") + (f". Time taken {a.taken_min} min" if a.taken_min else "") + ". Thank you!")), "done")
    db.commit()
    refresh_delays(db, u)
    return {"ok": True}


# ---------- payments: barber QR + UPI id, customer "I paid" claims, barber confirmation ----------
MAX_UPLOAD = 4_000_000


def qr_image(raw):
    from PIL import Image
    if raw[:5] == b"%PDF-":
        try:
            import pypdfium2 as pdfium
            pdf = pdfium.PdfDocument(raw)
        except ImportError:
            raise HTTPException(500, L("PDF सपोर्ट सर्व्हरवर उपलब्ध नाही", "PDF support is not available on the server"))
        except Exception:
            raise HTTPException(400, L("PDF वाचता आली नाही", "Could not read the PDF"))
        if len(pdf) != 1:
            raise HTTPException(400, L("PDF मध्ये फक्त १ पान असावे", "The PDF must have only 1 page"))
        w, h = pdf[0].get_size()
        return pdf[0].render(scale=min(3.0, 2400 / max(w, h, 1))).to_pil().convert("RGB"), "pdf"
    kind = "jpg" if raw[:3] == b"\xff\xd8\xff" else "png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else None
    if not kind:
        raise HTTPException(400, L("फक्त JPG, PNG किंवा १ पानी PDF फाईल चालेल", "Only a JPG, PNG or one-page PDF is accepted"))
    try:
        Image.MAX_IMAGE_PIXELS = 30_000_000
        img = Image.open(BytesIO(raw))
        img.load()
    except Exception:
        raise HTTPException(400, L("फोटो वाचता आला नाही", "Could not read the photo"))
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGB", img.size, "white")
        bg.paste(img, mask=img.split()[3])
        img = bg
    return img.convert("RGB"), kind


def read_upi(img):  # find a upi://pay QR inside the picture and return (vpa, payee name)
    try:
        import numpy as np, zxingcpp
    except ImportError:
        return None, None
    for im in (img, img.convert("L"), img.resize((img.width * 2, img.height * 2))):
        for r in zxingcpp.read_barcodes(np.asarray(im)):
            t = (r.text or "").strip()
            if t.lower().startswith("upi://pay"):
                q = parse_qs(urlparse(t).query)
                pa = q.get("pa", [""])[0].strip()
                if VPA.match(pa):
                    return pa, (q.get("pn", [""])[0] or "").strip()[:80] or None
    return None, None


def qr_info(row):
    return dict(has_qr=bool(row and row.image), upi_id=row.upi_id if row else None, upi_name=row.upi_name if row else None,
                source=row.source if row else None, updated=int(row.updated_at.timestamp()) if row and row.updated_at else 0)


def qr_response(row):
    if not row or not row.image:
        raise HTTPException(404, L("QR सापडला नाही", "QR not found"))
    return Response(row.image, media_type=row.mime or "image/jpeg", headers={"Cache-Control": "private, max-age=300"})


@app.get("/api/barber/qr/info")
def my_qr_info(u=Depends(need("barber")), db=Depends(get_db)):
    return qr_info(db.get(BarberQR, u.id))


@app.get("/api/barber/qr")
def my_qr_image(u=Depends(need("barber")), db=Depends(get_db)):
    return qr_response(db.get(BarberQR, u.id))


@app.post("/api/barber/qr")
def upload_qr(b: QRIn, u=Depends(need("barber")), db=Depends(get_db)):
    try:
        raw = base64.b64decode(b.data, validate=True)
    except Exception:
        raise HTTPException(400, L("फाईल चुकीची आहे", "Invalid file"))
    if not raw or len(raw) > MAX_UPLOAD:
        raise HTTPException(400, L("फाईल ४ MB पेक्षा लहान असावी", "The file must be smaller than 4 MB"))
    img, src = qr_image(raw)
    pa, pn = read_upi(img)
    img.thumbnail((1400, 1400))
    buf = BytesIO()
    img.save(buf, "JPEG", quality=88, optimize=True)
    row = db.get(BarberQR, u.id) or BarberQR(barber_id=u.id)
    row.image, row.mime, row.source, row.updated_at = buf.getvalue(), "image/jpeg", src, now()
    if pa:
        row.upi_id, row.upi_name = pa, pn
    db.add(row)
    db.commit()
    return dict(qr_info(row), decoded=bool(pa))


@app.put("/api/barber/upi")
def set_upi(b: UpiIn, u=Depends(need("barber")), db=Depends(get_db)):
    row = db.get(BarberQR, u.id) or BarberQR(barber_id=u.id)
    row.upi_id, row.upi_name, row.updated_at = b.upi_id, (b.upi_name or "").strip() or None, now()
    db.add(row)
    db.commit()
    return qr_info(row)


@app.delete("/api/barber/qr")
def delete_qr(u=Depends(need("barber")), db=Depends(get_db)):
    db.query(BarberQR).filter_by(barber_id=u.id).delete()
    db.commit()
    return {"ok": True}


def pay_barber(db, bid):
    b = db.get(User, bid)
    if not b or b.role != "barber" or not b.is_active:
        raise HTTPException(404, L("न्हावी सापडले नाहीत", "Barber not found"))
    return b


@app.get("/api/barbers/{bid}/qr")
def barber_qr_image(bid: int, u=Depends(need("customer")), db=Depends(get_db)):
    pay_barber(db, bid)
    return qr_response(db.get(BarberQR, bid))


@app.get("/api/barbers/{bid}/pay-info")
def pay_info(bid: int, u=Depends(need("customer")), db=Depends(get_db)):
    return dict(qr_info(db.get(BarberQR, bid)), name=pay_barber(db, bid).name)


def pending_sum(db, bid, cid):
    return int(db.query(func.coalesce(func.sum(PayClaim.amount), 0)).filter_by(barber_id=bid, customer_id=cid, status="pending").scalar() or 0)


def claim_out(db, c, customer=False, barber=False):
    d = dict(id=c.id, amount=c.amount, utr=c.utr, status=c.status, receipt=f"R{c.id:05d}", when=fmt_dt(c.decided_at or c.created_at))
    if customer:
        cu = db.get(User, c.customer_id)
        d.update(customer=cu.name if cu else "—", mobile=cu.mobile if cu else None, balance=balance(db, c.barber_id, c.customer_id))
    if barber:
        ba = db.get(User, c.barber_id)
        d["barber"] = ba.name if ba else "—"
    return d


@app.post("/api/pay/claim")
def pay_claim(b: ClaimIn, u=Depends(need("customer")), db=Depends(get_db)):
    bar = pay_barber(db, b.barber_id)
    free = balance(db, bar.id, u.id) - pending_sum(db, bar.id, u.id)
    if free <= 0:
        raise HTTPException(400, L("या न्हाव्याकडे तुमची कोणतीही रक्कम बाकी नाही", "You owe this barber nothing"))
    if b.amount > free:
        raise HTTPException(400, L(f"रक्कम बाकी रकमेपेक्षा (₹{free}) जास्त असू शकत नाही", f"Amount cannot be more than the balance (₹{free})"))
    utr = (b.utr or "").strip().upper()
    if utr and not re.fullmatch(r"[A-Z0-9]{6,30}", utr):
        raise HTTPException(400, L("UTR / व्यवहार क्रमांक चुकीचा आहे", "Invalid UTR / transaction number"))
    if db.query(PayClaim).filter_by(barber_id=bar.id, customer_id=u.id, status="pending").count() >= 3:
        raise HTTPException(400, L("आधीची पेमेंट पडताळणी बाकी आहे, थोडा वेळ थांबा", "Earlier payments are still being checked, please wait"))
    c = PayClaim(barber_id=bar.id, customer_id=u.id, amount=b.amount, utr=utr or None)
    db.add(c)
    db.flush()
    notify(db, bar.id, lambda: (L("पेमेंट कळवले", "Payment reported"),
            L(f"{u.name} यांनी ₹{b.amount} भरल्याचे कळवले" + (f" (UTR {utr})" if utr else "") + ". कृपया तपासून पुष्टी द्या.",
              f"{u.name} says they paid ₹{b.amount}" + (f" (UTR {utr})" if utr else "") + ". Please check and confirm.")), "payment")
    db.commit()
    return claim_out(db, c, barber=True)


@app.get("/api/my/claims")
def my_claims(u=Depends(need("customer")), db=Depends(get_db)):
    return [claim_out(db, c, barber=True) for c in db.query(PayClaim).filter_by(customer_id=u.id).order_by(PayClaim.id.desc()).limit(50)]


def pending_claim(db, u, cid):
    c = db.query(PayClaim).filter_by(id=cid, barber_id=u.id, status="pending").first()
    if not c:
        raise HTTPException(404, L("पेमेंट सापडले नाही", "Payment not found"))
    return c


@app.post("/api/barber/claims/{cid}/confirm")
def claim_confirm(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = pending_claim(db, u, cid)
    bal = balance(db, u.id, c.customer_id)
    if c.amount > bal:
        raise HTTPException(400, L(f"रक्कम बाकी उधारपेक्षा (₹{max(bal, 0)}) जास्त आहे. हे पेमेंट नाकारा.", f"This is more than the credit due (₹{max(bal, 0)}). Reject this payment."))
    if c.utr and db.query(PayClaim).filter(PayClaim.utr == c.utr, PayClaim.status == "confirmed").first():
        raise HTTPException(400, L("हा UTR आधीच वापरला गेला आहे", "This UTR has already been used"))
    c.status, c.decided_at = "confirmed", now()
    db.add(Payment(barber_id=u.id, customer_id=c.customer_id, amount=c.amount, method="upi", note=(f"UTR {c.utr}" if c.utr else "UPI (ग्राहकाने कळवले)")))
    notify(db, c.customer_id, lambda: (L("पेमेंट मिळाले ✓", "Payment confirmed ✓"),
            L(f"{u.name} यांना ₹{c.amount} मिळाले. पावती क्र. R{c.id:05d}. बाकी ₹{bal - c.amount}.",
              f"{u.name} received ₹{c.amount}. Receipt no. R{c.id:05d}. Balance ₹{bal - c.amount}.")), "payment")
    db.commit()
    return {"balance": bal - c.amount, "receipt": f"R{c.id:05d}"}


@app.post("/api/barber/claims/{cid}/reject")
def claim_reject(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = pending_claim(db, u, cid)
    c.status, c.decided_at = "rejected", now()
    notify(db, c.customer_id, lambda: (L("पेमेंट मिळाले नाही", "Payment not found"),
            L(f"{u.name} यांना ₹{c.amount} चे पेमेंट सापडले नाही. कृपया तपासा किंवा न्हाव्याशी बोला.",
              f"{u.name} could not find your ₹{c.amount} payment. Please check or talk to the barber.")), "payment")
    db.commit()
    return {"ok": True}


# ---------- notifications ----------
@app.get("/api/notifications")
def notifications(u=Depends(current_user), db=Depends(get_db)):
    rows = db.query(Notification).filter_by(user_id=u.id).order_by(Notification.id.desc()).limit(30).all()
    return dict(unread=sum(1 for n in rows if not n.read), items=[dict(id=n.id, title=L(n.title, n.title_en or n.title), body=L(n.body, n.body_en or n.body), kind=n.kind, read=n.read, when=fmt_dt(n.created_at)) for n in rows])


@app.post("/api/notifications/{nid}/read")
def read_one(nid: int, u=Depends(current_user), db=Depends(get_db)):
    db.query(Notification).filter_by(id=nid, user_id=u.id).update({Notification.read: True})
    db.commit()
    return {"ok": True}


@app.delete("/api/notifications/{nid}")
def delete_one(nid: int, u=Depends(current_user), db=Depends(get_db)):
    db.query(Notification).filter_by(id=nid, user_id=u.id).delete()
    db.commit()
    return {"ok": True}


@app.delete("/api/notifications")
def clear_all(u=Depends(current_user), db=Depends(get_db)):
    db.query(Notification).filter_by(user_id=u.id).delete()
    db.commit()
    return {"ok": True}


@app.post("/api/notifications/read")
def read_all(u=Depends(current_user), db=Depends(get_db)):
    db.query(Notification).filter_by(user_id=u.id, read=False).update({Notification.read: True})
    db.commit()
    return {"ok": True}


# ---------- PWA / static / client-side routes ----------
@app.get("/sw.js")
def sw():
    return FileResponse(BASE / "static" / "sw.js", media_type="application/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/favicon.ico")
def favicon():
    return FileResponse(BASE / "static" / "icon-192.png")


app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")


@app.get("/{path:path}")  # /login, /barber/history, ... all load the app; the browser-side router shows the right page
def spa(path: str):
    if path.startswith("api/"):
        raise HTTPException(404, L("सापडले नाही", "Not found"))
    return FileResponse(BASE / "static" / "index.html")
