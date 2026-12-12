// Resets the JeevanPath database and loads the Jaipur demo data.
// Usage: npm run seed   (reads server/.env)
// WARNING: drops the whole database named in MONGODB_URI. Refuses to run when NODE_ENV=production.

import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { LOCATION_SOURCE, ROLES } from '../src/config/constants.js';
import { Ambulance, Hospital, User } from '../src/models/index.js';
import { toGeoPoint } from '../src/utils/geoPoint.js';
import { JAIPUR_HOSPITALS } from './seedData/jaipurHospitals.js';
import { JAIPUR_AMBULANCES, STALE_MINUTES_AGO } from './seedData/jaipurAmbulances.js';

async function seed() {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to seed: NODE_ENV is production.');
  if (!env.SEED_DEMO_PASSWORD || env.SEED_DEMO_PASSWORD.length < 8) {
    throw new Error('Set SEED_DEMO_PASSWORD (at least 8 characters) in server/.env before seeding.');
  }

  await connectDb(env.MONGODB_URI);
  const dbName = mongoose.connection.name;
  console.log(`Connected to MongoDB database "${dbName}". Dropping it and loading Jaipur demo data...`);
  await mongoose.connection.dropDatabase();
  await Promise.all([User.syncIndexes(), Ambulance.syncIndexes(), Hospital.syncIndexes()]);

  const passwordHash = await bcrypt.hash(env.SEED_DEMO_PASSWORD, env.BCRYPT_ROUNDS);
  const now = Date.now();

  for (const h of JAIPUR_HOSPITALS) {
    const hospital = await Hospital.create({
      name: h.name,
      address: h.address,
      phone: h.phone,
      location: toGeoPoint(h.at),
      acceptingEmergencies: h.acceptingEmergencies,
      specialties: h.specialties,
      facilities: h.facilities,
      beds: h.beds,
    });
    await User.create({ ...h.staff, passwordHash, role: ROLES.HOSPITAL_STAFF, hospital: hospital._id });
  }

  for (const a of JAIPUR_AMBULANCES) {
    const driver = await User.create({ ...a.driver, passwordHash, role: ROLES.DRIVER });
    await Ambulance.create({
      registrationNumber: a.registrationNumber,
      vehicleLevel: a.vehicleLevel,
      equipment: a.equipment,
      patientCapacity: a.patientCapacity,
      operatorName: a.operatorName,
      driver: driver._id,
      status: a.status,
      location: toGeoPoint(a.at),
      lastLocationAt: new Date(a.staleLocation ? now - STALE_MINUTES_AGO * 60_000 : now),
      locationSource: LOCATION_SOURCE.SEED,
    });
  }

  console.log('\nHospitals (all fictional):');
  console.table(
    JAIPUR_HOSPITALS.map((h) => ({
      key: h.key,
      name: h.name,
      accepting: h.acceptingEmergencies,
      'ER avail/total': `${h.beds.emergency.available}/${h.beds.emergency.total}`,
      'ICU avail/total': `${h.beds.icu.available}/${h.beds.icu.total}`,
      'NICU avail/total': `${h.beds.nicu.available}/${h.beds.nicu.total}`,
      staffLogin: h.staff.email,
    })),
  );
  console.log('Ambulances (all fictional):');
  console.table(
    JAIPUR_AMBULANCES.map((a) => ({
      registration: a.registrationNumber,
      level: a.vehicleLevel,
      area: a.area,
      status: a.status,
      location: a.staleLocation ? `STALE (${STALE_MINUTES_AGO} min old)` : 'fresh',
      driverLogin: a.driver.email,
    })),
  );
  console.log('All demo accounts use the password in SEED_DEMO_PASSWORD (server/.env).');
  console.log('Seeded locations go stale after AMBULANCE_STALE_MINUTES; run "npm run demo:heartbeat" during demos.');
}

seed()
  .catch((err) => {
    console.error(`Seeding failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
