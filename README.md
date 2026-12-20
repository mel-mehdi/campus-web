# UM6P Campus — web client

Unofficial web version of the UM6P Campus app, built on the API documented in `../UM6P-Campus-API.md`.

## Run

    npm start            # http://localhost:3000

Env vars: `PORT` (default 3000), `UPSTREAM` (default https://campus-api.um6p.ma), `NODE_ENV=production` (adds `Secure` to the cookie — use behind HTTPS).

No dependencies; Node 18+.

## Features

- Sign in / out (token kept in an httpOnly cookie; password never stored)
- Home: points, rank, raffle status, today's bookings
- Book: service → activity → date → time slot (respects open days and date limit)
- My bookings: today / upcoming / past, cancel; check-in and stand history
- News & events, campuses, schools, holidays
- Profile: edit name and campus
- Admin: full view of your own account, plus edit your own profile (name, campus, phone, gender) — role/balance/identity stay read-only, as the API rejects them
- API: one button per endpoint of `UM6P-Campus-API.md`, showing the proxied JSON (`service/users` is listed but disabled)

## Design notes

- The browser can't call the Campus API directly (it is a mobile backend, no CORS), so `server.js` proxies a fixed whitelist of endpoints.
- The proxy strips other people's data the API over-shares (`service.users`, `fcm` tokens — findings 1 and 2 in the API doc). `/api/service/users` is deliberately not exposed.
- Lists are fetched page by page (5 items/page upstream), capped at 20 pages per request.
- POSTs require an `x-requested-with: campus-web` header (basic CSRF guard).
