"""सलून बुकिंग — FastAPI backend (admin / barber / customer)."""
import os, re, secrets
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal, Optional
from zoneinfo import ZoneInfo

import bcrypt, jwt
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, field_validator
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, String, create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import declarative_base, sessionmaker

BASE = Path(__file__).resolve().parent.parent
IST = ZoneInfo("Asia/Kolkata")
OPEN_AT, CLOSE_AT = os.getenv("OPEN_AT", "10:00"), os.getenv("CLOSE_AT", "21:00")
SLOT_MIN = int(os.getenv("SLOT_MINUTES", "30"))
SECRET = os.getenv("SECRET_KEY", "dev-only-change-me")
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "0") == "1"
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def now():
    return datetime.now(IST).replace(tzinfo=None)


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


_active = text("status='booked' AND kind='slot'")


class Appointment(Base):
    __tablename__ = "appointments"
    id = Column(Integer, primary_key=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    barber_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(5), nullable=False)  # queue | slot
    slot_date = Column(String(10))
    slot_time = Column(String(5))
    status = Column(String(10), default="booked", nullable=False)  # booked | completed | cancelled
    created_at = Column(DateTime, default=now)
    completed_at = Column(DateTime)
    # one active booking per barber per slot, enforced by the database (first come, first served)
    __table_args__ = (Index("uq_active_slot", "barber_id", "slot_date", "slot_time", unique=True,
                            sqlite_where=_active, postgresql_where=_active),)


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
    return jwt.encode({"sub": str(u.id), "exp": datetime.now(timezone.utc) + timedelta(days=7)}, SECRET, algorithm="HS256")


def current_user(request: Request, db=Depends(get_db)):
    try:
        uid = int(jwt.decode(request.cookies.get("t", ""), SECRET, algorithms=["HS256"])["sub"])
    except Exception:
        raise HTTPException(401, "कृपया लॉगिन करा")
    u = db.get(User, uid)
    if not u or not u.is_active or not u.password_hash:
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


def _pw(v):
    if not 6 <= len(v) <= 64:
        raise ValueError("पासवर्ड ६ ते ६४ अक्षरांचा असावा")
    return v


def _mobile(v):
    v = re.sub(r"\s", "", v)
    if not re.fullmatch(r"[6-9]\d{9}", v):
        raise ValueError("१० अंकी वैध भारतीय मोबाईल नंबर टाका")
    return v


class LoginIn(BaseModel):
    username: str
    password: str


class PersonIn(BaseModel):
    name: str
    username: str
    v_n = field_validator("name")(lambda cls, v: _name(v))
    v_u = field_validator("username")(lambda cls, v: _uname(v))


class PersonEdit(BaseModel):
    name: Optional[str] = None
    username: Optional[str] = None
    is_active: Optional[bool] = None
    v_n = field_validator("name")(lambda cls, v: v if v is None else _name(v))
    v_u = field_validator("username")(lambda cls, v: v if v is None else _uname(v))


class RegBarber(BaseModel):
    username: str
    code: str
    password: str
    v_u = field_validator("username")(lambda cls, v: _uname(v))
    v_p = field_validator("password")(lambda cls, v: _pw(v))


class RegCustomer(RegBarber):
    mobile: str
    v_m = field_validator("mobile")(lambda cls, v: _mobile(v))


class AvailIn(BaseModel):
    is_available: bool


class BookIn(BaseModel):
    barber_id: int
    kind: Literal["queue", "slot"]
    date: Optional[str] = None
    time: Optional[str] = None


def person(u):
    return dict(id=u.id, role=u.role, name=u.name, username=u.username, mobile=u.mobile, is_active=u.is_active,
                is_available=u.is_available, registered=bool(u.password_hash),
                code=None if u.password_hash else u.invite_code)


# ---------- app ----------
@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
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


# ---------- people management: admin -> barbers, barber -> own customers ----------
def cancel_booked(db, uid):
    for a in db.query(Appointment).filter(Appointment.status == "booked",
                                          (Appointment.customer_id == uid) | (Appointment.barber_id == uid)):
        a.status = "cancelled"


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
        if own_only:
            q = q.filter(User.created_by == who.id)
        return [person(p) for p in q.order_by(User.name)]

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
                cancel_booked(db, p.id)
        save(db)
        return person(p)

    @app.post(prefix + "/{pid}/code")  # new code for unregistered, or password reset for registered
    def recode(pid: int, who=Depends(guard), db=Depends(get_db)):
        p = find(db, who, pid)
        p.password_hash, p.invite_code, p.is_available = None, new_code(db), False
        save(db)
        return person(p)

    @app.delete(prefix + "/{pid}")
    def remove(pid: int, who=Depends(guard), db=Depends(get_db)):
        p = find(db, who, pid)
        db.query(Appointment).filter((Appointment.customer_id == p.id) | (Appointment.barber_id == p.id)).delete(synchronize_session=False)
        db.query(User).filter(User.created_by == p.id).update({User.created_by: None}, synchronize_session=False)
        db.delete(p)
        db.commit()
        return {"ok": True}


mount_people("/api/admin/barbers", "barber", need("admin"), False)
mount_people("/api/barber/customers", "customer", need("barber"), True)


# ---------- availability, slots, appointments ----------
@app.patch("/api/barber/availability")
def availability(b: AvailIn, u=Depends(need("barber")), db=Depends(get_db)):
    u.is_available = b.is_available
    db.commit()
    return person(u)


def slot_times():
    t, end, out = datetime.strptime(OPEN_AT, "%H:%M"), datetime.strptime(CLOSE_AT, "%H:%M"), []
    while t < end:
        out.append(t.strftime("%H:%M"))
        t += timedelta(minutes=SLOT_MIN)
    return out


def queue_pos(db, a):
    return db.query(Appointment).filter(Appointment.barber_id == a.barber_id, Appointment.kind == "queue",
                                        Appointment.status == "booked", Appointment.id <= a.id).count()


@app.get("/api/barbers")
def barbers(u=Depends(need("customer")), db=Depends(get_db)):
    bs = db.query(User).filter(User.role == "barber", User.is_active == True, User.password_hash.isnot(None)).order_by(User.name).all()  # noqa: E712
    out = []
    for b in bs:
        n = db.query(Appointment).filter_by(barber_id=b.id, kind="queue", status="booked").count()
        out.append(dict(id=b.id, name=b.name, is_available=b.is_available, queue=n))
    return out


@app.get("/api/slots")
def slots(barber_id: int, date_: Optional[str] = Query(None, alias="date"), u=Depends(need("customer")), db=Depends(get_db)):
    today = now().date()
    dates = [(today + timedelta(days=i)).isoformat() for i in range(7)]
    d = date_ or dates[0]
    if d not in dates:
        raise HTTPException(400, "तारीख चुकीची आहे")
    taken = {a.slot_time for a in db.query(Appointment).filter_by(barber_id=barber_id, slot_date=d, kind="slot", status="booked")}
    cur = now().strftime("%H:%M")
    return dict(dates=dates, date=d, slots=[dict(time=t, free=t not in taken and not (d == dates[0] and t <= cur)) for t in slot_times()])


@app.post("/api/appointments")
def book(b: BookIn, u=Depends(need("customer")), db=Depends(get_db)):
    bar = db.get(User, b.barber_id)
    if not bar or bar.role != "barber" or not bar.is_active or not bar.password_hash:
        raise HTTPException(404, "न्हावी सापडले नाहीत")
    if not bar.is_available:
        raise HTTPException(400, "हे न्हावी सध्या उपलब्ध नाहीत")
    if db.query(Appointment).filter_by(customer_id=u.id, status="booked").first():
        raise HTTPException(400, "तुमची एक भेट आधीच आरक्षित आहे. नवीन बुकिंगसाठी आधी ती रद्द करा")
    a = Appointment(customer_id=u.id, barber_id=bar.id, kind=b.kind)
    if b.kind == "slot":
        today = now().date()
        try:
            d = date.fromisoformat(b.date or "")
        except ValueError:
            raise HTTPException(400, "तारीख चुकीची आहे")
        if not today <= d <= today + timedelta(days=6) or b.time not in slot_times() or (d == today and b.time <= now().strftime("%H:%M")):
            raise HTTPException(400, "ही वेळ निवडता येणार नाही")
        a.slot_date, a.slot_time = d.isoformat(), b.time
    db.add(a)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "ही वेळ आत्ताच कोणीतरी आरक्षित केली. कृपया दुसरी वेळ निवडा")
    return {"id": a.id}


@app.get("/api/my/appointments")
def mine(u=Depends(need("customer")), db=Depends(get_db)):
    out = []
    for a in db.query(Appointment).filter_by(customer_id=u.id, status="booked"):
        out.append(dict(id=a.id, kind=a.kind, barber=db.get(User, a.barber_id).name, date=a.slot_date, time=a.slot_time,
                        pos=queue_pos(db, a) if a.kind == "queue" else None))
    return out


@app.get("/api/barber/appointments")
def barber_list(u=Depends(need("barber")), db=Depends(get_db)):
    rows = db.query(Appointment).filter_by(barber_id=u.id, status="booked").all()

    def item(a):
        c = db.get(User, a.customer_id)
        return dict(id=a.id, kind=a.kind, customer=c.name, mobile=c.mobile, date=a.slot_date, time=a.slot_time,
                    pos=queue_pos(db, a) if a.kind == "queue" else None)
    q = sorted((a for a in rows if a.kind == "queue"), key=lambda a: a.id)
    s = sorted((a for a in rows if a.kind == "slot"), key=lambda a: (a.slot_date, a.slot_time))
    return dict(queue=[item(a) for a in q], slots=[item(a) for a in s])


def own_booking(db, u, aid):
    a = db.get(Appointment, aid)
    if not a or a.status != "booked" or u.id not in (a.customer_id, a.barber_id):
        raise HTTPException(404, "भेट सापडली नाही")
    return a


@app.post("/api/appointments/{aid}/cancel")
def cancel(aid: int, u=Depends(current_user), db=Depends(get_db)):
    own_booking(db, u, aid).status = "cancelled"
    db.commit()
    return {"ok": True}


@app.post("/api/appointments/{aid}/complete")
def complete(aid: int, u=Depends(need("barber")), db=Depends(get_db)):
    a = own_booking(db, u, aid)
    a.status, a.completed_at = "completed", now()
    db.commit()
    return {"ok": True}


# ---------- PWA / static ----------
@app.get("/sw.js")
def sw():
    return FileResponse(BASE / "static" / "sw.js", media_type="application/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/")
def index():
    return FileResponse(BASE / "static" / "index.html")


app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
