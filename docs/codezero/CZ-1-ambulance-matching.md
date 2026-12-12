# CZ-1: Geospatial ambulance discovery and ranking (major feature)

**Objective:** find AVAILABLE ambulances near the patient with MongoDB 2dsphere search, filter by capability,
capacity and location freshness, compute road ETA with OSRM (labelled straight-line fallback), and rank by ETA.

**Stage:** 2 (first CodeZero activity). **Mode:** Planned. **Agent:** coding agent (e.g. Codex).

## Files CodeZero may create (nothing else)

- `server/src/services/routing/geo.js`
- `server/src/services/routing/routingService.js`
- `server/src/services/ambulanceMatching/eligibility.js`
- `server/src/services/ambulanceMatching/ranking.js`
- `server/src/services/ambulanceMatching/ambulanceMatchingService.js`
- `server/src/services/ambulanceMatching/index.js`
- `server/tests/unit/routing/geo.test.js`
- `server/tests/unit/routing/routingService.test.js`
- `server/tests/unit/ambulanceMatching/eligibility.test.js`
- `server/tests/unit/ambulanceMatching/ranking.test.js`
- `server/tests/integration/ambulanceMatching.test.js`

**Must pass afterwards:** `npm test` (the 52 existing Stage 1 tests plus the new CZ-1 tests).

## Prompt (paste exactly)

```text
You are implementing ONE feature (CZ-1) in an existing MERN repository called JeevanPath
(emergency ambulance coordination, Jaipur demo data). Index and read the repository first,
especially docs/contracts/shared-contracts.md. Server code is in server/ and uses Node 20+,
ES modules, Express 5, Mongoose 9 and Vitest. Do not restructure anything.

FEATURE: Geospatial ambulance discovery and ranking (backend service only).

READ (do not modify) these existing files and use their exports exactly:
- server/src/config/env.js: env.OSRM_BASE_URL, env.OSRM_TIMEOUT_MS, env.ROUTING_MODE
  ('osrm' | 'straight_line'), env.FALLBACK_SPEED_KMH, env.ROAD_FACTOR,
  env.AMBULANCE_SEARCH_RADIUS_KM, env.AMBULANCE_SHORTLIST_SIZE, env.AMBULANCE_STALE_MINUTES
  (env is a plain mutable object; tests may change a value and must restore it)
- server/src/config/constants.js: AMBULANCE_STATUS, VEHICLE_LEVELS (ordered ['BLS','ALS','MICU']),
  EQUIPMENT, ROUTING_METHOD ({ OSRM, STRAIGHT_LINE_ESTIMATE, MIXED })
- server/src/config/emergencyCategories.js: getCategoryRequirements(categoryKey)
  → { key, label, description, ambulance: { minLevel, requiredEquipment }, hospital: {...} } or null
- server/src/models/index.js → Ambulance (location is GeoJSON Point [lng,lat] with a 2dsphere index;
  fields: registrationNumber, vehicleLevel, equipment, patientCapacity, operatorName, status,
  location, lastLocationAt, driver)
- server/src/utils/ApiError.js: new ApiError(statusCode, code, message, details?)
- server/src/utils/geoPoint.js: toGeoPoint({lat,lng}), fromGeoPoint(point)
- server/tests/helpers/db.js: connectTestDb, clearTestDb, closeTestDb (local MongoDB test database;
  connectTestDb already builds the 2dsphere indexes)
- server/tests/helpers/factories.js: makeAmbulance({ at: {lat,lng}, minutesSinceUpdate, status,
  vehicleLevel, equipment, patientCapacity, ... }) returns a saved Ambulance; JAIPUR_CENTER

CREATE ONLY these files (no other file may be created or edited, including package.json):
- server/src/services/routing/geo.js
- server/src/services/routing/routingService.js
- server/src/services/ambulanceMatching/eligibility.js
- server/src/services/ambulanceMatching/ranking.js
- server/src/services/ambulanceMatching/ambulanceMatchingService.js
- server/src/services/ambulanceMatching/index.js (re-exports the public API)
- server/tests/unit/routing/geo.test.js
- server/tests/unit/routing/routingService.test.js
- server/tests/unit/ambulanceMatching/eligibility.test.js
- server/tests/unit/ambulanceMatching/ranking.test.js
- server/tests/integration/ambulanceMatching.test.js
If you believe any other file must change, do NOT change it: list it in your final report.
Do not add dependencies. Do not emit Socket.IO events or touch Express routes/controllers.

PUBLIC INTERFACE (exact names and shapes; coordinates in code are { lat, lng }):
1. geo.js: haversineMeters(a, b) → number (meters)
2. routingService.js:
   getTravelMetrics({ origins, destinations }) →
     Promise<{ method: 'OSRM'|'STRAIGHT_LINE_ESTIMATE'|'MIXED',
               matrix: origins × destinations of { distanceMeters, durationSeconds, method } }>
   - If env.ROUTING_MODE === 'osrm': ONE request to the OSRM table service
     GET {OSRM_BASE_URL}/table/v1/driving/{lng,lat;lng,lat;...}?sources=..&destinations=..&annotations=duration,distance
     using global fetch with an AbortController timeout of env.OSRM_TIMEOUT_MS.
   - On network error, timeout, non-2xx, response code !== 'Ok', or a null cell: fall back
     (for the whole call, or per cell for null cells) to a straight-line estimate:
     distanceMeters = haversine × env.ROAD_FACTOR;
     durationSeconds = distanceMeters / (env.FALLBACK_SPEED_KMH km/h converted to m/s).
     Label those cells method 'STRAIGHT_LINE_ESTIMATE'. It must never throw because of routing.
   - If env.ROUTING_MODE === 'straight_line': make no fetch call; all cells are estimates.
   - Top-level method is 'MIXED' when cells use both methods.
   - Empty origins or destinations → { method: 'OSRM' or 'STRAIGHT_LINE_ESTIMATE', matrix: [] } without fetching.
3. eligibility.js (pure, no DB):
   isAmbulanceEligible(ambulance, { minLevel, requiredEquipment, patientCount, now, staleMinutes })
   → { eligible: boolean, reasons: string[] } where reasons use the codes NOT_AVAILABLE,
     LEVEL_TOO_LOW, MISSING_EQUIPMENT, INSUFFICIENT_CAPACITY, STALE_LOCATION, NO_LOCATION.
   It must accept both Mongoose documents and plain objects.
4. ranking.js (pure): rankAmbulanceCandidates(candidates) → NEW sorted array with rank (1-based):
   etaSeconds asc, then roadDistanceMeters asc, then straightLineDistanceMeters asc,
   then registrationNumber asc (fully deterministic). Do not mutate the input.
5. ambulanceMatchingService.js:
   findAndRankAmbulances({ pickup, category, patientCount, excludeAmbulanceIds = [], limit = 5 })
   → Promise<{ candidates, meta }>
   Steps:
   a. Validate inputs defensively: pickup lat/lng finite and in range, patientCount integer ≥ 1,
      limit integer 1–20, excludeAmbulanceIds all valid ObjectIds → otherwise
      ApiError(400,'INVALID_MATCHING_INPUT', message, details). Unknown category →
      ApiError(400,'INVALID_CATEGORY', ...).
   b. ONE aggregation starting with $geoNear (key 'location', spherical: true,
      maxDistance = AMBULANCE_SEARCH_RADIUS_KM in meters, distanceField 'straightLineDistanceMeters')
      whose query filters: status AVAILABLE, lastLocationAt ≥ now − AMBULANCE_STALE_MINUTES,
      vehicleLevel in the levels ≥ minLevel, equipment $all requiredEquipment (skip when empty),
      patientCapacity ≥ patientCount, _id $nin excludeAmbulanceIds.
      Limit to AMBULANCE_SHORTLIST_SIZE.
   c. Call getTravelMetrics ONCE (origins = shortlisted ambulances, destinations = [pickup]).
   d. Build candidates: { ambulanceId (string), registrationNumber, vehicleLevel, equipment,
      patientCapacity, operatorName, location: {lat,lng}, straightLineDistanceMeters (rounded),
      roadDistanceMeters (rounded), etaSeconds (rounded), etaMinutes (Math.ceil(etaSeconds/60)),
      routingMethod }, rank them, return the first `limit`.
      Never include driver data (no driver id, name or phone).
   e. meta: { category, requirements (the ambulance requirements object), searchRadiusKm,
      staleThresholdMinutes, shortlistedCount, returnedCount, routingMethod, emptyReason? }.
      Only when there are no results, set emptyReason using at most ONE extra cheap query:
      'NONE_IN_RADIUS' (no AVAILABLE, fresh ambulance within the radius at all),
      'NONE_MATCH_CAPABILITY' (some exist but none meet level/equipment),
      'NONE_MATCH_CAPACITY' (capability ok but patientCapacity too small).
      This function will be called repeatedly for sequential reassignment with a growing
      excludeAmbulanceIds list, so it must do exactly one aggregation and at most one routing
      call per invocation (plus the optional empty-result diagnostic query).
6. index.js exports findAndRankAmbulances, isAmbulanceEligible, rankAmbulanceCandidates,
   getTravelMetrics and haversineMeters.

TESTS (Vitest; mock OSRM with vi.stubGlobal('fetch', vi.fn(...)) and vi.unstubAllGlobals() in afterEach;
never call the real OSRM server). Use Jaipur coordinates in all tests (pickup around lat 26.9124,
lng 75.7873; place test ambulances within roughly 2–20 km of it), and one ambulance ~40 km away to
test the radius exclusion.
- geo: a known distance between two Jaipur points within 1%; zero distance for the same point.
- routingService: OSRM success parsing (URL uses lng,lat order and correct sources/destinations);
  timeout → fallback; non-2xx → fallback; code 'NoRoute' → fallback; a null cell → only that cell
  falls back and method is 'MIXED'; ROUTING_MODE 'straight_line' makes no fetch call.
- eligibility: one test per reason code, plus a fully eligible case.
- ranking: lower ETA wins even when straight-line distance is larger; ties broken by road distance,
  then straight-line distance, then registrationNumber; input array not mutated.
- integration (use tests/helpers/db.js: beforeAll(connectTestDb), afterEach(clearTestDb),
  afterAll(closeTestDb)): excludes OFFLINE/REQUESTED/ON_MISSION/MAINTENANCE, stale (minutesSinceUpdate
  above the threshold), under-level, missing-equipment, insufficient-capacity, out-of-radius and
  excludeAmbulanceIds; a closer straight-line ambulance with a longer OSRM ETA ranks below a farther
  one with a shorter ETA; OSRM failure still returns results labelled STRAIGHT_LINE_ESTIMATE;
  respects limit; correct emptyReason values; candidates contain no driver data; invalid category
  and invalid coordinates throw the specified ApiErrors.

ACCEPTANCE: `npm test` (run from the project root or server/) passes with no existing tests broken;
no files outside the list are changed; no new dependencies.

FINAL REPORT: list files created, key design decisions, assumptions, any changes you think other
files need, and the test command output summary.
```

## Record (fill in from what actually happened)

| Item | Notes |
|---|---|
| Date performed | |
| CodeZero mode / agent used | |
| Plan approved? Any plan changes requested? | |
| Files changed (from CodeZero's change list) | |
| What CodeZero implemented (summary) | |
| What I inspected myself | |
| What I modified myself (if anything) | |
| Tests run and result | |
| Claude review findings and resolution | |
| Final result | |
| Evidence (screenshot file names in docs/screenshots/) | |
