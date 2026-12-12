// HTTP-level validation tests on a tiny Express app built here (no database connection).
import express from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { validate } from '../../src/middleware/validate.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { emergencyCreateSchema, publicIdParamSchema } from '../../src/validators/emergency.schemas.js';

let app;
beforeAll(() => {
  app = express();
  app.use(express.json());
  app.post('/emergencies', validate({ body: emergencyCreateSchema }), (req, res) => {
    res.status(200).json({ success: true, data: req.body });
  });
  app.get('/emergencies/:publicId', validate({ params: publicIdParamSchema }), (req, res) => {
    res.status(200).json({ success: true, data: req.validated.params });
  });
  app.use(errorHandler);
});

const validBody = () => ({
  patientName: ' Asha Sharma ',
  phone: '+91 98123-45678',
  category: 'BREATHING',
  patientCount: 2,
  pickup: { lat: 26.8549, lng: 75.8243, address: ' Malviya Nagar ', source: 'MANUAL' },
  status: 'COMPLETED',
  publicId: 'JVP-AAAAAA',
});

describe('emergency request validation over HTTP', () => {
  it('returns 200 with the normalised body for a valid request', async () => {
    const res = await request(app).post('/emergencies').send(validBody());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        patientName: 'Asha Sharma',
        phone: '+919812345678',
        category: 'BREATHING',
        patientCount: 2,
        additionalInfo: '',
        pickup: { lat: 26.8549, lng: 75.8243, address: 'Malviya Nagar', source: 'MANUAL' },
      },
    });
  });

  it('returns 400 INVALID_JSON for malformed JSON', async () => {
    const res = await request(app).post('/emergencies').set('Content-Type', 'application/json').send('{"patientName": ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' } });
  });

  it('returns 400 VALIDATION_ERROR with details for invalid fields', async () => {
    const res = await request(app)
      .post('/emergencies')
      .send({ ...validBody(), patientName: { $gt: '' }, patientCount: '2', pickup: { lat: 91, lng: 75.8, source: 'GPS' } });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(Object.keys(res.body.error).sort()).toEqual(['code', 'details', 'message']);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'Some fields are invalid' });
    expect(res.body.error.details.map((d) => d.field)).toEqual(expect.arrayContaining(['patientName', 'patientCount', 'pickup.lat']));
    for (const detail of res.body.error.details) {
      expect(Object.keys(detail).sort()).toEqual(['field', 'message']);
    }
  });

  it('returns 400 VALIDATION_ERROR with field "body" when no JSON body is sent', async () => {
    const res = await request(app).post('/emergencies');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.field)).toEqual(['body']);
  });

  it('returns 422 OUT_OF_SERVICE_AREA for a Delhi pickup', async () => {
    const res = await request(app)
      .post('/emergencies')
      .send({ ...validBody(), pickup: { lat: 28.6139, lng: 77.209, source: 'GPS' } });
    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'OUT_OF_SERVICE_AREA',
        message: 'JeevanPath currently serves only Jaipur. For emergencies elsewhere, call 112.',
        details: [{ field: 'pickup', message: expect.any(String) }],
      },
    });
  });

  it('validates route params: rejects "/abc" and accepts a valid JVP- id', async () => {
    const bad = await request(app).get('/emergencies/abc');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    expect(bad.body.error.details.map((d) => d.field)).toEqual(['params.publicId']);

    const good = await request(app).get('/emergencies/JVP-7K3QX9');
    expect(good.status).toBe(200);
    expect(good.body).toEqual({ success: true, data: { publicId: 'JVP-7K3QX9' } });
  });
});
