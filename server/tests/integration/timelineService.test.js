import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Emergency } from '../../src/models/index.js';
import {
  EmergencyEvent,
  EVENT_TYPES,
  getTimeline,
  recordEmergencyCreated,
  recordEmergencyEvent,
  transitionEmergency,
} from '../../src/services/timeline/index.js';
import { ApiError } from '../../src/utils/ApiError.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { makeEmergency } from '../helpers/factories.js';

const { ObjectId } = mongoose.Types;

const PATIENT = { type: 'PATIENT', userId: null, displayName: 'Test Patient' };
const SYSTEM = { type: 'SYSTEM', userId: null, displayName: 'JeevanPath dispatcher' };
const driverId = new ObjectId();
const DRIVER = { type: 'DRIVER', userId: driverId, displayName: 'Ramesh Kumar' };
const STAFF = { type: 'HOSPITAL_STAFF', userId: new ObjectId(), displayName: 'Dr. Meena' };

const minutesFromNow = (m) => new Date(Date.now() + m * 60_000);

function currentRequest({ expiresAt = minutesFromNow(2), driver = driverId } = {}) {
  return {
    attemptId: new ObjectId(),
    ambulance: new ObjectId(),
    driver,
    round: 1,
    rank: 1,
    etaSeconds: 420,
    requestedAt: new Date(),
    expiresAt,
  };
}

const hospitalAssignment = (status) => ({ hospital: new ObjectId(), bedType: 'icu', status, requestedAt: new Date() });

async function emergencyIn(status, overrides = {}) {
  const { emergency } = await makeEmergency({ status, ...overrides });
  return emergency;
}

async function reject(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the promise to reject');
}

const statusOf = async (id) => (await Emergency.findById(id).lean()).status;
const eventCount = (id) => EmergencyEvent.countDocuments({ emergency: id });

beforeAll(connectTestDb);
afterEach(async () => {
  vi.restoreAllMocks();
  await clearTestDb();
});
afterAll(closeTestDb);

describe('transitionEmergency', () => {
  it('updates the status and writes exactly one STATUS_CHANGED event', async () => {
    const e = await emergencyIn('SEARCHING');
    const result = await transitionEmergency({
      emergencyId: e._id,
      to: 'CANCELLED',
      actor: PATIENT,
      note: '  Arranged a private car  ',
      update: { $set: { cancelReason: 'Arranged a private car' } },
      eventData: { reason: 'private car' },
    });

    expect(result.from).toBe('SEARCHING');
    expect(result.emergency.status).toBe('CANCELLED');
    expect(result.emergency.cancelReason).toBe('Arranged a private car');
    expect(await statusOf(e._id)).toBe('CANCELLED');

    const events = await EmergencyEvent.find({ emergency: e._id }).lean();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: EVENT_TYPES.STATUS_CHANGED,
      fromStatus: 'SEARCHING',
      toStatus: 'CANCELLED',
      actor: { type: 'PATIENT', userId: null, displayName: 'Test Patient' },
      note: 'Arranged a private car',
      data: { reason: 'private car' },
    });
    expect(String(result.event._id)).toBe(String(events[0]._id));
  });

  it('rejects a pair that is not in the table with 409 INVALID_TRANSITION, changing nothing', async () => {
    const e = await emergencyIn('SEARCHING');
    const err = await reject(transitionEmergency({ emergencyId: e._id, to: 'ACCEPTED', actor: DRIVER }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ statusCode: 409, code: 'INVALID_TRANSITION' });
    expect(await statusOf(e._id)).toBe('SEARCHING');
    expect(await eventCount(e._id)).toBe(0);
  });

  it('rejects the wrong actor with 403 ACTOR_NOT_ALLOWED, changing nothing', async () => {
    const e = await emergencyIn('SEARCHING');
    const err = await reject(transitionEmergency({ emergencyId: e._id, to: 'NO_AMBULANCE_AVAILABLE', actor: PATIENT }));
    expect(err).toMatchObject({ statusCode: 403, code: 'ACTOR_NOT_ALLOWED' });
    expect(await statusOf(e._id)).toBe('SEARCHING');
    expect(await eventCount(e._id)).toBe(0);
  });

  it('answers 409 STATUS_CONFLICT when `from` does not match', async () => {
    const e = await emergencyIn('ACCEPTED', { driver: driverId });
    const err = await reject(transitionEmergency({ emergencyId: e._id, from: 'AMBULANCE_REQUESTED', to: 'CANCELLED', actor: PATIENT }));
    expect(err).toMatchObject({ statusCode: 409, code: 'STATUS_CONFLICT' });
    expect(await statusOf(e._id)).toBe('ACCEPTED');
  });

  it('lets exactly one of two simultaneous transitions win; the other gets STATUS_CONFLICT', async () => {
    for (let round = 0; round < 5; round += 1) {
      const e = await emergencyIn('AMBULANCE_REQUESTED', { currentRequest: currentRequest() });
      const results = await Promise.allSettled([
        transitionEmergency({
          emergencyId: e._id,
          from: 'AMBULANCE_REQUESTED',
          to: 'ACCEPTED',
          actor: DRIVER,
          guard: { 'currentRequest.driver': driverId, 'currentRequest.expiresAt': { $gt: new Date() } },
        }),
        transitionEmergency({ emergencyId: e._id, from: 'AMBULANCE_REQUESTED', to: 'CANCELLED', actor: PATIENT }),
      ]);

      const won = results.filter((r) => r.status === 'fulfilled');
      const lost = results.filter((r) => r.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect(lost[0].reason).toMatchObject({ statusCode: 409, code: 'STATUS_CONFLICT' });
      expect(await statusOf(e._id)).toBe(won[0].value.emergency.status);
      expect(await eventCount(e._id)).toBe(1);
    }
  });

  it('also detects a race between two identical transitions', async () => {
    const e = await emergencyIn('SEARCHING');
    const cancel = () => transitionEmergency({ emergencyId: e._id, from: 'SEARCHING', to: 'CANCELLED', actor: PATIENT });
    const results = await Promise.allSettled([cancel(), cancel()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason.code).toBe('STATUS_CONFLICT');
    expect(await eventCount(e._id)).toBe(1);
  });

  it('answers 409 GUARD_FAILED when a caller guard (expired request) does not match, changing nothing', async () => {
    const e = await emergencyIn('AMBULANCE_REQUESTED', { currentRequest: currentRequest({ expiresAt: minutesFromNow(-1) }) });
    const err = await reject(
      transitionEmergency({
        emergencyId: e._id,
        from: 'AMBULANCE_REQUESTED',
        to: 'ACCEPTED',
        actor: DRIVER,
        guard: { 'currentRequest.expiresAt': { $gt: new Date() } },
        update: { $set: { driver: driverId } },
      }),
    );
    expect(err).toMatchObject({ statusCode: 409, code: 'GUARD_FAILED' });
    const after = await Emergency.findById(e._id).lean();
    expect(after.status).toBe('AMBULANCE_REQUESTED');
    expect(after.driver).toBeNull();
    expect(await eventCount(e._id)).toBe(0);
  });

  it('ignores a guard that tries to change the status filter', async () => {
    const e = await emergencyIn('SEARCHING');
    const { emergency } = await transitionEmergency({ emergencyId: e._id, to: 'CANCELLED', actor: PATIENT, guard: { status: 'COMPLETED' } });
    expect(emergency.status).toBe('CANCELLED');
  });

  it('requires an ACKNOWLEDGED hospital for EN_ROUTE_TO_HOSPITAL', async () => {
    const awaiting = await emergencyIn('PATIENT_ONBOARD', { driver: driverId, hospitalAssignment: hospitalAssignment('AWAITING_ACK') });
    const none = await emergencyIn('PATIENT_ONBOARD', { driver: driverId });
    for (const e of [awaiting, none]) {
      const err = await reject(transitionEmergency({ emergencyId: e._id, to: 'EN_ROUTE_TO_HOSPITAL', actor: DRIVER }));
      expect(err).toMatchObject({ statusCode: 409, code: 'HOSPITAL_NOT_ACKNOWLEDGED' });
      expect(await statusOf(e._id)).toBe('PATIENT_ONBOARD');
      expect(await eventCount(e._id)).toBe(0);
    }

    const acknowledged = await emergencyIn('PATIENT_ONBOARD', { driver: driverId, hospitalAssignment: hospitalAssignment('ACKNOWLEDGED') });
    const { emergency } = await transitionEmergency({ emergencyId: acknowledged._id, to: 'EN_ROUTE_TO_HOSPITAL', actor: DRIVER });
    expect(emergency.status).toBe('EN_ROUTE_TO_HOSPITAL');
  });

  it('applies $set and $push from `update` in the same write', async () => {
    const request = currentRequest();
    const ambulanceId = request.ambulance;
    const e = await emergencyIn('AMBULANCE_REQUESTED', { currentRequest: request });
    const updateSpy = vi.spyOn(Emergency, 'findOneAndUpdate');

    const { emergency, event } = await transitionEmergency({
      emergencyId: e._id,
      from: 'AMBULANCE_REQUESTED',
      to: 'ACCEPTED',
      actor: DRIVER,
      guard: { 'currentRequest.attemptId': request.attemptId },
      update: {
        $set: { ambulance: ambulanceId, driver: driverId, currentRequest: null },
        $push: { dispatchAttempts: { ...request, respondedAt: new Date(), outcome: 'ACCEPTED' } },
      },
      eventData: { attemptId: String(request.attemptId) },
    });

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(emergency.status).toBe('ACCEPTED');
    expect(String(emergency.ambulance)).toBe(String(ambulanceId));
    expect(String(emergency.driver)).toBe(String(driverId));
    expect(emergency.currentRequest).toBeNull();
    expect(emergency.dispatchAttempts).toHaveLength(1);
    expect(emergency.dispatchAttempts[0].outcome).toBe('ACCEPTED');
    expect(event.data).toEqual({ attemptId: String(request.attemptId) });
  });

  it('throws a plain Error when `update` touches status or uses another operator', async () => {
    const e = await emergencyIn('SEARCHING');
    for (const update of [
      { $set: { status: 'COMPLETED' } },
      { $unset: { status: '' } },
      { $rename: { phone: 'mobile' } },
      { status: 'COMPLETED' },
    ]) {
      const err = await reject(transitionEmergency({ emergencyId: e._id, to: 'CANCELLED', actor: PATIENT, update }));
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(ApiError);
    }
    expect(await statusOf(e._id)).toBe('SEARCHING');
  });

  it('keeps the status change and returns event null when writing the event fails', async () => {
    const e = await emergencyIn('SEARCHING');
    vi.spyOn(EmergencyEvent, 'create').mockRejectedValueOnce(new Error('disk full'));
    const result = await transitionEmergency({ emergencyId: e._id, to: 'CANCELLED', actor: PATIENT });
    expect(result.event).toBeNull();
    expect(result.emergency.status).toBe('CANCELLED');
    expect(await statusOf(e._id)).toBe('CANCELLED');
  });

  it('validates its input', async () => {
    const e = await emergencyIn('SEARCHING');
    await expect(transitionEmergency({ emergencyId: e._id, to: 'FLYING', actor: PATIENT })).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_TRANSITION_INPUT',
    });
    await expect(transitionEmergency({ emergencyId: e._id, to: 'CANCELLED', actor: { type: 'ADMIN' } })).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_TRANSITION_INPUT',
    });
    await expect(transitionEmergency({ emergencyId: new ObjectId(), to: 'CANCELLED', actor: PATIENT })).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });
  });
});

describe('recordEmergencyCreated / recordEmergencyEvent', () => {
  it('records CREATED with fromStatus null and the current status', async () => {
    const e = await emergencyIn('SEARCHING');
    const event = await recordEmergencyCreated({ emergency: e, actor: PATIENT });
    expect(event).toMatchObject({ type: 'CREATED', fromStatus: null, toStatus: 'SEARCHING' });
    expect(String(event.emergency)).toBe(String(e._id));
  });

  it('records non-status events and rejects CREATED / STATUS_CHANGED', async () => {
    const e = await emergencyIn('ACCEPTED', { driver: driverId });
    const event = await recordEmergencyEvent({
      emergencyId: e._id,
      type: EVENT_TYPES.HOSPITAL_SELECTED,
      actor: DRIVER,
      data: { hospitalName: 'SMS Hospital (Demo)' },
    });
    expect(event).toMatchObject({ type: 'HOSPITAL_SELECTED', fromStatus: null, toStatus: null, data: { hospitalName: 'SMS Hospital (Demo)' } });

    for (const type of [EVENT_TYPES.CREATED, EVENT_TYPES.STATUS_CHANGED, 'SOMETHING']) {
      const err = await reject(recordEmergencyEvent({ emergencyId: e._id, type, actor: DRIVER }));
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(ApiError);
    }
  });

  it('events are append-only', async () => {
    const e = await emergencyIn('SEARCHING');
    const event = await recordEmergencyCreated({ emergency: e, actor: PATIENT });
    await expect(EmergencyEvent.updateOne({ _id: event._id }, { $set: { note: 'x' } })).rejects.toThrow(/append-only/);
    event.note = 'changed';
    await expect(event.save()).rejects.toThrow(/append-only/);
  });
});

describe('getTimeline', () => {
  async function buildHistory() {
    const e = await emergencyIn('SEARCHING');
    await recordEmergencyCreated({ emergency: e, actor: PATIENT });
    await transitionEmergency({ emergencyId: e._id, to: 'AMBULANCE_REQUESTED', actor: PATIENT, eventData: { rank: 1 } });
    await transitionEmergency({ emergencyId: e._id, to: 'ACCEPTED', actor: DRIVER, update: { $set: { driver: driverId } } });
    await recordEmergencyEvent({
      emergencyId: e._id,
      type: EVENT_TYPES.HOSPITAL_SELECTED,
      actor: DRIVER,
      note: 'Closest cardiac centre',
      data: { hospitalName: 'SMS Hospital (Demo)' },
    });
    await recordEmergencyEvent({ emergencyId: e._id, type: EVENT_TYPES.HOSPITAL_ACKNOWLEDGED, actor: STAFF });
    return e;
  }

  it('returns entries oldest first with labels', async () => {
    const e = await buildHistory();
    const timeline = await getTimeline(e._id, { audience: 'DRIVER' });
    expect(timeline.map((t) => t.type)).toEqual(['CREATED', 'STATUS_CHANGED', 'STATUS_CHANGED', 'HOSPITAL_SELECTED', 'HOSPITAL_ACKNOWLEDGED']);
    expect(timeline.map((t) => t.label)).toEqual([
      'Request created',
      'Waiting for the driver to respond',
      'Ambulance assigned',
      'Hospital selected',
      'Hospital confirmed',
    ]);
    expect(timeline[2]).toMatchObject({ fromStatus: 'AMBULANCE_REQUESTED', toStatus: 'ACCEPTED' });
    for (let i = 1; i < timeline.length; i += 1) {
      expect(new Date(timeline[i].at).getTime()).toBeGreaterThanOrEqual(new Date(timeline[i - 1].at).getTime());
    }
  });

  it('includes data and names for DRIVER / HOSPITAL_STAFF, but never userId', async () => {
    const e = await buildHistory();
    for (const audience of ['DRIVER', 'HOSPITAL_STAFF']) {
      const timeline = await getTimeline(e._id, { audience });
      expect(timeline[1].data).toEqual({ rank: 1 });
      expect(timeline[3]).toMatchObject({
        actor: { type: 'DRIVER', displayName: 'Ramesh Kumar' },
        note: 'Closest cardiac centre',
        data: { hospitalName: 'SMS Hospital (Demo)' },
      });
      expect(timeline[4].actor).toEqual({ type: 'HOSPITAL_STAFF', displayName: 'Dr. Meena' });
      const json = JSON.stringify(timeline);
      expect(json).not.toContain('userId');
      expect(json).not.toContain(String(driverId));
    }
  });

  it('gives patients role words, no data and no userId', async () => {
    const e = await buildHistory();
    const timeline = await getTimeline(e._id, { audience: 'PATIENT' });
    expect(timeline.map((t) => t.actor.displayName)).toEqual(['You', 'You', 'Ambulance driver', 'Ambulance driver', 'Hospital']);
    for (const entry of timeline) expect(entry).not.toHaveProperty('data');
    const json = JSON.stringify(timeline);
    expect(json).not.toContain('userId');
    expect(json).not.toContain('Ramesh');
    expect(json).not.toContain(String(driverId));
    expect(json).not.toContain('hospitalName');

    // PATIENT is the default audience.
    expect(await getTimeline(e._id)).toEqual(timeline);
  });

  it('uses "JeevanPath" for SYSTEM in the patient view', async () => {
    const e = await emergencyIn('SEARCHING');
    await transitionEmergency({ emergencyId: e._id, to: 'NO_AMBULANCE_AVAILABLE', actor: SYSTEM });
    const [entry] = await getTimeline(e._id, { audience: 'PATIENT' });
    expect(entry.actor).toEqual({ type: 'SYSTEM', displayName: 'JeevanPath' });
    expect(entry.label).toBe('No ambulance currently available');
  });

  it('returns [] for an emergency with no events and rejects an unknown audience', async () => {
    const e = await emergencyIn('SEARCHING');
    expect(await getTimeline(e._id, { audience: 'PATIENT' })).toEqual([]);
    await expect(getTimeline(e._id, { audience: 'ADMIN' })).rejects.toMatchObject({ statusCode: 400 });
  });
});
