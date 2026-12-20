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

## Scheduling rules
- **Lunch:** each barber sets a lunch time on the Today page; no slot (and no visit that would run into it) is offered then, and queue waits include the remaining lunch.
- **Prepone:** a slot booking cannot be started before its time. The barber brings it forward with "आधी घ्या" (offered automatically when the barber is free and an earlier slot is open) or "वेळ बदला". The old slot is freed immediately and the customer is notified. Customers can send a "लवकर यायचे आहे?" request.
- **Running late / early:** expected start times of today's later bookings follow the service in progress. A service that overruns pushes them back; customers are notified when their expected time moves by 10+ minutes, and again when it is back to normal. A service that finishes early frees its remaining booked slots at once.
- **Cancel / reschedule:** a cancelled booking (by barber or customer) frees its slot immediately.
- **Notifications:** every notification can be marked read or deleted; there are also "mark all read" and "clear all" buttons.
- `START_EARLY_MINUTES` (default 0) allows starting a slot booking a few minutes early.

## Payments (UPI) and login security
- **Barber payment QR:** on the *सेवा व पेमेंट QR* page the barber uploads a JPG, PNG or one-page PDF of their PhonePe / GPay / Paytm QR. The app stores it, reads the UPI ID from it (or the barber types the ID), and shows it to customers.
- **Customer pays:** in *इतिहास* the customer taps **UPI ने पैसे भरा** for any udhari: the phone's UPI apps open (PhonePe, Google Pay, Paytm or any app) with the barber's UPI ID and the amount filled in. Customers can also scan the QR from another phone.
- **Acknowledgement:** a personal QR gives the app no payment status, so the customer taps **मी पैसे दिले** (optionally adding the UTR) and the barber confirms **मिळाले** in the app. Only then is the payment recorded, the udhari reduced, and the customer gets a notification with a receipt number (R00001...). Reusing a UTR is blocked. For fully automatic payment confirmation you would need a payment gateway (PhonePe PG, Razorpay, Cashfree...) with webhooks.
- **JWT:** logins are JWTs in a secure HttpOnly cookie (7 days). Each user has a token version, so a password reset or deactivation immediately invalidates every older login.
- Needs `Pillow`, `numpy`, `zxing-cpp`, `pypdfium2` (in `requirements.txt`).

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
