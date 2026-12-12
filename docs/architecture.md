# JeevanPath - Architecture (approved v3 + final adjustments)

JeevanPath is a student MERN project that coordinates emergency ambulances in **Jaipur, Rajasthan** (fictional demo
data). It is **not** connected to India's 108/112 services. Roles: **Patient** (no account), **Driver**,
**Hospital Staff**. No dispatcher/admin, no AI/ML, no diagnosis.

## 1. Components

```
React (Vite) client
  /                 Patient: request form → ambulance options
  /track/:publicId  Patient: live status, map, timeline (tracking token)
  /driver           Driver: request (2-min countdown), mission, GPS, top-3 hospitals
  /hospital         Hospital: incoming, acknowledge/reject, live ambulance, beds
        │ REST (Axios, /api)        │ Socket.IO (/socket.io)
Express 5 server
  routes → controllers → services
    ambulanceMatching (CZ-1) · hospitalMatching (CZ-2) · validate (CZ-3) · timeline (CZ-4)
    lifecycle (Claude): dispatchService, dispatchTimers, hospitalAssignmentService, capacityService,
                        etaService, trackingToken
    realtime (Claude): socket auth, rooms, locationHandler
        │
MongoDB (2dsphere indexes)          OSRM public demo server (labelled straight-line fallback)
```

Key decisions:
- **Patient access** - an emergency gets a `publicId` (e.g. `JVP-7K3QX9`) and a secret 256-bit tracking token;
  only the SHA-256 hash is stored. The link is `/track/JVP-…#t=<token>`; the client sends `X-Tracking-Token`.
- **Staff auth** - JWT in an httpOnly, SameSite=Strict cookie (`jeevanpath_session`). Accounts are seeded or created
  with `npm run user:create`; there is no self-registration (no admin exists to verify it).
- **Atomicity** - every state change is a conditional `findOneAndUpdate` (e.g. ambulance `AVAILABLE → REQUESTED`
  only if still AVAILABLE; bed `available − 1` only if `> 0`). Two-document changes use a compensating update.
- **No job infrastructure** - deadlines are stored in MongoDB; a simple in-process timer acts on them and is rebuilt
  at startup.
- **REST for state changes, Socket.IO for push** (plus the driver's location stream). Screens load state via REST
  first, then listen; after a reconnect they reload.

## 2. Status machine (owned and enforced by CZ-4)

| From | To | Actor |
|---|---|---|
| (create) | SEARCHING | PATIENT |
| SEARCHING | AMBULANCE_REQUESTED | PATIENT (first choice) / SYSTEM (reassignment) |
| SEARCHING | NO_AMBULANCE_AVAILABLE | SYSTEM |
| SEARCHING | CANCELLED | PATIENT |
| AMBULANCE_REQUESTED | ACCEPTED | DRIVER (before deadline) |
| AMBULANCE_REQUESTED | SEARCHING | DRIVER (decline) / SYSTEM (timeout) |
| AMBULANCE_REQUESTED | CANCELLED | PATIENT |
| NO_AMBULANCE_AVAILABLE | SEARCHING / CANCELLED | PATIENT |
| ACCEPTED → EN_ROUTE_TO_PICKUP → AT_PICKUP → PATIENT_ONBOARD | | DRIVER |
| ACCEPTED, EN_ROUTE_TO_PICKUP, AT_PICKUP | CANCELLED | PATIENT |
| PATIENT_ONBOARD | EN_ROUTE_TO_HOSPITAL | DRIVER, only if hospital ACKNOWLEDGED |
| EN_ROUTE_TO_HOSPITAL | AT_HOSPITAL | DRIVER |
| AT_HOSPITAL | COMPLETED | HOSPITAL_STAFF |

Hospital sub-status `hospitalAssignment.status`: AWAITING_ACK, ACKNOWLEDGED, REJECTED, WITHDRAWN, RELEASED, COMPLETED.

## 3. Dispatch: 2-minute deadline and sequential reassignment

- `currentRequest = { attemptId, ambulance, driver, round, rank, etaSeconds, requestedAt, expiresAt }`; finished
  attempts go to `dispatchAttempts[]` with `outcome` ACCEPTED/DECLINED/EXPIRED/CANCELLED.
- **Select**: reserve ambulance atomically (`AVAILABLE → REQUESTED`), then `SEARCHING → AMBULANCE_REQUESTED` with
  `expiresAt = now + 120 s`; arm the timer; notify driver and patient.
- **Accept**: one guarded update - status AMBULANCE_REQUESTED, `currentRequest.driver = me`, matching `attemptId`,
  **`currentRequest.expiresAt > server now`**. A late accept gets `409 REQUEST_EXPIRED` even if the timer has not
  fired yet. Then ambulance `REQUESTED → ON_MISSION`.
- **Decline / timeout**: guarded `AMBULANCE_REQUESTED → SEARCHING`, release the ambulance, then `dispatchNext`:
  re-run CZ-1 excluding ambulances tried this round, request the best one; if none → NO_AMBULANCE_AVAILABLE
  ("call 112"). Only one driver is contacted at a time.
- **Timer** (`dispatchTimers.js`): `Map<emergencyId, Timeout>`; `arm`, `clear`, `recoverOnStartup` (expire overdue
  requests, re-arm the rest, resume reassignment interrupted by a crash). Expiry is guarded by `attemptId`, so it is
  a no-op if the driver already accepted.
- Countdown shown from server `expiresAt` + `serverNow` (immune to wrong device clocks).

## 4. GPS tracking (simple)

- Driver browser: `navigator.geolocation.watchPosition` keeps the latest fix; a `setInterval` emits
  `driver:location` every **8 s during a mission** (`VITE_GPS_ACTIVE_INTERVAL_MS`, 5–10 s), every **60 s while
  AVAILABLE** (`VITE_GPS_AVAILABLE_INTERVAL_MS`), and **nothing while OFFLINE**.
- Simulated GPS toggle replays the OSRM route geometry (`source: SIMULATED`, shown with a badge).
- Server: validate (numbers, Jaipur area, sender is the driver of an AVAILABLE/ON_MISSION ambulance), ignore updates
  < 3 s apart, update `location`/`lastLocationAt`, relay `ambulance:location` to the emergency room, recompute ETA at
  most every 60 s.
- `npm run demo:heartbeat` keeps seeded ambulances fresh during demos (labelled SIMULATED).

## 5. Hospital matching and driver-controlled selection

- Only after ACCEPTED. CZ-2 evaluates the **nearest 10 hospitals accepting emergencies** (plus any that already
  rejected this emergency, so it can report that): hard filters (any-of required specialty, all required facilities,
  `beds[bedType].available >= patientCount`, not already rejected), then sorts by compatibility tier ↓, ETA ↑,
  distance ↑, name ↑, id ↑. No weights. Returns **at most 3**, never padded.
- Driver selects one from the latest stored list (`hospitalRecommendations`), re-checked live → AWAITING_ACK →
  `hospital:incoming`.
- Hospital acknowledges → atomic bed reservation (`409 NO_BED_AVAILABLE` if it hit 0) → ACKNOWLEDGED; hospital joins
  the tracking room. Reject (or driver withdraw) → driver sees remaining suitable hospitals.
- After PATIENT_ONBOARD the hospital gets `hospital:prepare`. Cancel after ACK releases the bed (+1, ≤ total).

## 6. Collections

`users`, `ambulances` (2dsphere), `hospitals` (2dsphere), `emergencies`, `emergencyevents` (CZ-4).
Field-level details: [contracts/shared-contracts.md](contracts/shared-contracts.md).

## 7. REST API (all under /api; responses `{ success, data }` / `{ success:false, error:{ code, message, details? } }`)

| Area | Endpoints |
|---|---|
| Meta | `GET /health`, `GET /meta/categories`, `GET /meta/service-area` |
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Patient 🔑 | `POST /emergencies`, `GET /emergencies/:publicId`, `GET …/ambulance-options`, `POST …/select-ambulance`, `POST …/search-again`, `POST …/cancel`, `GET …/timeline` (CZ-4) |
| Driver | `GET /driver/dashboard`, `PATCH /driver/availability`, `POST /driver/emergencies/:id/accept`, `…/decline`, `GET …/hospital-recommendations`, `POST …/hospital`, `POST …/hospital/withdraw`, `POST …/status`, `GET …/route?leg=`, `GET …/timeline` (CZ-4), `GET /driver/history` |
| Hospital | `GET /hospital/dashboard`, `PATCH /hospital/beds`, `PATCH /hospital/profile`, `POST /hospital/emergencies/:id/acknowledge`, `…/reject`, `…/handover`, `GET …/timeline` (CZ-4), `GET /hospital/history` |

🔑 = `X-Tracking-Token` header. Implemented so far: Meta and Auth (Stage 1); `POST /emergencies`,
`GET /emergencies/:publicId` and `GET …/ambulance-options` (Stage 2, ranking by CZ-1); timelines (CZ-4);
Stage 4 dispatch: `POST …/select-ambulance`, `…/search-again`, `…/cancel`, `GET /driver/dashboard`,
`PATCH /driver/availability`, `POST /driver/emergencies/:id/accept|decline|status` (code in
`services/lifecycle/dispatchService.js`, timers in `dispatchTimers.js`, sockets in `realtime/`).
Stage 5 hospital step: `GET /driver/emergencies/:id/hospital-options` (CZ-2, re-ranked live and stored),
`POST /driver/emergencies/:id/hospital` `{ hospitalId }`, `POST …/hospital/withdraw`, `GET /hospital/dashboard`,
`PATCH /hospital/capacity`, `POST /hospital/emergencies/:id/acknowledge|reject|complete` (code in
`services/lifecycle/hospitalService.js` and `hospitalDashboardService.js`). Socket events: `hospital:incoming`,
`hospital:update`, `driver:hospital-update`, `driver:mission-completed`.
Stage 6 live location: `POST /driver/location` `{ lat, lng, source: GPS|SIMULATED }` (Jaipur only, `422
OUTSIDE_SERVICE_AREA`; faster than `LOCATION_MIN_INTERVAL_SECONDS` -> `{ accepted: false, reason: 'TOO_SOON' }`).
During a mission it emits `ambulance:location` to the patient room (and the hospital room once a hospital is chosen)
and refreshes `Emergency.eta` (pickup or hospital leg) at most every `ETA_REFRESH_SECONDS`
(`services/lifecycle/locationService.js`). The client sends every 5 s on a mission, every 60 s while available. `ambulance-options` answers
`409 NOT_SEARCHING` unless the status is SEARCHING or NO_AMBULANCE_AVAILABLE, and skips ambulances already asked in
the current dispatch round.

## 8. Socket.IO events

| Event | Direction |
|---|---|
| `driver:location` | driver → server (ack) |
| `ambulance:location`, `emergency:status`, `emergency:dispatch`, `emergency:hospital` | → `emergency:<publicId>` |
| `driver:request`, `driver:request-withdrawn`, `driver:hospital-response` | → `driver:<userId>` |
| `hospital:incoming`, `hospital:prepare`, `hospital:update` | → `hospital:<hospitalId>` |

## 9. Ownership and stages

CodeZero owns exactly: CZ-1 ambulance matching (+ routing service), CZ-3 request validation, CZ-4 status
transitions/timeline, CZ-2 hospital matching. Order: Stage 1 (Claude foundation) → CZ-1 → CZ-3 → CZ-4 → CZ-2 →
Stage 6 (Claude: GPS, maps, beds page, polish, end-to-end, docs). See [codezero/README.md](codezero/README.md).
