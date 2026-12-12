// Patient-side emergency lifecycle (Claude-owned): create a request, show it to the patient, list ambulance options.
// Ambulance discovery/ranking is delegated to CZ-1 (findAndRankAmbulances). Requests are validated on the routes
// by CZ-3's validate(); the Mongoose schema stays as a second line of defence.

import { env } from '../../config/env.js';
import { ACTOR_TYPES, DISPATCH_OUTCOME, HOSPITAL_ASSIGNMENT_STATUS, VEHICLE_LEVEL_LABELS } from '../../config/constants.js';
import { getCategoryRequirements } from '../../config/emergencyCategories.js';
import { EMERGENCY_STATUS, EMERGENCY_STATUS_LABELS } from '../../config/emergencyStatus.js';
import { Ambulance, Emergency, Hospital, User } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint, toGeoPoint } from '../../utils/geoPoint.js';
import { generatePublicId } from '../../utils/publicId.js';
import { findAndRankAmbulances } from '../ambulanceMatching/index.js';
import { recordEmergencyCreated } from '../timeline/index.js';
import { ACTIVE_MISSION_STATUSES, ambulancesTriedThisRound } from './dispatchService.js';
import { etaTargetFor, publicEta } from './locationService.js';
import { generateTrackingToken, hashTrackingToken } from './trackingToken.js';

const PUBLIC_ID_ATTEMPTS = 5;
export const AMBULANCE_OPTIONS_LIMIT = 5;

// Statuses in which the patient may look at (and later choose from) the ambulance list.
const OPTION_STATUSES = new Set([EMERGENCY_STATUS.SEARCHING, EMERGENCY_STATUS.NO_AMBULANCE_AVAILABLE]);

const PATIENT_VISIBLE_ASSIGNMENTS = new Set([
  HOSPITAL_ASSIGNMENT_STATUS.AWAITING_ACK,
  HOSPITAL_ASSIGNMENT_STATUS.ACKNOWLEDGED,
  HOSPITAL_ASSIGNMENT_STATUS.COMPLETED,
]);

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

function ambulanceSummary(ambulance) {
  if (!ambulance) return null;
  return {
    registrationNumber: ambulance.registrationNumber,
    vehicleLevel: ambulance.vehicleLevel,
    vehicleLevelLabel: VEHICLE_LEVEL_LABELS[ambulance.vehicleLevel] ?? ambulance.vehicleLevel,
    operatorName: ambulance.operatorName,
    location: fromGeoPoint(ambulance.location),
    locationSource: ambulance.locationSource,
  };
}

/**
 * Full patient view with live dispatch details:
 *   request  - the driver currently being asked (with the stored deadline) while AMBULANCE_REQUESTED
 *   assigned - the accepted ambulance and its driver's contact during an active mission
 *   attemptsThisRound, serverNow (countdowns use server time, not the phone's clock)
 */
export async function getPatientView(emergencyId) {
  const emergency = await Emergency.findById(emergencyId).lean();
  if (!emergency) throw new ApiError(404, 'NOT_FOUND', 'Emergency not found');
  const view = toPatientView(emergency);

  view.attemptsThisRound = emergency.dispatchAttempts.filter((a) => a.round === emergency.dispatchRound).length;
  view.request = null;
  view.assigned = null;
  view.serverNow = new Date().toISOString();
  // Live ETA for the current leg (to the pickup point, then to the hospital), from the driver's location updates.
  view.eta = publicEta(emergency.eta, etaTargetFor(emergency.status));

  if (emergency.status === EMERGENCY_STATUS.AMBULANCE_REQUESTED && emergency.currentRequest) {
    const request = emergency.currentRequest;
    const ambulance = await Ambulance.findById(request.ambulance).lean();
    view.request = {
      ambulance: ambulanceSummary(ambulance),
      rank: request.rank,
      etaMinutes: request.etaSeconds == null ? null : Math.ceil(request.etaSeconds / 60),
      requestedAt: request.requestedAt,
      expiresAt: request.expiresAt,
    };
  }

  if (emergency.ambulance && ACTIVE_MISSION_STATUSES.includes(emergency.status)) {
    const [ambulance, driver] = await Promise.all([
      Ambulance.findById(emergency.ambulance).lean(),
      User.findById(emergency.driver).select('name phone').lean(),
    ]);
    const accepted = emergency.dispatchAttempts.find((a) => a.outcome === DISPATCH_OUTCOME.ACCEPTED);
    view.assigned = {
      ambulance: ambulanceSummary(ambulance),
      driver: driver ? { name: driver.name, phone: driver.phone } : null,
      etaMinutesAtAcceptance: accepted?.etaSeconds == null ? null : Math.ceil(accepted.etaSeconds / 60),
    };
  }

  // Destination hospital, once one is waiting to answer, has accepted, or received the patient.
  const assignment = emergency.hospitalAssignment;
  view.hospital = null;
  if (assignment && PATIENT_VISIBLE_ASSIGNMENTS.has(assignment.status)) {
    const hospital = await Hospital.findById(assignment.hospital).select('name address phone location').lean();
    if (hospital) {
      view.hospital = {
        name: hospital.name,
        address: hospital.address,
        phone: hospital.phone,
        location: fromGeoPoint(hospital.location),
        status: assignment.status,
      };
    }
  }
  return view;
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
