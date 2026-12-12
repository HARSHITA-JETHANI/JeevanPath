# CZ-3: Emergency request validation and error handling (smaller feature)

**Objective:** reusable `validate()` middleware and Zod schemas for patient emergency requests, returning the
standard `VALIDATION_ERROR` / `OUT_OF_SERVICE_AREA` responses so invalid data can never reach the database.

**Stage:** 3. **Mode:** Planned. **Agent:** coding agent (e.g. Codex).
**Before you start:** the project is a local Git repository (never pushed); commit or check `git status` is clean
so CodeZero's change list shows only its own files.

## Files CodeZero may create (nothing else)

- `server/src/middleware/validate.js`
- `server/src/validators/emergency.schemas.js`
- `server/tests/unit/validation/emergency.schemas.test.js`
- `server/tests/unit/validation/validate.test.js`
- `server/tests/integration/emergencyValidation.api.test.js`

**Must pass afterwards:** `npm test` (the 114 existing tests plus the new CZ-3 tests).
Claude mounts `validate()` on the real routes afterwards (Stage 3 integration); CodeZero does not edit routes.

## Prompt (paste exactly)

```text
You are implementing ONE feature (CZ-3) in an existing MERN repository called JeevanPath
(emergency ambulance coordination, Jaipur demo data). The repository is the local folder
E:\Harshi\JeevanPath (a local Git repository with no remote). Read it first, especially
docs/contracts/shared-contracts.md. Server code is in server/ and uses Node 20+, ES modules,
Express 5, Mongoose 9, Zod 4 (already installed as "zod") and Vitest. Do not restructure anything.

FEATURE: Request validation and error handling for patient emergency requests (backend only).

READ (do not modify) these existing files and use their exports exactly:
- server/src/config/constants.js: LIMITS (PATIENT_NAME_MIN/MAX 2/80, PATIENT_COUNT_MIN/MAX 1/10,
  ADDITIONAL_INFO_MAX 500, ADDRESS_MAX 200, NOTE_MAX 300), PHONE_E164_INDIA (/^\+91[6-9]\d{9}$/),
  PICKUP_SOURCE ({ GPS, MANUAL })
- server/src/config/emergencyCategories.js: CATEGORY_KEYS
- server/src/config/serviceArea.js: SERVICE_AREA, isValidLatLng({lat,lng}), isWithinServiceArea({lat,lng})
- server/src/utils/publicId.js: PUBLIC_ID_PATTERN
- server/src/utils/ApiError.js: new ApiError(statusCode, code, message, details?)
- server/src/middleware/errorHandler.js: errorHandler, notFoundHandler (formats every error as
  { success:false, error:{ code, message, details? } })
- server/src/controllers/emergency.controller.js and server/src/routes/emergencies.routes.js:
  how POST /api/emergencies currently receives its body (for context only)

CREATE ONLY these files (no other file may be created or edited, including package.json and routes):
- server/src/middleware/validate.js
- server/src/validators/emergency.schemas.js
- server/tests/unit/validation/emergency.schemas.test.js
- server/tests/unit/validation/validate.test.js
- server/tests/integration/emergencyValidation.api.test.js
If you believe any other file must change, do NOT change it: list it in your final report.
Do not add dependencies. Do not touch the database in validators.

PUBLIC INTERFACE:
1. validate.js:
   validate({ body, params, query }) → Express middleware. Each key is an optional Zod schema.
   - Parses each provided part with safeParse (body = req.body, params = req.params, query = req.query).
   - On success: req.body = the parsed body (trimmed/normalised values, unknown keys removed);
     parsed values of all parts are also stored in req.validated = { body, params, query }.
     (Express 5's req.query is read-only, so never assign to it.)
   - On failure: throw/next an ApiError with details = [{ field, message }] for EVERY issue, where
     field is the issue path joined with '.', e.g. "pickup.lat"; params/query issues are prefixed
     "params." / "query." (body issues have no prefix; an issue on the whole body uses field "body").
     * If the ONLY problems are pickup points outside the Jaipur service area →
       ApiError(422, 'OUT_OF_SERVICE_AREA', 'JeevanPath currently serves only Jaipur. For emergencies
       elsewhere, call 112.', details).
     * Otherwise → ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', details)
       (service-area issues are included in details too).
     Choose a clean, documented way to mark the service-area issue in the schema (e.g. a custom issue
     with params) so validate() can recognise it; do not match on message text.
   - Works for synchronous and async schemas; never lets a Zod error escape unformatted.
2. emergency.schemas.js (export each schema by name):
   a. emergencyCreateSchema (body of POST /api/emergencies). Object; unknown keys are STRIPPED
      (not an error), so a client can never set status, ambulance, publicId etc.
      - patientName: string, trimmed, length LIMITS.PATIENT_NAME_MIN..MAX, no control characters.
      - phone: string; accept "+919812345678", "9812345678", "+91 98123-45678", "09812345678";
        normalise to E.164 "+91XXXXXXXXXX"; the result must match PHONE_E164_INDIA.
      - category: one of CATEGORY_KEYS.
      - patientCount: integer number LIMITS.PATIENT_COUNT_MIN..MAX (strings like "2" are rejected).
      - additionalInfo: optional string, trimmed, max LIMITS.ADDITIONAL_INFO_MAX, default ''.
      - pickup: required object { lat: finite number -90..90, lng: finite number -180..180,
        address: optional string trimmed max LIMITS.ADDRESS_MAX default '', source: one of
        PICKUP_SOURCE values }. If lat/lng are valid but isWithinServiceArea is false, add the
        service-area issue on path ["pickup"].
      - Every text field must be a string: objects/arrays (e.g. {"$gt": ""}) are rejected.
      - A missing/non-object body (undefined, null, array, string) is a VALIDATION_ERROR.
   b. selectAmbulanceSchema (body of POST /api/emergencies/:publicId/select-ambulance, used in Stage 4):
      { ambulanceId: 24-character hex string }.
   c. cancelEmergencySchema (body of POST /api/emergencies/:publicId/cancel): { reason: optional
      string, trimmed, max LIMITS.NOTE_MAX, default '' }; an empty or missing body is allowed.
   d. publicIdParamSchema (params): { publicId: string matching PUBLIC_ID_PATTERN }.

TESTS (Vitest; no database needed except none at all - these tests must not connect to MongoDB):
- emergency.schemas.test.js: a valid Jaipur request passes and is normalised (trimmed name,
  E.164 phone, defaults for additionalInfo/address); each phone format above normalises correctly;
  rejects: short/long name, control characters, bad phone (e.g. "12345", "+15551234567",
  "5812345678"), unknown category, patientCount 0 / 11 / 2.5 / "2", missing pickup, lat 91,
  lng "75.7", NaN-like values, unknown pickup source, address over 200 chars, additionalInfo over
  500, object instead of string ({"$gt": ""}); unknown keys (status, ambulance, publicId) are
  stripped; a Delhi pickup (28.6139, 77.2090) produces the service-area issue; select/cancel/publicId
  schemas accept valid and reject invalid input.
- validate.test.js: call the middleware with fake req/res/next objects: success replaces req.body
  and sets req.validated; failure passes an ApiError with status 400, code VALIDATION_ERROR and
  correct dotted field paths incl. "params."/"query." prefixes; a Delhi-only problem gives 422
  OUT_OF_SERVICE_AREA; Delhi pickup PLUS a bad phone gives 400 VALIDATION_ERROR listing both.
- emergencyValidation.api.test.js: build a tiny Express app INSIDE the test (express.json(), one
  POST route using validate({ body: emergencyCreateSchema }) that echoes req.body, and the project's
  errorHandler) and use supertest: valid request → 200 with the normalised body; invalid JSON →
  400 INVALID_JSON (from the existing errorHandler); invalid fields → 400 VALIDATION_ERROR with
  details; Delhi → 422 OUT_OF_SERVICE_AREA; response shape { success:false, error:{ code, message,
  details } }; a GET route with validate({ params: publicIdParamSchema }) rejects "/abc" and accepts
  a valid JVP- id.

ACCEPTANCE: `npm test` (run from E:\Harshi\JeevanPath) passes with no existing tests broken;
no files outside the list are changed; no new dependencies.

FINAL REPORT: list files created, key design decisions (especially how the service-area issue is
marked and how field paths are built), assumptions, any changes you think other files need, and the
test command output summary.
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
| Evidence (screenshot file names) | |
