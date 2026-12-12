import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { AMBULANCE_STATUS } from '../../src/config/constants.js';
import { EMERGENCY_STATUS as S } from '../../src/config/emergencyStatus.js';
import { Ambulance, Emergency, EmergencyEvent, User } from '../../src/models/index.js';
import { expireRequest, recoverDispatch } from '../../src/services/lifecycle/dispatchService.js';
import { clearAllTimers, hasTimer } from '../../src/services/lifecycle/dispatchTimers.js';
import { createTestApp, loginAs } from '../helpers/app.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { JAIPUR_CENTER, makeAmbulance, makeHospital, makeHospitalStaff } from '../helpers/factories.js';

// Straight-line routing keeps ranking predictable: nearest first.
const app = createTestApp();
const NEAR = { lat: 26.9, lng: 75.81 }; // ~2.6 km
const MID = { lat: 26.9115, lng: 75.7432 }; // ~4.4 km
const FAR = { lat: 26.8549, lng: 75.8243 }; // ~7.4 km

const body = {
  patientName: 'Dispatch Demo',
  phone: '+919812345678',
  category: 'OTHER',
  patientCount: 1,
  pickup: { lat: JAIPUR_CENTER.lat, lng: JAIPUR_CENTER.lng, source: 'MANUAL' },
};

let savedEnv;
beforeAll(connectTestDb);
beforeEach(() => {
  savedEnv = { ROUTING_MODE: env.ROUTING_MODE };
  env.ROUTING_MODE = 'straight_line';
});
afterEach(async () => {
  clearAllTimers();
  Object.assign(env, savedEnv);
  await clearTestDb();
});
afterAll(closeTestDb);

/** Three free ambulances (near, mid, far) with logged-in driver agents. */
async function fleet() {
  const ambulances = [await makeAmbulance({ at: NEAR }), await makeAmbulance({ at: MID }), await makeAmbulance({ at: FAR })];
  const drivers = await Promise.all(ambulances.map((a) => User.findById(a.driver)));
  const agents = await Promise.all(drivers.map((d) => loginAs(d, undefined, app)));
  return { ambulances, drivers, agents };
}

async function createEmergency() {
  const res = await request(app).post('/api/emergencies').send(body);
  expect(res.status).toBe(201);
  const { emergency, trackingToken } = res.body.data;
  const doc = await Emergency.findOne({ publicId: emergency.publicId });
  const patient = (method, path) =>
    request(app)[method](`/api/emergencies/${emergency.publicId}${path}`).set('X-Tracking-Token', trackingToken);
  return { publicId: emergency.publicId, id: String(doc._id), patient };
}

const statusOf = async (id) => (await Emergency.findById(id)).status;
const ambulanceStatus = async (amb) => (await Ambulance.findById(amb._id)).status;

async function selectFirst(e, ambulance) {
  const res = await e.patient('post', '/select-ambulance').send({ ambulanceId: String(ambulance._id) });
  expect(res.status).toBe(200);
  return res;
}

describe('patient selects an ambulance', () => {
  it('reserves the ambulance, stores a 2-minute deadline and arms the timer', async () => {
    const { ambulances } = await fleet();
    const e = await createEmergency();

    const before = Date.now();
    const res = await selectFirst(e, ambulances[1]);

    const view = res.body.data.emergency;
    expect(view.status).toBe(S.AMBULANCE_REQUESTED);
    expect(view.request.ambulance.registrationNumber).toBe(ambulances[1].registrationNumber);
    const expiresAt = new Date(view.request.expiresAt).getTime();
    expect(expiresAt - before).toBeGreaterThanOrEqual(env.DRIVER_RESPONSE_SECONDS * 1000 - 50);
    expect(expiresAt - before).toBeLessThan(env.DRIVER_RESPONSE_SECONDS * 1000 + 5000);
    expect(await ambulanceStatus(ambulances[1])).toBe(AMBULANCE_STATUS.REQUESTED);
    expect(hasTimer(e.id)).toBe(true);
  });

  it('refuses an ambulance that is not a current option', async () => {
    const { ambulances } = await fleet();
    await Ambulance.updateOne({ _id: ambulances[0]._id }, { status: AMBULANCE_STATUS.ON_MISSION });
    const e = await createEmergency();

    const res = await e.patient('post', '/select-ambulance').send({ ambulanceId: String(ambulances[0]._id) });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('AMBULANCE_UNAVAILABLE');
    expect(await statusOf(e.id)).toBe(S.SEARCHING);
  });

  it('rejects a malformed ambulance id (request schema)', async () => {
    await fleet();
    const e = await createEmergency();
    const res = await e.patient('post', '/select-ambulance').send({ ambulanceId: 'abc' });
    expect(res.status).toBe(400);
  });
});

describe('driver answers', () => {
  it('accept within the deadline assigns the ambulance and shares contact details', async () => {
    const { ambulances, drivers, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);

    const pending = await agents[0].get('/api/driver/dashboard');
    expect(pending.body.data.request).toMatchObject({ publicId: e.publicId, categoryLabel: expect.any(String) });
    expect(JSON.stringify(pending.body.data.request)).not.toMatch(/Dispatch Demo|9812345678/); // no patient details yet

    const res = await agents[0].post(`/api/driver/emergencies/${e.id}/accept`);

    expect(res.status).toBe(200);
    expect(res.body.data.mission).toMatchObject({ status: S.ACCEPTED, patientName: 'Dispatch Demo', patientPhone: '+919812345678' });
    expect(res.body.data.mission.nextSteps.map((s) => s.status)).toEqual([S.EN_ROUTE_TO_PICKUP]);
    expect(await ambulanceStatus(ambulances[0])).toBe(AMBULANCE_STATUS.ON_MISSION);
    expect(hasTimer(e.id)).toBe(false);

    const view = (await e.patient('get', '')).body.data.emergency;
    expect(view.assigned).toMatchObject({ ambulance: { registrationNumber: ambulances[0].registrationNumber }, driver: { name: drivers[0].name } });
  });

  it('a late accept gets 409 REQUEST_EXPIRED even before the timer fires', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);
    await Emergency.updateOne({ _id: e.id }, { $set: { 'currentRequest.expiresAt': new Date(Date.now() - 1000) } });

    const res = await agents[0].post(`/api/driver/emergencies/${e.id}/accept`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('REQUEST_EXPIRED');
    expect(await statusOf(e.id)).toBe(S.AMBULANCE_REQUESTED);
    expect(await ambulanceStatus(ambulances[0])).toBe(AMBULANCE_STATUS.REQUESTED);
  });

  it('another driver cannot accept someone else\'s request', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);

    const res = await agents[1].post(`/api/driver/emergencies/${e.id}/accept`);
    expect(res.status).toBe(404);
    expect(await statusOf(e.id)).toBe(S.AMBULANCE_REQUESTED);
  });

  it('decline releases the ambulance and automatically asks the next best one', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);

    const res = await agents[0].post(`/api/driver/emergencies/${e.id}/decline`);

    expect(res.status).toBe(200);
    const doc = await Emergency.findById(e.id);
    expect(doc.status).toBe(S.AMBULANCE_REQUESTED);
    expect(String(doc.currentRequest.ambulance)).toBe(String(ambulances[1]._id));
    expect(doc.dispatchAttempts.map((a) => a.outcome)).toEqual(['DECLINED']);
    expect(await ambulanceStatus(ambulances[0])).toBe(AMBULANCE_STATUS.AVAILABLE);
    expect(await ambulanceStatus(ambulances[1])).toBe(AMBULANCE_STATUS.REQUESTED);
  });

  it('when every ambulance declines the patient is told no ambulance is available', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);

    for (const agent of agents) {
      expect((await agent.post(`/api/driver/emergencies/${e.id}/decline`)).status).toBe(200);
    }

    expect(await statusOf(e.id)).toBe(S.NO_AMBULANCE_AVAILABLE);
    for (const amb of ambulances) expect(await ambulanceStatus(amb)).toBe(AMBULANCE_STATUS.AVAILABLE);
    const view = (await e.patient('get', '')).body.data.emergency;
    expect(view.attemptsThisRound).toBe(3);
  });
});

describe('2-minute timeout', () => {
  it('expiry after the deadline asks the next ambulance; a repeat call is a no-op', async () => {
    const { ambulances } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);
    const { attemptId } = (await Emergency.findById(e.id)).currentRequest;
    await Emergency.updateOne({ _id: e.id }, { $set: { 'currentRequest.expiresAt': new Date(Date.now() - 1) } });

    expect(await expireRequest(e.id, attemptId)).toBe(true);
    const doc = await Emergency.findById(e.id);
    expect(doc.dispatchAttempts.map((a) => a.outcome)).toEqual(['EXPIRED']);
    expect(String(doc.currentRequest.ambulance)).toBe(String(ambulances[1]._id));
    expect(await ambulanceStatus(ambulances[0])).toBe(AMBULANCE_STATUS.AVAILABLE);

    expect(await expireRequest(e.id, attemptId)).toBe(false);
  });

  it('expiry does nothing once the driver has accepted', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);
    const { attemptId } = (await Emergency.findById(e.id)).currentRequest;
    await agents[0].post(`/api/driver/emergencies/${e.id}/accept`);

    expect(await expireRequest(e.id, attemptId)).toBe(false);
    expect(await statusOf(e.id)).toBe(S.ACCEPTED);
  });
});

describe('patient cancels and searches again', () => {
  it('cancel while a driver is being asked frees the ambulance', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);

    const res = await e.patient('post', '/cancel').send({ reason: 'Took a taxi' });

    expect(res.status).toBe(200);
    expect(res.body.data.emergency.status).toBe(S.CANCELLED);
    expect(await ambulanceStatus(ambulances[0])).toBe(AMBULANCE_STATUS.AVAILABLE);
    expect(hasTimer(e.id)).toBe(false);
    expect((await agents[0].post(`/api/driver/emergencies/${e.id}/accept`)).status).toBe(404);
  });

  it('cancel after acceptance frees the ambulance; after pickup it is refused', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);
    await agents[0].post(`/api/driver/emergencies/${e.id}/accept`);

    expect((await e.patient('post', '/cancel').send({})).status).toBe(200);
    expect(await ambulanceStatus(ambulances[0])).toBe(AMBULANCE_STATUS.AVAILABLE);

    const e2 = await createEmergency();
    await selectFirst(e2, ambulances[0]);
    await agents[0].post(`/api/driver/emergencies/${e2.id}/accept`);
    for (const step of [S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP, S.PATIENT_ONBOARD]) {
      expect((await agents[0].post(`/api/driver/emergencies/${e2.id}/status`).send({ status: step })).status).toBe(200);
    }
    const refused = await e2.patient('post', '/cancel').send({});
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('CANNOT_CANCEL');
  });

  it('search again starts a new round where earlier ambulances are offered again', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);
    for (const agent of agents) await agent.post(`/api/driver/emergencies/${e.id}/decline`);
    expect((await e.patient('get', '/ambulance-options')).body.data.options).toEqual([]);

    const res = await e.patient('post', '/search-again');

    expect(res.status).toBe(200);
    expect(res.body.data.emergency).toMatchObject({ status: S.SEARCHING, dispatchRound: 2, attemptsThisRound: 0 });
    expect((await e.patient('get', '/ambulance-options')).body.data.options).toHaveLength(3);
  });

  it('accept and cancel at the same moment: the final status and the ambulance always agree', async () => {
    for (let i = 0; i < 3; i += 1) {
      const { ambulances, agents } = await fleet();
      const e = await createEmergency();
      await selectFirst(e, ambulances[0]);

      const [accept, cancel] = await Promise.all([
        agents[0].post(`/api/driver/emergencies/${e.id}/accept`),
        e.patient('post', '/cancel').send({}),
      ]);

      // Usually exactly one wins. Both can succeed only in the order accept -> cancel (a patient may cancel an
      // accepted request); then the request must end CANCELLED and the ambulance must be free again.
      const wins = [accept.status, cancel.status].filter((s) => s === 200).length;
      expect(wins).toBeGreaterThanOrEqual(1);
      const status = await statusOf(e.id);
      if (wins === 2) expect(status).toBe(S.CANCELLED);
      expect(await ambulanceStatus(ambulances[0])).toBe(
        status === S.ACCEPTED ? AMBULANCE_STATUS.ON_MISSION : AMBULANCE_STATUS.AVAILABLE,
      );
      await clearTestDb();
    }
  });
});

describe('driver mission and availability', () => {
  it('moves step by step and cannot skip steps or leave for hospital without one', async () => {
    const { ambulances, agents } = await fleet();
    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);
    await agents[0].post(`/api/driver/emergencies/${e.id}/accept`);
    const step = (status) => agents[0].post(`/api/driver/emergencies/${e.id}/status`).send({ status });

    const skip = await step(S.AT_PICKUP);
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe('INVALID_TRANSITION');

    expect((await step(S.EN_ROUTE_TO_PICKUP)).status).toBe(200);
    expect((await step(S.AT_PICKUP)).status).toBe(200);
    expect((await step(S.PATIENT_ONBOARD)).status).toBe(200);
    const noHospital = await step(S.EN_ROUTE_TO_HOSPITAL);
    expect(noHospital.status).toBe(409);
    expect(noHospital.body.error.code).toBe('HOSPITAL_NOT_ACKNOWLEDGED');

    const otherDriver = await agents[1].post(`/api/driver/emergencies/${e.id}/status`).send({ status: S.AT_HOSPITAL });
    expect(otherDriver.status).toBe(404);

    const events = await EmergencyEvent.find({ emergency: e.id }).sort({ createdAt: 1, _id: 1 });
    expect(events.map((ev) => ev.toStatus)).toEqual([
      S.SEARCHING,
      S.AMBULANCE_REQUESTED,
      S.ACCEPTED,
      S.EN_ROUTE_TO_PICKUP,
      S.AT_PICKUP,
      S.PATIENT_ONBOARD,
    ]);
  });

  it('availability toggles only when not busy', async () => {
    const { ambulances, agents } = await fleet();
    const off = await agents[0].patch('/api/driver/availability').send({ available: false });
    expect(off.status).toBe(200);
    expect(off.body.data.ambulance.status).toBe(AMBULANCE_STATUS.OFFLINE);
    expect((await agents[0].patch('/api/driver/availability').send({ available: true })).body.data.ambulance.status).toBe(
      AMBULANCE_STATUS.AVAILABLE,
    );

    const e = await createEmergency();
    await selectFirst(e, ambulances[0]);
    const busy = await agents[0].patch('/api/driver/availability').send({ available: false });
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe('BUSY');
  });

  it('driver routes need a driver login', async () => {
    const hospital = await makeHospital();
    const staff = await loginAs(await makeHospitalStaff(hospital), undefined, app);
    expect((await request(app).get('/api/driver/dashboard')).status).toBe(401);
    expect((await staff.get('/api/driver/dashboard')).status).toBe(403);
  });
});

describe('startup recovery', () => {
  it('expires overdue requests, re-arms the rest and frees stuck ambulances', async () => {
    const { ambulances } = await fleet();
    const overdue = await createEmergency();
    await selectFirst(overdue, ambulances[0]);
    await Emergency.updateOne({ _id: overdue.id }, { $set: { 'currentRequest.expiresAt': new Date(Date.now() - 1000) } });
    const waiting = await createEmergency();
    await selectFirst(waiting, ambulances[2]);
    const stuck = await makeAmbulance({ at: FAR, status: AMBULANCE_STATUS.REQUESTED });
    clearAllTimers(); // simulate a restart: timers are gone, the database is not

    const summary = await recoverDispatch();

    expect(summary).toMatchObject({ expired: 1, rearmed: 1, released: 1 });
    expect(hasTimer(waiting.id)).toBe(true);
    const doc = await Emergency.findById(overdue.id);
    expect(doc.dispatchAttempts.map((a) => a.outcome)).toEqual(['EXPIRED']);
    expect(String(doc.currentRequest.ambulance)).toBe(String(ambulances[1]._id));
    expect(await ambulanceStatus(stuck)).toBe(AMBULANCE_STATUS.AVAILABLE);
  });
});
