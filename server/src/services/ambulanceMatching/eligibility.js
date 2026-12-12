// Pure eligibility check for one ambulance (no database access).
// Accepts Mongoose documents and plain objects. Mirrors the hard filters used by the matching aggregation.

import { env } from '../../config/env.js';
import { AMBULANCE_STATUS, VEHICLE_LEVELS } from '../../config/constants.js';

export const INELIGIBILITY_REASONS = Object.freeze({
  NOT_AVAILABLE: 'NOT_AVAILABLE',
  LEVEL_TOO_LOW: 'LEVEL_TOO_LOW',
  MISSING_EQUIPMENT: 'MISSING_EQUIPMENT',
  INSUFFICIENT_CAPACITY: 'INSUFFICIENT_CAPACITY',
  STALE_LOCATION: 'STALE_LOCATION',
  NO_LOCATION: 'NO_LOCATION',
});

const R = INELIGIBILITY_REASONS;

function hasValidPoint(location) {
  const coords = location?.coordinates;
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lng, lat] = coords;
  return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/**
 * isAmbulanceEligible(ambulance, { minLevel, requiredEquipment, patientCount, now, staleMinutes })
 * -> { eligible, reasons } where reasons are INELIGIBILITY_REASONS codes (all that apply).
 */
export function isAmbulanceEligible(
  ambulance,
  { minLevel = VEHICLE_LEVELS[0], requiredEquipment = [], patientCount = 1, now = new Date(), staleMinutes = env.AMBULANCE_STALE_MINUTES } = {},
) {
  const a = typeof ambulance?.toObject === 'function' ? ambulance.toObject() : (ambulance ?? {});
  const reasons = [];

  if (a.status !== AMBULANCE_STATUS.AVAILABLE) reasons.push(R.NOT_AVAILABLE);

  const levelIndex = VEHICLE_LEVELS.indexOf(a.vehicleLevel);
  const minIndex = VEHICLE_LEVELS.indexOf(minLevel);
  if (levelIndex === -1 || levelIndex < Math.max(minIndex, 0)) reasons.push(R.LEVEL_TOO_LOW);

  const onBoard = new Set(Array.isArray(a.equipment) ? a.equipment : []);
  if ((requiredEquipment ?? []).some((item) => !onBoard.has(item))) reasons.push(R.MISSING_EQUIPMENT);

  if (!(Number(a.patientCapacity) >= patientCount)) reasons.push(R.INSUFFICIENT_CAPACITY);

  if (!hasValidPoint(a.location)) {
    reasons.push(R.NO_LOCATION);
  } else {
    const updatedAt = a.lastLocationAt ? new Date(a.lastLocationAt).getTime() : Number.NaN;
    const threshold = new Date(now).getTime() - staleMinutes * 60_000;
    if (!Number.isFinite(updatedAt) || updatedAt < threshold) reasons.push(R.STALE_LOCATION);
  }

  return { eligible: reasons.length === 0, reasons };
}

export default isAmbulanceEligible;
