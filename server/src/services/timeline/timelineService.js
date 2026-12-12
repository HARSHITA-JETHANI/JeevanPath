// Guarded status changes and the emergency timeline (CZ-4).
//
// transitionEmergency is the single write path for Emergency.status. MongoDB runs as a single server (no
// transactions), so every change is ONE conditional findOneAndUpdate whose filter includes the status that was read:
//   - two concurrent writers from the same status -> exactly one matches; the other re-reads, sees the status moved
//     and gets 409 STATUS_CONFLICT;
//   - a non-match is diagnosed by one re-read: NOT_FOUND / STATUS_CONFLICT / HOSPITAL_NOT_ACKNOWLEDGED / GUARD_FAILED.
// Callers that already observed the status (e.g. HTTP handlers) should pass `from` so that a request arriving after
// another one's write also gets STATUS_CONFLICT instead of attempting a different transition.

import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { ACTOR_TYPES, HOSPITAL_ASSIGNMENT_STATUS, LIMITS } from '../../config/constants.js';
import { EMERGENCY_STATUS, EMERGENCY_STATUS_LABELS, EMERGENCY_STATUS_VALUES } from '../../config/emergencyStatus.js';
import { Emergency } from '../../models/index.js';
import { ACTOR_DISPLAY_NAME_MAX, EmergencyEvent, EVENT_TYPES } from '../../models/EmergencyEvent.js';
import { ApiError } from '../../utils/ApiError.js';
import { assertTransition } from './transitions.js';

export const TIMELINE_AUDIENCES = Object.freeze({
  PATIENT: 'PATIENT',
  DRIVER: 'DRIVER',
  HOSPITAL_STAFF: 'HOSPITAL_STAFF',
});

export const ALLOWED_UPDATE_OPERATORS = Object.freeze(['$set', '$unset', '$push', '$pull', '$inc', '$addToSet']);

const EVENT_LABELS = Object.freeze({
  [EVENT_TYPES.CREATED]: 'Request created',
  [EVENT_TYPES.HOSPITAL_SELECTED]: 'Hospital selected',
  [EVENT_TYPES.HOSPITAL_ACKNOWLEDGED]: 'Hospital confirmed',
  [EVENT_TYPES.HOSPITAL_REJECTED]: 'Hospital declined',
  [EVENT_TYPES.HOSPITAL_WITHDRAWN]: 'Hospital selection withdrawn',
  [EVENT_TYPES.BED_RELEASED]: 'Hospital bed released',
});

// What a patient sees instead of a person's name.
const PATIENT_ACTOR_WORDS = Object.freeze({
  [ACTOR_TYPES.PATIENT]: 'You',
  [ACTOR_TYPES.DRIVER]: 'Ambulance driver',
  [ACTOR_TYPES.HOSPITAL_STAFF]: 'Hospital',
  [ACTOR_TYPES.SYSTEM]: 'JeevanPath',
});

const NON_STATUS_EVENT_TYPES = Object.freeze(
  Object.values(EVENT_TYPES).filter((type) => type !== EVENT_TYPES.CREATED && type !== EVENT_TYPES.STATUS_CHANGED),
);

const OBJECT_ID_HEX = /^[0-9a-fA-F]{24}$/;
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isObjectIdLike = (value) =>
  value instanceof mongoose.Types.ObjectId || (typeof value === 'string' && OBJECT_ID_HEX.test(value));

function inputError(message, field) {
  return new ApiError(400, 'INVALID_TRANSITION_INPUT', message, [{ field, message }]);
}

/** Validates an actor { type, userId?, displayName? } and returns the stored shape. */
function normaliseActor(actor) {
  if (!isPlainObject(actor) || !Object.values(ACTOR_TYPES).includes(actor.type)) {
    throw inputError(`actor.type must be one of ${Object.values(ACTOR_TYPES).join(', ')}`, 'actor.type');
  }
  if (actor.userId != null && !isObjectIdLike(actor.userId)) {
    throw inputError('actor.userId must be an ObjectId or null', 'actor.userId');
  }
  const displayName = typeof actor.displayName === 'string' ? actor.displayName.trim().slice(0, ACTOR_DISPLAY_NAME_MAX) : '';
  return { type: actor.type, userId: actor.userId ?? null, displayName };
}

function normaliseNote(note) {
  if (typeof note !== 'string' || note.trim().length > LIMITS.NOTE_MAX) {
    throw inputError(`note must be text of at most ${LIMITS.NOTE_MAX} characters`, 'note');
  }
  return note.trim();
}

function assertEmergencyId(emergencyId) {
  if (!isObjectIdLike(emergencyId)) throw inputError('emergencyId must be a valid ObjectId', 'emergencyId');
}

/** `update` is a programming contract, so violations throw a plain Error (500), not an ApiError. */
function assertSafeUpdate(update) {
  if (!isPlainObject(update)) throw new Error('transitionEmergency: update must be a plain object');
  for (const [operator, fields] of Object.entries(update)) {
    if (!ALLOWED_UPDATE_OPERATORS.includes(operator)) {
      throw new Error(`transitionEmergency: update operator ${operator} is not allowed (use ${ALLOWED_UPDATE_OPERATORS.join(', ')})`);
    }
    if (!isPlainObject(fields)) throw new Error(`transitionEmergency: update.${operator} must be a plain object`);
    for (const path of Object.keys(fields)) {
      if (path === 'status' || path.startsWith('status.')) {
        throw new Error('transitionEmergency: update must not touch status (pass `to` instead)');
      }
    }
  }
}

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Emergency not found');

/**
 * transitionEmergency({ emergencyId, to, actor, from, note, guard, update, eventData })
 *   -> { emergency, event, from }   (event is null if only the history write failed)
 */
export async function transitionEmergency({ emergencyId, to, actor, from, note = '', guard = {}, update = {}, eventData = {} } = {}) {
  assertEmergencyId(emergencyId);
  if (!EMERGENCY_STATUS_VALUES.includes(to)) throw inputError(`Unknown status: ${String(to)}`, 'to');
  const storedActor = normaliseActor(actor);
  const storedNote = normaliseNote(note);
  if (from !== undefined && !EMERGENCY_STATUS_VALUES.includes(from)) throw inputError(`Unknown status: ${String(from)}`, 'from');
  if (!isPlainObject(guard)) throw inputError('guard must be an object', 'guard');
  if (!isPlainObject(eventData)) throw inputError('eventData must be an object', 'eventData');
  assertSafeUpdate(update);

  const current = await Emergency.findById(emergencyId).select('status').lean();
  if (!current) throw notFound();
  const currentStatus = current.status;
  if (from !== undefined && from !== currentStatus) {
    throw new ApiError(409, 'STATUS_CONFLICT', `The emergency is ${currentStatus}, not ${from}`, { expected: from, actual: currentStatus });
  }
  assertTransition(currentStatus, to, storedActor.type);

  const needsAcknowledgedHospital = to === EMERGENCY_STATUS.EN_ROUTE_TO_HOSPITAL;
  // _id and status are applied last so a caller's guard can never widen the filter.
  const filter = { ...guard, _id: current._id, status: currentStatus };
  if (needsAcknowledgedHospital) filter['hospitalAssignment.status'] = HOSPITAL_ASSIGNMENT_STATUS.ACKNOWLEDGED;

  const emergency = await Emergency.findOneAndUpdate(
    filter,
    { ...update, $set: { ...(update.$set ?? {}), status: to } },
    { returnDocument: 'after', runValidators: true },
  );

  if (!emergency) {
    // Nothing matched: one re-read tells the caller why. Nothing was changed and no event is written.
    const now = await Emergency.findById(current._id).select('status hospitalAssignment.status').lean();
    if (!now) throw notFound();
    if (now.status !== currentStatus) {
      throw new ApiError(409, 'STATUS_CONFLICT', `The emergency changed to ${now.status} while this request was processed`, {
        expected: currentStatus,
        actual: now.status,
      });
    }
    if (needsAcknowledgedHospital && now.hospitalAssignment?.status !== HOSPITAL_ASSIGNMENT_STATUS.ACKNOWLEDGED) {
      throw new ApiError(409, 'HOSPITAL_NOT_ACKNOWLEDGED', 'The hospital has not acknowledged this patient yet');
    }
    throw new ApiError(409, 'GUARD_FAILED', 'The emergency no longer meets the conditions for this change');
  }

  let event = null;
  try {
    event = await EmergencyEvent.create({
      emergency: emergency._id,
      type: EVENT_TYPES.STATUS_CHANGED,
      fromStatus: currentStatus,
      toStatus: to,
      actor: storedActor,
      note: storedNote,
      data: eventData,
    });
  } catch (err) {
    // The status change has already happened and stays; only the history entry is missing.
    if (!env.isTest) console.error('[timeline] failed to record status change event', err);
    event = null;
  }

  return { emergency, event, from: currentStatus };
}

/** Records the CREATED event for a new emergency. */
export async function recordEmergencyCreated({ emergency, actor } = {}) {
  if (!emergency?._id || !EMERGENCY_STATUS_VALUES.includes(emergency.status)) {
    throw inputError('emergency must be a saved Emergency', 'emergency');
  }
  return EmergencyEvent.create({
    emergency: emergency._id,
    type: EVENT_TYPES.CREATED,
    fromStatus: null,
    toStatus: emergency.status,
    actor: normaliseActor(actor),
  });
}

/** Records a non-status event (hospital selection/acknowledgement/rejection/withdrawal, bed release). */
export async function recordEmergencyEvent({ emergencyId, type, actor, note = '', data = {} } = {}) {
  if (!NON_STATUS_EVENT_TYPES.includes(type)) {
    throw new Error(
      `recordEmergencyEvent: type must be one of ${NON_STATUS_EVENT_TYPES.join(', ')} ` +
        '(use recordEmergencyCreated / transitionEmergency for CREATED / STATUS_CHANGED)',
    );
  }
  assertEmergencyId(emergencyId);
  if (!isPlainObject(data)) throw inputError('data must be an object', 'data');
  return EmergencyEvent.create({
    emergency: emergencyId,
    type,
    fromStatus: null,
    toStatus: null,
    actor: normaliseActor(actor),
    note: normaliseNote(note),
    data,
  });
}

function labelFor(event) {
  if (event.type === EVENT_TYPES.STATUS_CHANGED) return EMERGENCY_STATUS_LABELS[event.toStatus] ?? event.toStatus;
  return EVENT_LABELS[event.type] ?? event.type;
}

/**
 * getTimeline(emergencyId, { audience }) -> entries oldest first:
 *   { id, type, label, fromStatus, toStatus, actor: { type, displayName }, note, data, at }
 * actor.userId is never returned. Audience PATIENT (default): no `data`, displayName replaced by a role word.
 */
export async function getTimeline(emergencyId, { audience = TIMELINE_AUDIENCES.PATIENT } = {}) {
  assertEmergencyId(emergencyId);
  if (!Object.values(TIMELINE_AUDIENCES).includes(audience)) {
    throw inputError(`audience must be one of ${Object.values(TIMELINE_AUDIENCES).join(', ')}`, 'audience');
  }
  const isPatient = audience === TIMELINE_AUDIENCES.PATIENT;

  const events = await EmergencyEvent.find({ emergency: emergencyId }).sort({ createdAt: 1, _id: 1 }).lean();

  return events.map((event) => {
    const entry = {
      id: String(event._id),
      type: event.type,
      label: labelFor(event),
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus ?? null,
      actor: {
        type: event.actor.type,
        displayName: isPatient ? PATIENT_ACTOR_WORDS[event.actor.type] : event.actor.displayName ?? '',
      },
      note: event.note ?? '',
      at: event.createdAt,
    };
    if (!isPatient) entry.data = event.data ?? {};
    return entry;
  });
}
