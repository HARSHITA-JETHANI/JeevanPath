// Patient-side emergency lifecycle (Claude-owned): create a request, show it to the patient, list ambulance options.
// Ambulance discovery/ranking is delegated to CZ-1 (findAndRankAmbulances). Requests are validated on the routes
// by CZ-3's validate(); the Mongoose schema stays as a second line of defence.

import { env } from '../../config/env.js';
import { ACTOR_TYPES, VEHICLE_LEVEL_LABELS } from '../../config/constants.js';
import { getCategoryRequirements } from '../../config/emergencyCategories.js';
import { EMERGENCY_STATUS, EMERGENCY_STATUS_LABELS } from '../../config/emergencyStatus.js';
import { Emergency } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint, toGeoPoint } from '../../utils/geoPoint.js';
import { generatePublicId } from '../../utils/publicId.js';
import { findAndRankAmbulances } from '../ambulanceMatching/index.js';
import { recordEmergencyCreated } from '../timeline/index.js';
import { generateTrackingToken, hashTrackingToken } from './trackingToken.js';

const PUBLIC_ID_ATTEMPTS = 5;
export const AMBULANCE_OPTIONS_LIMIT = 5;

// Statuses in which the patient may look at (and later choose from) the ambulance list.
const OPTION_STATUSES = new Set([EMERGENCY_STATUS.SEARCHING, EMERGENCY_STATUS.NO_AMBULANCE_AVAILABLE]);

// The first timeline entry (CZ-4). The request already exists at this point and the patient needs their tracking
// token, so a failed history write is logged instead of failing the whole request.
async function recordCreated(emergency) {
  try {
    await recordEmergencyCreated({
      emergency,
      actor: { type: ACTOR_TYPES.PATIENT, userId: null, displayName: emergency.patientName },
    });
  } catch (err) {
    if (!env.isTest) console.error('[timeline] failed to record CREATED event', err);
  }
}

const isDuplicatePublicId = (err) => err?.code === 11000 && Object.hasOwn(err.keyPattern ?? {}, 'publicId');

/**
 * Creates an emergency in SEARCHING status.
 * `input` = { patientName, phone, category, patientCount, additionalInfo, pickup: { lat, lng, address, source } }
 * Returns { emergency, trackingToken } - the raw token is returned ONCE and never stored.
 */
export async function createEmergency(input) {
  const trackingToken = generateTrackingToken();
  const { pickup = {} } = input;
  const base = {
    trackingTokenHash: hashTrackingToken(trackingToken),
    patientName: input.patientName,
    phone: input.phone,
    category: input.category,
    patientCount: input.patientCount,
    additionalInfo: input.additionalInfo ?? '',
    pickup: {
      location: toGeoPoint({ lat: pickup.lat, lng: pickup.lng }),
      address: pickup.address ?? '',
      source: pickup.source,
    },
    status: EMERGENCY_STATUS.SEARCHING,
  };

  for (let attempt = 1; ; attempt += 1) {
    try {
      const emergency = await Emergency.create({ ...base, publicId: generatePublicId() });
      await recordCreated(emergency);
      return { emergency, trackingToken };
    } catch (err) {
      // 31^6 ≈ 887 million IDs, so a clash is rare; retry a few times with a fresh ID.
      if (!isDuplicatePublicId(err) || attempt >= PUBLIC_ID_ATTEMPTS) throw err;
    }
  }
}

/** What the patient may see about their own emergency (no internal ids, no token hash, no driver data). */
export function toPatientView(emergency) {
  const category = getCategoryRequirements(emergency.category);
  return {
    publicId: emergency.publicId,
    status: emergency.status,
    statusLabel: EMERGENCY_STATUS_LABELS[emergency.status] ?? emergency.status,
    patientName: emergency.patientName,
    phone: emergency.phone,
    category: emergency.category,
    categoryLabel: category?.label ?? emergency.category,
    patientCount: emergency.patientCount,
    additionalInfo: emergency.additionalInfo,
    pickup: {
      ...fromGeoPoint(emergency.pickup.location),
      address: emergency.pickup.address,
      source: emergency.pickup.source,
    },
    dispatchRound: emergency.dispatchRound,
    createdAt: emergency.createdAt,
    updatedAt: emergency.updatedAt,
  };
}

/** Ambulances already asked in the current round are not offered again (sequential reassignment, Stage 4). */
function ambulancesTriedThisRound(emergency) {
  const tried = emergency.dispatchAttempts
    .filter((attempt) => attempt.round === emergency.dispatchRound)
    .map((attempt) => String(attempt.ambulance));
  if (emergency.currentRequest?.ambulance) tried.push(String(emergency.currentRequest.ambulance));
  return [...new Set(tried)];
}

/**
 * Ranked ambulance options for the patient's pickup point (via CZ-1).
 * -> { options: [...], meta: { routingMethod, emptyReason, searchRadiusKm, generatedAt } }
 */
export async function getAmbulanceOptions(emergency) {
  if (!OPTION_STATUSES.has(emergency.status)) {
    throw new ApiError(
      409,
      'NOT_SEARCHING',
      `Ambulance options are only available while searching (current status: ${emergency.status})`,
    );
  }

  const { candidates, meta } = await findAndRankAmbulances({
    pickup: fromGeoPoint(emergency.pickup.location),
    category: emergency.category,
    patientCount: emergency.patientCount,
    excludeAmbulanceIds: ambulancesTriedThisRound(emergency),
    limit: AMBULANCE_OPTIONS_LIMIT,
  });

  // Pick fields explicitly so nothing else (e.g. driver data) can ever reach the patient.
  const options = candidates.map((c) => ({
    ambulanceId: c.ambulanceId,
    rank: c.rank,
    registrationNumber: c.registrationNumber,
    vehicleLevel: c.vehicleLevel,
    vehicleLevelLabel: VEHICLE_LEVEL_LABELS[c.vehicleLevel] ?? c.vehicleLevel,
    equipment: c.equipment,
    patientCapacity: c.patientCapacity,
    operatorName: c.operatorName,
    location: c.location,
    etaSeconds: c.etaSeconds,
    etaMinutes: c.etaMinutes,
    roadDistanceMeters: c.roadDistanceMeters,
    straightLineDistanceMeters: c.straightLineDistanceMeters,
    routingMethod: c.routingMethod,
  }));

  return {
    options,
    meta: {
      routingMethod: meta.routingMethod,
      emptyReason: meta.emptyReason ?? null,
      searchRadiusKm: meta.searchRadiusKm,
      generatedAt: new Date().toISOString(),
    },
  };
}
