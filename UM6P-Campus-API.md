# UM6P Campus API — Documentation

Unofficial reference for the UM6P Campus mobile app backend, reconstructed from observed app traffic. **This is not an official UM6P API** and may change or be blocked at any time.

- **Base URL:** `https://campus-api.um6p.ma`
- **Last updated:** October 5, 2026

> All sample values below (emails, tokens, IDs) are placeholders. No real personal data from captured responses is reproduced in this document.

---

## Contents

1. [Headers & authentication](#headers--authentication)
2. [Pagination](#pagination)
3. [Technology stack](#technology-stack)
4. [Booking flow](#booking-flow)
5. [Endpoint reference](#endpoint-reference)
6. [Profile fields](#profile-fields)
7. [Rate limiting & response codes](#rate-limiting--response-codes)
8. [Security findings](#security-findings)
9. [Open questions](#open-questions)

---

## Headers & authentication

Every endpoint except login and `GET /api/settings` requires a bearer token obtained from `POST /api/login`.

| Header | Value | Notes |
| --- | --- | --- |
| `authorization` | `bearer <token>` | All protected endpoints |
| `content-type` | Varies | `application/json` for login & profile update; `application/x-www-form-urlencoded; charset=utf-8` for most POSTs; `multipart/form-data` for booking |
| `accept-encoding` | `gzip` | Optional |
| `user-agent` | `Dart/3.6 (dart:io)` | What the official app sends; not confirmed as required |

Authentication is a JSON Web Token. The identity of the caller is carried in the token's `sub` claim — no user ID is sent in request bodies. For multipart requests, let the HTTP client generate the boundary rather than hardcoding one.

---

## Pagination

Most list endpoints use `POST` even though they only read data, and accept a `page` parameter. Responses use a Laravel-style wrapper:

```json
{
  "current_page": 1,
  "data": [ ],
  "first_page_url": "https://campus-api.um6p.ma/api/<path>?page=1",
  "from": 1,
  "last_page": 1,
  "last_page_url": "https://campus-api.um6p.ma/api/<path>?page=1",
  "links": [ ],
  "next_page_url": null,
  "path": "https://campus-api.um6p.ma/api/<path>",
  "per_page": 5,
  "prev_page_url": null,
  "to": 2,
  "total": 2
}
```

**`per_page` is 5.** Clients must page through using `page=1`, `page=2`, … up to `last_page` to retrieve all results. `/api/holiday/list` is the exception: it returns a plain array with no wrapper.

---

## Technology stack

Inferred from response shapes, token structure, and headers (no intrusive probing):

| Layer | Technology | Evidence |
| --- | --- | --- |
| Backend framework | Laravel (PHP) | Paginator wrapper fields; Eloquent relationship nesting; `{success, message}` response shape |
| ORM | Eloquent | Nested related models (`service.users`, `process`, `resources`) |
| Authentication | JWT via `tymon/jwt-auth` | Token header `{"typ":"JWT","alg":"HS256"}`; claims `iss, iat, exp, nbf, jti, sub, prv` (the `prv` claim is specific to this package) |
| Primary database | MySQL / MariaDB (likely) | Default Laravel pairing; integer `id` on users |
| Secondary store | MongoDB (possible) | Appointment `_id` is a 24-char ObjectId, unlike integer IDs elsewhere — suggests `mongodb/laravel-mongodb` for appointments |
| Push notifications | Firebase Cloud Messaging | `fcm` token fields; `APA91b…` token format |
| Rate limiting | Laravel `throttle` middleware | `X-RateLimit-Limit` / `X-RateLimit-Remaining` headers |
| Transport | HTTPS with HSTS; GoDaddy certificate | `Strict-Transport-Security` header; cert chain |

---

## Booking flow

Booking a sports slot chains five calls, each consuming an ID from the previous:

1. `POST /api/login` → `token`
2. `POST /api/service/list` → pick a service `id` → `service_id`
3. `POST /api/prestation/list` (with `service_id`) → pick an offering `id` → `prestation_id`
4. `POST /api/prestation/timeslotes/{prestation_id}` (with a date range) → pick a slot `id` → `timeslote_id`
5. `POST /api/appointment` (with `prestation_id`, `timeslote_id`, dates) → creates the booking

`POST /api/appointment/list` shows bookings; `POST /api/appointment/changestatus` cancels one.

---

## Endpoint reference

| # | Method | Path | Body | Purpose |
| --- | --- | --- | --- | --- |
| 1 | POST | `/api/login` | JSON | Log in, get token |
| 2 | POST | `/api/mypoints` | Empty | Points and rank |
| 3 | GET | `/api/article/list` | None | News articles |
| 4 | POST | `/api/event/list` | Empty | Campus events |
| 5 | GET | `/api/school/list` | None | Schools |
| 6 | POST | `/api/service/list` | Empty | Campus services |
| 7 | POST | `/api/prestation/list` | Form | Offerings of a service |
| 8 | POST | `/api/service/process` | Form | Service policies / PDFs |
| 9 | POST | `/api/service/users` | Form | Service staff ⚠️ see findings |
| 10 | POST | `/api/holiday/list` | Empty | Holidays |
| 11 | POST | `/api/prestation/timeslotes/{prestation_id}` | Form | Available slots |
| 12 | POST | `/api/appointment` | Multipart | Make a booking |
| 13 | POST | `/api/appointment/list` | Form | List reservations ⚠️ see findings |
| 14 | POST | `/api/appointment/changestatus` | Form | Cancel / change a booking |
| 15 | POST | `/api/history/list` | Form | Activity history |
| 16 | POST | `/api/get_user` | Empty | Current user profile |
| 17 | POST | `/api/profile/update` | JSON | Update profile fields |
| 18 | GET | `/api/campus/list` | None | Campuses |
| 19 | GET | `/api/settings` | None (no auth) | App config |

### 1. Login

`POST /api/login` — no auth header. Returns a token for all other calls.

```json
{ "email": "student@um6p.ma", "password": "<password>" }
```

Success (200):

```json
{
  "success": true,
  "token": "<jwt>",
  "user": { "id": 12345, "name": "Student Name", "email": "student@um6p.ma",
            "type": "Student", "role_id": 6, "campus_id": 2, "solde": 0 },
  "topics": ["Role6"]
}
```

Invalid credentials → 400 `{ "success": false, "message": "Login credentials are invalid." }`.

### 2. Points

`POST /api/mypoints`, empty body. → `{ "points", "rank", "tombola", "tombola_points" }`. `tombola` is raffle eligibility; `tombola_points` is the threshold.

### 3. Articles

`GET /api/article/list` — paginated news. Items: `id`, `title`, `description`, plus others.

### 4. Events

`POST /api/event/list`, empty body. Items: `id`, `title`, `summery` (misspelled in the API), plus date/location.

### 5. Schools

`GET /api/school/list` — paginated. Items: `id`, `name`, `logo` (relative path), `description`.

### 6. Services

`POST /api/service/list`, empty body. Items: `id`, `name`, `description`. The `id` is the `service_id` used by endpoints 7–9.

### 7. Prestations

`POST /api/prestation/list` with `page=1&service_id=1370`. Returns a service's offerings (sports, etc.).

```json
{ "id": 8, "name": "Strenght training & Cardio", "capacity": "70",
  "campus_id": 2, "type_id": 1, "service_id": 1370, "duration": "90",
  "max_book": 14, "max_week": 4, "cancel_time": 20, "date_limit": "2026-10-19",
  "availabledays": ["1","2","3","4","5","6"] }
```

`capacity` is a string. Prestations also carry a `json_system` object defining daily open/close windows, and booking limits (`max_book`, `max_week`, `cancel_time` in minutes).

### 8. Service policies

`POST /api/service/process` with `page=1&service_id=1370`. Returns regulations/documents. Items: `id`, `name`, `description`, `file` (relative path to a PDF).

### 9. Service staff ⚠️

`POST /api/service/users` with `page=1&service_id=1370`. Returns staff managing a service: `id`, `name`, `email`, `phone`, `avatar`. **Also exposes sensitive fields — see [Security findings](#security-findings).**

### 10. Holidays

`POST /api/holiday/list`, empty body. Returns a **plain array** (no pagination):

```json
[ { "description": "Green march", "isOff": "1", "date": "..." } ]
```

`isOff` is the string `"0"` or `"1"`.

### 11. Time slots

`POST /api/prestation/timeslotes/{prestation_id}` with `page=1&date_start=2025-10-09&date_end=2025-10-09` (dates `YYYY-MM-DD`). Items: `id`, `time_start` (`"07:30"`), `time_end`.

### 12. Make a booking

`POST /api/appointment`, `multipart/form-data`:

| Field | Example |
| --- | --- |
| `prestation_id` | `8` |
| `timeslote_id` | `187422` |
| `date_start` | `2025-10-09` |
| `date_end` | `2025-10-09` |

Both success and failure return **HTTP 200** — check the body:

```json
{ "success": true,  "message": "Reservation created successfully" }
{ "success": false, "message": "You have exceeded the number of reservations of one day" }
```

### 13. List reservations ⚠️

`POST /api/appointment/list` with `page=1&type=booking&period_filter=today`. `period_filter` ∈ `today | upcoming | past`.

Each reservation (caller's own fields):

```json
{ "_id": "<objectid>", "user_id": 3012, "hall_id": 8,
  "date_start": "2026-10-12 07:30", "date_end": "2026-10-12 09:00",
  "code_qr": "<qr>", "number": 1, "status": 0, "Cancancel": 1,
  "service_id": 1370, "checkout": 0 }
```

`_id` is the `appointment_id` for cancellation. **The response also embeds the full related `service` object, including its entire staff list — see [Security findings](#security-findings).** Clients should read only the caller's own fields and ignore the nested `service`/`users` data.

### 14. Change booking status

`POST /api/appointment/changestatus` with `status=3&appointment_id=<id>`. Returns `{ "success": true, "message": "Status updated" }`. `status=3` appears to mean cancelled; other values unconfirmed.

### 15. History

`POST /api/history/list` with `page=1&type=checkin` (or `type=stand`). Item format not yet documented.

### 16. Get current user

`POST /api/get_user`, empty body, token only. Returns `{ "success": true, "user": {…}, "topics": […] }` — same `user` shape as login, without issuing a new token. Preferred way to refresh profile data.

### 17. Update profile

`POST /api/profile/update`, JSON body. Send only the fields to change; the server merges them.

```json
{ "campus_id": "1" }
```

Returns `{ "success": true, "message": "Updated profile", "log": [...], "data": 1 }`. The `log` array narrates per-field changes (e.g. `"campus updated"`) — check it rather than the coarse top-level `success`. See [Profile fields](#profile-fields).

### 18. Campuses

`GET /api/campus/list`. Campuses: `1` Rabat, `2` Ben Guerir, `3` Casablanca. Items: `id`, `name`, `description`, `image`, `color`. Full pagination wrapper.

### 19. App settings

`GET /api/settings` — **no authentication**.

```json
{ "id": 1, "maintenance": 0, "email_verification": 1, "account_verification": 1,
  "limit_send": 80, "enable_prestation": 1, "version_min": "1.0.0" }
```

Use `maintenance` and `version_min` for client-side gating.

---

## Profile fields

`POST /api/profile/update` writes only a whitelisted set. Other fields are server-controlled and silently ignored — confirmed by sending a probe value and reading the profile back.

| Field | Editable | Notes |
| --- | --- | --- |
| `name` | Yes | Free text |
| `campus_id` | Yes | String; `1`, `2`, or `3` |
| `phone` | Likely | Verify with before/after read |
| `gender` | Likely | `"m"` or `"f"` |
| `avatar` | Yes (separately) | Via multipart upload, not this JSON endpoint |
| `type`, `role_id`, `roles` | **No** | Authorization fields; rejected |
| `solde` | **No** | Balance; rejected |
| `matricule`, `school_id`, `program_id` | **No** | Registrar fields; rejected |
| `verified`, `email_verified_at`, `code_qr`, `id` | **No** | Identity fields; rejected |

Role, balance, and identity fields were each tested and confirmed **not** writable — the update endpoint correctly enforces a fillable whitelist for these.

---

## Rate limiting & response codes

Approximately **6,000 requests per window** (window length unknown), reported via `X-RateLimit-Limit` and `X-RateLimit-Remaining`. Exceeding it returns 429.

| Code | Meaning |
| --- | --- |
| 200 | Success — but booking/validation errors also return 200 with `success: false` |
| 400 | Invalid parameters or login credentials |
| 401 | Missing or expired token |
| 429 | Rate limit exceeded |

**Client guidance:** use HTTPS only; never store user passwords (keep only the token, encrypted at rest); never commit tokens to version control; on 401, re-authenticate; do not poll slot/booking endpoints aggressively.

---

## Security findings

These were observed incidentally while testing against the author's own account. They are documented here for responsible disclosure to UM6P. **No third-party personal data is reproduced in this document.** Anyone reusing this document should report these to UM6P's Digital Ecosystem Office rather than exercising them.

### Finding 1 — Staff PII & FCM tokens exposed via `service/users`

**Endpoint:** `POST /api/service/users`
**Severity:** High
**Class:** Excessive Data Exposure (OWASP API3:2023)

Any authenticated student receives, for the requested service's staff: full names, UM6P email addresses, phone numbers, account timestamps, and **Firebase Cloud Messaging (FCM) device tokens**.

### Finding 2 — Staff roster embedded in `appointment/list`

**Endpoint:** `POST /api/appointment/list`
**Severity:** High
**Class:** Excessive Data Exposure (OWASP API3:2023)

Listing one's own reservations returns the fully-serialized related `service` model, which includes its entire `users` collection — dozens of staff/partner records with the same sensitive fields as Finding 1, plus the account `type` field that reveals the internal role hierarchy (Student, Staff, Internal, Partner, Prestation Manager, Super admin). The staff are related to the *service*, two relationship hops from the requester's own appointment; the requester has no legitimate need to see them.

### Likely root cause

A Laravel/Eloquent query eager-loads related models (e.g. `Appointment::with('service.users', …)`) and serializes the full object graph to JSON without a filtering layer. Sensitive columns on the `users` table — notably `fcm` — are not hidden at the model (`$hidden` / `makeHidden`) or API-resource layer, so they are emitted everywhere that table is serialized (also visible in `get_user`).

### What FCM tokens are (accurate framing)

An FCM token is a per-device delivery address for push notifications — **not** a password or login credential. A leaked token cannot, by itself, access an account. Sending a push to a token additionally requires the project's FCM **server key**, which is a backend secret. The exposure is therefore sensitive **data disclosure** (PII + device identifiers), which *becomes* a push-spoofing / targeting risk only if the server key is also compromised or misused. It also enables device correlation/fingerprinting of named individuals.

### Suggested remediation

- Add `protected $hidden = ['fcm', 'phone_token', 'remember_token', …]` to the `User` model, or return narrowed API Resources instead of raw models.
- Do not eager-load `service.users` (or similar staff relationships) on student-facing endpoints.
- Scope related data to what the requester is authorized to see.
- Require authentication on `GET /api/settings` if its contents are not intended to be public.

### Testing boundaries observed

The author tested only their own account, used the minimum number of requests needed to observe each issue, did not enumerate other users or services, and retained no third-party data. These findings are presented for disclosure, not exploitation.

---

## Open questions

- [ ] Capture a real item from `history/list`
- [ ] Confirm all `changestatus` status codes
- [ ] Confirm the date field name in `holiday/list` and the file field in `service/process`
- [ ] Confirm whether `phone` and `gender` are fillable on profile update
- [ ] Capture the avatar upload request (field name and path)
- [ ] Determine token lifetime / refresh mechanism
- [ ] Report Findings 1 & 2 to UM6P's Digital Ecosystem Office
