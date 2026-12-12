// The emergency status machine (CZ-4). This is the ONLY place the allowed transitions live.
// Pure: no database access. See docs/architecture.md section 2.
//
// ALLOWED_TRANSITIONS[from][to] = actor types (ACTOR_TYPES) allowed to make that change.

import { ACTOR_TYPES } from '../../config/constants.js';
import { EMERGENCY_STATUS as S } from '../../config/emergencyStatus.js';
import { ApiError } from '../../utils/ApiError.js';

const { PATIENT, DRIVER, HOSPITAL_STAFF, SYSTEM } = ACTOR_TYPES;

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export const ALLOWED_TRANSITIONS = deepFreeze({
  [S.SEARCHING]: {
    [S.AMBULANCE_REQUESTED]: [PATIENT, SYSTEM],
    [S.NO_AMBULANCE_AVAILABLE]: [SYSTEM],
    [S.CANCELLED]: [PATIENT],
  },
  [S.AMBULANCE_REQUESTED]: {
    [S.ACCEPTED]: [DRIVER],
    [S.SEARCHING]: [DRIVER, SYSTEM],
    [S.CANCELLED]: [PATIENT],
  },
  [S.NO_AMBULANCE_AVAILABLE]: {
    [S.SEARCHING]: [PATIENT],
    [S.CANCELLED]: [PATIENT],
  },
  [S.ACCEPTED]: {
    [S.EN_ROUTE_TO_PICKUP]: [DRIVER],
    [S.CANCELLED]: [PATIENT],
  },
  [S.EN_ROUTE_TO_PICKUP]: {
    [S.AT_PICKUP]: [DRIVER],
    [S.CANCELLED]: [PATIENT],
  },
  [S.AT_PICKUP]: {
    [S.PATIENT_ONBOARD]: [DRIVER],
    [S.CANCELLED]: [PATIENT],
  },
  [S.PATIENT_ONBOARD]: {
    [S.EN_ROUTE_TO_HOSPITAL]: [DRIVER], // also requires hospitalAssignment.status ACKNOWLEDGED (timelineService)
  },
  [S.EN_ROUTE_TO_HOSPITAL]: {
    [S.AT_HOSPITAL]: [DRIVER],
  },
  [S.AT_HOSPITAL]: {
    [S.COMPLETED]: [HOSPITAL_STAFF],
  },
  [S.COMPLETED]: {},
  [S.CANCELLED]: {},
});

function actorsFor(from, to) {
  const targets = Object.hasOwn(ALLOWED_TRANSITIONS, from) ? ALLOWED_TRANSITIONS[from] : null;
  return targets && Object.hasOwn(targets, to) ? targets[to] : null;
}

/** True when `actorType` may move an emergency from `from` to `to`. */
export function canTransition(from, to, actorType) {
  const actors = actorsFor(from, to);
  return Boolean(actors && actors.includes(actorType));
}

/** Next statuses reachable from `from`; only those `actorType` may use when it is given. */
export function getAllowedNextStatuses(from, actorType) {
  if (!Object.hasOwn(ALLOWED_TRANSITIONS, from)) return [];
  return Object.entries(ALLOWED_TRANSITIONS[from])
    .filter(([, actors]) => actorType === undefined || actors.includes(actorType))
    .map(([to]) => to);
}

/**
 * Throws ApiError(409, 'INVALID_TRANSITION') if the pair is not in the table,
 * ApiError(403, 'ACTOR_NOT_ALLOWED') if it is, but not for this actor.
 */
export function assertTransition(from, to, actorType) {
  const actors = actorsFor(from, to);
  if (!actors) {
    throw new ApiError(409, 'INVALID_TRANSITION', `An emergency cannot move from ${from} to ${to}`, { from, to });
  }
  if (!actors.includes(actorType)) {
    throw new ApiError(403, 'ACTOR_NOT_ALLOWED', `${actorType} cannot move an emergency from ${from} to ${to}`, {
      from,
      to,
      actorType,
      allowedActors: [...actors],
    });
  }
}
