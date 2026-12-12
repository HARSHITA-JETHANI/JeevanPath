import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { requireAuth, requireRole } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { User } from '../../src/models/index.js';
import apiRoutes from '../../src/routes/index.js';
import { createTestApp, loginAs } from '../helpers/app.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { TEST_PASSWORD, makeAmbulance, makeHospital, makeHospitalStaff, makeUser } from '../helpers/factories.js';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(closeTestDb);

describe('POST /api/auth/login', () => {
  it('logs a driver in, sets an httpOnly SameSite=Strict cookie and returns the ambulance', async () => {
    const driver = await makeUser({ role: 'DRIVER' });
    const ambulance = await makeAmbulance({ driver });

    const res = await request(createTestApp())
      .post('/api/auth/login')
      .send({ email: driver.email.toUpperCase(), password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toMatchObject({ email: driver.email, role: 'DRIVER' });
    expect(res.body.data.ambulance.registrationNumber).toBe(ambulance.registrationNumber);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('jeevanpath_session='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  it('returns the hospital for hospital staff', async () => {
    const hospital = await makeHospital();
    const staff = await makeHospitalStaff(hospital);
    const res = await request(createTestApp()).post('/api/auth/login').send({ email: staff.email, password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.hospital.name).toBe(hospital.name);
    expect(res.body.data.ambulance).toBeNull();
  });

  it('gives the same 401 for a wrong password, unknown email and deactivated account', async () => {
    const driver = await makeUser();
    const inactive = await makeUser({ isActive: false });
    const app = createTestApp();

    const attempts = [
      { email: driver.email, password: 'wrong-password' },
      { email: 'nobody@jeevanpath.test', password: TEST_PASSWORD },
      { email: inactive.email, password: TEST_PASSWORD },
    ];
    for (const body of attempts) {
      const res = await request(app).post('/api/auth/login').send(body);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password' },
      });
    }
  });

  it('rejects NoSQL operator injection and missing fields with 400', async () => {
    await makeUser();
    const app = createTestApp();
    const injection = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(injection.status).toBe(400);
    expect(injection.body.error.code).toBe('VALIDATION_ERROR');
    expect(injection.body.error.details.map((d) => d.field)).toEqual(['email', 'password']);

    const empty = await request(app).post('/api/auth/login').send({});
    expect(empty.status).toBe(400);
  });

  it('records lastLoginAt', async () => {
    const driver = await makeUser();
    await loginAs(driver);
    expect((await User.findById(driver._id)).lastLoginAt).toBeInstanceOf(Date);
  });
});

describe('GET /api/auth/me and POST /api/auth/logout', () => {
  it('returns the profile with a valid session and 401 without one', async () => {
    const driver = await makeUser();
    const agent = await loginAs(driver);
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user.id).toBe(String(driver._id));

    const anonymous = await request(createTestApp()).get('/api/auth/me');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a forged or tampered session cookie', async () => {
    const res = await request(createTestApp()).get('/api/auth/me').set('Cookie', 'jeevanpath_session=not.a.real.jwt');
    expect(res.status).toBe(401);
  });

  it('rejects a session for an account deactivated after login', async () => {
    const driver = await makeUser();
    const agent = await loginAs(driver);
    await User.updateOne({ _id: driver._id }, { isActive: false });
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('logout clears the cookie so /me fails afterwards', async () => {
    const driver = await makeUser();
    const agent = await loginAs(driver);
    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });
});

describe('requireRole', () => {
  const buildApp = () => {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api', apiRoutes);
    app.get('/driver-only', requireAuth, requireRole('DRIVER'), (req, res) => res.json({ ok: true, actor: req.actor.type }));
    app.use(errorHandler);
    return app;
  };

  it('allows the right role and forbids the other role with 403', async () => {
    const app = buildApp();
    const driver = await makeUser({ role: 'DRIVER' });
    const staff = await makeHospitalStaff(await makeHospital());

    const driverAgent = await loginAs(driver, TEST_PASSWORD, app);
    const ok = await driverAgent.get('/driver-only');
    expect(ok.status).toBe(200);
    expect(ok.body.actor).toBe('DRIVER');

    const staffAgent = await loginAs(staff, TEST_PASSWORD, app);
    const forbidden = await staffAgent.get('/driver-only');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });
});
