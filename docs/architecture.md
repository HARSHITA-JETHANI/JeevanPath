# JeevanPath - Architecture

JeevanPath is a student MERN project that coordinates emergency ambulances in **Jaipur, Rajasthan** using fictional
demo data. It is **not** connected to India's 108/112 services. Roles: **Patient** (no account), **Driver**,
**Hospital Staff**. There is no dispatcher/admin role, no AI/ML and no diagnosis.

## 1. Components

```
React (Vite) client
  /                 Patient: request form (GPS, typed address or map tap)
  /track/:publicId  Patient: ambulance options, live status, map, timeline (tracking token)
  /driver           Driver: availability, request (2-min countdown), mission, location sharing, top-3 hospitals
  /hospital         Hospital: incoming, acknowledge/reject, live ambulance, beds, handover
        │ REST (Axios, /api)        │ Socket.IO (/socket.io)
Express 5 server
  routes → middleware (auth, validation, rate limits) → controllers → services → Mongoose models
    ambulanceMatching (CZ-1) · hospitalMatching (CZ-2) · validate + schemas (CZ-3) · timeline (CZ-4)
    lifecycle: emergencyService, dispatchService, dispatchTimers, driverService, hospitalService,
               hospitalDashboardService, locationService, trackingToken
    routing: routingService (OSRM + straight-line fallback), geocodingService (Nominatim), geo
    realtime: socket.js (auth + rooms), notify.js (push helpers)
        │
MongoDB (2dsphere indexes)     OSRM public server (road ETAs)     Nominatim (address search)
```

Key decisions:
- **Patient access** - an emergency gets a `publicId` (e.g. `JVP-7K3QX9`) and a secret 256-bit tracking token;
  only its SHA-256 hash is stored. The link is `/track/JVP-…#t=<token>`; the client sends `X-Tracking-Token`.
- **Staff auth** - JWT in an httpOnly, SameSite=Strict cookie (`jeevanpath_session`). Accounts are seeded or created
  with `npm run user:create`; there is no self-registration.
- **Atomicity** - the local MongoDB is not a replica set, so there are no transactions. Every state change is one
  conditional `findOneAndUpdate` (e.g. ambulance `AVAILABLE → REQUESTED` only if still AVAILABLE; beds reduced only
  if enough are free). Changes that touch two documents undo the first write if the second fails.
- **No job infrastructure** - deadlines are stored in MongoDB; an in-process timer acts on them and is rebuilt at
  startup (`recoverDispatch`).
- **REST for state, Socket.IO for push** - sockets only announce that something changed (plus live positions);
  screens reload the real data through REST, and also poll as a safety net.

## 2. Status machine (enforced by CZ-4, `services/timeline/transitions.js`)

| From | To | Actor |
|---|---|---|
| (create) | SEARCHING | PATIENT |
| SEARCHING | AMBULANCE_REQUESTED | PATIENT (first choice) / SYSTEM (reassignment) |
| SEARCHING | NO_AMBULANCE_AVAILABLE | SYSTEM |
| AMBULANCE_REQUESTED | ACCEPTED | DRIVER (before the deadline) |
| AMBULANCE_REQUESTED | SEARCHING | DRIVER (decline) / SYSTEM (timeout) |
| NO_AMBULANCE_AVAILABLE | SEARCHING | PATIENT (search again) |
| ACCEPTED → EN_ROUTE_TO_PICKUP → AT_PICKUP → PATIENT_ONBOARD | | DRIVER |
| PATIENT_ONBOARD | EN_ROUTE_TO_HOSPITAL | DRIVER, only if the hospital ACKNOWLEDGED |
| EN_ROUTE_TO_HOSPITAL | AT_HOSPITAL | DRIVER |
| AT_HOSPITAL | COMPLETED | HOSPITAL_STAFF |
| any status before PATIENT_ONBOARD | CANCELLED | PATIENT |

Hospital sub-status `hospitalAssignment.status`: AWAITING_ACK, ACKNOWLEDGED, REJECTED, WITHDRAWN, RELEASED, COMPLETED.

## 3. Dispatch: 2-minute deadline and sequential reassignment

- **Select**: reserve the ambulance atomically (`AVAILABLE → REQUESTED`), then `SEARCHING → AMBULANCE_REQUESTED` with
  `currentRequest.expiresAt = now + DRIVER_RESPONSE_SECONDS`; arm the timer; notify the driver and the patient.
- **Accept**: one guarded update that also checks `expiresAt > now`, so a late accept gets `409 REQUEST_EXPIRED` even
  if the timer has not fired yet. The ambulance becomes ON_MISSION and the hospital recommendations are generated.
- **Decline / timeout**: release the ambulance, then ask the next best ambulance (CZ-1, excluding those already
  asked this round). If none is left → NO_AMBULANCE_AVAILABLE and the patient is told to call 112. Only one driver
  is asked at a time.
- Countdowns use the server's `expiresAt` and `serverNow`, so a wrong device clock cannot change them.

## 4. Location and ETA

- The driver dashboard offers **Off / Real GPS / Simulated driving**. Positions are sent every 5 s on a mission and
  every 60 s while available (`client/src/hooks/useLocationSharing.js`). Simulated positions are labelled everywhere.
- `POST /driver/location`: Jaipur only (`422 OUTSIDE_SERVICE_AREA`); updates faster than
  `LOCATION_MIN_INTERVAL_SECONDS` are ignored. During a mission the position is pushed as `ambulance:location` to the
  patient (and the chosen hospital), and the live ETA is recalculated at most every `ETA_REFRESH_SECONDS`.
- Ambulances whose location is older than `AMBULANCE_STALE_MINUTES` are left out of search. For demos the API runs a
  simulated heartbeat (`services/demo/demoHeartbeat.js`, `DEMO_HEARTBEAT`) that keeps seeded ambulances fresh.

## 5. Hospital matching and driver-controlled selection

- Only after ACCEPTED. CZ-2 evaluates the **nearest 10 hospitals accepting emergencies** (plus any that already
  rejected this emergency, so it can report that). Hard filters: at least one required specialty, all required
  facilities, `beds[bedType].available >= patientCount`, not already rejected. Sorting: compatibility tier ↓, ETA ↑,
  distance ↑, name ↑, id ↑. No weights. Returns **at most 3**, never padded.
- Bed types are `general` and `icu`; each emergency category says which one it needs
  (`config/emergencyCategories.js`).
- The driver chooses from the latest stored list, re-checked live → AWAITING_ACK → `hospital:incoming`.
- The hospital acknowledges → atomic bed reservation (`409 NO_BED_AVAILABLE` if none is left) → ACKNOWLEDGED. Reject
  (or driver withdraw) → the driver chooses again; a rejecting hospital is not offered again.
- A cancellation after acknowledgement returns the bed exactly once.

## 6. Collections

`users`, `ambulances` (2dsphere), `hospitals` (2dsphere), `emergencies`, `emergencyevents` (CZ-4, append-only).
Field-level details: [contracts/shared-contracts.md](contracts/shared-contracts.md).

## 7. REST API

All under `/api`. Responses are `{ success: true, data }` or `{ success: false, error: { code, message, details? } }`.

| Area | Endpoints |
|---|---|
| Meta | `GET /health`, `GET /meta/categories`, `GET /meta/service-area`, `GET /meta/geocode?q=` |
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Patient 🔑 | `POST /emergencies`, `GET /emergencies/:publicId`, `GET …/ambulance-options`, `POST …/select-ambulance`, `POST …/search-again`, `POST …/cancel`, `GET …/timeline` |
| Driver | `GET /driver/dashboard`, `PATCH /driver/availability`, `POST /driver/location`, `POST /driver/emergencies/:id/accept`, `…/decline`, `…/status`, `GET …/hospital-options`, `POST …/hospital`, `POST …/hospital/withdraw`, `GET …/timeline` |
| Hospital | `GET /hospital/dashboard`, `PATCH /hospital/capacity`, `POST /hospital/emergencies/:id/acknowledge`, `…/reject`, `…/complete`, `GET …/timeline` |

🔑 = needs the `X-Tracking-Token` header. `POST /emergencies` and `GET /meta/geocode` are rate-limited.

## 8. Socket.IO events

| Event | Room |
|---|---|
| `emergency:subscribe` (patient → server, with publicId + token) | joins `emergency:<publicId>` |
| `emergency:status`, `ambulance:location` | `emergency:<publicId>` |
| `driver:request`, `driver:request-withdrawn`, `driver:hospital-update`, `driver:mission-cancelled`, `driver:mission-completed` | `driver:<userId>` |
| `hospital:incoming`, `hospital:update`, `ambulance:location` | `hospital:<hospitalId>` |

## 9. CodeZero modules

Four backend modules were implemented with Frigga CodeZero and reviewed before integration: CZ-1 ambulance matching,
CZ-2 hospital matching, CZ-3 request validation, CZ-4 status transitions and timeline. See
[codezero/README.md](codezero/README.md).
