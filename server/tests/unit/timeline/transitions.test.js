import { describe, expect, it } from 'vitest';
import { ACTOR_TYPES } from '../../../src/config/constants.js';
import { EMERGENCY_STATUS_VALUES, TERMINAL_STATUSES } from '../../../src/config/emergencyStatus.js';
import {
  ALLOWED_TRANSITIONS,
  assertTransition,
  canTransition,
  getAllowedNextStatuses,
} from '../../../src/services/timeline/transitions.js';
import { ApiError } from '../../../src/utils/ApiError.js';

// Literal copy of the CZ-4 specification, so a change to the table must also change this test.
const EXPECTED = {
  SEARCHING: { AMBULANCE_REQUESTED: ['PATIENT', 'SYSTEM'], NO_AMBULANCE_AVAILABLE: ['SYSTEM'], CANCELLED: ['PATIENT'] },
  AMBULANCE_REQUESTED: { ACCEPTED: ['DRIVER'], SEARCHING: ['DRIVER', 'SYSTEM'], CANCELLED: ['PATIENT'] },
  NO_AMBULANCE_AVAILABLE: { SEARCHING: ['PATIENT'], CANCELLED: ['PATIENT'] },
  ACCEPTED: { EN_ROUTE_TO_PICKUP: ['DRIVER'], CANCELLED: ['PATIENT'] },
  EN_ROUTE_TO_PICKUP: { AT_PICKUP: ['DRIVER'], CANCELLED: ['PATIENT'] },
  AT_PICKUP: { PATIENT_ONBOARD: ['DRIVER'], CANCELLED: ['PATIENT'] },
  PATIENT_ONBOARD: { EN_ROUTE_TO_HOSPITAL: ['DRIVER'] },
  EN_ROUTE_TO_HOSPITAL: { AT_HOSPITAL: ['DRIVER'] },
  AT_HOSPITAL: { COMPLETED: ['HOSPITAL_STAFF'] },
  COMPLETED: {},
  CANCELLED: {},
};

const ACTORS = Object.values(ACTOR_TYPES);
const allowedCases = Object.entries(EXPECTED).flatMap(([from, targets]) =>
  Object.entries(targets).flatMap(([to, actors]) => actors.map((actor) => [from, to, actor])),
);

function caught(fn) {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return undefined;
}

describe('ALLOWED_TRANSITIONS', () => {
  it('matches the specification exactly', () => {
    expect(ALLOWED_TRANSITIONS).toEqual(EXPECTED);
  });

  it('has every EMERGENCY_STATUS value as a key', () => {
    expect(Object.keys(ALLOWED_TRANSITIONS).sort()).toEqual([...EMERGENCY_STATUS_VALUES].sort());
  });

  it('is frozen all the way down', () => {
    expect(Object.isFrozen(ALLOWED_TRANSITIONS)).toBe(true);
    expect(Object.isFrozen(ALLOWED_TRANSITIONS.SEARCHING)).toBe(true);
    expect(Object.isFrozen(ALLOWED_TRANSITIONS.SEARCHING.AMBULANCE_REQUESTED)).toBe(true);
  });
});

describe('canTransition / assertTransition', () => {
  it.each(allowedCases)('allows %s -> %s by %s', (from, to, actor) => {
    expect(canTransition(from, to, actor)).toBe(true);
    expect(() => assertTransition(from, to, actor)).not.toThrow();
  });

  it('rejects every pair/actor combination not in the table', () => {
    const allowed = new Set(allowedCases.map((c) => c.join('|')));
    for (const from of EMERGENCY_STATUS_VALUES) {
      for (const to of EMERGENCY_STATUS_VALUES) {
        for (const actor of ACTORS) {
          if (!allowed.has(`${from}|${to}|${actor}`)) expect(canTransition(from, to, actor)).toBe(false);
        }
      }
    }
  });

  it.each([
    ['SEARCHING', 'ACCEPTED', 'DRIVER'],
    ['COMPLETED', 'SEARCHING', 'PATIENT'],
    ['PATIENT_ONBOARD', 'CANCELLED', 'PATIENT'],
    ['SEARCHING', 'SEARCHING', 'SYSTEM'],
    ['UNKNOWN', 'SEARCHING', 'SYSTEM'],
    ['SEARCHING', 'toString', 'SYSTEM'],
  ])('throws 409 INVALID_TRANSITION for %s -> %s', (from, to, actor) => {
    expect(canTransition(from, to, actor)).toBe(false);
    const err = caught(() => assertTransition(from, to, actor));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ statusCode: 409, code: 'INVALID_TRANSITION' });
  });

  it.each([
    ['AMBULANCE_REQUESTED', 'ACCEPTED', 'PATIENT'],
    ['SEARCHING', 'NO_AMBULANCE_AVAILABLE', 'PATIENT'],
    ['AT_HOSPITAL', 'COMPLETED', 'DRIVER'],
    ['ACCEPTED', 'CANCELLED', 'DRIVER'],
    ['EN_ROUTE_TO_PICKUP', 'AT_PICKUP', 'SYSTEM'],
  ])('throws 403 ACTOR_NOT_ALLOWED for %s -> %s by %s', (from, to, actor) => {
    const err = caught(() => assertTransition(from, to, actor));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ statusCode: 403, code: 'ACTOR_NOT_ALLOWED' });
    expect(err.details.allowedActors).toEqual(EXPECTED[from][to]);
  });
});

describe('getAllowedNextStatuses', () => {
  it('lists every next status without an actor', () => {
    expect(getAllowedNextStatuses('SEARCHING').sort()).toEqual(['AMBULANCE_REQUESTED', 'CANCELLED', 'NO_AMBULANCE_AVAILABLE']);
  });

  it('filters by actor', () => {
    expect(getAllowedNextStatuses('SEARCHING', 'SYSTEM').sort()).toEqual(['AMBULANCE_REQUESTED', 'NO_AMBULANCE_AVAILABLE']);
    expect(getAllowedNextStatuses('AMBULANCE_REQUESTED', 'DRIVER').sort()).toEqual(['ACCEPTED', 'SEARCHING']);
    expect(getAllowedNextStatuses('PATIENT_ONBOARD', 'PATIENT')).toEqual([]);
  });

  it('gives terminal statuses no next status', () => {
    for (const status of TERMINAL_STATUSES) {
      expect(getAllowedNextStatuses(status)).toEqual([]);
      for (const actor of ACTORS) expect(getAllowedNextStatuses(status, actor)).toEqual([]);
    }
  });

  it('returns [] for an unknown status', () => {
    expect(getAllowedNextStatuses('NOPE')).toEqual([]);
  });
});
