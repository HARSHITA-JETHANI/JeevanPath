// Address search for the patient form (Claude-owned): turns a typed Jaipur address or landmark into map points,
// using OpenStreetMap's public Nominatim service.
//
// Nominatim's usage policy: at most 1 request per second, an identifying User-Agent, and caching. So every call
// goes through one queue spaced 1.1 s apart, results are cached, and searches are limited to the Jaipur box.

import { env } from '../../config/env.js';
import { SERVICE_AREA, isWithinServiceArea } from '../../config/serviceArea.js';
import { ApiError } from '../../utils/ApiError.js';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'JeevanPath-student-demo/0.1 (local educational project)';
const MIN_GAP_MS = 1100;
const TIMEOUT_MS = 6000;
const CACHE_LIMIT = 200;
const MAX_RESULTS = 5;

const cache = new Map();
let queue = Promise.resolve();
let lastCallAt = 0;

/** Runs `task` after the previous one, at least MIN_GAP_MS after the previous request started. */
function enqueue(task) {
  const run = queue.then(async () => {
    const wait = lastCallAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCallAt = Date.now();
    return task();
  });
  queue = run.catch(() => {}); // a failed search must not block the next one
  return run;
}

const unavailable = () =>
  new ApiError(503, 'GEOCODING_UNAVAILABLE', 'Address search is not available right now. Use your location or tap the map.');

/** searchJaipurAddress('Hawa Mahal') -> [{ label, lat, lng }] (inside Jaipur only, best match first). */
export async function searchJaipurAddress(query) {
  const key = query.trim().toLowerCase();
  if (cache.has(key)) return cache.get(key);

  const { minLat, maxLat, minLng, maxLng } = SERVICE_AREA.bounds;
  const params = new URLSearchParams({
    q: query.trim(),
    format: 'jsonv2',
    limit: String(MAX_RESULTS),
    countrycodes: 'in',
    viewbox: `${minLng},${maxLat},${maxLng},${minLat}`,
    bounded: '1',
  });

  const raw = await enqueue(async () => {
    try {
      const response = await fetch(`${NOMINATIM_URL}?${params}`, {
        headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw unavailable();
      return await response.json();
    } catch (err) {
      if (!env.isTest) console.error('[geocoding] search failed:', err?.message ?? err);
      throw err instanceof ApiError ? err : unavailable();
    }
  });

  const results = (Array.isArray(raw) ? raw : [])
    .map((item) => ({ label: String(item.display_name ?? ''), lat: Number(item.lat), lng: Number(item.lon) }))
    .filter((r) => r.label && isWithinServiceArea(r))
    .map((r) => ({ ...r, lat: Number(r.lat.toFixed(6)), lng: Number(r.lng.toFixed(6)) }));

  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, results);
  return results;
}

/** For tests. */
export function clearGeocodingCache() {
  cache.clear();
}
