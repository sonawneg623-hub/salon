# सलून बुकिंग (Marathi PWA) — FastAPI + Postgres (Supabase)

UI is Marathi only. Roles: admin, barber (न्हावी), customer (ग्राहक).

## Run locally
```
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # then: export $(grep -v '^#' .env | xargs)
uvicorn app.main:app --reload
```
With `DATABASE_URL` empty it uses a local `salon.db` (SQLite). Open http://localhost:8000 and log in with ADMIN_USERNAME / ADMIN_PASSWORD (the admin is created on first start).

## Supabase (database)
Supabase is PostgreSQL, not SQLite. Project Settings > Database > Connection string > **Session pooler**
(works on Render; the direct host is IPv6-only). Use it as `DATABASE_URL`, e.g.
`postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`.
Tables are created automatically on startup.

## Render (web service)
Push to GitHub > New > Blueprint (uses `render.yaml`) > set `DATABASE_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`. HTTPS is automatic, so the PWA is installable. Free tier sleeps after idle, so the first request is slow.

## Pages (real URLs)
- `/login`, `/register`, `/register/barber`
- Admin: `/admin`
- Barber: `/barber` (today), `/barber/customers`, `/barber/services`, `/barber/udhari`, `/barber/history`
- Customer: `/customer`, `/customer/history`
Every URL can be refreshed or bookmarked; logged-out visitors are sent to `/login`, and a role can only open its own pages.

## Flows
- Admin adds barber (name + username) -> 8-character code -> barber registers with username + code + password.
- Barber adds customer the same way -> customer registers with username + code + **10-digit mobile** + password (one mobile = one customer).
- **Services:** each barber sets price and time per service (haircut, shave, fancy shave, spa, bleach, hair colour are pre-created; add more). Only services switched on with a price are shown to customers.
- **Booking:** customer picks one or more services (total price and time are shown), then joins the queue or picks a slot. A booking blocks as many consecutive slots as its services need; double-booking is blocked by the database.
- **Barber actions:** complete (bill: amount received, cash/UPI; the rest becomes *credit/udhaar*), reschedule, or cancel (a reason is required).
- **Notifications:** the customer gets a bell notification for cancel (with reason), reschedule (old and new time), bill, and credit payments. With permission, the phone also shows a notification while the app is open or installed. True push while the app is fully closed needs Web Push (VAPID keys), which is not included.
- **Tracking:** barber history (today / 7 days / all) shows completed count, billed, received and outstanding credit; each customer has a history and a "collect payment" action; customers see their own history and what they owe.
- Existing databases are upgraded automatically on startup (new columns/tables are added).
- Salon hours/slot length: `OPEN_AT`, `CLOSE_AT`, `SLOT_MINUTES` (IST). App name: `APP` in `static/app.js`.
