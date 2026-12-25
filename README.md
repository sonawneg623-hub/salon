# Raj Faded Studio — Marathi salon booking PWA (FastAPI + Postgres/Supabase)

The app is in Marathi and English: the **English / मराठी** button switches it, and each device remembers the choice (Marathi by default). Screen text is written as `L("मराठी", "English")` in `static/app.js` and `app/main.py`; add both when you add text. Text people type (names, reasons, custom services) is not translated. Roles: admin, barber (न्हावी), customer (ग्राहक).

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
- `/` — public homepage. The admin edits its address, map link, contact numbers and services at `/admin/site` (**Edit homepage**).
- Services have a Marathi and an English name; barbers enter both.
- `/login`, `/register`, `/register/barber`, `/join/<code>` (from the barber's QR)
- Admin: `/admin`
- Barber: `/barber` (today), `/barber/customers`, `/barber/services`, `/barber/udhari`, `/barber/history`
- Customer: `/customer`, `/customer/history`
Every URL can be refreshed or bookmarked; logged-out visitors are sent to `/login`, and a role can only open its own pages.

## Flows
- Admin adds barber (name + username) -> 8-character code -> barber registers with username + code + password.
- **Customer registration:** every barber has one permanent QR (*आज* page button, or top of *ग्राहक*). The customer scans it and enters **name, mobile number, password**; they are linked to that barber. They log in with mobile + password. A mobile number can have only one account; scanning another barber's QR while logged in (or logging in after scanning) adds that barber.
- Customers see and book only the barbers whose QR they scanned. Customers who existed before this change stay linked to their barbers and log in with their mobile number.
- A forgotten password is reset by the barber (*ग्राहक* > नवीन पासवर्ड). Customers shared by two barbers cannot be edited, reset or deleted by either one.
- The QR link uses `RENDER_EXTERNAL_URL` (set by Render) or `PUBLIC_URL` if you add a custom domain.

## Shop open / close
- Barber sets daily opening and closing times, and taps **दुकान उघडा** each day. **आज सुट्टी** / **दुकान बंद करा** close it by hand.
- The shop closes by itself at closing time. A service in progress is marked completed; the barber then records the money under **पेमेंट नोंदवा** (nothing is added to udhari before that).
- While the running service (plus anything already booked) leaves no room before closing, the barber shows as unavailable for today.
- **Expiry:** a time booking that is not accepted within 15 minutes of its time expires; the slot is freed, both sides are notified and the customer can book again. The 15 minutes do not run while the barber is serving someone else or at lunch. If the shop is closed, the booking gets first priority instead.
- The queue and reserved times share one timeline: queue waits skip over reservations and lunch, and a time already needed by the queue cannot be reserved by a customer.
- After 8 wrong passwords a login is locked for 15 minutes. The admin can reset any customer's password. A customer who owes money cannot be deleted.
- A service completed automatically at closing can be marked **सेवा झाली नाही** (no bill).
- **Walk-ins:** *आज* page > **थेट आलेला ग्राहक जोडा** adds someone to the queue with just a name (mobile optional). If they later register by QR with that mobile, their history comes with them.
- **Days off:** weekly offs and dates are set under **सुट्टीचे दिवस**. Times cannot be reserved on them; customers already booked are notified. Opening the shop on such a day overrides it.
- The queue is open only while the shop is open. Time slots can be reserved in advance.
- **First priority:** a booking the shop could not serve is kept. At the next opening it gets the earliest time; other bookings move only if they collide, and everyone affected is notified. A booking up to 10 minutes past its time does not count as missed.
- On a sleeping free Render service, closing is applied (with the correct closing time) on the next request.

- **Services:** each barber sets price and time per service (haircut, shave, fancy shave, spa, bleach, hair colour are pre-created; add more). Only services switched on with a price are shown to customers.
- **Booking:** customer picks one or more services (total price and time are shown), then joins the queue or picks a slot. A booking blocks as many consecutive slots as its services need; double-booking is blocked by the database.
- **Barber actions:** complete (bill: amount received, cash/UPI; the rest becomes *credit/udhaar*), reschedule, or cancel (a reason is required).
- **Notifications:** the customer gets a bell notification for cancel (with reason), reschedule (old and new time), bill, and credit payments. With permission, the phone also shows a notification while the app is open or installed. True push while the app is fully closed needs Web Push (VAPID keys), which is not included.
- **Tracking:** barber history (today / 7 days / all) shows completed count, billed, received and outstanding credit; each customer has a history and a "collect payment" action; customers see their own history and what they owe.
- Existing databases are upgraded automatically on startup (new columns/tables are added).
- Default shop hours/slot length: `OPEN_AT`, `CLOSE_AT`, `SLOT_MINUTES` (IST); each barber can change their own hours. Studio name: `APP` in `static/app.js` and `static/manifest.json`; logo and icons live in `static/` (`logo-gold.webp`, `emblem.webp`, `icon-*.png`).

## Themes
`static/style.css` is the black-and-gold luxury theme. The earlier multicolour theme is kept as `static/themes/multicolor.css`: to use it, copy that file over `static/style.css` (the page markup is the same) and bump the `?v=` number in `static/index.html`.

## Phone notifications and live queue

- Customers and barbers tap **Turn on notifications** once on each phone. Messages then arrive even when the app is closed. Android: Chrome works directly. iPhone (iOS 16.4+): first add the app to the home screen (Share -> Add to Home Screen) and turn notifications on from there.
- Push needs HTTPS (Render is fine; `http://localhost` also works for testing, a plain `http://192.168.x.x` address does not).
- No keys to set up: they are created on first use and stored in the database.
- The admin sets how early the "your turn is near" message is sent (Website page, 5 to 60 minutes; default 5).
- The customer's screen shows how many people are before them and updates by itself. This assumes one server process (the default).
- **Render free plan:** the server sleeps when nobody is using it, and a sleeping server sends no reminders. Add a free uptime monitor (for example UptimeRobot) that opens `https://<your-app>/healthz` every 5 minutes.

## Cancellations, delays and time changes

- A customer cancelling or changing time alerts the barber at once. The old time is freed immediately.
- Today's given-up times appear under **Freed times** on the barber's Today page; **Add walk-in** puts a customer straight into one. The walk-in form also has a **When** choice (queue or a free time).
- When a service runs past its estimated time, the next customer (queue no. 1, and any reserved customer who is due) is asked to wait, and is told again as soon as the chair is free.
- Customers can tap **Change time** on their booking until the service starts.

- Days off can be removed: **Remove today's day off** on the barber's shop card, or tap any saved day or weekday there. Customers with affected bookings are told.

## Daily running rules

- The barber is alerted about every new booking.
- Changing lunch or shop hours asks each affected customer to tap **Change time**. Their booking is kept.
- A queue customer who could not be served keeps first place for the next day the shop opens. If that day passes too, or the shop stays shut for 7 days, the entry expires and the customer is told.
- Deleting a barber first tells booked customers. It is refused while any customer owes that barber money; use **Deactivate** instead.
- If a service runs 10 minutes past its estimate, the barber is asked whether it is finished.
- If a walk-in put into a time pushes back people already in the queue, they are told by about how much.

## Automated tests

```
pip install -r requirements-dev.txt
python -m playwright install chromium   # once, for the browser test
pytest
```

The tests use a temporary database and a controlled clock, so your data is never touched. To run them on PostgreSQL, set `TEST_DATABASE_URL` to an empty database whose name contains `test` (its tables are wiped). `.github/workflows/tests.yml` runs everything on GitHub at every push.
