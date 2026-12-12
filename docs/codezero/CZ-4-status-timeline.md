# CZ-4: Emergency status history and timeline API (smaller feature)

**Objective:** the allowed-transitions table, atomic `transitionEmergency()` (with `guard` and `update`),
event recording (`EmergencyEvent` model) and the timeline API for patient, driver and hospital.

**Stage:** 4 (before Claude's dispatch work). **Mode:** Planned. **Agent:** coding agent (e.g. Codex).
**Before you start:** `git status` must be clean so CodeZero's change list shows only its own files.

## Files CodeZero may create (nothing else)

- `server/src/models/EmergencyEvent.js`
- `server/src/services/timeline/transitions.js`
- `server/src/services/timeline/timelineService.js`
- `server/src/services/timeline/index.js`
- `server/src/controllers/timeline.controller.js`
- `server/src/routes/timeline.routes.js`
- `server/tests/unit/timeline/transitions.test.js`
- `server/tests/integration/timelineService.test.js`
- `server/tests/integration/timeline.api.test.js`

**Must pass afterwards:** `npm test` (the 185 existing tests plus the new CZ-4 tests).
Claude mounts the timeline routes and calls `transitionEmergency()` from the dispatch code afterwards.

## Prompt (paste exactly)

```text
You are implementing ONE feature (CZ-4) in an existing MERN repository called JeevanPath
(emergency ambulance coordination, Jaipur demo data). The repository is the local folder
E:\Harshi\JeevanPath (a local Git repository with no remote). Read it first, especially
docs/contracts/shared-contracts.md and docs/architecture.md section 2 (status machine).
Server code is in server/ and uses Node 20+, ES modules, Express 5, Mongoose 9, Zod 4 and Vitest.
MongoDB is a single local server (NOT a replica set), so do not use transactions. Do not restructure anything.

FEATURE: Emergency status rules, status history (timeline) and the timeline API (backend only).

READ (do not modify) these existing files and use their exports exactly:
- server/src/config/emergencyStatus.js: EMERGENCY_STATUS, EMERGENCY_STATUS_VALUES,
  EMERGENCY_STATUS_LABELS, TERMINAL_STATUSES
- server/src/config/constants.js: ACTOR_TYPES (PATIENT, DRIVER, HOSPITAL_STAFF, SYSTEM), ROLES,
  HOSPITAL_ASSIGNMENT_STATUS, LIMITS (NOTE_MAX 300)
- server/src/models/index.js: Emergency (fields status, driver, currentRequest, hospitalAssignment ...)
- server/src/utils/ApiError.js, server/src/utils/respond.js (sendSuccess)
- server/src/middleware/auth.js: requireAuth (sets req.user and req.actor = { type, userId, displayName }),
  requireRole(...roles)
- server/src/middleware/trackingAccess.js: requireTrackingAccess (sets req.emergency and
  req.actor = { type: 'PATIENT', userId: null, displayName })
- server/src/middleware/validate.js: validate({ body, params, query })
- server/src/validators/emergency.schemas.js: publicIdParamSchema
- server/src/routes/index.js, server/src/app.js, server/src/middleware/errorHandler.js (for tests)
- server/tests/helpers/*: connectTestDb/clearTestDb/closeTestDb, makeUser, makeHospital,
  makeHospitalStaff, makeAmbulance, makeEmergency (accepts overrides such as status, driver,
  ambulance, currentRequest, hospitalAssignment), loginAs(user, password, app), TEST_PASSWORD

CREATE ONLY these files (no other file may be created or edited, including package.json,
models/index.js and routes/index.js):
- server/src/models/EmergencyEvent.js
- server/src/services/timeline/transitions.js
- server/src/services/timeline/timelineService.js
- server/src/services/timeline/index.js
- server/src/controllers/timeline.controller.js
- server/src/routes/timeline.routes.js
- server/tests/unit/timeline/transitions.test.js
- server/tests/integration/timelineService.test.js
- server/tests/integration/timeline.api.test.js
If you believe any other file must change, do NOT change it: list it in your final report.
Do not add dependencies. Do not emit Socket.IO events.

1. models/EmergencyEvent.js - append-only history, model name 'EmergencyEvent':
   { emergency: ObjectId ref Emergency (required), type: one of EVENT_TYPES (required),
     fromStatus: status or null, toStatus: status or null,
     actor: { type: ACTOR_TYPES value (required), userId: ObjectId or null, displayName: string max 80 },
     note: string trimmed max LIMITS.NOTE_MAX default '', data: plain object default {} },
   timestamps with createdAt only. Index { emergency: 1, createdAt: 1, _id: 1 }.
   Export EVENT_TYPES = { CREATED, STATUS_CHANGED, HOSPITAL_SELECTED, HOSPITAL_ACKNOWLEDGED,
   HOSPITAL_REJECTED, HOSPITAL_WITHDRAWN, BED_RELEASED } (key = value) and the model.

2. services/timeline/transitions.js (pure, no DB) - the ONLY place the status machine lives:
   ALLOWED_TRANSITIONS (frozen) = { fromStatus: { toStatus: [actor types allowed] } } exactly:
     SEARCHING:              AMBULANCE_REQUESTED [PATIENT, SYSTEM], NO_AMBULANCE_AVAILABLE [SYSTEM], CANCELLED [PATIENT]
     AMBULANCE_REQUESTED:    ACCEPTED [DRIVER], SEARCHING [DRIVER, SYSTEM], CANCELLED [PATIENT]
     NO_AMBULANCE_AVAILABLE: SEARCHING [PATIENT], CANCELLED [PATIENT]
     ACCEPTED:               EN_ROUTE_TO_PICKUP [DRIVER], CANCELLED [PATIENT]
     EN_ROUTE_TO_PICKUP:     AT_PICKUP [DRIVER], CANCELLED [PATIENT]
     AT_PICKUP:              PATIENT_ONBOARD [DRIVER], CANCELLED [PATIENT]
     PATIENT_ONBOARD:        EN_ROUTE_TO_HOSPITAL [DRIVER]
     EN_ROUTE_TO_HOSPITAL:   AT_HOSPITAL [DRIVER]
     AT_HOSPITAL:            COMPLETED [HOSPITAL_STAFF]
     COMPLETED, CANCELLED:   {} (terminal)
   Functions: canTransition(from, to, actorType) -> boolean;
   getAllowedNextStatuses(from, actorType?) -> string[] (all next statuses, or only those the actor may use);
   assertTransition(from, to, actorType) -> throws ApiError(409,'INVALID_TRANSITION', ...) when the pair
   is not in the table, ApiError(403,'ACTOR_NOT_ALLOWED', ...) when the pair exists but not for this actor.

3. services/timeline/timelineService.js:
   a. transitionEmergency({ emergencyId, to, actor, from, note = '', guard = {}, update = {}, eventData = {} })
      -> Promise<{ emergency, event, from }>
      - Validates: `to` is a known status, actor.type is an ACTOR_TYPES value (else ApiError 400
        'INVALID_TRANSITION_INPUT'). `update` may only contain MongoDB operator keys ($set, $unset, $push,
        $pull, $inc, $addToSet) and must not touch `status` (throw a plain Error: programming mistake).
      - Reads the current status (404 'NOT_FOUND' if the emergency does not exist). If `from` is given and
        differs -> 409 'STATUS_CONFLICT'. Calls assertTransition(current, to, actor.type).
      - ONE atomic findOneAndUpdate with filter { _id, status: current, ...guard } and the update merged
        with { $set: { status: to } }, returning the new document.
        Special rule: to EN_ROUTE_TO_HOSPITAL also requires 'hospitalAssignment.status': 'ACKNOWLEDGED'
        in the filter.
      - If nothing matched, re-read and answer: 404 NOT_FOUND (deleted), 409 'STATUS_CONFLICT' (status
        changed meanwhile, e.g. two requests raced), 409 'HOSPITAL_NOT_ACKNOWLEDGED' (the special rule
        failed), otherwise 409 'GUARD_FAILED' (a caller guard such as
        { 'currentRequest.expiresAt': { $gt: new Date() } } did not match). Nothing is changed and no
        event is written in these cases.
      - On success write ONE EmergencyEvent { type: STATUS_CHANGED, fromStatus: current, toStatus: to,
        actor, note, data: eventData }. If writing the event fails, the status change stays: log the error
        (not when NODE_ENV is 'test') and return event: null.
   b. recordEmergencyCreated({ emergency, actor }) -> event { type: CREATED, fromStatus: null,
      toStatus: emergency.status }.
   c. recordEmergencyEvent({ emergencyId, type, actor, note, data }) -> event; for the non-status types
      only (CREATED and STATUS_CHANGED are rejected with a plain Error).
   d. getTimeline(emergencyId, { audience }) -> entries sorted by createdAt then _id, oldest first:
      { id, type, label, fromStatus, toStatus, actor: { type, displayName }, note, data, at }.
      label: for status events EMERGENCY_STATUS_LABELS[toStatus]; CREATED -> 'Request created';
      other types get a short readable label. actor.userId is NEVER returned.
      audience 'PATIENT': `data` is omitted and actor.displayName becomes a role word
      ('You' for PATIENT, 'Ambulance driver', 'Hospital', 'JeevanPath' for SYSTEM).
      audience 'DRIVER' / 'HOSPITAL_STAFF': data and displayName included.
   services/timeline/index.js re-exports everything public from transitions.js and timelineService.js
   plus EVENT_TYPES.

4. controllers/timeline.controller.js + routes/timeline.routes.js:
   timeline.routes.js default-exports ONE Express Router with full paths (Claude will mount it with
   router.use(timelineRoutes) inside the existing /api router):
   - GET /emergencies/:publicId/timeline -> validate({ params: publicIdParamSchema }),
     requireTrackingAccess, patient timeline (audience PATIENT).
   - GET /driver/emergencies/:id/timeline -> requireAuth, requireRole(ROLES.DRIVER), validate id as a
     24-hex ObjectId, allowed only if the emergency's driver OR currentRequest.driver is req.user;
     otherwise 404 NOT_FOUND (do not reveal that it exists).
   - GET /hospital/emergencies/:id/timeline -> requireAuth, requireRole(ROLES.HOSPITAL_STAFF),
     24-hex id, allowed only if hospitalAssignment.hospital equals req.user.hospital; otherwise 404.
   Responses: sendSuccess(res, { publicId, status, statusLabel, timeline: [...] }).

TESTS (Vitest; DB tests use beforeAll(connectTestDb), afterEach(clearTestDb), afterAll(closeTestDb)):
- unit/timeline/transitions.test.js: every allowed pair and its actors from the table; examples of
  forbidden pairs (SEARCHING->ACCEPTED, COMPLETED->SEARCHING, PATIENT_ONBOARD->CANCELLED); wrong actor
  -> ACTOR_NOT_ALLOWED; terminal statuses have no next status; every EMERGENCY_STATUS value is a key.
- integration/timelineService.test.js: success updates status and writes exactly one event; invalid
  pair -> 409 INVALID_TRANSITION with no change and no event; wrong actor -> 403; `from` mismatch ->
  STATUS_CONFLICT; two transitions started at the same time from the same status with Promise.all ->
  exactly one succeeds and the other gets STATUS_CONFLICT; an expired currentRequest guard ->
  GUARD_FAILED and nothing changes; EN_ROUTE_TO_HOSPITAL without an ACKNOWLEDGED hospital ->
  HOSPITAL_NOT_ACKNOWLEDGED; `update` with $set/$push is applied in the same write; `update` touching
  status throws; recordEmergencyCreated/recordEmergencyEvent; getTimeline order and both audiences
  (patient view has no data and no userId anywhere).
- integration/timeline.api.test.js: build the app in the test: express(), express.json(),
  cookieParser(), app.use('/api', apiRoutes) (existing routes, so loginAs works),
  app.use('/api', timelineRoutes), then the project's notFoundHandler and errorHandler; call
  loginAs(user, TEST_PASSWORD, app). Cover: patient with the right token sees the timeline, wrong token
  -> 404, malformed publicId -> 400; assigned driver sees it, another driver -> 404, no login -> 401,
  hospital staff on the driver route -> 403; staff of the assigned hospital sees it, other hospital's
  staff -> 404; userId never appears in any response.

ACCEPTANCE: `npm test` (run from E:\Harshi\JeevanPath) passes with no existing tests broken;
no files outside the list are changed; no new dependencies.

FINAL REPORT: list files created, key design decisions (especially how races are detected and how
guard failures are told apart), assumptions, any changes you think other files need, and the test
command output summary.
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
