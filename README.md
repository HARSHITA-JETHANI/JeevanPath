# JeevanPath - Emergency Ambulance Coordination (Jaipur demo)

JeevanPath helps a patient in **Jaipur** find a nearby available ambulance, lets the driver accept within two minutes
(otherwise the next ambulance is contacted automatically), and helps the driver choose a suitable hospital with a
free bed from the top three recommendations.

> Student MERN project with **fictional** demo data. It is **not** connected to India's 108/112 emergency services.
> In a real emergency, call **112**.

**Status:** Stage 1 (foundation), CZ-1 (ambulance ranking, by CodeZero), Stage 2 (patient request form and ranked
ambulance list), CZ-3 (request validation, by CodeZero) and its Stage 3 integration, and CZ-4 (status rules and
timeline, by CodeZero) and Stage 4 (dispatch: driver request with 2-minute deadline, automatic reassignment,
cancel, driver mission steps, live updates), CZ-2 (hospital matching, by CodeZero) and Stage 5 (driver chooses
a hospital, hospital accepts with an atomic bed reservation or rejects, bed released on cancel, hospital
dashboard, handover) and Stage 6 (live ambulance location from real or simulated GPS, live ETA, moving maps)
complete. All four CodeZero features (CZ-1 to CZ-4) are integrated. See [docs/architecture.md](docs/architecture.md).

## Tech stack

React 19 + Vite + Tailwind CSS 4 + React Router + Axios + Leaflet/OpenStreetMap · Node.js + Express 5 +
Mongoose 9 + Socket.IO · MongoDB (2dsphere) · OSRM (road ETA) · JWT in httpOnly cookies + bcrypt · Vitest + Supertest.

## Prerequisites

- Node.js 20.11 or newer (developed on 22.17)
- MongoDB Community Server running locally on `127.0.0.1:27017` (Windows service "MongoDB")

## Setup (first time)

```powershell
cd E:\Harshi\JeevanPath
npm install
Copy-Item server\.env.example server\.env
```

Edit `server/.env` and set `JWT_SECRET` to a long random value. Generate one with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Load the Jaipur demo data (this resets the `jeevanpath` database):

```powershell
npm run seed
```

## Run

```powershell
npm run dev
```

- Client: http://localhost:5173 (Vite proxies `/api` and `/socket.io` to the server)
- API: http://localhost:5000/api/health

The API keeps the seeded demo ambulances searchable by itself (a simulated location heartbeat every 60 s,
turned on by default outside production; set `DEMO_HEARTBEAT=false` in `server/.env` to turn it off).
Without it, ambulances whose location is older than 10 minutes are hidden from search.

## Demo walkthrough (about 5 minutes)

1. Patient (normal browser window): open http://localhost:5173, describe the emergency, place the pickup in Jaipur,
   choose an ambulance. Keep the private tracking link.
2. Driver (a private/incognito window, so the login does not clash): log in as that ambulance's driver, choose
   **Simulated driving (demo)**, press **Accept** within 2 minutes. Watch the ambulance move on the patient's map.
3. Driver: choose a hospital from the list (**Send patient here**).
4. Hospital (log out the driver in that window, or use a third browser): log in as that hospital's staff and press
   **Accept & reserve bed**.
5. Driver: mark the steps up to **At the hospital**. Hospital: **Confirm patient handover**.

One browser window can only be logged in as one person at a time (one session cookie).

## Demo accounts

All accounts are fictional and share the password from `SEED_DEMO_PASSWORD` in `server/.env`.

- Drivers: `driver01@jeevanpath.test` … `driver14@jeevanpath.test` (ambulances `RJ14-JP-0001` … `0014`)
- Hospital staff: `staff.hawaheart@jeevanpath.test`, `staff.pinkcitytrauma@jeevanpath.test`, `staff.vaishalimc@jeevanpath.test`,
  `staff.mansarovarneuro@jeevanpath.test`, `staff.jagatpuraburns@jeevanpath.test`, `staff.vidhyadharkc@jeevanpath.test`,
  `staff.rajaparkgeneral@jeevanpath.test`

## Tests

```powershell
npm test
```

Tests use the local MongoDB service with throwaway databases named `jeevanpath_test_<n>`.

## Project layout

```
server/   Express API, Mongoose models, services, seed + demo scripts, tests
client/   React app (Vite, Tailwind, Leaflet)
docs/     architecture, shared contracts, CodeZero development record
```

## Simulated or limited parts (honest list)

- **Routing**: the public OSRM demo server is fair-use only. If it fails, ETAs fall back to a straight-line estimate
  and are labelled as such.
- **GPS**: the driver chooses Off / Real GPS / Simulated driving. Real GPS works only inside the Jaipur demo area.
  Simulated driving moves the ambulance in a straight line (sped up) to the pickup, then to the confirmed hospital;
  it is stored and shown as "simulated" everywhere.
- **Address search**: a typed pickup address is looked up with OpenStreetMap's public Nominatim service (Jaipur only,
  at most one search per second, cached). If it is down, the patient can still use their location or tap the map.
- **Beds**: hospitals track only General and ICU beds. NEWBORN cases need a hospital with a NICU facility and use an ICU bed.
- **Live ETA**: recalculated at most once a minute per mission (to respect the public OSRM server), so it can lag
  a little behind the moving marker.
- **Demo heartbeat**: the API refreshes seeded ambulance timestamps every 60 s (labelled simulated) so they stay searchable while their drivers are not logged in.
- **Data**: all hospitals, ambulances, drivers and staff are fictional.
