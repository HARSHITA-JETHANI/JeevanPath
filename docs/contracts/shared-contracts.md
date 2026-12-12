# Shared contracts (Stage 1)

These files are owned by Claude. CodeZero tasks **read and import** them but must **not edit** them.
If a CodeZero task needs a change here, it lists the change in its final report and Claude makes it.

## Conventions

- Server: Node 20+, ES modules (`import`/`export`), Express 5, Mongoose 9, Vitest.
- Coordinates in code are always `{ lat, lng }`. Only GeoJSON stores `[lng, lat]` (use `utils/geoPoint.js`).
- Expected failures throw `ApiError`; the global error handler formats every error response.
- Success responses: `{ success: true, data }` (use `sendSuccess(res, data, status)` from `utils/respond.js`).
- Error responses: `{ success: false, error: { code, message, details? } }`, where `details` is
  `[{ field, message }]` for validation errors.
- CodeZero services never emit Socket.IO events and never call `res.*` - they return data or throw `ApiError`.
- Do not add npm dependencies. Everything needed is installed (`zod` is available for CZ-3).

## `server/src/config/env.js`

`import { env } from '../config/env.js'` - a plain, mutable object (tests may change a value and restore it).

| Key | Default | Meaning |
|---|---|---|
| `OSRM_BASE_URL` | `https://router.project-osrm.org` | OSRM server, no trailing slash |
| `OSRM_TIMEOUT_MS` | 4000 | abort OSRM requests after this |
| `ROUTING_MODE` | `osrm` | `osrm` or `straight_line` (skip OSRM) |
| `FALLBACK_SPEED_KMH` | 30 | straight-line estimate speed |
| `ROAD_FACTOR` | 1.3 | straight-line distance multiplier |
| `AMBULANCE_SEARCH_RADIUS_KM` | 25 | `$geoNear` max distance |
| `AMBULANCE_SHORTLIST_SIZE` | 15 | max candidates sent to OSRM |
| `AMBULANCE_STALE_MINUTES` | 10 | older `lastLocationAt` = excluded |
| `HOSPITAL_RECOMMENDATION_LIMIT` | 3 | top-N hospitals shown to the driver |
| `DRIVER_RESPONSE_SECONDS` | 120 | driver accept/decline deadline |
| `ETA_REFRESH_SECONDS` | 60 | live ETA recalculation interval |

## `server/src/config/constants.js`

Object enums (key = value): `ROLES`, `ACTOR_TYPES` (`PATIENT`, `DRIVER`, `HOSPITAL_STAFF`, `SYSTEM`),
`AMBULANCE_STATUS` (`OFFLINE`, `AVAILABLE`, `REQUESTED`, `ON_MISSION`, `MAINTENANCE`), `EQUIPMENT`, `SPECIALTIES`,
`FACILITIES`, `BED_TYPES` (`emergency`, `general`, `icu`, `nicu` - the keys of `hospital.beds`), `LOCATION_SOURCE`,
`PICKUP_SOURCE` (`GPS`, `MANUAL`), `HOSPITAL_ASSIGNMENT_STATUS`, `DISPATCH_OUTCOME`, `ETA_TARGET`,
`ROUTING_METHOD` (`OSRM`, `STRAIGHT_LINE_ESTIMATE`, `MIXED`).

Arrays/other: `VEHICLE_LEVELS = ['BLS', 'ALS', 'MICU']` (ordered, compare by index), `VEHICLE_LEVEL_LABELS`,
`LIMITS` (`PATIENT_NAME_MIN/MAX` 2/80, `PATIENT_COUNT_MIN/MAX` 1/10, `ADDITIONAL_INFO_MAX` 500, `ADDRESS_MAX` 200,
`NOTE_MAX` 300), `PHONE_E164_INDIA = /^\+91[6-9]\d{9}$/`.

## `server/src/config/emergencyCategories.js`

- `CATEGORY_KEYS`: `CARDIAC, STROKE, TRAUMA, BREATHING, PREGNANCY, CHILD, NEWBORN, BURNS, OTHER`
- `isValidCategory(key) -> boolean`
- `getCategoryRequirements(key)` -> `null` for unknown keys, otherwise (deep-frozen):
  ```js
  { key, label, description,
    ambulance: { minLevel, requiredEquipment: [] },
    hospital: { requiredSpecialtiesAnyOf: [], requiredFacilities: [], preferredSpecialties: [],
                preferredFacilities: [], bedType } }
  ```
- `listCategoriesForClient() -> [{ key, label, description }]`

## `server/src/config/emergencyStatus.js`

`EMERGENCY_STATUS` (`SEARCHING`, `AMBULANCE_REQUESTED`, `NO_AMBULANCE_AVAILABLE`, `ACCEPTED`, `EN_ROUTE_TO_PICKUP`,
`AT_PICKUP`, `PATIENT_ONBOARD`, `EN_ROUTE_TO_HOSPITAL`, `AT_HOSPITAL`, `COMPLETED`, `CANCELLED`),
`EMERGENCY_STATUS_VALUES`, `EMERGENCY_STATUS_LABELS`, `TERMINAL_STATUSES`.
The allowed transitions table belongs to CZ-4.

## `server/src/config/serviceArea.js`

`SERVICE_AREA` (Jaipur: centre 26.9124, 75.7873; bounds lat 26.70-27.10, lng 75.60-76.00),
`isValidLatLng({ lat, lng })`, `isWithinServiceArea({ lat, lng })`.

## Models (`server/src/models/index.js` exports `User`, `Ambulance`, `Hospital`, `Emergency`)

- **Ambulance**: `registrationNumber`, `vehicleLevel`, `equipment[]`, `patientCapacity`, `operatorName`, `driver`
  (ref User, unique), `status`, `location` (GeoJSON Point, **2dsphere**), `lastLocationAt`, `locationSource`,
  `currentEmergency`.
- **Hospital**: `name`, `address`, `phone`, `location` (Point, **2dsphere**), `acceptingEmergencies`, `specialties[]`,
  `facilities[]`, `beds.{emergency,general,icu,nicu}.{total,available}`, `capacityUpdatedAt`.
- **Emergency**: `publicId`, `trackingTokenHash` (select:false), `patientName`, `phone`,
  `pickup.{location,address,source}`, `category`, `patientCount`, `additionalInfo`, `status`, `dispatchRound`,
  `currentRequest`, `dispatchAttempts[]`, `ambulance`, `driver`, `eta`, `hospitalRecommendations`,
  `hospitalAssignment`, `rejectedHospitals[]`, `cancelReason`, `completedAt`.
- **User**: `name`, `email`, `passwordHash` (select:false), `phone`, `role`, `hospital` (staff only), `isActive`.
  A driver's ambulance is `Ambulance.findOne({ driver: user._id })`.

## Utilities and middleware

- `utils/ApiError.js`: `new ApiError(statusCode, code, message, details?)` (named and default export).
- `utils/geoPoint.js`: `toGeoPoint({ lat, lng })`, `fromGeoPoint(point)`.
- `utils/publicId.js`: `generatePublicId()`, `PUBLIC_ID_PATTERN`.
- `middleware/auth.js`: `requireAuth` (sets `req.user`, `req.actor`), `requireRole(...roles)`.
- `middleware/trackingAccess.js`: `requireTrackingAccess` for `/:publicId` routes (sets `req.emergency`, `req.actor`).
- `services/lifecycle/trackingToken.js`: `generateTrackingToken()`, `hashTrackingToken()`, `verifyTrackingToken()`.

## Integrated CodeZero modules

- **CZ-2** `services/hospitalMatching/index.js`: `findAndRankHospitals({ origin, category, patientCount = 1,
  excludeHospitalIds = [], limit = 3, candidatePool = 10 })` -> `{ hospitals, meta }`. Each hospital:
  `{ hospitalId, name, address, phone, location, rank, etaSeconds, etaMinutes, distanceMeters, routingMethod, bedType,
  bedsAvailable, matchedSpecialties, matchedFacilities, reasons }`. `meta: { evaluated, eligible, routingMethod
  (null when nothing routed), generatedAt, emptyReason? }`; emptyReason: `NO_HOSPITAL_ACCEPTING`,
  `NO_SPECIALTY_MATCH`, `NO_BEDS_AVAILABLE`, `ALL_EXCLUDED`. Also `checkHospitalEligibility(hospital, { category,
  patientCount, excludeHospitalIds })` -> `{ eligible, reasons, codes }` (used to re-check the driver's choice),
  `rankHospitals(candidates, { category })`. Read-only; errors `400 INVALID_MATCHING_INPUT`, `400 INVALID_CATEGORY`.

- **CZ-1** `services/ambulanceMatching/index.js`: `findAndRankAmbulances({ pickup, category, patientCount,
  excludeAmbulanceIds = [], limit = 5 })` -> `{ candidates, meta }` (meta.emptyReason: `NONE_IN_RADIUS`,
  `NONE_MATCH_CAPABILITY`, `NONE_MATCH_CAPACITY`), `isAmbulanceEligible`, `rankAmbulanceCandidates`,
  `getTravelMetrics({ origins, destinations })`, `haversineMeters(a, b)`. Never returns driver data.
- **CZ-3** `middleware/validate.js`: `validate({ body, params, query })` (Zod schemas). Success: `req.body` is the
  parsed body (unknown keys stripped), all parts in `req.validated`. Failure: `400 VALIDATION_ERROR` with
  `details: [{ field, message }]` (`pickup.lat`, `params.publicId`, `body`), or `422 OUT_OF_SERVICE_AREA` when the
  only problem is a pickup outside Jaipur.
  `validators/emergency.schemas.js`: `emergencyCreateSchema` (phone normalised to `+91XXXXXXXXXX`),
  `selectAmbulanceSchema`, `cancelEmergencySchema`, `publicIdParamSchema`, `isServiceAreaIssue`.
  `validators/auth.schemas.js` (Claude): `loginSchema`.
  Note: each `validate()` call replaces `req.validated`, so a route that needs params AND body in
  `req.validated` must use ONE call: `validate({ params, body })`.
- **CZ-4** `services/timeline/index.js`: `ALLOWED_TRANSITIONS` (the only status machine), `canTransition`,
  `getAllowedNextStatuses`, `assertTransition`; `transitionEmergency({ emergencyId, to, actor, from, note, guard,
  update, eventData })` -> `{ emergency, event, from }` - the ONLY way to change `Emergency.status`. One conditional
  write; errors: `400 INVALID_TRANSITION_INPUT`, `404 NOT_FOUND`, `409 INVALID_TRANSITION`, `403 ACTOR_NOT_ALLOWED`,
  `409 STATUS_CONFLICT` (lost a race / `from` mismatch), `409 HOSPITAL_NOT_ACKNOWLEDGED`, `409 GUARD_FAILED`.
  `recordEmergencyCreated` (called by `createEmergency`), `recordEmergencyEvent` (hospital/bed events),
  `getTimeline(id, { audience })`. Model `EmergencyEvent` (append-only, `EVENT_TYPES`).
  Routes (mounted in `routes/index.js`): `GET /emergencies/:publicId/timeline` (token),
  `GET /driver/emergencies/:id/timeline`, `GET /hospital/emergencies/:id/timeline`.

## Test helpers (`server/tests/helpers/`)

Tests use the **local MongoDB service** (no download). Each Vitest worker uses database `jeevanpath_test_<n>`.

- `db.js`: `connectTestDb()` (connects, drops leftovers, builds all indexes incl. 2dsphere), `clearTestDb()`,
  `closeTestDb()`. Usage: `beforeAll(connectTestDb); afterEach(clearTestDb); afterAll(closeTestDb);`
- `factories.js` (all async, return saved documents):
  - `makeUser(overrides)` - default DRIVER; `makeHospitalStaff(hospital, overrides)`
  - `makeAmbulance({ at: { lat, lng }, minutesSinceUpdate, driver, status, vehicleLevel, equipment, patientCapacity, ... })`
    - default: AVAILABLE ALS, fresh location at Jaipur centre, own new driver
  - `makeHospital({ at, beds: { icu: { total, available } }, specialties, facilities, acceptingEmergencies, ... })`
  - `makeEmergency({ at, category, patientCount, status, ... })` -> `{ emergency, trackingToken }`
  - `JAIPUR_CENTER`, `TEST_PASSWORD`
- `app.js`: `createTestApp()`, `loginAs(user, password?, app?)` -> logged-in Supertest agent.
- Mock OSRM in tests with `vi.stubGlobal('fetch', vi.fn(...))` and `vi.unstubAllGlobals()` in `afterEach`.
  Tests must never call the real OSRM server.
