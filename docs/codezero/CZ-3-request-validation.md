# CZ-3: Emergency request validation and error handling (smaller feature)

**Objective:** reusable `validate()` middleware and Zod schemas for patient emergency requests, returning the
standard `VALIDATION_ERROR` / `OUT_OF_SERVICE_AREA` responses so invalid data can never reach the database.

**Stage:** 3. The exact prompt will be added here after CZ-1 is integrated and verified.

## Planned files (CodeZero-owned)

- `server/src/middleware/validate.js`
- `server/src/validators/emergency.schemas.js`
- `server/tests/unit/validation/*`
- `server/tests/integration/emergencyValidation.api.test.js`

## Record (fill in from what actually happened)

| Item | Notes |
|---|---|
| Date performed | |
| Exact prompt used | |
| CodeZero mode / agent used | |
| Files changed | |
| What CodeZero implemented | |
| What I inspected myself | |
| What I modified myself | |
| Tests run and result | |
| Claude review findings and resolution | |
| Final result | |
| Evidence | |
