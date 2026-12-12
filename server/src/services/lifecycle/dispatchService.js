// Dispatch (Claude-owned): the patient's ambulance choice, the driver's 2-minute answer window, automatic
// sequential reassignment, cancellation and the driver's mission progress.
//
// Building blocks from CodeZero: CZ-1 findAndRankAmbulances (who to ask next) and CZ-4 transitionEmergency (the
// ONLY way Emergency.status changes - one guarded write, recorded in the timeline). Ambulance reservation is a
// second conditional write (AVAILABLE -> REQUESTED only if still AVAILABLE), undone if the status change fails.
// Only one driver is asked at a time.

import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ACTOR_TYPES, AMBULANCE_STATUS, DISPATCH_OUTCOME } from '../../config/constants.js';
import { EMERGENCY_STATUS } from '../../config/emergencyStatus.js';
import { Ambulance, Emergency } from '../../models/index.js';
import { notifyDriver, notifyEmergency, notifyHospital } from '../../realtime/notify.js';
import { ApiError } from '../../utils/ApiError.js';
import { fromGeoPoint } from '../../utils/geoPoint.js';
import { findAndRankAmbulances } from '../ambulanceMatching/index.js';
import { canTransition, transitionEmergency } from '../timeline/index.js';
import { armTimer, clearTimer } from './dispatchTimers.js';
import { ACTIVE_ASSIGNMENT_STATUSES, generateRecommendationsSafely, onEmergencyCancelled } from './hospitalService.js';

const { ObjectId } = mongoose.Types;
const S = EMERGENCY_STATUS;

export const SYSTEM_ACTOR = Object.freeze({ type: ACTOR_TYPES.SYSTEM, userId: null, displayName: 'JeevanPath' });

// Driver-controlled mission steps (hospital arrival rules are enforced by CZ-4's transition table).
export const DRIVER_PROGRESS_STATUSES = Object.freeze([
  S.EN_ROUTE_TO_PICKUP,
  S.AT_PICKUP,
  S.PATIENT_ONBOARD,
  S.EN_ROUTE_TO_HOSPITAL,
  S.AT_HOSPITAL,
]);

export const ACTIVE_MISSION_STATUSES = Object.freeze([
  S.ACCEPTED,
  S.EN_ROUTE_TO_PICKUP,
  S.AT_PICKUP,
  S.PATIENT_ONBOARD,
  S.EN_ROUTE_TO_HOSPITAL,
  S.AT_HOSPITAL,
]);

const MAX_DISPATCH_PASSES = 3;
const CONFLICT_CODES = new Set(['STATUS_CONFLICT', 'GUARD_FAILED', 'INVALID_TRANSITION']);
const isConflict = (err) => err instanceof ApiError && CONFLICT_CODES.has(err.code);

// ---------------------------------------------------------------------------------------------------------------
// helpers

function logError(context, err) {
  if (!env.isTest) console.error(`[dispatch] ${context}:`, err);
}

/** Ambulances already asked in the emergency's current round (never asked again in that round). */
export function ambulancesTriedThisRound(emergency) {
  const tried = (emergency.dispatchAttempts ?? [])
    .filter((attempt) => attempt.round === emergency.dispatchRound)
    .map((attempt) => String(attempt.ambulance));
  if (emergency.currentRequest?.ambulance) tried.push(String(emergency.currentRequest.ambulance));
  return [...new Set(tried)];
}

function finishedAttempt(currentRequest, outcome, respondedAt) {
  const { attemptId, ambulance, driver, round, rank, etaSeconds, requestedAt, expiresAt } = currentRequest;
  return { attemptId, ambulance, driver, round, rank, etaSeconds, requestedAt, expiresAt, respondedAt, outcome };
}

function rankAmbulancesFor(emergency, limit) {
  return findAndRankAmbulances({
    pickup: fromGeoPoint(emergency.pickup.location),
    category: emergency.category,
    patientCount: emergency.patientCount,
    excludeAmbulanceIds: ambulancesTriedThisRound(emergency),
    limit,
  });
}

/** AVAILABLE -> REQUESTED, only if the ambulance is still AVAILABLE. Returns the ambulance or null. */
function reserveAmbulance(ambulanceId, emergencyId) {
  return Ambulance.findOneAndUpdate(
    { _id: ambulanceId, status: AMBULANCE_STATUS.AVAILABLE },
    { $set: { status: AMBULANCE_STATUS.REQUESTED, currentEmergency: emergencyId } },
    { returnDocument: 'after' },
  );
}

/** Back to AVAILABLE, only if the ambulance is still held for this emergency. */
function releaseAmbulance(ambulanceId, emergencyId, fromStatuses) {
  return Ambulance.updateOne(
    { _id: ambulanceId, currentEmergency: emergencyId, status: { $in: fromStatuses } },
    { $set: { status: AMBULANCE_STATUS.AVAILABLE, currentEmergency: null } },
  );
}

function announceStatus(emergency) {
  notifyEmergency(emergency.publicId, 'emergency:status', { status: emergency.status });
}

function armExpiry(emergency) {
  const { attemptId, expiresAt } = emergency.currentRequest;
  armTimer(emergency._id, expiresAt, () => {
    expireRequest(emergency._id, attemptId).catch((err) => logError('expiry failed', err));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// asking one driver

/**
 * Reserves the ambulance and moves the emergency SEARCHING -> AMBULANCE_REQUESTED with a stored deadline.
 * Returns { ok: true, emergency } or { ok: false } when the ambulance was taken meanwhile.
 * Throws the transition error (e.g. STATUS_CONFLICT if the patient cancelled) after undoing the reservation.
 */
async function requestAmbulance(emergencyId, candidate, actor, round) {
  const ambulance = await reserveAmbulance(candidate.ambulanceId, emergencyId);
  if (!ambulance) return { ok: false };

  const requestedAt = new Date();
  const currentRequest = {
    attemptId: new ObjectId(),
    ambulance: ambulance._id,
    driver: ambulance.driver,
    round,
    rank: candidate.rank,
    etaSeconds: candidate.etaSeconds,
    requestedAt,
    expiresAt: new Date(requestedAt.getTime() + env.DRIVER_RESPONSE_SECONDS * 1000),
  };

  let emergency;
  try {
    ({ emergency } = await transitionEmergency({
      emergencyId,
      to: S.AMBULANCE_REQUESTED,
      from: S.SEARCHING,
      actor,
      guard: { dispatchRound: round },
      update: { $set: { currentRequest } },
      eventData: {
        ambulanceId: String(ambulance._id),
        registrationNumber: ambulance.registrationNumber,
        rank: candidate.rank,
        etaSeconds: candidate.etaSeconds,
      },
    }));
  } catch (err) {
    await releaseAmbulance(ambulance._id, emergencyId, [AMBULANCE_STATUS.REQUESTED]);
    throw err;
  }

  armExpiry(emergency);
  notifyDriver(ambulance.driver, 'driver:request', { emergencyId: String(emergency._id), expiresAt: currentRequest.expiresAt });
  announceStatus(emergency);
  return { ok: true, emergency };
}

/** Patient's first choice from the ranked list (re-checked live; it must still be eligible and AVAILABLE). */
export async function selectAmbulance(emergencyId, ambulanceId, actor) {
  const emergency = await Emergency.findById(emergencyId).lean();
  if (!emergency) throw new ApiError(404, 'NOT_FOUND', 'Emergency not found');
  if (emergency.status !== S.SEARCHING) {
    throw new ApiError(409, 'NOT_SEARCHING', `An ambulance can only be chosen while searching (current status: ${emergency.status})`);
  }

  const unavailable = new ApiError(409, 'AMBULANCE_UNAVAILABLE', 'That ambulance is no longer available. Please choose another one.');
  const { candidates } = await rankAmbulancesFor(emergency, 20);
  const candidate = candidates.find((c) => c.ambulanceId === String(ambulanceId));
  if (!candidate) throw unavailable;

  const result = await requestAmbulance(emergency._id, candidate, actor, emergency.dispatchRound);
  if (!result.ok) throw unavailable;
  return result.emergency;
}

/**
 * Asks the next best ambulance (same round, never one already asked). Runs after a decline or a timeout.
 * If nobody is left: SEARCHING -> NO_AMBULANCE_AVAILABLE and the patient is told to call 112.
 * Stops quietly if the emergency is no longer SEARCHING (e.g. the patient cancelled meanwhile).
 */
export async function dispatchNext(emergencyId) {
  for (let pass = 0; pass < MAX_DISPATCH_PASSES; pass += 1) {
    const emergency = await Emergency.findById(emergencyId).lean();
    if (!emergency || emergency.status !== S.SEARCHING) return null;

    const { candidates } = await rankAmbulancesFor(emergency, 5);
    if (!candidates.length) return markNoAmbulance(emergency);

    for (const candidate of candidates) {
      try {
        const result = await requestAmbulance(emergency._id, candidate, SYSTEM_ACTOR, emergency.dispatchRound);
        if (result.ok) return result.emergency;
      } catch (err) {
        if (isConflict(err)) return null; // status changed under us (cancelled / another dispatch won)
        throw err;
      }
    }
    // Every candidate was reserved by someone else in the meantime: rank again.
  }
  const emergency = await Emergency.findById(emergencyId).lean();
  return emergency?.status === S.SEARCHING ? markNoAmbulance(emergency) : null;
}

async function markNoAmbulance(emergency) {
  try {
    const { emergency: updated } = await transitionEmergency({
      emergencyId: emergency._id,
      to: S.NO_AMBULANCE_AVAILABLE,
      from: S.SEARCHING,
      actor: SYSTEM_ACTOR,
      guard: { dispatchRound: emergency.dispatchRound },
      note: 'No suitable ambulance is free. Please call 112.',
    });
    announceStatus(updated);
    return updated;
  } catch (err) {
    if (isConflict(err)) return null;
    throw err;
  }
}

/** dispatchNext for background use: never throws (a failure is logged; recovery retries on restart). */
export function dispatchNextSafely(emergencyId) {
  return dispatchNext(emergencyId).catch((err) => {
    logError('reassignment failed', err);
    return null;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// the driver's answer

async function findMyPendingRequest(emergencyId, driverUser) {
  const emergency = await Emergency.findOne({ _id: emergencyId, 'currentRequest.driver': driverUser._id }).lean();
  if (!emergency || emergency.status !== S.AMBULANCE_REQUESTED) {
    throw new ApiError(404, 'NOT_FOUND', 'There is no pending request for you on this emergency');
  }
  return emergency;
}

function driverActor(user) {
  return { type: ACTOR_TYPES.DRIVER, userId: user._id, displayName: user.name };
}

const noLongerActive = () =>
  new ApiError(409, 'REQUEST_NO_LONGER_ACTIVE', 'This request is no longer waiting for you (it was cancelled or reassigned).');
const expired = () =>
  new ApiError(409, 'REQUEST_EXPIRED', 'The 2-minute response time has passed, so the request was passed to another ambulance.');

/**
 * Driver accepts. The stored deadline is checked in the same guarded write, so a late accept fails with
 * 409 REQUEST_EXPIRED even if the expiry timer has not fired yet.
 */
export async function acceptRequest(emergencyId, driverUser) {
  const pending = await findMyPendingRequest(emergencyId, driverUser);
  const request = pending.currentRequest;
  const now = new Date();
  if (request.expiresAt <= now) throw expired();

  let emergency;
  try {
    ({ emergency } = await transitionEmergency({
      emergencyId: pending._id,
      to: S.ACCEPTED,
      from: S.AMBULANCE_REQUESTED,
      actor: driverActor(driverUser),
      guard: {
        'currentRequest.attemptId': request.attemptId,
        'currentRequest.driver': driverUser._id,
        'currentRequest.expiresAt': { $gt: now },
      },
      update: {
        $set: { ambulance: request.ambulance, driver: request.driver, currentRequest: null },
        $push: { dispatchAttempts: finishedAttempt(request, DISPATCH_OUTCOME.ACCEPTED, now) },
      },
    }));
  } catch (err) {
    if (err instanceof ApiError && err.code === 'GUARD_FAILED') throw request.expiresAt <= new Date() ? expired() : noLongerActive();
    if (err instanceof ApiError && err.code === 'STATUS_CONFLICT') throw noLongerActive();
    throw err;
  }

  clearTimer(emergency._id);
  await Ambulance.updateOne(
    { _id: request.ambulance, currentEmergency: emergency._id, status: AMBULANCE_STATUS.REQUESTED },
    { $set: { status: AMBULANCE_STATUS.ON_MISSION } },
  );
  announceStatus(emergency);
  // Top suitable hospitals (CZ-2) for the driver. Never fails the accept: errors are logged, the driver can refresh.
  await generateRecommendationsSafely(emergency);
  return emergency;
}

/** Driver declines: release the ambulance and ask the next one automatically. */
export async function declineRequest(emergencyId, driverUser) {
  const pending = await findMyPendingRequest(emergencyId, driverUser);
  const request = pending.currentRequest;
  const now = new Date();

  let emergency;
  try {
    ({ emergency } = await transitionEmergency({
      emergencyId: pending._id,
      to: S.SEARCHING,
      from: S.AMBULANCE_REQUESTED,
      actor: driverActor(driverUser),
      guard: { 'currentRequest.attemptId': request.attemptId, 'currentRequest.driver': driverUser._id },
      update: {
        $set: { currentRequest: null },
        $push: { dispatchAttempts: finishedAttempt(request, DISPATCH_OUTCOME.DECLINED, now) },
      },
      note: 'Driver declined',
    }));
  } catch (err) {
    if (isConflict(err)) throw noLongerActive();
    throw err;
  }

  clearTimer(emergency._id);
  await releaseAmbulance(request.ambulance, emergency._id, [AMBULANCE_STATUS.REQUESTED]);
  announceStatus(emergency);
  await dispatchNextSafely(emergency._id);
  return emergency;
}

/**
 * Deadline passed without an answer (timer or startup recovery). A no-op if the driver answered in time or
 * the request already changed. Returns true when it expired the request.
 */
export async function expireRequest(emergencyId, attemptId) {
  const pending = await Emergency.findOne({
    _id: emergencyId,
    status: S.AMBULANCE_REQUESTED,
    'currentRequest.attemptId': attemptId,
  }).lean();
  if (!pending) return false;

  const request = pending.currentRequest;
  const now = new Date();
  if (request.expiresAt > now) {
    armExpiry(pending); // fired early (clock/timer drift): wait for the real deadline
    return false;
  }

  try {
    await transitionEmergency({
      emergencyId: pending._id,
      to: S.SEARCHING,
      from: S.AMBULANCE_REQUESTED,
      actor: SYSTEM_ACTOR,
      guard: { 'currentRequest.attemptId': request.attemptId, 'currentRequest.expiresAt': { $lte: now } },
      update: {
        $set: { currentRequest: null },
        $push: { dispatchAttempts: finishedAttempt(request, DISPATCH_OUTCOME.EXPIRED, now) },
      },
      note: `No answer within ${env.DRIVER_RESPONSE_SECONDS} seconds`,
    });
  } catch (err) {
    if (isConflict(err)) return false; // accepted or declined just before the deadline
    throw err;
  }

  clearTimer(pending._id);
  await releaseAmbulance(request.ambulance, pending._id, [AMBULANCE_STATUS.REQUESTED]);
  notifyDriver(request.driver, 'driver:request-withdrawn', { emergencyId: String(pending._id), reason: 'EXPIRED' });
  notifyEmergency(pending.publicId, 'emergency:status', { status: S.SEARCHING });
  await dispatchNextSafely(pending._id);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// patient actions

/** NO_AMBULANCE_AVAILABLE -> SEARCHING with a new round, so previously asked ambulances may be offered again. */
export async function searchAgain(emergencyId, actor) {
  const { emergency } = await transitionEmergency({
    emergencyId,
    to: S.SEARCHING,
    from: S.NO_AMBULANCE_AVAILABLE,
    actor,
    update: { $inc: { dispatchRound: 1 } },
    note: 'Searching again',
  });
  announceStatus(emergency);
  return emergency;
}

/** Patient cancels (allowed until the patient is on board - see CZ-4's table). Frees whatever was held. */
export async function cancelEmergency(emergencyId, actor, reason = '') {
  const current = await Emergency.findById(emergencyId).lean();
  if (!current) throw new ApiError(404, 'NOT_FOUND', 'Emergency not found');
  if (!canTransition(current.status, S.CANCELLED, actor.type)) {
    throw new ApiError(409, 'CANNOT_CANCEL', 'This request can no longer be cancelled');
  }

  const request = current.currentRequest;
  const now = new Date();
  const update = { $set: { cancelReason: reason, currentRequest: null } };
  const guard = {};
  if (request) {
    update.$push = { dispatchAttempts: finishedAttempt(request, DISPATCH_OUTCOME.CANCELLED, now) };
    guard['currentRequest.attemptId'] = request.attemptId;
  }

  const { emergency } = await transitionEmergency({
    emergencyId: current._id,
    to: S.CANCELLED,
    from: current.status,
    actor,
    guard,
    update,
    note: reason,
  });

  clearTimer(emergency._id);
  if (request) {
    await releaseAmbulance(request.ambulance, emergency._id, [AMBULANCE_STATUS.REQUESTED]);
    notifyDriver(request.driver, 'driver:request-withdrawn', { emergencyId: String(emergency._id), reason: 'CANCELLED' });
  }
  if (current.ambulance) {
    await releaseAmbulance(current.ambulance, emergency._id, [AMBULANCE_STATUS.ON_MISSION]);
    notifyDriver(current.driver, 'driver:mission-cancelled', { emergencyId: String(emergency._id) });
  }
  // Uses the document returned by the cancelling write, so a bed reserved just before is released.
  await onEmergencyCancelled(emergency, actor);
  announceStatus(emergency);
  return emergency;
}

// ---------------------------------------------------------------------------------------------------------------
// driver: availability and mission progress

export async function setAvailability(driverUser, available) {
  const ambulance = await Ambulance.findOne({ driver: driverUser._id });
  if (!ambulance) throw new ApiError(404, 'NOT_FOUND', 'No ambulance is linked to this account');
  if (ambulance.status === AMBULANCE_STATUS.MAINTENANCE) {
    throw new ApiError(409, 'IN_MAINTENANCE', 'This ambulance is in maintenance and cannot go online');
  }

  const target = available ? AMBULANCE_STATUS.AVAILABLE : AMBULANCE_STATUS.OFFLINE;
  const updated = await Ambulance.findOneAndUpdate(
    { _id: ambulance._id, status: { $in: [AMBULANCE_STATUS.AVAILABLE, AMBULANCE_STATUS.OFFLINE] } },
    { $set: { status: target } },
    { returnDocument: 'after' },
  );
  if (!updated) {
    throw new ApiError(409, 'BUSY', 'You cannot change availability while a request or mission is in progress');
  }
  return updated;
}

/** Driver moves their mission forward (EN_ROUTE_TO_PICKUP, AT_PICKUP, PATIENT_ONBOARD, ...). */
export async function updateMissionStatus(emergencyId, driverUser, to) {
  if (!DRIVER_PROGRESS_STATUSES.includes(to)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', [{ field: 'status', message: 'Not a driver mission step' }]);
  }
  const mine = await Emergency.exists({ _id: emergencyId, driver: driverUser._id });
  if (!mine) throw new ApiError(404, 'NOT_FOUND', 'Emergency not found');

  const { emergency } = await transitionEmergency({
    emergencyId,
    to,
    actor: driverActor(driverUser),
    guard: { driver: driverUser._id },
  });
  announceStatus(emergency);
  if (ACTIVE_ASSIGNMENT_STATUSES.includes(emergency.hospitalAssignment?.status)) {
    notifyHospital(emergency.hospitalAssignment.hospital, 'hospital:update', { emergencyId: String(emergency._id) });
  }
  return emergency;
}

// ---------------------------------------------------------------------------------------------------------------
// startup recovery

/**
 * Rebuilds dispatch state after a restart: expires overdue requests (which also asks the next ambulance),
 * re-arms the others, resumes reassignment that was interrupted, and frees ambulances stuck as REQUESTED.
 */
export async function recoverDispatch() {
  const summary = { expired: 0, rearmed: 0, resumed: 0, released: 0 };
  const now = new Date();

  const waiting = await Emergency.find({ status: S.AMBULANCE_REQUESTED }).lean();
  for (const emergency of waiting) {
    if (emergency.currentRequest.expiresAt <= now) {
      if (await expireRequest(emergency._id, emergency.currentRequest.attemptId)) summary.expired += 1;
    } else {
      armExpiry(emergency);
      summary.rearmed += 1;
    }
  }

  // SEARCHING with an attempt in the current round = the system was between "declined/expired" and "ask next".
  const searching = await Emergency.find({ status: S.SEARCHING, 'dispatchAttempts.0': { $exists: true } }).lean();
  for (const emergency of searching) {
    if (emergency.dispatchAttempts.some((a) => a.round === emergency.dispatchRound)) {
      await dispatchNextSafely(emergency._id);
      summary.resumed += 1;
    }
  }

  // A crash between reserving an ambulance and recording the request leaves it REQUESTED for nothing.
  const held = await Ambulance.find({ status: AMBULANCE_STATUS.REQUESTED }).lean();
  for (const ambulance of held) {
    const live = await Emergency.exists({
      _id: ambulance.currentEmergency,
      status: S.AMBULANCE_REQUESTED,
      'currentRequest.ambulance': ambulance._id,
    });
    if (!live) {
      await releaseAmbulance(ambulance._id, ambulance.currentEmergency, [AMBULANCE_STATUS.REQUESTED]);
      summary.released += 1;
    }
  }
  return summary;
}
