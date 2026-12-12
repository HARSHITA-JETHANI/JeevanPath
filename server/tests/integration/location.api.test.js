import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { EMERGENCY_STATUS as S } from '../../src/config/emergencyStatus.js';
import { Ambulance, Emergency, User } from '../../src/models/index.js';
import { clearAllTimers } from '../../src/services/lifecycle/dispatchTimers.js';
import { createTestApp, loginAs } from '../helpers/app.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { JAIPUR_CENTER, makeAmbulance, makeHospital, makeHospitalStaff } from '../helpers/factories.js';

// Stage 6: live ambulance location and live ETA. Straight-line routing keeps it offline.
const app = createTestApp();
const START = { lat: 26.88, lng: 75.82 }; // ~4.7 km from the pickup
const CLOSER = { lat: 26.9, lng: 75.8 };
const HOSPITAL_AT = { lat: 26.93, lng: 75.79 };

const body = {
  patientName: 'Location Demo',
  phone: '+919812345678',
  category: 'OTHER',
  patientCount: 1,
  pickup: { lat: JAIPUR_CENTER.lat, lng: JAIPUR_CENTER.lng, source: 'MANUAL' },
};

let savedEnv;
beforeAll(connectTestDb);
beforeEach(() => {
  savedEnv = { ROUTING_MODE: env.ROUTING_MODE, LOCATION_MIN_INTERVAL_SECONDS: env.LOCATION_MIN_INTERVAL_SECONDS };
  env.ROUTING_MODE = 'straight_line';
  env.LOCATION_MIN_INTERVAL_SECONDS = 0;
});
afterEach(async () => {
  clearAllTimers();
  Object.assign(env, savedEnv);
  await clearTestDb();
});
afterAll(closeTestDb);

async function driverWithAmbulance(overrides = {}) {
  const ambulance = await makeAmbulance({ at: START, ...overrides });
  const agent = await loginAs(await User.findById(ambulance.driver), undefined, app);
  return { ambulance, agent };
}

const send = (agent, point, source = 'GPS') => agent.post('/api/driver/location').send({ ...point, source });

/** Patient request accepted by the driver (ambulance ON_MISSION). */
async function mission() {
  const d = await driverWithAmbulance();
  const created = await request(app).post('/api/emergencies').send(body);
  const { emergency, trackingToken } = created.body.data;
  const patient = (method, path) =>
    request(app)[method](`/api/emergencies/${emergency.publicId}${path}`).set('X-Tracking-Token', trackingToken);
  expect((await patient('post', '/select-ambulance').send({ ambulanceId: String(d.ambulance._id) })).status).toBe(200);
  const id = String((await Emergency.findOne({ publicId: emergency.publicId }))._id);
  expect((await d.agent.post(`/api/driver/emergencies/${id}/accept`).send({})).status).toBe(200);
  return { ...d, id, patient };
}

describe('driver location updates', () => {
  it('stores the position and its source while available (no ETA without a mission)', async () => {
    const { ambulance, agent } = await driverWithAmbulance();
    const res = await send(agent, CLOSER, 'SIMULATED');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ accepted: true, location: CLOSER, locationSource: 'SIMULATED', eta: null });

    const saved = await Ambulance.findById(ambulance._id);
    expect(saved.location.coordinates).toEqual([CLOSER.lng, CLOSER.lat]);
    expect(saved.locationSource).toBe('SIMULATED');
  });

  it('ignores an update that comes too soon after the previous one', async () => {
    env.LOCATION_MIN_INTERVAL_SECONDS = 3;
    const { ambulance, agent } = await driverWithAmbulance({ minutesSinceUpdate: 1 });
    expect((await send(agent, CLOSER)).body.data.accepted).toBe(true);

    const again = await send(agent, START);
    expect(again.status).toBe(200);
    expect(again.body.data).toEqual({ accepted: false, reason: 'TOO_SOON' });
    expect((await Ambulance.findById(ambulance._id)).location.coordinates).toEqual([CLOSER.lng, CLOSER.lat]);
  });

  it('refuses points outside Jaipur (422) and malformed bodies (400)', async () => {
    const { agent } = await driverWithAmbulance();
    const delhi = await send(agent, { lat: 28.61, lng: 77.21 });
    expect(delhi.status).toBe(422);
    expect(delhi.body.error.code).toBe('OUTSIDE_SERVICE_AREA');

    expect((await agent.post('/api/driver/location').send({ lat: '26.9', lng: 75.8, source: 'GPS' })).status).toBe(400);
    expect((await agent.post('/api/driver/location').send({ ...CLOSER, source: 'TELEPORT' })).status).toBe(400);
    expect((await agent.post('/api/driver/location').send({ ...CLOSER })).status).toBe(400);
  });

  it('is for drivers only', async () => {
    const hospital = await makeHospital();
    const staff = await loginAs(await makeHospitalStaff(hospital), undefined, app);
    expect((await send(staff, CLOSER)).status).toBe(403);
    expect((await request(app).post('/api/driver/location').send({ ...CLOSER, source: 'GPS' })).status).toBe(401);
  });
});

describe('live ETA during a mission', () => {
  it('calculates the ETA to the pickup, shows it to the patient and driver, and reuses it within the refresh window', async () => {
    const m = await mission();
    const first = await send(m.agent, START);
    expect(first.body.data.eta).toMatchObject({ target: 'PICKUP', method: 'STRAIGHT_LINE_ESTIMATE' });
    expect(first.body.data.eta.minutes).toBeGreaterThan(0);
    const computedAt = (await Emergency.findById(m.id)).eta.computedAt.getTime();

    // Within ETA_REFRESH_SECONDS: no new routing call, the stored ETA is reused.
    const second = await send(m.agent, CLOSER);
    expect((await Emergency.findById(m.id)).eta.computedAt.getTime()).toBe(computedAt);
    expect(second.body.data.eta.minutes).toBe(first.body.data.eta.minutes);

    // Older than the refresh window: recalculated from the new (closer) position.
    await Emergency.updateOne({ _id: m.id }, { $set: { 'eta.computedAt': new Date(Date.now() - (env.ETA_REFRESH_SECONDS + 1) * 1000) } });
    const third = await send(m.agent, CLOSER);
    expect(third.body.data.eta.minutes).toBeLessThan(first.body.data.eta.minutes);

    expect((await m.patient('get', '')).body.data.emergency.eta).toMatchObject({ target: 'PICKUP', minutes: third.body.data.eta.minutes });
    expect((await m.agent.get('/api/driver/dashboard')).body.data.mission.eta.target).toBe('PICKUP');
  });

  it('hides the pickup ETA once arrived, then gives the hospital ETA to patient and hospital', async () => {
    const m = await mission();
    const hospital = await makeHospital({ at: HOSPITAL_AT });
    const staff = await loginAs(await makeHospitalStaff(hospital), undefined, app);
    await send(m.agent, START);

    const step = (status) => m.agent.post(`/api/driver/emergencies/${m.id}/status`).send({ status });
    await step(S.EN_ROUTE_TO_PICKUP);
    await step(S.AT_PICKUP);
    expect((await m.patient('get', '')).body.data.emergency.eta).toBeNull(); // pickup ETA no longer relevant

    await m.agent.get(`/api/driver/emergencies/${m.id}/hospital-options`); // the hospital was added after accept: refresh the list
    expect((await m.agent.post(`/api/driver/emergencies/${m.id}/hospital`).send({ hospitalId: String(hospital._id) })).status).toBe(200);
    await staff.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({});
    await step(S.PATIENT_ONBOARD);

    const res = await send(m.agent, JAIPUR_CENTER);
    expect(res.body.data.eta.target).toBe('HOSPITAL');
    expect((await m.patient('get', '')).body.data.emergency.eta.target).toBe('HOSPITAL');
    expect((await staff.get('/api/hospital/dashboard')).body.data.active[0].eta).toMatchObject({ target: 'HOSPITAL' });
  });
});
