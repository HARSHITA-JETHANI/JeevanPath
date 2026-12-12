import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Ambulance, Emergency, Hospital, User } from '../../src/models/index.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { makeAmbulance, makeEmergency, makeHospital, makeUser } from '../helpers/factories.js';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(closeTestDb);

const hasIndex = async (model, key) => {
  const indexes = await model.collection.indexes();
  return indexes.some((i) => JSON.stringify(i.key) === JSON.stringify(key));
};

describe('model indexes', () => {
  it('creates 2dsphere indexes for ambulances and hospitals', async () => {
    expect(await hasIndex(Ambulance, { location: '2dsphere' })).toBe(true);
    expect(await hasIndex(Hospital, { location: '2dsphere' })).toBe(true);
  });

  it('creates lookup indexes for emergencies', async () => {
    expect(await hasIndex(Emergency, { publicId: 1 })).toBe(true);
    expect(await hasIndex(Emergency, { 'currentRequest.expiresAt': 1 })).toBe(true);
  });

  it('supports a $geoNear query on ambulances', async () => {
    await makeAmbulance({ at: { lat: 26.85, lng: 75.82 } });
    await makeAmbulance({ at: { lat: 26.96, lng: 75.78 } });
    const [nearest] = await Ambulance.aggregate([
      {
        $geoNear: {
          near: { type: 'Point', coordinates: [75.821, 26.8565] },
          distanceField: 'distanceMeters',
          spherical: true,
        },
      },
    ]);
    expect(nearest.location.coordinates).toEqual([75.82, 26.85]);
    expect(nearest.distanceMeters).toBeLessThan(1000);
  });
});

describe('database-level validation', () => {
  it('rejects available beds greater than total beds', async () => {
    await expect(makeHospital({ beds: { icu: { total: 2, available: 3 } } })).rejects.toThrow(/cannot exceed total/);
  });

  it('rejects negative bed counts', async () => {
    await expect(makeHospital({ beds: { icu: { total: 2, available: -1 } } })).rejects.toThrow();
  });

  it('rejects coordinates outside valid ranges', async () => {
    await expect(makeAmbulance({ at: { lat: 95, lng: 75 } })).rejects.toThrow(/coordinates/);
  });

  it('rejects an unknown emergency category and invalid phone', async () => {
    await expect(makeEmergency({ category: 'ALIENS' })).rejects.toThrow(/category/);
    await expect(makeEmergency({ phone: '12345' })).rejects.toThrow(/phone/);
  });

  it('requires a hospital for hospital staff and forbids one for drivers', async () => {
    await expect(makeUser({ role: 'HOSPITAL_STAFF' })).rejects.toThrow(/hospital/);
    const hospital = await makeHospital();
    await expect(makeUser({ role: 'DRIVER', hospital: hospital._id })).rejects.toThrow(/only hospital staff/);
  });

  it('allows one ambulance per driver', async () => {
    const driver = await makeUser();
    await makeAmbulance({ driver });
    await expect(makeAmbulance({ driver })).rejects.toThrow(/duplicate key/);
  });
});

describe('sensitive fields', () => {
  it('never serialises passwordHash or trackingTokenHash', async () => {
    const user = await makeUser();
    const withHash = await User.findById(user._id).select('+passwordHash');
    expect(withHash.passwordHash).toBeTruthy();
    expect(JSON.stringify(withHash)).not.toContain('passwordHash');

    const { emergency } = await makeEmergency();
    const loaded = await Emergency.findById(emergency._id).select('+trackingTokenHash');
    expect(loaded.trackingTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(loaded)).not.toContain('trackingTokenHash');
  });

  it('does not load secrets unless explicitly selected', async () => {
    const user = await makeUser();
    const { emergency } = await makeEmergency();
    expect((await User.findById(user._id)).passwordHash).toBeUndefined();
    expect((await Emergency.findById(emergency._id)).trackingTokenHash).toBeUndefined();
  });
});
