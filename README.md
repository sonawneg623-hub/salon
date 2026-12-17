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

## Flows
- Admin adds barber (name + username) -> gets an 8-character code -> barber registers with username + code + password.
- Barber adds customer the same way -> customer registers with username + code + **10-digit mobile** + password.
- "नवीन कोड" / "पासवर्ड रीसेट" issues a fresh code; deactivating cancels that person's booked appointments.
- Customer: join queue or pick a fixed slot (DB-enforced first come, first served), one active booking at a time, can cancel.
- Salon hours/slot length: `OPEN_AT`, `CLOSE_AT`, `SLOT_MINUTES` (IST). App name: `APP` in `static/app.js`.
