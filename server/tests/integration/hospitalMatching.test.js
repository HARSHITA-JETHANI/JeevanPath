import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Hospital } from '../../src/models/index.js';
import { findAndRankHospitals } from '../../src/services/hospitalMatching/index.js';
import { ApiError } from '../../src/utils/ApiError.js';
import { clearTestDb, closeTestDb, connectTestDb } from '../helpers/db.js';
import { JAIPUR_CENTER, makeHospital } from '../helpers/factories.js';

// Origin: Jaipur centre (where the ambulance is). Hospitals sit roughly 2-12 km away.
const ORIGIN = { ...JAIPUR_CENTER };
const C_SCHEME = { lat: 26.9, lng: 75.81 };
const VAISHALI_NAGAR = { lat: 26.9115, lng: 75.7432 };
const MANSAROVAR = { lat: 26.8505, lng: 75.7628 };
const MALVIYA_NAGAR = { lat: 26.8549, lng: 75.8243 };
const AMER = { lat: 26.9855, lng: 75.8513 };
const JAGATPURA = { lat: 26.825, lng: 75.858 };
const SODALA = { lat: 26.9006, lng: 75.7681 };

const key = ({ lat, lng }) => `${lng},${lat}`;

const OUTPUT_KEYS = [
  'hospitalId',
  'name',
  'address',
  'phone',
  'location',
  'rank',
  'etaSeconds',
  'etaMinutes',
  'distanceMeters',
  'routingMethod',
  'bedType',
  'bedsAvailable',
  'matchedSpecialties',
  'matchedFacilities',
  'reasons',
].sort();

/** OSRM table mock: durations/distances per destination coordinate ("lng,lat"); unknown -> 600 s / 6000 m. */
function mockOsrm(routes = {}) {
  const fetchMock = vi.fn(async (url) => {
    const parsed = new URL(url);
    const coords = decodeURIComponent(parsed.pathname.split('/table/v1/driving/')[1]).split(';');
    const destinations = parsed.searchParams.get('destinations').split(';').map(Number);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        code: 'Ok',
        durations: [destinations.map((j) => routes[coords[j]]?.duration ?? 600)],
        distances: [destinations.map((j) => routes[coords[j]]?.distance ?? 6000)],
      }),
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const cardiology = (name, at, overrides = {}) =>
  makeHospital({ name, at, specialties: ['CARDIOLOGY', 'GENERAL_EMERGENCY'], facilities: ['ICU'], ...overrides });
const names = (result) => result.hospitals.map((h) => h.name);

beforeAll(connectTestDb);
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await clearTestDb();
});
afterAll(closeTestDb);

/** 8 hospitals: 4 eligible for CARDIAC, 3 ineligible for different reasons, 1 not accepting. */
async function seedJaipur() {
  const heartA = await cardiology('Heart A (Demo)', C_SCHEME, { facilities: ['ICU', 'CATH_LAB'] }); // tier 1, slow
  const heartB = await cardiology('Heart B (Demo)', VAISHALI_NAGAR); // tier 0, fastest
  const heartC = await cardiology('Heart C (Demo)', MANSAROVAR);
  const heartD = await cardiology('Heart D (Demo)', MALVIYA_NAGAR);
  await cardiology('Heart Full (Demo)', AMER, { beds: { icu: { total: 4, available: 0 } } });
  await makeHospital({ name: 'Bone Clinic (Demo)', at: JAGATPURA, specialties: ['ORTHOPEDICS'], facilities: ['ICU'] });
  await cardiology('Heart No ICU (Demo)', SODALA, { facilities: ['CATH_LAB'] });
  await cardiology('Heart Closed (Demo)', C_SCHEME, { acceptingEmergencies: false, facilities: ['ICU', 'CATH_LAB'] });
  const routes = {
    [key(C_SCHEME)]: { duration: 900, distance: 4000 },
    [key(VAISHALI_NAGAR)]: { duration: 300, distance: 5000 },
    [key(MANSAROVAR)]: { duration: 600, distance: 9000 },
    [key(MALVIYA_NAGAR)]: { duration: 700, distance: 9500 },
  };
  return { heartA, heartB, heartC, heartD, routes };
}

describe('findAndRankHospitals (integration)', () => {
  it('returns only cardiology hospitals with an ICU and free ICU beds for CARDIAC, best first, at most 3', async () => {
    const { heartA, routes } = await seedJaipur();
    const fetchMock = mockOsrm(routes);
    const aggregateSpy = vi.spyOn(Hospital, 'aggregate');

    const result = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC' });

    // Heart A has the preferred CATH_LAB (tier 1) so it beats faster hospitals; then ETA order.
    expect(names(result)).toEqual(['Heart A (Demo)', 'Heart B (Demo)', 'Heart C (Demo)']);
    expect(result.hospitals.map((h) => h.rank)).toEqual([1, 2, 3]);
    expect(aggregateSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.meta).toMatchObject({ evaluated: 7, eligible: 4, routingMethod: 'OSRM' });
    expect(result.meta.generatedAt).toBeInstanceOf(Date);
    expect(result.meta).not.toHaveProperty('emptyReason');

    const [top] = result.hospitals;
    expect(top).toEqual({
      hospitalId: String(heartA._id),
      name: 'Heart A (Demo)',
      address: heartA.address,
      phone: heartA.phone,
      location: C_SCHEME,
      rank: 1,
      etaSeconds: 900,
      etaMinutes: 15,
      distanceMeters: 4000,
      routingMethod: 'OSRM',
      bedType: 'icu',
      bedsAvailable: 2,
      matchedSpecialties: ['CARDIOLOGY'],
      matchedFacilities: ['ICU', 'CATH_LAB'],
      reasons: ['Has CARDIOLOGY', 'Has ICU', 'Has CATH_LAB', '2 ICU beds free', 'About 15 min by road'],
    });
    for (const hospital of result.hospitals) expect(Object.keys(hospital).sort()).toEqual(OUTPUT_KEYS);
  });

  it('never pads: exactly 2 eligible gives exactly 2', async () => {
    mockOsrm();
    await cardiology('Heart A (Demo)', C_SCHEME);
    await cardiology('Heart B (Demo)', VAISHALI_NAGAR);
    await makeHospital({ name: 'Bone Clinic (Demo)', at: JAGATPURA, specialties: ['ORTHOPEDICS'], facilities: ['ICU'] });

    const result = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC', limit: 3 });
    expect(result.hospitals).toHaveLength(2);
    expect(result.meta).toMatchObject({ evaluated: 3, eligible: 2 });
  });

  it('respects limit and patientCount', async () => {
    const { routes } = await seedJaipur();
    mockOsrm(routes);
    expect(names(await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC', limit: 1 }))).toEqual(['Heart A (Demo)']);

    await cardiology('Heart Big (Demo)', JAGATPURA, { beds: { icu: { total: 6, available: 3 } } });
    const three = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC', patientCount: 3 });
    expect(names(three)).toEqual(['Heart Big (Demo)']);
    expect(three.hospitals[0].bedsAvailable).toBe(3);
  });

  it('removes hospitals listed in excludeHospitalIds', async () => {
    const { heartA, routes } = await seedJaipur();
    mockOsrm(routes);
    const result = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC', excludeHospitalIds: [String(heartA._id)] });
    expect(names(result)).toEqual(['Heart B (Demo)', 'Heart C (Demo)', 'Heart D (Demo)']);
  });

  it('falls back to the straight-line estimate when routing fails, and says so', async () => {
    await seedJaipur();
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.hospitals).toHaveLength(3);
    expect(result.hospitals[0].name).toBe('Heart A (Demo)'); // tier still wins
    expect(result.meta.routingMethod).toBe('STRAIGHT_LINE_ESTIMATE');
    for (const hospital of result.hospitals) {
      expect(hospital.routingMethod).toBe('STRAIGHT_LINE_ESTIMATE');
      expect(hospital.reasons.at(-1)).toMatch(/^About \d+ min by road \(estimated\)$/);
    }
    // Among tier-0 hospitals the estimate orders by distance: Vaishali Nagar (~4.4 km) before Mansarovar (~7.3 km).
    expect(result.hospitals.slice(1).map((h) => h.name)).toEqual(['Heart B (Demo)', 'Heart C (Demo)']);
  });

  describe('emptyReason (no padding, no routing call)', () => {
    async function expectEmpty(options, reason) {
      const fetchMock = mockOsrm();
      const result = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC', ...options });
      expect(result.hospitals).toEqual([]);
      expect(result.meta).toMatchObject({ eligible: 0, routingMethod: null, emptyReason: reason });
      expect(fetchMock).not.toHaveBeenCalled();
      return result;
    }

    it('NO_HOSPITAL_ACCEPTING when no nearby hospital accepts emergencies', async () => {
      await cardiology('Heart Closed (Demo)', C_SCHEME, { acceptingEmergencies: false });
      const result = await expectEmpty({}, 'NO_HOSPITAL_ACCEPTING');
      expect(result.meta.evaluated).toBe(0);
    });

    it('NO_SPECIALTY_MATCH when no hospital has the specialty or facilities', async () => {
      await makeHospital({ name: 'Bone Clinic (Demo)', at: JAGATPURA, specialties: ['ORTHOPEDICS'], facilities: ['ICU'] });
      await cardiology('Heart No ICU (Demo)', SODALA, { facilities: [] });
      await expectEmpty({}, 'NO_SPECIALTY_MATCH');
    });

    it('NO_BEDS_AVAILABLE when capable hospitals have no free beds of the bed type', async () => {
      await cardiology('Heart Full (Demo)', AMER, { beds: { icu: { total: 4, available: 0 } } });
      await makeHospital({ name: 'Bone Clinic (Demo)', at: JAGATPURA, specialties: ['ORTHOPEDICS'], facilities: ['ICU'] });
      await expectEmpty({}, 'NO_BEDS_AVAILABLE');
    });

    it('ALL_EXCLUDED when every suitable hospital has already declined', async () => {
      const declined = await cardiology('Heart A (Demo)', C_SCHEME);
      await cardiology('Heart Full (Demo)', AMER, { beds: { icu: { total: 4, available: 0 } } });
      await makeHospital({ name: 'Bone Clinic (Demo)', at: JAGATPURA, specialties: ['ORTHOPEDICS'], facilities: ['ICU'] });
      await expectEmpty({ excludeHospitalIds: [declined._id] }, 'ALL_EXCLUDED');
    });
  });

  describe('input validation', () => {
    it.each([
      [{ origin: { lat: 95, lng: 75.8 } }, 'origin.lat'],
      [{ origin: { lat: 26.9, lng: Number.NaN } }, 'origin.lng'],
      [{ origin: null }, 'origin'],
      [{ patientCount: 0 }, 'patientCount'],
      [{ patientCount: 11 }, 'patientCount'],
      [{ patientCount: 1.5 }, 'patientCount'],
      [{ limit: 0 }, 'limit'],
      [{ limit: 11 }, 'limit'],
      [{ excludeHospitalIds: ['nope'] }, 'excludeHospitalIds[0]'],
    ])('rejects %j with 400 INVALID_MATCHING_INPUT', async (override, field) => {
      const aggregateSpy = vi.spyOn(Hospital, 'aggregate');
      const error = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC', ...override }).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_MATCHING_INPUT' });
      expect(error.details.map((d) => d.field)).toContain(field);
      expect(aggregateSpy).not.toHaveBeenCalled();
    });

    it('rejects an unknown category with 400 INVALID_CATEGORY', async () => {
      const error = await findAndRankHospitals({ origin: ORIGIN, category: 'HEADACHE' }).catch((e) => e);
      expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_CATEGORY' });
    });

    it('accepts ObjectId instances in excludeHospitalIds', async () => {
      mockOsrm();
      const result = await findAndRankHospitals({ origin: ORIGIN, category: 'CARDIAC', excludeHospitalIds: [new mongoose.Types.ObjectId()] });
      expect(result.meta.emptyReason).toBe('NO_HOSPITAL_ACCEPTING');
    });
  });
});
