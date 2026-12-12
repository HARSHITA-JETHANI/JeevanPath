# JeevanPath

**Find the nearest free ambulance, hand the patient to a hospital that is ready - a MERN prototype for emergency ambulance coordination in Jaipur.**

In an emergency, families often phone several ambulance services and hospitals one by one, without knowing which
ambulance is closest, whether it is free, or whether the hospital has a bed. JeevanPath puts the patient, the
ambulance driver and the hospital on one shared, live view:

- the **patient** sees available ambulances ranked by estimated arrival time and follows the chosen one on a map;
- the **driver** gets the request with a two-minute answer window and picks from the three most suitable hospitals;
- the **hospital** accepts the patient (reserving a bed) or declines, and watches the ambulance arrive.

> [!IMPORTANT]
> JeevanPath is a **student demonstration prototype**. All hospitals, ambulances, drivers and staff are
> **fictional**. It is **not** connected to India's 108/112 emergency services and is **not** a replacement for
> them. In a real emergency, call **112**.

---

## Contents

- [Key features](#key-features)
- [Emergency workflow](#emergency-workflow)
- [Technology stack](#technology-stack)
- [Application architecture](#application-architecture)
- [Database design](#database-design)
- [Project folder structure](#project-folder-structure)
- [Prerequisites](#prerequisites)
- [Installation and setup](#installation-and-setup)
- [Running the application](#running-the-application)
- [Demo accounts](#demo-accounts)
- [Testing](#testing)
- [Screenshots and demonstration](#screenshots-and-demonstration)
- [AI-Assisted Development with Code0](#ai-assisted-development-with-code0)
- [Limitations and future improvements](#limitations-and-future-improvements)
- [Author and project information](#author-and-project-information)

---

## Key features

### Patient (no account needed)

- Submit an emergency request without registering or logging in.
- Enter the patient's name, mobile number, number of patients, optional notes and the emergency category
  (e.g. heart problem, accident, pregnancy). The category only helps matching - it is not a diagnosis.
- Set the pickup point with **browser geolocation**, by **typing an address or landmark** in Jaipur
  (OpenStreetMap search), or by **tapping the map**.
- See available ambulances ranked by estimated arrival time (road route from OSRM, or a labelled straight-line
  estimate) and request one.
- Track the request live: status, driver contact, moving ambulance marker, ETA and destination hospital.
- View the request's status timeline, cancel the request, or search again if no ambulance was free.
- Access is through a private tracking link with a secret token - no login.

### Driver

- Secure login (JWT in an httpOnly cookie).
- Go online or offline (ambulance availability).
- Receive requests with a **two-minute countdown**; accept or decline. The patient's name and phone are shown only
  after accepting.
- If the driver declines or the time runs out, the next suitable ambulance is asked **automatically, one at a time**.
- See the pickup point and the patient's contact on a map.
- See up to **three suitable hospitals** with the reasons they match, choose one, or take the choice back if the
  hospital does not answer.
- Move the mission forward step by step (on the way, arrived, patient on board, to hospital, at hospital).
- Share the ambulance location: **Real GPS**, **Simulated driving (demo)** or **Off**, with a live ETA.

### Hospital staff

- Secure login (JWT in an httpOnly cookie).
- See incoming patients waiting for an answer (emergency type, patient count, notes, ambulance and driver).
- **Accept & reserve bed** (an atomic bed reservation) or **reject** with a reason.
- Update free **General** and **ICU** bed counts and switch "accepting emergencies" on or off.
- Watch the incoming ambulance's live position, journey status and ETA; patient name and phone appear after
  accepting.
- Confirm the patient handover, which completes the mission and frees the ambulance.

---

## Emergency workflow

1. **The patient submits an emergency request** with their details, the emergency category and the pickup point.
2. **The system finds and ranks eligible ambulances**: available, with a recent location, of the required level,
   with the required equipment and enough capacity, within 25 km - ranked by estimated travel time.
3. **The patient selects an ambulance.**
4. **The selected driver receives the request** and has **two minutes** to accept or decline. The deadline is stored
   in the database, so a late accept is refused even if the timer has not fired yet.
5. **If the driver declines or the deadline passes**, the system asks the next eligible ambulance automatically. If
   none is left, the patient is told no ambulance is free (and to call 112) and can search again.
6. **Once a driver accepts**, the system finds suitable hospitals for the emergency category.
7. **The driver selects one of up to three eligible hospitals** (never padded with unsuitable ones).
8. **Hospital staff acknowledge or reject the request.** After a rejection the driver chooses again, and that
   hospital is not offered again.
9. **A bed is reserved on acknowledgement** in a single conditional database update, so two ambulances can never
   take the last bed. If the request is cancelled later, the bed is returned exactly once.
10. **The driver updates the journey status and shares the location**; the patient and the hospital see the moving
    ambulance and a live ETA. The driver can only leave for the hospital once it has acknowledged.
11. **The hospital follows the incoming patient and confirms the handover**, which completes the request.

Hospital recommendations **exclude** hospitals that are not accepting emergencies, lack the required specialty or
facilities for the category, or do not have enough free beds of the required type (General or ICU). The remaining
hospitals are sorted by how many preferred specialties/facilities they have, then by ETA, then by distance.

Every status change is recorded in an append-only timeline, and the allowed status changes are enforced by a single
status table on the server.

---

## Technology stack

| Category | Technologies |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, Tailwind CSS 4, Axios |
| Backend | Node.js (ES modules), Express 5, Zod 4 (request validation) |
| Database | MongoDB with Mongoose 9 (2dsphere geospatial indexes) |
| Real-time communication | Socket.IO 4 (server and client) |
| Maps and routing | Leaflet + React Leaflet with OpenStreetMap tiles, OSRM public routing server (road ETAs, with a straight-line fallback), OpenStreetMap Nominatim (address search) |
| Authentication and security | JSON Web Tokens in httpOnly SameSite cookies, bcrypt, Helmet, CORS, express-rate-limit, cookie-parser, SHA-256 hashed patient tracking tokens |
| Testing | Vitest, Supertest (against a local MongoDB) |
| Development tools | npm workspaces, concurrently, Node's `--watch` and `--env-file` |

---

## Application architecture

```mermaid
flowchart LR
    subgraph Browser
        P[Patient pages]
        D[Driver dashboard]
        H[Hospital dashboard]
    end
    subgraph Server["Node.js + Express API"]
        R[Routes] --> M[Middleware<br/>auth, validation, rate limits]
        M --> C[Controllers]
        C --> S[Services<br/>matching, dispatch, hospitals,<br/>location, timeline]
        S --> MO[Mongoose models]
        S --> IO[Socket.IO]
    end
    P & D & H -- "REST /api (Axios)" --> R
    IO -- "live updates" --> P & D & H
    MO --> DB[(MongoDB)]
    S -- "road ETAs" --> OSRM[OSRM routing service]
    S -- "address search" --> NOM[Nominatim geocoding]
```

The React app talks to the API over REST for every state change. Socket.IO only announces that something changed
(and carries live ambulance positions); the pages then reload the real data over REST, and also poll as a safety net.

**Backend layers** (`server/src`):

| Layer | Folder | What it does |
|---|---|---|
| Routes | `routes/` | Map URLs to controllers and attach the middleware each endpoint needs. |
| Middleware | `middleware/` | Staff authentication and roles, patient tracking-token access, Zod request validation, rate limits, the common error format. |
| Controllers | `controllers/` | Read the validated request, call a service, send `{ success, data }`. |
| Services | `services/` | The business logic: ambulance matching, dispatch and the two-minute deadline, hospital matching and beds, live location and ETA, status rules and timeline, routing and geocoding. |
| Models | `models/` | Mongoose schemas with database-level rules as a second line of defence. |

More detail: [docs/architecture.md](docs/architecture.md) and [docs/contracts/shared-contracts.md](docs/contracts/shared-contracts.md).

---

## Database design

| Collection | Model | Purpose |
|---|---|---|
| `users` | `User` | Driver and hospital staff accounts (name, email, phone, bcrypt password hash, role, linked hospital). Patients have no account. |
| `ambulances` | `Ambulance` | Registration number, vehicle level (BLS / ALS / MICU), equipment, patient capacity, driver, status, GeoJSON location with its time and source (GPS, simulated or seed). |
| `hospitals` | `Hospital` | Name, address, phone, GeoJSON location, specialties, facilities, General/ICU bed counts (total and available), whether it accepts emergencies. |
| `emergencies` | `Emergency` | One request: public ID, hashed tracking token, patient details, category, pickup point, status, the current driver request with its deadline, past dispatch attempts, the assigned ambulance, hospital recommendations, the hospital assignment and the live ETA. |
| `emergencyevents` | `EmergencyEvent` | Append-only timeline: every status change and hospital event with who did it and when. Never updated. |

---

## Project folder structure

```
JeevanPath/
├── client/                     React app (Vite)
│   ├── index.html
│   ├── vite.config.js          dev server on 5173, proxies /api and /socket.io to 5000
│   └── src/
│       ├── api/                Axios calls per area (patient, driver, hospital, auth, meta)
│       ├── components/         auth, driver, layout, map, patient and ui components
│       ├── context/            logged-in staff session
│       ├── hooks/              countdown and location sharing
│       ├── pages/              patient, driver, hospital and staff login pages
│       ├── realtime/           shared Socket.IO connection
│       └── utils/
├── server/                     Express API
│   ├── src/
│   │   ├── config/             environment, constants, emergency categories, service area
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── realtime/           Socket.IO server and notifications
│   │   ├── routes/
│   │   ├── services/           ambulanceMatching, hospitalMatching, lifecycle, routing, timeline, demo
│   │   ├── utils/
│   │   ├── validators/         Zod schemas
│   │   ├── app.js
│   │   └── server.js
│   ├── scripts/                seed, create user, demo heartbeat, Jaipur demo data
│   ├── tests/                  unit and integration tests
│   ├── .env.example
│   └── vitest.config.js
├── docs/
│   ├── architecture.md
│   ├── contracts/              shared data contracts
│   └── codezero/               Code0 task prompts and development records
└── package.json                npm workspaces and root scripts
```

---

## Prerequisites

| Software | Version |
|---|---|
| Node.js | 20.11 or newer (`engines` in `package.json`; developed and tested on 22.17) |
| npm | 10 or newer (comes with Node.js; developed with 10.9) |
| MongoDB | Community Server running locally on `127.0.0.1:27017` (developed with 8.2). A single server is enough - no replica set needed. |
| Git | Any recent version |

A modern browser with geolocation is needed for "Use my current location" and "Real GPS".

---

## Installation and setup

**1. Clone the repository**

```bash
git clone <your-repository-url> JeevanPath
```

**2. Go to the project folder**

```bash
cd JeevanPath
```

**3. Install dependencies** (one install for the server and client workspaces)

```bash
npm install
```

**4. Configure environment variables**

```bash
cp server/.env.example server/.env
```

On Windows PowerShell use `Copy-Item server\.env.example server\.env`. Then edit `server/.env`:

| Variable | What to set |
|---|---|
| `JWT_SECRET` | **Required.** A long random secret (at least 32 characters). Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. |
| `SEED_DEMO_PASSWORD` | **Required for seeding.** The password every demo account gets (at least 8 characters). Choose your own. |
| `MONGODB_URI` | Your database, default `mongodb://127.0.0.1:27017/jeevanpath`. |
| `MONGODB_TEST_URI` | MongoDB server used by tests, default `mongodb://127.0.0.1:27017`. |
| `API_PORT`, `CLIENT_ORIGIN` | API port (5000) and the client origin allowed by CORS (`http://localhost:5173`). |
| `ROUTING_MODE`, `OSRM_*` | `osrm` uses the public OSRM server; `straight_line` works fully offline with labelled estimates. |
| `AMBULANCE_*`, `DRIVER_RESPONSE_SECONDS`, `ETA_REFRESH_SECONDS`, ... | Matching and dispatch rules; the defaults match the behaviour described above. |
| `DEMO_HEARTBEAT` | Optional. Set `false` to stop the API from keeping seeded ambulances' locations fresh. |

`server/.env` holds secrets and is ignored by Git - never commit it. The client needs no environment file.

**5. Start MongoDB**

Start the MongoDB service (on Windows it is usually the "MongoDB" service; check with `Get-Service MongoDB`), or
point `MONGODB_URI` to another MongoDB server.

**6. Load the Jaipur demo data**

```bash
npm run seed
```

> [!WARNING]
> Seeding **drops the whole database** named in `MONGODB_URI` and loads 7 fictional hospitals, 14 ambulances and
> their accounts. It refuses to run when `NODE_ENV=production`.

**7. Demo accounts**

Seeding creates the driver and hospital staff accounts listed under [Demo accounts](#demo-accounts). To add another
account (the password is typed at a prompt, not on the command line):

```bash
npm run user:create -- --role DRIVER --name "Asha Verma" --email asha@jeevanpath.test --phone +919000000999 --ambulance RJ14-JP-0012
npm run user:create -- --role HOSPITAL_STAFF --name "Dev Patel" --email dev@jeevanpath.test --phone +919000000998 --hospital "Hawa Heart Institute (Demo)"
```

**8. Start the backend and frontend**

```bash
npm run dev
```

Open http://localhost:5173.

---

## Running the application

All commands run from the project root.

| Task | Command | Notes |
|---|---|---|
| Backend and frontend together | `npm run dev` | API on http://localhost:5000/api, client on http://localhost:5173 |
| Backend only | `npm run dev:server` | Restarts on file changes (`node --watch`) |
| Frontend only | `npm run dev:client` | Vite dev server; proxies `/api` and `/socket.io` to port 5000 |
| Production-style API start | `npm start -w server` | No file watching |
| Run the tests | `npm test` | Needs MongoDB running |
| Tests in watch mode | `npm run test:watch -w server` | |
| Load demo data | `npm run seed` | Resets the database |
| Create a staff account | `npm run user:create -- ...` | See step 7 above |
| Refresh demo ambulances manually | `npm run demo:refresh` (once) or `npm run demo:heartbeat` (every 60 s) | Only needed with `DEMO_HEARTBEAT=false` |
| Build the client | `npm run build` | Output in `client/dist` |
| Preview the built client | `npm run preview -w client` | |

Health check: http://localhost:5000/api/health

**Demo walkthrough (about 5 minutes)**

1. **Patient** (normal window): open http://localhost:5173, choose the emergency type, enter a name and mobile
   number, set the pickup point (try typing "Hawa Mahal") and press **Find ambulances**. Request one.
2. **Driver** (private/incognito window): log in as that ambulance's driver (e.g. `driver04@jeevanpath.test` for
   RJ14-JP-0004), choose **Simulated driving (demo)** and press **Accept** within two minutes. The ambulance starts
   moving on the patient's map.
3. **Driver**: choose a hospital from the list (**Send patient here**).
4. **Hospital** (log the driver out in that window, or use another browser): log in as that hospital's staff and
   press **Accept & reserve bed**.
5. **Driver**: move the steps up to **At the hospital**. **Hospital**: press **Confirm patient handover**.

One browser window holds one login at a time (one session cookie), so use separate windows for the driver and the
hospital.

---

## Demo accounts

All accounts are **fictional** and use the password you set in `SEED_DEMO_PASSWORD` before seeding. No real
password is stored in this repository.

| Role | Email | Linked to |
|---|---|---|
| Driver | `driver01@jeevanpath.test` ... `driver14@jeevanpath.test` | Ambulances `RJ14-JP-0001` ... `RJ14-JP-0014` (same number) |
| Hospital staff | `staff.hawaheart@jeevanpath.test` | Hawa Heart Institute (Demo) |
| Hospital staff | `staff.pinkcitytrauma@jeevanpath.test` | Pink City Trauma Centre (Demo) |
| Hospital staff | `staff.vaishalimc@jeevanpath.test` | Vaishali Mother & Child Hospital (Demo) |
| Hospital staff | `staff.mansarovarneuro@jeevanpath.test` | Mansarovar Neuro & Pulmonary Centre (Demo) |
| Hospital staff | `staff.jagatpuraburns@jeevanpath.test` | Jagatpura Burns & Surgical Hospital (Demo) |
| Hospital staff | `staff.vidhyadharkc@jeevanpath.test` | Vidhyadhar Kidney & Cancer Centre (Demo) |
| Hospital staff | `staff.rajaparkgeneral@jeevanpath.test` | Raja Park General Hospital (Demo) |

Some demo data is deliberately varied to show the matching rules: two ambulances have an old location, one is in
maintenance and one is offline (all hidden from search); one hospital is not accepting emergencies, one has no
emergency specialty, and some have no free beds of a type.

---

## Testing

The server has **335 automated tests in 25 files** (Vitest + Supertest). They run against the local MongoDB, each
test worker in its own throwaway database (`jeevanpath_test_<n>`), and the tests that touch routing mock the OSRM
server or switch to the straight-line estimate, so they do not depend on internet access.

```bash
npm test
```

| Area | Test files |
|---|---|
| Ambulance matching and ranking | `unit/ambulanceMatching/*`, `integration/ambulanceMatching.test.js`, `unit/routing/*` |
| Hospital suitability and bed availability | `unit/hospitalMatching/*`, `integration/hospitalMatching.test.js` |
| Emergency input validation | `unit/validation/*`, `integration/emergencyValidation.api.test.js` |
| Status transitions and timeline | `unit/timeline/transitions.test.js`, `integration/timelineService.test.js`, `integration/timeline.api.test.js` |
| Dispatch, two-minute timeout and reassignment | `integration/dispatch.api.test.js` (including accept/cancel races) |
| Hospital acknowledgement and bed reservation | `integration/hospital.api.test.js` (including the last-bed race and cancel releasing the bed) |
| Live location and ETA | `integration/location.api.test.js` |
| API workflows, auth, models and config | `integration/emergencies.api.test.js`, `auth.api.test.js`, `app.api.test.js`, `models.test.js`, `unit/config/*`, `unit/seed/*`, `unit/lifecycle/*` |

**Current status:** 335 of 335 tests pass. The client has no automated tests; it was checked by building it
(`npm run build`) and by manual testing in the browser.

---

## Screenshots and demonstration

**Code0 in VS Code** - the end of Code0's report for the hospital matching task (CZ-2), listing the follow-up
changes it left for integration, with the Code0 task list on the right:

![Code0 session in VS Code showing the CZ-2 hospital matching report](docs/screenshots/codezero-cz2-session.png)

Application screenshots still to capture and save in `docs/screenshots/`:

- [ ] Patient emergency request page (`/`)
- [ ] Ambulance selection list (`/track/<id>` while searching)
- [ ] Patient live tracking page with the moving ambulance and ETA
- [ ] Driver dashboard: incoming request with the two-minute countdown
- [ ] Driver dashboard: mission with hospital recommendations
- [ ] Hospital dashboard: incoming patient and accepted patient on the way
- [ ] Hospital dashboard: General / ICU bed management
- [ ] Status timeline

_Add the images here once captured, e.g. `![Patient request page](docs/screenshots/patient-request.png)`._

---

## AI-Assisted Development with Code0

Code0 (Frigga CodeZero), a VS Code extension, was used to implement **four selected backend modules** together with
their tests. Each task had a written prompt with a fixed list of files and acceptance criteria
([docs/codezero](docs/codezero)). Code0's output was not accepted blindly: it was reviewed before being committed in
its own commit, the full test suite was run, and the module was then integrated into the application by separate
code and checked again.

| No. | Development activity | How Code0 helped | Independent verification | Outcome |
|---|---|---|---|---|
| 1 | **Geospatial ambulance discovery and ranking** (CZ-1): find available, fresh, suitably equipped ambulances near the pickup and rank them by travel time | Implemented `services/ambulanceMatching/` (eligibility, ranking, `$geoNear` search), the OSRM routing service with straight-line fallback, and their tests (commit `a08ea3b`, 11 files) | Code review; full test suite; integrated into the patient ambulance list (commit `2c1e19e`). _To add from my records: date, plan screenshots, my own checks._ | 47 tests in these areas pass; used by the patient ambulance list and automatic reassignment |
| 2 | **Hospital suitability and matching** (CZ-2): filter hospitals by specialty, facilities and free beds, rank the top three | Implemented `services/hospitalMatching/` (eligibility, ranking, matching service) and its tests (commit `235b9a0`, 7 files) | Code review; full suite passed; run on the seeded Jaipur data for several categories; integrated in commit `0ec64a2`. _To add from my records: date, plan screenshots, my own checks._ | 40 tests pass; powers the driver's hospital recommendations |
| 3 | **Emergency request validation and error handling** (CZ-3): validate and normalise patient input, reject pickups outside Jaipur | Implemented the `validate()` middleware, the Zod emergency schemas and their tests (commit `a31904e`, 5 files) | Code review; full suite; mounted on the emergency and login routes (commit `b25a363`). _To add from my records: date, plan screenshots, my own checks._ | 67 tests pass; used on every validated route |
| 4 | **Emergency status history and timeline API** (CZ-4): allowed status changes, guarded status writes and an append-only timeline | Implemented the status table, `transitionEmergency`, the `EmergencyEvent` model, the timeline API and tests (commit `67b9c63`, 9 files) | Code review; full suite; timeline routes mounted and shown to the patient (commit `e9046f4`). _To add from my records: date, plan screenshots, my own checks._ | 71 tests pass; the only path for status changes in the app |

Test counts are the current numbers of tests in each module's test files (they include later updates). The
per-activity record templates in [docs/codezero](docs/codezero) are still to be completed with the dates,
screenshots and notes from the actual Code0 sessions. A screenshot of the CZ-2 session is in
[Screenshots](#screenshots-and-demonstration).

The rest of the application (architecture, patient/driver/hospital flows, dispatch, real-time updates, frontend) was
written with the help of **Claude Code** (Anthropic) as an AI coding assistant, and likewise reviewed and tested.

---

## Limitations and future improvements

**Current limitations**

- A prototype for demonstration only - it does not coordinate real emergencies.
- No integration with official emergency services (108/112) or any hospital information system.
- Fictional Jaipur hospitals, ambulances and accounts; the service area is limited to Jaipur.
- "Use my current location" and real GPS depend on browser permission and only work inside Jaipur.
- Road ETAs use the public OSRM demo server (fair use, no guarantee); if it fails, a clearly labelled straight-line
  estimate is used. Live ETAs are refreshed at most once a minute.
- Address search uses the public Nominatim service (about one search per second).
- Simulated driving moves in straight lines and is sped up; it is labelled as simulated everywhere.
- Seeded ambulances are kept "online" by a simulated heartbeat while their drivers are not logged in.
- Emergency categories are self-reported and the matching rules are illustrative, not clinical guidance.
- Hospitals track only General and ICU beds; no notifications by SMS or phone call.
- Single MongoDB server without transactions; consistency relies on conditional single-document updates.

**Possible future improvements**

- Deployment with HTTPS (`COOKIE_SECURE=true`) and a managed MongoDB replica set.
- A self-hosted routing server instead of the public OSRM demo server.
- SMS or push notifications for drivers and hospitals.
- An admin role to manage hospitals, ambulances and accounts.
- Automated frontend tests and end-to-end tests.
- Turn-by-turn route display for the driver.

---

## Author and project information

| | |
|---|---|
| Project | JeevanPath - emergency ambulance coordination prototype |
| Stack | MERN: MongoDB, Express, React, Node.js (+ Socket.IO) |
| Type | Student-built full-stack project |
| Author | Harshita Jethani, Manipal University Jaipur |
