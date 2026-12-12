// DEMO ONLY - simulated location heartbeat.
// Real drivers keep their ambulance "fresh" by sending GPS from the driver dashboard every 60 s.
// During a demo most of the 14 seeded drivers are not logged in, so their seeded positions would become
// stale after AMBULANCE_STALE_MINUTES and drop out of search results. This script refreshes lastLocationAt
// (same position, labelled SIMULATED) every 60 s for AVAILABLE seeded ambulances. It never touches
// ambulances reporting real GPS, and it skips the two intentionally stale demo ambulances.
//
// Usage: npm run demo:heartbeat            (keeps running; Ctrl+C to stop)
//        npm run demo:refresh              (refresh once and exit)

import { env } from '../src/config/env.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { AMBULANCE_STATUS, LOCATION_SOURCE } from '../src/config/constants.js';
import { Ambulance } from '../src/models/index.js';
import { DEMO_STALE_REGISTRATIONS } from './seedData/jaipurAmbulances.js';

const INTERVAL_MS = 60_000;

async function beat() {
  const result = await Ambulance.updateMany(
    {
      status: AMBULANCE_STATUS.AVAILABLE,
      locationSource: { $in: [LOCATION_SOURCE.SEED, LOCATION_SOURCE.SIMULATED] },
      registrationNumber: { $nin: DEMO_STALE_REGISTRATIONS },
    },
    { $set: { lastLocationAt: new Date(), locationSource: LOCATION_SOURCE.SIMULATED } },
  );
  console.log(`[${new Date().toLocaleTimeString()}] Simulated heartbeat refreshed ${result.modifiedCount} ambulance(s).`);
}

async function main() {
  await connectDb(env.MONGODB_URI);
  await beat();
  if (process.argv.includes('--once')) return disconnectDb();

  const timer = setInterval(() => beat().catch((err) => console.error(`Heartbeat failed: ${err.message}`)), INTERVAL_MS);
  const stop = async () => {
    clearInterval(timer);
    await disconnectDb();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  console.log('Demo heartbeat running every 60 s. Press Ctrl+C to stop.');
}

main().catch(async (err) => {
  console.error(`Demo heartbeat failed: ${err.message}`);
  await disconnectDb();
  process.exitCode = 1;
});
