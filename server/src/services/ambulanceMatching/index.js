// Public API of the ambulance matching module.

export { findAndRankAmbulances } from './ambulanceMatchingService.js';
export { isAmbulanceEligible } from './eligibility.js';
export { rankAmbulanceCandidates } from './ranking.js';
export { getTravelMetrics } from '../routing/routingService.js';
export { haversineMeters } from '../routing/geo.js';
