import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../src/config/env.js';
import { AMBULANCE_STATUS, EQUIPMENT, ROUTING_METHOD } from '../../src/config/constants.js';
import { Ambulance } from '../../src/models/index.js';
import { findAndRankAmbulances } from '../../src/services/ambulanceMatching/index.js';
import { ApiError } from '../../src/utils/ApiError.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { JAIPUR_CENTER, makeAmbulance, makeUser } from '../helpers/factories.js';

// Pickup at Jaipur centre (26.9124, 75.7873). Test ambulances sit roughly 2-20 km away.
const PICKUP = { ...JAIPUR_CENTER };
const C_SCHEME = { lat: 26.9, lng: 75.81 }; // ~2.6 km
const VAISHALI_NAGAR = { lat: 26.9115, lng: 75.7432 }; // ~4.4 km
const MANSAROVAR = { lat: 26.8505, lng: 75.7628 }; // ~7.3 km
const MALVIYA_NAGAR = { lat: 26.8549, lng: 75.8243 }; // ~7.4 km
const AMER = { lat: 26.9855, lng: 75.8513 }; // ~10 km
const JAGATPURA = { lat: 26.825, lng: 75.858 }; // ~12 km
const FAR_NORTH = { lat: 27.27, lng: 75.8 }; // ~40 km, outside the 25 km radius

const key = ({ lat, lng }) => `${lng},${lat}`;
const okResponse = (body) => ({ ok: true, status: 200, json: async () => body });

/**
 * OSRM table mock. `routes` maps "lng,lat" of an origin to { duration, distance } towards the pickup.
 * Unknown origins get 600 s / 5000 m.
 */
function mockOsrm(routes = {}) {
  const fetchMock = vi.fn(async (url) => {
    const parsed = new URL(url);
    const coords = decodeURIComponent(parsed.pathname.split('/table/v1/driving/')[1]).split(';');
    const sources = parsed.searchParams.get('sources').split(';').map(Number);
    const durations = sources.map((i) => [routes[coords[i]]?.duration ?? 600]);
    const distances = sources.map((i) => [routes[coords[i]]?.distance ?? 5000]);
    return okResponse({ code: 'Ok', durations, distances });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const regs = (result) => result.candidates.map((c) => c.registrationNumber);

const savedEnv = {};
beforeAll(connectTestDb);
beforeEach(() => {
  for (const name of ['ROUTING_MODE', 'AMBULANCE_SHORTLIST_SIZE']) savedEnv[name] = env[name];
  env.ROUTING_MODE = 'osrm';
});
afterEach(async () => {
  Object.assign(env, savedEnv);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await clearTestDb();
});
afterAll(closeTestDb);

describe('findAndRankAmbulances (integration)', () => {
  it('returns only available, fresh, capable, large-enough, in-radius, non-excluded ambulances', async () => {
    mockOsrm();
    const stale = env.AMBULANCE_STALE_MINUTES + 5;
    const good1 = await makeAmbulance({ at: VAISHALI_NAGAR, patientCapacity: 2 });
    const good2 = await makeAmbulance({ at: MALVIYA_NAGAR, patientCapacity: 2, vehicleLevel: 'MICU' });

    const excluded = [
      await makeAmbulance({ at: C_SCHEME, patientCapacity: 2, status: AMBULANCE_STATUS.OFFLINE }),
      await makeAmbulance({ at: C_SCHEME, patientCapacity: 2, status: AMBULANCE_STATUS.REQUESTED }),
      await makeAmbulance({ at: C_SCHEME, patientCapacity: 2, status: AMBULANCE_STATUS.ON_MISSION }),
      await makeAmbulance({ at: C_SCHEME, patientCapacity: 2, status: AMBULANCE_STATUS.MAINTENANCE }),
      await makeAmbulance({ at: MANSAROVAR, patientCapacity: 2, minutesSinceUpdate: stale }),
      await makeAmbulance({ at: MANSAROVAR, patientCapacity: 2, vehicleLevel: 'BLS' }),
      await makeAmbulance({ at: AMER, patientCapacity: 2, equipment: [EQUIPMENT.OXYGEN, EQUIPMENT.DEFIBRILLATOR] }),
      await makeAmbulance({ at: AMER, patientCapacity: 1 }),
      await makeAmbulance({ at: FAR_NORTH, patientCapacity: 2 }),
    ];
    const excludedById = await makeAmbulance({ at: JAGATPURA, patientCapacity: 2 });

    const result = await findAndRankAmbulances({
      pickup: PICKUP,
      category: 'CARDIAC',
      patientCount: 2,
      excludeAmbulanceIds: [String(excludedById._id)],
    });

    expect(new Set(regs(result))).toEqual(new Set([good1.registrationNumber, good2.registrationNumber]));
    for (const amb of [...excluded, excludedById]) expect(regs(result)).not.toContain(amb.registrationNumber);
    expect(result.meta).toMatchObject({
      category: 'CARDIAC',
      requirements: { minLevel: 'ALS', requiredEquipment: [EQUIPMENT.DEFIBRILLATOR, EQUIPMENT.CARDIAC_MONITOR] },
      searchRadiusKm: env.AMBULANCE_SEARCH_RADIUS_KM,
      staleThresholdMinutes: env.AMBULANCE_STALE_MINUTES,
      shortlistedCount: 2,
      returnedCount: 2,
      routingMethod: ROUTING_METHOD.OSRM,
    });
    expect(result.meta).not.toHaveProperty('emptyReason');
  });

  it('ranks a farther ambulance with a shorter OSRM ETA above a closer one with a longer ETA', async () => {
    const near = await makeAmbulance({ at: C_SCHEME });
    const far = await makeAmbulance({ at: MALVIYA_NAGAR });
    const fetchMock = mockOsrm({
      [key(C_SCHEME)]: { duration: 1500.4, distance: 9000.6 },
      [key(MALVIYA_NAGAR)]: { duration: 500.2, distance: 8200.2 },
    });
    const aggregateSpy = vi.spyOn(Ambulance, 'aggregate');

    const result = await findAndRankAmbulances({ pickup: PICKUP, category: 'CARDIAC', patientCount: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(aggregateSpy).toHaveBeenCalledTimes(1);
    expect(regs(result)).toEqual([far.registrationNumber, near.registrationNumber]);
    const [first, second] = result.candidates;
    expect(first.straightLineDistanceMeters).toBeGreaterThan(second.straightLineDistanceMeters);
    expect(first).toMatchObject({
      ambulanceId: String(far._id),
      rank: 1,
      vehicleLevel: 'ALS',
      patientCapacity: 1,
      operatorName: far.operatorName,
      location: MALVIYA_NAGAR,
      roadDistanceMeters: 8200,
      etaSeconds: 500,
      etaMinutes: 9,
      routingMethod: ROUTING_METHOD.OSRM,
    });
    expect(Number.isInteger(first.straightLineDistanceMeters)).toBe(true);
    expect(second).toMatchObject({ rank: 2, etaSeconds: 1500, roadDistanceMeters: 9001, etaMinutes: 25 });
  });

  it('still returns results labelled STRAIGHT_LINE_ESTIMATE when OSRM fails', async () => {
    const near = await makeAmbulance({ at: C_SCHEME });
    const far = await makeAmbulance({ at: AMER });
    const fetchMock = vi.fn(async () => { throw new TypeError('fetch failed'); });
    vi.stubGlobal('fetch', fetchMock);

    const result = await findAndRankAmbulances({ pickup: PICKUP, category: 'CARDIAC', patientCount: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(regs(result)).toEqual([near.registrationNumber, far.registrationNumber]);
    expect(result.meta.routingMethod).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    for (const c of result.candidates) {
      expect(c.routingMethod).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
      expect(c.roadDistanceMeters).toBeGreaterThan(c.straightLineDistanceMeters);
      expect(c.etaSeconds).toBeGreaterThan(0);
    }
  });

  it('respects limit and the shortlist size', async () => {
    const fetchMock = mockOsrm();
    for (const at of [C_SCHEME, VAISHALI_NAGAR, MANSAROVAR, MALVIYA_NAGAR]) {
      await makeAmbulance({ at, vehicleLevel: 'BLS', equipment: [] });
    }

    const limited = await findAndRankAmbulances({ pickup: PICKUP, category: 'OTHER', patientCount: 1, limit: 2 });
    expect(limited.candidates).toHaveLength(2);
    expect(limited.candidates.map((c) => c.rank)).toEqual([1, 2]);
    expect(limited.meta).toMatchObject({ shortlistedCount: 4, returnedCount: 2 });

    env.AMBULANCE_SHORTLIST_SIZE = 3;
    const shortlisted = await findAndRankAmbulances({ pickup: PICKUP, category: 'OTHER', patientCount: 1, limit: 20 });
    expect(shortlisted.meta).toMatchObject({ shortlistedCount: 3, returnedCount: 3 });
    const lastUrl = new URL(fetchMock.mock.calls.at(-1)[0]);
    expect(lastUrl.searchParams.get('sources')).toBe('0;1;2');
    expect(lastUrl.searchParams.get('destinations')).toBe('3');
  });

  describe('emptyReason', () => {
    it('NONE_IN_RADIUS when no available, fresh ambulance is within the radius', async () => {
      const fetchMock = mockOsrm();
      await makeAmbulance({ at: FAR_NORTH });
      await makeAmbulance({ at: C_SCHEME, status: AMBULANCE_STATUS.OFFLINE });
      await makeAmbulance({ at: C_SCHEME, minutesSinceUpdate: env.AMBULANCE_STALE_MINUTES + 1 });
      const aggregateSpy = vi.spyOn(Ambulance, 'aggregate');

      const result = await findAndRankAmbulances({ pickup: PICKUP, category: 'CARDIAC', patientCount: 1 });

      expect(result.candidates).toEqual([]);
      expect(result.meta).toMatchObject({ shortlistedCount: 0, returnedCount: 0, routingMethod: null, emptyReason: 'NONE_IN_RADIUS' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(aggregateSpy).toHaveBeenCalledTimes(2); // the search + one diagnostic
    });

    it('NONE_IN_RADIUS when every nearby ambulance is in excludeAmbulanceIds', async () => {
      mockOsrm();
      const only = await makeAmbulance({ at: C_SCHEME });
      const result = await findAndRankAmbulances({
        pickup: PICKUP,
        category: 'CARDIAC',
        patientCount: 1,
        excludeAmbulanceIds: [only._id],
      });
      expect(result.candidates).toEqual([]);
      expect(result.meta.emptyReason).toBe('NONE_IN_RADIUS');
    });

    it('NONE_MATCH_CAPABILITY when nearby ambulances lack the level or equipment', async () => {
      mockOsrm();
      await makeAmbulance({ at: C_SCHEME }); // ALS without incubator; NEWBORN needs MICU + NEONATAL_INCUBATOR
      await makeAmbulance({ at: AMER, vehicleLevel: 'MICU' }); // right level, no incubator
      const result = await findAndRankAmbulances({ pickup: PICKUP, category: 'NEWBORN', patientCount: 1 });
      expect(result.candidates).toEqual([]);
      expect(result.meta.emptyReason).toBe('NONE_MATCH_CAPABILITY');
    });

    it('NONE_MATCH_CAPACITY when capable ambulances are too small', async () => {
      mockOsrm();
      await makeAmbulance({ at: C_SCHEME, patientCapacity: 2 });
      await makeAmbulance({ at: MANSAROVAR, vehicleLevel: 'BLS', patientCapacity: 4 }); // big but under-level
      const result = await findAndRankAmbulances({ pickup: PICKUP, category: 'CARDIAC', patientCount: 3 });
      expect(result.candidates).toEqual([]);
      expect(result.meta.emptyReason).toBe('NONE_MATCH_CAPACITY');
    });
  });

  it('never includes driver data in candidates', async () => {
    mockOsrm();
    const driver = await makeUser({ name: 'Ramesh Driver', phone: '+919812345678' });
    await makeAmbulance({ at: VAISHALI_NAGAR, driver });

    const result = await findAndRankAmbulances({ pickup: PICKUP, category: 'CARDIAC', patientCount: 1 });

    expect(result.candidates).toHaveLength(1);
    expect(Object.keys(result.candidates[0]).sort()).toEqual(
      [
        'ambulanceId',
        'registrationNumber',
        'vehicleLevel',
        'equipment',
        'patientCapacity',
        'operatorName',
        'location',
        'straightLineDistanceMeters',
        'roadDistanceMeters',
        'etaSeconds',
        'etaMinutes',
        'routingMethod',
        'rank',
      ].sort(),
    );
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(String(driver._id));
    expect(serialized).not.toContain('Ramesh Driver');
    expect(serialized).not.toContain('+919812345678');
  });

  describe('input validation', () => {
    const valid = { pickup: PICKUP, category: 'CARDIAC', patientCount: 1 };

    it('rejects an unknown category with INVALID_CATEGORY', async () => {
      const error = await findAndRankAmbulances({ ...valid, category: 'HEADACHE' }).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_CATEGORY' });
    });

    it.each([
      ['latitude out of range', { pickup: { lat: 95, lng: 75.7873 } }, 'pickup.lat'],
      ['non-finite longitude', { pickup: { lat: 26.9124, lng: Number.NaN } }, 'pickup.lng'],
      ['string coordinates', { pickup: { lat: '26.9124', lng: 75.7873 } }, 'pickup.lat'],
      ['missing pickup', { pickup: undefined }, 'pickup'],
      ['patientCount 0', { patientCount: 0 }, 'patientCount'],
      ['fractional patientCount', { patientCount: 1.5 }, 'patientCount'],
      ['limit 21', { limit: 21 }, 'limit'],
      ['limit 0', { limit: 0 }, 'limit'],
      ['invalid exclude id', { excludeAmbulanceIds: ['not-an-id'] }, 'excludeAmbulanceIds[0]'],
    ])('rejects %s with INVALID_MATCHING_INPUT', async (_label, override, field) => {
      const aggregateSpy = vi.spyOn(Ambulance, 'aggregate');
      const error = await findAndRankAmbulances({ ...valid, ...override }).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_MATCHING_INPUT' });
      expect(error.details.map((d) => d.field)).toContain(field);
      expect(aggregateSpy).not.toHaveBeenCalled();
    });

    it('accepts ObjectId instances in excludeAmbulanceIds', async () => {
      mockOsrm();
      const result = await findAndRankAmbulances({ ...valid, excludeAmbulanceIds: [new mongoose.Types.ObjectId()] });
      expect(result.candidates).toEqual([]);
    });
  });
});
