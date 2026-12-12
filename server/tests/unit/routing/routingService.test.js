import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../src/config/env.js';
import { ROUTING_METHOD } from '../../../src/config/constants.js';
import { haversineMeters } from '../../../src/services/routing/geo.js';
import { getTravelMetrics } from '../../../src/services/routing/routingService.js';

const PICKUP = { lat: 26.9124, lng: 75.7873 }; // Jaipur centre
const AMB_A = { lat: 26.8549, lng: 75.8243 }; // Malviya Nagar
const AMB_B = { lat: 26.9855, lng: 75.8513 }; // Amer road side

const okResponse = (body) => ({ ok: true, status: 200, json: async () => body });

function expectedEstimate(a, b) {
  const distanceMeters = haversineMeters(a, b) * env.ROAD_FACTOR;
  return { distanceMeters, durationSeconds: distanceMeters / ((env.FALLBACK_SPEED_KMH * 1000) / 3600) };
}

const saved = {};
beforeEach(() => {
  for (const key of ['ROUTING_MODE', 'OSRM_TIMEOUT_MS', 'OSRM_BASE_URL']) saved[key] = env[key];
  env.ROUTING_MODE = 'osrm';
  env.OSRM_BASE_URL = 'http://osrm.test';
});

afterEach(() => {
  Object.assign(env, saved);
  vi.unstubAllGlobals();
});

describe('getTravelMetrics', () => {
  it('parses a successful OSRM table response and builds a lng,lat URL with sources/destinations', async () => {
    const fetchMock = vi.fn(async () =>
      okResponse({ code: 'Ok', durations: [[600], [900]], distances: [[8000], [11000]] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getTravelMetrics({ origins: [AMB_A, AMB_B], destinations: [PICKUP] });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = fetchMock.mock.calls[0][0];
    expect(url).toBe(
      'http://osrm.test/table/v1/driving/75.8243,26.8549;75.8513,26.9855;75.7873,26.9124' +
        '?sources=0;1&destinations=2&annotations=duration,distance',
    );
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(result.method).toBe(ROUTING_METHOD.OSRM);
    expect(result.matrix).toEqual([
      [{ distanceMeters: 8000, durationSeconds: 600, method: ROUTING_METHOD.OSRM }],
      [{ distanceMeters: 11000, durationSeconds: 900, method: ROUTING_METHOD.OSRM }],
    ]);
  });

  it('falls back to straight-line estimates on timeout', async () => {
    env.OSRM_TIMEOUT_MS = 20;
    const fetchMock = vi.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getTravelMetrics({ origins: [AMB_A], destinations: [PICKUP] });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    const cell = result.matrix[0][0];
    const expected = expectedEstimate(AMB_A, PICKUP);
    expect(cell.method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    expect(cell.distanceMeters).toBeCloseTo(expected.distanceMeters, 6);
    expect(cell.durationSeconds).toBeCloseTo(expected.durationSeconds, 6);
  });

  it('falls back on a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    const result = await getTravelMetrics({ origins: [AMB_A], destinations: [PICKUP] });
    expect(result.method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    expect(result.matrix[0][0].method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
  });

  it('falls back on a non-2xx response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
    const result = await getTravelMetrics({ origins: [AMB_A, AMB_B], destinations: [PICKUP] });
    expect(result.method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    expect(result.matrix.flat().every((c) => c.method === ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE)).toBe(true);
  });

  it("falls back when OSRM answers code 'NoRoute'", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okResponse({ code: 'NoRoute', message: 'Impossible route' })));
    const result = await getTravelMetrics({ origins: [AMB_A], destinations: [PICKUP] });
    expect(result.method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    expect(result.matrix[0][0].method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
  });

  it('falls back only for a null cell and reports MIXED', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => okResponse({ code: 'Ok', durations: [[600], [null]], distances: [[8000], [null]] })),
    );
    const result = await getTravelMetrics({ origins: [AMB_A, AMB_B], destinations: [PICKUP] });

    expect(result.method).toBe(ROUTING_METHOD.MIXED);
    expect(result.matrix[0][0]).toEqual({ distanceMeters: 8000, durationSeconds: 600, method: ROUTING_METHOD.OSRM });
    const fallback = result.matrix[1][0];
    expect(fallback.method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    expect(fallback.distanceMeters).toBeCloseTo(expectedEstimate(AMB_B, PICKUP).distanceMeters, 6);
  });

  it("makes no fetch call in 'straight_line' mode", async () => {
    env.ROUTING_MODE = 'straight_line';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await getTravelMetrics({ origins: [AMB_A, AMB_B], destinations: [PICKUP] });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.method).toBe(ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE);
    expect(result.matrix).toHaveLength(2);
    expect(result.matrix.flat().every((c) => c.method === ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE)).toBe(true);
  });

  it('returns an empty matrix without fetching when origins or destinations are empty', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await getTravelMetrics({ origins: [], destinations: [PICKUP] })).toEqual({ method: ROUTING_METHOD.OSRM, matrix: [] });
    expect(await getTravelMetrics({ origins: [AMB_A], destinations: [] })).toEqual({ method: ROUTING_METHOD.OSRM, matrix: [] });
    env.ROUTING_MODE = 'straight_line';
    expect(await getTravelMetrics({ origins: [], destinations: [] })).toEqual({
      method: ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE,
      matrix: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
