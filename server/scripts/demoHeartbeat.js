// DEMO ONLY - simulated location heartbeat, as a standalone command.
// The API already runs this automatically (DEMO_HEARTBEAT, see src/services/demo/demoHeartbeat.js).
// This script is only needed when the API runs with DEMO_HEARTBEAT=false.
//
// Usage: npm run demo:heartbeat            (keeps running; Ctrl+C to stop)
//        npm run demo:refresh              (refresh once and exit)

import { env } from '../src/config/env.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { HEARTBEAT_INTERVAL_MS, refreshDemoAmbulances } from '../src/services/demo/demoHeartbeat.js';

async function beat() {
  const count = await refreshDemoAmbulances();
  console.log(`[${new Date().toLocaleTimeString()}] Simulated heartbeat refreshed ${count} ambulance(s).`);
}

async function main() {
  await connectDb(env.MONGODB_URI);
  await beat();
  if (process.argv.includes('--once')) return disconnectDb();

  const timer = setInterval(() => beat().catch((err) => console.error(`Heartbeat failed: ${err.message}`)), HEARTBEAT_INTERVAL_MS);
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
