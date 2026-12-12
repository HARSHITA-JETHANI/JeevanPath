// Geospatial ambulance discovery and ranking.
// Per call: exactly ONE $geoNear aggregation, at most ONE routing call, and - only when nothing is found -
// ONE extra diagnostic aggregation to explain why. Safe to call repeatedly with a growing excludeAmbulanceIds list.
// Never returns driver data. Never emits events. Throws ApiError for invalid input.

import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { AMBULANCE_STATUS, VEHICLE_LEVELS } from '../../config/constants.js';
import { getCategoryRequirements } from '../../config/emergencyCategories.js';
import { Ambulance } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint, toGeoPoint } from '../../utils/geoPoint.js';
import { getTravelMetrics } from '../routing/routingService.js';
import { rankAmbulanceCandidates } from './ranking.js';

export const EMPTY_REASONS = Object.freeze({
  NONE_IN_RADIUS: 'NONE_IN_RADIUS',
  NONE_MATCH_CAPABILITY: 'NONE_MATCH_CAPABILITY',
  NONE_MATCH_CAPACITY: 'NONE_MATCH_CAPACITY',
});

const LIMIT_MIN = 1;
const LIMIT_MAX = 20;
const OBJECT_ID_HEX = /^[0-9a-fA-F]{24}$/;

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);

function isValidObjectIdValue(value) {
  if (value instanceof mongoose.Types.ObjectId) return true;
  return typeof value === 'string' && OBJECT_ID_HEX.test(value);
}

function validateInput({ pickup, patientCount, excludeAmbulanceIds, limit }) {
  const details = [];

  if (!pickup || typeof pickup !== 'object') {
    details.push({ field: 'pickup', message: 'pickup must be an object { lat, lng }' });
  } else {
    if (!isFiniteNumber(pickup.lat) || pickup.lat < -90 || pickup.lat > 90) {
      details.push({ field: 'pickup.lat', message: 'pickup.lat must be a finite number between -90 and 90' });
    }
    if (!isFiniteNumber(pickup.lng) || pickup.lng < -180 || pickup.lng > 180) {
      details.push({ field: 'pickup.lng', message: 'pickup.lng must be a finite number between -180 and 180' });
    }
  }

  if (!Number.isInteger(patientCount) || patientCount < 1) {
    details.push({ field: 'patientCount', message: 'patientCount must be an integer of at least 1' });
  }

  if (!Number.isInteger(limit) || limit < LIMIT_MIN || limit > LIMIT_MAX) {
    details.push({ field: 'limit', message: `limit must be an integer between ${LIMIT_MIN} and ${LIMIT_MAX}` });
  }

  if (!Array.isArray(excludeAmbulanceIds)) {
    details.push({ field: 'excludeAmbulanceIds', message: 'excludeAmbulanceIds must be an array of ObjectIds' });
  } else {
    excludeAmbulanceIds.forEach((id, index) => {
      if (!isValidObjectIdValue(id)) {
        details.push({ field: `excludeAmbulanceIds[${index}]`, message: 'must be a valid ObjectId' });
      }
    });
  }

  if (details.length) {
    throw new ApiError(400, 'INVALID_MATCHING_INPUT', 'Invalid ambulance matching input', details);
  }
}

/** Vehicle levels at or above minLevel, e.g. 'ALS' -> ['ALS', 'MICU']. */
function levelsAtOrAbove(minLevel) {
  const index = VEHICLE_LEVELS.indexOf(minLevel);
  return VEHICLE_LEVELS.slice(Math.max(index, 0));
}

function geoNearStage({ pickup, radiusMeters, query }) {
  return {
    $geoNear: {
      near: toGeoPoint(pickup),
      key: 'location',
      spherical: true,
      maxDistance: radiusMeters,
      distanceField: 'straightLineDistanceMeters',
      query,
    },
  };
}

/** One cheap aggregation explaining why nothing matched. */
async function diagnoseEmpty({ pickup, radiusMeters, baseQuery, allowedLevels, requiredEquipment, patientCount }) {
  const capable = {
    $and: [
      { $in: ['$vehicleLevel', allowedLevels] },
      { $setIsSubset: [requiredEquipment, { $ifNull: ['$equipment', []] }] },
    ],
  };
  const [counts] = await Ambulance.aggregate([
    geoNearStage({ pickup, radiusMeters, query: baseQuery }),
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        capable: { $sum: { $cond: [capable, 1, 0] } },
        capableWithCapacity: {
          $sum: { $cond: [{ $and: [capable, { $gte: ['$patientCapacity', patientCount] }] }, 1, 0] },
        },
      },
    },
  ]);

  if (!counts || counts.total === 0) return EMPTY_REASONS.NONE_IN_RADIUS;
  if (counts.capable === 0) return EMPTY_REASONS.NONE_MATCH_CAPABILITY;
  return EMPTY_REASONS.NONE_MATCH_CAPACITY;
}

/**
 * findAndRankAmbulances({ pickup, category, patientCount, excludeAmbulanceIds = [], limit = 5 })
 * -> { candidates, meta }
 */
export async function findAndRankAmbulances({ pickup, category, patientCount, excludeAmbulanceIds = [], limit = 5 } = {}) {
  validateInput({ pickup, patientCount, excludeAmbulanceIds, limit });

  const requirements = getCategoryRequirements(category);
  if (!requirements) {
    throw new ApiError(400, 'INVALID_CATEGORY', `Unknown emergency category: ${String(category)}`, [
      { field: 'category', message: 'category must be a known emergency category key' },
    ]);
  }

  const { minLevel, requiredEquipment } = requirements.ambulance;
  const point = { lat: pickup.lat, lng: pickup.lng };
  const searchRadiusKm = env.AMBULANCE_SEARCH_RADIUS_KM;
  const staleThresholdMinutes = env.AMBULANCE_STALE_MINUTES;
  const radiusMeters = searchRadiusKm * 1000;
  const freshSince = new Date(Date.now() - staleThresholdMinutes * 60_000);
  const allowedLevels = levelsAtOrAbove(minLevel);
  // Aggregation pipelines are not cast by Mongoose, so convert ids explicitly.
  const excludedIds = excludeAmbulanceIds.map((id) => new mongoose.Types.ObjectId(String(id)));

  const baseQuery = {
    status: AMBULANCE_STATUS.AVAILABLE,
    lastLocationAt: { $gte: freshSince },
    ...(excludedIds.length ? { _id: { $nin: excludedIds } } : {}),
  };
  const matchQuery = {
    ...baseQuery,
    vehicleLevel: { $in: allowedLevels },
    ...(requiredEquipment.length ? { equipment: { $all: [...requiredEquipment] } } : {}),
    patientCapacity: { $gte: patientCount },
  };

  const shortlist = await Ambulance.aggregate([
    geoNearStage({ pickup: point, radiusMeters, query: matchQuery }),
    { $limit: env.AMBULANCE_SHORTLIST_SIZE },
    {
      $project: {
        _id: 1,
        registrationNumber: 1,
        vehicleLevel: 1,
        equipment: 1,
        patientCapacity: 1,
        operatorName: 1,
        location: 1,
        straightLineDistanceMeters: 1,
      },
    },
  ]);

  let routingMethod = null;
  let ranked = [];
  if (shortlist.length) {
    const origins = shortlist.map((doc) => fromGeoPoint(doc.location));
    const travel = await getTravelMetrics({ origins, destinations: [point] });
    routingMethod = travel.method;

    const candidates = shortlist.map((doc, i) => {
      const cell = travel.matrix[i][0];
      const etaSeconds = Math.round(cell.durationSeconds);
      return {
        ambulanceId: String(doc._id),
        registrationNumber: doc.registrationNumber,
        vehicleLevel: doc.vehicleLevel,
        equipment: [...(doc.equipment ?? [])],
        patientCapacity: doc.patientCapacity,
        operatorName: doc.operatorName,
        location: origins[i],
        straightLineDistanceMeters: Math.round(doc.straightLineDistanceMeters),
        roadDistanceMeters: Math.round(cell.distanceMeters),
        etaSeconds,
        etaMinutes: Math.ceil(etaSeconds / 60),
        routingMethod: cell.method,
      };
    });
    ranked = rankAmbulanceCandidates(candidates).slice(0, limit);
  }

  const meta = {
    category: requirements.key,
    requirements: { minLevel, requiredEquipment: [...requiredEquipment] },
    searchRadiusKm,
    staleThresholdMinutes,
    shortlistedCount: shortlist.length,
    returnedCount: ranked.length,
    routingMethod,
  };

  if (!ranked.length) {
    meta.emptyReason = await diagnoseEmpty({
      pickup: point,
      radiusMeters,
      baseQuery,
      allowedLevels,
      requiredEquipment: [...requiredEquipment],
      patientCount,
    });
  }

  return { candidates: ranked, meta };
}

export default findAndRankAmbulances;
