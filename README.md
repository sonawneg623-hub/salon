# Raj Faded Studio — Marathi salon booking PWA (FastAPI + Postgres/Supabase)

UI is Marathi only. Roles: admin, barber (न्हावी), customer (ग्राहक).

## Run locally
```
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # then: export $(grep -v '^#' .env | xargs)
uvicorn app.main:app --reload
```
With `DATABASE_URL` empty it uses a local `salon.db` (SQLite). Open http://localhost:8000 and log in with ADMIN_USERNAME / ADMIN_PASSWORD (the admin is created on first start).

## Deploy: Supabase (database) + Render (web service)
1. **Supabase:** create a project (save the database password; prefer letters and digits, otherwise URL-encode special characters such as `@` -> `%40`). Click **Connect** at the top of the project page and copy the **Session pooler** string:
   `postgresql://postgres.<project-ref>:<password>@aws-<n>-<region>.pooler.supabase.com:5432/postgres`
   Do not use the "Direct connection" string: it is IPv6-only and Render cannot reach it.
2. **GitHub:** push this folder to a (private) GitHub repository. `.gitignore` already keeps `.env` and `salon.db` out.
3. **Render:** New > Blueprint > pick the repo (it reads `render.yaml`) and fill in the three prompted values:
   `DATABASE_URL` (the Supabase string above), `ADMIN_USERNAME`, `ADMIN_PASSWORD`. `SECRET_KEY` is generated automatically.
4. When the deploy is live, open `https://<your-service>.onrender.com`, log in as the admin, and add the first barber.
Tables are created automatically on first start, and row-level security is switched on for all of them so Supabase's public API cannot read your data (the app connects as the table owner, so it is unaffected).
Free plans: the Render web service sleeps after 15 idle minutes (first visit then takes about a minute), and a free Supabase project can be paused after a period of inactivity.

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
- Salon hours/slot length: `OPEN_AT`, `CLOSE_AT`, `SLOT_MINUTES` (IST). Studio name: `APP` in `static/app.js` and `static/manifest.json`; logo and icons live in `static/` (`logo-gold.webp`, `emblem.webp`, `icon-*.png`).

## Themes
`static/style.css` is the black-and-gold luxury theme. The earlier multicolour theme is kept as `static/themes/multicolor.css`: to use it, copy that file over `static/style.css` (the page markup is the same) and bump the `?v=` number in `static/index.html`.
