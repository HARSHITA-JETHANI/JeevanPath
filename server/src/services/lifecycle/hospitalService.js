// Hospital step of a mission (Claude-owned): recommendations, the driver's choice, the hospital's answer and beds.
//
// Building blocks from CodeZero: CZ-2 findAndRankHospitals / checkHospitalEligibility (which hospitals fit) and
// CZ-4 transitionEmergency / recordEmergencyEvent (status changes and history).
//
// Flow: driver accepts -> top 3 stored in hospitalRecommendations -> driver chooses one (re-checked live)
// -> hospitalAssignment AWAITING_ACK -> hospital acknowledges (bed reserved atomically) or rejects (driver chooses
// again; that hospital is excluded) -> ... -> AT_HOSPITAL -> hospital marks COMPLETED.
//
// Beds: reserving is ONE conditional $inc (only if enough beds are free), so two ambulances can never take the
// last bed. A reservation is released at most once (guarded by hospitalAssignment.bedReserved).
//
// This file must not import dispatchService.js (dispatchService imports this one).

import { env } from '../../config/env.js';
import { ACTOR_TYPES, AMBULANCE_STATUS, BED_TYPES, HOSPITAL_ASSIGNMENT_STATUS as H } from '../../config/constants.js';
import { getCategoryRequirements } from '../../config/emergencyCategories.js';
import { EMERGENCY_STATUS as S } from '../../config/emergencyStatus.js';
import { Ambulance, Emergency, Hospital } from '../../models/index.js';
import { notifyDriver, notifyEmergency, notifyHospital } from '../../realtime/notify.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint } from '../../utils/geoPoint.js';
import { checkHospitalEligibility, findAndRankHospitals } from '../hospitalMatching/index.js';
import { EVENT_TYPES, recordEmergencyEvent, transitionEmergency } from '../timeline/index.js';

/** The driver may choose (or re-choose) a hospital from acceptance until the patient is on board. */
export const HOSPITAL_SELECTION_STATUSES = Object.freeze([S.ACCEPTED, S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP, S.PATIENT_ONBOARD]);
const MISSION_STATUSES = [...HOSPITAL_SELECTION_STATUSES, S.EN_ROUTE_TO_HOSPITAL, S.AT_HOSPITAL];
/** Assignment states that block choosing another hospital. */
export const ACTIVE_ASSIGNMENT_STATUSES = Object.freeze([H.AWAITING_ACK, H.ACKNOWLEDGED]);

const SYSTEM_ACTOR = { type: ACTOR_TYPES.SYSTEM, userId: null, displayName: 'JeevanPath' };
const driverActor = (user) => ({ type: ACTOR_TYPES.DRIVER, userId: user._id, displayName: user.name });
const staffActor = (user) => ({ type: ACTOR_TYPES.HOSPITAL_STAFF, userId: user._id, displayName: user.name });

function logError(context, err) {
  if (!env.isTest) console.error(`[hospital] ${context}:`, err);
}

/** History is helpful but not critical: a failed event write never undoes the real change. */
async function recordEvent(emergencyId, type, actor, note = '', data = {}) {
  try {
    await recordEmergencyEvent({ emergencyId, type, actor, note, data });
  } catch (err) {
    logError(`failed to record ${type}`, err);
  }
}

function announce(emergency) {
  notifyEmergency(emergency.publicId, 'emergency:status', { status: emergency.status });
}

const bedTypeFor = (category) => getCategoryRequirements(category)?.hospital?.bedType ?? BED_TYPES.EMERGENCY;
const bedPath = (bedType) => `beds.${bedType}.available`;

// ---------------------------------------------------------------------------------------------------------------
// recommendations (CZ-2)

/** Ranks hospitals from the ambulance's current position (pickup point if unknown) and stores the list. */
export async function generateRecommendations(emergency) {
  const ambulance = emergency.ambulance ? await Ambulance.findById(emergency.ambulance).select('location').lean() : null;
  const origin = fromGeoPoint(ambulance?.location ?? emergency.pickup.location);
  const result = await findAndRankHospitals({
    origin,
    category: emergency.category,
    patientCount: emergency.patientCount,
    excludeHospitalIds: (emergency.rejectedHospitals ?? []).map(String),
    limit: env.HOSPITAL_RECOMMENDATION_LIMIT,
  });
  await Emergency.updateOne(
    { _id: emergency._id, status: { $in: HOSPITAL_SELECTION_STATUSES } },
    {
      $set: {
        hospitalRecommendations: {
          generatedAt: result.meta.generatedAt,
          items: result.hospitals.map((h) => ({ hospital: h.hospitalId, rank: h.rank })),
        },
      },
    },
  );
  return result;
}

/** Background version (after accept / after a rejection): never throws, tells the driver when ready. */
export function generateRecommendationsSafely(emergency) {
  return generateRecommendations(emergency)
    .then((result) => {
      notifyDriver(emergency.driver, 'driver:hospital-update', { emergencyId: String(emergency._id) });
      return result;
    })
    .catch((err) => {
      logError('recommendations failed', err);
      return null;
    });
}

async function findMyMission(emergencyId, driverUser) {
  const emergency = await Emergency.findOne({ _id: emergencyId, driver: driverUser._id }).lean();
  if (!emergency) throw new ApiError(404, 'NOT_FOUND', 'Emergency not found');
  return emergency;
}

const selectionClosed = (status) =>
  new ApiError(409, 'HOSPITAL_SELECTION_CLOSED', `A hospital can only be chosen until the patient is on board (current status: ${status})`);

/** Driver opens the hospital list: always re-ranked live (beds change), then stored for the choice. */
export async function getHospitalOptions(emergencyId, driverUser) {
  const emergency = await findMyMission(emergencyId, driverUser);
  if (!HOSPITAL_SELECTION_STATUSES.includes(emergency.status)) throw selectionClosed(emergency.status);
  const { hospitals, meta } = await generateRecommendations(emergency);
  return { hospitals, meta };
}

// ---------------------------------------------------------------------------------------------------------------
// driver: choose / withdraw

/** Driver sends the patient to one hospital from the latest stored list. The hospital is re-checked live. */
export async function selectHospital(emergencyId, driverUser, hospitalId) {
  const emergency = await findMyMission(emergencyId, driverUser);
  if (!HOSPITAL_SELECTION_STATUSES.includes(emergency.status)) throw selectionClosed(emergency.status);
  if (ACTIVE_ASSIGNMENT_STATUSES.includes(emergency.hospitalAssignment?.status)) {
    throw new ApiError(409, 'HOSPITAL_ALREADY_SELECTED', 'A hospital is already handling this patient. Withdraw it first to choose another.');
  }

  const recommended = (emergency.hospitalRecommendations?.items ?? []).some((item) => String(item.hospital) === String(hospitalId));
  if (!recommended) {
    throw new ApiError(409, 'HOSPITAL_NOT_RECOMMENDED', 'That hospital is not in the current list. Please refresh the hospital list.');
  }

  const hospital = await Hospital.findById(hospitalId).lean();
  const check = hospital
    ? checkHospitalEligibility(hospital, {
        category: emergency.category,
        patientCount: emergency.patientCount,
        excludeHospitalIds: (emergency.rejectedHospitals ?? []).map(String),
      })
    : { eligible: false, reasons: ['Hospital not found'] };
  if (!check.eligible) {
    throw new ApiError(
      409,
      'HOSPITAL_NO_LONGER_SUITABLE',
      'That hospital can no longer take this patient. Please refresh the hospital list.',
      check.reasons.map((message) => ({ field: 'hospitalId', message })),
    );
  }

  const now = new Date();
  const updated = await Emergency.findOneAndUpdate(
    {
      _id: emergency._id,
      driver: driverUser._id,
      status: { $in: HOSPITAL_SELECTION_STATUSES },
      'hospitalAssignment.status': { $nin: ACTIVE_ASSIGNMENT_STATUSES }, // also matches "no assignment yet"
    },
    {
      $set: {
        hospitalAssignment: {
          hospital: hospital._id,
          bedType: bedTypeFor(emergency.category),
          status: H.AWAITING_ACK,
          requestedAt: now,
          respondedAt: null,
          respondedBy: null,
          rejectionReason: '',
          bedReserved: false,
        },
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new ApiError(409, 'HOSPITAL_SELECTION_CONFLICT', 'This mission changed meanwhile. Please reload.');

  await recordEvent(updated._id, EVENT_TYPES.HOSPITAL_SELECTED, driverActor(driverUser), `Sent to ${hospital.name}`, {
    hospitalId: String(hospital._id),
    hospitalName: hospital.name,
  });
  notifyHospital(hospital._id, 'hospital:incoming', { emergencyId: String(updated._id) });
  announce(updated);
  return updated;
}

/** Driver takes back a choice the hospital has not answered yet (e.g. no reply), so they can choose another. */
export async function withdrawHospital(emergencyId, driverUser) {
  await findMyMission(emergencyId, driverUser);
  const updated = await Emergency.findOneAndUpdate(
    { _id: emergencyId, driver: driverUser._id, 'hospitalAssignment.status': H.AWAITING_ACK },
    { $set: { 'hospitalAssignment.status': H.WITHDRAWN, 'hospitalAssignment.respondedAt': new Date() } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new ApiError(409, 'NOTHING_TO_WITHDRAW', 'There is no hospital waiting to answer');

  const hospitalId = updated.hospitalAssignment.hospital;
  await recordEvent(updated._id, EVENT_TYPES.HOSPITAL_WITHDRAWN, driverActor(driverUser), 'Driver chose another hospital', {
    hospitalId: String(hospitalId),
  });
  notifyHospital(hospitalId, 'hospital:update', { emergencyId: String(updated._id) });
  announce(updated);
  return updated;
}

// ---------------------------------------------------------------------------------------------------------------
// beds

/** ONE conditional write: takes `count` beds only if at least that many are free. Returns true on success. */
async function reserveBeds(hospitalId, bedType, count) {
  const result = await Hospital.updateOne(
    { _id: hospitalId, [bedPath(bedType)]: { $gte: count } },
    { $inc: { [bedPath(bedType)]: -count }, $set: { capacityUpdatedAt: new Date() } },
  );
  return result.modifiedCount === 1;
}

/** Gives beds back, never above the total (pipeline update so the cap is applied in the same write). */
function returnBeds(hospitalId, bedType, count) {
  const available = `$beds.${bedType}.available`;
  const total = `$beds.${bedType}.total`;
  return Hospital.updateOne(
    { _id: hospitalId },
    [{ $set: { [bedPath(bedType)]: { $min: [total, { $add: [available, count] }] }, capacityUpdatedAt: '$$NOW' } }],
    { updatePipeline: true }, // Mongoose 9 only runs pipeline updates when asked explicitly
  );
}

/**
 * Releases a reserved bed exactly once (e.g. after a cancellation). The flag flip is the guard: if two calls
 * race, only the one that flips bedReserved true -> false returns the beds.
 */
export async function releaseReservedBed(emergency, actor = SYSTEM_ACTOR, note = 'Bed released') {
  const flipped = await Emergency.findOneAndUpdate(
    { _id: emergency._id, 'hospitalAssignment.bedReserved': true },
    { $set: { 'hospitalAssignment.bedReserved': false, 'hospitalAssignment.status': H.RELEASED } },
    { returnDocument: 'after' },
  ).lean();
  if (!flipped) return false;

  const { hospital, bedType } = flipped.hospitalAssignment;
  await returnBeds(hospital, bedType, flipped.patientCount);
  await recordEvent(flipped._id, EVENT_TYPES.BED_RELEASED, actor, note, { hospitalId: String(hospital), bedType, beds: flipped.patientCount });
  notifyHospital(hospital, 'hospital:update', { emergencyId: String(flipped._id) });
  return true;
}

/**
 * Called by cancelEmergency with the emergency AS RETURNED BY the cancelling write, so the bed state is the one
 * at the moment of cancellation (an acknowledgement that lands later fails its own status check and undoes itself).
 */
export async function onEmergencyCancelled(emergency, actor) {
  const assignment = emergency.hospitalAssignment;
  if (!assignment) return;
  if (assignment.bedReserved) {
    await releaseReservedBed(emergency, actor, 'Request cancelled - bed released');
  } else if (assignment.status === H.AWAITING_ACK) {
    await Emergency.updateOne(
      { _id: emergency._id, 'hospitalAssignment.status': H.AWAITING_ACK },
      { $set: { 'hospitalAssignment.status': H.WITHDRAWN, 'hospitalAssignment.respondedAt': new Date() } },
    );
    await recordEvent(emergency._id, EVENT_TYPES.HOSPITAL_WITHDRAWN, actor, 'Request cancelled', { hospitalId: String(assignment.hospital) });
    notifyHospital(assignment.hospital, 'hospital:update', { emergencyId: String(emergency._id) });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// hospital staff: acknowledge / reject / complete

async function findForMyHospital(emergencyId, staffUser) {
  const emergency = await Emergency.findOne({ _id: emergencyId, 'hospitalAssignment.hospital': staffUser.hospital }).lean();
  if (!emergency) throw new ApiError(404, 'NOT_FOUND', 'Emergency not found');
  return emergency;
}

const notAwaiting = () =>
  new ApiError(409, 'NOT_AWAITING_ACK', 'This patient is no longer waiting for your answer (withdrawn, cancelled or already answered).');

/** Hospital accepts the patient: reserve the bed first (atomic), then record the acknowledgement. */
export async function acknowledgeAssignment(emergencyId, staffUser) {
  const emergency = await findForMyHospital(emergencyId, staffUser);
  const assignment = emergency.hospitalAssignment;
  if (assignment.status !== H.AWAITING_ACK || !MISSION_STATUSES.includes(emergency.status)) throw notAwaiting();

  const count = emergency.patientCount;
  if (!(await reserveBeds(assignment.hospital, assignment.bedType, count))) {
    throw new ApiError(409, 'NO_BED_AVAILABLE', `Not enough free ${assignment.bedType} beds (needs ${count}). Update your bed count or reject.`);
  }

  const now = new Date();
  const updated = await Emergency.findOneAndUpdate(
    {
      _id: emergency._id,
      status: { $in: MISSION_STATUSES },
      'hospitalAssignment.hospital': assignment.hospital,
      'hospitalAssignment.status': H.AWAITING_ACK,
    },
    {
      $set: {
        'hospitalAssignment.status': H.ACKNOWLEDGED,
        'hospitalAssignment.respondedAt': now,
        'hospitalAssignment.respondedBy': staffUser._id,
        'hospitalAssignment.bedReserved': true,
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) {
    await returnBeds(assignment.hospital, assignment.bedType, count); // withdrawn/cancelled meanwhile: undo
    throw notAwaiting();
  }

  await recordEvent(updated._id, EVENT_TYPES.HOSPITAL_ACKNOWLEDGED, staffActor(staffUser), 'Hospital is ready - bed reserved', {
    hospitalId: String(assignment.hospital),
    bedType: assignment.bedType,
    beds: count,
  });
  notifyDriver(updated.driver, 'driver:hospital-update', { emergencyId: String(updated._id) });
  notifyHospital(assignment.hospital, 'hospital:update', { emergencyId: String(updated._id) });
  announce(updated);
  return updated;
}

/** Hospital cannot take the patient: the driver chooses again and this hospital is not offered again. */
export async function rejectAssignment(emergencyId, staffUser, reason = '') {
  const emergency = await findForMyHospital(emergencyId, staffUser);
  if (emergency.hospitalAssignment.status !== H.AWAITING_ACK) throw notAwaiting();

  const updated = await Emergency.findOneAndUpdate(
    { _id: emergency._id, 'hospitalAssignment.hospital': staffUser.hospital, 'hospitalAssignment.status': H.AWAITING_ACK },
    {
      $set: {
        'hospitalAssignment.status': H.REJECTED,
        'hospitalAssignment.respondedAt': new Date(),
        'hospitalAssignment.respondedBy': staffUser._id,
        'hospitalAssignment.rejectionReason': reason,
      },
      $addToSet: { rejectedHospitals: staffUser.hospital },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw notAwaiting();

  await recordEvent(updated._id, EVENT_TYPES.HOSPITAL_REJECTED, staffActor(staffUser), reason, { hospitalId: String(staffUser.hospital) });
  notifyHospital(staffUser.hospital, 'hospital:update', { emergencyId: String(updated._id) });
  announce(updated);
  if (HOSPITAL_SELECTION_STATUSES.includes(updated.status)) await generateRecommendationsSafely(updated);
  else notifyDriver(updated.driver, 'driver:hospital-update', { emergencyId: String(updated._id) });
  return updated;
}

/** Hospital confirms the handover (AT_HOSPITAL -> COMPLETED). The ambulance becomes available again. */
export async function completeHandover(emergencyId, staffUser) {
  const emergency = await findForMyHospital(emergencyId, staffUser);
  const { emergency: updated } = await transitionEmergency({
    emergencyId: emergency._id,
    to: S.COMPLETED,
    actor: staffActor(staffUser),
    guard: { 'hospitalAssignment.hospital': staffUser.hospital, 'hospitalAssignment.status': H.ACKNOWLEDGED },
    update: { $set: { 'hospitalAssignment.status': H.COMPLETED } },
    note: 'Patient handed over to the hospital',
  });

  if (updated.ambulance) {
    await Ambulance.updateOne(
      { _id: updated.ambulance, currentEmergency: updated._id, status: AMBULANCE_STATUS.ON_MISSION },
      { $set: { status: AMBULANCE_STATUS.AVAILABLE, currentEmergency: null } },
    );
  }
  notifyDriver(updated.driver, 'driver:mission-completed', { emergencyId: String(updated._id) });
  notifyHospital(staffUser.hospital, 'hospital:update', { emergencyId: String(updated._id) });
  announce(updated);
  return updated;
}

// ---------------------------------------------------------------------------------------------------------------
// hospital staff: beds and intake switch

/**
 * Staff report what is free right now. `beds` = { icu: 3, emergency: 5, ... } (free beds per type, 0..total).
 * An absolute value is the truth reported by the hospital, so it simply replaces the current count.
 */
export async function updateCapacity(staffUser, { beds = {}, acceptingEmergencies } = {}) {
  const hospital = await Hospital.findById(staffUser.hospital).lean();
  if (!hospital) throw new ApiError(404, 'NOT_FOUND', 'Hospital not found');

  const $set = {};
  const details = [];
  for (const [bedType, available] of Object.entries(beds)) {
    const total = hospital.beds?.[bedType]?.total ?? 0;
    if (available > total) details.push({ field: `beds.${bedType}`, message: `cannot be more than the total (${total})` });
    else $set[bedPath(bedType)] = available;
  }
  if (details.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', details);
  if (typeof acceptingEmergencies === 'boolean') $set.acceptingEmergencies = acceptingEmergencies;
  if (!Object.keys($set).length) return hospital;

  $set.capacityUpdatedAt = new Date();
  return Hospital.findByIdAndUpdate(hospital._id, { $set }, { returnDocument: 'after', runValidators: true }).lean();
}
