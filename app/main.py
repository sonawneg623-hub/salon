"""सलून बुकिंग — FastAPI backend (admin / barber / customer)."""
import base64, json, math, os, re, secrets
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
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import (Boolean, Column, DateTime, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint,
                        create_engine, func, inspect, text)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import declarative_base, sessionmaker

BASE = Path(__file__).resolve().parent.parent
IST = ZoneInfo("Asia/Kolkata")
OPEN_AT, CLOSE_AT = os.getenv("OPEN_AT", "10:00"), os.getenv("CLOSE_AT", "21:00")
SLOT_MIN = int(os.getenv("SLOT_MINUTES", "30"))
SECRET = os.getenv("SECRET_KEY", "dev-only-change-me")
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "0") == "1"
ACTIVE = ("booked", "in_progress")
START_EARLY = int(os.getenv("START_EARLY_MINUTES", "0"))  # a slot booking cannot be started earlier than this before its time (use "prepone" instead)
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
DEFAULT_SERVICES = [("केस कापणे", 30), ("दाढी", 15), ("फॅन्सी दाढी", 30), ("स्पा", 45), ("ब्लीच", 30), ("हेअर कलर", 60)]
MONTHS = ["", "जाने", "फेब्रु", "मार्च", "एप्रि", "मे", "जून", "जुलै", "ऑग", "सप्टें", "ऑक्टो", "नोव्हें", "डिसें"]


def now():
    return datetime.now(IST).replace(tzinfo=None)


def period(h):
    return "सकाळी" if h < 12 else "दुपारी" if h < 16 else "सायंकाळी" if h < 20 else "रात्री"


def fmt_dt(dt):
    return f"{dt.day} {MONTHS[dt.month]}, {period(dt.hour)} {dt.hour % 12 or 12}:{dt.minute:02d}"


def fmt_slot(d, t):
    dd, (h, m) = date.fromisoformat(d), map(int, t.split(":"))
    return f"{dd.day} {MONTHS[dd.month]}, {period(h)} {h % 12 or 12}:{m:02d}"


# ---------- database ----------
URL = os.getenv("DATABASE_URL") or "sqlite:///./salon.db"
if URL.startswith("postgres://"):
    URL = "postgresql+psycopg2://" + URL[len("postgres://"):]
elif URL.startswith("postgresql://"):
    URL = "postgresql+psycopg2://" + URL[len("postgresql://"):]
sqlite = URL.startswith("sqlite")
engine = create_engine(URL, pool_pre_ping=True, **({"connect_args": {"check_same_thread": False}} if sqlite else {"pool_size": 3, "max_overflow": 2}))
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
    created_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime, default=now)
    token_version = Column(Integer, default=0)  # bumped on password set/reset and deactivation: older JWTs stop working
    lunch_start = Column(String(5))  # barber's daily lunch break (HH:MM); no slots are offered inside it
    lunch_end = Column(String(5))


class Service(Base):  # each barber sets their own services, prices and durations
    __tablename__ = "services"
    id = Column(Integer, primary_key=True)
    barber_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String(40), nullable=False)
    price = Column(Integer, default=0, nullable=False)
    duration_min = Column(Integer, default=30, nullable=False)
    is_active = Column(Boolean, default=False, nullable=False)


class Appointment(Base):
    __tablename__ = "appointments"
    id = Column(Integer, primary_key=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    barber_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(5), nullable=False)  # queue | slot
    slot_date = Column(String(10))
    slot_time = Column(String(5))
    status = Column(String(12), default="booked", nullable=False)  # booked | completed | cancelled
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


class SlotHold(Base):  # one row per occupied slot; the unique key makes double-booking impossible
    __tablename__ = "slot_holds"
    id = Column(Integer, primary_key=True)
    appointment_id = Column(Integer, ForeignKey("appointments.id"), nullable=False, index=True)
    barber_id = Column(Integer, nullable=False)
    slot_date = Column(String(10), nullable=False)
    slot_time = Column(String(5), nullable=False)
    __table_args__ = (UniqueConstraint("barber_id", "slot_date", "slot_time", name="uq_hold"),)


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
                     "started_at": "TIMESTAMP", "taken_min": "INTEGER", "delay_notified": "INTEGER DEFAULT 0", "prepone_req_at": "TIMESTAMP"},
    "payments": {"note": "VARCHAR(100)"},
    "users": {"token_version": "INTEGER DEFAULT 0", "lunch_start": "VARCHAR(5)", "lunch_end": "VARCHAR(5)"},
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
        raise HTTPException(401, "कृपया लॉगिन करा")
    u = db.get(User, uid)
    if not u or not u.is_active or not u.password_hash or (u.token_version or 0) != tv:
        raise HTTPException(401, "कृपया लॉगिन करा")
    return u


def need(role):
    def dep(u=Depends(current_user)):
        if u.role != role:
            raise HTTPException(403, "परवानगी नाही")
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
        raise ValueError("वापरकर्ता नाव ३ ते ३० अक्षरांचे असावे (फक्त a-z, 0-9, _ आणि .)")
    return v


def _name(v):
    v = v.strip()
    if not 2 <= len(v) <= 80:
        raise ValueError("नाव २ ते ८० अक्षरांचे असावे")
    return v


def _sname(v):
    v = v.strip()
    if not 2 <= len(v) <= 40:
        raise ValueError("सेवेचे नाव २ ते ४० अक्षरांचे असावे")
    return v


def _pw(v):
    if not 6 <= len(v) <= 64:
        raise ValueError("पासवर्ड ६ ते ६४ अक्षरांचा असावा")
    return v


def _mobile(v):
    v = re.sub(r"\s", "", v)
    if not re.fullmatch(r"[6-9]\d{9}", v):
        raise ValueError("१० अंकी वैध भारतीय मोबाईल नंबर टाका")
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


class RegCustomer(RegBarber):
    mobile: Mobile


class AvailIn(BaseModel):
    is_available: bool


class ServiceIn(BaseModel):
    name: SName
    price: int = Field(ge=1, le=100000)
    duration_min: int = Field(ge=5, le=480)


class ServiceEdit(BaseModel):
    name: Optional[SName] = None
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
        raise ValueError("UPI ID चुकीचा आहे (उदा. name@ybl)")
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
        raise ValueError("वेळ HH:MM स्वरूपात असावी")
    return v


HM = Annotated[Optional[str], AfterValidator(_hm)]


class LunchIn(BaseModel):
    start: HM = None
    end: HM = None


def person(u):
    return dict(id=u.id, role=u.role, name=u.name, username=u.username, mobile=u.mobile, is_active=u.is_active,
                is_available=u.is_available, lunch_start=u.lunch_start, lunch_end=u.lunch_end, registered=bool(u.password_hash),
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
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.exception_handler(RequestValidationError)
async def on_invalid(request, exc):
    msg = "माहिती चुकीची आहे, कृपया तपासा"
    for e in exc.errors():
        m = str(e.get("msg", ""))
        if m.startswith("Value error, "):
            msg = m[13:]
            break
    return JSONResponse({"detail": msg}, status_code=422)


@app.middleware("http")
async def no_stale(request: Request, call_next):
    r = await call_next(request)
    if not request.url.path.startswith("/api"):
        r.headers["Cache-Control"] = "no-cache"  # always revalidate pages/styles so updates show immediately
    return r


@app.get("/healthz")
def healthz():
    return {"ok": True}


# ---------- auth ----------
def login_response(u, response):
    response.set_cookie("t", token_for(u), httponly=True, samesite="lax", secure=COOKIE_SECURE, max_age=7 * 86400)
    return person(u)


@app.post("/api/login")
def login(b: LoginIn, response: Response, db=Depends(get_db)):
    u = db.query(User).filter_by(username=b.username.strip().lower()).first()
    if not u or not u.is_active or not check_pw(b.password, u.password_hash):
        raise HTTPException(401, "वापरकर्ता नाव किंवा पासवर्ड चुकीचा आहे")
    return login_response(u, response)


@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie("t")
    return {"ok": True}


@app.get("/api/me")
def me(u=Depends(current_user)):
    return person(u)


def register(db, role, b, mobile=None):
    u = db.query(User).filter_by(username=b.username, role=role).first()
    ok = u and u.is_active and u.invite_code and not u.password_hash and \
        secrets.compare_digest(u.invite_code.encode(), b.code.strip().upper().encode())
    if not ok:
        raise HTTPException(400, "वापरकर्ता नाव किंवा नोंदणी कोड चुकीचा आहे")
    if mobile:
        if u.mobile and u.mobile != mobile:  # a customer keeps the one number they registered with
            raise HTTPException(400, "या खात्यासाठी नोंदवलेला मोबाईल नंबरच टाका")
        if db.query(User).filter(User.mobile == mobile, User.id != u.id).first():
            raise HTTPException(400, "हा मोबाईल नंबर आधीच दुसऱ्या ग्राहकाच्या खात्याशी जोडलेला आहे")
        u.mobile = mobile
    u.password_hash, u.invite_code = hash_pw(b.password), None
    u.token_version = (u.token_version or 0) + 1
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "हा मोबाईल नंबर आधीच दुसऱ्या ग्राहकाच्या खात्याशी जोडलेला आहे")
    return u


@app.post("/api/register/barber")
def register_barber(b: RegBarber, response: Response, db=Depends(get_db)):
    return login_response(register(db, "barber", b), response)


@app.post("/api/register/customer")
def register_customer(b: RegCustomer, response: Response, db=Depends(get_db)):
    return login_response(register(db, "customer", b, b.mobile), response)


# ---------- shared helpers ----------
def notify(db, user_id, title, body, kind="info"):
    db.add(Notification(user_id=user_id, title=title, body=body, kind=kind))


def release(db, a):
    db.query(SlotHold).filter(SlotHold.appointment_id == a.id).delete(synchronize_session=False)


def items_of(a):
    try:
        return json.loads(a.items or "[]")
    except ValueError:
        return []


def paid_of(db, a):
    return int(db.query(func.coalesce(func.sum(Payment.amount), 0)).filter(Payment.appointment_id == a.id).scalar() or 0)


def balance(db, barber_id, customer_id):
    billed = db.query(func.coalesce(func.sum(Appointment.total), 0)).filter_by(barber_id=barber_id, customer_id=customer_id, status="completed").scalar()
    paid = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter_by(barber_id=barber_id, customer_id=customer_id).scalar()
    return int(billed or 0) - int(paid or 0)


def elapsed_sec(a):
    return max(0, int((now() - a.started_at).total_seconds())) if a.started_at else 0


def current_remaining(db, barber_id):  # minutes left on the service that is running right now
    r = db.query(Appointment).filter_by(barber_id=barber_id, status="in_progress").first()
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
            notify(db, a.customer_id, "तुमची वेळ थोडी पुढे गेली", f"{bar.name} यांची आधीची सेवा लांबल्याने तुमची अंदाजे वेळ {fmt_slot(a.slot_date, etas[a.id].strftime('%H:%M'))} आहे (सुमारे {delay} मिनिटे उशीर).", "delay")
            a.delay_notified, changed = delay, True
        elif delay < 10 and prev >= 10:
            notify(db, a.customer_id, "तुमची वेळ पूर्ववत", f"आता तुमची भेट ठरलेल्या वेळेला ({fmt_slot(a.slot_date, a.slot_time)}) सुरू होईल.", "delay")
            a.delay_notified, changed = 0, True
    if changed:
        db.commit()


def earliest_free(db, bar, a):  # an earlier slot today that is free right now (e.g. after a service finished early)
    today = now().date().isoformat()
    held = {h.slot_time for h in db.query(SlotHold).filter_by(barber_id=bar.id, slot_date=today) if h.appointment_id != a.id}
    ts, n, cur = slot_times(), max(1, math.ceil((a.duration_min or SLOT_MIN) / SLOT_MIN)), now().strftime("%H:%M")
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


def queue_info(db, a):  # position in the queue and minutes of work ahead
    ahead = db.query(Appointment).filter(Appointment.barber_id == a.barber_id, Appointment.kind == "queue",
                                         Appointment.status == "booked", Appointment.id < a.id).all()
    return len(ahead) + 1, current_remaining(db, a.barber_id) + lunch_left(db.get(User, a.barber_id)) + sum(x.duration_min or 0 for x in ahead)


def appt_out(db, a, customer=False, barber=False, etas=None):
    total, paid = a.total or 0, (paid_of(db, a) if a.status == "completed" else 0)
    d = dict(id=a.id, kind=a.kind, status=a.status, date=a.slot_date, time=a.slot_time, items=[i["name"] for i in items_of(a)], lines=items_of(a),
             total=total, duration=a.duration_min or 0, paid=paid, due=(total - paid) if a.status == "completed" else 0,
             taken=a.taken_min, elapsed=elapsed_sec(a) if a.status == "in_progress" else 0,
             reason=a.cancel_reason, when=fmt_dt(a.completed_at or a.created_at))
    if a.kind == "queue" and a.status == "booked":
        d["pos"], d["wait"] = queue_info(db, a)
    if a.kind == "slot" and a.status == "booked" and a.slot_date:
        st, n = slot_dt(a), now()
        d["can_start"], d["starts_in"] = n >= st - timedelta(minutes=START_EARLY), max(0, int((st - n).total_seconds() // 60))
        eta = (etas or {}).get(a.id)
        if eta:
            d["eta"], d["delay"] = eta.strftime("%H:%M"), max(0, int((eta - st).total_seconds() // 60))
    if customer:
        c = db.get(User, a.customer_id)
        d.update(customer=c.name if c else "—", mobile=c.mobile if c else None, customer_id=a.customer_id)
    if barber:
        b = db.get(User, a.barber_id)
        d["barber"] = b.name if b else "—"
    return d


def ensure_services(db, barber):
    if db.query(Service).filter_by(barber_id=barber.id).count() == 0:
        for n, m in DEFAULT_SERVICES:  # inactive until the barber sets a price
            db.add(Service(barber_id=barber.id, name=n, price=0, duration_min=m, is_active=False))
        db.commit()


def cancel_booked(db, u):
    for a in db.query(Appointment).filter(Appointment.status.in_(ACTIVE), (Appointment.customer_id == u.id) | (Appointment.barber_id == u.id)):
        a.status, a.cancel_reason, a.completed_at = "cancelled", "खाते निष्क्रिय केले", now()
        release(db, a)
        if u.role == "barber":
            notify(db, a.customer_id, "भेट रद्द झाली", f"{u.name} सध्या उपलब्ध नाहीत, त्यामुळे तुमची भेट रद्द झाली.", "cancel")


# ---------- people management: admin -> barbers, barber -> own customers ----------
def my_customer(db, barber, cid):
    c = db.query(User).filter(User.role == "customer", User.id == cid).first()
    dealt = db.query(Appointment.id).filter_by(barber_id=barber.id, customer_id=cid).first()
    if not c or not (c.created_by == barber.id or dealt):
        raise HTTPException(404, "सापडले नाही")
    return c


def mount_people(prefix, role, guard, own_only):
    def find(db, who, pid):
        q = db.query(User).filter(User.role == role, User.id == pid)
        if own_only:
            q = q.filter(User.created_by == who.id)
        p = q.first()
        if not p:
            raise HTTPException(404, "सापडले नाही")
        return p

    def save(db):
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(400, "हे वापरकर्ता नाव आधीच वापरात आहे")

    @app.get(prefix)
    def list_(who=Depends(guard), db=Depends(get_db)):
        q = db.query(User).filter(User.role == role)
        if own_only:  # customers this barber added, plus anyone who has booked with this barber
            dealt = db.query(Appointment.customer_id).filter(Appointment.barber_id == who.id)
            q = q.filter((User.created_by == who.id) | User.id.in_(dealt))
        out = []
        for p in q.order_by(User.name):
            d = person(p)
            if own_only:
                d.update(own=p.created_by == who.id, balance=balance(db, who.id, p.id),
                         visits=db.query(Appointment).filter_by(barber_id=who.id, customer_id=p.id, status="completed").count())
            out.append(d)
        return out

    @app.post(prefix)
    def add(b: PersonIn, who=Depends(guard), db=Depends(get_db)):
        p = User(role=role, name=b.name, username=b.username, invite_code=new_code(db), created_by=who.id)
        db.add(p)
        save(db)
        return person(p)

    @app.patch(prefix + "/{pid}")
    def edit(pid: int, b: PersonEdit, who=Depends(guard), db=Depends(get_db)):
        p = find(db, who, pid)
        if b.name is not None:
            p.name = b.name
        if b.username is not None:
            p.username = b.username
        if b.is_active is not None:
            p.is_active = b.is_active
            if not b.is_active:
                p.is_available = False
                p.token_version = (p.token_version or 0) + 1
                cancel_booked(db, p)
        save(db)
        return person(p)

    @app.post(prefix + "/{pid}/code")  # new code for unregistered, or password reset for registered
    def recode(pid: int, who=Depends(guard), db=Depends(get_db)):
        p = find(db, who, pid)
        p.password_hash, p.invite_code, p.is_available = None, new_code(db), False
        p.token_version = (p.token_version or 0) + 1
        save(db)
        return person(p)

    @app.delete(prefix + "/{pid}")
    def remove(pid: int, who=Depends(guard), db=Depends(get_db)):
        p = find(db, who, pid)
        ids = [i for (i,) in db.query(Appointment.id).filter((Appointment.customer_id == p.id) | (Appointment.barber_id == p.id))]
        if ids:
            db.query(SlotHold).filter(SlotHold.appointment_id.in_(ids)).delete(synchronize_session=False)
        db.query(Payment).filter((Payment.customer_id == p.id) | (Payment.barber_id == p.id)).delete(synchronize_session=False)
        db.query(Appointment).filter((Appointment.customer_id == p.id) | (Appointment.barber_id == p.id)).delete(synchronize_session=False)
        db.query(Notification).filter_by(user_id=p.id).delete(synchronize_session=False)
        db.query(PayClaim).filter((PayClaim.customer_id == p.id) | (PayClaim.barber_id == p.id)).delete(synchronize_session=False)
        db.query(BarberQR).filter_by(barber_id=p.id).delete(synchronize_session=False)
        db.query(Service).filter_by(barber_id=p.id).delete(synchronize_session=False)
        db.query(User).filter(User.created_by == p.id).update({User.created_by: None}, synchronize_session=False)
        db.delete(p)
        db.commit()
        return {"ok": True}


mount_people("/api/admin/barbers", "barber", need("admin"), False)
mount_people("/api/barber/customers", "customer", need("barber"), True)


@app.put("/api/barber/lunch")
def set_lunch(b: LunchIn, u=Depends(need("barber")), db=Depends(get_db)):
    if b.start is None and b.end is None:
        u.lunch_start = u.lunch_end = None
    else:
        if not (b.start and b.end):
            raise HTTPException(400, "जेवणाची सुरू व संपण्याची दोन्ही वेळ द्या")
        if hhmm(b.end) <= hhmm(b.start):
            raise HTTPException(400, "संपण्याची वेळ सुरू होण्याच्या वेळेनंतरची असावी")
        if hhmm(b.end) - hhmm(b.start) > 240:
            raise HTTPException(400, "जेवणाची वेळ ४ तासांपेक्षा जास्त नको")
        u.lunch_start, u.lunch_end = b.start, b.end
    conflicts = sum(1 for a in db.query(Appointment).filter_by(barber_id=u.id, status="booked", kind="slot") if any(in_lunch(u, x) for x in (span(a.slot_time, a.duration_min) or [])))
    db.commit()
    return dict(person(u), conflicts=conflicts)


@app.patch("/api/barber/availability")
def availability(b: AvailIn, u=Depends(need("barber")), db=Depends(get_db)):
    u.is_available = b.is_available
    db.commit()
    return person(u)


# ---------- barber services (prices are set by each barber) ----------
def sv_out(s):
    return dict(id=s.id, name=s.name, price=s.price, duration_min=s.duration_min, is_active=s.is_active)


@app.get("/api/barber/services")
def my_services(u=Depends(need("barber")), db=Depends(get_db)):
    ensure_services(db, u)
    return [sv_out(s) for s in db.query(Service).filter_by(barber_id=u.id).order_by(Service.id)]


@app.post("/api/barber/services")
def add_service(b: ServiceIn, u=Depends(need("barber")), db=Depends(get_db)):
    s = Service(barber_id=u.id, name=b.name, price=b.price, duration_min=b.duration_min, is_active=True)
    db.add(s)
    db.commit()
    return sv_out(s)


def own_service(db, u, sid):
    s = db.query(Service).filter_by(id=sid, barber_id=u.id).first()
    if not s:
        raise HTTPException(404, "सेवा सापडली नाही")
    return s


@app.patch("/api/barber/services/{sid}")
def edit_service(sid: int, b: ServiceEdit, u=Depends(need("barber")), db=Depends(get_db)):
    s = own_service(db, u, sid)
    for k in ("name", "price", "duration_min", "is_active"):
        if getattr(b, k) is not None:
            setattr(s, k, getattr(b, k))
    if s.is_active and s.price < 1:
        raise HTTPException(400, "सेवा चालू करण्यापूर्वी किंमत ठरवा")
    db.commit()
    return sv_out(s)


@app.delete("/api/barber/services/{sid}")
def del_service(sid: int, u=Depends(need("barber")), db=Depends(get_db)):
    db.delete(own_service(db, u, sid))
    db.commit()
    return {"ok": True}


# ---------- slots (a booking blocks as many consecutive slots as its services need) ----------
def slot_times():
    t, end, out = datetime.strptime(OPEN_AT, "%H:%M"), datetime.strptime(CLOSE_AT, "%H:%M"), []
    while t < end:
        out.append(t.strftime("%H:%M"))
        t += timedelta(minutes=SLOT_MIN)
    return out


def span(start, minutes):
    ts, n = slot_times(), max(1, math.ceil((minutes or 1) / SLOT_MIN))
    if start not in ts:
        return None
    s = ts[ts.index(start):][:n]
    return s if len(s) == n else None


def check_when(d, t, minutes, bar=None):
    today = now().date()
    try:
        dd = date.fromisoformat(d or "")
    except ValueError:
        raise HTTPException(400, "तारीख चुकीची आहे")
    s = span(t or "", minutes)
    if not today <= dd <= today + timedelta(days=6) or not s or (dd == today and t <= now().strftime("%H:%M")):
        raise HTTPException(400, "ही वेळ निवडता येणार नाही")
    if any(in_lunch(bar, x) for x in s):
        raise HTTPException(400, "ही वेळ न्हाव्यांच्या जेवणाच्या वेळेत येते, दुसरी वेळ निवडा")
    return dd.isoformat(), s


@app.get("/api/slots")
def slots(barber_id: Optional[int] = None, date_: Optional[str] = Query(None, alias="date"), duration: int = SLOT_MIN,
          exclude: Optional[int] = None, u=Depends(current_user), db=Depends(get_db)):
    if u.role == "barber":
        barber_id = u.id
    elif u.role != "customer" or not barber_id:
        raise HTTPException(403, "परवानगी नाही")
    today = now().date()
    dates = [(today + timedelta(days=i)).isoformat() for i in range(7)]
    d = date_ or dates[0]
    if d not in dates:
        raise HTTPException(400, "तारीख चुकीची आहे")
    bar = db.get(User, barber_id)
    held = {h.slot_time for h in db.query(SlotHold).filter_by(barber_id=barber_id, slot_date=d) if h.appointment_id != exclude}
    cur, ts, n, out = now().strftime("%H:%M"), slot_times(), max(1, math.ceil(duration / SLOT_MIN)), []
    run = db.query(Appointment).filter_by(barber_id=barber_id, status="in_progress").first() if d == dates[0] else None
    busy_until = (now() + timedelta(minutes=current_remaining(db, barber_id))).strftime("%H:%M") if run else "00:00"  # a long-running service blocks slots until it ends
    for i, t in enumerate(ts):
        s = ts[i:i + n]
        free = len(s) == n and not any(x in held for x in s) and not any(in_lunch(bar, x) for x in s) and not (d == dates[0] and (t <= cur or t < busy_until))
        out.append(dict(time=t, free=free, lunch=in_lunch(bar, t)))
    return dict(dates=dates, date=d, slots=out, lunch=[bar.lunch_start, bar.lunch_end] if bar and bar.lunch_start and bar.lunch_end else None)


def hold(db, a, d, s):
    for x in s:
        db.add(SlotHold(appointment_id=a.id, barber_id=a.barber_id, slot_date=d, slot_time=x))
    a.slot_date, a.slot_time = d, s[0]


# ---------- appointments ----------
@app.get("/api/barbers")
def barbers(u=Depends(need("customer")), db=Depends(get_db)):
    out = []
    for b in db.query(User).filter(User.role == "barber", User.is_active == True, User.password_hash.isnot(None)).order_by(User.name):  # noqa: E712
        q = db.query(Appointment).filter_by(barber_id=b.id, kind="queue", status="booked").all()
        wait = current_remaining(db, b.id) + lunch_left(b) + sum(x.duration_min or 0 for x in q)
        n = db.query(Service).filter(Service.barber_id == b.id, Service.is_active == True, Service.price > 0).count()  # noqa: E712
        out.append(dict(id=b.id, name=b.name, is_available=b.is_available, queue=len(q), wait=wait, services=n, lunch_start=b.lunch_start, lunch_end=b.lunch_end, on_lunch=lunch_left(b) > 0))
    return out


@app.get("/api/barbers/{bid}/services")
def barber_services(bid: int, u=Depends(need("customer")), db=Depends(get_db)):
    return [sv_out(s) for s in db.query(Service).filter(Service.barber_id == bid, Service.is_active == True, Service.price > 0).order_by(Service.id)]  # noqa: E712


@app.post("/api/appointments")
def book(b: BookIn, u=Depends(need("customer")), db=Depends(get_db)):
    bar = db.get(User, b.barber_id)
    if not bar or bar.role != "barber" or not bar.is_active or not bar.password_hash:
        raise HTTPException(404, "न्हावी सापडले नाहीत")
    if not bar.is_available:
        raise HTTPException(400, "हे न्हावी सध्या उपलब्ध नाहीत")
    if db.query(Appointment).filter(Appointment.customer_id == u.id, Appointment.status.in_(ACTIVE)).first():
        raise HTTPException(400, "तुमची एक भेट आधीच आरक्षित आहे. नवीन बुकिंगसाठी आधी ती रद्द करा")
    ids = set(b.service_ids)
    sv = db.query(Service).filter(Service.barber_id == bar.id, Service.is_active == True, Service.price > 0, Service.id.in_(ids)).all()  # noqa: E712
    if len(sv) != len(ids):
        raise HTTPException(400, "निवडलेली सेवा उपलब्ध नाही, कृपया पुन्हा निवडा")
    items = [dict(id=s.id, name=s.name, price=s.price, duration=s.duration_min) for s in sv]
    a = Appointment(customer_id=u.id, barber_id=bar.id, kind=b.kind, items=json.dumps(items, ensure_ascii=False),
                    total=sum(s.price for s in sv), duration_min=sum(s.duration_min for s in sv))
    if b.kind == "slot":
        d, s = check_when(b.date, b.time, a.duration_min, bar)
    db.add(a)
    db.flush()
    if b.kind == "slot":
        hold(db, a, d, s)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "ही वेळ आत्ताच कोणीतरी आरक्षित केली. कृपया दुसरी वेळ निवडा")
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
    rows = db.query(Appointment).filter(Appointment.customer_id == u.id, Appointment.status.in_(("completed", "cancelled"))).order_by(Appointment.completed_at.desc()).limit(100).all()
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
    q = sorted((a for a in rows if a.kind == "queue"), key=lambda a: a.id)
    s = sorted((a for a in rows if a.kind == "slot"), key=lambda a: (a.slot_date, a.slot_time))
    start = datetime.combine(now().date(), datetime.min.time())
    done = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.status == "completed", Appointment.completed_at >= start).all()
    collected = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter(Payment.barber_id == u.id, Payment.amount > 0, Payment.created_at >= start).scalar()
    refresh_delays(db, u)
    etas, busy = barber_etas(db, u), bool(run_)
    claims = [claim_out(db, c, customer=True) for c in db.query(PayClaim).filter_by(barber_id=u.id, status="pending").order_by(PayClaim.id)]
    return dict(claims=claims, running=[appt_out(db, a, customer=True) for a in run_], queue=[appt_out(db, a, customer=True) for a in q], slots=[slot_item(db, u, a, etas, busy) for a in s],
                summary=dict(done=len(done), billed=sum(a.total or 0 for a in done), collected=int(collected or 0), outstanding=outstanding(db, u.id)))


def outstanding(db, bid):
    billed = db.query(func.coalesce(func.sum(Appointment.total), 0)).filter_by(barber_id=bid, status="completed").scalar()
    paid = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter_by(barber_id=bid).scalar()
    return max(0, int(billed or 0) - int(paid or 0))


@app.get("/api/barber/history")
def barber_history(range_: Literal["today", "week", "all"] = Query("today", alias="range"), u=Depends(need("barber")), db=Depends(get_db)):
    today = datetime.combine(now().date(), datetime.min.time())
    start = {"today": today, "week": today - timedelta(days=6), "all": datetime(2000, 1, 1)}[range_]
    rows = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.status.in_(("completed", "cancelled")), Appointment.completed_at >= start).order_by(Appointment.completed_at.desc()).limit(200).all()
    done = [a for a in rows if a.status == "completed"]
    collected = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter(Payment.barber_id == u.id, Payment.amount > 0, Payment.created_at >= start).scalar()
    taken = [a.taken_min for a in done if a.taken_min]
    return dict(summary=dict(done=len(done), billed=sum(a.total or 0 for a in done), collected=int(collected or 0), outstanding=outstanding(db, u.id),
                             avg_min=round(sum(taken) / len(taken)) if taken else 0),
                rows=[appt_out(db, a, customer=True) for a in rows])


@app.get("/api/barber/customers/{cid}/history")
def customer_history(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = my_customer(db, u, cid)
    rows = db.query(Appointment).filter(Appointment.barber_id == u.id, Appointment.customer_id == cid, Appointment.status.in_(("completed", "cancelled"))).order_by(Appointment.completed_at.desc()).limit(100).all()
    pays = db.query(Payment).filter_by(barber_id=u.id, customer_id=cid).order_by(Payment.id.desc()).limit(100).all()
    return dict(name=c.name, balance=balance(db, u.id, cid), rows=[appt_out(db, a) for a in rows],
                payments=[dict(amount=abs(p.amount), method=p.method, when=fmt_dt(p.created_at), kind="debit" if p.amount < 0 else "paid", note=p.note, settlement=p.appointment_id is None and p.amount > 0) for p in pays])


@app.post("/api/barber/customers/{cid}/payment")
def settle(cid: int, b: PayIn, u=Depends(need("barber")), db=Depends(get_db)):
    my_customer(db, u, cid)
    bal = balance(db, u.id, cid)
    if b.amount > bal:
        raise HTTPException(400, f"रक्कम बाकी रकमेपेक्षा (₹{max(bal, 0)}) जास्त असू शकत नाही")
    db.add(Payment(barber_id=u.id, customer_id=cid, amount=b.amount, method=b.method))
    notify(db, cid, "रक्कम जमा झाली", f"{u.name} यांना ₹{b.amount} मिळाले. बाकी ₹{bal - b.amount}.", "payment")
    db.commit()
    return {"balance": bal - b.amount}


@app.get("/api/barber/udhari")
def udhari(u=Depends(need("barber")), db=Depends(get_db)):
    dealt = db.query(Appointment.customer_id).filter(Appointment.barber_id == u.id)
    rows = []
    for c in db.query(User).filter(User.role == "customer", (User.created_by == u.id) | User.id.in_(dealt)):
        last = db.query(func.max(Appointment.completed_at)).filter_by(barber_id=u.id, customer_id=c.id, status="completed").scalar()
        rows.append(dict(id=c.id, name=c.name, mobile=c.mobile, balance=balance(db, u.id, c.id), last=fmt_dt(last) if last else None))
    rows.sort(key=lambda r: (-r["balance"], r["name"]))
    return dict(total=sum(max(0, r["balance"]) for r in rows), count=sum(1 for r in rows if r["balance"] > 0), customers=rows)


@app.post("/api/barber/customers/{cid}/udhari")
def add_udhari(cid: int, b: UdhariIn, u=Depends(need("barber")), db=Depends(get_db)):
    my_customer(db, u, cid)
    bal = balance(db, u.id, cid)
    db.add(Payment(barber_id=u.id, customer_id=cid, amount=-b.amount, method="debit", note=(b.note or "").strip() or None))
    notify(db, cid, "उधार नोंदवले", f"{u.name} यांच्याकडे ₹{b.amount} उधार नोंदवले. एकूण बाकी ₹{bal + b.amount}.", "payment")
    db.commit()
    return {"balance": bal + b.amount}


def own_booking(db, u, aid):
    a = db.get(Appointment, aid)
    if not a or a.status not in ACTIVE or u.id not in (a.customer_id, a.barber_id):
        raise HTTPException(404, "भेट सापडली नाही")
    return a


@app.post("/api/appointments/{aid}/cancel")
def cancel(aid: int, b: CancelIn = CancelIn(), u=Depends(current_user), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if u.role == "customer" and a.status == "in_progress":
        raise HTTPException(400, "सेवा सुरू झाली आहे, आता रद्द करता येणार नाही")
    reason = (b.reason or "").strip()
    if u.role == "barber" and len(reason) < 2:
        raise HTTPException(400, "रद्द करण्याचे कारण लिहा")
    a.status, a.cancel_reason, a.completed_at = "cancelled", reason or None, now()
    release(db, a)
    if u.role == "barber":
        notify(db, a.customer_id, "तुमची भेट रद्द झाली", f"{u.name} यांनी तुमची भेट रद्द केली. कारण: {reason}", "cancel")
    db.commit()
    refresh_delays(db, db.get(User, a.barber_id))
    return {"ok": True}


def move_booking(db, u, aid, b, early):
    a = own_booking(db, u, aid)
    if a.status != "booked":
        raise HTTPException(400, "सुरू झालेल्या सेवेची वेळ बदलता येत नाही")
    d, s = check_when(b.date, b.time, a.duration_min, u)
    if early and a.kind == "slot" and datetime.combine(date.fromisoformat(d), dtime.fromisoformat(s[0])) >= slot_dt(a):
        raise HTTPException(400, "नवीन वेळ सध्याच्या वेळेपेक्षा आधीची असावी")
    old = fmt_slot(a.slot_date, a.slot_time) if a.kind == "slot" else "रांग"
    release(db, a)  # the old slot is free the moment the booking moves
    db.flush()
    a.kind, a.delay_notified = "slot", 0
    hold(db, a, d, s)
    reason = (b.reason or "").strip()
    if early:
        notify(db, a.customer_id, "तुमची भेट लवकर घेतली", f"{u.name} यांनी तुमची भेट {old} वरून {fmt_slot(d, s[0])} ला लवकर घेतली." + (f" कारण: {reason}." if reason else "") + " जमत नसल्यास न्हाव्याशी बोला किंवा भेट रद्द करा.", "reschedule")
    else:
        notify(db, a.customer_id, "भेटीची वेळ बदलली", f"{u.name} यांनी तुमची भेट {old} वरून {fmt_slot(d, s[0])} ला हलवली." + (f" कारण: {reason}" if reason else ""), "reschedule")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "ही वेळ आत्ताच आरक्षित झाली. कृपया दुसरी वेळ निवडा")
    refresh_delays(db, u)
    return {"ok": True}


@app.post("/api/appointments/{aid}/reschedule")
def reschedule(aid: int, b: RescheduleIn, u=Depends(need("barber")), db=Depends(get_db)):
    return move_booking(db, u, aid, b, False)


@app.post("/api/appointments/{aid}/prepone")  # bring a booking forward; its old slot is freed immediately
def prepone(aid: int, b: RescheduleIn, u=Depends(need("barber")), db=Depends(get_db)):
    return move_booking(db, u, aid, b, True)


@app.post("/api/appointments/{aid}/prepone-request")  # customer: "I can come earlier"
def prepone_request(aid: int, u=Depends(need("customer")), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if a.customer_id != u.id or a.status != "booked" or a.kind != "slot":
        raise HTTPException(400, "ही विनंती फक्त ठरलेल्या वेळेच्या भेटीसाठी आहे")
    if a.prepone_req_at and now() - a.prepone_req_at < timedelta(minutes=10):
        raise HTTPException(400, "विनंती आधीच पाठवली आहे, थोडा वेळ थांबा")
    a.prepone_req_at = now()
    notify(db, a.barber_id, "लवकर येण्याची विनंती", f"{u.name} यांना भेट ({fmt_slot(a.slot_date, a.slot_time)}) लवकर हवी आहे. वेळ मोकळी असल्यास 'आधी घ्या' दाबा.", "prepone")
    db.commit()
    return {"ok": True}


@app.post("/api/appointments/{aid}/start")  # barber accepts the appointment: the timer starts now
def start(aid: int, u=Depends(need("barber")), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if a.barber_id != u.id or a.status != "booked":
        raise HTTPException(400, "ही भेट आधीच सुरू झाली आहे")
    if db.query(Appointment).filter_by(barber_id=u.id, status="in_progress").first():
        raise HTTPException(400, "आधी सुरू असलेली सेवा पूर्ण करा")
    if a.kind == "slot" and now() < slot_dt(a) - timedelta(minutes=START_EARLY):
        raise HTTPException(400, f"ही भेट {fmt_slot(a.slot_date, a.slot_time)} ची आहे. आधी सुरू करायची असल्यास प्रथम 'आधी घ्या' / 'वेळ बदला' ने आधीची वेळ द्या.")
    a.status, a.started_at = "in_progress", now()
    notify(db, a.customer_id, "तुमची सेवा सुरू झाली", f"{u.name} यांनी तुमची भेट स्वीकारली आणि सेवा सुरू केली.", "start")
    db.commit()
    refresh_delays(db, u)
    return {"ok": True}


@app.post("/api/appointments/{aid}/complete")
def complete(aid: int, b: CompleteIn, u=Depends(need("barber")), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    if a.status != "in_progress":
        raise HTTPException(400, "आधी 'स्वीकारा व सुरू करा' दाबा")
    total = a.total or 0
    if b.paid > total:
        raise HTTPException(400, "भरलेली रक्कम बिलापेक्षा जास्त असू शकत नाही")
    a.status, a.completed_at = "completed", now()
    a.taken_min = max(1, round((a.completed_at - a.started_at).total_seconds() / 60)) if a.started_at else None
    release(db, a)
    if b.paid:
        db.add(Payment(barber_id=u.id, customer_id=a.customer_id, appointment_id=a.id, amount=b.paid, method=b.method))
    due = total - b.paid
    notify(db, a.customer_id, "सेवा पूर्ण झाली", f"एकूण ₹{total}, भरले ₹{b.paid}" + (f", बाकी (उधार) ₹{due}" if due else "") + (f". लागलेला वेळ {a.taken_min} मिनिटे" if a.taken_min else "") + ". धन्यवाद!", "done")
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
            raise HTTPException(500, "PDF सपोर्ट सर्व्हरवर उपलब्ध नाही")
        except Exception:
            raise HTTPException(400, "PDF वाचता आली नाही")
        if len(pdf) != 1:
            raise HTTPException(400, "PDF मध्ये फक्त १ पान असावे")
        w, h = pdf[0].get_size()
        return pdf[0].render(scale=min(3.0, 2400 / max(w, h, 1))).to_pil().convert("RGB"), "pdf"
    kind = "jpg" if raw[:3] == b"\xff\xd8\xff" else "png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else None
    if not kind:
        raise HTTPException(400, "फक्त JPG, PNG किंवा १ पानी PDF फाईल चालेल")
    try:
        Image.MAX_IMAGE_PIXELS = 30_000_000
        img = Image.open(BytesIO(raw))
        img.load()
    except Exception:
        raise HTTPException(400, "फोटो वाचता आला नाही")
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
        raise HTTPException(404, "QR सापडला नाही")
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
        raise HTTPException(400, "फाईल चुकीची आहे")
    if not raw or len(raw) > MAX_UPLOAD:
        raise HTTPException(400, "फाईल ४ MB पेक्षा लहान असावी")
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
        raise HTTPException(404, "न्हावी सापडले नाहीत")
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
        raise HTTPException(400, "या न्हाव्याकडे तुमची कोणतीही रक्कम बाकी नाही")
    if b.amount > free:
        raise HTTPException(400, f"रक्कम बाकी रकमेपेक्षा (₹{free}) जास्त असू शकत नाही")
    utr = (b.utr or "").strip().upper()
    if utr and not re.fullmatch(r"[A-Z0-9]{6,30}", utr):
        raise HTTPException(400, "UTR / व्यवहार क्रमांक चुकीचा आहे")
    if db.query(PayClaim).filter_by(barber_id=bar.id, customer_id=u.id, status="pending").count() >= 3:
        raise HTTPException(400, "आधीची पेमेंट पडताळणी बाकी आहे, थोडा वेळ थांबा")
    c = PayClaim(barber_id=bar.id, customer_id=u.id, amount=b.amount, utr=utr or None)
    db.add(c)
    db.flush()
    notify(db, bar.id, "पेमेंट कळवले", f"{u.name} यांनी ₹{b.amount} भरल्याचे कळवले" + (f" (UTR {utr})" if utr else "") + ". कृपया तपासून पुष्टी द्या.", "payment")
    db.commit()
    return claim_out(db, c, barber=True)


@app.get("/api/my/claims")
def my_claims(u=Depends(need("customer")), db=Depends(get_db)):
    return [claim_out(db, c, barber=True) for c in db.query(PayClaim).filter_by(customer_id=u.id).order_by(PayClaim.id.desc()).limit(50)]


def pending_claim(db, u, cid):
    c = db.query(PayClaim).filter_by(id=cid, barber_id=u.id, status="pending").first()
    if not c:
        raise HTTPException(404, "पेमेंट सापडले नाही")
    return c


@app.post("/api/barber/claims/{cid}/confirm")
def claim_confirm(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = pending_claim(db, u, cid)
    bal = balance(db, u.id, c.customer_id)
    if c.amount > bal:
        raise HTTPException(400, f"रक्कम बाकी उधारपेक्षा (₹{max(bal, 0)}) जास्त आहे. हे पेमेंट नाकारा.")
    if c.utr and db.query(PayClaim).filter(PayClaim.utr == c.utr, PayClaim.status == "confirmed").first():
        raise HTTPException(400, "हा UTR आधीच वापरला गेला आहे")
    c.status, c.decided_at = "confirmed", now()
    db.add(Payment(barber_id=u.id, customer_id=c.customer_id, amount=c.amount, method="upi", note=(f"UTR {c.utr}" if c.utr else "UPI (ग्राहकाने कळवले)")))
    notify(db, c.customer_id, "पेमेंट मिळाले ✓", f"{u.name} यांना ₹{c.amount} मिळाले. पावती क्र. R{c.id:05d}. बाकी ₹{bal - c.amount}.", "payment")
    db.commit()
    return {"balance": bal - c.amount, "receipt": f"R{c.id:05d}"}


@app.post("/api/barber/claims/{cid}/reject")
def claim_reject(cid: int, u=Depends(need("barber")), db=Depends(get_db)):
    c = pending_claim(db, u, cid)
    c.status, c.decided_at = "rejected", now()
    notify(db, c.customer_id, "पेमेंट मिळाले नाही", f"{u.name} यांना ₹{c.amount} चे पेमेंट सापडले नाही. कृपया तपासा किंवा न्हाव्याशी बोला.", "payment")
    db.commit()
    return {"ok": True}


# ---------- notifications ----------
@app.get("/api/notifications")
def notifications(u=Depends(current_user), db=Depends(get_db)):
    rows = db.query(Notification).filter_by(user_id=u.id).order_by(Notification.id.desc()).limit(30).all()
    return dict(unread=sum(1 for n in rows if not n.read), items=[dict(id=n.id, title=n.title, body=n.body, kind=n.kind, read=n.read, when=fmt_dt(n.created_at)) for n in rows])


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
        raise HTTPException(404, "सापडले नाही")
    return FileResponse(BASE / "static" / "index.html")
