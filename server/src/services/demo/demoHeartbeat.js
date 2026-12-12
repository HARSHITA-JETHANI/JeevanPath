// DEMO ONLY - simulated location heartbeat.
// Real drivers keep their ambulance "fresh" by sending GPS from the driver dashboard. During a demo most of the
// 14 seeded drivers are not logged in, so their positions would become stale after AMBULANCE_STALE_MINUTES and
// drop out of search. This refreshes lastLocationAt (same position, labelled SIMULATED) for AVAILABLE seeded
// ambulances. It never touches ambulances reporting real GPS, and skips the two intentionally stale demo ambulances.
// The API runs it every 60 s when DEMO_HEARTBEAT is on (default outside tests and production).

import { AMBULANCE_STATUS, LOCATION_SOURCE } from '../../config/constants.js';
import { Ambulance } from '../../models/index.js';
import { DEMO_STALE_REGISTRATIONS } from '../../../scripts/seedData/jaipurAmbulances.js';

export const HEARTBEAT_INTERVAL_MS = 60_000;

/** One refresh. Returns how many ambulances were refreshed. */
export async function refreshDemoAmbulances() {
  const result = await Ambulance.updateMany(
    {
      status: AMBULANCE_STATUS.AVAILABLE,
      locationSource: { $in: [LOCATION_SOURCE.SEED, LOCATION_SOURCE.SIMULATED] },
      registrationNumber: { $nin: DEMO_STALE_REGISTRATIONS },
    },
    { $set: { lastLocationAt: new Date(), locationSource: LOCATION_SOURCE.SIMULATED } },
  );
  return result.modifiedCount;
}

/** Refreshes now and then every 60 s. Returns a stop() function. */
export function startDemoHeartbeat({ log = console.log } = {}) {
  const beat = () =>
    refreshDemoAmbulances().catch((err) => console.error(`[demo heartbeat] failed: ${err.message}`));
  beat().then((count) => typeof count === 'number' && log(`[demo heartbeat] on - refreshed ${count} simulated ambulance(s); repeats every 60 s.`));
  const timer = setInterval(beat, HEARTBEAT_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
