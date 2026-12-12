import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { AMBULANCE_STATUS, DISPATCH_OUTCOME, EQUIPMENT } from '../../src/config/constants.js';
import { EMERGENCY_STATUS } from '../../src/config/emergencyStatus.js';
import { Emergency } from '../../src/models/index.js';
import { hashTrackingToken } from '../../src/services/lifecycle/trackingToken.js';
import { PUBLIC_ID_PATTERN } from '../../src/utils/publicId.js';
import { createTestApp } from '../helpers/app.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { JAIPUR_CENTER, makeAmbulance, makeEmergency } from '../helpers/factories.js';

// Routing uses the straight-line estimate here, so no OSRM mock is needed (the ambulance matching tests cover OSRM).
const app = createTestApp();
const C_SCHEME = { lat: 26.9, lng: 75.81 }; // ~2.6 km from the centre
const VAISHALI_NAGAR = { lat: 26.9115, lng: 75.7432 }; // ~4.4 km
const MALVIYA_NAGAR = { lat: 26.8549, lng: 75.8243 }; // ~7.4 km

const validBody = () => ({
  patientName: 'Asha Demo',
  phone: '+919812345678',
  category: 'CARDIAC',
  patientCount: 1,
  additionalInfo: 'Chest pain for 20 minutes',
  pickup: { lat: JAIPUR_CENTER.lat, lng: JAIPUR_CENTER.lng, address: 'MI Road (demo)', source: 'MANUAL' },
});

const withToken = (req, token) => req.set('X-Tracking-Token', token);

let savedRoutingMode;
beforeAll(connectTestDb);
beforeEach(() => {
  savedRoutingMode = env.ROUTING_MODE;
  env.ROUTING_MODE = 'straight_line';
});
afterEach(async () => {
  env.ROUTING_MODE = savedRoutingMode;
  await clearTestDb();
});
afterAll(closeTestDb);

describe('POST /api/emergencies', () => {
  it('creates a SEARCHING emergency and returns the tracking token once', async () => {
    const res = await request(app).post('/api/emergencies').send(validBody());

    expect(res.status).toBe(201);
    const { emergency, trackingToken, trackingPath } = res.body.data;
    expect(emergency.publicId).toMatch(PUBLIC_ID_PATTERN);
    expect(emergency).toMatchObject({
      status: EMERGENCY_STATUS.SEARCHING,
      category: 'CARDIAC',
      categoryLabel: expect.any(String),
      patientCount: 1,
      pickup: { lat: JAIPUR_CENTER.lat, lng: JAIPUR_CENTER.lng, address: 'MI Road (demo)', source: 'MANUAL' },
    });
    expect(trackingToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(trackingPath).toBe(`/track/${emergency.publicId}#t=${trackingToken}`);
    expect(JSON.stringify(res.body)).not.toMatch(/trackingTokenHash|_id/);

    const stored = await Emergency.findOne({ publicId: emergency.publicId }).select('+trackingTokenHash');
    expect(stored.trackingTokenHash).toBe(hashTrackingToken(trackingToken));
    expect(stored.trackingTokenHash).not.toBe(trackingToken);
  });

  it('ignores fields a patient may not set (status, ambulance, driver, publicId)', async () => {
    const res = await request(app)
      .post('/api/emergencies')
      .send({
        ...validBody(),
        status: EMERGENCY_STATUS.COMPLETED,
        ambulance: new mongoose.Types.ObjectId().toString(),
        driver: new mongoose.Types.ObjectId().toString(),
        publicId: 'JVP-AAAAAA',
        trackingTokenHash: 'a'.repeat(64),
      });

    expect(res.status).toBe(201);
    const stored = await Emergency.findOne({ publicId: res.body.data.emergency.publicId }).select('+trackingTokenHash');
    expect(stored.status).toBe(EMERGENCY_STATUS.SEARCHING);
    expect(stored.ambulance).toBeNull();
    expect(stored.driver).toBeNull();
    expect(stored.publicId).not.toBe('JVP-AAAAAA');
    expect(stored.trackingTokenHash).not.toBe('a'.repeat(64));
  });

  it.each([
    ['missing phone', { phone: undefined }],
    ['badly formatted phone', { phone: '12345' }],
    ['unknown category', { category: 'HEADACHE' }],
    ['too many patients', { patientCount: 50 }],
    ['missing pickup', { pickup: undefined }],
  ])('rejects %s with 400 and saves nothing', async (_label, change) => {
    const res = await request(app)
      .post('/api/emergencies')
      .send({ ...validBody(), ...change });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await Emergency.countDocuments()).toBe(0);
  });

  it('records a CREATED timeline entry the patient can read', async () => {
    const created = await request(app).post('/api/emergencies').send(validBody());
    const { emergency, trackingToken } = created.body.data;

    const res = await withToken(request(app).get(`/api/emergencies/${emergency.publicId}/timeline`), trackingToken);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ publicId: emergency.publicId, status: EMERGENCY_STATUS.SEARCHING });
    expect(res.body.data.timeline).toEqual([
      expect.objectContaining({ type: 'CREATED', label: 'Request created', toStatus: 'SEARCHING', actor: { type: 'PATIENT', displayName: 'You' } }),
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/userId|Asha/);
  });

  it('normalises the phone number before saving (request schema)', async () => {
    const res = await request(app)
      .post('/api/emergencies')
      .send({ ...validBody(), phone: '098123 45678', patientName: '  Asha Demo  ' });

    expect(res.status).toBe(201);
    const stored = await Emergency.findOne({ publicId: res.body.data.emergency.publicId });
    expect(stored.phone).toBe('+919812345678');
    expect(stored.patientName).toBe('Asha Demo');
  });

  it('answers 422 OUT_OF_SERVICE_AREA for a pickup outside Jaipur and saves nothing', async () => {
    const res = await request(app)
      .post('/api/emergencies')
      .send({ ...validBody(), pickup: { lat: 28.6139, lng: 77.209, source: 'MANUAL' } });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OUT_OF_SERVICE_AREA');
    expect(res.body.error.message).toMatch(/112/);
    expect(await Emergency.countDocuments()).toBe(0);
  });

  it('lists every invalid field with its path', async () => {
    const res = await request(app)
      .post('/api/emergencies')
      .send({ ...validBody(), phone: '12345', patientCount: '2', pickup: { lat: 'x', lng: 75.78, source: 'MANUAL' } });

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual(['patientCount', 'phone', 'pickup.lat']);
  });

  it('rejects a non-object body', async () => {
    const res = await request(app).post('/api/emergencies').send([validBody()]);
    expect(res.status).toBe(400);
    expect(await Emergency.countDocuments()).toBe(0);
  });
});

describe('GET /api/emergencies/:publicId', () => {
  it('returns the patient view with the right token', async () => {
    const { emergency, trackingToken } = await makeEmergency({ patientName: 'Ravi Demo' });
    const res = await withToken(request(app).get(`/api/emergencies/${emergency.publicId}`), trackingToken);

    expect(res.status).toBe(200);
    expect(res.body.data.emergency).toMatchObject({ publicId: emergency.publicId, patientName: 'Ravi Demo' });
    expect(res.body.data.emergency.statusLabel).toEqual(expect.any(String));
  });

  it('rejects a malformed request number with 400 before any database lookup', async () => {
    const res = await withToken(request(app).get('/api/emergencies/not-an-id'), 'x'.repeat(43));
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('params.publicId');
  });

  it('gives the same 404 for a wrong token and for no token', async () => {
    const { emergency } = await makeEmergency();
    const wrong = await withToken(request(app).get(`/api/emergencies/${emergency.publicId}`), 'x'.repeat(43));
    const none = await request(app).get(`/api/emergencies/${emergency.publicId}`);

    expect(wrong.status).toBe(404);
    expect(none.status).toBe(404);
    expect(wrong.body).toEqual(none.body);
  });
});

describe('GET /api/emergencies/:publicId/ambulance-options', () => {
  it('lists ranked, capable ambulances without any driver data', async () => {
    const near = await makeAmbulance({ at: C_SCHEME });
    const mid = await makeAmbulance({ at: VAISHALI_NAGAR, vehicleLevel: 'MICU' });
    await makeAmbulance({ at: MALVIYA_NAGAR, vehicleLevel: 'BLS' }); // too low for CARDIAC
    await makeAmbulance({ at: C_SCHEME, status: AMBULANCE_STATUS.ON_MISSION });
    const { emergency, trackingToken } = await makeEmergency({ category: 'CARDIAC' });

    const res = await withToken(request(app).get(`/api/emergencies/${emergency.publicId}/ambulance-options`), trackingToken);

    expect(res.status).toBe(200);
    const { options, meta } = res.body.data;
    expect(options.map((o) => o.registrationNumber)).toEqual([near.registrationNumber, mid.registrationNumber]);
    expect(options[0]).toMatchObject({
      rank: 1,
      vehicleLevel: 'ALS',
      vehicleLevelLabel: 'Advanced Life Support',
      routingMethod: 'STRAIGHT_LINE_ESTIMATE',
      etaMinutes: expect.any(Number),
      location: { lat: C_SCHEME.lat, lng: C_SCHEME.lng },
    });
    expect(meta).toMatchObject({ routingMethod: 'STRAIGHT_LINE_ESTIMATE', emptyReason: null });
    expect(JSON.stringify(res.body)).not.toMatch(/driver|phone|email/i);
  });

  it('does not offer ambulances already asked in the current round', async () => {
    const declined = await makeAmbulance({ at: C_SCHEME });
    const other = await makeAmbulance({ at: VAISHALI_NAGAR });
    const now = new Date();
    const { emergency, trackingToken } = await makeEmergency({
      category: 'OTHER',
      dispatchAttempts: [
        {
          attemptId: new mongoose.Types.ObjectId(),
          ambulance: declined._id,
          driver: declined.driver,
          round: 1,
          requestedAt: now,
          expiresAt: now,
          respondedAt: now,
          outcome: DISPATCH_OUTCOME.DECLINED,
        },
      ],
    });

    const res = await withToken(request(app).get(`/api/emergencies/${emergency.publicId}/ambulance-options`), trackingToken);

    expect(res.status).toBe(200);
    expect(res.body.data.options.map((o) => o.registrationNumber)).toEqual([other.registrationNumber]);
  });

  it('explains an empty result', async () => {
    await makeAmbulance({ at: C_SCHEME, equipment: [EQUIPMENT.OXYGEN] }); // no incubator
    const { emergency, trackingToken } = await makeEmergency({ category: 'NEWBORN' });

    const res = await withToken(request(app).get(`/api/emergencies/${emergency.publicId}/ambulance-options`), trackingToken);

    expect(res.status).toBe(200);
    expect(res.body.data.options).toEqual([]);
    expect(res.body.data.meta.emptyReason).toBe('NONE_MATCH_CAPABILITY');
  });

  it('returns 409 NOT_SEARCHING once an ambulance is assigned', async () => {
    const { emergency, trackingToken } = await makeEmergency({ status: EMERGENCY_STATUS.ACCEPTED });
    const res = await withToken(request(app).get(`/api/emergencies/${emergency.publicId}/ambulance-options`), trackingToken);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NOT_SEARCHING');
  });

  it('requires the tracking token', async () => {
    const { emergency } = await makeEmergency();
    const res = await request(app).get(`/api/emergencies/${emergency.publicId}/ambulance-options`);
    expect(res.status).toBe(404);
  });
});
