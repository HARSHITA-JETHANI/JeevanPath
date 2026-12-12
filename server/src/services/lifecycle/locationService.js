// Live ambulance location (Claude-owned). The driver's phone sends its position (real GPS, or SIMULATED in the
// demo - always labelled). Every 5-10 s on a mission, every 60 s while available (the client decides the pace;
// the server ignores updates that come faster than LOCATION_MIN_INTERVAL_SECONDS).
//
// During a mission the new position is pushed to the patient (and the destination hospital), and a live ETA is
// recalculated at most every ETA_REFRESH_SECONDS (one routing call), so a 5-second GPS stream does not hammer
// the public OSRM server.

import { env } from '../../config/env.js';
import { AMBULANCE_STATUS, ETA_TARGET, HOSPITAL_ASSIGNMENT_STATUS as H } from '../../config/constants.js';
import { EMERGENCY_STATUS as S } from '../../config/emergencyStatus.js';
import { isWithinServiceArea } from '../../config/serviceArea.js';
import { Ambulance, Emergency, Hospital } from '../../models/index.js';
import { notifyEmergency, notifyHospital } from '../../realtime/notify.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint, toGeoPoint } from '../../utils/geoPoint.js';
import { getTravelMetrics } from '../routing/routingService.js';

const LIVE_STATUSES = [S.ACCEPTED, S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP, S.PATIENT_ONBOARD, S.EN_ROUTE_TO_HOSPITAL, S.AT_HOSPITAL];
const TO_PICKUP = [S.ACCEPTED, S.EN_ROUTE_TO_PICKUP];
const TO_HOSPITAL = [S.PATIENT_ONBOARD, S.EN_ROUTE_TO_HOSPITAL];
const HOSPITAL_VISIBLE = [H.AWAITING_ACK, H.ACKNOWLEDGED];

function logError(context, err) {
  if (!env.isTest) console.error(`[location] ${context}:`, err);
}

/** Where the ambulance is heading now: the pickup point, the chosen hospital, or nowhere (waiting / arrived). */
async function currentTarget(mission) {
  if (TO_PICKUP.includes(mission.status)) {
    return { target: ETA_TARGET.PICKUP, point: fromGeoPoint(mission.pickup.location) };
  }
  const assignment = mission.hospitalAssignment;
  if (TO_HOSPITAL.includes(mission.status) && assignment && HOSPITAL_VISIBLE.includes(assignment.status)) {
    const hospital = await Hospital.findById(assignment.hospital).select('location').lean();
    if (hospital) return { target: ETA_TARGET.HOSPITAL, point: fromGeoPoint(hospital.location) };
  }
  return null;
}

/**
 * The ETA as shown to people, or null when it does not belong to the current leg of the trip.
 * `expectedTarget` null = the ambulance is not driving anywhere right now (at pickup / at hospital): no ETA.
 */
export function publicEta(eta, expectedTarget) {
  if (!eta || !expectedTarget || eta.target !== expectedTarget) return null;
  return {
    target: eta.target,
    minutes: Math.ceil(eta.seconds / 60),
    method: eta.method,
    computedAt: eta.computedAt,
  };
}

/** Which ETA target matches this emergency status (null when the ambulance is not driving anywhere). */
export function etaTargetFor(status) {
  if (TO_PICKUP.includes(status)) return ETA_TARGET.PICKUP;
  if (TO_HOSPITAL.includes(status)) return ETA_TARGET.HOSPITAL;
  return null;
}

/** Recalculates the stored ETA if it is missing, for another leg, or older than ETA_REFRESH_SECONDS. */
async function refreshEta(mission, from) {
  const leg = await currentTarget(mission);
  if (!leg) return null;

  const stored = mission.eta;
  const fresh =
    stored &&
    stored.target === leg.target &&
    Date.now() - new Date(stored.computedAt).getTime() < env.ETA_REFRESH_SECONDS * 1000;
  if (fresh) return stored;

  const { matrix } = await getTravelMetrics({ origins: [from], destinations: [leg.point] });
  const cell = matrix[0]?.[0];
  if (!cell) return stored ?? null;
  const eta = { seconds: Math.round(cell.durationSeconds), method: cell.method, target: leg.target, computedAt: new Date() };
  await Emergency.updateOne({ _id: mission._id, status: mission.status }, { $set: { eta } });
  return eta;
}

/**
 * Driver's phone reports a position. Returns { accepted, location, lastLocationAt, eta } or, when it came too
 * soon after the previous one, { accepted: false, reason: 'TOO_SOON' } (not an error: the app just keeps going).
 */
export async function updateDriverLocation(driverUser, { lat, lng, source }) {
  const point = { lat, lng };
  if (!isWithinServiceArea(point)) {
    throw new ApiError(
      422,
      'OUTSIDE_SERVICE_AREA',
      'This location is outside the Jaipur demo area. Use "Simulated driving" for the demo, or check your GPS.',
    );
  }

  const ambulance = await Ambulance.findOne({ driver: driverUser._id }).select('_id status').lean();
  if (!ambulance) throw new ApiError(404, 'NOT_FOUND', 'No ambulance is linked to this account');

  const now = new Date();
  const updated = await Ambulance.findOneAndUpdate(
    // The time check is part of the write, so two quick updates cannot both pass.
    { _id: ambulance._id, lastLocationAt: { $lte: new Date(now.getTime() - env.LOCATION_MIN_INTERVAL_SECONDS * 1000) } },
    { $set: { location: toGeoPoint(point), lastLocationAt: now, locationSource: source } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) return { accepted: false, reason: 'TOO_SOON' };

  const result = { accepted: true, location: point, lastLocationAt: now, locationSource: source, eta: null };
  if (updated.status !== AMBULANCE_STATUS.ON_MISSION) return result;

  const mission = await Emergency.findOne({ ambulance: ambulance._id, status: { $in: LIVE_STATUSES } }).lean();
  if (!mission) return result;

  let eta = null;
  try {
    eta = await refreshEta(mission, point);
  } catch (err) {
    logError('eta refresh failed', err); // the position update itself still counts
  }
  result.eta = publicEta(eta, etaTargetFor(mission.status));

  const payload = { lat, lng, source, at: now.toISOString(), eta: result.eta };
  notifyEmergency(mission.publicId, 'ambulance:location', payload);
  if (HOSPITAL_VISIBLE.includes(mission.hospitalAssignment?.status)) {
    notifyHospital(mission.hospitalAssignment.hospital, 'ambulance:location', { emergencyId: String(mission._id), ...payload });
  }
  return result;
}
