// Travel distance/duration between points: OSRM table service with a straight-line fallback.
// Coordinates are { lat, lng } in code; OSRM URLs use "lng,lat". This module never throws because of routing.

import { env } from '../../config/env.js';
import { ROUTING_METHOD } from '../../config/constants.js';
import { haversineMeters } from './geo.js';

function straightLineCell(origin, destination) {
  const distanceMeters = haversineMeters(origin, destination) * env.ROAD_FACTOR;
  const metersPerSecond = (env.FALLBACK_SPEED_KMH * 1000) / 3600;
  return {
    distanceMeters,
    durationSeconds: distanceMeters / metersPerSecond,
    method: ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE,
  };
}

function straightLineMatrix(origins, destinations) {
  return origins.map((origin) => destinations.map((destination) => straightLineCell(origin, destination)));
}

function overallMethod(matrix) {
  let osrm = false;
  let estimate = false;
  for (const row of matrix) {
    for (const cell of row) {
      if (cell.method === ROUTING_METHOD.OSRM) osrm = true;
      else estimate = true;
    }
  }
  if (osrm && estimate) return ROUTING_METHOD.MIXED;
  return osrm ? ROUTING_METHOD.OSRM : ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE;
}

function buildTableUrl(origins, destinations) {
  const points = [...origins, ...destinations].map(({ lat, lng }) => `${lng},${lat}`).join(';');
  const sources = origins.map((_, i) => i).join(';');
  const targets = destinations.map((_, j) => origins.length + j).join(';');
  return `${env.OSRM_BASE_URL}/table/v1/driving/${points}?sources=${sources}&destinations=${targets}&annotations=duration,distance`;
}

/** Returns the parsed OSRM table body, or null for any failure (network, timeout, non-2xx, code !== 'Ok', bad shape). */
async function fetchOsrmTable(origins, destinations) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.OSRM_TIMEOUT_MS);
  try {
    const response = await fetch(buildTableUrl(origins, destinations), { signal: controller.signal });
    if (!response.ok) return null;
    const body = await response.json();
    if (!body || body.code !== 'Ok' || !Array.isArray(body.durations) || !Array.isArray(body.distances)) return null;
    return body;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const isUsable = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * getTravelMetrics({ origins, destinations })
 * -> { method: 'OSRM'|'STRAIGHT_LINE_ESTIMATE'|'MIXED',
 *      matrix: origins x destinations of { distanceMeters, durationSeconds, method } }
 */
export async function getTravelMetrics({ origins = [], destinations = [] } = {}) {
  const useOsrm = env.ROUTING_MODE === 'osrm';
  if (!origins.length || !destinations.length) {
    return { method: useOsrm ? ROUTING_METHOD.OSRM : ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE, matrix: [] };
  }

  if (!useOsrm) {
    return { method: ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE, matrix: straightLineMatrix(origins, destinations) };
  }

  try {
    const body = await fetchOsrmTable(origins, destinations);
    if (!body) {
      return { method: ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE, matrix: straightLineMatrix(origins, destinations) };
    }
    const matrix = origins.map((origin, i) =>
      destinations.map((destination, j) => {
        const durationSeconds = body.durations[i]?.[j];
        const distanceMeters = body.distances[i]?.[j];
        if (!isUsable(durationSeconds) || !isUsable(distanceMeters)) return straightLineCell(origin, destination);
        return { distanceMeters, durationSeconds, method: ROUTING_METHOD.OSRM };
      }),
    );
    return { method: overallMethod(matrix), matrix };
  } catch {
    return { method: ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE, matrix: straightLineMatrix(origins, destinations) };
  }
}

export default getTravelMetrics;
