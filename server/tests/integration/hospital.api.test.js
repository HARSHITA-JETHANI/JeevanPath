import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { AMBULANCE_STATUS, HOSPITAL_ASSIGNMENT_STATUS as H } from '../../src/config/constants.js';
import { EMERGENCY_STATUS as S } from '../../src/config/emergencyStatus.js';
import { Ambulance, Emergency, EmergencyEvent, Hospital, User } from '../../src/models/index.js';
import { clearAllTimers } from '../../src/services/lifecycle/dispatchTimers.js';
import { createTestApp, loginAs } from '../helpers/app.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { JAIPUR_CENTER, makeAmbulance, makeHospital, makeHospitalStaff } from '../helpers/factories.js';

// Stage 5: hospital recommendations, the driver's choice, acknowledge/reject with bed reservation, handover.
// Straight-line routing keeps it offline and predictable.
const app = createTestApp();
const AMBULANCE_AT = { lat: 26.9, lng: 75.81 };
const HOSPITAL_SPOTS = [
  { lat: 26.905, lng: 75.805 },
  { lat: 26.92, lng: 75.8 },
  { lat: 26.93, lng: 75.79 },
  { lat: 26.95, lng: 75.82 },
];

const body = {
  patientName: 'Hospital Demo',
  phone: '+919812345678',
  category: 'OTHER', // needs GENERAL_EMERGENCY and an emergency bed (factory default)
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

const makeHospitals = (count, extra = {}) =>
  Promise.all(HOSPITAL_SPOTS.slice(0, count).map((at) => makeHospital({ at, ...extra })));

const staffFor = async (hospital) => loginAs(await makeHospitalStaff(hospital), undefined, app);
const freeBeds = async (hospital, type = 'emergency') => (await Hospital.findById(hospital._id)).beds[type].available;
const load = (id) => Emergency.findById(id).lean();

/** A patient request accepted by a driver (recommendations are generated during accept). */
async function acceptedMission() {
  const ambulance = await makeAmbulance({ at: AMBULANCE_AT });
  const driver = await loginAs(await User.findById(ambulance.driver), undefined, app);
  const created = await request(app).post('/api/emergencies').send(body);
  expect(created.status).toBe(201);
  const { emergency, trackingToken } = created.body.data;
  const patient = (method, path) =>
    request(app)[method](`/api/emergencies/${emergency.publicId}${path}`).set('X-Tracking-Token', trackingToken);

  expect((await patient('post', '/select-ambulance').send({ ambulanceId: String(ambulance._id) })).status).toBe(200);
  const id = String((await Emergency.findOne({ publicId: emergency.publicId }))._id);
  expect((await driver.post(`/api/driver/emergencies/${id}/accept`).send({})).status).toBe(200);
  return { id, publicId: emergency.publicId, patient, driver, ambulance };
}

const choose = (m, hospital) => m.driver.post(`/api/driver/emergencies/${m.id}/hospital`).send({ hospitalId: String(hospital._id) });
const step = (m, status) => m.driver.post(`/api/driver/emergencies/${m.id}/status`).send({ status });
const eventTypes = async (id) => (await EmergencyEvent.find({ emergency: id }).sort({ createdAt: 1, _id: 1 })).map((e) => e.type);

describe('recommendations', () => {
  it('stores the top 3 suitable hospitals when the driver accepts (never padded)', async () => {
    const hospitals = await makeHospitals(4);
    await makeHospital({ at: HOSPITAL_SPOTS[0], beds: { emergency: { total: 10, available: 0 } } }); // no beds
    const m = await acceptedMission();

    const stored = (await load(m.id)).hospitalRecommendations;
    expect(stored.items).toHaveLength(3);
    expect(stored.items.map((i) => i.rank)).toEqual([1, 2, 3]);

    const res = await m.driver.get(`/api/driver/emergencies/${m.id}/hospital-options`);
    expect(res.status).toBe(200);
    expect(res.body.data.hospitals).toHaveLength(3);
    expect(res.body.data.hospitals[0].hospitalId).toBe(String(hospitals[0]._id)); // nearest
    expect(res.body.data.hospitals[0].reasons.some((r) => r.includes('estimated'))).toBe(true);
  });

  it('returns only the suitable ones when fewer than 3 fit', async () => {
    await makeHospitals(1);
    const m = await acceptedMission();
    const res = await m.driver.get(`/api/driver/emergencies/${m.id}/hospital-options`);
    expect(res.body.data.hospitals).toHaveLength(1);
  });

  it('is only for the driver of the mission', async () => {
    await makeHospitals(1);
    const m = await acceptedMission();
    const other = await makeAmbulance({ at: AMBULANCE_AT });
    const otherDriver = await loginAs(await User.findById(other.driver), undefined, app);
    expect((await otherDriver.get(`/api/driver/emergencies/${m.id}/hospital-options`)).status).toBe(404);
  });
});

describe('full hospital flow', () => {
  it('choose -> acknowledge (bed reserved) -> drive -> handover completes the mission', async () => {
    const [hospital] = await makeHospitals(1);
    const staff = await staffFor(hospital);
    const m = await acceptedMission();

    const chosen = await choose(m, hospital);
    expect(chosen.status).toBe(200);
    expect(chosen.body.data.mission.hospitalAssignment.status).toBe(H.AWAITING_ACK);
    expect(chosen.body.data.mission.canChooseHospital).toBe(false);

    // Patient sees where they are going; the hospital sees the case without the patient's identity yet.
    expect((await m.patient('get', '')).body.data.emergency.hospital).toMatchObject({ name: hospital.name, status: H.AWAITING_ACK });
    const before = (await staff.get('/api/hospital/dashboard')).body.data;
    expect(before.incoming).toHaveLength(1);
    expect(before.incoming[0].patientName).toBeNull();
    expect(before.incoming[0].patientPhone).toBeNull();
    expect(before.incoming[0].ambulance.registrationNumber).toBe(m.ambulance.registrationNumber);

    // Cannot leave for the hospital before it acknowledges (and the button is hidden).
    for (const s of [S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP, S.PATIENT_ONBOARD]) expect((await step(m, s)).status).toBe(200);
    const onboard = (await m.driver.get('/api/driver/dashboard')).body.data.mission;
    expect(onboard.nextSteps.map((s) => s.status)).not.toContain(S.EN_ROUTE_TO_HOSPITAL);
    expect((await step(m, S.EN_ROUTE_TO_HOSPITAL)).body.error.code).toBe('HOSPITAL_NOT_ACKNOWLEDGED');

    const ack = await staff.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({});
    expect(ack.status).toBe(200);
    expect(ack.body.data.active[0].patientName).toBe(body.patientName);
    expect(await freeBeds(hospital)).toBe(4);
    expect((await load(m.id)).hospitalAssignment).toMatchObject({ status: H.ACKNOWLEDGED, bedReserved: true });

    const ready = (await m.driver.get('/api/driver/dashboard')).body.data.mission;
    expect(ready.nextSteps.map((s) => s.status)).toContain(S.EN_ROUTE_TO_HOSPITAL);
    expect((await step(m, S.EN_ROUTE_TO_HOSPITAL)).status).toBe(200);

    // Completing too early is refused by the status rules.
    expect((await staff.post(`/api/hospital/emergencies/${m.id}/complete`).send({})).body.error.code).toBe('INVALID_TRANSITION');
    expect((await step(m, S.AT_HOSPITAL)).status).toBe(200);
    expect((await staff.get('/api/hospital/dashboard')).body.data.active[0].canComplete).toBe(true);

    const done = await staff.post(`/api/hospital/emergencies/${m.id}/complete`).send({});
    expect(done.status).toBe(200);
    expect(done.body.data.recent[0]).toMatchObject({ publicId: m.publicId, status: S.COMPLETED });
    const final = await load(m.id);
    expect(final.status).toBe(S.COMPLETED);
    expect(final.hospitalAssignment.status).toBe(H.COMPLETED);
    expect(await freeBeds(hospital)).toBe(4); // the patient is in the bed now
    expect((await Ambulance.findById(m.ambulance._id)).status).toBe(AMBULANCE_STATUS.AVAILABLE);
    expect((await m.driver.get('/api/driver/dashboard')).body.data.mission).toBeNull();

    const types = await eventTypes(m.id);
    expect(types).toContain('HOSPITAL_SELECTED');
    expect(types).toContain('HOSPITAL_ACKNOWLEDGED');
    expect(types.at(-1)).toBe('STATUS_CHANGED');
  });
});

describe('driver choice rules', () => {
  it('refuses a hospital that is not in the stored list, and a second choice while one is active', async () => {
    const [a, b] = await makeHospitals(2);
    const outsider = await makeHospital({ at: HOSPITAL_SPOTS[2], specialties: ['CARDIOLOGY'] }); // not suitable for OTHER
    const m = await acceptedMission();

    expect((await choose(m, outsider)).body.error.code).toBe('HOSPITAL_NOT_RECOMMENDED');
    expect((await choose(m, a)).status).toBe(200);
    expect((await choose(m, b)).body.error.code).toBe('HOSPITAL_ALREADY_SELECTED');
  });

  it('re-checks the hospital live: no beds left since the list was made -> 409', async () => {
    const [hospital] = await makeHospitals(1);
    const m = await acceptedMission();
    await Hospital.updateOne({ _id: hospital._id }, { $set: { 'beds.emergency.available': 0 } });

    const res = await choose(m, hospital);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('HOSPITAL_NO_LONGER_SUITABLE');
    expect(res.body.error.details[0].message).toMatch(/emergency bed/);
    expect((await load(m.id)).hospitalAssignment).toBeNull();
  });

  it('withdraw frees the driver to choose again; the hospital can no longer acknowledge', async () => {
    const [a, b] = await makeHospitals(2);
    const staffA = await staffFor(a);
    const m = await acceptedMission();
    await choose(m, a);

    const res = await m.driver.post(`/api/driver/emergencies/${m.id}/hospital/withdraw`).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.mission.hospitalAssignment.status).toBe(H.WITHDRAWN);
    expect(res.body.data.mission.canChooseHospital).toBe(true);
    expect((await staffA.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({})).body.error.code).toBe('NOT_AWAITING_ACK');
    expect(await freeBeds(a)).toBe(5);
    expect((await choose(m, b)).status).toBe(200);
  });
});

describe('hospital answers', () => {
  it('reject: the driver sees the reason, the hospital is excluded and a new list is made', async () => {
    const [a, b] = await makeHospitals(2);
    const staffA = await staffFor(a);
    const m = await acceptedMission();
    await choose(m, a);

    const res = await staffA.post(`/api/hospital/emergencies/${m.id}/reject`).send({ reason: 'CT scanner down (demo)' });
    expect(res.status).toBe(200);
    expect(res.body.data.incoming).toHaveLength(0);

    const doc = await load(m.id);
    expect(doc.hospitalAssignment).toMatchObject({ status: H.REJECTED, rejectionReason: 'CT scanner down (demo)' });
    expect(doc.rejectedHospitals.map(String)).toEqual([String(a._id)]);
    expect(doc.hospitalRecommendations.items.map((i) => String(i.hospital))).toEqual([String(b._id)]);

    const mission = (await m.driver.get('/api/driver/dashboard')).body.data.mission;
    expect(mission.canChooseHospital).toBe(true);
    expect(mission.rejectedHospitalCount).toBe(1);
    expect((await choose(m, a)).body.error.code).toBe('HOSPITAL_NOT_RECOMMENDED');
    expect((await choose(m, b)).status).toBe(200);
    expect(await eventTypes(m.id)).toContain('HOSPITAL_REJECTED');
  });

  it('the last bed goes to exactly one of two ambulances acknowledged at the same time', async () => {
    const [hospital] = await makeHospitals(1, { beds: { emergency: { total: 10, available: 1 } } });
    const staff = await staffFor(hospital);
    const m1 = await acceptedMission();
    const m2 = await acceptedMission();
    expect((await choose(m1, hospital)).status).toBe(200);
    expect((await choose(m2, hospital)).status).toBe(200);

    const results = await Promise.all([m1, m2].map((m) => staff.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({})));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409).body.error.code).toBe('NO_BED_AVAILABLE');
    expect(await freeBeds(hospital)).toBe(0);
  });

  it('staff of another hospital cannot see or answer the case; drivers cannot use hospital routes', async () => {
    const [a] = await makeHospitals(1);
    const outsiderHospital = await makeHospital({ at: HOSPITAL_SPOTS[3], acceptingEmergencies: false });
    const outsider = await staffFor(outsiderHospital);
    const m = await acceptedMission();
    await choose(m, a);

    expect((await outsider.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({})).status).toBe(404);
    expect((await outsider.post(`/api/hospital/emergencies/${m.id}/reject`).send({})).status).toBe(404);
    expect((await outsider.get('/api/hospital/dashboard')).body.data.incoming).toHaveLength(0);
    expect((await m.driver.get('/api/hospital/dashboard')).status).toBe(403);
    expect((await request(app).get('/api/hospital/dashboard')).status).toBe(401);
  });
});

describe('cancellation releases the hospital', () => {
  it('after acknowledgement: the reserved bed is returned once', async () => {
    const [hospital] = await makeHospitals(1);
    const staff = await staffFor(hospital);
    const m = await acceptedMission();
    await choose(m, hospital);
    await staff.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({});
    expect(await freeBeds(hospital)).toBe(4);

    expect((await m.patient('post', '/cancel').send({ reason: 'Feeling better' })).status).toBe(200);
    expect(await freeBeds(hospital)).toBe(5);
    expect((await load(m.id)).hospitalAssignment).toMatchObject({ status: H.RELEASED, bedReserved: false });
    expect(await eventTypes(m.id)).toContain('BED_RELEASED');
  });

  it('while waiting for the hospital: the request is withdrawn from the hospital', async () => {
    const [hospital] = await makeHospitals(1);
    const staff = await staffFor(hospital);
    const m = await acceptedMission();
    await choose(m, hospital);

    await m.patient('post', '/cancel').send({});
    expect((await load(m.id)).hospitalAssignment.status).toBe(H.WITHDRAWN);
    expect((await staff.get('/api/hospital/dashboard')).body.data.incoming).toHaveLength(0);
    expect((await staff.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({})).body.error.code).toBe('NOT_AWAITING_ACK');
    expect(await freeBeds(hospital)).toBe(5);
  });

  it('acknowledge racing a cancel never loses a bed', async () => {
    for (let i = 0; i < 4; i += 1) {
      const [hospital] = await makeHospitals(1);
      const staff = await staffFor(hospital);
      const m = await acceptedMission();
      await choose(m, hospital);

      await Promise.all([staff.post(`/api/hospital/emergencies/${m.id}/acknowledge`).send({}), m.patient('post', '/cancel').send({})]);
      const doc = await load(m.id);
      expect(doc.status).toBe(S.CANCELLED);
      expect(doc.hospitalAssignment.bedReserved).toBe(false);
      expect(await freeBeds(hospital)).toBe(5);
      await clearTestDb();
    }
  });
});

describe('capacity', () => {
  it('staff update free beds and the intake switch; values above the total are refused', async () => {
    const [hospital] = await makeHospitals(1);
    const staff = await staffFor(hospital);

    const ok = await staff.patch('/api/hospital/capacity').send({ beds: { icu: 1, emergency: 7 }, acceptingEmergencies: false });
    expect(ok.status).toBe(200);
    expect(ok.body.data.hospital).toMatchObject({ acceptingEmergencies: false });
    expect(ok.body.data.hospital.beds.icu.available).toBe(1);
    expect(ok.body.data.hospital.beds.emergency.available).toBe(7);

    const tooMany = await staff.patch('/api/hospital/capacity').send({ beds: { icu: 9 } });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.details[0].field).toBe('beds.icu');

    expect((await staff.patch('/api/hospital/capacity').send({ beds: { sofa: 2 } })).status).toBe(400);
    expect((await staff.patch('/api/hospital/capacity').send({ beds: { icu: -1 } })).status).toBe(400);
    expect((await staff.patch('/api/hospital/capacity').send({})).status).toBe(400);
  });
});
