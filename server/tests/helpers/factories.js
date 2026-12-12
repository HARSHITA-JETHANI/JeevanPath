// Test data factories (shared contract - CodeZero modules use these, but do not edit them).
// Every factory saves a document and returns it. `overrides` replace any default field.
// Locations are given as `at: { lat, lng }` (converted to GeoJSON for you).

import bcrypt from 'bcrypt';
import { AMBULANCE_STATUS, EQUIPMENT, LOCATION_SOURCE, PICKUP_SOURCE, ROLES, SPECIALTIES } from '../../src/config/constants.js';
import { Ambulance, Emergency, Hospital, User } from '../../src/models/index.js';
import { generateTrackingToken, hashTrackingToken } from '../../src/services/lifecycle/trackingToken.js';
import { toGeoPoint } from '../../src/utils/geoPoint.js';
import { generatePublicId } from '../../src/utils/publicId.js';

export const TEST_PASSWORD = 'Test-Password-123';
export const JAIPUR_CENTER = Object.freeze({ lat: 26.9124, lng: 75.7873 });

let sequence = 0;
const nextNumber = () => {
  sequence += 1;
  return sequence;
};

let passwordHashPromise;
const testPasswordHash = () => {
  passwordHashPromise ??= bcrypt.hash(TEST_PASSWORD, 4);
  return passwordHashPromise;
};

/** makeUser({ role, name, email, phone, hospital, isActive, password }) - default role DRIVER. */
export async function makeUser(overrides = {}) {
  const n = nextNumber();
  const { password, ...rest } = overrides;
  return User.create({
    name: `Test User ${n}`,
    email: `user${n}.${Date.now()}@jeevanpath.test`,
    phone: `+9190000${String(n % 100000).padStart(5, '0')}`,
    role: ROLES.DRIVER,
    passwordHash: password ? await bcrypt.hash(password, 4) : await testPasswordHash(),
    ...rest,
  });
}

/**
 * makeHospital({ at, beds, specialties, facilities, acceptingEmergencies, ... })
 * `beds` is merged per category, e.g. { icu: { total: 4, available: 0 } }.
 */
export async function makeHospital(overrides = {}) {
  const n = nextNumber();
  const { at = JAIPUR_CENTER, beds = {}, ...rest } = overrides;
  return Hospital.create({
    name: `Test Hospital ${n} (Demo)`,
    address: 'Test Road, Jaipur, Rajasthan',
    phone: '+919000000999',
    location: toGeoPoint(at),
    acceptingEmergencies: true,
    specialties: [SPECIALTIES.GENERAL_EMERGENCY],
    facilities: [],
    beds: {
      emergency: { total: 10, available: 5 },
      general: { total: 20, available: 10 },
      icu: { total: 4, available: 2 },
      nicu: { total: 0, available: 0 },
      ...beds,
    },
    ...rest,
  });
}

/** makeHospitalStaff(hospital, overrides) */
export function makeHospitalStaff(hospital, overrides = {}) {
  return makeUser({ role: ROLES.HOSPITAL_STAFF, hospital: hospital._id, ...overrides });
}

/**
 * makeAmbulance({ at, minutesSinceUpdate, driver, status, vehicleLevel, equipment, patientCapacity, ... })
 * Defaults: an AVAILABLE ALS ambulance with a fresh location at Jaipur centre and its own new driver.
 * minutesSinceUpdate sets lastLocationAt that many minutes in the past (use it to create stale records).
 */
export async function makeAmbulance(overrides = {}) {
  const n = nextNumber();
  const { at = JAIPUR_CENTER, minutesSinceUpdate = 0, driver, ...rest } = overrides;
  const driverDoc = driver ?? (await makeUser({ role: ROLES.DRIVER }));
  return Ambulance.create({
    registrationNumber: `RJ14-TS-${String(n % 10000).padStart(4, '0')}`,
    vehicleLevel: 'ALS',
    equipment: [EQUIPMENT.OXYGEN, EQUIPMENT.DEFIBRILLATOR, EQUIPMENT.CARDIAC_MONITOR, EQUIPMENT.SUCTION, EQUIPMENT.SPINE_BOARD],
    patientCapacity: 1,
    operatorName: 'Test Operator (Demo)',
    driver: driverDoc._id,
    status: AMBULANCE_STATUS.AVAILABLE,
    location: toGeoPoint(at),
    lastLocationAt: new Date(Date.now() - minutesSinceUpdate * 60_000),
    locationSource: LOCATION_SOURCE.SEED,
    ...rest,
  });
}

/** makeEmergency({ at, category, patientCount, status, ... }) -> { emergency, trackingToken } */
export async function makeEmergency(overrides = {}) {
  const { at = JAIPUR_CENTER, ...rest } = overrides;
  const trackingToken = generateTrackingToken();
  const emergency = await Emergency.create({
    publicId: generatePublicId(),
    trackingTokenHash: hashTrackingToken(trackingToken),
    patientName: 'Test Patient',
    phone: '+919000099999',
    pickup: { location: toGeoPoint(at), address: '', source: PICKUP_SOURCE.GPS },
    category: 'OTHER',
    patientCount: 1,
    ...rest,
  });
  return { emergency, trackingToken };
}
