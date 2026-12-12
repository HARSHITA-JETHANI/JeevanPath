import cookieParser from 'cookie-parser';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { errorHandler, notFoundHandler } from '../../src/middleware/errorHandler.js';
import apiRoutes from '../../src/routes/index.js';
import timelineRoutes from '../../src/routes/timeline.routes.js';
import { EVENT_TYPES, recordEmergencyCreated, recordEmergencyEvent, transitionEmergency } from '../../src/services/timeline/index.js';
import { loginAs } from '../helpers/app.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { makeEmergency, makeHospital, makeHospitalStaff, makeUser, TEST_PASSWORD } from '../helpers/factories.js';

const { ObjectId } = mongoose.Types;

let app;
beforeAll(async () => {
  await connectTestDb();
  app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', apiRoutes);
  app.use('/api', timelineRoutes);
  app.use(notFoundHandler);
  app.use(errorHandler);
});
afterEach(clearTestDb);
afterAll(closeTestDb);

const expectNoUserId = (res) => expect(JSON.stringify(res.body)).not.toContain('userId');

/** An ACCEPTED emergency assigned to `driver`, with `hospital` ACKNOWLEDGED, and a short history. */
async function scenario({ driver, hospital }) {
  const { emergency, trackingToken } = await makeEmergency({
    status: 'AMBULANCE_REQUESTED',
    currentRequest: {
      attemptId: new ObjectId(),
      ambulance: new ObjectId(),
      driver: driver._id,
      round: 1,
      requestedAt: new Date(),
      expiresAt: new Date(Date.now() + 120_000),
    },
  });
  const patient = { type: 'PATIENT', userId: null, displayName: emergency.patientName };
  const driverActor = { type: 'DRIVER', userId: driver._id, displayName: driver.name };
  await recordEmergencyCreated({ emergency: { _id: emergency._id, status: 'SEARCHING' }, actor: patient });
  await transitionEmergency({
    emergencyId: emergency._id,
    to: 'ACCEPTED',
    actor: driverActor,
    update: {
      $set: {
        driver: driver._id,
        currentRequest: null,
        hospitalAssignment: { hospital: hospital._id, bedType: 'icu', status: 'ACKNOWLEDGED', requestedAt: new Date() },
      },
    },
    eventData: { etaSeconds: 420 },
  });
  await recordEmergencyEvent({ emergencyId: emergency._id, type: EVENT_TYPES.HOSPITAL_SELECTED, actor: driverActor, data: { rank: 1 } });
  return { emergency, trackingToken };
}

async function setup() {
  const driver = await makeUser({ name: 'Ramesh Kumar' });
  const hospital = await makeHospital();
  const { emergency, trackingToken } = await scenario({ driver, hospital });
  return { driver, hospital, emergency, trackingToken };
}

describe('GET /api/emergencies/:publicId/timeline (patient)', () => {
  it('returns the patient timeline with the right tracking token', async () => {
    const { emergency, trackingToken, driver } = await setup();
    const res = await request(app).get(`/api/emergencies/${emergency.publicId}/timeline`).set('X-Tracking-Token', trackingToken);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ publicId: emergency.publicId, status: 'ACCEPTED', statusLabel: 'Ambulance assigned' });
    expect(res.body.data.timeline.map((t) => t.type)).toEqual(['CREATED', 'STATUS_CHANGED', 'HOSPITAL_SELECTED']);
    expect(res.body.data.timeline.map((t) => t.actor.displayName)).toEqual(['You', 'Ambulance driver', 'Ambulance driver']);
    for (const entry of res.body.data.timeline) expect(entry).not.toHaveProperty('data');
    expect(JSON.stringify(res.body)).not.toContain(driver.name);
    expect(JSON.stringify(res.body)).not.toContain(String(driver._id));
    expectNoUserId(res);
  });

  it('answers 404 for a wrong or missing token', async () => {
    const { emergency } = await setup();
    const wrong = await request(app).get(`/api/emergencies/${emergency.publicId}/timeline`).set('X-Tracking-Token', 'not-the-token');
    expect(wrong.status).toBe(404);
    expect(wrong.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
    const missing = await request(app).get(`/api/emergencies/${emergency.publicId}/timeline`);
    expect(missing.status).toBe(404);
  });

  it('answers 400 for a malformed publicId', async () => {
    const res = await request(app).get('/api/emergencies/abc/timeline').set('X-Tracking-Token', 'x');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toEqual(['params.publicId']);
  });
});

describe('GET /api/driver/emergencies/:id/timeline', () => {
  it('lets the assigned driver see the full timeline', async () => {
    const { driver, emergency } = await setup();
    const agent = await loginAs(driver, TEST_PASSWORD, app);
    const res = await agent.get(`/api/driver/emergencies/${emergency._id}/timeline`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ publicId: emergency.publicId, status: 'ACCEPTED' });
    const [, accepted, selected] = res.body.data.timeline;
    expect(accepted).toMatchObject({ actor: { type: 'DRIVER', displayName: 'Ramesh Kumar' }, data: { etaSeconds: 420 } });
    expect(selected.data).toEqual({ rank: 1 });
    expectNoUserId(res);
  });

  it('lets the driver currently being asked (currentRequest.driver) see it', async () => {
    const asked = await makeUser();
    const { emergency } = await makeEmergency({
      status: 'AMBULANCE_REQUESTED',
      currentRequest: {
        attemptId: new ObjectId(),
        ambulance: new ObjectId(),
        driver: asked._id,
        round: 1,
        requestedAt: new Date(),
        expiresAt: new Date(Date.now() + 120_000),
      },
    });
    const agent = await loginAs(asked, TEST_PASSWORD, app);
    const res = await agent.get(`/api/driver/emergencies/${emergency._id}/timeline`);
    expect(res.status).toBe(200);
    expect(res.body.data.timeline).toEqual([]);
  });

  it('answers 404 to another driver and for an unknown id', async () => {
    const { emergency } = await setup();
    const other = await makeUser();
    const agent = await loginAs(other, TEST_PASSWORD, app);
    const res = await agent.get(`/api/driver/emergencies/${emergency._id}/timeline`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expectNoUserId(res);

    const unknown = await agent.get(`/api/driver/emergencies/${new ObjectId()}/timeline`);
    expect(unknown.status).toBe(404);
  });

  it('answers 400 for a malformed id', async () => {
    const driver = await makeUser();
    const agent = await loginAs(driver, TEST_PASSWORD, app);
    const res = await agent.get('/api/driver/emergencies/not-an-id/timeline');
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toEqual(['params.id']);
  });

  it('answers 401 without a login', async () => {
    const { emergency } = await setup();
    const res = await request(app).get(`/api/driver/emergencies/${emergency._id}/timeline`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('answers 403 to hospital staff', async () => {
    const { emergency, hospital } = await setup();
    const staff = await makeHospitalStaff(hospital);
    const agent = await loginAs(staff, TEST_PASSWORD, app);
    const res = await agent.get(`/api/driver/emergencies/${emergency._id}/timeline`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('GET /api/hospital/emergencies/:id/timeline', () => {
  it('lets staff of the assigned hospital see the full timeline', async () => {
    const { emergency, hospital } = await setup();
    const staff = await makeHospitalStaff(hospital);
    const agent = await loginAs(staff, TEST_PASSWORD, app);
    const res = await agent.get(`/api/hospital/emergencies/${emergency._id}/timeline`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ publicId: emergency.publicId, status: 'ACCEPTED', statusLabel: 'Ambulance assigned' });
    expect(res.body.data.timeline).toHaveLength(3);
    expect(res.body.data.timeline[1].data).toEqual({ etaSeconds: 420 });
    expectNoUserId(res);
  });

  it("answers 404 to another hospital's staff", async () => {
    const { emergency } = await setup();
    const otherStaff = await makeHospitalStaff(await makeHospital());
    const agent = await loginAs(otherStaff, TEST_PASSWORD, app);
    const res = await agent.get(`/api/hospital/emergencies/${emergency._id}/timeline`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expectNoUserId(res);
  });

  it('answers 403 to a driver and 401 without a login', async () => {
    const { emergency, driver } = await setup();
    const agent = await loginAs(driver, TEST_PASSWORD, app);
    expect((await agent.get(`/api/hospital/emergencies/${emergency._id}/timeline`)).status).toBe(403);
    expect((await request(app).get(`/api/hospital/emergencies/${emergency._id}/timeline`)).status).toBe(401);
  });
});
