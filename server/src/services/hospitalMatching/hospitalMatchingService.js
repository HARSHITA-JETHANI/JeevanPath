// Hospital suitability and matching (CZ-2). Read-only.
// Per call: ONE $geoNear aggregation (nearest accepting hospitals), ONE routing call for the eligible ones,
// deterministic ranking (ranking.js), at most `limit` results - never padded.

import mongoose from 'mongoose';
import { LIMITS } from '../../config/constants.js';
import { Hospital } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint, toGeoPoint } from '../../utils/geoPoint.js';
import { getTravelMetrics } from '../routing/routingService.js';
import { bedsAvailable, checkHospitalEligibility, HOSPITAL_INELIGIBILITY, requireCategory } from './eligibility.js';
import { rankHospitals } from './ranking.js';

export const HOSPITAL_EMPTY_REASONS = Object.freeze({
  NO_HOSPITAL_ACCEPTING: 'NO_HOSPITAL_ACCEPTING',
  NO_SPECIALTY_MATCH: 'NO_SPECIALTY_MATCH',
  NO_BEDS_AVAILABLE: 'NO_BEDS_AVAILABLE',
  ALL_EXCLUDED: 'ALL_EXCLUDED',
});

const LIMIT_MAX = 10;
const POOL_MAX = 50;
const OBJECT_ID_HEX = /^[0-9a-fA-F]{24}$/;

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isIntegerIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const isObjectIdLike = (value) =>
  value instanceof mongoose.Types.ObjectId || (typeof value === 'string' && OBJECT_ID_HEX.test(value));

function validateInput({ origin, patientCount, excludeHospitalIds, limit, candidatePool }) {
  const details = [];
  if (!origin || typeof origin !== 'object') {
    details.push({ field: 'origin', message: 'origin must be an object { lat, lng }' });
  } else {
    if (!isFiniteNumber(origin.lat) || origin.lat < -90 || origin.lat > 90) {
      details.push({ field: 'origin.lat', message: 'origin.lat must be a finite number between -90 and 90' });
    }
    if (!isFiniteNumber(origin.lng) || origin.lng < -180 || origin.lng > 180) {
      details.push({ field: 'origin.lng', message: 'origin.lng must be a finite number between -180 and 180' });
    }
  }
  if (!isIntegerIn(patientCount, LIMITS.PATIENT_COUNT_MIN, LIMITS.PATIENT_COUNT_MAX)) {
    details.push({
      field: 'patientCount',
      message: `patientCount must be a whole number between ${LIMITS.PATIENT_COUNT_MIN} and ${LIMITS.PATIENT_COUNT_MAX}`,
    });
  }
  if (!isIntegerIn(limit, 1, LIMIT_MAX)) details.push({ field: 'limit', message: `limit must be a whole number between 1 and ${LIMIT_MAX}` });
  if (!isIntegerIn(candidatePool, 1, POOL_MAX)) {
    details.push({ field: 'candidatePool', message: `candidatePool must be a whole number between 1 and ${POOL_MAX}` });
  }
  if (!Array.isArray(excludeHospitalIds)) {
    details.push({ field: 'excludeHospitalIds', message: 'excludeHospitalIds must be an array of ObjectIds' });
  } else {
    excludeHospitalIds.forEach((id, index) => {
      if (!isObjectIdLike(id)) details.push({ field: `excludeHospitalIds[${index}]`, message: 'must be a valid ObjectId' });
    });
  }
  if (details.length) throw new ApiError(400, 'INVALID_MATCHING_INPUT', 'Invalid hospital matching input', details);
}

const CAPABILITY_CODES = [HOSPITAL_INELIGIBILITY.NOT_ACCEPTING, HOSPITAL_INELIGIBILITY.MISSING_SPECIALTY, HOSPITAL_INELIGIBILITY.MISSING_FACILITY];

/**
 * Most specific reason nothing is eligible. Stages: capability (specialty + facilities) -> beds -> exclusion;
 * the reason is the deepest stage any loaded hospital reached.
 */
function chooseEmptyReason(evaluations) {
  if (!evaluations.length) return HOSPITAL_EMPTY_REASONS.NO_HOSPITAL_ACCEPTING;
  const capable = evaluations.filter(({ codes }) => !codes.some((c) => CAPABILITY_CODES.includes(c)));
  const withBeds = capable.filter(({ codes }) => !codes.includes(HOSPITAL_INELIGIBILITY.NO_BEDS));
  if (withBeds.length) return HOSPITAL_EMPTY_REASONS.ALL_EXCLUDED;
  if (capable.length) return HOSPITAL_EMPTY_REASONS.NO_BEDS_AVAILABLE;
  return HOSPITAL_EMPTY_REASONS.NO_SPECIALTY_MATCH;
}

/**
 * findAndRankHospitals({ origin, category, patientCount = 1, excludeHospitalIds = [], limit = 3, candidatePool = 10 })
 *   -> { hospitals, meta: { evaluated, eligible, routingMethod, generatedAt, emptyReason? } }
 */
export async function findAndRankHospitals({
  origin,
  category,
  patientCount = 1,
  excludeHospitalIds = [],
  limit = 3,
  candidatePool = 10,
} = {}) {
  validateInput({ origin, patientCount, excludeHospitalIds, limit, candidatePool });
  const { hospital: rules } = requireCategory(category);
  const point = { lat: origin.lat, lng: origin.lng };

  // Hospitals that already declined are loaded too (so ALL_EXCLUDED can be reported) without shrinking the pool.
  const pool = await Hospital.aggregate([
    {
      $geoNear: {
        near: toGeoPoint(point),
        key: 'location',
        spherical: true,
        distanceField: 'straightLineDistanceMeters',
        query: { acceptingEmergencies: true },
      },
    },
    { $limit: candidatePool + excludeHospitalIds.length },
    { $project: { name: 1, address: 1, phone: 1, location: 1, acceptingEmergencies: 1, specialties: 1, facilities: 1, beds: 1 } },
  ]);

  const evaluations = pool.map((hospital) => ({
    hospital,
    ...checkHospitalEligibility(hospital, { category, patientCount, excludeHospitalIds }),
  }));
  const eligible = evaluations.filter((e) => e.eligible).map((e) => e.hospital);

  const meta = { evaluated: pool.length, eligible: eligible.length, routingMethod: null, generatedAt: new Date() };
  if (!eligible.length) {
    meta.emptyReason = chooseEmptyReason(evaluations);
    return { hospitals: [], meta };
  }

  const locations = eligible.map((h) => fromGeoPoint(h.location));
  const travel = await getTravelMetrics({ origins: [point], destinations: locations });
  meta.routingMethod = travel.method;

  const candidates = eligible.map((hospital, j) => {
    const cell = travel.matrix[0][j];
    return {
      hospital,
      etaSeconds: Math.round(cell.durationSeconds),
      distanceMeters: Math.round(cell.distanceMeters),
      routingMethod: cell.method,
    };
  });

  const hospitals = rankHospitals(candidates, { category })
    .slice(0, limit)
    .map((ranked) => ({
      hospitalId: String(ranked.hospital._id),
      name: ranked.hospital.name,
      address: ranked.hospital.address,
      phone: ranked.hospital.phone,
      location: fromGeoPoint(ranked.hospital.location),
      rank: ranked.rank,
      etaSeconds: ranked.etaSeconds,
      etaMinutes: Math.ceil(ranked.etaSeconds / 60),
      distanceMeters: ranked.distanceMeters,
      routingMethod: ranked.routingMethod,
      bedType: rules.bedType,
      bedsAvailable: bedsAvailable(ranked.hospital, rules.bedType),
      matchedSpecialties: ranked.matchedSpecialties,
      matchedFacilities: ranked.matchedFacilities,
      reasons: ranked.reasons,
    }));

  return { hospitals, meta };
}

export default findAndRankHospitals;
