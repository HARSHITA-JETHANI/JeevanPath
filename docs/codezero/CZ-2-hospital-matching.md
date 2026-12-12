# CZ-2: Hospital suitability and matching engine (major feature)

**Objective:** after the driver accepts, evaluate Jaipur hospitals with hard eligibility filters
(accepting emergencies, required specialty, free beds of the required type, not already rejected), then rank
the eligible ones by compatibility tier, road ETA and distance (no weighted formula) and return up to 3 with reasons.

**Stage:** 5 (before Claude's hospital work). **Mode:** Planned. **Agent:** coding agent.
**Before you start:** `git status` must be clean so CodeZero's change list shows only its own files.

## Files CodeZero may create (nothing else)

- `server/src/services/hospitalMatching/eligibility.js`
- `server/src/services/hospitalMatching/ranking.js`
- `server/src/services/hospitalMatching/hospitalMatchingService.js`
- `server/src/services/hospitalMatching/index.js`
- `server/tests/unit/hospitalMatching/eligibility.test.js`
- `server/tests/unit/hospitalMatching/ranking.test.js`
- `server/tests/integration/hospitalMatching.test.js`

**Must pass afterwards:** `npm test` (the 275 existing tests plus the new CZ-2 tests).
Claude calls it from the accept step, stores the recommendations and builds the hospital routes afterwards.

## Prompt (paste exactly)

```text
You are implementing ONE feature (CZ-2) in an existing MERN repository called JeevanPath
(emergency ambulance coordination, Jaipur demo data). The repository is the local folder
E:\Harshi\JeevanPath (a local Git repository with no remote). Read it first, especially
docs/contracts/shared-contracts.md and docs/architecture.md.
Server code is in server/ and uses Node 20+, ES modules, Express 5, Mongoose 9, Zod 4 and Vitest.
MongoDB is a single local server (NOT a replica set), so do not use transactions. Do not restructure anything.

FEATURE: Hospital suitability and matching engine (backend service only, no routes).

READ (do not modify) these existing files and use their exports exactly:
- server/src/config/emergencyCategories.js: each category has a `hospital` block:
  requiredSpecialtiesAnyOf (hard filter: hospital must have AT LEAST ONE), any other required list it
  contains (also a hard filter), preferredSpecialties and preferredFacilities (ordering only),
  bedType (bed category that must have free beds).
- server/src/config/constants.js: SPECIALTIES, FACILITIES, BED_TYPES, ROUTING_METHOD
- server/src/models/index.js: Hospital (location GeoJSON point with 2dsphere index, acceptingEmergencies,
  specialties, facilities, beds.{emergency,general,icu,nicu}.{total,available}, capacityUpdatedAt)
- server/src/services/routing/routingService.js and geo.js: road travel times via OSRM with the existing
  labelled straight-line fallback. Reuse them exactly as server/src/services/ambulanceMatching/ does
  (CZ-1, read it as the style example). Do not call OSRM directly.
- server/src/utils/ApiError.js
- server/tests/helpers/*: connectTestDb/clearTestDb/closeTestDb, makeHospital, and how CZ-1's tests
  stub routing so tests never use the network.

CREATE ONLY these files (no other file may be created or edited, including package.json and models):
- server/src/services/hospitalMatching/eligibility.js
- server/src/services/hospitalMatching/ranking.js
- server/src/services/hospitalMatching/hospitalMatchingService.js
- server/src/services/hospitalMatching/index.js
- server/tests/unit/hospitalMatching/eligibility.test.js
- server/tests/unit/hospitalMatching/ranking.test.js
- server/tests/integration/hospitalMatching.test.js
If you believe any other file must change, do NOT change it: list it in your final report.
Do not add dependencies. Do not write to the database (read only). Do not emit Socket.IO events.

1. eligibility.js (pure, no DB): checkHospitalEligibility(hospital, { category, patientCount,
   excludeHospitalIds }) -> { eligible: boolean, reasons: string[] (why NOT eligible, readable) }.
   Hard filters, ALL must pass:
   - acceptingEmergencies is true
   - not in excludeHospitalIds (hospitals that already rejected this emergency)
   - has at least one of category.hospital.requiredSpecialtiesAnyOf (and every other hard list in the
     category's hospital block)
   - beds[category.hospital.bedType].available >= patientCount
   Unknown category -> ApiError 400 'INVALID_CATEGORY'.

2. ranking.js (pure, no DB): rankHospitals(candidates) where each candidate has { hospital, etaSeconds,
   distanceMeters, routingMethod }. Compatibility tier = number of the category's preferredSpecialties
   plus preferredFacilities the hospital has (more is better). Sort by: tier (desc), then etaSeconds (asc),
   then distanceMeters (asc), then name (asc) for a stable order. NO weighted score formula.
   Each result gets rank (1..n) and `reasons`: short readable strings of what matched, e.g.
   "Has CARDIOLOGY", "Has CATH_LAB", "3 ICU beds free", "About 9 min by road" (say "estimated" when the
   routing method is the straight-line fallback).

3. hospitalMatchingService.js: findAndRankHospitals({ origin: { lat, lng }, category, patientCount = 1,
   excludeHospitalIds = [], limit = 3, candidatePool = 10 }) -> Promise<{ hospitals, meta }>
   - origin is where the ambulance is now (or the pickup point).
   - Load the nearest `candidatePool` hospitals with $geoNear (accepting emergencies only), apply
     eligibility, get road ETAs for the eligible ones in ONE routing call, rank, return the first `limit`.
   - NEVER pad the list: if only 1 or 2 are eligible, return 1 or 2. If none: hospitals = [] and
     meta.emptyReason = 'NO_HOSPITAL_ACCEPTING' | 'NO_SPECIALTY_MATCH' | 'NO_BEDS_AVAILABLE' |
     'ALL_EXCLUDED' (the most specific reason based on what filtered the candidates out).
   - Each hospital in the result: { hospitalId, name, address, phone, location: { lat, lng }, rank,
     etaSeconds, etaMinutes (rounded up), distanceMeters, routingMethod, bedType, bedsAvailable,
     matchedSpecialties, matchedFacilities, reasons }. No other hospital fields.
   - meta: { evaluated, eligible, routingMethod (OSRM | STRAIGHT_LINE_ESTIMATE | MIXED), generatedAt }.
   - Validate input: bad lat/lng, patientCount not a whole number 1..10, limit not 1..10 -> ApiError 400
     'INVALID_MATCHING_INPUT'.
   index.js re-exports the public functions.

TESTS (Vitest; DB tests use beforeAll(connectTestDb), afterEach(clearTestDb), afterAll(closeTestDb);
routing must be stubbed, never the real network):
- unit eligibility: each hard filter alone makes a hospital ineligible with a readable reason;
  "any of" specialty works (BREATHING accepts PULMONOLOGY or GENERAL_EMERGENCY); beds exactly equal to
  patientCount pass, one less fails; NEWBORN needs nicu beds; excluded id fails; unknown category -> 400.
- unit ranking: higher tier beats faster ETA; same tier -> faster ETA first; same ETA -> shorter distance;
  full tie -> name order; ranks are 1..n; reasons mention "estimated" for the straight-line method.
- integration: seed 5+ hospitals around Jaipur; CARDIAC returns only cardiology hospitals with free ICU
  beds, best first, at most 3; only 2 eligible -> exactly 2 (not padded); none eligible -> [] with the
  right emptyReason for each case; excludeHospitalIds removes a hospital; routing failure falls back to
  the straight-line estimate and says so; the result contains no fields outside the list above.

ACCEPTANCE: `npm test` (run from E:\Harshi\JeevanPath) passes with no existing tests broken;
no files outside the list are changed; no new dependencies.

FINAL REPORT: list files created, key design decisions (especially the ordering rules and how
emptyReason is chosen), assumptions, any changes you think other files need, and the test command
output summary.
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
