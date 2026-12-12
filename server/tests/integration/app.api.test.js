import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { requireTrackingAccess } from '../../src/middleware/trackingAccess.js';
import { createTestApp } from '../helpers/app.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { makeEmergency } from '../helpers/factories.js';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(closeTestDb);

describe('app basics', () => {
  it('GET /api/health reports the database connection', async () => {
    const res = await request(createTestApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', database: 'connected' });
  });

  it('GET /api/meta/categories lists the emergency categories', async () => {
    const res = await request(createTestApp()).get('/api/meta/categories');
    expect(res.status).toBe(200);
    expect(res.body.data.categories.map((c) => c.key)).toContain('CARDIAC');
  });

  it('GET /api/meta/service-area returns Jaipur', async () => {
    const res = await request(createTestApp()).get('/api/meta/service-area');
    expect(res.body.data.serviceArea.city).toBe('Jaipur');
  });

  it('unknown routes return the standard 404 error format', async () => {
    const res = await request(createTestApp()).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route GET /api/does-not-exist does not exist' },
    });
  });

  it('malformed JSON returns 400 INVALID_JSON', async () => {
    const res = await request(createTestApp())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(createTestApp()).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('requireTrackingAccess', () => {
  const buildApp = () => {
    const app = express();
    app.get('/track/:publicId', requireTrackingAccess, (req, res) =>
      res.json({ publicId: req.emergency.publicId, actor: req.actor.type }),
    );
    app.use(errorHandler);
    return app;
  };

  it('allows access with the correct token', async () => {
    const { emergency, trackingToken } = await makeEmergency();
    const res = await request(buildApp()).get(`/track/${emergency.publicId}`).set('X-Tracking-Token', trackingToken);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ publicId: emergency.publicId, actor: 'PATIENT' });
  });

  it('returns the same 404 for a wrong token, a missing token and an unknown ID', async () => {
    const { emergency } = await makeEmergency();
    const app = buildApp();
    const wrong = await request(app).get(`/track/${emergency.publicId}`).set('X-Tracking-Token', 'x'.repeat(43));
    const missing = await request(app).get(`/track/${emergency.publicId}`);
    const unknown = await request(app).get('/track/JVP-ZZZZZZ').set('X-Tracking-Token', 'x'.repeat(43));
    for (const res of [wrong, missing, unknown]) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });
});
